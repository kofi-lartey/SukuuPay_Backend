import express from "express";
import { aiTutorAsk, aiTutorHistory } from "../controllers/aiTutor.controller.js";
import { getNoteController, saveNoteController } from "../controllers/lmsNote.controller.js";
import { authenticate, authorize } from "../middleware/authenticate.js";

const router = express.Router();

// Public pay-link access (token identifies the student) — mounted at /pay
router.post("/:token/ai-tutor/ask", aiTutorAsk);
router.get("/:token/ai-tutor/history/:lessonId", aiTutorHistory);
router.post("/:token/ai-tutor/lms-note/:lessonId", saveNoteController);
router.get("/:token/ai-tutor/lms-note/:lessonId", getNoteController);

// Authenticated student portal access (JWT identifies the student) — mounted at root
router.post("/ai-tutor/ask", authenticate, authorize("student"), aiTutorAsk);
router.get("/ai-tutor/history/:lessonId", authenticate, authorize("student"), aiTutorHistory);
router.post("/ai-tutor/lms-note/:lessonId", authenticate, authorize("student"), saveNoteController);
router.get("/ai-tutor/lms-note/:lessonId", authenticate, authorize("student"), getNoteController);

export default router;
