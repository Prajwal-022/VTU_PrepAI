"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { useApp } from "@/components/AppContext";
import { ReportView } from "@/components/ReportView";

export default function LibraryPage() {
  const { subjects, selectedSubject } = useApp();

  const [analyses, setAnalyses] = useState([]);
  const [libraryPdfs, setLibraryPdfs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [semesterFilter, setSemesterFilter] = useState("ALL");
  const [moduleFilter, setModuleFilter] = useState("ALL");
  const [onlySelectedSubject, setOnlySelectedSubject] = useState(false);

  const [activeReport, setActiveReport] = useState(null);
  const [loadingReport, setLoadingReport] = useState(false);

  const subjectById = useMemo(
    () => new Map(subjects.map((s) => [s.id, s])),
    [subjects]
  );

  const fetchLibrary = useCallback(async () => {
    const supabase = createClient();
    const [{ data: pubAnalyses, error: aErr }, { data: pubPdfs, error: pErr }] =
      await Promise.all([
        supabase
          .from("analyses")
          .select("*")
          .eq("is_published", true)
          .order("updated_at", { ascending: false }),
        supabase
          .from("resources")
          .select("*")
          .eq("kind", "library_pdf")
          .order("created_at", { ascending: false }),
      ]);

    if (aErr) throw aErr;
    if (pErr) throw pErr;
    return {
      pubAnalyses: pubAnalyses || [],
      pubPdfs: pubPdfs || [],
    };
  }, []);

  useEffect(() => {
    let active = true;
    fetchLibrary()
      .then(({ pubAnalyses, pubPdfs }) => {
        if (!active) return;
        setAnalyses(pubAnalyses);
        setLibraryPdfs(pubPdfs);
        setLoading(false);
      })
      .catch((err) => {
        if (!active) return;
        setError(err.message || "Could not load PYQ Library.");
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [fetchLibrary]);

  async function retryLoad() {
    setLoading(true);
    setError("");
    try {
      const { pubAnalyses, pubPdfs } = await fetchLibrary();
      setAnalyses(pubAnalyses);
      setLibraryPdfs(pubPdfs);
    } catch (err) {
      setError(err.message || "Could not load PYQ Library.");
    } finally {
      setLoading(false);
    }
  }

  async function openAnalysisReport(item) {
    setLoadingReport(true);
    setError("");
    try {
      const supabase = createClient();
      const [{ data: papers }, { data: questions }, { data: modules }] =
        await Promise.all([
          supabase.from("papers").select("*").in("id", item.paper_ids || []),
          supabase.from("questions").select("*").in("paper_id", item.paper_ids || []),
          supabase
            .from("modules")
            .select("module_number, title")
            .eq("subject_id", item.subject_id)
            .order("module_number", { ascending: true }),
        ]);

      setActiveReport({
        analysis: item,
        papers: papers || [],
        questions: questions || [],
        modules: modules || [],
        subject: subjectById.get(item.subject_id) || selectedSubject,
      });
    } catch (err) {
      setError(err.message || "Could not open published report.");
    } finally {
      setLoadingReport(false);
    }
  }

  async function downloadLibraryPdf(resource) {
    setError("");
    try {
      if (resource.url) {
        window.open(resource.url, "_blank", "noopener,noreferrer");
        return;
      }
      if (!resource.storage_path) return;
      const supabase = createClient();
      const { data, error: urlErr } = await supabase.storage
        .from("library-pdfs")
        .createSignedUrl(resource.storage_path, 120);
      if (urlErr) throw urlErr;
      window.open(data.signedUrl, "_blank", "noopener,noreferrer");
    } catch (err) {
      setError(err.message || "Could not open PDF.");
    }
  }

  const filteredAnalyses = useMemo(() => {
    const q = search.trim().toLowerCase();
    return analyses.filter((a) => {
      const subj = subjectById.get(a.subject_id);
      if (onlySelectedSubject && selectedSubject && a.subject_id !== selectedSubject.id) {
        return false;
      }
      if (semesterFilter !== "ALL" && subj?.semester !== Number(semesterFilter)) {
        return false;
      }
      if (moduleFilter !== "ALL") {
        const hasMod = (a.groups_json || []).some(
          (g) => Number(g.module) === Number(moduleFilter)
        );
        if (!hasMod) return false;
      }
      if (!q) return true;
      return (
        (a.title || "").toLowerCase().includes(q) ||
        (subj?.code || "").toLowerCase().includes(q) ||
        (subj?.name || "").toLowerCase().includes(q)
      );
    });
  }, [analyses, subjectById, onlySelectedSubject, selectedSubject, semesterFilter, moduleFilter, search]);

  const filteredPdfs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return libraryPdfs.filter((p) => {
      const subj = subjectById.get(p.subject_id);
      if (onlySelectedSubject && selectedSubject && p.subject_id !== selectedSubject.id) {
        return false;
      }
      if (semesterFilter !== "ALL" && subj?.semester !== Number(semesterFilter)) {
        return false;
      }
      if (moduleFilter !== "ALL" && p.module_number && Number(p.module_number) !== Number(moduleFilter)) {
        return false;
      }
      if (!q) return true;
      return (
        (p.title || "").toLowerCase().includes(q) ||
        (subj?.code || "").toLowerCase().includes(q) ||
        (subj?.name || "").toLowerCase().includes(q)
      );
    });
  }, [libraryPdfs, subjectById, onlySelectedSubject, selectedSubject, semesterFilter, moduleFilter, search]);

  if (activeReport) {
    return (
      <main className="flex-1 w-full max-w-[960px] mx-auto px-4 sm:px-8 py-6 sm:py-8 flex flex-col gap-4">
        <button
          type="button"
          onClick={() => setActiveReport(null)}
          className="self-start px-3.5 py-1.5 rounded-lg bg-[var(--surface)] border border-[var(--border)] hover:border-[var(--border-hover)] text-xs font-medium text-[var(--text)] cursor-pointer"
        >
          ← Back to PYQ Library
        </button>
        <ReportView
          analysis={activeReport.analysis}
          papers={activeReport.papers}
          questions={activeReport.questions}
          modules={activeReport.modules}
          subject={activeReport.subject}
        />
      </main>
    );
  }

  return (
    <main className="flex-1 w-full max-w-[1040px] mx-auto px-4 sm:px-8 py-6 sm:py-8 flex flex-col gap-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl sm:text-3xl font-semibold text-[var(--text)]">
            PYQ Library
          </h1>
          <p className="text-sm text-[var(--muted)] mt-1">
            Instant module-wise repeated question reports and ready-made PDFs published by Admin.
          </p>
        </div>
        <span className="px-3 py-1 rounded-full text-xs font-medium bg-[var(--surface)] border border-[var(--border)] text-[var(--muted)]">
          {filteredAnalyses.length + filteredPdfs.length} item(s) available
        </span>
      </div>

      {/* Filters */}
      <section className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-4 flex flex-col gap-3">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by subject code or name..."
            className="rounded-lg bg-[var(--bg)] border border-[var(--border)] focus:border-[var(--accent)] px-3 py-2 text-sm text-[var(--text)] placeholder:text-[var(--muted)] outline-none"
          />
          <select
            aria-label="Filter by semester"
            value={semesterFilter}
            onChange={(e) => setSemesterFilter(e.target.value)}
            className="rounded-lg bg-[var(--bg)] border border-[var(--border)] px-3 py-2 text-sm text-[var(--text)] outline-none"
          >
            <option value="ALL">All Semesters</option>
            {[3, 4, 5, 6, 7, 8].map((s) => (
              <option key={s} value={s}>
                Semester {s}
              </option>
            ))}
          </select>
          <select
            aria-label="Filter by module"
            value={moduleFilter}
            onChange={(e) => setModuleFilter(e.target.value)}
            className="rounded-lg bg-[var(--bg)] border border-[var(--border)] px-3 py-2 text-sm text-[var(--text)] outline-none"
          >
            <option value="ALL">All Modules</option>
            {[1, 2, 3, 4, 5].map((m) => (
              <option key={m} value={m}>
                Module {m}
              </option>
            ))}
          </select>
        </div>

        <label className="inline-flex items-center gap-2 text-xs text-[var(--muted)] cursor-pointer self-start">
          <input
            type="checkbox"
            checked={onlySelectedSubject}
            onChange={(e) => setOnlySelectedSubject(e.target.checked)}
            className="w-4 h-4 accent-[var(--accent)]"
          />
          <span>
            Only show selected subject ({selectedSubject?.code || "None"})
          </span>
        </label>
      </section>

      {error && (
        <div className="rounded-lg border border-red-500/40 bg-red-500/10 px-4 py-3 text-xs text-red-300 flex items-center justify-between gap-2">
          <span>{error}</span>
          <button type="button" onClick={retryLoad} className="underline cursor-pointer">
            Retry
          </button>
        </div>
      )}

      {loading ? (
        <div className="text-sm text-[var(--muted)]">Loading library...</div>
      ) : filteredAnalyses.length === 0 && filteredPdfs.length === 0 ? (
        <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-8 text-center text-sm text-[var(--muted)]">
          No published PYQ reports or PDFs match your filter yet. Admins can publish analyses or upload PDFs from the Admin panel.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredAnalyses.map((item) => {
            const subj = subjectById.get(item.subject_id);
            return (
              <div
                key={item.id}
                className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-5 flex flex-col justify-between gap-4"
              >
                <div>
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <span className="px-2.5 py-0.5 rounded-full text-xs font-medium bg-[var(--accent-soft)] text-[var(--accent)]">
                      {subj?.code || "VTU"}
                    </span>
                    <span className="text-xs text-[var(--muted)]">
                      {subj ? `Sem ${subj.semester} · ${subj.scheme}` : ""}
                    </span>
                  </div>
                  <h2 className="text-base font-semibold text-[var(--text)]">
                    {subj?.name || item.title}
                  </h2>
                  <p className="text-xs text-[var(--muted)] mt-1">{item.title}</p>
                </div>

                <div className="flex items-center justify-between pt-3 border-t border-[var(--border)] text-xs text-[var(--muted)]">
                  <span>{(item.paper_ids || []).length} papers analyzed</span>
                  <button
                    type="button"
                    disabled={loadingReport}
                    onClick={() => openAnalysisReport(item)}
                    className="px-3 py-1.5 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white font-medium cursor-pointer"
                  >
                    {loadingReport ? "Opening..." : "Open Report"}
                  </button>
                </div>
              </div>
            );
          })}

          {filteredPdfs.map((pdfItem) => {
            const subj = subjectById.get(pdfItem.subject_id);
            return (
              <div
                key={pdfItem.id}
                className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-5 flex flex-col justify-between gap-4"
              >
                <div>
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <span className="px-2.5 py-0.5 rounded-full text-xs font-medium bg-[var(--bg)] border border-[var(--border)] text-[var(--text)]">
                      {subj?.code || "PDF"}
                    </span>
                    <span className="text-xs text-[var(--muted)]">
                      {pdfItem.module_number
                        ? `Module ${pdfItem.module_number}`
                        : "All Modules"}{" "}
                      · {pdfItem.scheme}
                    </span>
                  </div>
                  <h2 className="text-base font-semibold text-[var(--text)]">
                    {pdfItem.title}
                  </h2>
                  <p className="text-xs text-[var(--muted)] mt-1">
                    {subj?.name || ""}
                  </p>
                </div>

                <div className="flex items-center justify-between pt-3 border-t border-[var(--border)] text-xs text-[var(--muted)]">
                  <span>{pdfItem.source_name || "Admin PDF"}</span>
                  <button
                    type="button"
                    onClick={() => downloadLibraryPdf(pdfItem)}
                    className="px-3 py-1.5 rounded-lg bg-[var(--surface-elevated)] border border-[var(--border)] hover:border-[var(--border-hover)] text-[var(--text)] font-medium cursor-pointer"
                  >
                    Open PDF
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </main>
  );
}
