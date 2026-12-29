import TaskReminder from "../models/TaskReminder.js";
import { verifyActionToken, generateActionToken, escapeHtml } from "../utils/tokenGenerator.js";
import { cancelTaskJobs, scheduleTaskReminders } from "../config/agenda.js";
import { isConnected } from "../config/db.js";
import documentSessionService from "../services/documentSessionService.js";
import { nanoid } from "nanoid";

// Memory storage fallback for tasks when DB is offline
const memoryTasks = new Map();
// Bounded, expiring replay protection for one-time action tokens (LL-017)
const MAX_CONSUMED_TOKENS = 1000;
const TOKEN_REPLAY_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const consumedActionTokens = new Map();

function pruneConsumedTokens(now = Date.now()) {
  for (const [k, exp] of consumedActionTokens.entries()) {
    if (now >= exp) consumedActionTokens.delete(k);
  }
  while (consumedActionTokens.size >= MAX_CONSUMED_TOKENS) {
    const oldest = consumedActionTokens.keys().next().value;
    if (oldest) consumedActionTokens.delete(oldest);
    else break;
  }
}

/**
 * Register tasks created during document analysis when DB is offline
 */
export function registerMemoryTasks(tasks = []) {
  for (const task of tasks) {
    const id = task._id ? task._id.toString() : task.id;
    if (id) {
      memoryTasks.set(id, task);
    }
  }
}

/**
 * Purge all in-memory tasks for a given sessionId (Kill Switch)
 */
export function purgeMemoryTasks(sessionId) {
  let removed = 0;
  for (const [id, task] of memoryTasks.entries()) {
    if (task.sessionId === sessionId) {
      memoryTasks.delete(id);
      removed++;
    }
  }
  return removed;
}

/**
 * GET /api/tasks/action
 * Handles expiring, replay-resistant one-click HMAC action URLs from emails.
 */
