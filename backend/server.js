import dns from "node:dns";
// Resolve SRV records reliably across Windows networks and restricted local/ISP DNS resolvers
try {
  dns.setServers(["8.8.8.8", "1.1.1.1", "8.8.4.4"]);
} catch {
  // Ignore in environments where setServers is restricted
}

import dotenv from "dotenv";
dotenv.config();

import express from "express";
import cors from "cors";
import { connectDB, isConnected } from "./src/config/db.js";
import { validateProductionSecrets } from "./src/config/secrets.js";
import { initAgenda, getAgenda } from "./src/config/agenda.js";
import authRoutes from "./src/routes/authRoutes.js";
import documentRoutes from "./src/routes/documentRoutes.js";
import collectionRoutes from "./src/routes/collectionRoutes.js";
import reviewRoutes from "./src/routes/reviewRoutes.js";
import chatRoutes from "./src/routes/chatRoutes.js";
import taskRoutes from "./src/routes/taskRoutes.js";
import errorHandler from "./src/middleware/errorHandler.js";
import { securityHeaders, createRateLimiter } from "./src/middleware/securityMiddleware.js";

const app = express();
const PORT = process.env.PORT || 5000;

// Security headers (Helmet-equivalent)
app.disable("x-powered-by");
app.use(securityHeaders);

// Strict CORS Configuration
const allowedOrigins = [
  "http://localhost:3000",
  "http://127.0.0.1:3000",
  "http://localhost:5173",
  "http://127.0.0.1:5173",
  process.env.FRONTEND_URL,
].filter(Boolean);

const isPrivateLanOrigin = (origin) =>
  /^https?:\/\/(192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+|172\.(1[6-9]|2\d|3[0-1])\.\d+\.\d+)(:\d+)?$/.test(origin);

app.use(
  cors({
    origin: (origin, callback) => {
      // Allow requests with no origin (e.g. curl, email links, server-to-server)
      if (!origin) return callback(null, true);
      if (
        allowedOrigins.includes(origin) ||
        origin.endsWith(".vercel.app") ||
        (process.env.NODE_ENV !== "production" && isPrivateLanOrigin(origin))
      ) {
        return callback(null, true);
      }
      return callback(new Error("CORS policy: Origin not allowed"), false);
    },
    credentials: true,
    methods: ["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
  })
);

// Rate Limiters (DoS & API-quota protection)
const uploadLimiter = createRateLimiter({
  windowMs: 60_000,
  max: 12,
  message: "Too many document uploads. Please wait a minute before uploading again.",
});
const chatLimiter = createRateLimiter({
  windowMs: 60_000,
  max: 30,
  message: "Too many copilot queries. Please wait a minute and try again.",
});

// Standard parsers
app.use(express.json({ limit: "10mb" }));
app.use(express.urlencoded({ extended: true, limit: "10mb" }));

// Health Check (Liveness)
app.get(["/health", "/api/health"], (_req, res) => {
  res.status(200).json({
    status: "healthy",
    service: "LegalLens Intelligence API",
    uptimeSeconds: Math.floor(process.uptime()),
    databaseConnected: isConnected(),
    timestamp: new Date().toISOString(),
  });
});

// Readiness Check (exposes non-sensitive operational status only)
app.get("/api/ready", (_req, res) => {
  const dbReady = isConnected();
  const isProd = process.env.NODE_ENV === "production";
  const secretsConfigured = Boolean(
    process.env.JWT_SECRET?.length >= 24 &&
    process.env.ACTION_TOKEN_SECRET?.length >= 24 &&
    process.env.RECEIPT_SIGNING_SECRET?.length >= 24
  );
  const ready = isProd ? dbReady && secretsConfigured : true;
  const mem = process.memoryUsage();
  return res.status(ready ? 200 : 503).json({
    ready,
    environment: isProd ? "production" : process.env.NODE_ENV || "development",
    databaseConnected: dbReady,
    authEnforced: isProd || process.env.AUTH_DISABLED !== "true",
    secretsConfigured: isProd ? secretsConfigured : undefined,
    memoryMB: {
      rss: Math.round(mem.rss / 1024 / 1024),
      heapUsed: Math.round(mem.heapUsed / 1024 / 1024),
    },
    uptimeSeconds: Math.floor(process.uptime()),
    timestamp: new Date().toISOString(),
  });
});

// API Routes (with rate limiters)
app.use("/api/auth", authRoutes);
app.use("/api/documents/analyze", uploadLimiter);
app.use("/api/documents/verify-authenticity", uploadLimiter);
app.use("/api/documents", documentRoutes);
app.use("/api/collections", collectionRoutes);
app.use("/api/reviews", reviewRoutes);
app.use("/api/chat", chatLimiter, chatRoutes);
app.use("/api/tasks", taskRoutes);

// Root greeting
app.get("/", (_req, res) => {
  res.send(`
    <html>
      <body style="background: #0b0f17; color: #bef264; font-family: sans-serif; display: flex; align-items: center; justify-content: center; height: 100vh;">
        <div style="text-align: center;">
          <h1>LegalLens Backend API</h1>
          <p style="color: #8b949e;">Decision-Ready Document Intelligence Engine is running.</p>
          <p><a href="/api/health" style="color: #bef264;">Check /api/health</a></p>
        </div>
      </body>
    </html>
  `);
});

// Global Error Handler
app.use(errorHandler);

// Start server
async function startServer() {
  console.log("🚀 [LegalLens] Starting backend services...");
  validateProductionSecrets();

  // Initialize DB and background scheduler
  await connectDB();
  await initAgenda();

  const server = app.listen(PORT, () => {
    console.log(`✨ [LegalLens] Server running on http://localhost:${PORT}`);
    console.log(`📡 [LegalLens] Health check: http://localhost:${PORT}/api/health`);
  });

  server.on("error", (err) => {
    if (err.code === "EADDRINUSE") {
      console.error(
        `❌ [LegalLens] Port ${PORT} is already in use by another process. Kill the process on port ${PORT} or change PORT in .env.`
      );
    } else {
      console.error("❌ [LegalLens] Server error:", err.message);
    }
  });

  // Graceful shutdown
  const gracefulShutdown = async (signal) => {
    console.log(`\n🛑 [LegalLens] Received ${signal}. Shutting down gracefully...`);
    const agenda = getAgenda();
    if (agenda) {
      try {
        await agenda.stop();
        console.log("✅ [Agenda] Scheduler stopped.");
      } catch (e) {
        console.warn(e.message);
      }
    }
    server.close(() => {
      console.log("✅ [HTTP] Server stopped.");
      process.exit(0);
    });
  };

  process.on("SIGINT", () => gracefulShutdown("SIGINT"));
  process.on("SIGTERM", () => gracefulShutdown("SIGTERM"));
}

startServer().catch((err) => {
  console.error("❌ [LegalLens] Fatal server startup error:", err);
  process.exit(1);
});

export default app;
