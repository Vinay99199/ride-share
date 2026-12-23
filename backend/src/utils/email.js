import { randomUUID } from "node:crypto";

const gmailApiBase = "https://gmail.googleapis.com/gmail/v1";
const oauthTokenUrl = "https://oauth2.googleapis.com/token";
const requestTimeoutMs = 10_000;
const emailAddressPattern = /^[A-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Z0-9](?:[A-Z0-9-]{0,61}[A-Z0-9])?(?:\.[A-Z0-9](?:[A-Z0-9-]{0,61}[A-Z0-9])?)+$/i;
const safeProviderCodes = new Set([
  "access_denied",
  "backendError",
  "FAILED_PRECONDITION",
  "insufficientPermissions",
  "invalid_client",
  "invalid_grant",
  "rateLimitExceeded",
  "RESOURCE_EXHAUSTED",
  "UNAUTHENTICATED",
  "unauthorized_client",
  "userRateLimitExceeded",
]);
const safeNetworkCodes = new Set([
  "ECONNREFUSED",
  "ECONNRESET",
  "EHOSTUNREACH",
  "ENETUNREACH",
  "ENOTFOUND",
  "EAI_AGAIN",
  "ETIMEDOUT",
  "UND_ERR_CONNECT_TIMEOUT",
  "UND_ERR_HEADERS_TIMEOUT",
]);
const safeErrorNames = new Set([
  "Error",
  "GmailApiConfigurationError",
  "GmailApiError",
  "GoogleApiNetworkError",
  "GoogleApiResponseError",
  "GoogleOAuthError",
  "TypeError",
]);
const requiredGmailSettings = [
  "GMAIL_USER",
  "GOOGLE_CLIENT_ID",
  "GOOGLE_CLIENT_SECRET",
  "GOOGLE_REFRESH_TOKEN",
];

export const gmailFromAddress = (env = process.env) => {
  const user = typeof env.GMAIL_USER === "string" ? env.GMAIL_USER.trim() : "";
  return user ? `AVONEX <${user}>` : "";
};

const missingConfigurationError = () =>
  Object.assign(
    new Error(`${requiredGmailSettings.join(", ")} are required`),
    {
      name: "GmailApiConfigurationError",
      code: "GMAIL_API_CONFIGURATION_MISSING",
    }
  );

const invalidResponseError = (statusCode = null) => {
  const error = new Error("Google API returned an invalid response");
  error.name = "GoogleApiResponseError";
  error.code = "GOOGLE_API_RESPONSE_INVALID";
  if (statusCode !== null) error.statusCode = statusCode;
  return error;
};

const providerCodeFromBody = (body) => {
  const rawCode =
    typeof body?.error === "string"
      ? body.error
      : typeof body?.error?.status === "string"
        ? body.error.status
        : body?.error?.errors?.[0]?.reason;
  return safeProviderCodes.has(rawCode) ? rawCode : null;
};

const responseError = (response, body, stage) => {
  const error = new Error("Google email API request failed");
  error.name = stage === "oauth" ? "GoogleOAuthError" : "GmailApiError";
  error.code =
    providerCodeFromBody(body) ||
    (response.status === 401 ? "UNAUTHENTICATED" : "GOOGLE_API_ERROR");
  error.statusCode = response.status;
  return error;
};

const networkError = (error) => {
  const rawCode = error?.cause?.code || error?.code;
  const code =
    safeNetworkCodes.has(rawCode)
      ? rawCode
      : ["AbortError", "TimeoutError"].includes(error?.name)
        ? "ETIMEDOUT"
        : "GOOGLE_API_NETWORK_ERROR";
  const safeError = new Error("Google API request failed");
  safeError.name = "GoogleApiNetworkError";
  safeError.code = code;
  return safeError;
};

const diagnosticMessage = (error, providerCode, statusCode) => {
  if (error?.name === "GmailApiConfigurationError") {
    return "Gmail API configuration is missing";
  }
  if (error?.name === "GoogleApiNetworkError") {
    return providerCode === "ETIMEDOUT" ||
      providerCode === "UND_ERR_CONNECT_TIMEOUT" ||
      providerCode === "UND_ERR_HEADERS_TIMEOUT"
      ? "Google API request timed out"
      : "Google API connection failed";
  }
  if (providerCode === "invalid_grant") {
    return "Google OAuth refresh token is invalid or revoked";
  }
  if (providerCode === "invalid_client" || providerCode === "unauthorized_client") {
    return "Google OAuth client credentials were rejected";
  }
  if (providerCode === "access_denied") {
    return "Google OAuth sender authorization was denied";
  }
  if (
    providerCode === "insufficientPermissions" ||
    providerCode === "FAILED_PRECONDITION" ||
    statusCode === 403
  ) {
    return "Gmail API access denied; check Gmail API and gmail.send authorization";
  }
  if (statusCode === 401 || providerCode === "UNAUTHENTICATED") {
    return "Gmail API authentication failed";
  }
  if (
    statusCode === 429 ||
    providerCode === "rateLimitExceeded" ||
    providerCode === "userRateLimitExceeded" ||
    providerCode === "RESOURCE_EXHAUSTED"
  ) {
    return "Gmail API rate limit exceeded";
  }
  if (statusCode !== null && statusCode >= 500) {
    return "Google email service error";
  }
  if (error?.name === "GoogleApiResponseError") {
    return "Google API returned an invalid response";
  }
  return "Google email API request failed";
};

