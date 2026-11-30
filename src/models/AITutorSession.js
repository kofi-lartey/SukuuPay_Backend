import mongoose from "mongoose";

const sessionSchema = new mongoose.Schema(
  {
    studentId: { type: mongoose.Schema.Types.ObjectId, ref: "Student", required: true, index: true },
    lessonId: { type: mongoose.Schema.Types.ObjectId, default: null, index: true },
    studyPlanId: { type: mongoose.Schema.Types.ObjectId, ref: "LmsStudyPlan", default: null },
    lessonTitle: { type: String, default: "" },
    question: { type: String, required: true },
    answer: { type: String, default: "" },
    provider: { type: String, default: "" },
    date: { type: String, required: true, index: true },
  },
  { timestamps: true }
);

export const AITutorSession = mongoose.model("AITutorSession", sessionSchema);
export default AITutorSession;
