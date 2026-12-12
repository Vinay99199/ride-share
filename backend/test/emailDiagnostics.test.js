import assert from "node:assert/strict";
import test from "node:test";
import {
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

const createProviderError = (message, extra = {}) =>
  Object.assign(new Error(message), extra);

test("organization email failure logs SMTP details after redacting sensitive values", async () => {
  const logger = createLogger();
  const recipient = "organization@example.edu";
  const sender = "mailer@gmail.com";
  const password = "gmail-app-password-secret";
  const otp = "123456";
  const organizationCode = "AVX-ORG-SENSITIVE-CODE";
  const codeHash = "a".repeat(64);
  const message = `OTP ${otp}; code ${organizationCode}; hash ${codeHash}`;
  const providerError = createProviderError(
    `535 authentication failed for ${recipient}; ${message}; password=${password}; ` +
      `OTP=${otp}; code=${organizationCode}; hash=${codeHash}; ` +
      `AUTH PLAIN dXNlcjpwYXNzd29yZA==; https://smtp.example/reset?token=hidden`,
    {
      code: "EAUTH",
      responseCode: 535,
      command: "AUTH PLAIN",
    }
  );

  await assert.rejects(
    sendOrganizationEmail({
      to: recipient,
      subject: "Organization login",
      heading: "Verify sign-in",
      message,
    }, {
      transport: { sendMail: async () => { throw providerError; } },
      fromAddress: `"AVONEX" <${sender}>`,
      logger,
      env: { EMAIL_USER: sender, EMAIL_PASS: password },
    }),
    providerError
  );

  assert.equal(logger.entries.length, 1);
  assert.equal(logger.entries[0].event, "Organization email failed");
  assert.equal(logger.entries[0].details.errorName, "Error");
  assert.equal(logger.entries[0].details.errorCode, "EAUTH");
  assert.equal(logger.entries[0].details.smtpResponseCode, 535);
  assert.equal(logger.entries[0].details.command, "AUTH PLAIN");
  assert.equal(typeof logger.entries[0].details.message, "string");
  const serializedLog = JSON.stringify(logger.entries);
  for (const sensitiveValue of [
    recipient,
    sender,
    password,
    otp,
    organizationCode,
    codeHash,
    "dXNlcjpwYXNzd29yZA==",
    "hidden",
  ]) {
    assert.equal(serializedLog.includes(sensitiveValue), false);
  }
});

test("SMTP verification failure logs a sanitized provider diagnosis", async () => {
  const logger = createLogger();
  const result = await verifySmtpConfiguration(
    {
      verify: async () => {
        throw createProviderError("Connection timed out for mailer@gmail.com", {
          code: "ETIMEDOUT",
          command: "CONN",
        });
      },
    },
    { EMAIL_USER: "mailer@gmail.com", EMAIL_PASS: "not-for-logs" },
    logger
  );

  assert.equal(result.ready, false);
  assert.equal(logger.entries[0].event, "SMTP verification failed");
  assert.equal(logger.entries[0].details.errorCode, "ETIMEDOUT");
  assert.equal(logger.entries[0].details.command, "CONN");
  assert.equal(logger.entries[0].details.smtpResponseCode, null);
  assert.equal(JSON.stringify(logger.entries).includes("mailer@gmail.com"), false);
  assert.equal(JSON.stringify(logger.entries).includes("not-for-logs"), false);
});

test("OTP mail failure redacts both recipient and OTP", async () => {
  const logger = createLogger();
  const recipient = "user@example.edu";
  const otp = "654321";
  await assert.rejects(
    sendOtpEmail(recipient, otp, {
      transport: {
        sendMail: async () => {
          throw createProviderError(`Rejected ${recipient} OTP ${otp}`, {
            code: "ECONNECTION",
            command: "CONN",
            responseCode: 421,
          });
        },
      },
      logger,
      env: { EMAIL_USER: "mailer@gmail.com", EMAIL_PASS: "not-for-logs" },
    })
  );

  assert.equal(logger.entries[0].event, "OTP email failed");
  const serializedLog = JSON.stringify(logger.entries);
  assert.equal(serializedLog.includes(recipient), false);
  assert.equal(serializedLog.includes(otp), false);
  assert.equal(serializedLog.includes("not-for-logs"), false);
  assert.equal(logger.entries[0].details.errorCode, "ECONNECTION");
  assert.equal(logger.entries[0].details.smtpResponseCode, 421);
  assert.equal(logger.entries[0].details.command, "CONN");
});
