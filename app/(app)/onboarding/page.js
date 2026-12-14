"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { useApp } from "@/components/AppContext";

const TOTAL_STEPS = 10;

export default function OnboardingPage() {
  const router = useRouter();
  const { userId, profile, setProfile, subjects } = useApp();
  const existing = profile?.onboarding_data || {};

  const [step, setStep] = useState(1);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const [fullName, setFullName] = useState(profile?.full_name || "");
  const [scheme, setScheme] = useState(profile?.scheme || "2022");
  const [branch, setBranch] = useState(profile?.branch || "CSE");
  const [semester, setSemester] = useState(profile?.semester || 5);
  const [electives, setElectives] = useState(existing.electives || []);
  const [hardSubjects, setHardSubjects] = useState(existing.hardSubjects || []);
  const [hardModules, setHardModules] = useState(existing.hardModules || []);
  const [confidence, setConfidence] = useState(existing.confidence || {});
  const [currentCgpa, setCurrentCgpa] = useState(existing.currentCgpa || "");
  const [creditsEarned, setCreditsEarned] = useState(existing.creditsEarned || "");
  const [targetSgpa, setTargetSgpa] = useState(existing.targetSgpa || "");
  const [targetCgpa, setTargetCgpa] = useState(existing.targetCgpa || "");
  const [backlogs, setBacklogs] = useState(existing.backlogs || "0");
  const [weekdayHours, setWeekdayHours] = useState(existing.weekdayHours || "2");
  const [weekendHours, setWeekendHours] = useState(existing.weekendHours || "5");
  const [preferredTime, setPreferredTime] = useState(existing.preferredTime || "evening");
  const [mainDifficulty, setMainDifficulty] = useState(existing.mainDifficulty || "understanding");
  const [preferredWay, setPreferredWay] = useState(existing.preferredWay || "notes");
  const [panicLevel, setPanicLevel] = useState(existing.panicLevel || "moderate");

  const semSubjects = subjects.filter(
    (s) => s.scheme === scheme && Number(s.semester) === Number(semester)
  );
  const displaySubjects = semSubjects.length > 0 ? semSubjects : subjects;

  function toggleArrayValue(list, setList, val) {
    setList(list.includes(val) ? list.filter((x) => x !== val) : [...list, val]);
  }

  async function finishOnboarding({ skipped = false } = {}) {
    setSaving(true);
    setError("");
    try {
      const supabase = createClient();
      const onboardingData = skipped
        ? existing
        : {
            electives,
            hardSubjects,
            hardModules,
            confidence,
            currentCgpa,
            creditsEarned,
            targetSgpa,
            targetCgpa,
            backlogs,
            weekdayHours,
            weekendHours,
            preferredTime,
            mainDifficulty,
            preferredWay,
            panicLevel,
          };

      const { data, error: saveErr } = await supabase
        .from("profiles")
        .update({
          full_name: fullName.trim() || profile?.full_name || "Student",
          scheme,
          branch,
          semester: Number(semester),
          onboarding_completed: true,
          onboarding_data: onboardingData,
        })
        .eq("id", userId)
        .select("*")
        .single();

      if (saveErr) throw saveErr;
      setProfile(data);
      router.push("/home");
    } catch (err) {
      setError(err.message || "Could not save onboarding.");
    } finally {
      setSaving(false);
    }
  }

  const pct = Math.round((step / TOTAL_STEPS) * 100);

  return (
    <main className="flex-1 flex items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-[560px] bg-[var(--surface)] border border-[var(--border)] rounded-xl p-5 sm:p-7 flex flex-col gap-5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-sm font-semibold text-[var(--text)]">
            VTU Study Coach Setup
          </span>
          <span className="px-2.5 py-0.5 rounded-full text-xs border border-[var(--border)] text-[var(--muted)]">
            {step} of {TOTAL_STEPS}
          </span>
        </div>

        <div className="w-full h-1.5 rounded-full bg-[var(--bg)] overflow-hidden">
          <div
            className="h-full bg-[var(--accent)] transition-all duration-200"
            style={{ width: `${pct}%` }}
          />
        </div>

        {error && (
          <div className="rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-300">
            {error}
          </div>
        )}

        {step === 1 && (
          <div className="flex flex-col gap-3">
            <h1 className="text-xl font-semibold text-[var(--text)]">What should I call you?</h1>
            <input
              type="text"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="Your first name or full name"
              className="rounded-lg bg-[var(--bg)] border border-[var(--border)] focus:border-[var(--accent)] px-3.5 py-2.5 text-sm text-[var(--text)] outline-none"
            />
          </div>
        )}

        {step === 2 && (
          <div className="flex flex-col gap-3">
            <h1 className="text-xl font-semibold text-[var(--text)]">
              Which VTU scheme, branch &amp; semester?
            </h1>
            <div className="flex flex-wrap gap-2">
              {["2022", "2025"].map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setScheme(s)}
                  className={`px-3.5 py-2 rounded-full text-xs font-medium border cursor-pointer ${
                    scheme === s
                      ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                      : "border-[var(--border)] text-[var(--muted)]"
                  }`}
                >
                  {s} Scheme
                </button>
              ))}
            </div>
            <input
              type="text"
              value={branch}
              onChange={(e) => setBranch(e.target.value)}
              placeholder="Branch (e.g. CSE)"
              className="rounded-lg bg-[var(--bg)] border border-[var(--border)] px-3.5 py-2 text-sm text-[var(--text)]"
            />
            <div className="flex flex-wrap gap-2">
              {[1, 2, 3, 4, 5, 6, 7, 8].map((sem) => (
                <button
                  key={sem}
                  type="button"
                  onClick={() => setSemester(sem)}
                  className={`px-3 py-1.5 rounded-full text-xs font-medium border cursor-pointer ${
                    Number(semester) === sem
                      ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                      : "border-[var(--border)] text-[var(--muted)]"
                  }`}
                >
                  Sem {sem}
                </button>
              ))}
            </div>
          </div>
        )}

        {step === 3 && (
          <div className="flex flex-col gap-3">
            <h1 className="text-xl font-semibold text-[var(--text)]">
              Any electives you are taking?
            </h1>
            <div className="flex flex-wrap gap-2 max-h-56 overflow-y-auto">
              {displaySubjects.map((subj) => {
                const active = electives.includes(subj.id);
                return (
                  <button
                    key={subj.id}
                    type="button"
                    onClick={() => toggleArrayValue(electives, setElectives, subj.id)}
                    className={`px-3 py-1.5 rounded-full text-xs border text-left cursor-pointer ${
                      active
                        ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--text)]"
                        : "border-[var(--border)] text-[var(--muted)]"
                    }`}
                  >
                    {subj.code} {subj.name}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {step === 4 && (
          <div className="flex flex-col gap-3">
            <h1 className="text-xl font-semibold text-[var(--text)]">
              Which subject feels hardest?
            </h1>
            <p className="text-xs text-[var(--muted)]">
              Target Planner &amp; Study Plan will protect these when scheduling.
            </p>
            <div className="flex flex-wrap gap-2 max-h-56 overflow-y-auto">
              {displaySubjects.map((subj) => {
                const active = hardSubjects.includes(subj.id);
                return (
                  <button
                    key={subj.id}
                    type="button"
                    onClick={() => toggleArrayValue(hardSubjects, setHardSubjects, subj.id)}
                    className={`px-3 py-1.5 rounded-full text-xs border text-left cursor-pointer ${
                      active
                        ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--text)]"
                        : "border-[var(--border)] text-[var(--muted)]"
                    }`}
                  >
                    {subj.code} {subj.name}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {step === 5 && (
          <div className="flex flex-col gap-3">
            <h1 className="text-xl font-semibold text-[var(--text)]">
              Which modules usually feel hardest?
            </h1>
            <div className="flex flex-wrap gap-2">
              {[1, 2, 3, 4, 5].map((m) => {
                const active = hardModules.includes(m);
                return (
                  <button
                    key={m}
                    type="button"
                    onClick={() => toggleArrayValue(hardModules, setHardModules, m)}
                    className={`px-3.5 py-2 rounded-full text-xs font-medium border cursor-pointer ${
                      active
                        ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                        : "border-[var(--border)] text-[var(--muted)]"
                    }`}
                  >
                    Module {m}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {step === 6 && (
          <div className="flex flex-col gap-3">
            <h1 className="text-xl font-semibold text-[var(--text)]">
              Confidence per subject (1–5)
            </h1>
            <div className="flex flex-col gap-2 max-h-56 overflow-y-auto">
              {displaySubjects.slice(0, 6).map((subj) => (
                <div key={subj.id} className="flex items-center justify-between gap-2 text-xs">
                  <span className="truncate text-[var(--text)]">{subj.code}</span>
                  <div className="flex gap-1 shrink-0">
                    {[1, 2, 3, 4, 5].map((lvl) => (
                      <button
                        key={lvl}
                        type="button"
                        onClick={() =>
                          setConfidence((prev) => ({ ...prev, [subj.id]: lvl }))
                        }
                        className={`w-7 h-7 rounded-lg border cursor-pointer ${
                          confidence[subj.id] === lvl
                            ? "border-[var(--accent)] bg-[var(--accent)] text-white"
                            : "border-[var(--border)] text-[var(--muted)]"
                        }`}
                      >
                        {lvl}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {step === 7 && (
          <div className="flex flex-col gap-3">
            <h1 className="text-xl font-semibold text-[var(--text)]">
              Current CGPA &amp; credits earned
            </h1>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                type="number"
                step="0.01"
                value={currentCgpa}
                onChange={(e) => setCurrentCgpa(e.target.value)}
                placeholder="Current CGPA (e.g. 7.5)"
                className="rounded-lg bg-[var(--bg)] border border-[var(--border)] px-3 py-2 text-sm text-[var(--text)]"
              />
              <input
                type="number"
                value={creditsEarned}
                onChange={(e) => setCreditsEarned(e.target.value)}
                placeholder="Credits earned (e.g. 80)"
                className="rounded-lg bg-[var(--bg)] border border-[var(--border)] px-3 py-2 text-sm text-[var(--text)]"
              />
            </div>
          </div>
        )}

        {step === 8 && (
          <div className="flex flex-col gap-3">
            <h1 className="text-xl font-semibold text-[var(--text)]">
              Target SGPA, Target CGPA &amp; backlogs
            </h1>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <input
                type="number"
                step="0.01"
                value={targetSgpa}
                onChange={(e) => setTargetSgpa(e.target.value)}
                placeholder="Target SGPA"
                className="rounded-lg bg-[var(--bg)] border border-[var(--border)] px-3 py-2 text-sm text-[var(--text)]"
              />
              <input
                type="number"
                step="0.01"
                value={targetCgpa}
                onChange={(e) => setTargetCgpa(e.target.value)}
                placeholder="Target CGPA"
                className="rounded-lg bg-[var(--bg)] border border-[var(--border)] px-3 py-2 text-sm text-[var(--text)]"
              />
              <input
                type="number"
                value={backlogs}
                onChange={(e) => setBacklogs(e.target.value)}
                placeholder="Active backlogs"
                className="rounded-lg bg-[var(--bg)] border border-[var(--border)] px-3 py-2 text-sm text-[var(--text)]"
              />
            </div>
          </div>
        )}

        {step === 9 && (
          <div className="flex flex-col gap-3">
            <h1 className="text-xl font-semibold text-[var(--text)]">
              Study hours &amp; preferred time
            </h1>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="text-xs text-[var(--muted)]">
                Weekday hours/day
                <input
                  type="number"
                  value={weekdayHours}
                  onChange={(e) => setWeekdayHours(e.target.value)}
                  className="w-full mt-1 rounded-lg bg-[var(--bg)] border border-[var(--border)] px-3 py-2 text-sm text-[var(--text)]"
                />
              </label>
              <label className="text-xs text-[var(--muted)]">
                Weekend hours/day
                <input
                  type="number"
                  value={weekendHours}
                  onChange={(e) => setWeekendHours(e.target.value)}
                  className="w-full mt-1 rounded-lg bg-[var(--bg)] border border-[var(--border)] px-3 py-2 text-sm text-[var(--text)]"
                />
              </label>
            </div>
            <div className="flex flex-wrap gap-2">
              {["morning", "afternoon", "evening", "night"].map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setPreferredTime(t)}
                  className={`px-3 py-1.5 rounded-full text-xs capitalize border cursor-pointer ${
                    preferredTime === t
                      ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                      : "border-[var(--border)] text-[var(--muted)]"
                  }`}
                >
                  {t}
                </button>
              ))}
            </div>
          </div>
        )}

        {step === 10 && (
          <div className="flex flex-col gap-4">
            <h1 className="text-xl font-semibold text-[var(--text)]">
              How can I coach you best?
            </h1>
            <div>
              <div className="text-xs text-[var(--muted)] mb-1.5">Main difficulty</div>
              <div className="flex flex-wrap gap-2">
                {["understanding", "remembering", "writing answers", "diagrams", "time"].map(
                  (d) => (
                    <button
                      key={d}
                      type="button"
                      onClick={() => setMainDifficulty(d)}
                      className={`px-3 py-1.5 rounded-full text-xs capitalize border cursor-pointer ${
                        mainDifficulty === d
                          ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                          : "border-[var(--border)] text-[var(--muted)]"
                      }`}
                    >
                      {d}
                    </button>
                  )
                )}
              </div>
            </div>
            <div>
              <div className="text-xs text-[var(--muted)] mb-1.5">Preferred way to learn</div>
              <div className="flex flex-wrap gap-2">
                {["notes", "videos", "practice"].map((w) => (
                  <button
                    key={w}
                    type="button"
                    onClick={() => setPreferredWay(w)}
                    className={`px-3 py-1.5 rounded-full text-xs capitalize border cursor-pointer ${
                      preferredWay === w
                        ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                        : "border-[var(--border)] text-[var(--muted)]"
                    }`}
                  >
                    {w}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <div className="text-xs text-[var(--muted)] mb-1.5">Exam urgency / panic level</div>
              <div className="flex flex-wrap gap-2">
                {["calm", "moderate", "high"].map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setPanicLevel(p)}
                    className={`px-3 py-1.5 rounded-full text-xs capitalize border cursor-pointer ${
                      panicLevel === p
                        ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                        : "border-[var(--border)] text-[var(--muted)]"
                    }`}
                  >
                    {p}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        <div className="flex items-center justify-between pt-3 border-t border-[var(--border)]">
          <div className="flex gap-2">
            {step > 1 && (
              <button
                type="button"
                onClick={() => setStep((s) => s - 1)}
                className="px-3.5 py-2 rounded-lg border border-[var(--border)] text-xs text-[var(--muted)] hover:text-[var(--text)] cursor-pointer"
              >
                Back
              </button>
            )}
            <button
              type="button"
              disabled={saving}
              onClick={() => finishOnboarding({ skipped: true })}
              className="px-3.5 py-2 rounded-lg border border-[var(--border)] text-xs text-[var(--muted)] hover:text-[var(--text)] cursor-pointer"
            >
              Skip
            </button>
          </div>

          {step < TOTAL_STEPS ? (
            <button
              type="button"
              onClick={() => setStep((s) => s + 1)}
              className="px-4 py-2 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-sm font-medium cursor-pointer"
            >
              Next →
            </button>
          ) : (
            <button
              type="button"
              disabled={saving}
              onClick={() => finishOnboarding({ skipped: false })}
              className="px-4 py-2 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-sm font-medium cursor-pointer"
            >
              {saving ? "Saving..." : "Finish Setup"}
            </button>
          )}
        </div>
      </div>
    </main>
  );
}
