import nodemailer from "nodemailer";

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

export const smtpFromAddress = () =>
  process.env.SMTP_FROM || `"AVONEX" <${process.env.EMAIL_USER}>`;

export const verifySmtpConfiguration = async (
  transport = transporter,
  env = process.env
) => {
  if (!env.EMAIL_USER || !env.EMAIL_PASS) {
    return { ready: false, message: "EMAIL_USER and EMAIL_PASS are required" };
  }
  try {
    await transport.verify();
    return { ready: true, message: "SMTP transport verified" };
  } catch (error) {
    return {
      ready: false,
      message:
        error instanceof Error
          ? `SMTP verification failed: ${error.name}`
          : "SMTP verification failed",
    };
  }
};

export const sendOtpEmail = async (email, otp) => {
  try {
    const info = await transporter.sendMail({
      from: smtpFromAddress(),
      to: email,
      subject: "AVONEX - Email Verification OTP",
      text: `Your AVONEX verification OTP is ${otp}. It expires in 10 minutes.`,
    });

    console.log("OTP email sent");
  } catch (error) {
    console.error(
      "OTP email failed:",
      error instanceof Error ? error.name : "UnknownError"
    );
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
}, { transport = transporter, fromAddress = smtpFromAddress() } = {}) => {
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
    console.error(
      "Organization email failed:",
      error instanceof Error ? error.name : "UnknownError"
    );
    throw error;
  }
};
