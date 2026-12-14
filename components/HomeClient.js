"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { useApp } from "@/components/AppContext";
import { Icon } from "@/components/Icons";

export function HomeClient() {
  const router = useRouter();
  const { userId, profile, selectedSubject } = useApp();

  const [tasks, setTasks] = useState([]);
  const [tasksLoading, setTasksLoading] = useState(true);
  const [tasksError, setTasksError] = useState("");
  const [newTaskTitle, setNewTaskTitle] = useState("");
  const [addingTask, setAddingTask] = useState(false);

  const [examDaysLeft, setExamDaysLeft] = useState(null);
  const [prompt, setPrompt] = useState("");
  const [marks, setMarks] = useState("10");
  const [mode, setMode] = useState("ai");

  const firstName = (profile?.full_name || "Student").split(" ")[0];
  const subjectId = selectedSubject?.id || null;

  useEffect(() => {
    if (!profile) return;
    if (profile.role === "admin") {
      router.replace("/admin");
      return;
    }
    if (profile.onboarding_completed === false) {
      router.replace("/onboarding");
    }
  }, [profile, router]);

  const fetchTodayData = useCallback(async () => {
    const supabase = createClient();
    const todayIso = new Date().toISOString().slice(0, 10);

    let taskQuery = supabase
      .from("study_tasks")
      .select("id, title, completed, due_date, subject_id, module_number")
      .eq("user_id", userId)
      .lte("due_date", todayIso)
      .order("completed", { ascending: true })
      .order("created_at", { ascending: true })
      .limit(8);

    if (subjectId) {
      taskQuery = taskQuery.or(`subject_id.eq.${subjectId},subject_id.is.null`);
    }

    const { data: taskRows, error: taskErr } = await taskQuery;
    if (taskErr) throw taskErr;

    let daysLeft = null;
    if (subjectId) {
      const { data: examRow } = await supabase
        .from("exams")
        .select("exam_date")
        .eq("user_id", userId)
        .eq("subject_id", subjectId)
        .maybeSingle();

      if (examRow?.exam_date) {
        const diffMs =
          new Date(examRow.exam_date).setHours(0, 0, 0, 0) -
          new Date().setHours(0, 0, 0, 0);
        daysLeft = Math.ceil(diffMs / (1000 * 60 * 60 * 24));
      }
    }

    return { taskRows: taskRows || [], daysLeft };
  }, [userId, subjectId]);

  const loadTodayData = useCallback(async () => {
    setTasksLoading(true);
    setTasksError("");
    try {
      const { taskRows, daysLeft } = await fetchTodayData();
      setTasks(taskRows);
      setExamDaysLeft(daysLeft);
    } catch (err) {
      setTasksError(err.message || "Could not load today's tasks.");
    } finally {
      setTasksLoading(false);
    }
  }, [fetchTodayData]);

  useEffect(() => {
    let active = true;
    fetchTodayData()
      .then(({ taskRows, daysLeft }) => {
        if (!active) return;
        setTasks(taskRows);
        setExamDaysLeft(daysLeft);
        setTasksError("");
        setTasksLoading(false);
      })
      .catch((err) => {
        if (!active) return;
        setTasksError(err.message || "Could not load today's tasks.");
        setTasksLoading(false);
      });
    return () => {
      active = false;
    };
  }, [fetchTodayData]);

  async function handleAddTask(e) {
    e.preventDefault();
    const title = newTaskTitle.trim();
    if (!title) return;

    setAddingTask(true);
    setTasksError("");
    try {
      const supabase = createClient();
      const todayIso = new Date().toISOString().slice(0, 10);
      const { data, error } = await supabase
        .from("study_tasks")
        .insert({
          user_id: userId,
          subject_id: selectedSubject?.id || null,
          title,
          due_date: todayIso,
          completed: false,
        })
        .select("id, title, completed, due_date, subject_id, module_number")
        .single();

      if (error) throw error;
      setTasks((prev) => [data, ...prev]);
      setNewTaskTitle("");
    } catch (err) {
      setTasksError(err.message || "Could not add task.");
    } finally {
      setAddingTask(false);
    }
  }

  async function toggleTask(task) {
    const nextVal = !task.completed;
    setTasks((prev) =>
      prev.map((t) => (t.id === task.id ? { ...t, completed: nextVal } : t))
    );
    try {
      const supabase = createClient();
      const { error } = await supabase
        .from("study_tasks")
        .update({
          completed: nextVal,
          completed_at: nextVal ? new Date().toISOString() : null,
        })
        .eq("id", task.id)
        .eq("user_id", userId);
      if (error) throw error;
    } catch (err) {
      setTasks((prev) =>
        prev.map((t) => (t.id === task.id ? { ...t, completed: !nextVal } : t))
      );
      setTasksError(err.message || "Could not update task.");
    }
  }

  async function deleteTask(taskId) {
    const prevTasks = tasks;
    setTasks((prev) => prev.filter((t) => t.id !== taskId));
    try {
      const supabase = createClient();
      const { error } = await supabase
        .from("study_tasks")
        .delete()
        .eq("id", taskId)
        .eq("user_id", userId);
      if (error) throw error;
    } catch (err) {
      setTasks(prevTasks);
      setTasksError(err.message || "Could not delete task.");
    }
  }

  function handleSendPrompt(e) {
    e?.preventDefault();
    const params = new URLSearchParams();
    if (prompt.trim()) params.set("q", prompt.trim());
    params.set("mode", mode);
    params.set("marks", marks);
    router.push(`/chat?${params.toString()}`);
  }

  return (
    <main className="flex-1 flex flex-col justify-between lg:justify-center items-center px-4 sm:px-8 py-6 sm:py-10 pb-28 lg:pb-10">
      <div className="w-full max-w-[768px] flex flex-col gap-6">
        {/* Greeting + Glowing Orb */}
        <div className="flex flex-col items-center text-center gap-2 pt-2 sm:pt-0">
          <div aria-hidden="true" className="w-10 h-10 rounded-full orb-glow mb-1" />
          <h1 className="text-2xl sm:text-[32px] font-semibold tracking-tight text-[var(--text)] leading-tight">
            Good morning, {firstName}
          </h1>
          <p className="text-[15px] sm:text-base text-[var(--muted)]">
            What are we studying today?
            {selectedSubject ? (
              <span className="text-[var(--text)] font-medium">
                {" "}
                ({selectedSubject.code})
              </span>
            ) : null}
          </p>
        </div>

        {/* Today Card */}
        <section
          aria-label="Today's Study Tasks"
          className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-4 sm:p-6"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <h2 className="text-base font-semibold text-[var(--text)]">Today</h2>
            <Link
              href="/plan"
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[var(--accent-soft)] border border-[var(--accent)]/30 text-[var(--accent)] text-xs font-medium hover:opacity-90 transition-opacity"
            >
              <Icon name="calendar" className="w-3.5 h-3.5" />
              <span>
                {examDaysLeft === null
                  ? "No exam date set"
                  : examDaysLeft === 0
                  ? "Exam today"
                  : examDaysLeft > 0
                  ? `${examDaysLeft} days to exam`
                  : "Exam date passed"}
              </span>
            </Link>
          </div>

          {tasksError && (
            <div className="mb-3 rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-300 flex items-center justify-between gap-2">
              <span>{tasksError}</span>
              <button
                type="button"
                onClick={loadTodayData}
                className="underline shrink-0 cursor-pointer"
              >
                Retry
              </button>
            </div>
          )}

          {tasksLoading ? (
            <div className="py-3 text-sm text-[var(--muted)]">
              Loading your tasks...
            </div>
          ) : tasks.length === 0 ? (
            <p className="text-sm text-[var(--muted)] py-1">
              No study tasks for today yet. Add one below to track your progress.
            </p>
          ) : (
            <div className="flex flex-col gap-1.5 mb-3">
              {tasks.map((task) => (
                <div
                  key={task.id}
                  className="flex items-center justify-between gap-2 p-2 -mx-2 rounded-lg hover:bg-[var(--surface-elevated)] transition-colors group"
                >
                  <label className="flex items-center gap-3 cursor-pointer min-w-0 flex-1">
                    <input
                      type="checkbox"
                      checked={task.completed}
                      onChange={() => toggleTask(task)}
                      className="w-[18px] h-[18px] rounded border border-[var(--border)] bg-[var(--bg)] accent-[var(--accent)] cursor-pointer shrink-0"
                    />
                    <span
                      className={`text-sm sm:text-[15px] truncate ${
                        task.completed
                          ? "line-through text-[var(--muted)]"
                          : "text-[var(--text)]"
                      }`}
                    >
                      {task.title}
                    </span>
                  </label>
                  <button
                    type="button"
                    onClick={() => deleteTask(task.id)}
                    aria-label="Delete task"
                    className="opacity-70 sm:opacity-0 sm:group-hover:opacity-100 text-xs text-[var(--muted)] hover:text-red-400 px-1.5 py-0.5 rounded cursor-pointer"
                  >
                    Remove
                  </button>
                </div>
              ))}
            </div>
          )}

          <form onSubmit={handleAddTask} className="mt-3 pt-3 border-t border-[var(--border)] flex gap-2">
            <input
              type="text"
              value={newTaskTitle}
              onChange={(e) => setNewTaskTitle(e.target.value)}
              placeholder={
                selectedSubject
                  ? `Add a ${selectedSubject.code} task...`
                  : "Add a study task..."
              }
              className="flex-1 min-w-0 rounded-lg bg-[var(--bg)] border border-[var(--border)] focus:border-[var(--accent)] px-3 py-2 text-sm text-[var(--text)] placeholder:text-[var(--muted)] outline-none"
            />
            <button
              type="submit"
              disabled={addingTask || !newTaskTitle.trim()}
              className="px-3.5 py-2 rounded-lg bg-[var(--surface-elevated)] hover:border-[var(--border-hover)] border border-[var(--border)] text-sm font-medium text-[var(--text)] disabled:opacity-50 transition-colors shrink-0 cursor-pointer"
            >
              {addingTask ? "Adding..." : "Add"}
            </button>
          </form>
        </section>

        {/* Prompt Composer (sticky bottom on mobile, inline on desktop) */}
        <section
          aria-label="Ask AI Composer"
          className="flex flex-col gap-3 fixed bottom-0 left-0 right-0 z-20 p-3 bg-[var(--bg)]/95 backdrop-blur border-t border-[var(--border)] lg:static lg:p-0 lg:bg-transparent lg:backdrop-blur-none lg:border-0"
        >
          <form
            onSubmit={handleSendPrompt}
            className="bg-[var(--surface)] border border-[var(--border)] focus-within:border-[var(--accent)] rounded-xl p-3 sm:p-4 transition-colors"
          >
            <textarea
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  handleSendPrompt();
                }
              }}
              placeholder={
                selectedSubject
                  ? `Ask from your ${selectedSubject.code} syllabus...`
                  : "Ask from your syllabus..."
              }
              rows={2}
              className="w-full bg-transparent border-0 p-0 text-sm sm:text-[15px] text-[var(--text)] placeholder:text-[var(--muted)] focus:outline-none resize-none"
            />

            <div className="flex items-center justify-between gap-2 pt-3 mt-1 border-t border-[var(--border)]">
              <div className="flex items-center gap-2 flex-wrap">
                <Link
                  href="/analyzer"
                  title="Analyze PYQ PDFs"
                  className="w-8 h-8 rounded-lg flex items-center justify-center border border-[var(--border)] bg-[var(--bg)] text-[var(--muted)] hover:text-[var(--text)] hover:border-[var(--border-hover)] transition-colors"
                >
                  <Icon name="attach" className="w-4 h-4" />
                </Link>

                <select
                  aria-label="Marks selector"
                  value={marks}
                  onChange={(e) => setMarks(e.target.value)}
                  className="bg-[var(--bg)] border border-[var(--border)] hover:border-[var(--border-hover)] rounded-lg px-2.5 py-1 text-xs font-medium text-[var(--muted)] focus:border-[var(--accent)] focus:outline-none cursor-pointer"
                >
                  <option value="2">2 Marks</option>
                  <option value="5">5 Marks</option>
                  <option value="6">6 Marks</option>
                  <option value="10">10 Marks</option>
                </select>

                <div className="inline-flex items-center p-0.5 rounded-lg bg-[var(--bg)] border border-[var(--border)]">
                  <button
                    type="button"
                    onClick={() => setMode("notes")}
                    className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                      mode === "notes"
                        ? "bg-[var(--surface-elevated)] text-[var(--accent)]"
                        : "text-[var(--muted)] hover:text-[var(--text)]"
                    }`}
                  >
                    From my notes
                  </button>
                  <button
                    type="button"
                    onClick={() => setMode("ai")}
                    className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                      mode === "ai"
                        ? "bg-[var(--surface-elevated)] text-[var(--accent)]"
                        : "text-[var(--muted)] hover:text-[var(--text)]"
                    }`}
                  >
                    AI answer
                  </button>
                </div>
              </div>

              <button
                type="submit"
                aria-label="Send prompt"
                className="w-9 h-9 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white flex items-center justify-center transition-colors shrink-0 cursor-pointer"
              >
                <Icon name="arrowUp" className="w-4 h-4" />
              </button>
            </div>
          </form>

          {/* Quick-action chips */}
          <div className="hidden sm:flex flex-wrap items-center justify-center gap-2">
            <Link
              href="/analyzer"
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[var(--surface)] border border-[var(--border)] hover:border-[var(--accent)]/60 text-xs font-medium text-[var(--muted)] hover:text-[var(--text)] transition-colors"
            >
              <Icon name="analytics" className="w-3.5 h-3.5 text-[var(--accent)]" />
              <span>Analyze PYQs</span>
            </Link>
            <Link
              href="/chat?mode=notes"
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[var(--surface)] border border-[var(--border)] hover:border-[var(--accent)]/60 text-xs font-medium text-[var(--muted)] hover:text-[var(--text)] transition-colors"
            >
              <Icon name="notes" className="w-3.5 h-3.5 text-[var(--accent)]" />
              <span>Ask from notes</span>
            </Link>
            <Link
              href="/planner"
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[var(--surface)] border border-[var(--border)] hover:border-[var(--accent)]/60 text-xs font-medium text-[var(--muted)] hover:text-[var(--text)] transition-colors"
            >
              <Icon name="target" className="w-3.5 h-3.5 text-[var(--accent)]" />
              <span>Set target</span>
            </Link>
          </div>
        </section>

        {/* Mobile Quick Chips (shown above fixed bottom composer) */}
        <div className="flex sm:hidden flex-wrap items-center justify-center gap-2 pb-4">
          <Link
            href="/analyzer"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[var(--surface)] border border-[var(--border)] text-xs font-medium text-[var(--muted)]"
          >
            <Icon name="analytics" className="w-3.5 h-3.5 text-[var(--accent)]" />
            <span>Analyze PYQs</span>
          </Link>
          <Link
            href="/chat?mode=notes"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[var(--surface)] border border-[var(--border)] text-xs font-medium text-[var(--muted)]"
          >
            <Icon name="notes" className="w-3.5 h-3.5 text-[var(--accent)]" />
            <span>Ask from notes</span>
          </Link>
          <Link
            href="/planner"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[var(--surface)] border border-[var(--border)] text-xs font-medium text-[var(--muted)]"
          >
            <Icon name="target" className="w-3.5 h-3.5 text-[var(--accent)]" />
            <span>Set target</span>
          </Link>
        </div>
      </div>
    </main>
  );
}
