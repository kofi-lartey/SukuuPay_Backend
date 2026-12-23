import ApiError from "../utils/ApiError.js";
import { Subject } from "../models/Subject.js";
import { log as auditLog } from "../utils/auditService.js";
import { AUDIT_ACTIONS } from "../config/constants.js";

export const assignedSubjectNames = (assignments = []) => [
  ...new Map(
    assignments
      .map((assignment) => String(assignment?.subject || "").trim())
      .filter(Boolean)
      .map((name) => [name.toLocaleLowerCase(), name])
  ).values(),
];

/** List all live subjects for a school, alphabetically by name. */
export const listSubjects = async (schoolId) => {
  return Subject.find({ schoolId, deletedAt: null }).sort({ name: 1 });
};

/** List subjects a teacher may use in lesson plans.
 *
 * Access rule: a teacher with no specific subjects assigned (a Class Teacher,
 * i.e. every assignedClasses entry has an empty `subject`) gets the entire
 * school subject catalogue. A Subject Teacher gets only the subjects they are
 * assigned to.
 *
 * `assignedNames` is empty for a Class Teacher → return all live subjects.
 * Otherwise → return only the subjects whose names appear in `assignedNames`.
 */
export const listSubjectsForTeacher = async (schoolId, assignments = []) => {
  const assignedNames = assignedSubjectNames(assignments);
  const subjects = await listSubjects(schoolId);

  if (assignedNames.length === 0) {
    // Class Teacher: no specific subjects → entire subject list.
    return subjects;
  }

  const allowed = new Set(assignedNames.map((name) => name.toLocaleLowerCase()));
  return subjects.filter((subject) => allowed.has(subject.name.trim().toLocaleLowerCase()));
};

/** Create a subject for a school. Names are unique per school among live rows. */
export const createSubject = async (schoolId, actorUserId, { name, isCustom }) => {
  const subject = new Subject({
    schoolId,
    name,
    isCustom: Boolean(isCustom),
  });
  await subject.save();
  await auditLog({
    action: AUDIT_ACTIONS.SCHOOL_UPDATE,
    entity: "Subject",
    entityId: subject._id,
    userId: actorUserId,
    schoolId,
    meta: { name, isCustom: subject.isCustom },
  });
  return subject;
};

/** Update a subject's name and/or custom flag. */
export const updateSubject = async (
  schoolId,
  subjectId,
  actorUserId,
  { name, isCustom }
) => {
  const subject = await Subject.findOne({
    _id: subjectId,
    schoolId,
    deletedAt: null,
  });
  if (!subject) throw new ApiError("Subject not found", 404, "NOT_FOUND");
  if (name !== undefined) subject.name = name;
  if (isCustom !== undefined) subject.isCustom = isCustom;
  await subject.save();
  await auditLog({
    action: AUDIT_ACTIONS.SCHOOL_UPDATE,
    entity: "Subject",
    entityId: subject._id,
    userId: actorUserId,
    schoolId,
    meta: { name, isCustom },
  });
  return subject;
};

/** Soft-delete a subject by stamping deletedAt. */
export const deleteSubject = async (schoolId, subjectId, actorUserId) => {
  const subject = await Subject.findOne({
    _id: subjectId,
    schoolId,
    deletedAt: null,
  });
  if (!subject) throw new ApiError("Subject not found", 404, "NOT_FOUND");
  subject.deletedAt = new Date();
  await subject.save();
  await auditLog({
    action: AUDIT_ACTIONS.SCHOOL_UPDATE,
    entity: "Subject",
    entityId: subject._id,
    userId: actorUserId,
    schoolId,
    meta: { action: "delete" },
  });
  return subject;
};

export default {
  listSubjects,
  listSubjectsForTeacher,
  createSubject,
  updateSubject,
  deleteSubject,
};
