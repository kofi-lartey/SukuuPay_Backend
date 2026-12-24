import mongoose from "mongoose";

const lessonSchema = new mongoose.Schema(
  {
    planId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "LessonPlan",
      required: true,
      index: true,
    },
    day: {
      type: String,
      required: true,
      enum: ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"],
      trim: true,
    },
    duration: { type: String, default: "60 mins", trim: true },
    strand: { type: String, default: "", trim: true },
    subStrand: { type: String, default: "", trim: true },
    contentStandard: { type: String, default: "", trim: true },
    indicator: { type: String, default: "", trim: true },
    lessonNo: { type: String, default: "1 of 2", trim: true },
    performanceIndicator: { type: String, default: "", trim: true },
    coreCompetencies: { type: String, default: "", trim: true },
    references: { type: String, default: "", trim: true },
    keywords: { type: String, default: "", trim: true },
    phase1Html: { type: String, default: "", trim: true },
    phase2Html: { type: String, default: "", trim: true },
    phase3Html: { type: String, default: "", trim: true },
    phase1HtmlDuration: { type: String, default: "", trim: true },
    phase2HtmlDuration: { type: String, default: "", trim: true },
    phase3HtmlDuration: { type: String, default: "", trim: true },
    phase1Resources: { type: String, default: "", trim: true },
    phase2Resources: { type: String, default: "", trim: true },
    phase3Resources: { type: String, default: "", trim: true },
    phase1ResourcesHtml: { type: String, default: "", trim: true },
    phase2ResourcesHtml: { type: String, default: "", trim: true },
    phase3ResourcesHtml: { type: String, default: "", trim: true },
    boardJson: { type: mongoose.Schema.Types.Mixed, default: [] },
  },
  { timestamps: true }
);

lessonSchema.index({ planId: 1, day: 1 });

export const Lesson = mongoose.model("Lesson", lessonSchema);
