const developmentOrigins = [
  "http://localhost:5173",
  "http://127.0.0.1:5173",
  "http://localhost:4173",
  "http://127.0.0.1:4173",
];

export const parseClientOrigins = (
  value,
  { requireHttps = false, variableName = "CLIENT_URL" } = {}
) => {
  if (typeof value !== "string" || !value.trim()) {
    throw new Error(`${variableName} must contain at least one allowed origin`);
  }

  return [...new Set(value.split(",").map((entry) => entry.trim()))].map(
    (origin) => {
      let parsed;
      try {
        parsed = new URL(origin);
      } catch {
        throw new Error(`${variableName} must contain valid origins`);
      }
      if (
        !["http:", "https:"].includes(parsed.protocol) ||
        parsed.origin !== origin ||
        (requireHttps && parsed.protocol !== "https:")
      ) {
        throw new Error(`${variableName} must contain valid HTTPS origins`);
      }
      return origin;
    }
  );
};

export const configureTrustedProxy = (app, env = process.env) => {
  app.set("trust proxy", env.NODE_ENV === "production" ? 1 : false);
};

export const getAllowedOrigins = (env = process.env) => {
  if (env.CLIENT_URL?.trim()) {
    return parseClientOrigins(env.CLIENT_URL, {
      requireHttps: env.NODE_ENV === "production",
    });
  }
  return env.NODE_ENV === "production" ? [] : developmentOrigins;
};

export const createOriginValidator = (env = process.env) => {
  const allowedOrigins = new Set(getAllowedOrigins(env));
  return (origin, callback) => {
    if (!origin || allowedOrigins.has(origin)) {
      return callback(null, true);
    }
    const error = new Error("Origin is not allowed");
    error.statusCode = 403;
    return callback(error);
  };
};

export const validateEnvironment = (env = process.env) => {
  const missing = ["MONGO_URI", "JWT_SECRET", "REFRESH_TOKEN_SECRET"].filter(
    (name) => typeof env[name] !== "string" || !env[name].trim()
  );
  if (missing.length) {
    throw new Error(`Missing required environment variables: ${missing.join(", ")}`);
  }
  if (env.JWT_SECRET === env.REFRESH_TOKEN_SECRET) {
    throw new Error("JWT_SECRET and REFRESH_TOKEN_SECRET must be different");
  }
  if (
    env.MFA_ENCRYPTION_KEY?.trim() &&
    !/^[a-f0-9]{64}$/i.test(env.MFA_ENCRYPTION_KEY)
  ) {
    throw new Error("MFA_ENCRYPTION_KEY must be a 32-byte hexadecimal key");
  }
  if (env.REFRESH_TOKEN_SECRET.length < 32) {
    throw new Error("REFRESH_TOKEN_SECRET must be at least 32 characters");
  }

  const port = env.PORT === undefined ? 5000 : Number(env.PORT);
  if (!Number.isSafeInteger(port) || port < 1 || port > 65535) {
    throw new Error("PORT must be an integer between 1 and 65535");
  }

  if (env.NODE_ENV === "production") {
    for (const name of ["JWT_SECRET", "REFRESH_TOKEN_SECRET"]) {
      if (env[name].length < 32) {
        throw new Error(`${name} must be at least 32 characters in production`);
      }
    }
    const clientOrigins = parseClientOrigins(env.CLIENT_URL, { requireHttps: true });
    const frontendOrigins = parseClientOrigins(env.FRONTEND_URL, {
      requireHttps: true,
      variableName: "FRONTEND_URL",
    });
    if (
      frontendOrigins.length !== 1 ||
      !clientOrigins.includes(frontendOrigins[0])
    ) {
      throw new Error("FRONTEND_URL must be one of the CLIENT_URL origins");
    }
    const missingEmailSettings = [
      "EMAIL_USER",
      "EMAIL_PASS",
      "ORGANIZATION_CODE_HASH_SECRET",
      "ORGANIZATION_MEMBERSHIP_CODE_HASH_SECRET",
      "MFA_ENCRYPTION_KEY",
    ].filter(
      (name) => typeof env[name] !== "string" || !env[name].trim()
    );
    if (missingEmailSettings.length) {
      throw new Error(
        `Missing required environment variables: ${missingEmailSettings.join(", ")}`
      );
    }
    if (env.ORGANIZATION_CODE_HASH_SECRET.length < 32) {
      throw new Error(
        "ORGANIZATION_CODE_HASH_SECRET must be at least 32 characters in production"
      );
    }
    if (env.ORGANIZATION_MEMBERSHIP_CODE_HASH_SECRET.length < 32) {
      throw new Error(
        "ORGANIZATION_MEMBERSHIP_CODE_HASH_SECRET must be at least 32 characters in production"
      );
    }
    if (
      env.ORGANIZATION_MEMBERSHIP_CODE_HASH_SECRET === env.ORGANIZATION_CODE_HASH_SECRET ||
      env.ORGANIZATION_MEMBERSHIP_CODE_HASH_SECRET === env.JWT_SECRET
    ) {
      throw new Error(
        "ORGANIZATION_MEMBERSHIP_CODE_HASH_SECRET must be separate from other production secrets"
      );
    }
    if (!/^[a-f0-9]{64}$/i.test(env.MFA_ENCRYPTION_KEY)) {
      throw new Error("MFA_ENCRYPTION_KEY must be a 32-byte hexadecimal key");
    }
    if (
      env.SMTP_PORT !== undefined &&
      (!/^\d+$/.test(env.SMTP_PORT) ||
        Number(env.SMTP_PORT) < 1 ||
        Number(env.SMTP_PORT) > 65535)
    ) {
      throw new Error("SMTP_PORT must be an integer between 1 and 65535");
    }
    if (
      env.SMTP_SECURE !== undefined &&
      !["true", "false"].includes(env.SMTP_SECURE)
    ) {
      throw new Error("SMTP_SECURE must be true or false");
    }
  }

  for (const [name, fallback] of [
    ["JWT_ACCESS_TOKEN_TTL", "15m"],
    ["REFRESH_TOKEN_TTL", "30d"],
  ]) {
    const duration = env[name] || fallback;
    if (!/^\d+\s*(s|m|h|d)$/i.test(duration) || Number.parseInt(duration, 10) <= 0) {
      throw new Error(`${name} must be a positive duration using s, m, h, or d`);
    }
  }

  const sameSite = (env.REFRESH_COOKIE_SAME_SITE ||
    (env.NODE_ENV === "production" ? "none" : "lax")).toLowerCase();
  if (
    env.REFRESH_COOKIE_SECURE !== undefined &&
    !["true", "false"].includes(env.REFRESH_COOKIE_SECURE)
  ) {
    throw new Error("REFRESH_COOKIE_SECURE must be true or false");
  }
  const secure =
    env.NODE_ENV === "production" || env.REFRESH_COOKIE_SECURE === "true";
  if (!["strict", "lax", "none"].includes(sameSite)) {
    throw new Error("REFRESH_COOKIE_SAME_SITE must be strict, lax, or none");
  }
  if (sameSite === "none" && !secure) {
    throw new Error("SameSite=None refresh cookies require HTTPS");
  }

  return { port };
};
