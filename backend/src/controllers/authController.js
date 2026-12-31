import {
  registerUser,
  authenticateUser,
  issueAuthToken,
  revokeToken,
  getUserById,
  issueEmailVerificationToken,
  verifyEmailToken,
} from "../services/authService.js";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/**
 * POST /api/auth/register
 */
export async function register(req, res, next) {
  try {
    const { name, email, password } = req.body || {};

    if (!name || typeof name !== "string" || name.trim().length < 2 || name.trim().length > 80) {
      return res.status(400).json({
        success: false,
        error: "Please provide a valid full name (2–80 characters).",
      });
    }
    if (!email || typeof email !== "string" || !EMAIL_RE.test(email.trim())) {
      return res.status(400).json({
        success: false,
        error: "Please provide a valid email address.",
      });
    }
    if (!password || typeof password !== "string" || password.length < 8 || password.length > 128) {
      return res.status(400).json({
        success: false,
        error: "Password must be between 8 and 128 characters.",
      });
    }

    const user = await registerUser({ name, email, password });
    const { token, expiresAt } = issueAuthToken(user);

    return res.status(201).json({
      success: true,
      user,
      token,
      expiresAt,
    });
  } catch (err) {
    if (err.statusCode === 409) {
      return res.status(409).json({ success: false, error: err.message });
    }
    next(err);
  }
}

/**
 * POST /api/auth/login
 */
export async function login(req, res, next) {
  try {
    const { email, password } = req.body || {};

    if (!email || typeof email !== "string" || !EMAIL_RE.test(email.trim())) {
      return res.status(400).json({
        success: false,
        error: "Please provide a valid email address.",
      });
    }
    if (!password || typeof password !== "string" || password.length === 0) {
      return res.status(400).json({
        success: false,
        error: "Password is required.",
      });
    }

    const user = await authenticateUser({ email, password });
    if (!user) {
      return res.status(401).json({
        success: false,
        error: "Invalid email or password.",
      });
    }

    const { token, expiresAt } = issueAuthToken(user);

    return res.status(200).json({
      success: true,
      user,
      token,
      expiresAt,
    });
  } catch (err) {
    next(err);
  }
}

/**
 * GET /api/auth/me
 */
export async function getMe(req, res) {
  const user = (await getUserById(req.user?.id)) || {
    id: req.user.id,
    name: req.user.name,
    email: req.user.email,
  };
  return res.status(200).json({
    success: true,
    user,
  });
}

/**
 * POST /api/auth/request-email-verification
 */
export async function requestEmailVerification(req, res, next) {
  try {
    const issued = await issueEmailVerificationToken(req.user.id);
    const isProd = process.env.NODE_ENV === "production";
    return res.status(200).json({
      success: true,
      email: issued.email,
      expiresAt: issued.expiresAt,
      deliveryMode: isProd ? "SMTP_REQUIRED_NOT_DISCLOSED" : "DEV_INLINE_TOKEN",
      // Never leak raw verification tokens in production API responses.
      ...(isProd ? {} : { verificationToken: issued.token }),
    });
  } catch (err) {
    if (err.statusCode) {
      return res.status(err.statusCode).json({ success: false, error: err.message });
    }
    next(err);
  }
}

/**
 * POST /api/auth/verify-email
 */
export async function confirmEmailVerification(req, res, next) {
  try {
    const user = await verifyEmailToken(req.body?.token);
    return res.status(200).json({
      success: true,
      user,
      message: "Email ownership verified.",
    });
  } catch (err) {
    if (err.statusCode) {
      return res.status(err.statusCode).json({ success: false, error: err.message });
    }
    next(err);
  }
}

/**
 * POST /api/auth/logout
 */
export function logout(req, res) {
  if (req.user?.jti) {
    revokeToken(req.user.jti, req.user.exp);
  }
  return res.status(200).json({
    success: true,
    message: "Signed out and session token invalidated.",
  });
}

export default { register, login, getMe, requestEmailVerification, confirmEmailVerification, logout };
