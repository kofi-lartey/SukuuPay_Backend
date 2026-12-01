import ApiError from "../utils/ApiError.js";
import { Student } from "../models/studentModel.js";
import { LmsLesson } from "../models/LmsLesson.js";
import { LmsStudyPlan } from "../models/LmsStudyPlan.js";
import { AITutorSession } from "../models/AITutorSession.js";

const DAILY_LIMIT = 20;

const todayKey = () => new Date().toISOString().slice(0, 10);

const resolveLesson = async (lessonId, studyPlanId, lessonIndex) => {
  if (lessonId) {
    const lesson = await LmsLesson.findById(lessonId).lean();
    if (lesson) return { title: lesson.title, content: lesson.content || "" };
  }
  if (studyPlanId) {
    const plan = await LmsStudyPlan.findById(studyPlanId).lean();
    if (plan) {
      // Try to find lesson by ID first
      if (lessonId) {
        const byId = (plan.lessons || []).find((l) => String(l._id) === String(lessonId));
        if (byId) return { title: byId.title, content: byId.content || "", studyPlanId: plan._id };
      }
      const idx = Number.isInteger(lessonIndex) ? lessonIndex : 0;
      const l = (plan.lessons || [])[idx];
      if (l) return { title: l.title, content: l.content || "", studyPlanId: plan._id };
      return { title: plan.title, content: plan.description || "", studyPlanId: plan._id };
    }
  }
  return null;
};

const callGemini = async (prompt) => {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new Error("no key");
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${key}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] }),
  });
  const j = await r.json();
  const text = j?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) throw new Error("empty");
  return text;
};

const callGroq = async (prompt) => {
  const key = process.env.GROQ_API_KEY;
  if (!key) throw new Error("no key");
  const r = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
    body: JSON.stringify({ model: "openai/gpt-oss-20b", messages: [{ role: "user", content: prompt }] }),
  });
  const j = await r.json();
  const text = j?.choices?.[0]?.message?.content;
  if (!text) throw new Error("empty");
  return text;
};

const callKilo = async (prompt) => {
  const key = process.env.KILO_API_KEY;
  if (!key) throw new Error("no key");
  const r = await fetch("https://api.kilo.ai/v1/chat/completions", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
    body: JSON.stringify({ model: "kilo-auto/free", messages: [{ role: "user", content: prompt }] }),
  });
  const j = await r.json();
  const text = j?.choices?.[0]?.message?.content;
  if (!text) throw new Error("empty");
  return text;
};

const callOpenRouter = async (prompt) => {
  const key = process.env.OPENROUTER_API_KEY;
  if (!key) throw new Error("no key");
  const r = await fetch("https://openrouter.ai/api/v1/chat/completions", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
    body: JSON.stringify({ model: "openai/gpt-3.5-turbo", messages: [{ role: "user", content: prompt }] }),
  });
  const j = await r.json();
  const text = j?.choices?.[0]?.message?.content;
  if (!text) throw new Error("empty");
  return text;
};

const providers = [
  { name: "gemini", fn: callGemini },
  { name: "groq", fn: callGroq },
  { name: "kilo", fn: callKilo },
  { name: "openrouter", fn: callOpenRouter },
];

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

export const askTutor = async ({ token, studentId, lessonId, studyPlanId, lessonIndex, question, socraticMode }) => {
  const student = await resolveStudent({ token, studentId });

  const date = todayKey();
  const count = await AITutorSession.countDocuments({ studentId: student._id, date });
  if (count >= DAILY_LIMIT) throw new ApiError("Daily limit reached", 429, "LIMIT_REACHED");

  const lesson = await resolveLesson(lessonId, studyPlanId, lessonIndex);
  const lessonTitle = lesson?.title || "";
  const lessonContent = lesson?.content || "";

  const prompt = socraticMode
    ? `You are an AI tutor using Socratic (guided) mode. Lesson: ${lessonTitle}\n${lessonContent}\n\nStudent question: ${question}\n\nGuide the student with hints and questions rather than giving the direct answer. Provide a helpful answer and a short summary.`
    : `You are an AI tutor. Lesson: ${lessonTitle}\n${lessonContent}\n\nStudent question: ${question}\n\nProvide a helpful answer and a short summary.`;

  let answer = "";
  let provider = "";
  for (const p of providers) {
    try {
      answer = await p.fn(prompt);
      provider = p.name;
      break;
    } catch (e) {
      continue;
    }
  }
  if (!answer) throw new ApiError("AI providers unavailable", 503, "UNAVAILABLE");

  const summary = answer.length > 200 ? answer.slice(0, 200) + "..." : answer;

  await AITutorSession.create({
    studentId: student._id,
    lessonId: lessonId || null,
    studyPlanId: lesson?.studyPlanId || studyPlanId || null,
    lessonTitle,
    question,
    answer,
    provider,
    date,
  });

  return { answer, provider, summary, remaining: DAILY_LIMIT - (count + 1) };
};

export const getTutorHistory = async ({ token, studentId, lessonId }) => {
  const student = await resolveStudent({ token, studentId });

  const sessions = await AITutorSession.find({ studentId: student._id, lessonId })
    .sort({ createdAt: 1 })
    .lean();

  return sessions;
};

export default { askTutor, getTutorHistory };
