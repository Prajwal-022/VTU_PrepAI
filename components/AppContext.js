"use client";

import { createContext, useContext, useEffect, useState, useCallback } from "react";
import { createClient } from "@/lib/supabase/client";

const AppContext = createContext(null);

export function AppProvider({
  initialProfile,
  initialSubjects,
  initialChats,
  userId,
  userEmail,
  children,
}) {
  const [profile, setProfile] = useState(initialProfile);
  const [subjects, setSubjects] = useState(initialSubjects || []);
  const [chats, setChats] = useState(initialChats || []);
  const [theme, setTheme] = useState(initialProfile?.theme || "dark");
  const [savingSubject, setSavingSubject] = useState(false);
  const [subjectError, setSubjectError] = useState("");

  const selectedSubject =
    subjects.find((s) => s.id === profile?.selected_subject_id) ||
    subjects[0] ||
    null;

  useEffect(() => {
    const root = document.documentElement;
    if (theme === "light") {
      root.classList.remove("dark");
      root.classList.add("light");
    } else {
      root.classList.remove("light");
      root.classList.add("dark");
    }
  }, [theme]);

  const selectSubject = useCallback(
    async (subject) => {
      if (!subject) return;
      const previousId = profile?.selected_subject_id || null;
      setSubjectError("");
      setSavingSubject(true);
      setProfile((prev) =>
        prev ? { ...prev, selected_subject_id: subject.id } : prev
      );

      try {
        const supabase = createClient();
        const { error } = await supabase
          .from("profiles")
          .update({ selected_subject_id: subject.id })
          .eq("id", userId);

        if (error) throw error;
      } catch (err) {
        setProfile((prev) =>
          prev ? { ...prev, selected_subject_id: previousId } : prev
        );
        setSubjectError(err.message || "Could not save selected subject.");
      } finally {
        setSavingSubject(false);
      }
    },
    [profile?.selected_subject_id, userId]
  );

  const toggleTheme = useCallback(async () => {
    const nextTheme = theme === "dark" ? "light" : "dark";
    setTheme(nextTheme);
    setProfile((prev) => (prev ? { ...prev, theme: nextTheme } : prev));
    try {
      const supabase = createClient();
      await supabase
        .from("profiles")
        .update({ theme: nextTheme })
        .eq("id", userId);
    } catch {
      // Keep UI responsive even if theme persistence fails silently
    }
  }, [theme, userId]);

  const refreshSubjects = useCallback(async () => {
    const supabase = createClient();
    const { data, error } = await supabase
      .from("subjects")
      .select("id, code, name, semester, scheme, branch, credits")
      .order("semester", { ascending: true })
      .order("code", { ascending: true });
    if (!error && data) {
      setSubjects(data);
    }
  }, []);

  return (
    <AppContext.Provider
      value={{
        userId,
        userEmail,
        profile,
        setProfile,
        subjects,
        setSubjects,
        refreshSubjects,
        selectedSubject,
        selectSubject,
        savingSubject,
        subjectError,
        setSubjectError,
        chats,
        setChats,
        theme,
        toggleTheme,
      }}
    >
      {children}
    </AppContext.Provider>
  );
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) {
    throw new Error("useApp must be used inside AppProvider");
  }
  return ctx;
}
