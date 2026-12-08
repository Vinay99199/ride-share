import {
  createCipheriv,
  createHash,
  createDecipheriv,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";

const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

const getEncryptionKey = (value = process.env.MFA_ENCRYPTION_KEY) => {
  if (typeof value !== "string" || !/^[a-f0-9]{64}$/i.test(value)) {
    throw new Error("MFA_ENCRYPTION_KEY must be a 32-byte hexadecimal key");
  }
  return Buffer.from(value, "hex");
};

const base32Encode = (input) => {
  let bits = 0;
  let value = 0;
  let output = "";
  for (const byte of input) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += alphabet[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) output += alphabet[(value << (5 - bits)) & 31];
  return output;
};

const base32Decode = (input) => {
  let bits = 0;
  let value = 0;
  const output = [];
  for (const char of input.replace(/=+$/g, "").toUpperCase()) {
    const index = alphabet.indexOf(char);
    if (index < 0) throw new Error("Invalid authenticator secret");
    value = (value << 5) | index;
    bits += 5;
    if (bits >= 8) {
      output.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(output);
};

export const generateTotpSecret = () => base32Encode(randomBytes(20));

export const encryptMfaSecret = (secret, keyValue) => {
  const key = getEncryptionKey(keyValue);
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([
    cipher.update(secret, "utf8"),
    cipher.final(),
  ]);
  return [iv, cipher.getAuthTag(), encrypted]
    .map((part) => part.toString("hex"))
    .join(".");
};

export const decryptMfaSecret = (payload, keyValue) => {
  const [ivHex, tagHex, encryptedHex] = String(payload || "").split(".");
  if (!ivHex || !tagHex || !encryptedHex) {
    throw new Error("Invalid encrypted authenticator secret");
  }
  const decipher = createDecipheriv(
    "aes-256-gcm",
    getEncryptionKey(keyValue),
    Buffer.from(ivHex, "hex")
  );
  decipher.setAuthTag(Buffer.from(tagHex, "hex"));
  return Buffer.concat([
    decipher.update(Buffer.from(encryptedHex, "hex")),
    decipher.final(),
  ]).toString("utf8");
};

const totpForStep = (secret, step) => {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const digest = createHmac("sha1", base32Decode(secret))
    .update(counter)
    .digest();
  const offset = digest[digest.length - 1] & 15;
  const binary =
    ((digest[offset] & 127) << 24) |
    ((digest[offset + 1] & 255) << 16) |
    ((digest[offset + 2] & 255) << 8) |
    (digest[offset + 3] & 255);
  return String(binary % 1_000_000).padStart(6, "0");
};

export const verifyTotp = (secret, code, now = Date.now(), lastUsedStep = -1) => {
  if (typeof code !== "string" || !/^\d{6}$/.test(code)) return null;
  const currentStep = Math.floor(now / 30_000);
  const candidate = Buffer.from(code);
  for (const step of [currentStep, currentStep - 1, currentStep + 1]) {
    if (step <= lastUsedStep) continue;
    const expected = Buffer.from(totpForStep(secret, step));
    if (candidate.length === expected.length && timingSafeEqual(candidate, expected)) {
      return step;
    }
  }
  return null;
};

export const hashRecoveryCode = (code) =>
  createHash("sha256")
    .update(code.trim().toLowerCase().replace(/-/g, ""))
    .digest("hex");

export const generateRecoveryCodes = (count = 10) =>
  Array.from({ length: count }, () => {
    const raw = randomBytes(8).toString("hex");
    return `${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8, 12)}-${raw.slice(12)}`;
  });

export const totpUri = ({ secret, email, issuer = "AVONEX" }) => {
  const label = encodeURIComponent(`${issuer}:${email}`);
  const query = new URLSearchParams({
    secret,
    issuer,
    algorithm: "SHA1",
    digits: "6",
    period: "30",
  });
  return `otpauth://totp/${label}?${query.toString()}`;
};
