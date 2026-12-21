import mongoose from "mongoose";

const lessonPlanSchema = new mongoose.Schema(
  {
    schoolId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "School",
      required: true,
      index: true,
    },
    teacherId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    classId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Class",
      required: true,
      index: true,
    },
    subjectId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Subject",
      required: true,
      index: true,
    },
    termId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Term",
      required: true,
      index: true,
    },
    weekNumber: { type: Number, required: true, min: 1, max: 14 },
    status: {
      type: String,
      enum: ["DRAFT", "SUBMITTED", "APPROVED", "RETURNED"],
      default: "DRAFT",
      index: true,
    },
    submittedAt: { type: Date, default: null },
    reviewedAt: { type: Date, default: null },
    reviewerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    reviewComment: { type: String, default: "", trim: true },
    classSize: { type: Number, default: null },
  },
  { timestamps: true }
);

lessonPlanSchema.index(
  { teacherId: 1, classId: 1, subjectId: 1, weekNumber: 1, termId: 1 },
  { unique: true }
);

export const LessonPlan = mongoose.model("LessonPlan", lessonPlanSchema);
