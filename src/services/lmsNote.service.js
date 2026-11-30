import ApiError from "../utils/ApiError.js";
import { Student } from "../models/studentModel.js";
import { LmsNote } from "../models/LmsNote.js";

const resolveStudent = async ({ token, studentId }) => {
  let student;
  if (token) {
    student = await Student.findOne({ uniquePayLinkToken: String(token || "").toUpperCase(), deletedAt: null });
    if (!student) throw new ApiError("Invalid link", 404, "NOT_FOUND");
  } else if (studentId) {
    student = await Student.findById(studentId);
    if (!student || student.deletedAt) throw new ApiError("Student not found", 404, "NOT_FOUND");
  } else {
    throw new ApiError("Authentication required", 401, "UNAUTHENTICATED");
  }
  return student;
};

export const getNote = async ({ token, studentId, lessonId }) => {
  const student = await resolveStudent({ token, studentId });
  const note = await LmsNote.findOne({ studentId: student._id, lessonId }).lean();
  return note || { content: "" };
};

export const saveNote = async ({ token, studentId, lessonId, studyPlanId, content }) => {
  const student = await resolveStudent({ token, studentId });
  const note = await LmsNote.findOneAndUpdate(
    { studentId: student._id, lessonId },
    { studyPlanId, content },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  ).lean();
  return note;
};

export default { getNote, saveNote };
