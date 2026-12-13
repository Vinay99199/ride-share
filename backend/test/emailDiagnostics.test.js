import assert from "node:assert/strict";
import test from "node:test";
import {
  createResendTransport,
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

const createResponse = (status, body) => ({
  ok: status >= 200 && status < 300,
  status,
  text: async () => JSON.stringify(body),
});

const resendEnv = {
  RESEND_API_KEY: "re_private_test_key",
  RESEND_FROM_EMAIL: "AVONEX <no-reply@example.com>",
};

test("Resend sends organization mail through HTTPS with the existing template", async () => {
  let request;
  const logger = createLogger();
  const transport = createResendTransport({
    env: resendEnv,
    fetchImpl: async (url, options) => {
      request = { url, options };
      return createResponse(200, { id: "email_123" });
    },
  });
  const message = {
    to: "organization@example.edu",
    subject: "Organization approved",
    heading: "Example <University> is approved",
    message: "Your organization is ready.",
    actionText: "Open sign in",
    actionUrl: "https://avonex.example/organization/login",
  };

  const info = await sendOrganizationEmail(message, {
    transport,
    env: resendEnv,
    logger,
  });

  assert.equal(info.id, "email_123");
  assert.deepEqual(info.accepted, [message.to]);
  assert.equal(request.url, "https://api.resend.com/emails");
  assert.equal(request.options.method, "POST");
  assert.equal(request.options.headers.Authorization, `Bearer ${resendEnv.RESEND_API_KEY}`);
  const payload = JSON.parse(request.options.body);
  assert.equal(payload.from, resendEnv.RESEND_FROM_EMAIL);
  assert.equal(payload.to, message.to);
  assert.equal(payload.subject, "AVONEX - Organization approved");
  assert.match(payload.html, /Example &lt;University&gt; is approved/);
  assert.match(payload.text, /Your organization is ready/);
  assert.equal(logger.entries.length, 0);
});

test("Resend preserves the OTP message recipient and content", async () => {
  let payload;
  const transport = createResendTransport({
    env: resendEnv,
    fetchImpl: async (_url, options) => {
      payload = JSON.parse(options.body);
      return createResponse(200, { id: "email_otp_123" });
    },
  });

  await sendOtpEmail("user@example.edu", "654321", {
    transport,
    env: resendEnv,
    logger: createLogger(),
  });

  assert.equal(payload.from, resendEnv.RESEND_FROM_EMAIL);
  assert.equal(payload.to, "user@example.edu");
  assert.equal(payload.subject, "AVONEX - Email Verification OTP");
  assert.equal(payload.text, "Your AVONEX verification OTP is 654321. It expires in 10 minutes.");
});

test("Resend API failure logs only safe provider diagnostics", async () => {
  const logger = createLogger();
  const recipient = "private.organization@example.edu";
  const otp = "123456";
  const organizationCode = "AVX-ORG-SENSITIVE-CODE";
  const transport = createResendTransport({
    env: resendEnv,
    fetchImpl: async () =>
      createResponse(422, {
        name: "validation_error",
        message: `Rejected ${recipient}; OTP=${otp}; code=${organizationCode}; key=${resendEnv.RESEND_API_KEY}`,
      }),
  });

  await assert.rejects(
    sendOrganizationEmail({
      to: recipient,
      subject: "Login",
      heading: "Verify sign-in",
      message: `OTP ${otp}; code ${organizationCode}`,
    }, { transport, env: resendEnv, logger }),
    (error) => error.name === "ResendApiError" && error.statusCode === 422
  );

  assert.equal(logger.entries.length, 1);
  assert.equal(logger.entries[0].event, "Organization email failed");
  assert.equal(logger.entries[0].details.errorName, "ResendApiError");
  assert.equal(logger.entries[0].details.providerCode, "validation_error");
  assert.equal(logger.entries[0].details.httpStatus, 422);
  assert.equal(logger.entries[0].details.message, "Resend rejected the email request");
  const serializedLog = JSON.stringify(logger.entries);
  for (const sensitiveValue of [
    recipient,
    otp,
    organizationCode,
    resendEnv.RESEND_API_KEY,
    resendEnv.RESEND_FROM_EMAIL,
  ]) {
    assert.equal(serializedLog.includes(sensitiveValue), false);
  }
});

test("403 validation errors identify sender or recipient restrictions, not key permissions", async () => {
  const logger = createLogger();
  const recipient = "organization@example.edu";
  const transport = createResendTransport({
    env: resendEnv,
    fetchImpl: async () =>
      createResponse(403, {
        name: "validation_error",
        message: `Domain is not verified for ${recipient}`,
      }),
  });

  await assert.rejects(
    sendOrganizationEmail({
      to: recipient,
      subject: "Reissue verification",
      heading: "Verify organization access",
      message: "Enter the verification code.",
    }, { transport, env: resendEnv, logger }),
    (error) =>
      error.name === "ResendApiError" &&
      error.code === "validation_error" &&
      error.statusCode === 403
  );

  assert.equal(logger.entries[0].details.message,
    "Resend rejected the sender or recipient; check domain verification and test-mode restrictions");
  assert.equal(logger.entries[0].details.message.includes("permission"), false);
  assert.equal(JSON.stringify(logger.entries).includes(recipient), false);
});

test("Resend connection failures expose only a safe network code", async () => {
  const logger = createLogger();
  const recipient = "private.user@example.edu";
  const transport = createResendTransport({
    env: resendEnv,
    fetchImpl: async () => {
      throw Object.assign(
        new Error(`Socket reset for ${recipient}; key=${resendEnv.RESEND_API_KEY}`),
        { code: "ECONNRESET" }
      );
    },
  });

  await assert.rejects(
    sendOtpEmail(recipient, "987654", { transport, env: resendEnv, logger }),
    (error) => error.code === "ECONNRESET"
  );

  assert.equal(logger.entries[0].details.errorName, "Error");
  assert.equal(logger.entries[0].details.providerCode, "ECONNRESET");
  assert.equal(logger.entries[0].details.httpStatus, null);
  assert.equal(logger.entries[0].details.message, "Resend connection failed");
  const serializedLog = JSON.stringify(logger.entries);
  assert.equal(serializedLog.includes(recipient), false);
  assert.equal(serializedLog.includes("987654"), false);
  assert.equal(serializedLog.includes(resendEnv.RESEND_API_KEY), false);
});

test("missing Resend configuration prevents provider requests and logs no credentials", async () => {
  const logger = createLogger();
  const env = { RESEND_API_KEY: "", RESEND_FROM_EMAIL: "" };
  let requestCount = 0;
  const transport = createResendTransport({
    env,
    fetchImpl: async () => {
      requestCount += 1;
      return createResponse(200, { id: "unexpected" });
    },
  });

  const readiness = await verifySmtpConfiguration(transport, env, logger);
  assert.equal(readiness.ready, false);
  assert.equal(readiness.message, "RESEND_API_KEY and RESEND_FROM_EMAIL are required");
  await assert.rejects(
    sendOrganizationEmail({
      to: "organization@example.edu",
      subject: "Login",
      heading: "Verify sign-in",
      message: "Code delivery",
    }, { transport, env, logger }),
    (error) => error.code === "RESEND_CONFIGURATION_MISSING"
  );

  assert.equal(requestCount, 0);
  assert.equal(logger.entries.length, 1);
  assert.equal(logger.entries[0].details.providerCode, null);
  assert.equal(logger.entries[0].details.message, "Resend configuration is missing");
});