export async function handleAction(req, res) {
  const { taskId, action, token, hours = 24 } = req.query;

  // 1. Verify HMAC cryptographic signature & expiration
  const isValid = verifyActionToken(taskId, action, token);
  if (!isValid) {
    return res.status(403).send(renderActionHtml({
      title: "Action Verification Failed",
      message: "This action link is invalid, altered, or expired.",
      status: "ERROR",
    }));
  }

  // 2. Bounded, expiring replay protection for single-use "done" action tokens (LL-017)
  pruneConsumedTokens();
  const tokenKey = `${taskId}:${action}:${token}`;
  if (action === "done" && consumedActionTokens.has(tokenKey)) {
    return res.status(409).send(renderActionHtml({
      title: "Action Already Completed",
      message: "This one-click action link has already been used.",
      status: "ERROR",
    }));
  }

  let taskDoc = null;
  if (isConnected()) {
    try {
      taskDoc = await TaskReminder.findById(taskId);
    } catch (e) {
      console.warn(e.message);
    }
  }

  if (!taskDoc) {
    taskDoc = memoryTasks.get(taskId);
  }

  if (!taskDoc) {
    return res.status(404).send(renderActionHtml({
      title: "Reminder Not Found",
      message: "This reminder may have expired or been purged.",
      status: "ERROR",
    }));
  }

  // Validate reminder expiry before processing any action (LL-017)
  if (taskDoc.expiresAt && Date.now() >= new Date(taskDoc.expiresAt).getTime()) {
    return res.status(410).send(renderActionHtml({
      title: "Reminder Expired",
      message: "This reminder has passed its retention window and can no longer be updated.",
      status: "ERROR",
    }));
  }

  if (action === "done") {
    // Atomic idempotent transition when MongoDB is connected
    if (isConnected() && taskDoc.save) {
      const updated = await TaskReminder.findOneAndUpdate(
        { _id: taskId, status: { $ne: "COMPLETED" } },
        { $set: { status: "COMPLETED" } },
        { new: true }
      );
      if (!updated) {
        consumedActionTokens.set(tokenKey, Date.now() + TOKEN_REPLAY_TTL_MS);
        return res.status(409).send(renderActionHtml({
          title: "Action Already Completed",
          message: "This obligation has already been marked completed.",
          status: "ERROR",
        }));
      }
      consumedActionTokens.set(tokenKey, Date.now() + TOKEN_REPLAY_TTL_MS);
      await cancelTaskJobs(taskId).catch((err) => {
        console.warn("⚠️ [Tasks] Could not confirm Agenda cancel:", err.message);
      });
      taskDoc = updated;
    } else {
      if (taskDoc.status === "COMPLETED") {
        consumedActionTokens.set(tokenKey, Date.now() + TOKEN_REPLAY_TTL_MS);
        return res.status(409).send(renderActionHtml({
          title: "Action Already Completed",
          message: "This obligation has already been marked completed.",
          status: "ERROR",
        }));
      }
      consumedActionTokens.set(tokenKey, Date.now() + TOKEN_REPLAY_TTL_MS);
      taskDoc.status = "COMPLETED";
      memoryTasks.set(taskId, taskDoc);
    }

    return res.send(renderActionHtml({
      title: "Task Marked as Completed",
      message: `The obligation "<strong>${escapeHtml(taskDoc.task.title)}</strong>" has been recorded as satisfied. Remaining email dispatches have been cancelled.`,
      status: "COMPLETED",
    }));
  }

  if (action === "snooze") {
    const snoozeHours = Math.min(168, Math.max(1, Number(hours) || 24));
    const snoozedUntil = new Date(Date.now() + snoozeHours * 60 * 60 * 1000);
    taskDoc.status = "SNOOZED";
    taskDoc.snoozedUntil = snoozedUntil;

    if (isConnected() && taskDoc.save) {
      await taskDoc.save();
    } else {
      memoryTasks.set(taskId, taskDoc);
    }

    return res.send(renderActionHtml({
      title: `Reminder Snoozed for ${snoozeHours} Hours`,
      message: `We will nudge you again on <strong>${escapeHtml(snoozedUntil.toLocaleString("en-IN", { timeZone: "Asia/Kolkata" }))}</strong> regarding "${escapeHtml(taskDoc.task.title)}".`,
      status: "SNOOZED",
    }));
  }

  return res.status(400).send(renderActionHtml({
    title: "Unknown Action",
    message: "Requested action is not supported.",
    status: "ERROR",
  }));
}

/**
 * GET /api/tasks
 * Returns ONLY tasks owned by the authenticated user.
 */
export async function getTasks(req, res) {
  const { sessionId } = req.query;
  const userId = req.user.id;

  // If a specific sessionId is requested, verify ownership first
  if (sessionId) {
    const session = documentSessionService.getSession(String(sessionId));
    if (session && session.ownerId !== userId) {
      return res.status(403).json({
        success: false,
        error: "Forbidden: You do not have access to tasks for this session.",
      });
    }
  }

  if (isConnected()) {
    try {
      const query = { ownerId: userId };
      if (sessionId) query.sessionId = String(sessionId);
      const tasks = await TaskReminder.find(query).sort({ "task.deadline": 1 }).lean();
      return res.json({
        success: true,
        tasks: tasks.map(formatTaskResponse),
      });
    } catch (err) {
      console.warn("⚠️ [Tasks] DB query error:", err.message);
    }
  }

  const now = Date.now();
  const memoryList = Array.from(memoryTasks.values()).filter((t) => {
    if (t.expiresAt && now >= new Date(t.expiresAt).getTime()) {
      memoryTasks.delete(t._id?.toString() || t.id);
      return false;
    }
    if (t.ownerId !== userId) return false;
    if (sessionId && t.sessionId !== String(sessionId)) return false;
    return true;
  });

  return res.json({ success: true, tasks: memoryList.map(formatTaskResponse) });
}

