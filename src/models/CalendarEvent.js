import mongoose from "mongoose";

const calendarEventSchema = new mongoose.Schema(
  {
    schoolId: { type: mongoose.Schema.Types.ObjectId, ref: "School", required: true, index: true },
    year: { type: Number, required: true, min: 2000, max: 2100 },
    kind: { type: String, enum: ["closing", "reopening", "closing_soon", "closing_correction"], required: true, index: true },
    scheduledFor: { type: Date, required: true },
    notificationKey: { type: String, required: true },
    status: { type: String, enum: ["pending", "dispatched", "partially_failed", "failed"], default: "pending", index: true },
    dispatchedAt: { type: Date, default: null },
    counts: {
      inApp: { type: Number, default: 0 },
      sms: { type: Number, default: 0 },
      email: { type: Number, default: 0 },
      skipped: { type: Number, default: 0 },
      failed: { type: Number, default: 0 },
    },
    meta: { type: mongoose.Schema.Types.Mixed, default: {} },
  },
  { timestamps: true }
);

calendarEventSchema.index({ notificationKey: 1 }, { unique: true });

export const CalendarEvent = mongoose.model("CalendarEvent", calendarEventSchema);
export default CalendarEvent;
