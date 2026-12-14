"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { useApp } from "@/components/AppContext";
import { buildStudyPlanIcs } from "@/lib/ics";
import { triggerBlobDownload } from "@/lib/download";

export default function StudyPlanPage() {
  const { userId, profile, subjects, selectedSubject } = useApp();
  const [tasks, setTasks] = useState([]);
  const [exams, setExams] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [newTaskTitle, setNewTaskTitle] = useState("");
  const [newTaskDate, setNewTaskDate] = useState("");
  const [newTaskMod, setNewTaskMod] = useState("");
  const [examDateInput, setExamDateInput] = useState("");
  const [savingExam, setSavingExam] = useState(false);

  const [todayIso, setTodayIso] = useState("");
  useEffect(() => {
    const iso = new Date().toISOString().slice(0, 10);
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setTodayIso(iso);
    setNewTaskDate((prev) => prev || iso);
  }, []);

  const subjectById = useMemo(
    () => new Map(subjects.map((s) => [s.id, s])),
    [subjects]
  );

  const fetchPlanData = useCallback(async () => {
    if (!todayIso) return null;
    const supabase = createClient();
    const [{ data: taskRows, error: tErr }, { data: examRows, error: eErr }] =
      await Promise.all([
        supabase
          .from("study_tasks")
          .select("*")
          .eq("user_id", userId)
          .order("due_date", { ascending: true })
          .order("created_at", { ascending: true }),
        supabase
          .from("exams")
          .select("*")
          .eq("user_id", userId)
          .order("exam_date", { ascending: true }),
      ]);
    if (tErr) throw tErr;
    if (eErr) throw eErr;

    // Automatically move missed tasks forward to today
    const missed = (taskRows || []).filter(
      (t) => !t.completed && t.due_date < todayIso
    );
    if (missed.length > 0) {
      await supabase
        .from("study_tasks")
        .update({ due_date: todayIso })
        .in(
          "id",
          missed.map((m) => m.id)
        )
        .eq("user_id", userId);
    }

    const updatedTasks = (taskRows || []).map((t) =>
      !t.completed && t.due_date < todayIso
        ? { ...t, movedFromYesterday: true, due_date: todayIso }
        : t
    );

    return { tasks: updatedTasks, exams: examRows || [] };
  }, [userId, todayIso]);

  useEffect(() => {
    if (!todayIso) return;
    let active = true;
    fetchPlanData()
      .then((res) => {
        if (!active || !res) return;
        setTasks(res.tasks);
        setExams(res.exams);
        const selExam = res.exams.find((e) => e.subject_id === selectedSubject?.id);
        setExamDateInput(selExam?.exam_date || "");
        setLoading(false);
      })
      .catch((err) => {
        if (!active) return;
        setError(err.message || "Could not load study plan.");
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [fetchPlanData, selectedSubject?.id, todayIso]);

  async function handleAddTask(e) {
    e.preventDefault();
    if (!newTaskTitle.trim()) return;
    setError("");
    try {
      const supabase = createClient();
      const { data, error: insErr } = await supabase
        .from("study_tasks")
        .insert({
          user_id: userId,
          subject_id: selectedSubject?.id || null,
          module_number: newTaskMod ? Number(newTaskMod) : null,
          title: newTaskTitle.trim(),
          due_date: newTaskDate || todayIso,
          completed: false,
        })
        .select("*")
        .single();
      if (insErr) throw insErr;
      setTasks((prev) => [...prev, data]);
      setNewTaskTitle("");
    } catch (err) {
      setError(err.message || "Could not add task.");
    }
  }

  async function toggleTask(task) {
    const nextCompleted = !task.completed;
    setTasks((prev) =>
      prev.map((t) => (t.id === task.id ? { ...t, completed: nextCompleted } : t))
    );
    try {
      const supabase = createClient();
      const { error: uErr } = await supabase
        .from("study_tasks")
        .update({
          completed: nextCompleted,
          completed_at: nextCompleted ? new Date().toISOString() : null,
        })
        .eq("id", task.id)
        .eq("user_id", userId);
      if (uErr) throw uErr;
    } catch (err) {
      setError(err.message || "Could not update task.");
    }
  }

  async function saveExamDate(e) {
    e.preventDefault();
    if (!selectedSubject?.id || !examDateInput) return;
    setSavingExam(true);
    setError("");
    try {
      const supabase = createClient();
      const { data, error: exErr } = await supabase
        .from("exams")
        .upsert(
          {
            user_id: userId,
            subject_id: selectedSubject.id,
            exam_date: examDateInput,
            exam_name: `${selectedSubject.code} SEE`,
          },
          { onConflict: "user_id,subject_id" }
        )
        .select("*")
        .single();
      if (exErr) throw exErr;
      setExams((prev) => {
        const filtered = prev.filter((x) => x.subject_id !== selectedSubject.id);
        return [...filtered, data].sort((a, b) =>
          a.exam_date.localeCompare(b.exam_date)
        );
      });
    } catch (err) {
      setError(err.message || "Could not save exam date.");
    } finally {
      setSavingExam(false);
    }
  }

  function handleExportIcs() {
    const enrichedExams = exams.map((ex) => ({
      ...ex,
      subject_code: subjectById.get(ex.subject_id)?.code || "",
    }));
    const icsText = buildStudyPlanIcs({
      tasks,
      exams: enrichedExams,
      preferredStudyTime: profile?.onboarding_data?.preferredTime || "evening",
    });
    const blob = new Blob([icsText], { type: "text/calendar;charset=utf-8" });
    triggerBlobDownload(blob, "VTU_Study_Plan.ics");
  }

  const todayTasks = tasks.filter((t) => t.due_date <= todayIso);
  const upcomingTasks = tasks.filter((t) => t.due_date > todayIso);

  const progressBySubject = useMemo(() => {
    const map = new Map();
    for (const t of tasks) {
      if (!t.subject_id) continue;
      if (!map.has(t.subject_id)) map.set(t.subject_id, { total: 0, done: 0 });
      const entry = map.get(t.subject_id);
      entry.total += 1;
      if (t.completed) entry.done += 1;
    }
    return Array.from(map.entries()).map(([sid, counts]) => ({
      subject: subjectById.get(sid),
      pct: Math.round((counts.done / counts.total) * 100),
      ...counts,
    }));
  }, [tasks, subjectById]);

  return (
    <main className="flex-1 w-full max-w-[1040px] mx-auto px-4 sm:px-8 py-6 sm:py-8 flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl sm:text-3xl font-semibold text-[var(--text)]">
            Study Plan
          </h1>
          <p className="text-sm text-[var(--muted)] mt-1">
            Daily execution, automatic missed-task rollovers, exam countdowns, and calendar reminders.
          </p>
        </div>

        <button
          type="button"
          onClick={handleExportIcs}
          disabled={tasks.length === 0 && exams.length === 0}
          className="px-4 py-2 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-50 text-white text-xs sm:text-sm font-medium cursor-pointer"
        >
          Add to calendar (.ics)
        </button>
      </div>

      {error && (
        <div className="rounded-lg border border-red-500/40 bg-red-500/10 px-4 py-2.5 text-xs text-red-300">
          {error}
        </div>
      )}

      {/* Exam Dates */}
      <section className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-5 flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-[var(--text)]">Exam Countdowns</h2>
            <p className="text-xs text-[var(--muted)]">
              Set exam date for {selectedSubject?.code || "selected subject"}
            </p>
          </div>
          <form onSubmit={saveExamDate} className="flex items-center gap-2">
            <input
              type="date"
              value={examDateInput}
              onChange={(e) => setExamDateInput(e.target.value)}
              className="rounded-lg bg-[var(--bg)] border border-[var(--border)] px-3 py-1.5 text-xs text-[var(--text)]"
            />
            <button
              type="submit"
              disabled={savingExam || !examDateInput || !selectedSubject}
              className="px-3 py-1.5 rounded-lg bg-[var(--surface-elevated)] border border-[var(--border)] text-xs font-medium text-[var(--text)] cursor-pointer"
            >
              {savingExam ? "Saving..." : "Save date"}
            </button>
          </form>
        </div>

        {exams.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {exams.map((ex) => {
              const subj = subjectById.get(ex.subject_id);
              const days = todayIso
                ? Math.ceil(
                    (new Date(`${ex.exam_date}T00:00:00Z`).getTime() -
                      new Date(`${todayIso}T00:00:00Z`).getTime()) /
                      (1000 * 60 * 60 * 24)
                  )
                : null;
              return (
                <div
                  key={ex.id}
                  className="px-3 py-2 rounded-lg bg-[var(--bg)] border border-[var(--border)] text-xs flex items-center gap-2"
                >
                  <span className="font-semibold text-[var(--text)]">
                    {subj?.code || "Exam"}
                  </span>
                  <span className="text-[var(--muted)]">{ex.exam_date}</span>
                  {days !== null && (
                    <span className="px-2 py-0.5 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] font-medium">
                      {days >= 0 ? `${days}d left` : "Past"}
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Tasks Column */}
        <div className="lg:col-span-2 flex flex-col gap-6">
          <section className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-5 flex flex-col gap-4">
            <h2 className="text-base font-semibold text-[var(--text)]">
              Today ({todayTasks.filter((t) => t.completed).length}/{todayTasks.length} done)
            </h2>

            {loading ? (
              <div className="text-sm text-[var(--muted)]">Loading tasks...</div>
            ) : todayTasks.length === 0 ? (
              <div className="text-sm text-[var(--muted)]">
                No tasks scheduled for today. Add one below or generate a roadmap in Target Planner.
              </div>
            ) : (
              <div className="flex flex-col gap-2">
                {todayTasks.map((t) => {
                  const subj = subjectById.get(t.subject_id);
                  return (
                    <label
                      key={t.id}
                      className="flex items-start gap-3 p-3 rounded-lg bg-[var(--bg)] border border-[var(--border)] cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={t.completed}
                        onChange={() => toggleTask(t)}
                        className="mt-0.5 w-4 h-4 accent-[var(--accent)]"
                      />
                      <div className="min-w-0 flex-1">
                        <div
                          className={`text-sm ${
                            t.completed
                              ? "line-through text-[var(--muted)]"
                              : "text-[var(--text)]"
                          }`}
                        >
                          {t.title}
                        </div>
                        <div className="text-[11px] text-[var(--muted)] mt-0.5">
                          {subj?.code || "General"}
                          {t.module_number ? ` · Module ${t.module_number}` : ""}
                          {t.movedFromYesterday ? " · Rolled over from earlier" : ""}
                        </div>
                      </div>
                    </label>
                  );
                })}
              </div>
            )}

            <form
              onSubmit={handleAddTask}
              className="pt-3 border-t border-[var(--border)] grid grid-cols-1 sm:grid-cols-4 gap-2"
            >
              <input
                value={newTaskTitle}
                onChange={(e) => setNewTaskTitle(e.target.value)}
                placeholder="New study task..."
                className="sm:col-span-2 rounded-lg bg-[var(--bg)] border border-[var(--border)] px-3 py-2 text-xs text-[var(--text)]"
              />
              <select
                value={newTaskMod}
                onChange={(e) => setNewTaskMod(e.target.value)}
                className="rounded-lg bg-[var(--bg)] border border-[var(--border)] px-2.5 py-2 text-xs text-[var(--text)]"
              >
                <option value="">Module (any)</option>
                {[1, 2, 3, 4, 5].map((m) => (
                  <option key={m} value={m}>Module {m}</option>
                ))}
              </select>
              <div className="flex gap-2">
                <input
                  type="date"
                  value={newTaskDate}
                  onChange={(e) => setNewTaskDate(e.target.value)}
                  className="w-full rounded-lg bg-[var(--bg)] border border-[var(--border)] px-2 py-2 text-xs text-[var(--text)]"
                />
                <button
                  type="submit"
                  className="px-3 py-2 rounded-lg bg-[var(--accent)] text-white text-xs font-medium shrink-0 cursor-pointer"
                >
                  Add
                </button>
              </div>
            </form>
          </section>

          {upcomingTasks.length > 0 && (
            <section className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-5 flex flex-col gap-3">
              <h2 className="text-base font-semibold text-[var(--text)]">Upcoming</h2>
              {upcomingTasks.map((t) => (
                <div
                  key={t.id}
                  className="flex items-center justify-between gap-2 p-2.5 rounded-lg bg-[var(--bg)] border border-[var(--border)] text-xs"
                >
                  <span className="text-[var(--text)] truncate">{t.title}</span>
                  <span className="text-[var(--muted)] shrink-0">{t.due_date}</span>
                </div>
              ))}
            </section>
          )}
        </div>

        {/* Subject Progress Column */}
        <section className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-5 flex flex-col gap-4 self-start">
          <h2 className="text-base font-semibold text-[var(--text)]">Subject Progress</h2>
          {progressBySubject.length === 0 ? (
            <p className="text-xs text-[var(--muted)]">
              Add tasks for subjects to track completion progress.
            </p>
          ) : (
            <div className="flex flex-col gap-3">
              {progressBySubject.map((item, idx) => (
                <div key={item.subject?.id || idx} className="flex flex-col gap-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-[var(--text)] truncate">
                      {item.subject?.code || "Subject"}
                    </span>
                    <span className="text-[var(--muted)]">
                      {item.done}/{item.total} ({item.pct}%)
                    </span>
                  </div>
                  <div className="w-full h-1.5 rounded-full bg-[var(--bg)] overflow-hidden">
                    <div
                      className="h-full bg-[var(--accent)]"
                      style={{ width: `${item.pct}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