const logMailFailure = (logger, event, error) => {
  if (typeof logger?.error !== "function") return;
  const rawStatusCode = Number(error?.statusCode);
  const statusCode =
    Number.isInteger(rawStatusCode) &&
    rawStatusCode >= 100 &&
    rawStatusCode <= 599
      ? rawStatusCode
      : null;
  const rawCode = typeof error?.code === "string" ? error.code : "";
  const providerCode = safeProviderCodes.has(rawCode) || safeNetworkCodes.has(rawCode)
    ? rawCode
    : null;
  const errorName = safeErrorNames.has(error?.name) ? error.name : "UnknownError";
  logger.error(event, {
    errorName,
    providerCode,
    statusCode,
    message: diagnosticMessage(error, providerCode, statusCode),
  });
};

const validateAddress = (address, label) => {
  if (
    typeof address !== "string" ||
    !emailAddressPattern.test(address.trim()) ||
    /[\r\n]/.test(address)
  ) {
    throw new TypeError(`${label} must be a valid email address`);
  }
  return address.trim();
};

const encodeHeader = (value) => {
  const header = String(value);
  if (/[\r\n]/.test(header)) {
    throw new TypeError("Email headers must not contain line breaks");
  }
  return /^[\x20-\x7E]*$/.test(header)
    ? header
    : `=?UTF-8?B?${Buffer.from(header, "utf8").toString("base64")}?=`;
};

const wrapBase64 = (value) => value.match(/.{1,76}/g)?.join("\r\n") || "";

const encodeRawMessage = ({ from, to, subject, text, html }) => {
  const sender = validateAddress(from, "Sender");
  const recipient = validateAddress(to, "Recipient");
  const textContent = String(text || "");
  const htmlContent = String(html || "");
  const parts = [
    `From: AVONEX <${sender}>`,
    `To: ${recipient}`,
    `Subject: ${encodeHeader(subject)}`,
    "MIME-Version: 1.0",
  ];
  if (!htmlContent) {
    parts.push(
      'Content-Type: text/plain; charset="UTF-8"',
      "Content-Transfer-Encoding: base64",
      "",
      wrapBase64(Buffer.from(textContent, "utf8").toString("base64")),
      ""
    );
  } else {
    const boundary = `avonex_${randomUUID()}`;
    parts.push(
      `Content-Type: multipart/alternative; boundary="${boundary}"`,
      "",
      `--${boundary}`,
      'Content-Type: text/plain; charset="UTF-8"',
      "Content-Transfer-Encoding: base64",
      "",
      wrapBase64(Buffer.from(textContent, "utf8").toString("base64")),
      `--${boundary}`,
      'Content-Type: text/html; charset="UTF-8"',
      "Content-Transfer-Encoding: base64",
      "",
      wrapBase64(Buffer.from(htmlContent, "utf8").toString("base64")),
      `--${boundary}--`,
      ""
    );
  }
  return Buffer.from(parts.join("\r\n"), "utf8").toString("base64url");
};

