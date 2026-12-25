import PDFDocument from "pdfkit";
import fs from "fs";
import path from "path";
import { GRADE_BANDS, gradeForScore } from "../../utils/gradeBands.js";
import { CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET, CLOUDINARY_UPLOAD_FOLDER } from "../../config/env.js";
import { cloudinary } from "../../utils/cloudinary.js";

/**
 * Report-card PDF — a single-page, print-ready A4 terminal report.
 *
 * Layout (top to bottom), per the school template:
 *   1. dark top-left block with school logo + name; large "REPORT CARD" title
 *      top-right with term/academic year
 *   2. student photo, name, class, ID; right side average, position, attendance,
 *      next-term reopening date
 *   3. subjects table (dark header, alternating rows) with Class(30)/Exam(70)/
 *      Total(100)/Grade/Position/Remark
 *   4. grading key + overall total in a dark box
 *   5. conduct / interest / class teacher / head teacher remarks
 *   6. signature lines + school stamp space
 *   7. school phone/address/email, then a dark bottom band with the system logo
 *      and "Powered by [System Name]"
 *
 * Every value comes from the card/student; missing data renders "Not yet
 * available". An unapproved card carries a diagonal watermark.
 *
 * Fonts: Poppins is registered when present at POppins paths (see FONTS below)
 * and falls back to Helvetica otherwise, so the document always renders.
 */

// ── Template configuration ────────────────────────────────────────────────
// School/system identity is passed in by the caller from settings. These
// defaults are only used when a caller omits a field; empty values are hidden
// by the renderer rather than printed as bracketed placeholders.
const SCHOOL = {
  name: "",
  address: "",
  email: "",
  phone: "",
  motto: "",
  logoPath: null,
};

const SYSTEM = {
  name: "",
  logoPath: null, // e.g. <backend>/public/images/sukuupay-logo.png
};

// TODO(accent): sample from the school logo.
const ACCENT = "#1b5e20";

const NOT_AVAILABLE = "Not yet available";

// Poppins TTFs. Drop the real files into Backend/fonts/ and they are used;
// otherwise the builder falls back to Helvetica so it never fails to render.
const FONTS = {
  regular: process.env.POPPINS_REGULAR || path.resolve("fonts/Poppins-Regular.ttf"),
  bold: process.env.POPPINS_BOLD || path.resolve("fonts/Poppins-Bold.ttf"),
};

const isCloudinaryConfigured = () =>
  Boolean(CLOUDINARY_CLOUD_NAME && CLOUDINARY_API_KEY && CLOUDINARY_API_SECRET);

const UPLOAD_TIMEOUT_MS = 20000;

const uploadWithTimeout = (promise, timeoutMs = UPLOAD_TIMEOUT_MS) =>
  Promise.race([
    promise,
    new Promise((_, reject) =>
      setTimeout(() => reject(new Error("Cloudinary upload timed out")), timeoutMs)
    ),
  ]);

/** A value or the explicit "not yet available" placeholder. */
const value = (v, fallback = NOT_AVAILABLE) =>
  v === undefined || v === null || v === "" ? fallback : v;

/** Grade letter for a 0–100 total using the shared, non-overlapping scale. */
const gradeFor = (total) => {
  if (total === null || total === undefined || Number.isNaN(Number(total))) return NOT_AVAILABLE;
  return gradeForScore(Number(total));
};

/**
 * Trim a settings value so empty/absent ones disappear instead of printing
 * brackets. Returns "" when there is nothing meaningful to show.
 */
const clean = (v) => (v === undefined || v === null ? "" : String(v).trim());

/** Read a file that must exist, returning null when it does not. */
const tryRead = (p) => {
  if (!p) return null;
  try {
    return fs.existsSync(p) ? fs.readFileSync(p) : null;
  } catch {
    return null;
  }
};

/**
 * Fetch a Cloudinary image URL (e.g. student.studentImage) into a Buffer so
 * pdfkit can embed it. Returns null on any failure so a missing/unreachable
 * photo degrades to the placeholder instead of failing the whole card.
 */
const fetchImageBuffer = async (url) => {
  if (!url) return null;
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    return Buffer.from(await res.arrayBuffer());
  } catch {
    return null;
  }
};

/**
 * Register Poppins (or fall back) and return the font names to use.
 * Returns { regular, bold, custom }.
 */
