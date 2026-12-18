import nodemailer from "nodemailer";

const smtpHost = "smtp.gmail.com";
const smtpPort = 465;
const safeSmtpCodes = new Set([
  "EAUTH",
  "ECONNECTION",
  "ECONNREFUSED",
  "ECONNRESET",
  "EDNS",
  "EENVELOPE",
  "EMESSAGE",
  "ENOTFOUND",
  "ETIMEDOUT",
  "ESOCKET",
]);
const safeErrorNames = new Set([
  "AbortError",
  "Error",
  "GmailSmtpError",
  "SmtpConfigurationError",
  "TimeoutError",
  "TypeError",
]);

export const smtpFromAddress = (env = process.env) => {
  const user = typeof env.GMAIL_USER === "string" ? env.GMAIL_USER.trim() : "";
  return user ? `AVONEX <${user}>` : "";
};

const missingSmtpConfigurationError = () =>
  Object.assign(new Error("GMAIL_USER and GMAIL_APP_PASSWORD are required"), {
    name: "SmtpConfigurationError",
    code: "SMTP_CONFIGURATION_MISSING",
  });

const safeSmtpError = (error) => {
  if (error?.name === "SmtpConfigurationError") return error;

  const code = safeSmtpCodes.has(error?.code) ? error.code : "SMTP_ERROR";
  const responseCode =
    Number.isInteger(error?.responseCode) &&
    error.responseCode >= 400 &&
    error.responseCode <= 599
      ? error.responseCode
      : null;
  const safeError = new Error("Gmail SMTP request failed");
  safeError.name = "GmailSmtpError";
  safeError.code = code;
  if (responseCode) safeError.responseCode = responseCode;
  return safeError;
};

const diagnosticMessage = (error, providerCode, responseCode) => {
  if (error?.name === "SmtpConfigurationError") {
    return "Gmail SMTP configuration is missing";
  }
  if (providerCode === "EAUTH" || [534, 535].includes(responseCode)) {
    return "Gmail SMTP authentication failed; check the Gmail account and App Password";
  }
  if (
    ["ECONNECTION", "ECONNREFUSED", "ECONNRESET", "EDNS", "ENOTFOUND", "ETIMEDOUT", "ESOCKET"].includes(
      providerCode
    )
  ) {
    return "Gmail SMTP connection failed";
  }
  if (responseCode !== null) return "Gmail SMTP rejected the email request";
  return "Gmail SMTP request failed";
};

const logMailFailure = (logger, event, error) => {
  if (typeof logger?.error !== "function") return;
  const rawResponseCode = Number(error?.responseCode);
  const responseCode =
    Number.isInteger(rawResponseCode) &&
    rawResponseCode >= 100 &&
    rawResponseCode <= 599
      ? rawResponseCode
      : null;
  const rawCode = typeof error?.code === "string" ? error.code : "";
  const providerCode = safeSmtpCodes.has(rawCode) ? rawCode : null;
  const errorName = safeErrorNames.has(error?.name) ? error.name : "UnknownError";
  logger.error(event, {
    errorName,
    providerCode,
    responseCode,
    message: diagnosticMessage(error, providerCode, responseCode),
  });
};

export const createGmailSmtpTransport = ({
  createTransport = nodemailer.createTransport,
  env = process.env,
} = {}) => {
  const credentials = () => {
    const user = typeof env.GMAIL_USER === "string" ? env.GMAIL_USER.trim() : "";
    const password =
      typeof env.GMAIL_APP_PASSWORD === "string"
        ? env.GMAIL_APP_PASSWORD.replace(/\s/g, "")
        : "";
    if (!user || !password) throw missingSmtpConfigurationError();
    return { user, password };
  };

  const createMailer = () => {
    const { user, password } = credentials();
    return {
      user,
      mailer: createTransport({
        host: smtpHost,
        port: smtpPort,
        secure: true,
        auth: { user, pass: password },
        connectionTimeout: 10_000,
        greetingTimeout: 10_000,
        socketTimeout: 30_000,
      }),
    };
  };

  return {
    verify: async () => {
      try {
        const { mailer } = createMailer();
        await mailer.verify();
      } catch (error) {
        throw safeSmtpError(error);
      }
    },
    sendMail: async (message) => {
      try {
        const { user, mailer } = createMailer();
        return await mailer.sendMail({
          ...message,
          from: `AVONEX <${user}>`,
        });
      } catch (error) {
        throw safeSmtpError(error);
      }
    },
  };
};

const smtpTransport = createGmailSmtpTransport();

export const verifySmtpConfiguration = async (
  transport = smtpTransport,
  env = process.env,
  logger = console
) => {
  if (!env.GMAIL_USER?.trim() || !env.GMAIL_APP_PASSWORD?.trim()) {
    return {
      ready: false,
      message: "GMAIL_USER and GMAIL_APP_PASSWORD are required",
    };
  }
  try {
    await transport.verify();
    return { ready: true, message: "Gmail SMTP configuration ready" };
  } catch (error) {
    logMailFailure(logger, "Gmail SMTP configuration verification failed", error);
    return {
      ready: false,
      message:
        error instanceof Error
          ? `Gmail SMTP configuration verification failed: ${error.name}`
          : "Gmail SMTP configuration verification failed",
    };
  }
};

export const sendOtpEmail = async (
  email,
  otp,
  { transport = smtpTransport, logger = console, env = process.env } = {}
) => {
  try {
    await transport.sendMail({
      from: smtpFromAddress(env),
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
  transport = smtpTransport,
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
      from: smtpFromAddress(env),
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
