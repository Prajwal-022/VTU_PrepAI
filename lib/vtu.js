// Deterministic VTU grading, SGPA/CGPA, SEE target, and roadmap math (no AI here).

export const SCHEME_RULES = {
  "2022": {
    configured: true,
    name: "2022 Scheme",
    cieMax: 50,
    cieMin: 20,
    seeMax: 100,
    seeMin: 35,
    totalPassMin: 40,
    grades: [
      { grade: "O", minTotal: 90, maxTotal: 100, points: 10 },
      { grade: "A+", minTotal: 80, maxTotal: 89, points: 9 },
      { grade: "A", minTotal: 70, maxTotal: 79, points: 8 },
      { grade: "B+", minTotal: 60, maxTotal: 69, points: 7 },
      { grade: "B", minTotal: 55, maxTotal: 59, points: 6 },
      { grade: "C", minTotal: 50, maxTotal: 54, points: 5 },
      { grade: "P", minTotal: 40, maxTotal: 49, points: 4 },
      { grade: "F", minTotal: 0, maxTotal: 39, points: 0 },
    ],
  },
  "2025": {
    configured: false,
    name: "2025 Scheme",
    cieMax: null,
    cieMin: null,
    seeMax: null,
    seeMin: null,
    totalPassMin: null,
    grades: [],
  },
};

export function getSchemeConfig(scheme = "2022") {
  return SCHEME_RULES[scheme] || SCHEME_RULES["2025"];
}

/**
 * SEE marks needed (out of 100) for a given grade minimum total (out of 100).
 * Formula: max(seeMin, 2 * (gradeMin - cie)). Above 100 means not reachable.
 */
export function seeNeededForGrade(cie, gradeMinTotal, scheme = "2022") {
  const cfg = getSchemeConfig(scheme);
  if (!cfg.configured) {
    return { configured: false, seeNeeded: null, reachable: false, reason: "Scheme not configured" };
  }
  const cieNum = Number(cie);
  if (!Number.isFinite(cieNum) || cieNum < 0 || cieNum > cfg.cieMax) {
    return { configured: true, seeNeeded: null, reachable: false, reason: `CIE must be 0–${cfg.cieMax}` };
  }
  if (cieNum < cfg.cieMin) {
    return {
      configured: true,
      seeNeeded: null,
      reachable: false,
      reason: `CIE ${cieNum} is below minimum ${cfg.cieMin}`,
    };
  }
  const rawNeeded = Math.max(cfg.seeMin, Math.ceil(2 * (gradeMinTotal - cieNum)));
  return {
    configured: true,
    seeNeeded: rawNeeded,
    reachable: rawNeeded <= cfg.seeMax,
    reason: rawNeeded > cfg.seeMax ? `Needs ${rawNeeded}/100 (>100)` : null,
  };
}

/**
 * Compute SGPA = sum(credits * gradePoints) / sum(credits), rounded to 2 decimals.
 */
export function computeSGPA(items) {
  let totalCredits = 0;
  let weightedPoints = 0;
  for (const item of items) {
    const c = Number(item.credits || 0);
    const gp = Number(item.points || 0);
    if (c > 0) {
      totalCredits += c;
      weightedPoints += c * gp;
    }
  }
  if (totalCredits === 0) return 0;
  return Number((weightedPoints / totalCredits).toFixed(2));
}

/**
 * Compute CGPA across semesters weighted by credits.
 */
export function computeCGPA(semesters) {
  let totalCredits = 0;
  let weightedSum = 0;
  for (const s of semesters) {
    const c = Number(s.credits || 0);
    const sgpa = Number(s.sgpa || 0);
    if (c > 0) {
      totalCredits += c;
      weightedSum += c * sgpa;
    }
  }
  if (totalCredits === 0) return 0;
  return Number((weightedSum / totalCredits).toFixed(2));
}

export function cgpaToPercentage(cgpa) {
  return Number((Number(cgpa || 0) * 10).toFixed(2));
}

/**
 * Required SGPA for a target CGPA:
 * (target * (pastCredits + currentCredits) - pastCGPA * pastCredits) / currentCredits
 */