const setupFonts = (doc) => {
  const reg = tryRead(FONTS.regular);
  const bold = tryRead(FONTS.bold);
  if (reg) doc.registerFont("Poppins", FONTS.regular);
  if (bold) doc.registerFont("Poppins-Bold", FONTS.bold);
  const custom = Boolean(reg || bold);
  return {
    regular: custom ? "Poppins" : "Helvetica",
    bold: custom ? "Poppins-Bold" : "Helvetica-Bold",
    custom,
  };
};

export const generateReportCardPdf = async (card, { school, student, system } = {}) => {
  // School identity comes from the caller (settings). When absent we fall back
  // to the service defaults; the renderer hides any field that is empty.
  const schoolName = clean(school?.name || school?.schoolName || SCHOOL.name);
  const schoolAddress = clean(school?.address || SCHOOL.address);
  const schoolEmail = clean(school?.email || SCHOOL.email);
  const schoolPhone = clean(school?.phone || SCHOOL.phone);
  const schoolMotto = clean(school?.motto || SCHOOL.motto);

  // System branding comes from the settings passed in, else the module default.
  const systemName = clean(system?.name || SYSTEM.name);
  const systemLogoPath = system?.logoPath || SYSTEM.logoPath;

  const resolvedSchool = {
    name: schoolName,
    address: schoolAddress,
    email: schoolEmail,
    phone: schoolPhone,
    motto: schoolMotto,
    logoPath: school?.logoPath || SCHOOL.logoPath,
    systemLogoPath,
  };
  const resolvedStudent = student || card.studentId || {};

  // Total denominator: 100 × the number of subjects.
  const subjectCount = Array.isArray(card.subjects) ? card.subjects.length : 0;
  const totalMax = subjectCount > 0 ? 100 * subjectCount : null;

  // Fetch the photo before opening the doc so the render body stays synchronous.
  const photoBuffer = resolvedStudent.studentImage
    ? await fetchImageBuffer(resolvedStudent.studentImage)
    : null;

  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: "A4", margin: 0 });
    const chunks = [];
    doc.on("data", (c) => chunks.push(c));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    const FONT = setupFonts(doc);
    const PAGE_W = doc.page.width;
    const PAGE_H = doc.page.height;
    const MARGIN = 40;
    const CONTENT_W = PAGE_W - MARGIN * 2;
    const ink = "#1f2937";
    const muted = "#4b5563";
    const faint = "#6b7280";
    const line = "#d1d5db";
    const rowShade = "#f3f4f6";
    const dark = "#111827";
    const onDark = "#ffffff";
    const accent = ACCENT;
    const isPreview = Boolean(card.isPreview);

    // All drawing is absolute-positioned with an explicit y cursor so the
    // document never triggers pdfkit's auto-pagination (which is what used to
    // spill a report onto many pages). Everything is sized to fit one page.
    let y = 0;

    if (isPreview) {
      doc.save();
      doc.translate(PAGE_W / 2, PAGE_H / 2);
      doc.rotate(-Math.PI / 7);
      // Size the watermark so the full string stays inside the page when
      // rotated: its horizontal extent must fit the page diagonal.
      const angle = Math.PI / 7;
      const maxWidth = Math.min(PAGE_W, PAGE_H) / Math.cos(angle) - 80;
      doc.font(FONT.bold).fontSize(26).fillColor(accent).opacity(0.14);
      const full = "UNAPPROVED PREVIEW: NOT PUBLISHED TO PARENTS";
      let w = doc.widthOfString(full);
      while (w > maxWidth && doc.fontSize() > 10) {
        doc.fontSize(doc.fontSize() - 1);
        w = doc.widthOfString(full);
      }
      // Center without an extra indent (indent + center double-shifts and clips).
      doc.text(full, { align: "center", width: maxWidth });
      doc.restore();
    }

    // ── 1. Header: dark block (logo + name) top-left, REPORT CARD title top-right ──
    const blockH = 96;
    doc.rect(MARGIN, 40, CONTENT_W * 0.58, blockH).fill(dark);
    if (resolvedSchool.logoPath) {
      const buf = tryRead(resolvedSchool.logoPath);
      if (buf) { try { doc.image(buf, MARGIN + 14, 54, { width: 54, height: 54 }); } catch { /* skip */ } }
    }
    if (schoolName) {
      doc.font(FONT.bold).fontSize(16).fillColor(onDark)
        .text(schoolName, MARGIN + 80, 56, { width: CONTENT_W * 0.58 - 94 });
    }
    if (schoolMotto) {
      doc.font(FONT.regular).fontSize(8.5).fillColor("#d1d5db")
        .text(`Motto: ${schoolMotto}`, MARGIN + 80, 82, { width: CONTENT_W * 0.58 - 94 });
    }
    doc.font(FONT.bold).fontSize(26).fillColor(dark)
      .text("REPORT CARD", MARGIN + CONTENT_W * 0.6, 52, { width: CONTENT_W * 0.4 - 10, align: "right" });
    doc.font(FONT.regular).fontSize(11).fillColor(muted)
      .text(`${clean(card.term) ? `${clean(card.term)}  \u00b7  ` : ""}${clean(card.academicYear) ? clean(card.academicYear) : NOT_AVAILABLE}`,
        MARGIN + CONTENT_W * 0.6, 84, { width: CONTENT_W * 0.4 - 10, align: "right" });

    // ── 2. Student details: photo + name/class/ID; right: metrics ──
    y = 40 + blockH + 10;
    const detH = 92;
    doc.rect(MARGIN, y, CONTENT_W, detH).fill("#ffffff").stroke(line);

    const photoW = 84;
    const photoH = 92;
    const photoX = MARGIN + 14;
    const photoY = y + 6;
    if (photoBuffer) {
      try { doc.image(photoBuffer, photoX, photoY, { width: photoW, height: photoH, fit: "cover", align: "center", valign: "center" }); }
      catch {
        doc.roundedRect(photoX, photoY, photoW, photoH, 6).stroke(line);
        doc.font(FONT.regular).fontSize(9).fillColor(faint).text("No photo", photoX, photoY + photoH / 2 - 8, { width: photoW, align: "center" });
      }
    } else {
      doc.roundedRect(photoX, photoY, photoW, photoH, 6).stroke(line);
      doc.font(FONT.regular).fontSize(9).fillColor(faint).text("No photo", photoX, photoY + photoH / 2 - 8, { width: photoW, align: "center" });
    }

    const infoX = photoX + photoW + 16;
    const infoW = CONTENT_W - (photoW + 30);
    doc.font(FONT.bold).fontSize(15).fillColor(ink).text(value(resolvedStudent.studentName || card.studentName), infoX, y + 14, { width: infoW });
    doc.font(FONT.regular).fontSize(10.5).fillColor(muted)
      .text(`${value(resolvedStudent.studentId || card.studentId)}  \u00b7  ${value(card.className)}`, infoX, y + 38, { width: infoW });

    const metX = MARGIN + CONTENT_W * 0.62;
    const metW = MARGIN + CONTENT_W - metX - 10;
    // A student with no scores must not show 0% or a guessed grade.
    const hasScores = subjectCount > 0 && card.average != null;
    const metrics = [
      ["Average", value(hasScores ? `${card.average}%` : null)],
      ["Position", value(card.position != null ? String(card.position) : null)],
      ["Attendance", value(card.attendance?.total ? `${card.attendance.present ?? 0} / ${card.attendance.total}` : null)],
    ];
    let my = y + 12;
    for (const [label, val] of metrics) {
      doc.font(FONT.bold).fontSize(8).fillColor(accent).text(label.toUpperCase(), metX, my, { width: metW });
      doc.font(FONT.regular).fontSize(11).fillColor(ink).text(val, metX, my + 11, { width: metW });
      my += 24;
    }

    // ── 3. Subjects table ──
    y = y + detH + 18;
    doc.font(FONT.bold).fontSize(14).fillColor(ink).text("Subjects", MARGIN, y);
    y += 20;
    const headY = y;
    const colDefs = [
      { label: "Subject", w: 0, align: "left" },
      { label: "Class (30)", w: 62, align: "center" },
      { label: "Exam (70)", w: 62, align: "center" },
      { label: "Total (100)", w: 74, align: "center" },
      { label: "Grade", w: 52, align: "center" },
      { label: "Position", w: 62, align: "center" },
      { label: "Remark", w: 0, align: "left" },
    ];
    const fixedW = colDefs.filter((c) => c.w).reduce((a, c) => a + c.w, 0);
    const flex = CONTENT_W - fixedW - 12;
    colDefs[0].w = Math.max(80, flex - 90);
    colDefs[6].w = Math.max(60, CONTENT_W - fixedW - colDefs[0].w - 6);
    let x = MARGIN;
    const colXs = colDefs.map((c) => { const cx = x; x += c.w + 6; return cx; });

    doc.rect(MARGIN, headY, CONTENT_W, 24).fill(dark);
    colDefs.forEach((c, i) => {
      doc.font(FONT.bold).fontSize(9).fillColor(onDark)
        .text(c.label, colXs[i] + 3, headY + 7, { width: c.w - 6, align: c.align });
    });

    const subjects = Array.isArray(card.subjects) ? card.subjects : [];
    // Keep the whole report on one page: cap rendered rows and note the rest.
    const MAX_ROWS = 12;
    const renderedSubjects = subjects.slice(0, MAX_ROWS);
    const hiddenCount = subjects.length - renderedSubjects.length;
    const rowH = subjects.length > 14 ? 13 : subjects.length > 8 ? 16 : 20;
    let y2 = headY + 24;
    if (subjects.length === 0) {
      doc.rect(MARGIN, y2, CONTENT_W, rowH * 2).fill("#ffffff").stroke(line);
      doc.font(FONT.regular).fontSize(10).fillColor(faint)
        .text("No subjects compiled yet.", MARGIN + 8, y2 + 8, { width: CONTENT_W - 16 });
      y2 += rowH * 2;
    } else {
      renderedSubjects.forEach((subj, i) => {
        const bg = i % 2 === 1 ? rowShade : "#ffffff";
        doc.rect(MARGIN, y2, CONTENT_W, rowH).fill(bg).stroke(line);
        const classScore = subj.classScore ?? subj.score ?? null;
        const examScore = subj.examScore ?? null;
        const total = subj.totalScore ?? subj.score ?? null;
        const grade = subj.grade || gradeFor(total);
        const remark = subj.remark ?? subj.comments ?? null;
        const cells = [
          value(subj.subject, NOT_AVAILABLE),
          classScore != null ? String(classScore) : NOT_AVAILABLE,
          examScore != null ? String(examScore) : NOT_AVAILABLE,
          total != null ? String(total) : NOT_AVAILABLE,
          value(grade, NOT_AVAILABLE),
          subj.subjectPosition != null ? String(subj.subjectPosition) : NOT_AVAILABLE,
          value(remark, NOT_AVAILABLE),
        ];
        colDefs.forEach((c, j) => {
          doc.font(FONT.regular).fontSize(9).fillColor(ink)
            .text(cells[j], colXs[j] + 3, y2 + 5, { width: c.w - 6, align: c.align });
        });
        y2 += rowH;
      });
    }

    if (hiddenCount > 0) {
      doc.rect(MARGIN, y2, CONTENT_W, rowH).fill("#eef2f7").stroke(line);
      doc.font(FONT.regular).fontSize(9).fillColor(muted)
        .text(`+ ${hiddenCount} more subject${hiddenCount === 1 ? "" : "s"} not shown`, MARGIN + 8, y2 + 5, { width: CONTENT_W - 16 });
      y2 += rowH;
    }

    // ── 4. Grading key + overall total in a dark box ──
    y = y2 + 10;
    doc.font(FONT.bold).fontSize(10).fillColor(muted).text("Grading scale", MARGIN, y);
    // Non-overlapping bands from the shared scale, descending. The highest band
    // runs to 100; each lower band runs to (higher min - 1) so ranges never overlap.
    const bands = [...GRADE_BANDS].sort((a, b) => b.min - a.min);
    const keyColW = CONTENT_W / bands.length;
    bands.forEach((g, i) => {
      const higher = bands[i - 1]?.min;
      const low = higher ? higher - 1 : 100;
      doc.font(FONT.regular).fontSize(9).fillColor(muted)
        .text(`${g.grade}: ${g.min}\u2013${low}`, MARGIN + i * keyColW, y + 14, { width: keyColW - 6 });
    });

    const totalLabel = hasScores ? `${card.average} / ${totalMax}` : null;
    const overallGrade = hasScores ? (card.grade || gradeFor(card.average)) : null;
    const boxY = y + 28;
    const boxH = 40;
    doc.rect(MARGIN, boxY, CONTENT_W, boxH).fill(dark);
    doc.font(FONT.bold).fontSize(12).fillColor(onDark)
      .text("Overall total", MARGIN + 14, boxY + 12, { width: 200 });
    doc.font(FONT.bold).fontSize(16).fillColor(onDark)
      .text(value(totalLabel, NOT_AVAILABLE), MARGIN + 220, boxY + 10, { width: 240 });
    doc.font(FONT.bold).fontSize(12).fillColor(onDark)
      .text(`Grade ${value(overallGrade, NOT_AVAILABLE)}`, MARGIN + CONTENT_W - 220, boxY + 12, { width: 206, align: "right" });

    // ── 5. Remarks ──
    y = boxY + boxH + 10;
    const boxH2 = 46;
    const gap = 8;
    const halfW = (CONTENT_W - gap) / 2;
    const remarkBox = (title, body, bx, by, w, withSignature = false) => {
      doc.rect(bx, by, w, boxH2).fill("#ffffff").stroke(line);
      doc.font(FONT.bold).fontSize(10).fillColor(accent).text(title, bx + 8, by + 5, { width: w - 16 });
      doc.font(FONT.regular).fontSize(9.5).fillColor(ink)
        .text(value(body, NOT_AVAILABLE), bx + 8, by + 19, { width: w - 16, height: boxH2 - 40 });
      if (withSignature) {
        doc.moveTo(bx + 8, by + boxH2 - 18).lineTo(bx + w / 2 - 8, by + boxH2 - 18).strokeColor(line).stroke();
        doc.moveTo(bx + w / 2 + 8, by + boxH2 - 18).lineTo(bx + w - 8, by + boxH2 - 18).strokeColor(line).stroke();
        doc.font(FONT.regular).fontSize(8).fillColor(faint)
          .text("Signature", bx + 8, by + boxH2 - 15, { width: w / 2 - 16 })
          .text("Date", bx + w / 2 + 8, by + boxH2 - 15, { width: w / 2 - 16 });
      }
    };
    remarkBox("Conduct", card.conduct, MARGIN, y, halfW, false);
    remarkBox("Interest", card.interest, MARGIN + halfW + gap, y, halfW, false);
    remarkBox("Class Teacher's Remark", card.teacherRemark?.text, MARGIN, y + boxH2 + gap, halfW, true);
    remarkBox("Head Teacher's Remark", card.headRemark?.text, MARGIN + halfW + gap, y + boxH2 + gap, halfW, true);

    // ── 6. Signatures + school stamp ──
    y = y + (boxH2 + gap) * 2 + 10;
    doc.font(FONT.bold).fontSize(10).fillColor(muted).text("School stamp", MARGIN, y, { width: 160 });
    doc.rect(MARGIN, y + 14, 130, 44).stroke(line);
    doc.font(FONT.regular).fontSize(9).fillColor(muted).text("Next term reopening date:", MARGIN + 160, y + 20, { width: 260 });
    doc.moveTo(MARGIN + 160, y + 38).lineTo(MARGIN + 440, y + 38).strokeColor(line).stroke();

    // ── 7. School contact + dark footer band flush with the bottom edge ──
    const contactParts = [resolvedSchool.phone, resolvedSchool.address, resolvedSchool.email].filter(Boolean);
    if (contactParts.length > 0) {
      doc.font(FONT.regular).fontSize(9).fillColor(faint)
        .text(contactParts.join("  \u00b7  "), MARGIN, PAGE_H - 70, { width: CONTENT_W, align: "center" });
    }

    const bandH = 40;
    const bandY = PAGE_H - bandH; // flush with the bottom edge (no bottom margin)
    doc.rect(0, bandY, PAGE_W, bandH).fill(dark);
    const sysLogo = resolvedSchool.systemLogoPath ? tryRead(resolvedSchool.systemLogoPath) : null;
    if (sysLogo) { try { doc.image(sysLogo, MARGIN + 6, bandY + 9, { width: 40, height: 22 }); } catch { /* skip */ } }
    doc.font(FONT.regular).fontSize(10).fillColor("#d1d5db")
      .text(`Powered by ${value(systemName, "")}`, MARGIN + 56, bandY + 14, { width: CONTENT_W - 56, align: "center" });

    doc.end();
  });
};


export const uploadReportCardPdf = async (buffer, { student, term, academicYear }) => {
  if (!buffer || !Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw new Error("Report card PDF buffer is empty");
  }
  if (!isCloudinaryConfigured()) {
    throw new Error("Cloudinary is not configured");
  }

  const publicId = `report-card-${student?.studentId || "student"}-${String(
    term || "term"
  )
    .replace(/\s/g, "")
    .toLowerCase()}-${String(academicYear || "").replace(/\//g, "")}-${Date.now()}`;

  const result = await uploadWithTimeout(
    new Promise((resolve, reject) => {
      cloudinary.v2.uploader.upload(
        `data:application/pdf;base64,${buffer.toString("base64")}`,
        {
          folder: CLOUDINARY_UPLOAD_FOLDER,
          public_id: publicId,
          resource_type: "raw",
          type: "upload",
          overwrite: true,
        },
        (error, res) => (error ? reject(error) : resolve(res))
      );
    })
  );

  return { url: result.secure_url, publicId: result.public_id };
};