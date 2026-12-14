"use client";

import { useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { useApp } from "@/components/AppContext";
import { Icon } from "@/components/Icons";

export default function ProfilePage() {
  const {
    userId,
    userEmail,
    profile,
    setProfile,
    selectedSubject,
    theme,
    toggleTheme,
  } = useApp();

  const [fullName, setFullName] = useState(profile?.full_name || "");
  const [scheme, setScheme] = useState(profile?.scheme || "2022");
  const [branch, setBranch] = useState(profile?.branch || "CSE");
  const [semester, setSemester] = useState(profile?.semester ? String(profile.semester) : "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [savedMsg, setSavedMsg] = useState("");

  async function handleSave(e) {
    e.preventDefault();
    setSaving(true);
    setError("");
    setSavedMsg("");
    try {
      const supabase = createClient();
      const payload = {
        full_name: fullName.trim() || "Student",
        scheme,
        branch: branch.trim() || "CSE",
        semester: semester ? Number(semester) : null,
      };
      const { data, error: updateErr } = await supabase
        .from("profiles")
        .update(payload)
        .eq("id", userId)
        .select("*")
        .single();

      if (updateErr) throw updateErr;
      setProfile(data);
      setSavedMsg("Profile saved.");
    } catch (err) {
      setError(err.message || "Could not save profile.");
    } finally {
      setSaving(false);
    }
  }

  const isAdmin = profile?.role === "admin";

  return (
    <main className="flex-1 w-full max-w-[768px] mx-auto px-4 sm:px-8 py-6 sm:py-8">
      <div className="mb-6">
        <h1 className="text-2xl font-semibold text-[var(--text)]">
          {isAdmin ? "Admin Profile" : "Student Profile"}
        </h1>
        <p className="text-sm text-[var(--muted)] mt-1">
          {isAdmin
            ? "Manage your administrator account, theme, and session."
            : "Manage your VTU study profile, theme, and session."}
        </p>
      </div>

      <div className="flex flex-col gap-6">
        {/* Account & Global Subject Card */}
        <section className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-5 flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-xs text-[var(--muted)]">Signed in as</div>
              <div className="text-sm font-medium text-[var(--text)]">{userEmail || "—"}</div>
            </div>
            <span className="px-2.5 py-1 rounded-full text-xs font-medium bg-[var(--accent-soft)] text-[var(--accent)]">
              Role: {profile?.role || "student"}
            </span>
          </div>
          <div className="text-xs text-[var(--muted)] pt-2 border-t border-[var(--border)]">
            Active subject:{" "}
            <span className="text-[var(--text)] font-medium">
              {selectedSubject
                ? `${selectedSubject.code} — ${selectedSubject.name}`
                : "None selected"}
            </span>
          </div>
        </section>

        {/* Profile Form */}
        <form
          onSubmit={handleSave}
          className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-5 flex flex-col gap-4"
        >
          {error && (
            <div className="rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-300 flex items-center justify-between gap-2">
              <span>{error}</span>
              <button
                type="submit"
                className="underline shrink-0 cursor-pointer"
              >
                Retry
              </button>
            </div>
          )}
          {savedMsg && (
            <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-300">
              {savedMsg}
            </div>
          )}

          <div>
            <label htmlFor="fullName" className="block text-xs font-medium text-[var(--muted)] mb-1.5">
              Full Name
            </label>
            <input
              id="fullName"
              type="text"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              className="w-full rounded-lg bg-[var(--bg)] border border-[var(--border)] focus:border-[var(--accent)] px-3 py-2 text-sm text-[var(--text)] outline-none"
            />
          </div>

          {!isAdmin && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label htmlFor="scheme" className="block text-xs font-medium text-[var(--muted)] mb-1.5">
                  Scheme
                </label>
                <select
                  id="scheme"
                  value={scheme}
                  onChange={(e) => setScheme(e.target.value)}
                  className="w-full rounded-lg bg-[var(--bg)] border border-[var(--border)] focus:border-[var(--accent)] px-3 py-2 text-sm text-[var(--text)] outline-none"
                >
                  <option value="2022">2022 Scheme</option>
                  <option value="2025">2025 Scheme</option>
                </select>
              </div>

              <div>
                <label htmlFor="branch" className="block text-xs font-medium text-[var(--muted)] mb-1.5">
                  Branch
                </label>
                <input
                  id="branch"
                  type="text"
                  value={branch}
                  onChange={(e) => setBranch(e.target.value)}
                  placeholder="CSE"
                  className="w-full rounded-lg bg-[var(--bg)] border border-[var(--border)] focus:border-[var(--accent)] px-3 py-2 text-sm text-[var(--text)] outline-none"
                />
              </div>

              <div>
                <label htmlFor="semester" className="block text-xs font-medium text-[var(--muted)] mb-1.5">
                  Semester
                </label>
                <select
                  id="semester"
                  value={semester}
                  onChange={(e) => setSemester(e.target.value)}
                  className="w-full rounded-lg bg-[var(--bg)] border border-[var(--border)] focus:border-[var(--accent)] px-3 py-2 text-sm text-[var(--text)] outline-none"
                >
                  <option value="">Not set</option>
                  {[1, 2, 3, 4, 5, 6, 7, 8].map((sem) => (
                    <option key={sem} value={sem}>
                      Semester {sem}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[var(--border)]">
            <button
              type="button"
              onClick={toggleTheme}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-[var(--bg)] border border-[var(--border)] hover:border-[var(--border-hover)] text-sm text-[var(--text)] cursor-pointer"
            >
              <Icon name={theme === "dark" ? "sun" : "moon"} className="w-4 h-4" />
              <span>Theme: {theme === "dark" ? "Dark" : "Light"}</span>
            </button>

            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-60 text-white text-sm font-medium transition-colors cursor-pointer"
            >
              {saving ? "Saving..." : "Save changes"}
            </button>
          </div>
        </form>

        {/* Sign Out & Onboarding */}
        <div className={`flex flex-wrap items-center gap-3 ${isAdmin ? "justify-end" : "justify-between"}`}>
          {!isAdmin && (
            <Link
              href="/onboarding"
              className="px-4 py-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] hover:border-[var(--border-hover)] text-sm font-medium text-[var(--text)] transition-colors"
            >
              Edit study onboarding
            </Link>
          )}
          <form action="/auth/signout" method="post">
            <button
              type="submit"
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-red-500/40 bg-red-500/10 hover:bg-red-500/20 text-sm font-medium text-red-300 transition-colors cursor-pointer"
            >
              <Icon name="logout" className="w-4 h-4" />
              <span>Sign out</span>
            </button>
          </form>
        </div>
      </div>
    </main>
  );
}
