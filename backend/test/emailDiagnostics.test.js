import assert from "node:assert/strict";
import test from "node:test";
import {
  createGmailApiTransport,
  sendOrganizationEmail,
  sendOtpEmail,
  verifyEmailConfiguration,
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

const gmailEnv = {
  GMAIL_USER: "avonex.sender@gmail.com",
  GOOGLE_CLIENT_ID: "oauth-client-id",
  GOOGLE_CLIENT_SECRET: "oauth-client-secret",
  GOOGLE_REFRESH_TOKEN: "oauth-refresh-token",
};

const tokenResponse = () =>
  createResponse(200, {
    access_token: "mock-access-token",
    expires_in: 3600,
    token_type: "Bearer",
  });

const decodeMimePart = (raw, type) => {
  const marker =
    `Content-Type: text/${type}; charset="UTF-8"\r\n` +
    "Content-Transfer-Encoding: base64\r\n\r\n";
  const start = raw.indexOf(marker);
  assert.notEqual(start, -1);
  const encoded = raw
    .slice(start + marker.length)
    .split("\r\n--avonex_")[0]
    .replace(/\s/g, "");
  return Buffer.from(encoded, "base64").toString("utf8");
};

test("Gmail API sends organization mail using OAuth over HTTPS", async () => {
  const requests = [];
  const logger = createLogger();
  const transport = createGmailApiTransport({
    env: gmailEnv,
    fetchImpl: async (url, options) => {
      requests.push({ url, options });
      if (url === "https://oauth2.googleapis.com/token") {
        return tokenResponse();
      }
      return createResponse(200, { id: "email_123", threadId: "thread_123" });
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

  assert.equal(info.id, "email_123");
  assert.deepEqual(info.accepted, [message.to]);
  assert.equal(requests.length, 2);
  assert.equal(requests[0].url, "https://oauth2.googleapis.com/token");
  assert.equal(requests[0].options.method, "POST");
  const tokenRequest = new URLSearchParams(requests[0].options.body);
  assert.equal(tokenRequest.get("grant_type"), "refresh_token");
  assert.equal(tokenRequest.get("client_id"), gmailEnv.GOOGLE_CLIENT_ID);
  assert.equal(tokenRequest.get("client_secret"), gmailEnv.GOOGLE_CLIENT_SECRET);
  assert.equal(tokenRequest.get("refresh_token"), gmailEnv.GOOGLE_REFRESH_TOKEN);

  assert.equal(
    requests[1].url,
    "https://gmail.googleapis.com/gmail/v1/users/me/messages/send"
  );
  assert.equal(requests[1].options.method, "POST");
  assert.equal(
    requests[1].options.headers.Authorization,
    "Bearer mock-access-token"
  );
  const raw = Buffer.from(
    JSON.parse(requests[1].options.body).raw,
    "base64url"
  ).toString("utf8");
  assert.match(raw, /From: AVONEX <avonex\.sender@gmail\.com>/);
  assert.match(raw, /To: organization@gmail\.com/);
  assert.match(raw, /Subject: AVONEX - Organization approved/);
  assert.match(raw, /multipart\/alternative/);
  assert.match(decodeMimePart(raw, "plain"), /Your organization is ready\./);
  assert.match(decodeMimePart(raw, "html"), /Example &lt;University&gt; is approved/);
  assert.equal(logger.entries.length, 0);
});

test("Gmail API preserves OTP recipient and message content", async () => {
  let sendBody;
  const transport = createGmailApiTransport({
    env: gmailEnv,
    fetchImpl: async (url, options) => {
      if (url === "https://oauth2.googleapis.com/token") return tokenResponse();
      sendBody = JSON.parse(options.body);
      return createResponse(200, { id: "email_otp_123" });
    },
  });

  await sendOtpEmail("user@gmail.com", "654321", {
    transport,
    env: gmailEnv,
    logger: createLogger(),
  });

  const raw = Buffer.from(sendBody.raw, "base64url").toString("utf8");
  assert.match(raw, /To: user@gmail\.com/);
  assert.match(raw, /Subject: AVONEX - Email Verification OTP/);
  assert.match(raw, /Content-Type: text\/plain; charset="UTF-8"/);
  assert.doesNotMatch(raw, /multipart\/alternative|Content-Type: text\/html/);
  const bodyStart = raw.indexOf("\r\n\r\n");
  assert.notEqual(bodyStart, -1);
  assert.match(
    Buffer.from(raw.slice(bodyStart + 4).replace(/\s/g, ""), "base64").toString("utf8"),
    /Your AVONEX verification OTP is 654321\. It expires in 10 minutes\./
  );
});

test("Gmail OAuth failures log safe diagnostics without credentials or email content", async () => {
  const logger = createLogger();
  const recipient = "private.organization@gmail.com";
  const otp = "123456";
  const organizationCode = "AVX-ORG-SENSITIVE-CODE";
  const transport = createGmailApiTransport({
    env: gmailEnv,
    fetchImpl: async () =>
      createResponse(400, {
        error: "invalid_grant",
        error_description: `Rejected ${recipient}; OTP=${otp}; code=${organizationCode}; secret=${gmailEnv.GOOGLE_CLIENT_SECRET}`,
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
      error.name === "GoogleOAuthError" &&
      error.code === "invalid_grant" &&
      error.statusCode === 400
  );

  assert.equal(logger.entries.length, 1);
  assert.equal(logger.entries[0].event, "Organization email failed");
  assert.equal(logger.entries[0].details.providerCode, "invalid_grant");
  assert.equal(
    logger.entries[0].details.message,
    "Google OAuth refresh token is invalid or revoked"
  );
  const serializedLog = JSON.stringify(logger.entries);
  for (const sensitiveValue of [
    recipient,
    otp,
    organizationCode,
    gmailEnv.GOOGLE_CLIENT_ID,
    gmailEnv.GOOGLE_CLIENT_SECRET,
    gmailEnv.GOOGLE_REFRESH_TOKEN,
  ]) {
    assert.equal(serializedLog.includes(sensitiveValue), false);
  }
});

test("Gmail API configuration verification caches OAuth token and detects missing settings", async () => {
  const logger = createLogger();
  let tokenRequestCount = 0;
  const transport = createGmailApiTransport({
    env: gmailEnv,
    fetchImpl: async () => {
      tokenRequestCount += 1;
      return tokenResponse();
    },
  });

  const readiness = await verifyEmailConfiguration(transport, gmailEnv, logger);
  assert.equal(readiness.ready, true);
  assert.equal(readiness.message, "Gmail API configuration ready");
  await transport.verify();
  assert.equal(tokenRequestCount, 1);

  const missingEnv = {
    GMAIL_USER: "",
    GOOGLE_CLIENT_ID: "",
    GOOGLE_CLIENT_SECRET: "",
    GOOGLE_REFRESH_TOKEN: "",
  };
  let missingConfigRequests = 0;
  const missingTransport = createGmailApiTransport({
    env: missingEnv,
    fetchImpl: async () => {
      missingConfigRequests += 1;
      return tokenResponse();
    },
  });
  const missingReadiness = await verifyEmailConfiguration(
    missingTransport,
    missingEnv,
    logger
  );
  assert.equal(missingReadiness.ready, false);
  assert.match(missingReadiness.message, /GMAIL_USER/);
  await assert.rejects(
    sendOrganizationEmail({
      to: "organization@gmail.com",
      subject: "Login",
      heading: "Verify sign-in",
      message: "Code delivery",
    }, { transport: missingTransport, env: missingEnv, logger }),
    (error) => error.code === "GMAIL_API_CONFIGURATION_MISSING"
  );
  assert.equal(missingConfigRequests, 0);
});

test("Gmail API network failures expose only a safe network code", async () => {
  const logger = createLogger();
  const transport = createGmailApiTransport({
    env: gmailEnv,
    fetchImpl: async () => {
      throw Object.assign(
        new Error(`Network failure for ${gmailEnv.GOOGLE_REFRESH_TOKEN}`),
        { cause: { code: "ETIMEDOUT" } }
      );
    },
  });

  await assert.rejects(
    sendOtpEmail("private.user@gmail.com", "987654", {
      transport,
      env: gmailEnv,
      logger,
    }),
    (error) =>
      error.name === "GoogleApiNetworkError" && error.code === "ETIMEDOUT"
  );

  assert.equal(logger.entries[0].details.providerCode, "ETIMEDOUT");
  assert.equal(
    logger.entries[0].details.message,
    "Google API request timed out"
  );
  const serializedLog = JSON.stringify(logger.entries);
  assert.equal(serializedLog.includes("private.user@gmail.com"), false);
  assert.equal(serializedLog.includes("987654"), false);
  assert.equal(serializedLog.includes(gmailEnv.GOOGLE_REFRESH_TOKEN), false);
});