/**
 * POST /api/tasks
 * Create custom reminder scoped to authenticated user.
 */
export async function createTask(req, res) {
  const { sessionId = "", title, deadline, clauseRef, recipientEmail } = req.body || {};
  const userId = req.user.id;

  if (!title || typeof title !== "string" || !title.trim() || title.length > 200) {
    return res.status(400).json({ success: false, error: "A valid task title (1–200 chars) is required." });
  }
  if (!deadline) {
    return res.status(400).json({ success: false, error: "A valid deadline timestamp is required." });
  }

  const deadlineDate = new Date(deadline);
  if (Number.isNaN(deadlineDate.getTime())) {
    return res.status(400).json({ success: false, error: "Invalid deadline date format." });
  }

  // If linked to a document session, verify ownership
  if (sessionId) {
    const session = documentSessionService.getSession(String(sessionId));
    if (session && session.ownerId !== userId) {
      return res.status(403).json({
        success: false,
        error: "Forbidden: Cannot attach a reminder to another user's document session.",
      });
    }
  }

  const tempId = `task_${Date.now()}_${nanoid(6)}`;
  const doneToken = generateActionToken(tempId, "done");
  const snoozeToken = generateActionToken(tempId, "snooze");

  const tTime = deadlineDate.getTime();
  const schedule = [
    { type: "3_DAYS_BEFORE", runAt: new Date(tTime - 72 * 60 * 60 * 1000), sent: false },
    { type: "1_DAY_BEFORE", runAt: new Date(tTime - 24 * 60 * 60 * 1000), sent: false },
    { type: "5_HOURS_BEFORE", runAt: new Date(tTime - 5 * 60 * 60 * 1000), sent: false },
  ];

  const taskData = {
    sessionId: sessionId || `sess_custom_${userId}`,
    ownerId: userId,
    recipientEmail: recipientEmail || req.user.email || process.env.SMTP_USER || "user@example.com",
    documentName: "User Created Milestone",
    task: {
      title: title.trim(),
      clauseRef: clauseRef ? String(clauseRef).slice(0, 120) : "User Milestone",
      description: "Custom task added from LegalLens Radar",
      deadline: deadlineDate,
      financialImpact: "Operational compliance deadline",
    },
    schedule,
    status: "PENDING",
    actionTokens: { doneToken, snoozeToken },
    expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
  };

  if (isConnected()) {
    try {
      const taskDoc = new TaskReminder(taskData);
      taskDoc.actionTokens.doneToken = generateActionToken(taskDoc._id.toString(), "done");
      taskDoc.actionTokens.snoozeToken = generateActionToken(taskDoc._id.toString(), "snooze");
      await taskDoc.save();
      await scheduleTaskReminders(taskDoc);
      return res.status(201).json({ success: true, task: formatTaskResponse(taskDoc) });
    } catch (err) {
      console.warn("⚠️ [Tasks] DB save notice:", err.message);
    }
  }

  const memoryItem = { ...taskData, _id: tempId };
  memoryTasks.set(tempId, memoryItem);
  return res.status(201).json({ success: true, task: formatTaskResponse(memoryItem) });
}

/**
 * PATCH /api/tasks/:id/toggle
 * Toggle completed state strictly for the owning user.
 */
export async function toggleTask(req, res) {
  const { id } = req.params;
  const userId = req.user.id;

  if (isConnected()) {
    try {
      const taskDoc = await TaskReminder.findById(id);
      if (taskDoc) {
        if (taskDoc.ownerId !== userId) {
          return res.status(403).json({
            success: false,
            error: "Forbidden: You do not have permission to modify this task.",
          });
        }
        taskDoc.status = taskDoc.status === "COMPLETED" ? "PENDING" : "COMPLETED";
        await taskDoc.save();
        if (taskDoc.status === "COMPLETED") {
          await cancelTaskJobs(id);
        }
        return res.json({ success: true, task: formatTaskResponse(taskDoc) });
      }
    } catch (e) {
      console.warn("⚠️ [Tasks] DB toggle notice:", e.message);
    }
  }

  const memTask = memoryTasks.get(id);
  if (!memTask) {
    return res.status(404).json({
      success: false,
      error: "Task not found or has expired.",
    });
  }

  if (memTask.ownerId !== userId) {
    return res.status(403).json({
      success: false,
      error: "Forbidden: You do not have permission to modify this task.",
    });
  }

  memTask.status = memTask.status === "COMPLETED" ? "PENDING" : "COMPLETED";
  memoryTasks.set(id, memTask);
  return res.json({ success: true, task: formatTaskResponse(memTask) });
}

