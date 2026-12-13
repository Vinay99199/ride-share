const resendApiUrl = "https://api.resend.com/emails";
const safeProviderCodes = new Set([
  "application_error",
  "domain_not_verified",
  "invalid_api_key",
  "invalid_from_address",
  "invalid_idempotency_key",
  "invalid_parameter",
  "invalid_permission",
  "invalid_to_address",
  "missing_required_field",
  "not_found",
  "rate_limit_exceeded",
  "restricted_api_key",
  "suspended_api_key",
  "validation_error",
]);
const safeNetworkCodes = new Set([
  "ECONNREFUSED",
  "ECONNRESET",
  "EHOSTUNREACH",
  "ENETUNREACH",
  "ENOTFOUND",
  "ETIMEDOUT",
  "UND_ERR_CONNECT_TIMEOUT",
  "UND_ERR_HEADERS_TIMEOUT",
]);
const safeErrorNames = new Set([
  "AbortError",
  "Error",
  "ResendApiError",
  "ResendConfigurationError",
  "ResendNetworkError",
  "ResendResponseError",
  "TimeoutError",
  "TypeError",
]);

export const resendFromAddress = (env = process.env) =>
  env.RESEND_FROM_EMAIL;

export const smtpFromAddress = resendFromAddress;

const sanitizeIdentifier = (value) =>
  typeof value === "string" && /^[A-Za-z][A-Za-z0-9_-]{0,40}$/.test(value)
    ? value
    : null;

const resendErrorMessage = (providerCode, httpStatus) => {
  if (providerCode === "invalid_api_key") return "Resend API key was rejected";
  if (["restricted_api_key", "invalid_permission"].includes(providerCode)) {
    return "Resend API key lacks permission";
  }
  if (providerCode === "suspended_api_key") return "Resend API key is suspended";
  if (providerCode === "domain_not_verified") {
    return "Resend sender domain is not verified";
  }
  if (providerCode === "rate_limit_exceeded" || httpStatus === 429) {
    return "Resend rate limit exceeded";
  }
  if (httpStatus === 403 && providerCode === "validation_error") {
    return "Resend rejected the sender or recipient; check domain verification and test-mode restrictions";
  }
  if (httpStatus === 401) return "Resend authentication failed";
  if (httpStatus === 403) {
    return "Resend request forbidden; check API key, sender, and recipient settings";
  }
  if (providerCode === "validation_error" || httpStatus === 400 || httpStatus === 422) {
    return "Resend rejected the email request";
  }
  if (httpStatus >= 500) return "Resend service error";
  return "Resend API request failed";
};

const diagnosticMessage = (error, providerCode, httpStatus) => {
  if (error?.name === "ResendConfigurationError") {
    return "Resend configuration is missing";
  }
  if (safeProviderCodes.has(providerCode)) {
    return resendErrorMessage(providerCode, httpStatus);
  }
  if (httpStatus !== null) return resendErrorMessage(providerCode, httpStatus);
  if (safeNetworkCodes.has(error?.code)) {
    return error.code === "ETIMEDOUT" ||
      error.code === "UND_ERR_CONNECT_TIMEOUT" ||
      error.code === "UND_ERR_HEADERS_TIMEOUT"
      ? "Resend request timed out"
      : "Resend connection failed";
  }
  return "Email delivery failed";
};

const logMailFailure = (logger, event, error) => {
  if (typeof logger?.error !== "function") return;
  const httpStatus = Number(error?.statusCode);
  const safeStatus =
    Number.isInteger(httpStatus) && httpStatus >= 100 && httpStatus <= 599
      ? httpStatus
      : null;
  const rawCode = typeof error?.code === "string" ? error.code : "";
  const providerCode = safeProviderCodes.has(rawCode)
    ? rawCode
    : safeNetworkCodes.has(rawCode)
      ? rawCode
      : null;
  const errorName = safeErrorNames.has(error?.name) ? error.name : "UnknownError";
  logger.error(event, {
    errorName,
    providerCode,
    httpStatus: safeStatus,
    message: diagnosticMessage(error, providerCode, safeStatus),
  });
};

