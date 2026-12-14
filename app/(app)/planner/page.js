"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { useApp } from "@/components/AppContext";
import {
  cgpaToPercentage,
  computeRequiredSGPA,
  getSchemeConfig,
  planGradeMix,
} from "@/lib/vtu";
import { buildReportData } from "@/lib/analysis";

export default function PlannerPage() {
  const { userId, profile, subjects, selectedSubject } = useApp();
  const scheme = selectedSubject?.scheme || profile?.scheme || "2022";
  const schemeCfg = getSchemeConfig(scheme);
  const ob = profile?.onboarding_data || {};

  const semesterSubjects = useMemo(() => {
    const sem = selectedSubject?.semester || profile?.semester || 4;
    return subjects.filter((s) => s.scheme === scheme && Number(s.semester) === Number(sem));
  }, [subjects, scheme, selectedSubject?.semester, profile?.semester]);

  const [targetSgpa, setTargetSgpa] = useState(ob.targetSgpa || "8.5");
  const [targetCgpa, setTargetCgpa] = useState(ob.targetCgpa || "");
  const [pastCgpa, setPastCgpa] = useState(ob.currentCgpa || "");
  const [pastCredits, setPastCredits] = useState(ob.creditsEarned || "");
  const [cieMap, setCieMap] = useState({});
  const [savingPlan, setSavingPlan] = useState(false);
  const [roadmap, setRoadmap] = useState(null);
  const [statusMsg, setStatusMsg] = useState("");
  const [errorMsg, setErrorMsg] = useState("");

  const subjectId = selectedSubject?.id || null;

  // Load saved targets + selected subject's analysis for roadmap
  const fetchPlannerData = useCallback(async () => {
    const supabase = createClient();
    const { data: targetRow } = await supabase
      .from("targets")
      .select("*")
      .eq("user_id", userId)
      .eq("scheme", scheme)
      .maybeSingle();

    let nextRoadmap = null;
    if (subjectId) {
      const [{ data: analyses }, { data: modules }] = await Promise.all([
        supabase
          .from("analyses")
          .select("*")
          .eq("subject_id", subjectId)
          .or(`user_id.eq.${userId},is_published.eq.true`)
          .order("created_at", { ascending: false })
          .limit(1),
        supabase
          .from("modules")
          .select("module_number, title")
          .eq("subject_id", subjectId)
          .order("module_number", { ascending: true }),
      ]);

      const latest = analyses?.[0];
      if (latest) {
        const [{ data: papers }, { data: questions }] = await Promise.all([
          supabase.from("papers").select("*").in("id", latest.paper_ids || []),
          supabase.from("questions").select("*").in("paper_id", latest.paper_ids || []),
        ]);
        const report = buildReportData({
          groups: latest.groups_json || [],
          questions: questions || [],
          papers: papers || [],
          modules: modules || [],
        });
        nextRoadmap = {
          analysisId: latest.id,
          sections: report.sections,
          modules: modules || [],
        };
      } else {
        nextRoadmap = { analysisId: null, sections: [], modules: modules || [] };
      }
    }

    return { targetRow, nextRoadmap };
  }, [userId, scheme, subjectId]);

  useEffect(() => {
    let active = true;
    fetchPlannerData().then(({ targetRow, nextRoadmap }) => {
      if (!active) return;
      if (targetRow) {
        if (targetRow.target_sgpa) setTargetSgpa(String(targetRow.target_sgpa));
        if (targetRow.target_cgpa) setTargetCgpa(String(targetRow.target_cgpa));
        if (targetRow.past_cgpa) setPastCgpa(String(targetRow.past_cgpa));
        if (targetRow.past_credits) setPastCredits(String(targetRow.past_credits));
        if (targetRow.subject_cies) setCieMap(targetRow.subject_cies);
      }
      if (nextRoadmap) setRoadmap(nextRoadmap);
    });
    return () => {
      active = false;
    };
  }, [fetchPlannerData]);

  const missingCreditSubjects = semesterSubjects.filter(
    (s) => !s.credits || Number(s.credits) <= 0
  );
  const currentSemCredits = semesterSubjects.reduce(
    (sum, s) => sum + Number(s.credits || 0),
    0
  );

  const requiredSgpaFromCgpa =
    targetCgpa && pastCgpa && pastCredits && currentSemCredits > 0
      ? computeRequiredSGPA({
          targetCgpa: Number(targetCgpa),
          pastCgpa: Number(pastCgpa),
          pastCredits: Number(pastCredits),
          currentCredits: currentSemCredits,
        })
      : null;

  const effectiveTargetSgpa =
    requiredSgpaFromCgpa !== null
      ? Math.max(Number(targetSgpa || 0), requiredSgpaFromCgpa)
      : Number(targetSgpa || 0);

  const planResult = useMemo(() => {
    const validSubjects = semesterSubjects
      .filter((s) => Number(s.credits || 0) > 0)
      .map((s) => ({
        ...s,
        cie: cieMap[s.id] ?? 35,
      }));
    return planGradeMix({
      subjects: validSubjects,
      targetSgpa: effectiveTargetSgpa,
      hardSubjectIds: ob.hardSubjects || [],
      scheme,
    });
  }, [semesterSubjects, cieMap, effectiveTargetSgpa, ob.hardSubjects, scheme]);

  async function handleSaveTarget() {
    setSavingPlan(true);
    setErrorMsg("");
    setStatusMsg("");
    try {
      const supabase = createClient();
      const { error } = await supabase.from("targets").upsert(
        {
          user_id: userId,
          scheme,
          target_sgpa: targetSgpa ? Number(targetSgpa) : null,
          target_cgpa: targetCgpa ? Number(targetCgpa) : null,
          past_cgpa: pastCgpa ? Number(pastCgpa) : null,
          past_credits: pastCredits ? Number(pastCredits) : null,
          subject_cies: cieMap,
          plan_json: planResult,
        },
        { onConflict: "user_id,scheme" }
      );
      if (error) throw error;
      setStatusMsg("Target plan saved.");
    } catch (err) {
      setErrorMsg(err.message || "Could not save target.");
    } finally {
      setSavingPlan(false);
    }
  }

  async function handlePushRoadmapToTasks() {
    if (!selectedSubject?.id || !roadmap?.sections?.length) return;
    setSavingPlan(true);
    setErrorMsg("");
    setStatusMsg("");
    try {
      const supabase = createClient();
      const { data: examRow } = await supabase
        .from("exams")
        .select("exam_date")
        .eq("user_id", userId)
        .eq("subject_id", selectedSubject.id)
        .maybeSingle();

      const today = new Date();
      const daysUntilExam = examRow?.exam_date
        ? Math.max(
            5,
            Math.ceil(
              (new Date(examRow.exam_date).getTime() - today.getTime()) /
                (1000 * 60 * 60 * 24)
            )
          )
        : 10;

      const hardMods = new Set(ob.hardModules || []);
      const orderedModules = [...[1, 2, 3, 4, 5]].sort(
        (a, b) => (hardMods.has(b) ? 1 : 0) - (hardMods.has(a) ? 1 : 0)
      );

      const newTasks = [];
      orderedModules.forEach((modNum, idx) => {
        const section = roadmap.sections.find((s) => s.module_number === modNum);
        const topQuestions = (section?.rows || [])
          .filter((r) => r.frequency >= 2)
          .slice(0, 2);

        const offsetDays = Math.floor((idx * daysUntilExam) / 5);
        const dueDate = new Date(today);
        dueDate.setDate(dueDate.getDate() + offsetDays);
        const dueIso = dueDate.toISOString().slice(0, 10);

        if (topQuestions.length > 0) {
          for (const q of topQuestions) {
            newTasks.push({
              user_id: userId,
              subject_id: selectedSubject.id,
              module_number: modNum,
              title: `${selectedSubject.code} M${modNum} (${q.frequency}x): ${q.merged_text.slice(0, 90)}`,
              due_date: dueIso,
              completed: false,
              source_analysis_id: roadmap.analysisId,
            });
          }
        } else {
          newTasks.push({
            user_id: userId,
            subject_id: selectedSubject.id,
            module_number: modNum,
            title: `${selectedSubject.code} Module ${modNum} revision (20-mark either-or pair)`,
            due_date: dueIso,
            completed: false,
            source_analysis_id: roadmap.analysisId,
          });
        }
      });

      const { error } = await supabase.from("study_tasks").insert(newTasks);
      if (error) throw error;
      setStatusMsg(`Added ${newTasks.length} roadmap tasks to Study Plan.`);
    } catch (err) {
      setErrorMsg(err.message || "Could not create study tasks.");
    } finally {
      setSavingPlan(false);
    }
  }

  return (
    <main className="flex-1 w-full max-w-[1000px] mx-auto px-4 sm:px-8 py-6 sm:py-8 flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-2xl sm:text-3xl font-semibold text-[var(--text)]">
            Target Planner
          </h1>
          <p className="text-sm text-[var(--muted)] mt-1">
            Calculate exact SEE marks needed per subject for {schemeCfg.name}.
          </p>
        </div>
        <span className="px-3 py-1 rounded-full text-xs border border-[var(--border)] bg-[var(--surface)] text-[var(--muted)]">
          Semester {selectedSubject?.semester || profile?.semester || 4}
        </span>
      </div>

      {!schemeCfg.configured ? (
        <div className="bg-[var(--surface)] border border-amber-500/40 rounded-xl p-6 text-sm text-amber-200">
          {schemeCfg.name} grading rules are <strong>not configured</strong> yet. Switch to 2022 Scheme or wait for official VTU regulations to be added in <code>lib/vtu.js</code>.
        </div>
      ) : (
        <>
          {/* Target Inputs */}
          <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-5 flex flex-col gap-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="text-sm font-semibold text-[var(--text)]">Target SGPA</div>
                  <div className="text-xs text-[var(--muted)]">Desired score this semester</div>
                </div>
                <input
                  type="number"
                  step="0.01"
                  min="4"
                  max="10"
                  value={targetSgpa}
                  onChange={(e) => setTargetSgpa(e.target.value)}
                  className="w-24 rounded-lg bg-[var(--bg)] border border-[var(--border)] px-3 py-2 text-right text-lg font-semibold text-[var(--accent)] outline-none"
                />
              </div>
              {requiredSgpaFromCgpa !== null && (
                <div className="text-xs text-[var(--muted)] pt-2 border-t border-[var(--border)]">
                  To reach Target CGPA <strong>{targetCgpa}</strong> ({cgpaToPercentage(targetCgpa)}%), you need SGPA{" "}
                  <strong className="text-[var(--accent)]">{requiredSgpaFromCgpa}</strong> this semester.
                </div>
              )}
            </div>

            <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-5 flex flex-col gap-3">
              <div className="text-sm font-semibold text-[var(--text)]">CGPA Calculator</div>
              <div className="grid grid-cols-3 gap-2">
                <label className="text-[11px] text-[var(--muted)]">
                  Past CGPA
                  <input
                    type="number"
                    step="0.01"
                    value={pastCgpa}
                    onChange={(e) => setPastCgpa(e.target.value)}
                    placeholder="7.5"
                    className="w-full mt-1 rounded-lg bg-[var(--bg)] border border-[var(--border)] px-2.5 py-1.5 text-sm text-[var(--text)]"
                  />
                </label>
                <label className="text-[11px] text-[var(--muted)]">
                  Past Credits
                  <input
                    type="number"
                    value={pastCredits}
                    onChange={(e) => setPastCredits(e.target.value)}
                    placeholder="80"
                    className="w-full mt-1 rounded-lg bg-[var(--bg)] border border-[var(--border)] px-2.5 py-1.5 text-sm text-[var(--text)]"
                  />
                </label>
                <label className="text-[11px] text-[var(--muted)]">
                  Target CGPA
                  <input
                    type="number"
                    step="0.01"
                    value={targetCgpa}
                    onChange={(e) => setTargetCgpa(e.target.value)}
                    placeholder="7.8"
                    className="w-full mt-1 rounded-lg bg-[var(--bg)] border border-[var(--border)] px-2.5 py-1.5 text-sm text-[var(--text)]"
                  />
                </label>
              </div>
            </div>
          </section>

          {missingCreditSubjects.length > 0 && (
            <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 text-xs text-amber-200">
              Credits are not configured in Admin for:{" "}
              {missingCreditSubjects.map((s) => s.code).join(", ")}. Subjects without credits are excluded from SGPA math until configured.
            </div>
          )}

          {statusMsg && (
            <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-300">
              {statusMsg}
            </div>
          )}
          {errorMsg && (
            <div className="rounded-lg border border-red-500/40 bg-red-500/10 px-4 py-2.5 text-xs text-red-300">
              {errorMsg}
            </div>
          )}

          {/* CIE Input + Recommended SEE Mix */}
          <section className="bg-[var(--surface)] border border-[var(--border)] rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-[var(--border)] flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-semibold text-[var(--text)]">
                  CIE Marks &amp; Needed SEE Score
                </h2>
                <p className="text-xs text-[var(--muted)]">
                  {planResult.impossible
                    ? `Target ${effectiveTargetSgpa} is not reachable with current CIE. Best reachable SGPA: ${planResult.maxReachableSgpa}.`
                    : `Planned SGPA: ${planResult.achievedSgpa} (Max reachable: ${planResult.maxReachableSgpa})`}
                </p>
              </div>
              <button
                type="button"
                disabled={savingPlan}
                onClick={handleSaveTarget}
                className="px-4 py-2 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-xs sm:text-sm font-medium cursor-pointer"
              >
                {savingPlan ? "Saving..." : "Save Target"}
              </button>
            </div>

            {planResult.rows.length === 0 ? (
              <div className="p-6 text-sm text-[var(--muted)]">
                Add credits to subjects in Admin to compute the SGPA target mix.
              </div>
            ) : (
              <div className="divide-y divide-[var(--border)]">
                {planResult.rows.map((row) => (
                  <div
                    key={row.id}
                    className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-[var(--text)]">
                        {row.code} — {row.name}
                      </div>
                      <div className="text-xs text-[var(--muted)]">
                        {row.credits} credits {row.isHard ? "· Marked hard" : ""}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-4">
                      <label className="text-xs text-[var(--muted)] flex items-center gap-2">
                        CIE (/50):
                        <input
                          type="number"
                          min="0"
                          max="50"
                          value={cieMap[row.id] ?? 35}
                          onChange={(e) =>
                            setCieMap((prev) => ({
                              ...prev,
                              [row.id]: Number(e.target.value),
                            }))
                          }
                          className="w-16 rounded-lg bg-[var(--bg)] border border-[var(--border)] px-2 py-1 text-sm text-[var(--text)]"
                        />
                      </label>

                      <span className="px-2.5 py-1 rounded-full text-xs font-medium bg-[var(--accent-soft)] text-[var(--accent)]">
                        Target: {row.targetGrade}
                      </span>

                      <div className="text-right min-w-[90px]">
                        <div className="text-xs text-[var(--muted)]">SEE Needed</div>
                        <div className="text-sm font-semibold text-[var(--text)]">
                          {row.reachable ? `${row.seeNeeded} / 100` : "Not reachable"}
                        </div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* 5-Module Exam Roadmap for Selected Subject */}
          <section className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-5 flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-semibold text-[var(--text)]">
                  5-Module Roadmap ({selectedSubject?.code || "Select subject"})
                </h2>
                <p className="text-xs text-[var(--muted)]">
                  Covers all 5 modules (each has a compulsory 20-mark either-or pair in VTU).
                </p>
              </div>
              {roadmap?.sections?.length > 0 && (
                <button
                  type="button"
                  disabled={savingPlan}
                  onClick={handlePushRoadmapToTasks}
                  className="px-3.5 py-2 rounded-lg bg-[var(--surface-elevated)] border border-[var(--border)] hover:border-[var(--border-hover)] text-xs font-medium text-[var(--text)] cursor-pointer"
                >
                  Send Roadmap to Study Plan
                </button>
              )}
            </div>

            {!roadmap?.sections?.length ? (
              <div className="rounded-lg bg-[var(--bg)] border border-[var(--border)] p-4 text-sm text-[var(--muted)] flex flex-wrap items-center justify-between gap-3">
                <span>
                  No PYQ analysis found for {selectedSubject?.code || "this subject"}. Upload PYQs in PYQ Analyzer to populate high-frequency questions here.
                </span>
                <Link
                  href="/analyzer"
                  className="px-3 py-1.5 rounded-lg bg-[var(--accent)] text-white text-xs font-medium"
                >
                  Open PYQ Analyzer
                </Link>
              </div>
            ) : (
              <div className="flex flex-col gap-3">
                {[1, 2, 3, 4, 5].map((m) => {
                  const sec = roadmap.sections.find((s) => s.module_number === m);
                  const modTitle =
                    roadmap.modules.find((x) => Number(x.module_number) === m)?.title ||
                    sec?.module_title ||
                    `Module ${m}`;
                  const topQs = (sec?.rows || [])
                    .filter((r) => r.frequency >= 2)
                    .slice(0, 3);

                  return (
                    <div
                      key={m}
                      className="rounded-lg bg-[var(--bg)] border border-[var(--border)] p-3.5 flex flex-col gap-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-semibold text-[var(--text)]">
                          Module {m} — {modTitle}
                        </span>
                        <span className="text-xs text-[var(--muted)]">
                          {topQs.length} repeated target(s)
                        </span>
                      </div>
                      {topQs.length === 0 ? (
                        <p className="text-xs text-[var(--muted)]">
                          No ★★/★★★ repeated questions yet in this module — review full module notes.
                        </p>
                      ) : (
                        <ul className="space-y-1 text-xs text-[var(--muted)]">
                          {topQs.map((q) => (
                            <li key={q.id}>
                              <strong className="text-[var(--accent)]">
                                {q.frequency >= 3 ? "★★★" : "★★"}
                              </strong>{" "}
                              {q.merged_text}
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            <p className="text-xs text-[var(--muted)]">
              Note: Past frequency helps prioritize revision, but does not guarantee what will be asked in the exam.
            </p>
          </section>
        </>
      )}
    </main>
  );
}
