import { createHmac, randomBytes } from "node:crypto";

export const hashOrganizationCode = (
  code,
  secret = process.env.ORGANIZATION_CODE_HASH_SECRET || process.env.JWT_SECRET
) => {
  if (!secret) throw new Error("JWT_SECRET is required for organization access credentials");
  return createHmac("sha256", secret)
    .update(`organization-code:${code}`)
    .digest("hex");
};

export const hashOrganizationMembershipCode = (
  code,
  secret = process.env.ORGANIZATION_MEMBERSHIP_CODE_HASH_SECRET ||
    process.env.JWT_SECRET
) => {
  if (!secret) throw new Error("JWT_SECRET is required for organization membership codes");
  return createHmac("sha256", secret)
    .update(`organization-membership-code:${String(code).trim().toUpperCase()}`)
    .digest("hex");
};

export const generateOrganizationMembershipCode = () =>
  `AVM-${randomBytes(24).toString("base64url").toUpperCase()}`;