export const createGmailApiTransport = ({
  fetchImpl = globalThis.fetch,
  env = process.env,
  now = () => Date.now(),
} = {}) => {
  let cachedAccessToken = "";
  let accessTokenExpiresAt = 0;
  let pendingTokenRequest;

  const credentials = () => {
    const config = Object.fromEntries(
      requiredGmailSettings.map((name) => [
        name,
        typeof env[name] === "string" ? env[name].trim() : "",
      ])
    );
    if (requiredGmailSettings.some((name) => !config[name])) {
      throw missingConfigurationError();
    }
    validateAddress(config.GMAIL_USER, "GMAIL_USER");
    return config;
  };

  const requestJson = async (url, options, stage) => {
    let response;
    try {
      response = await fetchImpl(url, {
        ...options,
        signal: AbortSignal.timeout(requestTimeoutMs),
      });
    } catch (error) {
      throw networkError(error);
    }

    let responseText;
    try {
      responseText = await response.text();
    } catch (error) {
      throw networkError(error);
    }
    let body = null;
    if (responseText) {
      try {
        body = JSON.parse(responseText);
      } catch {
        if (response.ok) throw invalidResponseError(response.status);
      }
    }
    if (!response.ok) throw responseError(response, body, stage);
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      throw invalidResponseError(response.status);
    }
    return body;
  };

  const getAccessToken = async () => {
    const config = credentials();
    if (cachedAccessToken && accessTokenExpiresAt > now() + 30_000) {
      return cachedAccessToken;
    }
    if (pendingTokenRequest) return pendingTokenRequest;

    pendingTokenRequest = (async () => {
      const body = await requestJson(
        oauthTokenUrl,
        {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({
            client_id: config.GOOGLE_CLIENT_ID,
            client_secret: config.GOOGLE_CLIENT_SECRET,
            refresh_token: config.GOOGLE_REFRESH_TOKEN,
            grant_type: "refresh_token",
          }).toString(),
        },
        "oauth"
      );
      const expiresIn = Number(body.expires_in);
      if (
        typeof body.access_token !== "string" ||
        !body.access_token ||
        !Number.isFinite(expiresIn) ||
        expiresIn <= 0
      ) {
        throw invalidResponseError();
      }
      cachedAccessToken = body.access_token;
      accessTokenExpiresAt = now() + Math.max(expiresIn - 60, 1) * 1000;
      return cachedAccessToken;
    })();

    try {
      return await pendingTokenRequest;
    } finally {
      pendingTokenRequest = null;
    }
  };

  return {
    verify: async () => {
      await getAccessToken();
    },
    sendMail: async ({ to, subject, text = "", html = "" }) => {
      const config = credentials();
      const accessToken = await getAccessToken();
      const raw = encodeRawMessage({
        from: config.GMAIL_USER,
        to,
        subject,
        text,
        html,
      });
      const body = await requestJson(
        `${gmailApiBase}/users/me/messages/send`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${accessToken}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ raw }),
        },
        "gmail"
      );
      if (typeof body.id !== "string" || !body.id) {
        throw invalidResponseError();
      }
      return { id: body.id, accepted: [to], rejected: [] };
    },
  };
};

const gmailApiTransport = createGmailApiTransport();

export const verifyEmailConfiguration = async (
  transport = gmailApiTransport,
  env = process.env,
  logger = console
) => {
  if (
    requiredGmailSettings.some(
      (name) => typeof env[name] !== "string" || !env[name].trim()
    )
  ) {
    return {
      ready: false,
      message: `${requiredGmailSettings.join(", ")} are required`,
    };
  }
  try {
    await transport.verify();
    return { ready: true, message: "Gmail API configuration ready" };
  } catch (error) {
    logMailFailure(logger, "Gmail API configuration verification failed", error);
    return {
      ready: false,
      message:
        error instanceof Error
          ? `Gmail API configuration verification failed: ${error.name}`
          : "Gmail API configuration verification failed",
    };
  }
};

export const sendOtpEmail = async (
  email,
  otp,
  { transport = gmailApiTransport, logger = console, env = process.env } = {}
) => {
  try {
    await transport.sendMail({
      from: gmailFromAddress(env),
      to: email,
      subject: "AVONEX - Email Verification OTP",
      text: `Your AVONEX verification OTP is ${otp}. It expires in 10 minutes.`,
    });

    console.log("OTP email sent");
  } catch (error) {
    logMailFailure(logger, "OTP email failed", error);
    throw error;
  }
};

export const sendOrganizationEmail = async ({
  to,
  subject,
  heading,
  message,
  actionText,
  actionUrl,
}, {
  transport = gmailApiTransport,
  logger = console,
  env = process.env,
} = {}) => {
  const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    "\"": "&quot;",
    "'": "&#39;",
  })[character]);
  let action = "";
  if (actionText && actionUrl) {
    const url = new URL(actionUrl);
    if (!["http:", "https:"].includes(url.protocol)) {
      throw new TypeError("Organization email action URL must use HTTP or HTTPS");
    }
    action = `<p style="margin:24px 0"><a href="${escapeHtml(url.toString())}" style="display:inline-block;padding:12px 18px;background:#1e6b5b;color:#fff;text-decoration:none;border-radius:8px">${escapeHtml(actionText)}</a></p>`;
  }
  try {
    const info = await transport.sendMail({
      from: gmailFromAddress(env),
      to,
      subject: `AVONEX - ${subject}`,
      html: `
        <div style="max-width:600px;margin:auto;font-family:Arial,sans-serif;color:#17202a">
          <h1 style="color:#1e6b5b">AVONEX</h1>
          <h2>${escapeHtml(heading)}</h2>
          <p>${escapeHtml(message)}</p>
          ${action}
          <p style="color:#667085;font-size:12px">For your security, never share verification codes or passwords with anyone.</p>
        </div>`,
      text: `${heading}\n\n${message}${actionText && actionUrl ? `\n\n${actionText}: ${actionUrl}` : ""}`,
    });
    const accepted = Array.isArray(info.accepted) && info.accepted.some((recipient) =>
      (typeof recipient === "string" ? recipient : recipient?.address)?.toLowerCase() === to.toLowerCase()
    );
    if (!accepted) {
      throw Object.assign(new Error("Email provider did not accept the recipient"), {
        code: "EMAIL_RECIPIENT_REJECTED",
      });
    }
    return info;
  } catch (error) {
    logMailFailure(logger, "Organization email failed", error);
    throw error;
  }
};
