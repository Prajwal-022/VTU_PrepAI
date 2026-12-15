import test from "node:test";
import assert from "node:assert/strict";

import {
  assignModuleForQuestion,
  buildReportData,
  formatFrequencyLabel,
  parseQuestionNumber,
  validateAndNormalizeGroups,
  validateExtractedPaper,
} from "../lib/analysis.js";
import {
  cgpaToPercentage,
  computeCGPA,
  computeRequiredSGPA,
  computeSGPA,
  planGradeMix,
  seeNeededForGrade,
} from "../lib/vtu.js";
import { buildStudyPlanIcs } from "../lib/ics.js";
import {
  DEFAULT_ACCURATE_FALLBACKS,
  DEFAULT_MODEL_ACCURATE,
  buildModelChain,
  executeWithModelFallback,
  isLiteModel,
} from "../lib/geminiModels.js";

test("parseQuestionNumber and standard 100-mark module assignment", () => {
  assert.equal(parseQuestionNumber("Q1a"), 1);
  assert.equal(parseQuestionNumber("Q.02b"), 2);
  assert.equal(parseQuestionNumber("10(c)"), 10);

  assert.deepEqual(assignModuleForQuestion({ number_as_printed: "Q1a" }, 100), {
    module_number: 1,
    ai_assigned: false,
  });
  assert.deepEqual(assignModuleForQuestion({ number_as_printed: "Q4b" }, 100), {
    module_number: 2,
    ai_assigned: false,
  });
  assert.deepEqual(assignModuleForQuestion({ number_as_printed: "Q5a" }, 100), {
    module_number: 3,
    ai_assigned: false,
  });
  assert.deepEqual(assignModuleForQuestion({ number_as_printed: "Q8b" }, 100), {
    module_number: 4,
    ai_assigned: false,
  });
  assert.deepEqual(assignModuleForQuestion({ number_as_printed: "Q10a" }, 100), {
    module_number: 5,
    ai_assigned: false,
  });
  assert.deepEqual(
    assignModuleForQuestion({ number_as_printed: "Q1a", module_number: 3 }, 50),
    { module_number: 3, ai_assigned: true }
  );
});

test("validateExtractedPaper checks subject code and 20-mark full questions", () => {
  const questions = [];
  for (let i = 1; i <= 10; i++) {
    questions.push({ number_as_printed: `Q${i}a`, marks: 10 });
    questions.push({ number_as_printed: `Q${i}b`, marks: 10 });
  }

  const ok = validateExtractedPaper(
    { subject_code: "BCS401", max_marks: 100, questions },
    "BCS401"
  );
  assert.equal(ok.valid, true);
  assert.equal(ok.codeMismatch, false);

  const mismatch = validateExtractedPaper(
    { subject_code: "BCS501", max_marks: 100, questions },
    "BCS401"
  );
  assert.equal(mismatch.valid, false);
  assert.equal(mismatch.codeMismatch, true);
});

test("counting rules: distinct papers, two sets, same paper twice, chronological order", () => {
  const papers = [
    { id: "p-model", exam_label: "Model QP", paper_set: null, is_model_paper: true },
    { id: "p-2025", exam_label: "June/July 2025", paper_set: "Set A", is_model_paper: false },
    { id: "p-2024-a", exam_label: "June/July 2024", paper_set: "Set A", is_model_paper: false },
    { id: "p-2024-b", exam_label: "June/July 2024", paper_set: "Set B", is_model_paper: false },
    { id: "p-old", exam_label: "Paper 1", paper_set: null, is_model_paper: false },
  ];

  const questions = [
    { id: "q1", paper_id: "p-old", module_number: 1, number_as_printed: "Q1c", text: "Recursive factorial", marks: 8 },
    { id: "q2", paper_id: "p-2024-a", module_number: 1, number_as_printed: "Q2b", text: "Recursive factorial", marks: 8 },
    { id: "q3", paper_id: "p-2024-b", module_number: 1, number_as_printed: "Q2b", text: "Recursive factorial", marks: 8 },
    { id: "q4", paper_id: "p-2025", module_number: 1, number_as_printed: "Q1b", text: "Recursive factorial", marks: 6 },
    { id: "q5", paper_id: "p-2025", module_number: 1, number_as_printed: "Q2b", text: "Recursive factorial", marks: 6 },
    { id: "q6", paper_id: "p-model", module_number: 1, number_as_printed: "Q.01b", text: "Recursive factorial", marks: 8 },
  ];

  const normalized = validateAndNormalizeGroups(
    [
      {
        module: 1,
        question_ids: ["q1", "q2", "q3", "q4", "q5", "q6"],
        merged_text: "Give the general plan for analyzing recursive algorithms.",
      },
    ],
    questions
  );

  const report = buildReportData({
    groups: normalized.map((g, i) => ({ id: `g-${i}`, ...g })),
    questions,
    papers,
    modules: [{ module_number: 1, title: "Algorithm Design & Asymptotic Notations" }],
  });

  const row = report.sections[0].rows[0];
  // 5 distinct papers (p-2025 appeared twice as Q1b and Q2b, so counts ONCE!)
  assert.equal(row.frequency, 5);
  assert.equal(row.frequency_label, "★★★ High (5 times)");
  assert.equal(
    row.appeared_in,
    "Paper 1 (Q1c), June/July 2024 (Q2b – both papers), June/July 2025 (Q1b, Q2b), Model QP (Q.01b)"
  );
  assert.equal(row.appeared_in.includes("implied"), false);
  assert.equal(formatFrequencyLabel(1, "but foundational"), "★ Low (1 time — but foundational)");
});

