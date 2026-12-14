"use client";

import { useCallback, useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { useApp } from "@/components/AppContext";

export default function ResourcesPage() {
  const { selectedSubject } = useApp();
  const subjectId = selectedSubject?.id || null;

  const [modules, setModules] = useState([]);
  const [resources, setResources] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const fetchResources = useCallback(async () => {
    if (!subjectId) return { modules: [], resources: [] };
    const supabase = createClient();
    const [{ data: mods, error: mErr }, { data: resRows, error: rErr }] =
      await Promise.all([
        supabase
          .from("modules")
          .select("*")
          .eq("subject_id", subjectId)
          .order("module_number", { ascending: true }),
        supabase
          .from("resources")
          .select("*")
          .eq("subject_id", subjectId)
          .in("kind", ["notes_file", "notes_link", "video"])
          .order("created_at", { ascending: true }),
      ]);
    if (mErr) throw mErr;
    if (rErr) throw rErr;
    return { modules: mods || [], resources: resRows || [] };
  }, [subjectId]);

  useEffect(() => {
    let active = true;
    fetchResources()
      .then((data) => {
        if (!active) return;
        setModules(data.modules);
        setResources(data.resources);
        setLoading(false);
      })
      .catch((err) => {
        if (!active) return;
        setError(err.message || "Could not load notes and videos.");
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [fetchResources]);

  async function retry() {
    setLoading(true);
    setError("");
    try {
      const data = await fetchResources();
      setModules(data.modules);
      setResources(data.resources);
    } catch (err) {
      setError(err.message || "Could not load notes and videos.");
    } finally {
      setLoading(false);
    }
  }

  async function openNotesFile(resItem) {
    setError("");
    try {
      if (resItem.url) {
        window.open(resItem.url, "_blank", "noopener,noreferrer");
        return;
      }
      if (!resItem.storage_path) return;
      const supabase = createClient();
      const { data, error: urlErr } = await supabase.storage
        .from("notes-pdfs")
        .createSignedUrl(resItem.storage_path, 120);
      if (urlErr) throw urlErr;
      window.open(data.signedUrl, "_blank", "noopener,noreferrer");
    } catch (err) {
      setError(err.message || "Could not open notes PDF.");
    }
  }

  return (
    <main className="flex-1 w-full max-w-[1040px] mx-auto px-4 sm:px-8 py-6 sm:py-8 flex flex-col gap-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl sm:text-3xl font-semibold text-[var(--text)]">
            Notes &amp; Videos
          </h1>
          <p className="text-sm text-[var(--muted)] mt-1">
            {selectedSubject
              ? `Module-wise notes and reference videos for ${selectedSubject.code} — ${selectedSubject.name}.`
              : "Select a subject in the header."}
          </p>
        </div>
        {selectedSubject && (
          <div className="flex items-center gap-2">
            <span className="px-2.5 py-1 rounded-full text-xs border border-[var(--border)] bg-[var(--surface)] text-[var(--muted)]">
              5 Modules
            </span>
            <span className="px-2.5 py-1 rounded-full text-xs border border-[var(--border)] bg-[var(--surface)] text-[var(--muted)]">
              Semester {selectedSubject.semester}
            </span>
          </div>
        )}
      </div>

      {error && (
        <div className="rounded-lg border border-red-500/40 bg-red-500/10 px-4 py-3 text-xs text-red-300 flex items-center justify-between gap-2">
          <span>{error}</span>
          <button type="button" onClick={retry} className="underline cursor-pointer">
            Retry
          </button>
        </div>
      )}

      {loading ? (
        <div className="text-sm text-[var(--muted)]">Loading resources...</div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {[1, 2, 3, 4, 5].map((modNum) => {
            const modInfo = modules.find((m) => Number(m.module_number) === modNum);
            const modNotes = resources.filter(
              (r) =>
                Number(r.module_number) === modNum &&
                (r.kind === "notes_file" || r.kind === "notes_link")
            );
            const modVideos = resources.filter(
              (r) => Number(r.module_number) === modNum && r.kind === "video"
            );

            const ytQuery = encodeURIComponent(
              `VTU ${selectedSubject?.code || ""} ${selectedSubject?.name || ""} Module ${modNum} ${modInfo?.title || ""}`.trim()
            );

            return (
              <section
                key={modNum}
                className={`bg-[var(--surface)] border border-[var(--border)] rounded-xl p-5 flex flex-col gap-4 ${
                  modNum === 5 ? "md:col-span-2" : ""
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="text-xs font-medium text-[var(--accent)]">
                      Module {modNum}
                    </div>
                    <h2 className="text-base font-semibold text-[var(--text)] mt-0.5">
                      {modInfo?.title || "Syllabus title not configured yet"}
                    </h2>
                  </div>
                </div>

                {/* Notes */}
                <div className="flex flex-col gap-2">
                  <div className="text-xs font-medium text-[var(--muted)] uppercase tracking-wider">
                    Notes
                  </div>
                  {modNotes.length === 0 ? (
                    <div className="rounded-lg bg-[var(--bg)] border border-[var(--border)] px-3 py-2.5 text-xs text-[var(--muted)]">
                      No notes added by Admin for Module {modNum} yet.
                    </div>
                  ) : (
                    modNotes.map((note) => (
                      <div
                        key={note.id}
                        className="rounded-lg bg-[var(--bg)] border border-[var(--border)] px-3 py-2.5 flex flex-wrap items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <div className="text-sm text-[var(--text)] font-medium truncate">
                            {note.title}
                          </div>
                          <div className="text-[11px] text-[var(--muted)]">
                            Source: {note.source_name || (note.kind === "notes_file" ? "Uploaded PDF" : "External link")}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => openNotesFile(note)}
                          className="px-3 py-1.5 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-xs font-medium shrink-0 cursor-pointer"
                        >
                          Download notes
                        </button>
                      </div>
                    ))
                  )}
                </div>

                {/* Videos */}
                <div id="videos" className="flex flex-col gap-2">
                  <div className="text-xs font-medium text-[var(--muted)] uppercase tracking-wider">
                    Reference Videos
                  </div>
                  {modVideos.map((vid) => (
                    <a
                      key={vid.id}
                      href={vid.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="rounded-lg bg-[var(--bg)] border border-[var(--border)] hover:border-[var(--border-hover)] px-3 py-2.5 flex items-center justify-between gap-2 transition-colors"
                    >
                      <div className="min-w-0">
                        <div className="text-sm text-[var(--text)] font-medium truncate">
                          {vid.title}
                        </div>
                        {vid.topic_tag && (
                          <div className="text-[11px] text-[var(--muted)]">
                            Topic: {vid.topic_tag}
                          </div>
                        )}
                      </div>
                      <span className="text-xs text-[var(--accent)] shrink-0">Watch ↗</span>
                    </a>
                  ))}

                  {(modInfo?.topics || []).length > 0 ? (
                    <div className="flex flex-col gap-2">
                      <div className="text-[11px] text-[var(--muted)]">
                        AI-generated YouTube links from Module {modNum} notes topics:
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {modInfo.topics.map((topic) => (
                          <a
                            key={topic}
                            href={`https://www.youtube.com/results?search_query=${encodeURIComponent(
                              `VTU ${selectedSubject?.code || ""} ${topic}`
                            )}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--bg)] border border-[var(--border)] hover:border-[var(--accent)]/60 text-xs text-[var(--accent)] transition-colors"
                          >
                            <span>▶ {topic}</span>
                            <span>↗</span>
                          </a>
                        ))}
                      </div>
                    </div>
                  ) : modVideos.length === 0 ? (
                    <div className="rounded-lg bg-[var(--bg)] border border-[var(--border)] px-3 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--muted)]">
                      <span>No video added yet</span>
                      <a
                        href={`https://www.youtube.com/results?search_query=${ytQuery}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-[var(--accent)] hover:underline font-medium"
                      >
                        Search on YouTube ↗
                      </a>
                    </div>
                  ) : null}
                </div>
              </section>
            );
          })}
        </div>
      )}
    </main>
  );
}
