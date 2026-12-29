import mongoose from "mongoose";

const taskReminderSchema = new mongoose.Schema(
  {
    sessionId: {
      type: String,
      required: true,
      index: true,
    },
    ownerId: {
      type: String,
      required: true,
      index: true,
    },
    recipientEmail: {
      type: String,
      required: true,
    },
    documentName: {
      type: String,
      default: "Document",
    },
    task: {
      title: {
        type: String,
        required: true,
      },
      clauseRef: {
        type: String,
        default: "",
      },
      description: {
        type: String,
        default: "",
      },
      deadline: {
        type: Date,
        required: true,
      },
      financialImpact: {
        type: String,
        default: "",
      },
    },
    schedule: [
      {
        type: {
          type: String,
          enum: ["3_DAYS_BEFORE", "1_DAY_BEFORE", "5_HOURS_BEFORE", "CUSTOM"],
          default: "CUSTOM",
        },
        runAt: {
          type: Date,
          required: true,
        },
        sent: {
          type: Boolean,
          default: false,
        },
        jobId: {
          type: String,
          default: null,
        },
      },
    ],
    status: {
      type: String,
      enum: ["PENDING", "COMPLETED", "SNOOZED", "EXPIRED"],
      default: "PENDING",
    },
    snoozedUntil: {
      type: Date,
      default: null,
    },
    actionTokens: {
      doneToken: {
        type: String,
        required: true,
      },
      snoozeToken: {
        type: String,
        required: true,
      },
    },
    expiresAt: {
      type: Date,
      default: () => new Date(Date.now() + 24 * 60 * 60 * 1000),
      expires: 0, // Enforce 24-hour TTL retention on document-derived reminders
    },
  },
  { timestamps: true }
);

export const TaskReminder = mongoose.model("TaskReminder", taskReminderSchema, "task_reminders");
export default TaskReminder;
