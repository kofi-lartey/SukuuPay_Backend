import mongoose from "mongoose";

const noteSchema = new mongoose.Schema(
  {
    studentId: { type: mongoose.Schema.Types.ObjectId, ref: "Student", required: true, index: true },
    lessonId: { type: mongoose.Schema.Types.ObjectId, ref: "LmsLesson", required: true, index: true },
    studyPlanId: { type: mongoose.Schema.Types.ObjectId, ref: "LmsStudyPlan", default: null },
    content: { type: String, default: "" },
  },
  { timestamps: true }
);

noteSchema.index({ studentId: 1, lessonId: 1 }, { unique: true });

export const LmsNote = mongoose.model("LmsNote", noteSchema);
export default LmsNote;
