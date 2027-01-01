import { verifyAuthToken } from "../services/authService.js";

/**
 * Extract bearer token from Authorization header.
 */
export function extractBearerToken(req) {
  const authHeader = req.headers.authorization || "";
  if (authHeader.startsWith("Bearer ")) {
    return authHeader.slice(7).trim();
  }
  return null;
}

/**
 * Require a valid, non-expired, non-revoked JWT auth token.
 */
export function requireAuth(req, res, next) {
  // Never permit authentication bypass in production environments
  if (process.env.NODE_ENV !== "production" && process.env.AUTH_DISABLED === "true") {
    req.user = {
      id: "local_guest",
      name: "Local User",
      email: "guest@legallens.local",
    };
    return next();
  }

  const token = extractBearerToken(req);
  if (!token) {
    return res.status(401).json({
      success: false,
      error: "Authentication required. Please sign in.",
    });
  }

  const decoded = verifyAuthToken(token);
  if (!decoded) {
    return res.status(401).json({
      success: false,
      error: "Session is invalid or expired. Please sign in again.",
    });
  }

  req.user = decoded;
  req.authToken = token;
  next();
}

export default { requireAuth, extractBearerToken };
