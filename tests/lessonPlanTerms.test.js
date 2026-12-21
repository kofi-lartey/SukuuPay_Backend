import { test, describe } from "node:test";
import assert from "node:assert/strict";
import {
  getConfiguredTermIdentity,
  resolveConfiguredCurrentTerm,
} from "../src/services/term.service.js";
import { assignedSubjectNames } from "../src/services/subject.service.js";

describe("lesson-plan active term", () => {
  const terms = [
    { _id: "old-term", year: 2025, number: 3, isCurrent: true },
    { _id: "active-term", year: 2026, number: 1, isCurrent: false },
    { _id: "later-term", year: 2026, number: 2, isCurrent: false },
  ];

  test("uses the Academic Calendar year and term when a matching term exists", () => {
    assert.equal(
      resolveConfiguredCurrentTerm(terms, {
        currentYear: "2026/2027",
        currentTerm: "Term 1",
      })._id,
      "active-term"
    );
  });

  test("falls back to the stored current term when settings do not match", () => {
    assert.equal(
      resolveConfiguredCurrentTerm(terms, {
        currentYear: "2027/2028",
        currentTerm: "Term 1",
      })._id,
      "old-term"
    );
  });

  test("extracts a backing term identity from the school calendar", () => {
    assert.deepEqual(
      getConfiguredTermIdentity({
        currentYear: "2026/2027",
        currentTerm: "Term 1",
      }),
      { year: 2026, number: 1 }
    );
  });

  test("does not provision from incomplete calendar settings", () => {
    assert.equal(
      getConfiguredTermIdentity({ currentYear: "2026/2027", currentTerm: "" }),
      null
    );
  });
});

describe("teacher lesson-note subject assignments", () => {
  test("normalizes and deduplicates assigned subject names", () => {
    assert.deepEqual(
      assignedSubjectNames([
        { className: "JHS 1", subject: "Mathematics" },
        { className: "JHS 2", subject: " Mathematics " },
        { className: "JHS 2", subject: "English" },
        { className: "JHS 3", subject: "" },
      ]),
      ["Mathematics", "English"]
    );
  });
});
