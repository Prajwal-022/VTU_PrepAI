// Deterministic PYQ validation, module assignment, and frequency counting (no AI here).

export const MODULE_COLORS = {
  1: { hex: "#0d47a1", tint: "#eef3fc", name: "Blue" },
  2: { hex: "#1b5e20", tint: "#edf7ee", name: "Green" },
  3: { hex: "#4a148c", tint: "#f4eef9", name: "Purple" },
  4: { hex: "#b71c1c", tint: "#fdeeee", name: "Red" },
  5: { hex: "#e65100", tint: "#fff3e8", name: "Orange" },
};

/**
 * Parse the leading full-question number (1..10) from printed numbers like:
 * "Q1a", "Q.02b", "10(c)", "04 a", "7b" -> integer or null
 */
export function parseQuestionNumber(numberAsPrinted) {
  if (!numberAsPrinted || typeof numberAsPrinted !== "string") return null;
  const cleaned = numberAsPrinted.trim().replace(/^q\.?\s*/i, "");
  const match = cleaned.match(/^0*(\d{1,2})/);
  if (!match) return null;
  const n = Number.parseInt(match[1], 10);
  return Number.isFinite(n) ? n : null;
}

/**
 * Standard VTU 100-mark paper mapping:
 * Q1-2 -> M1, Q3-4 -> M2, Q5-6 -> M3, Q7-8 -> M4, Q9-10 -> M5
 */
export function assignModuleForQuestion(question, maxMarks = 100) {
  if (Number(maxMarks) === 100) {
    const qNum = parseQuestionNumber(question.number_as_printed);
    if (qNum !== null && qNum >= 1 && qNum <= 10) {
      return {
        module_number: Math.ceil(qNum / 2),
        ai_assigned: false,
      };
    }
  }
  const fallback = Number(question.module_number);
  return {
    module_number: fallback >= 1 && fallback <= 5 ? fallback : 1,
    ai_assigned: true,
  };
}

/**
 * Normalize subject code for comparison (e.g. "BCS 401" -> "BCS401").
 */