/**
 * Test helper: reset in-memory tasks store.
 */
export function _resetMemoryTasks() {
  memoryTasks.clear();
  consumedActionTokens.clear();
}

function formatTaskResponse(st) {
  const id = st._id ? st._id.toString() : st.id;
  const deadline = st.task?.deadline ? new Date(st.task.deadline) : new Date();
  return {
    id,
    title: st.task?.title || "Contract Task",
    clause: st.task?.clauseRef || "General",
    date: deadline.toLocaleDateString("en-IN", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    }).toUpperCase(),
    time: deadline.toLocaleTimeString("en-IN", {
      hour: "2-digit",
      minute: "2-digit",
    }) + " IST",
    impact: st.task?.financialImpact || "Notice requirement",
    tone: st.task?.title?.toLowerCase().includes("termination") ? "coral" : "amber",
    status: st.status || "PENDING",
  };
}

function renderActionHtml({ title, message, status }) {
  const isSuccess = status === "COMPLETED" || status === "SNOOZED";
  const badgeColor = isSuccess ? "#bef264" : "#f87171";
  const badgeBg = isSuccess ? "rgba(190, 242, 100, 0.15)" : "rgba(248, 113, 113, 0.15)";
  const safeTitle = escapeHtml(title);

  return `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${safeTitle} — LegalLens</title>
  <style>
    body { margin: 0; background: #0b0f17; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; color: #e6edf3; display: flex; align-items: center; justify-content: center; min-height: 100vh; padding: 20px; }
    .card { background: #131926; border: 1px solid #1f293d; border-radius: 16px; padding: 40px; max-width: 480px; width: 100%; box-shadow: 0 20px 50px rgba(0,0,0,0.5); text-align: center; }
    .icon { width: 54px; height: 54px; border-radius: 50%; background: ${badgeBg}; color: ${badgeColor}; display: inline-flex; align-items: center; justify-content: center; font-size: 24px; font-weight: bold; margin-bottom: 20px; border: 1px solid ${badgeColor}; }
    h1 { font-size: 22px; margin: 0 0 12px 0; color: #ffffff; letter-spacing: -0.4px; }
    p { font-size: 14px; color: #8b949e; line-height: 1.6; margin: 0 0 28px 0; }
    .btn { display: inline-block; background: #bef264; color: #0a0e18; text-decoration: none; padding: 12px 28px; border-radius: 8px; font-weight: 700; font-size: 14px; transition: opacity 0.2s; }
    .btn:hover { opacity: 0.9; }
    .seal { margin-top: 30px; font-size: 12px; color: #484f58; }
  </style>
</head>
<body>
  <div class="card">
    <div class="icon">${isSuccess ? "✓" : "✕"}</div>
    <h1>${safeTitle}</h1>
    <p>${message}</p>
    <a href="${escapeHtml(process.env.FRONTEND_URL || "http://localhost:3000")}" class="btn">Open LegalLens Workspace</a>
    <div class="seal">LegalLens Zero-Persistent Document Intelligence · Ephemeral Session</div>
  </div>
</body>
</html>
  `;
}

export default {
  handleAction,
  getTasks,
  createTask,
  toggleTask,
  registerMemoryTasks,
  purgeMemoryTasks,
  _resetMemoryTasks,
};
