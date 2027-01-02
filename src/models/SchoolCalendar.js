import mongoose from "mongoose";

const termEntrySchema = new mongoose.Schema(
  {
    number: { type: Number, required: true, min: 1, max: 4 },
    opensAt: { type: Date, required: true },
    closesAt: { type: Date, required: true },
  },
  { _id: false }
);

const schoolCalendarSchema = new mongoose.Schema(
  {
    schoolId: { type: mongoose.Schema.Types.ObjectId, ref: "School", required: true, index: true },
    year: { type: Number, required: true, min: 2000, max: 2100 },
    termCount: { type: Number, default: 3, min: 1, max: 4 },
    terms: { type: [termEntrySchema], default: [] },
    opensAt: { type: Date, required: true },
    closesAt: { type: Date, required: true },
    reopensAt: { type: Date, required: true },
    status: {
      type: String,
      enum: ["upcoming", "active", "closing", "vacated", "reopening"],
      default: "upcoming",
      index: true,
    },
    closingEventId: { type: mongoose.Schema.Types.ObjectId, ref: "CalendarEvent", default: null },
    reopeningEventId: { type: mongoose.Schema.Types.ObjectId, ref: "CalendarEvent", default: null },
    closingNotifiedAt: { type: Date, default: null },
    reopeningNotifiedAt: { type: Date, default: null },
    lastEditedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
  },
  { timestamps: true }
);

schoolCalendarSchema.index({ schoolId: 1, year: 1 }, { unique: true });

schoolCalendarSchema.set("toJSON", {
  virtuals: true,
  transform: (_doc, ret) => {
    delete ret.__v;
    return ret;
  },
});

export const SchoolCalendar = mongoose.model("SchoolCalendar", schoolCalendarSchema);
export default SchoolCalendar;