export function normalizeCode(code) {
  return String(code || "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
}

/**
 * Validate extracted paper structure against VTU rules.
 * Returns { valid, codeMismatch, warnings, questionMarksByFullQ }
 */
export function validateExtractedPaper(extracted, expectedSubjectCode) {
  const warnings = [];
  const extractedCode = normalizeCode(extracted?.subject_code);
  const targetCode = normalizeCode(expectedSubjectCode);
  const codeMismatch =
    Boolean(targetCode) && Boolean(extractedCode) && extractedCode !== targetCode;

  if (codeMismatch) {
    warnings.push(
      `Subject code mismatch: paper shows "${extracted.subject_code}" instead of "${expectedSubjectCode}".`
    );
  }

  const questions = Array.isArray(extracted?.questions) ? extracted.questions : [];
  if (questions.length === 0) {
    warnings.push("No questions were extracted from this paper.");
  }

  const maxMarks = Number(extracted?.max_marks || 100);
  const questionMarksByFullQ = {};

  if (maxMarks === 100 && questions.length > 0) {
    for (let i = 1; i <= 10; i++) questionMarksByFullQ[i] = 0;
    for (const q of questions) {
      const qNum = parseQuestionNumber(q.number_as_printed);
      if (qNum !== null && qNum >= 1 && qNum <= 10) {
        questionMarksByFullQ[qNum] += Number(q.marks || 0);
      }
    }

    const missingQs = [];
    const badMarkQs = [];
    for (let i = 1; i <= 10; i++) {
      if (questionMarksByFullQ[i] === 0) {
        missingQs.push(`Q${i}`);
      } else if (questionMarksByFullQ[i] !== 20) {
        badMarkQs.push(`Q${i} (${questionMarksByFullQ[i]}m)`);
      }
    }

    if (missingQs.length > 0) {
      warnings.push(`Missing full questions: ${missingQs.join(", ")}.`);
    }
    if (badMarkQs.length > 0) {
      warnings.push(`Questions not totaling 20 marks: ${badMarkQs.join(", ")}.`);
    }
  }

  return {
    valid: !codeMismatch && warnings.length === 0,
    codeMismatch,
    warnings,
    questionMarksByFullQ,
  };
}

/**
 * Ensure every question ID appears exactly once across groups and each group stays in one module.
 * Any missing or cross-module leftovers become single-question groups.
 */
export function validateAndNormalizeGroups(rawGroups, questions) {
  const questionById = new Map();
  for (const q of questions) {
    questionById.set(q.id, q);
  }

  const seenIds = new Set();
  const normalized = [];

  for (const g of Array.isArray(rawGroups) ? rawGroups : []) {
    const ids = Array.isArray(g.question_ids) ? g.question_ids : [];
    const targetMod = Number(g.module);
    const validIds = [];

    for (const id of ids) {
      const q = questionById.get(id);
      if (!q || seenIds.has(id)) continue;
      if (targetMod >= 1 && targetMod <= 5 && q.module_number === targetMod) {
        seenIds.add(id);
        validIds.push(id);
      }
    }

    if (validIds.length > 0) {
      normalized.push({
        module: targetMod,
        question_ids: validIds,
        merged_text: String(g.merged_text || questionById.get(validIds[0]).text).trim(),
        note: g.note ? String(g.note).trim().split(/\s+/).slice(0, 4).join(" ") : "",
      });
    }
  }

  // Leftovers become single-question groups
  for (const q of questions) {
    if (!seenIds.has(q.id)) {
      seenIds.add(q.id);
      normalized.push({
        module: q.module_number || 1,
        question_ids: [q.id],
        merged_text: String(q.text || "").trim(),
        note: "",
      });
    }
  }

  return normalized;
}

const MONTHS = {
  jan: 1, january: 1,
  feb: 2, february: 2,
  mar: 3, march: 3,
  apr: 4, april: 4,
  may: 5,
  jun: 6, june: 6,
  jul: 7, july: 7,
  aug: 8, august: 8,
  sep: 9, sept: 9, september: 9,
  oct: 10, october: 10,
  nov: 11, november: 11,
  dec: 12, december: 12,
};

/**
 * Sort papers chronologically: oldest first, model paper last.
 */
export function sortPapersChronologically(papers) {
  function sortKey(paper) {
    if (paper.is_model_paper || /model/i.test(paper.exam_label || "")) {
      return { tier: 2, year: 9999, month: 12, label: paper.exam_label || "", set: paper.paper_set || "" };
    }
    const label = String(paper.exam_label || "");
    const yearMatch = label.match(/(20\d{2})/);
    const year = yearMatch ? Number.parseInt(yearMatch[1], 10) : 0;

    let month = 0;
    const lower = label.toLowerCase();
    for (const [mName, mNum] of Object.entries(MONTHS)) {
      if (lower.includes(mName)) {
        month = Math.max(month, mNum);
      }
    }

    // Papers without a parsed year (e.g. "Paper 1") are treated as older than dated papers
    const tier = year > 0 ? 1 : 0;
    return { tier, year, month, label, set: paper.paper_set || "" };
  }

  return [...papers].sort((a, b) => {
    const ka = sortKey(a);
    const kb = sortKey(b);
    if (ka.tier !== kb.tier) return ka.tier - kb.tier;
    if (ka.year !== kb.year) return ka.year - kb.year;
    if (ka.month !== kb.month) return ka.month - kb.month;
    const labelCmp = ka.label.localeCompare(kb.label);
    if (labelCmp !== 0) return labelCmp;
    return ka.set.localeCompare(kb.set);
  });
}

/**
 * Format frequency label per Section 6 rules.
 */
export function formatFrequencyLabel(distinctPaperCount, note = "") {
  if (distinctPaperCount >= 3) {
    return `★★★ High (${distinctPaperCount} times)`;
  }
  if (distinctPaperCount === 2) {
    return `★★ Medium (2 times)`;
  }
  const cleanNote = String(note || "").trim();
  if (cleanNote) {
    return `★ Low (1 time — ${cleanNote})`;
  }
  return `★ Low (1 time)`;
}

/**
 * Build exact "Appeared in" citation string from real extracted question rows.
 * Two sets with the same exam_label count as two distinct papers and combine cleanly
 * when multiple papers share the same exam_label.
 */
export function buildAppearedIn(groupQuestions, orderedPapers, allPapersInAnalysis) {
  const paperMap = new Map(orderedPapers.map((p) => [p.id, p]));
  const totalByExamLabel = new Map();
  for (const p of allPapersInAnalysis || orderedPapers) {
    const lbl = p.exam_label || "Paper";
    totalByExamLabel.set(lbl, (totalByExamLabel.get(lbl) || 0) + 1);
  }

  // Group question numbers by paper_id first
  const qNumsByPaper = new Map();
  for (const q of groupQuestions) {
    if (!paperMap.has(q.paper_id)) continue;
    if (!qNumsByPaper.has(q.paper_id)) qNumsByPaper.set(q.paper_id, []);
    const num = String(q.number_as_printed || "").trim();
    if (num && !qNumsByPaper.get(q.paper_id).includes(num)) {
      qNumsByPaper.get(q.paper_id).push(num);
    }
  }

  // Group by exam_label preserving chronological order
  const byExamLabel = new Map();
  for (const paper of orderedPapers) {
    const nums = qNumsByPaper.get(paper.id);
    if (!nums || nums.length === 0) continue;
    const lbl = paper.exam_label || "Paper";
    if (!byExamLabel.has(lbl)) byExamLabel.set(lbl, []);
    byExamLabel.get(lbl).push({ paper, nums });
  }

  const parts = [];
  for (const [examLabel, entries] of byExamLabel.entries()) {
    const totalSetsForLabel = totalByExamLabel.get(examLabel) || 1;
    if (entries.length === 1) {
      const { paper, nums } = entries[0];
      const setSuffix =
        totalSetsForLabel > 1 && paper.paper_set ? ` ${paper.paper_set}` : "";
      parts.push(`${examLabel}${setSuffix} (${nums.join(", ")})`);
    } else if (entries.length === 2 && totalSetsForLabel === 2) {
      const firstNums = entries[0].nums.join(", ");
      const secondNums = entries[1].nums.join(", ");
      if (firstNums === secondNums) {
        parts.push(`${examLabel} (${firstNums} – both papers)`);
      } else {
        const union = Array.from(new Set([...entries[0].nums, ...entries[1].nums]));
        parts.push(`${examLabel} (${union.join(", ")} – both papers)`);
      }
    } else {
      const subParts = entries.map((e, idx) => {
        const setLabel = e.paper.paper_set || `Set ${idx + 1}`;
        return `${setLabel}: ${e.nums.join(", ")}`;
      });
      parts.push(`${examLabel} (${subParts.join("; ")})`);
    }
  }

  return parts.join(", ");
}

/**
 * Compute full module-wise report data purely in code from stored papers, questions, and groups.
 */
export function buildReportData({
  groups,
  questions,
  papers,
  modules = [],
  selectedPaperIds = null,
  selectedModules = [1, 2, 3, 4, 5],
  onlyRepeated = false,
}) {
  const activePaperList = selectedPaperIds?.length
    ? papers.filter((p) => selectedPaperIds.includes(p.id))
    : papers;
  const orderedPapers = sortPapersChronologically(activePaperList);
  const activePaperIds = new Set(orderedPapers.map((p) => p.id));
  const questionById = new Map(questions.map((q) => [q.id, q]));
  const moduleTitleMap = new Map(
    modules.map((m) => [Number(m.module_number), m.title])
  );

  const moduleBuckets = new Map();
  for (const m of [1, 2, 3, 4, 5]) {
    if (selectedModules.includes(m)) {
      moduleBuckets.set(m, []);
    }
  }

  for (const group of groups || []) {
    const modNum = Number(group.module);
    if (!moduleBuckets.has(modNum)) continue;

    const groupQuestions = (group.question_ids || [])
      .map((id) => questionById.get(id))
      .filter((q) => q && activePaperIds.has(q.paper_id));

    if (groupQuestions.length === 0) continue;

    // Distinct papers containing this group
    const distinctPaperIds = new Set(groupQuestions.map((q) => q.paper_id));
    const frequency = distinctPaperIds.size;

    if (onlyRepeated && frequency < 2) continue;

    const appearedIn = buildAppearedIn(groupQuestions, orderedPapers, orderedPapers);
    const freqLabel = formatFrequencyLabel(
      frequency,
      frequency === 1 ? group.note : ""
    );

    moduleBuckets.get(modNum).push({
      id: group.id || groupQuestions.map((q) => q.id).join("_"),
      module: modNum,
      question_ids: groupQuestions.map((q) => q.id),
      original_wordings: groupQuestions.map((q) => ({
        id: q.id,
        paper_id: q.paper_id,
        exam_label:
          orderedPapers.find((p) => p.id === q.paper_id)?.exam_label || "Paper",
        paper_set:
          orderedPapers.find((p) => p.id === q.paper_id)?.paper_set || "",
        number_as_printed: q.number_as_printed,
        text: q.text,
        marks: q.marks,
        has_figure: q.has_figure,
      })),
      merged_text: group.merged_text || groupQuestions[0].text,
      note: frequency === 1 ? group.note || "" : "",
      frequency,
      frequency_label: freqLabel,
      appeared_in: appearedIn,
    });
  }

  const sections = [];
  for (const [modNum, rows] of moduleBuckets.entries()) {
    rows.sort((a, b) => b.frequency - a.frequency);
    const numberedRows = rows.map((row, index) => ({
      ...row,
      rank: index + 1,
    }));
    if (numberedRows.length > 0) {
      sections.push({
        module_number: modNum,
        module_title: moduleTitleMap.get(modNum) || `Module ${modNum}`,
        color: MODULE_COLORS[modNum],
        rows: numberedRows,
      });
    }
  }

  const sourcesText = orderedPapers
    .map((p) => (p.paper_set ? `${p.exam_label} (${p.paper_set})` : p.exam_label))
    .join(", ");

  return {
    sections,
    orderedPapers,
    sourcesText,
    totalGroups: sections.reduce((acc, s) => acc + s.rows.length, 0),
  };
}
