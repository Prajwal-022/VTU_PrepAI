"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { useApp } from "@/components/AppContext";
import { buildReportData } from "@/lib/analysis";
import { generateReportPdfBlob } from "@/lib/pdfReport";
import { triggerBlobDownload } from "@/lib/download";

const MODULE_BADGE_STYLES = {
  1: "text-blue-400 border-blue-500/30 bg-blue-500/10",
  2: "text-emerald-400 border-emerald-500/30 bg-emerald-500/10",
  3: "text-purple-400 border-purple-500/30 bg-purple-500/10",
  4: "text-red-400 border-red-500/30 bg-red-500/10",
  5: "text-orange-400 border-orange-500/30 bg-orange-500/10",
};

export function ReportView({
  analysis,
  papers,
  questions,
  modules,
  subject,
  onGroupsUpdated,
}) {
  const { userId, profile, setProfile } = useApp();

  const [selectedModules, setSelectedModules] = useState([1, 2, 3, 4, 5]);
  const [selectedPaperIds, setSelectedPaperIds] = useState(() =>
    papers.map((p) => p.id)
  );
  const [onlyRepeated, setOnlyRepeated] = useState(false);
  const [pdfMode, setPdfMode] = useState("combined");
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [pdfError, setPdfError] = useState("");
  const [expandedRowId, setExpandedRowId] = useState(null);
  const [mergeSource, setMergeSource] = useState(null);
  const [savingGroups, setSavingGroups] = useState(false);

  const studiedKeys = profile?.studied_keys || {};

  const report = useMemo(
    () =>
      buildReportData({
        groups: analysis?.groups_json || [],
        questions,
        papers,
        modules,
        selectedPaperIds,
        selectedModules,
        onlyRepeated,
      }),
    [analysis?.groups_json, questions, papers, modules, selectedPaperIds, selectedModules, onlyRepeated]
  );

  function toggleModuleFilter(mod) {
    if (mod === "ALL") {
      setSelectedModules([1, 2, 3, 4, 5]);
      return;
    }
    setSelectedModules((prev) => {
      if (prev.length === 5) return [mod];
      if (prev.includes(mod)) {
        const next = prev.filter((m) => m !== mod);
        return next.length === 0 ? [1, 2, 3, 4, 5] : next;
      }
      return [...prev, mod].sort();
    });
  }

  function togglePaper(paperId) {
    setSelectedPaperIds((prev) => {
      if (prev.includes(paperId)) {
        return prev.length > 1 ? prev.filter((id) => id !== paperId) : prev;
      }
      return [...prev, paperId];
    });
  }

  async function toggleStudied(rowKey) {
    const nextStudied = {
      ...studiedKeys,
      [rowKey]: !studiedKeys[rowKey],
    };
    setProfile((prev) => (prev ? { ...prev, studied_keys: nextStudied } : prev));
    try {
      const supabase = createClient();
      await supabase
        .from("profiles")
        .update({ studied_keys: nextStudied })
        .eq("id", userId);
    } catch {
      // Keep UI responsive
    }
  }

  async function persistGroups(nextGroups) {
    setSavingGroups(true);
    try {
      const supabase = createClient();
      const { data, error } = await supabase
        .from("analyses")
        .update({ groups_json: nextGroups, updated_at: new Date().toISOString() })
        .eq("id", analysis.id)
        .select("*")
        .single();
      if (!error && data && onGroupsUpdated) {
        onGroupsUpdated(data);
      }
    } finally {
      setSavingGroups(false);
    }
  }

  async function handleMerge(targetRow) {
    if (!mergeSource || mergeSource.id === targetRow.id) {
      setMergeSource(null);
      return;
    }
    if (mergeSource.module !== targetRow.module) {
      setMergeSource(null);
      return;
    }

    const currentGroups = analysis.groups_json || [];
    const nextGroups = currentGroups
      .filter((g) => g.id !== mergeSource.id)
      .map((g) => {
        if (g.id !== targetRow.id) return g;
        const mergedIds = Array.from(
          new Set([...(g.question_ids || []), ...(mergeSource.question_ids || [])])
        );
        return {
          ...g,
          question_ids: mergedIds,
          note: "",
        };
      });

    setMergeSource(null);
    await persistGroups(nextGroups);
  }

  async function handleSplit(row) {
    if (!row.question_ids || row.question_ids.length <= 1) return;
    const qMap = new Map(questions.map((q) => [q.id, q]));
    const currentGroups = analysis.groups_json || [];
    const nextGroups = [];

    for (const g of currentGroups) {
      if (g.id !== row.id) {
        nextGroups.push(g);
      } else {
        row.question_ids.forEach((qid, idx) => {
          const q = qMap.get(qid);
          nextGroups.push({
            id: `${row.id}-split-${idx}-${Date.now()}`,
            module: row.module,
            question_ids: [qid],
            merged_text: q?.text || row.merged_text,
            note: "",
          });
        });
      }
    }

    await persistGroups(nextGroups);
  }

  async function handleDownloadPdf() {
    setPdfError("");
    setDownloadingPdf(true);
    try {
      const code = subject?.code || "VTU";
      if (pdfMode === "combined") {
        const blob = await generateReportPdfBlob({ subject, report });
        triggerBlobDownload(blob, `${code}_Repeated_Questions.pdf`);
      } else {
        for (const section of report.sections) {
          const blob = await generateReportPdfBlob({
            subject,
            report,
            singleModuleNumber: section.module_number,
          });
          triggerBlobDownload(
            blob,
            `${code}_Module_${section.module_number}_Repeated_Questions.pdf`
          );
        }
      }
    } catch (err) {
      setPdfError(err.message || "Could not generate PDF.");
    } finally {
      setDownloadingPdf(false);
    }
  }

  return (
    <div className="flex flex-col gap-6">
      {/* Report Header */}
      <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-4 sm:p-5 flex flex-col gap-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-xl font-semibold text-[var(--text)]">
                Repeated Questions Report
              </h2>
              {analysis?.lower_confidence && (
                <span className="px-2.5 py-0.5 rounded-full text-xs font-medium bg-amber-500/15 text-amber-300 border border-amber-500/30">
                  Lower confidence (fast model)
                </span>
              )}
              {savingGroups && (
                <span className="text-xs text-[var(--muted)]">Saving changes...</span>
              )}
            </div>
            <p className="text-xs sm:text-sm text-[var(--muted)] mt-1">
              {subject?.code} — {subject?.name} · {report.orderedPapers.length} paper(s) · {report.totalGroups} question group(s)
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="PDF export mode"
              value={pdfMode}
              onChange={(e) => setPdfMode(e.target.value)}
              className="bg-[var(--bg)] border border-[var(--border)] rounded-lg px-2.5 py-2 text-xs text-[var(--text)]"
            >
              <option value="combined">Combined PDF</option>
              <option value="per_module">One PDF per module</option>
            </select>

            <button
              type="button"
              onClick={handleDownloadPdf}
              disabled={downloadingPdf || report.sections.length === 0}
              className="px-3.5 py-2 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-50 text-white text-xs sm:text-sm font-medium transition-colors cursor-pointer"
            >
              {downloadingPdf ? "Generating PDF..." : "Download PDF"}
            </button>
          </div>
        </div>

        {pdfError && (
          <div className="rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-300 flex items-center justify-between gap-2">
            <span>{pdfError}</span>
            <button type="button" onClick={handleDownloadPdf} className="underline">
              Retry
            </button>
          </div>
        )}

        {/* Module & Repeated Filters */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[var(--border)]">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => toggleModuleFilter("ALL")}
              className={`px-3 py-1 rounded-full text-xs font-medium border cursor-pointer ${
                selectedModules.length === 5
                  ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                  : "border-[var(--border)] text-[var(--muted)]"
              }`}
            >
              All
            </button>
            {[1, 2, 3, 4, 5].map((m) => {
              const active = selectedModules.length < 5 && selectedModules.includes(m);
              return (
                <button
                  key={m}
                  type="button"
                  onClick={() => toggleModuleFilter(m)}
                  className={`px-3 py-1 rounded-full text-xs font-medium border cursor-pointer ${
                    active
                      ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                      : "border-[var(--border)] text-[var(--muted)] hover:text-[var(--text)]"
                  }`}
                >
                  M{m}
                </button>
              );
            })}
          </div>

          <label className="inline-flex items-center gap-2 text-xs text-[var(--muted)] cursor-pointer select-none">
            <input
              type="checkbox"
              checked={onlyRepeated}
              onChange={(e) => setOnlyRepeated(e.target.checked)}
              className="w-4 h-4 accent-[var(--accent)]"
            />
            <span>Only repeated questions</span>
          </label>
        </div>

        {/* Papers Included Selector */}
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="text-[var(--muted)]">Papers:</span>
          {papers.map((p) => {
            const checked = selectedPaperIds.includes(p.id);
            const label = p.paper_set ? `${p.exam_label} (${p.paper_set})` : p.exam_label;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => togglePaper(p.id)}
                className={`px-2.5 py-1 rounded-full border cursor-pointer ${
                  checked
                    ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--text)]"
                    : "border-[var(--border)] text-[var(--muted)]"
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>

        {mergeSource && (
          <div className="rounded-lg border border-[var(--accent)]/40 bg-[var(--accent-soft)] px-3 py-2 text-xs text-[var(--text)] flex items-center justify-between gap-2">
            <span>
              Select another question in Module {mergeSource.module} to merge with, or cancel.
            </span>
            <button
              type="button"
              onClick={() => setMergeSource(null)}
              className="underline cursor-pointer"
            >
              Cancel merge
            </button>
          </div>
        )}
      </div>

      {/* Module Sections */}
      {report.sections.length === 0 ? (
        <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-6 text-center text-sm text-[var(--muted)]">
          No questions match the current module/repeat filter.
        </div>
      ) : (
        report.sections.map((section) => (
          <section
            key={section.module_number}
            className="bg-[var(--surface)] border border-[var(--border)] rounded-xl overflow-hidden"
          >
            <div className="px-4 py-3 border-b border-[var(--border)] flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span
                  className={`px-2.5 py-0.5 rounded-full text-xs font-medium border ${
                    MODULE_BADGE_STYLES[section.module_number]
                  }`}
                >
                  Module {section.module_number}
                </span>
                <h3 className="text-sm sm:text-base font-semibold text-[var(--text)]">
                  {section.module_title}
                </h3>
              </div>
              <span className="text-xs text-[var(--muted)]">
                {section.rows.length} item(s)
              </span>
            </div>

            <div className="divide-y divide-[var(--border)]">
              {section.rows.map((row) => {
                const rowKey = `${subject?.code || "SUBJ"}:${row.id}`;
                const isStudied = Boolean(studiedKeys[rowKey]);
                const isExpanded = expandedRowId === row.id;
                const isMergeCandidate =
                  mergeSource &&
                  mergeSource.module === row.module &&
                  mergeSource.id !== row.id;

                return (
                  <div
                    key={row.id}
                    className={`p-4 flex flex-col gap-3 ${
                      isStudied ? "opacity-70" : ""
                    }`}
                  >
                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                      <div className="flex items-start gap-3 min-w-0">
                        <span className="w-6 h-6 rounded-md bg-[var(--bg)] border border-[var(--border)] text-xs font-medium flex items-center justify-center shrink-0 mt-0.5">
                          {row.rank}
                        </span>
                        <div className="min-w-0">
                          <p className="text-sm text-[var(--text)] leading-relaxed">
                            {row.merged_text}
                          </p>
                          <p className="text-xs text-[var(--muted)] mt-1">
                            Appeared in: {row.appeared_in}
                          </p>
                        </div>
                      </div>

                      <span
                        className={`self-start sm:self-auto px-2.5 py-1 rounded-full text-xs font-medium border shrink-0 ${
                          MODULE_BADGE_STYLES[section.module_number]
                        }`}
                      >
                        {row.frequency_label}
                      </span>
                    </div>

                    {/* Row Actions */}
                    <div className="flex flex-wrap items-center gap-2 pl-0 sm:pl-9">
                      <Link
                        href={`/chat?q=${encodeURIComponent(row.merged_text)}&module=${row.module}&marks=10`}
                        className="px-2.5 py-1 rounded-lg bg-[var(--accent)] text-white text-xs font-medium hover:bg-[var(--accent-hover)]"
                      >
                        Ask AI
                      </Link>
                      <Link
                        href={`/resources?module=${row.module}`}
                        className="px-2.5 py-1 rounded-lg bg-[var(--bg)] border border-[var(--border)] text-xs text-[var(--text)] hover:border-[var(--border-hover)]"
                      >
                        Related notes
                      </Link>
                      <Link
                        href={`/resources?module=${row.module}#videos`}
                        className="px-2.5 py-1 rounded-lg bg-[var(--bg)] border border-[var(--border)] text-xs text-[var(--text)] hover:border-[var(--border-hover)]"
                      >
                        Related video
                      </Link>
                      <button
                        type="button"
                        onClick={() => toggleStudied(rowKey)}
                        className={`px-2.5 py-1 rounded-lg border text-xs cursor-pointer ${
                          isStudied
                            ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                            : "bg-[var(--bg)] border-[var(--border)] text-[var(--muted)] hover:text-[var(--text)]"
                        }`}
                      >
                        {isStudied ? "Studied ✓" : "Mark as studied"}
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          setExpandedRowId(isExpanded ? null : row.id)
                        }
                        className="px-2.5 py-1 rounded-lg bg-[var(--bg)] border border-[var(--border)] text-xs text-[var(--muted)] hover:text-[var(--text)] cursor-pointer"
                      >
                        {isExpanded ? "Hide wordings" : `Original wordings (${row.original_wordings.length})`}
                      </button>

                      {isMergeCandidate ? (
                        <button
                          type="button"
                          onClick={() => handleMerge(row)}
                          className="px-2.5 py-1 rounded-lg bg-[var(--accent-soft)] border border-[var(--accent)] text-xs text-[var(--accent)] cursor-pointer"
                        >
                          Merge into this
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setMergeSource(row)}
                          className="px-2.5 py-1 rounded-lg bg-[var(--bg)] border border-[var(--border)] text-xs text-[var(--muted)] hover:text-[var(--text)] cursor-pointer"
                        >
                          Merge
                        </button>
                      )}

                      {row.question_ids.length > 1 && (
                        <button
                          type="button"
                          onClick={() => handleSplit(row)}
                          className="px-2.5 py-1 rounded-lg bg-[var(--bg)] border border-[var(--border)] text-xs text-[var(--muted)] hover:text-[var(--text)] cursor-pointer"
                        >
                          Split
                        </button>
                      )}
                    </div>

                    {isExpanded && (
                      <div className="sm:ml-9 rounded-lg bg-[var(--bg)] border border-[var(--border)] p-3 flex flex-col gap-2">
                        {row.original_wordings.map((ow, i) => (
                          <div key={`${ow.id}-${i}`} className="text-xs">
                            <span className="font-medium text-[var(--accent)]">
                              {ow.exam_label}
                              {ow.paper_set ? ` (${ow.paper_set})` : ""} · {ow.number_as_printed} ({ow.marks}M):
                            </span>{" "}
                            <span className="text-[var(--muted)]">{ow.text}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        ))
      )}

      {/* Report Footer Legend */}
      <div className="text-xs text-[var(--muted)] px-1 space-y-1">
        <p>
          ★★★ = Appeared 3+ times (very high priority) | ★★ = Appeared 2 times (important) | ★ = Appeared once (but conceptually critical).
        </p>
        <p>Sources: {report.sourcesText || "None"}</p>
      </div>
    </div>
  );
}
