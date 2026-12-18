import assert from "node:assert/strict";
import test from "node:test";
import {
  createGmailSmtpTransport,
  sendOrganizationEmail,
  sendOtpEmail,
  verifySmtpConfiguration,
} from "../src/utils/email.js";

const createLogger = () => {
  const entries = [];
  return {
    entries,
    error: (event, details) => entries.push({ event, details }),
  };
};

const gmailEnv = {
  GMAIL_USER: "avonex.sender@gmail.com",
  GMAIL_APP_PASSWORD: "abcd efgh ijkl mnop",
};

test("Gmail SMTP sends organization mail using the configured Gmail account", async () => {
  let smtpOptions;
  let sentMessage;
  const logger = createLogger();
  const transport = createGmailSmtpTransport({
    env: gmailEnv,
    createTransport: (options) => {
      smtpOptions = options;
      return {
        verify: async () => true,
        sendMail: async (message) => {
          sentMessage = message;
          return {
            messageId: "email_123",
            accepted: [message.to],
            rejected: [],
          };
        },
      };
    },
  });
  const message = {
    to: "organization@gmail.com",
    subject: "Organization approved",
    heading: "Example <University> is approved",
    message: "Your organization is ready.",
    actionText: "Open sign in",
    actionUrl: "https://avonex.example/organization/login",
  };

  const info = await sendOrganizationEmail(message, {
    transport,
    env: gmailEnv,
    logger,
  });

  assert.equal(info.messageId, "email_123");
  assert.deepEqual(info.accepted, [message.to]);
  assert.equal(smtpOptions.host, "smtp.gmail.com");
  assert.equal(smtpOptions.port, 465);
  assert.equal(smtpOptions.secure, true);
  assert.deepEqual(smtpOptions.auth, {
    user: gmailEnv.GMAIL_USER,
    pass: "abcdefghijklmnop",
  });
  assert.equal(sentMessage.from, `AVONEX <${gmailEnv.GMAIL_USER}>`);
  assert.equal(sentMessage.to, message.to);
  assert.equal(sentMessage.subject, "AVONEX - Organization approved");
  assert.match(sentMessage.html, /Example &lt;University&gt; is approved/);
  assert.match(sentMessage.text, /Your organization is ready/);
  assert.equal(logger.entries.length, 0);
});

test("Gmail SMTP preserves OTP message recipient and content", async () => {
  let sentMessage;
  const transport = createGmailSmtpTransport({
    env: gmailEnv,
    createTransport: () => ({
      sendMail: async (message) => {
        sentMessage = message;
        return { accepted: [message.to], rejected: [] };
      },
    }),
  });

  await sendOtpEmail("user@gmail.com", "654321", {
    transport,
    env: gmailEnv,
    logger: createLogger(),
  });

  assert.equal(sentMessage.from, `AVONEX <${gmailEnv.GMAIL_USER}>`);
  assert.equal(sentMessage.to, "user@gmail.com");
  assert.equal(sentMessage.subject, "AVONEX - Email Verification OTP");
  assert.equal(sentMessage.text, "Your AVONEX verification OTP is 654321. It expires in 10 minutes.");
});

test("Gmail SMTP authentication failures log safe diagnostics only", async () => {
  const logger = createLogger();
  const recipient = "private.organization@gmail.com";
  const otp = "123456";
  const organizationCode = "AVX-ORG-SENSITIVE-CODE";
  const transport = createGmailSmtpTransport({
    env: gmailEnv,
    createTransport: () => ({
      sendMail: async () => {
        throw Object.assign(
          new Error(`Rejected ${recipient}; OTP=${otp}; code=${organizationCode}; password=${gmailEnv.GMAIL_APP_PASSWORD}`),
          { code: "EAUTH", responseCode: 535 }
        );
      },
    }),
  });

  await assert.rejects(
    sendOrganizationEmail({
      to: recipient,
      subject: "Login",
      heading: "Verify sign-in",
      message: `OTP ${otp}; code ${organizationCode}`,
    }, { transport, env: gmailEnv, logger }),
    (error) =>
      error.name === "GmailSmtpError" &&
      error.code === "EAUTH" &&
      error.responseCode === 535
  );

  assert.equal(logger.entries.length, 1);
  assert.equal(logger.entries[0].event, "Organization email failed");
  assert.equal(logger.entries[0].details.providerCode, "EAUTH");
  assert.equal(logger.entries[0].details.responseCode, 535);
  assert.equal(
    logger.entries[0].details.message,
    "Gmail SMTP authentication failed; check the Gmail account and App Password"
  );
  const serializedLog = JSON.stringify(logger.entries);
  for (const sensitiveValue of [
    recipient,
    otp,
    organizationCode,
    gmailEnv.GMAIL_APP_PASSWORD,
  ]) {
    assert.equal(serializedLog.includes(sensitiveValue), false);
  }
});

test("Gmail SMTP verification reports missing credentials without connecting", async () => {
  const logger = createLogger();
  const env = { GMAIL_USER: "", GMAIL_APP_PASSWORD: "" };
  let transportCount = 0;
  const transport = createGmailSmtpTransport({
    env,
    createTransport: () => {
      transportCount += 1;
      return { verify: async () => true };
    },
  });

  const readiness = await verifySmtpConfiguration(transport, env, logger);
  assert.equal(readiness.ready, false);
  assert.equal(readiness.message, "GMAIL_USER and GMAIL_APP_PASSWORD are required");
  await assert.rejects(
    sendOrganizationEmail({
      to: "organization@gmail.com",
      subject: "Login",
      heading: "Verify sign-in",
      message: "Code delivery",
    }, { transport, env, logger }),
    (error) => error.code === "SMTP_CONFIGURATION_MISSING"
  );

  assert.equal(transportCount, 0);
  assert.equal(logger.entries.length, 1);
  assert.equal(logger.entries[0].details.providerCode, null);
  assert.equal(
    logger.entries[0].details.message,
    "Gmail SMTP configuration is missing"
  );
});
