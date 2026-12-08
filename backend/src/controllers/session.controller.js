import User from "../models/User.js";
import sessionService, {
  clearRefreshTokenCookie,
  durationToMs,
  hashToken,
  refreshTokenCookieName,
  setRefreshTokenCookie,
} from "../services/session.service.js";
import generateToken from "../utils/generateToken.js";
import {
  disconnectTokenSockets,
  disconnectUserSockets,
} from "../realtime/tracking.socket.js";

const refreshTokenTtl = () => durationToMs(process.env.REFRESH_TOKEN_TTL || "30d");

export const createLogoutController = ({
  sessions = sessionService,
  disconnectSockets = disconnectTokenSockets,
  logger = console,
} = {}) => async (req, res) => {
  try {
    if (req.authToken) {
      await sessions.revoke(req.authToken, req.authTokenExpiresAt);
      await disconnectSockets(hashToken(req.authToken));
    }
    await sessions.revokeRefreshToken(req.cookies?.[refreshTokenCookieName]);
    clearRefreshTokenCookie(res);
    return res.status(200).json({
      success: true,
      message: "Signed out successfully",
    });
  } catch (error) {
    logger.error("Logout error:", error.message);
    clearRefreshTokenCookie(res);
    return res.status(500).json({
      success: false,
      message: "Unable to revoke this session",
    });
  }
};

export const createRefreshController = ({
  sessions = sessionService,
  UserModel = User,
  tokenGenerator = generateToken,
  now = () => new Date(),
  logger = console,
} = {}) => async (req, res) => {
  const refreshToken = req.cookies?.[refreshTokenCookieName];
  if (!refreshToken) {
    clearRefreshTokenCookie(res);
    return res.status(401).json({ success: false, message: "Session expired" });
  }

  try {
    const existing = await sessions.getRefreshSession(refreshToken);
    if (!existing) {
      clearRefreshTokenCookie(res);
      return res.status(401).json({ success: false, message: "Session expired" });
    }

    if (existing.revokedAt || existing.expiresAt <= now()) {
      await sessions.rotateRefreshToken(
        refreshToken,
        new Date(now().getTime() + refreshTokenTtl())
      );
      clearRefreshTokenCookie(res);
      return res.status(401).json({ success: false, message: "Session expired" });
    }

    const user = await UserModel.findById(existing.user).select("+authVersion");
    if (
      !user ||
      user.role === "platformIdentityReviewer" ||
      user.isActive === false ||
      (user.authVersion ?? 0) !== existing.authVersion
    ) {
      await sessions.revokeRefreshFamily(existing.familyId);
      clearRefreshTokenCookie(res);
      return res.status(401).json({ success: false, message: "Session expired" });
    }

    const expiresAt = new Date(now().getTime() + refreshTokenTtl());
    const rotation = await sessions.rotateRefreshToken(refreshToken, expiresAt);
    if (rotation.status !== "rotated") {
      clearRefreshTokenCookie(res);
      return res.status(401).json({ success: false, message: "Session expired" });
    }

    const token = tokenGenerator(
      user._id.toString(),
      user.authVersion ?? 0,
      rotation.mfaVerified === true ? { mfaVerified: true } : {}
    );
    setRefreshTokenCookie(res, rotation.token, refreshTokenTtl());
    return res.status(200).json({ success: true, token });
  } catch (error) {
    logger.error("Session refresh failed:", error instanceof Error ? error.name : "UnknownError");
    return res.status(503).json({
      success: false,
      message: "Unable to refresh your session right now",
    });
  }
};

export const createLogoutAllController = ({
  sessions = sessionService,
  UserModel = User,
  disconnectSockets = disconnectUserSockets,
  logger = console,
} = {}) => async (req, res) => {
  try {
    await UserModel.updateOne({ _id: req.user._id }, { $inc: { authVersion: 1 } });
    await sessions.revokeAllRefreshTokens(req.user._id);
    if (req.authToken && req.authTokenExpiresAt) {
      await sessions.revoke(req.authToken, req.authTokenExpiresAt);
      await disconnectTokenSockets(hashToken(req.authToken));
    }
    await disconnectSockets(req.user._id.toString());
    clearRefreshTokenCookie(res);
    return res.status(200).json({
      success: true,
      message: "Signed out from all devices",
    });
  } catch (error) {
    logger.error("Logout-all error:", error.message);
    return res.status(500).json({
      success: false,
      message: "Unable to revoke all sessions",
    });
  }
};

const logoutUser = createLogoutController();
export const refreshSession = createRefreshController();
export const logoutAllSessions = createLogoutAllController();

export default logoutUser;
