import { getNote, saveNote } from "../services/lmsNote.service.js";

export const getNoteController = async (req, res) => {
  try {
    const { token, lessonId } = req.params;
    const studentId = req.user?.studentId;
    const result = await getNote({ token, studentId, lessonId });
    res.json({ success: true, data: result });
  } catch (e) {
    res.status(e?.status || 400).json({ success: false, message: e?.message || "Error" });
  }
};

export const saveNoteController = async (req, res) => {
  try {
    const { token, lessonId } = req.params;
    const studentId = req.user?.studentId;
    const { studyPlanId, content } = req.body || {};
    const result = await saveNote({ token, studentId, lessonId, studyPlanId, content });
    res.json({ success: true, data: result });
  } catch (e) {
    res.status(e?.status || 400).json({ success: false, message: e?.message || "Error" });
  }
};

export default { getNoteController, saveNoteController };
