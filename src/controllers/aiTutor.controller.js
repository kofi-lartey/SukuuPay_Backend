import { askTutor, getTutorHistory } from "../services/aiTutor.service.js";

export const aiTutorAsk = async (req, res) => {
  try {
    const { token } = req.params;
    const studentId = req.user?.studentId;
    const { lessonId, studyPlanId, lessonIndex, question, socraticMode } = req.body || {};
    const result = await askTutor({ token, studentId, lessonId, studyPlanId, lessonIndex, question, socraticMode });
    res.json({ success: true, data: result });
  } catch (e) {
    res.status(e?.status || 400).json({ success: false, message: e?.message || "Error" });
  }
};

export const aiTutorHistory = async (req, res) => {
  try {
    const { token, lessonId } = req.params;
    const studentId = req.user?.studentId;
    const result = await getTutorHistory({ token, studentId, lessonId });
    res.json({ success: true, data: result });
  } catch (e) {
    res.status(e?.status || 400).json({ success: false, message: e?.message || "Error" });
  }
};

export default { aiTutorAsk, aiTutorHistory };