test("VTU 2022 scheme SEE marks & CGPA math (Section 12 Phase 5 tests)", () => {
  // CIE 40 for O (min 90) needs SEE 100
  const oTest = seeNeededForGrade(40, 90, "2022");
  assert.equal(oTest.seeNeeded, 100);
  assert.equal(oTest.reachable, true);

  // CIE 30 for A (min 70) needs SEE 80
  const aTest = seeNeededForGrade(30, 70, "2022");
  assert.equal(aTest.seeNeeded, 80);
  assert.equal(aTest.reachable, true);

  // CIE 45 for P (min 40) needs SEE 35
  const pTest = seeNeededForGrade(45, 40, "2022");
  assert.equal(pTest.seeNeeded, 35);
  assert.equal(pTest.reachable, true);

  // Past CGPA 7.5 over 80 credits, target 7.8 with 20 credits needs SGPA 9.0
  const reqSgpa = computeRequiredSGPA({
    targetCgpa: 7.8,
    pastCgpa: 7.5,
    pastCredits: 80,
    currentCredits: 20,
  });
  assert.equal(reqSgpa, 9.0);

  assert.equal(
    computeSGPA([
      { credits: 4, points: 9 },
      { credits: 3, points: 8 },
    ]),
    8.57
  );
  assert.equal(
    computeCGPA([
      { credits: 20, sgpa: 8.0 },
      { credits: 20, sgpa: 9.0 },
    ]),
    8.5
  );
  assert.equal(cgpaToPercentage(8.5), 85);

  // 2025 scheme is intentionally not configured
  const s2025 = seeNeededForGrade(40, 90, "2025");
  assert.equal(s2025.configured, false);

  // Impossible target reports best reachable SGPA
  const impossiblePlan = planGradeMix({
    subjects: [{ id: "1", code: "BCS401", name: "ADA", credits: 4, cie: 25 }],
    targetSgpa: 9.5,
    scheme: "2022",
  });
  assert.equal(impossiblePlan.impossible, true);
  assert.equal(impossiblePlan.maxReachableSgpa, 8);
});

test("ICS calendar export generates VCALENDAR with VALARM", () => {
  const ics = buildStudyPlanIcs({
    tasks: [
      { id: "t1", title: "Revise AVL", due_date: "2026-12-20", completed: false, module_number: 3 },
    ],
    exams: [{ id: "e1", subject_code: "BCS401", exam_name: "BCS401 SEE", exam_date: "2026-12-28" }],
    preferredStudyTime: "evening",
  });
  assert.match(ics, /BEGIN:VCALENDAR/);
  assert.match(ics, /BEGIN:VALARM/);
  assert.match(ics, /SUMMARY:Revise AVL/);
  assert.match(ics, /SUMMARY:VTU Exam: BCS401 BCS401 SEE/);
});

test("buildModelChain builds deduplicated free-tier fallback chains", () => {
  const chain = buildModelChain({
    primaryEnv: "gemini-3.8-flash",
    fallbacksEnv: "gemini-4-hydrogen, gemini-3.8-flash, gemini-3.6-flash",
    defaultPrimary: DEFAULT_MODEL_ACCURATE,
    defaultFallbacks: DEFAULT_ACCURATE_FALLBACKS,
  });
  assert.deepEqual(chain, ["gemini-3.8-flash", "gemini-4-hydrogen", "gemini-3.6-flash"]);
  assert.equal(isLiteModel("gemini-3.5-flash-lite"), true);
  assert.equal(isLiteModel("gemini-4-hydrogen"), false);
});

test("executeWithModelFallback switches free-tier models on 429/503/404 and respects cooldown", async () => {
  const cooldowns = new Map();
  const attempted = [];
  let clock = 1000;

  const first = await executeWithModelFallback({
    models: ["gemini-3.8-flash", "gemini-4-hydrogen", "gemini-3.6-flash"],
    cooldowns,
    now: () => clock,
    sleep: async () => {},
    run: async (model) => {
      attempted.push(model);
      if (model === "gemini-3.8-flash") {
        const err = new Error("429 RESOURCE_EXHAUSTED PerDay quota exceeded");
        err.status = 429;
        throw err;
      }
      if (model === "gemini-4-hydrogen") {
        const err = new Error("503 UNAVAILABLE high demand");
        err.status = 503;
        throw err;
      }
      return { ok: true, model };
    },
  });

  assert.equal(first.modelUsed, "gemini-3.6-flash");
  assert.deepEqual(attempted, ["gemini-3.8-flash", "gemini-4-hydrogen", "gemini-3.6-flash"]);

  // Next call shortly after should try healthy gemini-3.6-flash first before cooled-down models
  const secondOrder = [];
  clock += 1000;
  const second = await executeWithModelFallback({
    models: ["gemini-3.8-flash", "gemini-4-hydrogen", "gemini-3.6-flash"],
    cooldowns,
    now: () => clock,
    sleep: async () => {},
    run: async (model) => {
      secondOrder.push(model);
      return { ok: true, model };
    },
  });

  assert.equal(second.modelUsed, "gemini-3.6-flash");
  assert.deepEqual(secondOrder, ["gemini-3.6-flash"]);

  // Auth errors fail immediately without trying fallbacks
  const authAttempts = [];
  await assert.rejects(
    executeWithModelFallback({
      models: ["gemini-3.8-flash", "gemini-4-hydrogen"],
      cooldowns: new Map(),
      sleep: async () => {},
      run: async (model) => {
        authAttempts.push(model);
        const err = new Error("API_KEY_INVALID");
        err.status = 401;
        throw err;
      },
    }),
    /API_KEY_INVALID/
  );
  assert.deepEqual(authAttempts, ["gemini-3.8-flash"]);
});