export function computeRequiredSGPA({
  targetCgpa,
  pastCgpa,
  pastCredits,
  currentCredits,
}) {
  const cur = Number(currentCredits || 0);
  if (cur <= 0) return null;
  const pastC = Number(pastCredits || 0);
  const pastG = Number(pastCgpa || 0);
  const target = Number(targetCgpa || 0);
  const req = (target * (pastC + cur) - pastG * pastC) / cur;
  return Number(req.toFixed(2));
}

/**
 * Find the easiest mix of grades that reaches targetSgpa,
 * upgrading first where extra SEE marks per credit point is lowest (penalizing hard subjects).
 */
export function planGradeMix({
  subjects,
  targetSgpa,
  hardSubjectIds = [],
  scheme = "2022",
}) {
  const cfg = getSchemeConfig(scheme);
  if (!cfg.configured) {
    return {
      configured: false,
      impossible: true,
      message: `${cfg.name} rules are not configured yet.`,
      rows: [],
      achievedSgpa: 0,
      maxReachableSgpa: 0,
    };
  }

  const hardSet = new Set(hardSubjectIds);
  const passingGradesAsc = [...cfg.grades]
    .filter((g) => g.points > 0)
    .sort((a, b) => a.points - b.points);

  // Build reachable grade options per subject
  const state = subjects.map((subj) => {
    const cie = Number(subj.cie ?? 0);
    const credits = Number(subj.credits || 0);
    const options = passingGradesAsc
      .map((g) => {
        const res = seeNeededForGrade(cie, g.minTotal, scheme);
        return {
          ...g,
          seeNeeded: res.seeNeeded,
          reachable: res.reachable,
        };
      })
      .filter((o) => o.reachable);

    if (options.length === 0) {
      return {
        ...subj,
        cie,
        credits,
        options: [{ grade: "F", points: 0, seeNeeded: null, reachable: false }],
        idx: 0,
        isHard: hardSet.has(subj.id),
      };
    }

    return {
      ...subj,
      cie,
      credits,
      options,
      idx: 0, // start at lowest passing grade (P)
      isHard: hardSet.has(subj.id),
    };
  });

  const currentSgpa = () =>
    computeSGPA(
      state.map((s) => ({
        credits: s.credits,
        points: s.options[s.idx].points,
      }))
    );

  // Compute maximum reachable SGPA
  const maxReachableSgpa = computeSGPA(
    state.map((s) => ({
      credits: s.credits,
      points: s.options[s.options.length - 1].points,
    }))
  );

  const target = Number(targetSgpa || 0);

  // Greedy upgrade by lowest marginal SEE cost per weighted grade point
  while (currentSgpa() < target) {
    let bestIdx = -1;
    let bestCost = Infinity;

    for (let i = 0; i < state.length; i++) {
      const s = state[i];
      if (s.credits <= 0 || s.idx >= s.options.length - 1) continue;
      const curOpt = s.options[s.idx];
      const nextOpt = s.options[s.idx + 1];
      const deltaSee = Math.max(1, (nextOpt.seeNeeded || 0) - (curOpt.seeNeeded || 0));
      const deltaPoints = Math.max(1, nextOpt.points - curOpt.points);
      const hardPenalty = s.isHard ? 1.35 : 1.0;
      const cost = (deltaSee * hardPenalty) / (s.credits * deltaPoints);

      if (cost < bestCost) {
        bestCost = cost;
        bestIdx = i;
      }
    }

    if (bestIdx === -1) break;
    state[bestIdx].idx += 1;
  }

  const achievedSgpa = currentSgpa();
  const rows = state.map((s) => {
    const chosen = s.options[s.idx];
    const maxOpt = s.options[s.options.length - 1];
    return {
      id: s.id,
      code: s.code,
      name: s.name,
      credits: s.credits,
      cie: s.cie,
      isHard: s.isHard,
      targetGrade: chosen.grade,
      points: chosen.points,
      seeNeeded: chosen.seeNeeded,
      reachable: chosen.reachable,
      maxGrade: maxOpt.grade,
    };
  });

  return {
    configured: true,
    impossible: achievedSgpa < target,
    achievedSgpa,
    maxReachableSgpa,
    rows,
  };
}
