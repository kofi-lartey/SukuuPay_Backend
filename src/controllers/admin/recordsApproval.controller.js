import {
  compileClassReportsFromGrades,
  setTeacherRemarkForClass,
  setHeadRemarkForClass,
  publishClassReports,
  unpublishClassReports,
  getReportReviewQueue,
  getTeacherReviewQueue,
  getTeacherReviewCard,
} from "../../services/admin/recordsApproval.service.js";
import { School } from "../../models/schoolModel.js";
import { generateReportCardPdf } from "../../services/admin/reportCardPdf.service.js";
import { resolveErrorMessage } from "../../middleware/errorHandler.js";

/**
 * The review-and-publish half of the report card pipeline.
 *
 * The grades-driven counterpart of `controllers/admin/records.controller.js`:
 * that one compiles from a teacher's submitted scores, this one compiles from
 * the class's *approved* grades and adds the review queue, the headmaster's
 * remark, and unpublish. Compile and publish are separate endpoints because
 * they are separate decisions with different people behind them — the headmaster
 * decides the numbers are final and its parents may see them — and one endpoint
 * that did both would publish a half-checked term.
 *
 * Same envelope rules as every controller: token-derived school scope,
 * `resolveErrorMessage` on the error path, audit written by the service.
 */
export const compileClassReportsController = async (req, res) => {
  try {
    const result = await compileClassReportsFromGrades(req.user.schoolId, req.user._id, req.body);
    return res.status(200).json({
      success: true,
      message: `Compiled ${result.compiled} report card${result.compiled === 1 ? "" : "s"} for review`,
      data: result,
    });
  } catch (error) {
    return res.status(error.status || 500).json({
      success: false,
      message: resolveErrorMessage(error),
      ...(error.code ? { code: error.code } : {}),
    });
  }
};

export const setTeacherRemarkController = async (req, res) => {
  try {
    const result = await setTeacherRemarkForClass(req.user.schoolId, req.user._id, req.body);
    return res.status(200).json({
      success: true,
      message: `Updated remark on ${result.updated} report card${result.updated === 1 ? "" : "s"}`,
      data: result,
    });
  } catch (error) {
    return res.status(error.status || 500).json({
      success: false,
      message: resolveErrorMessage(error),
      ...(error.code ? { code: error.code } : {}),
    });
  }
};

export const setHeadRemarkController = async (req, res) => {
  try {
    const result = await setHeadRemarkForClass(req.user.schoolId, req.user._id, req.body);
    return res.status(200).json({
      success: true,
      message: `Updated remark on ${result.updated} report card${result.updated === 1 ? "" : "s"}`,
      data: result,
    });
  } catch (error) {
    return res.status(error.status || 500).json({
      success: false,
      message: resolveErrorMessage(error),
      ...(error.code ? { code: error.code } : {}),
    });
  }
};

export const publishClassReportsController = async (req, res) => {
  try {
    const result = await publishClassReports(req.user.schoolId, req.user._id, req.body);
    return res.status(200).json({
      success: true,
      message: `Published ${result.published} report card${result.published === 1 ? "" : "s"}`,
      data: result,
    });
  } catch (error) {
    return res.status(error.status || 500).json({
      success: false,
      message: resolveErrorMessage(error),
      ...(error.code ? { code: error.code } : {}),
    });
  }
};

export const unpublishClassReportsController = async (req, res) => {
  try {
    const result = await unpublishClassReports(req.user.schoolId, req.user._id, req.body);
    return res.status(200).json({
      success: true,
      message: `Unpublished ${result.unpublished} report card${result.unpublished === 1 ? "" : "s"}`,
      data: result,
    });
  } catch (error) {
    return res.status(error.status || 500).json({
      success: false,
      message: resolveErrorMessage(error),
      ...(error.code ? { code: error.code } : {}),
    });
  }
};

export const getReportReviewQueueController = async (req, res) => {
  try {
    const result = await getReportReviewQueue(req.user.schoolId, req.query);
    return res.status(200).json({
      success: true,
      message: "Review queue loaded",
      data: result,
    });
  } catch (error) {
    return res.status(error.status || 500).json({
      success: false,
      message: resolveErrorMessage(error),
      ...(error.code ? { code: error.code } : {}),
    });
  }
};

export const getTeacherReviewQueueController = async (req, res) => {
  try {
    const result = await getTeacherReviewQueue(
      req.user.schoolId,
      req.user._id,
      req.query
    );
    return res.status(200).json({
      success: true,
      message: "Teacher review queue loaded",
      data: result,
    });
  } catch (error) {
    return res.status(error.status || 500).json({
      success: false,
      message: resolveErrorMessage(error),
      ...(error.code ? { code: error.code } : {}),
    });
  }
};

export const getTeacherReviewCardController = async (req, res) => {
  try {
    const result = await getTeacherReviewCard(req.user.schoolId, req.user._id, {
      recordId: req.params.recordId,
    });
    return res.status(200).json({
      success: true,
      message: "Report card loaded",
      data: result,
    });
  } catch (error) {
    return res.status(error.status || 500).json({
      success: false,
      message: resolveErrorMessage(error),
      ...(error.code ? { code: error.code } : {}),
    });
  }
};

/**
 * Teacher-facing PDF export of one report card under review.
 *
 * Streams the same bytes the parent would receive, but the card is still a
 * draft, so the footer is forced to say it is an unapproved preview rather than
 * printing "Draft". Scope comes from the token, and the service re-asserts
 * teacher→class scope, so a teacher can only export their own classes.
 */
export const getTeacherReviewCardPdfController = async (req, res) => {
  try {
    const card = await getTeacherReviewCard(req.user.schoolId, req.user._id, {
      recordId: req.params.recordId,
    });
    const schoolDoc = await School.findById(req.user.schoolId)
      .select("name schoolName motto phone email address city region")
      .lean();
    const school = schoolDoc
      ? {
          name: schoolDoc.name || schoolDoc.schoolName,
          motto: schoolDoc.motto,
          phone: schoolDoc.phone,
          email: schoolDoc.email,
          address: [schoolDoc.address, schoolDoc.city, schoolDoc.region].filter(Boolean).join(", "),
          logoPath: null,
        }
      : { name: req.user.schoolName, logoPath: null };
    const student = {
      studentName: card.studentName || "",
      studentId: card.studentId || "",
      studentImage: card.student?.studentImage || card.studentImage || null,
    };
    const buffer = await generateReportCardPdf(
      { ...card, publishedAt: null, isPreview: true },
      { school, student, system: { name: process.env.PLATFORM_NAME || "SukuuPay", logoPath: null } }
    );
    const filename = `report-card-${card.studentId || req.params.recordId}.pdf`;
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
    res.setHeader("Content-Length", buffer.length);
    return res.status(200).send(buffer);
  } catch (error) {
    return res.status(error.status || 500).json({
      success: false,
      message: resolveErrorMessage(error),
      ...(error.code ? { code: error.code } : {}),
    });
  }
};
