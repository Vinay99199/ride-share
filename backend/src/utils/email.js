import nodemailer from "nodemailer";

const emailAddressPattern = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi;
const sensitiveAssignmentPattern =
  /\b(password|passwd|pass|secret|token|authorization)\s*[:=]\s*("[^"]*"|'[^']*'|[^\s,;]+)/gi;
const smtpCommands = new Set([
  "AUTH",
  "AUTH LOGIN",
  "AUTH PLAIN",
  "AUTH XOAUTH2",
  "CONNECT",
  "CONN",
  "DATA",
  "EHLO",
  "HELO",
  "MAIL FROM",
  "QUIT",
  "RCPT TO",
  "STARTTLS",
  "VERIFY",
]);

const transporter = process.env.SMTP_HOST
  ? nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: Number(process.env.SMTP_PORT || 587),
      secure: process.env.SMTP_SECURE === "true",
      auth: {
        user: process.env.EMAIL_USER,
        pass: process.env.EMAIL_PASS,
      },
      connectionTimeout: 10000,
      greetingTimeout: 10000,
      socketTimeout: 10000,
    })
  : nodemailer.createTransport({
      service: "gmail",
      auth: {
        user: process.env.EMAIL_USER,
        pass: process.env.EMAIL_PASS,
      },
      connectionTimeout: 10000,
      greetingTimeout: 10000,
      socketTimeout: 10000,
    });

export const smtpFromAddress = (env = process.env) =>
  env.SMTP_FROM || `"AVONEX" <${env.EMAIL_USER}>`;

const sanitizeIdentifier = (value) =>
  typeof value === "string" && /^[A-Za-z][A-Za-z0-9_-]{0,40}$/.test(value)
    ? value
    : null;

const sanitizeCommand = (value) => {
  if (typeof value !== "string") return null;
  const command = value.trim().toUpperCase();
  return smtpCommands.has(command) ? command : null;
};

const sanitizeErrorMessage = (value, { env, sensitiveValues }) => {
  if (typeof value !== "string") return null;
  let message = value;
  const values = [
    env.EMAIL_USER,
    env.EMAIL_PASS,
    env.SMTP_USER,
    env.SMTP_USERNAME,
    env.SMTP_PASS,
    env.SMTP_PASSWORD,
    env.SMTP_FROM,
    ...sensitiveValues,
  ]
    .filter((item) => typeof item === "string" && item.length > 0)
    .sort((left, right) => right.length - left.length);

  for (const sensitiveValue of values) {
    message = message.split(sensitiveValue).join("[REDACTED]");
  }

  return message
    .replace(/\bhttps?:\/\/[^\s<>"']+/gi, "[REDACTED_URL]")
    .replace(emailAddressPattern, "[REDACTED_EMAIL]")
    .replace(/\b\d{6}\b/g, "[REDACTED_OTP]")
    .replace(/\bAV[A-Z]{1,4}-[A-Z0-9_-]+\b/gi, "[REDACTED_CODE]")
    .replace(/\b[A-Za-z0-9_-]{32,}\b/g, "[REDACTED_TOKEN]")
    .replace(/\bAUTH\s+(?:PLAIN|LOGIN|XOAUTH2)\s+\S+/gi, "AUTH [REDACTED]")
    .replace(sensitiveAssignmentPattern, "$1=[REDACTED]")
    .slice(0, 500);
};

const logMailFailure = (
  logger,
  event,
  error,
  { env = process.env, sensitiveValues = [] } = {}
) => {
  if (typeof logger?.error !== "function") return;
  const responseCode = Number(error?.responseCode);
  logger.error(event, {
    errorName: sanitizeIdentifier(error?.name) || "UnknownError",
    errorCode: sanitizeIdentifier(error?.code),
    smtpResponseCode:
      Number.isInteger(responseCode) && responseCode >= 100 && responseCode <= 599
        ? responseCode
        : null,
    command: sanitizeCommand(error?.command),
    message: sanitizeErrorMessage(error?.message, { env, sensitiveValues }),
  });
};

export const verifySmtpConfiguration = async (
  transport = transporter,
  env = process.env,
  logger = console
) => {
  if (!env.EMAIL_USER || !env.EMAIL_PASS) {
    return { ready: false, message: "EMAIL_USER and EMAIL_PASS are required" };
  }
  try {
    await transport.verify();
    return { ready: true, message: "SMTP transport verified" };
  } catch (error) {
    logMailFailure(logger, "SMTP verification failed", error, { env });
    return {
      ready: false,
      message:
        error instanceof Error
          ? `SMTP verification failed: ${error.name}`
          : "SMTP verification failed",
    };
  }
};

export const sendOtpEmail = async (
  email,
  otp,
  { transport = transporter, logger = console, env = process.env } = {}
) => {
  try {
    const info = await transport.sendMail({
      from: smtpFromAddress(env),
      to: email,
      subject: "AVONEX - Email Verification OTP",
      text: `Your AVONEX verification OTP is ${otp}. It expires in 10 minutes.`,
    });

    console.log("OTP email sent");
  } catch (error) {
    logMailFailure(logger, "OTP email failed", error, {
      env,
      sensitiveValues: [email, otp],
    });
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
  transport = transporter,
  logger = console,
  env = process.env,
  fromAddress = smtpFromAddress(env),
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
      throw Object.assign(new Error("SMTP provider did not accept the recipient"), {
        code: "EMAIL_RECIPIENT_REJECTED",
      });
    }
    return info;
  } catch (error) {
    logMailFailure(logger, "Organization email failed", error, {
      env,
      sensitiveValues: [to, subject, heading, message, actionText, actionUrl],
    });
    throw error;
  }
};
