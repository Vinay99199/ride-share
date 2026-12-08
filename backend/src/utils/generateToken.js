import jwt from "jsonwebtoken";

const generateToken = (userId, authVersion = 0, assurance = {}) => {
  return jwt.sign(
    {
      id: userId,
      authVersion,
      ...(assurance.mfaVerified === true ? { mfaVerified: true } : {}),
    },
    process.env.JWT_SECRET,
    { expiresIn: process.env.JWT_ACCESS_TOKEN_TTL || "15m" }
  );
};

export default generateToken;