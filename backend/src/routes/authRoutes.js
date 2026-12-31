import { Router } from "express";
import {
  register,
  login,
  getMe,
  requestEmailVerification,
  confirmEmailVerification,
  logout,
} from "../controllers/authController.js";
import { requireAuth } from "../middleware/authMiddleware.js";
import { createRateLimiter } from "../middleware/securityMiddleware.js";

const router = Router();

const authLimiter = createRateLimiter({
  windowMs: 60_000,
  max: 20,
  message: "Too many authentication attempts. Please wait a minute and try again.",
});

router.post("/register", authLimiter, register);
router.post("/login", authLimiter, login);
router.get("/me", requireAuth, getMe);
router.post("/request-email-verification", requireAuth, authLimiter, requestEmailVerification);
router.post("/verify-email", authLimiter, confirmEmailVerification);
router.post("/logout", requireAuth, logout);

export default router;