const missingResendConfigurationError = () =>
  Object.assign(new Error("RESEND_API_KEY and RESEND_FROM_EMAIL are required"), {
    name: "ResendConfigurationError",
    code: "RESEND_CONFIGURATION_MISSING",
  });

const resendApiError = (response, body) => {
  const rawCode =
    typeof body?.name === "string"
      ? body.name
      : typeof body?.code === "string"
        ? body.code
        : "";
  const providerCode = safeProviderCodes.has(rawCode) ? rawCode : null;
  const error = new Error(resendErrorMessage(providerCode, response.status));
  error.name = "ResendApiError";
  error.code = providerCode || "RESEND_API_ERROR";
  error.statusCode = response.status;
  return error;
};

const responseBody = async (response) => {
  const text = await response.text();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
};

export const createResendTransport = ({
  fetchImpl = globalThis.fetch,
  env = process.env,
} = {}) => ({
  verify: async () => {
    if (!env.RESEND_API_KEY?.trim() || !env.RESEND_FROM_EMAIL?.trim()) {
      throw missingResendConfigurationError();
    }
  },
  sendMail: async ({ from, to, subject, html, text }) => {
    if (!env.RESEND_API_KEY?.trim() || !env.RESEND_FROM_EMAIL?.trim()) {
      throw missingResendConfigurationError();
    }

    let response;
    try {
      response = await fetchImpl(resendApiUrl, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${env.RESEND_API_KEY}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ from, to, subject, html, text }),
        signal: AbortSignal.timeout(10_000),
      });
    } catch (error) {
      const networkError = new Error(
        "Resend request failed"
      );
      networkError.name = sanitizeIdentifier(error?.name) || "ResendNetworkError";
      networkError.code =
        (safeNetworkCodes.has(error?.cause?.code) && error.cause.code) ||
        (safeNetworkCodes.has(error?.code) && error.code) ||
        "RESEND_NETWORK_ERROR";
      throw networkError;
    }

    let body;
    try {
      body = await responseBody(response);
    } catch (error) {
      const readError = new Error(
        "Unable to read Resend response"
      );
      readError.name = sanitizeIdentifier(error?.name) || "ResendResponseError";
      readError.code = "RESEND_RESPONSE_ERROR";
      throw readError;
    }

    if (!response.ok) {
      throw resendApiError(response, body);
    }
    if (typeof body?.id !== "string" || !body.id) {
      throw Object.assign(new Error("Resend returned no email ID"), {
        name: "ResendResponseError",
        code: "RESEND_RESPONSE_INVALID",
        statusCode: response.status,
      });
    }

    return {
      id: body.id,
      accepted: Array.isArray(to) ? to : [to],
      rejected: [],
    };
  },
});

const resendTransport = createResendTransport();

export const verifySmtpConfiguration = async (
  transport = resendTransport,
  env = process.env,
  logger = console
) => {
  if (!env.RESEND_API_KEY?.trim() || !env.RESEND_FROM_EMAIL?.trim()) {
    return {
      ready: false,
      message: "RESEND_API_KEY and RESEND_FROM_EMAIL are required",
    };
  }
  try {
    await transport.verify();
    return { ready: true, message: "Resend configuration ready" };
  } catch (error) {
    logMailFailure(logger, "Resend configuration verification failed", error);
    return {
      ready: false,
      message:
        error instanceof Error
          ? `Resend configuration verification failed: ${error.name}`
          : "Resend configuration verification failed",
    };
  }
};

export const sendOtpEmail = async (
  email,
  otp,
  { transport = resendTransport, logger = console, env = process.env } = {}
) => {
  try {
    await transport.sendMail({
      from: resendFromAddress(env),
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
  transport = resendTransport,
  logger = console,
  env = process.env,
  fromAddress = resendFromAddress(env),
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
      from: fromAddress,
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
