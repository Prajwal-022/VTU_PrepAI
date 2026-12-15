"use client";

import { useCallback, useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { useApp } from "@/components/AppContext";
import { ReportView } from "@/components/ReportView";

const MAX_PDF_BYTES = 20 * 1024 * 1024;

async function sha256File(file) {
  const buf = await file.arrayBuffer();
  const hashBuf = await crypto.subtle.digest("SHA-256", buf);
  return Array.from(new Uint8Array(hashBuf))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export default function AnalyzerPage() {
  const { userId, selectedSubject } = useApp();
  const subjectId = selectedSubject?.id || null;

  const [queue, setQueue] = useState([]); // { id, file, name, size, hash, status, error, paperId, reusedCache }
  const [running, setRunning] = useState(false);
  const [globalError, setGlobalError] = useState("");
  const [quotaPrompt, setQuotaPrompt] = useState(null); // { message, pendingStep }
  const [analysisData, setAnalysisData] = useState(null); // { analysis, papers, questions, modules }
  const [savedAnalyses, setSavedAnalyses] = useState([]);
  const [loadingHistory, setLoadingHistory] = useState(false);

  const fetchSubjectAnalyses = useCallback(async () => {
    if (!subjectId) return null;
    const supabase = createClient();
    const [{ data: analyses }, { data: modules }] = await Promise.all([
      supabase
        .from("analyses")
        .select("*")
        .eq("user_id", userId)
        .eq("subject_id", subjectId)
        .order("created_at", { ascending: false })
        .limit(10),
      supabase
        .from("modules")
        .select("module_number, title")
        .eq("subject_id", subjectId)
        .order("module_number", { ascending: true }),
    ]);

    if (analyses?.length) {
      const latest = analyses[0];
      const [{ data: papers }, { data: questions }] = await Promise.all([
        supabase.from("papers").select("*").in("id", latest.paper_ids || []),
        supabase.from("questions").select("*").in("paper_id", latest.paper_ids || []),
      ]);
      return {
        analyses,
        analysisData: {
          analysis: latest,
          papers: papers || [],
          questions: questions || [],
          modules: modules || [],
        },
      };
    }
    return { analyses: analyses || [], analysisData: null };
  }, [subjectId, userId]);

  useEffect(() => {
    let active = true;
    fetchSubjectAnalyses()
      .then((res) => {
        if (!active || !res) return;
        setSavedAnalyses(res.analyses);
        setAnalysisData(res.analysisData);
        setLoadingHistory(false);
      })
      .catch((err) => {
        if (!active) return;
        setGlobalError(err.message || "Could not load past analyses.");
        setLoadingHistory(false);
      });
    return () => {
      active = false;
    };
  }, [fetchSubjectAnalyses]);

  async function handleFilesSelected(fileList) {
    setGlobalError("");
    const incoming = Array.from(fileList || []);
    const validItems = [];

    for (const file of incoming) {
      if (file.type !== "application/pdf" && !file.name.toLowerCase().endsWith(".pdf")) {
        setGlobalError(`"${file.name}" was skipped: only PDF files are accepted.`);
        continue;
      }
      if (file.size > MAX_PDF_BYTES) {
        setGlobalError(`"${file.name}" exceeds the 20 MB limit.`);
        continue;
      }
      const hash = await sha256File(file);
      validItems.push({
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        file,
        name: file.name,
        size: file.size,
        hash,
        status: "ready",
        error: "",
        paperId: null,
        reusedCache: false,
      });
    }

    if (validItems.length > 0) {
      setQueue((prev) => [...prev, ...validItems]);
    }
  }

  function removeQueueItem(id) {
    setQueue((prev) => prev.filter((item) => item.id !== id));
  }

  async function openSavedAnalysis(item) {
    setGlobalError("");
    const supabase = createClient();
    const [{ data: papers }, { data: questions }, { data: modules }] =
      await Promise.all([
        supabase.from("papers").select("*").in("id", item.paper_ids || []),
        supabase.from("questions").select("*").in("paper_id", item.paper_ids || []),
        supabase
          .from("modules")
          .select("module_number, title")
          .eq("subject_id", subjectId)
          .order("module_number", { ascending: true }),
      ]);
    setAnalysisData({
      analysis: item,
      papers: papers || [],
      questions: questions || [],
      modules: modules || [],
    });
  }

  async function runAnalyze({ useFastModel = false } = {}) {
    if (!subjectId || queue.length === 0) return;
    setGlobalError("");
    setQuotaPrompt(null);
    setRunning(true);

    try {
      const supabase = createClient();
      const extractedPaperIds = [];

      for (const item of queue) {
        if (item.status === "extracted" && item.paperId) {
          extractedPaperIds.push(item.paperId);
          continue;
        }
        if (item.status === "excluded") continue;

        setQueue((prev) =>
          prev.map((q) => (q.id === item.id ? { ...q, status: "reading", error: "" } : q))
        );

        const storagePath = `${userId}/${item.hash}.pdf`;
        const { error: uploadErr } = await supabase.storage
          .from("pyq-pdfs")
          .upload(storagePath, item.file, {
            contentType: "application/pdf",
            upsert: true,
          });

        if (uploadErr) {
          throw new Error(`Upload failed for ${item.name}: ${uploadErr.message}`);
        }

        const res = await fetch("/api/extract", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            subjectId,
            storagePath,
            fileHash: item.hash,
            fileName: item.name,
            useFastModel,
          }),
        });

        const payload = await res.json();

        if (res.status === 429 && payload.errorCode === "ACCURATE_QUOTA_EXHAUSTED") {
          setQueue((prev) =>
            prev.map((q) => (q.id === item.id ? { ...q, status: "ready" } : q))
          );
          setQuotaPrompt({
            message:
              "Daily accurate model quota is used up across fallback models. You can resume tomorrow or continue now using the fast model (marked Lower confidence).",
          });
          setRunning(false);
          return;
        }

        if (res.status === 422 && payload.codeMismatch) {
          setQueue((prev) =>
            prev.map((q) =>
              q.id === item.id
                ? { ...q, status: "excluded", error: payload.error }
                : q
            )
          );
          continue;
        }

        if (!res.ok) {
          setQueue((prev) =>
            prev.map((q) =>
              q.id === item.id
                ? { ...q, status: "error", error: payload.error || "Extraction failed." }
                : q
            )
          );
          throw new Error(payload.error || `Failed extracting ${item.name}`);
        }

        extractedPaperIds.push(payload.paper.id);
        setQueue((prev) =>
          prev.map((q) =>
            q.id === item.id
              ? {
                  ...q,
                  status: "extracted",
                  paperId: payload.paper.id,
                  reusedCache: Boolean(payload.reusedCache),
                }
              : q
          )
        );
      }

      if (extractedPaperIds.length === 0) {
        throw new Error("No valid papers for the selected subject were available to analyze.");
      }

      // Group all extracted papers in one Gemini call
      const groupRes = await fetch("/api/group", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          subjectId,
          paperIds: extractedPaperIds,
          useFastModel,
        }),
      });

      const groupPayload = await groupRes.json();

      if (groupRes.status === 429 && groupPayload.errorCode === "ACCURATE_QUOTA_EXHAUSTED") {
        setQuotaPrompt({
          message:
            "Daily accurate model quota reached before grouping. All paper extractions are saved. Resume tomorrow or group now using the fast model (marked Lower confidence).",
        });
        setRunning(false);
        return;
      }

      if (!groupRes.ok) {
        throw new Error(groupPayload.error || "Failed to group questions.");
      }

      setAnalysisData({
        analysis: groupPayload.analysis,
        papers: groupPayload.papers,
        questions: groupPayload.questions,
        modules: groupPayload.modules,
      });
      setSavedAnalyses((prev) => [groupPayload.analysis, ...prev]);
    } catch (err) {
      setGlobalError(err.message || "Analysis failed. Please retry.");
    } finally {
      setRunning(false);
    }
  }

  return (
    <main className="flex-1 w-full max-w-[960px] mx-auto px-4 sm:px-8 py-6 sm:py-8 flex flex-col gap-6">
      <div>
        <span className="inline-block px-2.5 py-1 rounded-full text-xs font-medium bg-[var(--accent-soft)] text-[var(--accent)] mb-2">
          PYQ Analyzer
        </span>
        <h1 className="text-2xl sm:text-3xl font-semibold text-[var(--text)]">
          Find your most repeated questions
        </h1>
        <p className="text-sm text-[var(--muted)] mt-1">
          {selectedSubject
            ? `Analyzing for ${selectedSubject.code} — ${selectedSubject.name}`
            : "Select a subject from the header first."}
        </p>
      </div>

      {/* Upload Dropzone */}
      <section className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-4 sm:p-6 flex flex-col gap-4">
        <label className="border-2 border-dashed border-[var(--border)] hover:border-[var(--accent)] rounded-xl p-6 sm:p-8 flex flex-col items-center justify-center text-center cursor-pointer transition-colors">
          <input
            type="file"
            accept="application/pdf"
            multiple
            disabled={running}
            onChange={(e) => handleFilesSelected(e.target.files)}
            className="hidden"
          />
          <div className="w-11 h-11 rounded-xl bg-[var(--bg)] border border-[var(--border)] flex items-center justify-center text-[var(--accent)] mb-3">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5} className="w-5 h-5">
              <path d="M12 16V4m0 0-4 4m4-4 4 4" strokeLinecap="round" strokeLinejoin="round" />
              <path d="M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </div>
          <div className="text-sm font-medium text-[var(--text)]">
            Upload previous year papers (PDF)
          </div>
          <div className="text-xs text-[var(--muted)] mt-1">
            Click to select one or more VTU question papers (max 20 MB each)
          </div>
        </label>

        {queue.length > 0 && (
          <div className="flex flex-col gap-2">
            {queue.map((item) => (
              <div
                key={item.id}
                className="rounded-lg bg-[var(--bg)] border border-[var(--border)] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2"
              >
                <div className="min-w-0 flex-1">
                  <div className="text-sm text-[var(--text)] font-medium truncate">
                    {item.name}
                  </div>
                  {item.error && (
                    <div className="text-xs text-red-400 mt-0.5">{item.error}</div>
                  )}
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-xs font-medium border ${
                      item.status === "extracted"
                        ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
                        : item.status === "reading"
                        ? "border-amber-500/40 bg-amber-500/10 text-amber-300"
                        : item.status === "excluded" || item.status === "error"
                        ? "border-red-500/40 bg-red-500/10 text-red-300"
                        : "border-[var(--border)] text-[var(--muted)]"
                    }`}
                  >
                    {item.status === "extracted"
                      ? item.reusedCache
                        ? "Cached ✓"
                        : "Extracted ✓"
                      : item.status === "reading"
                      ? "Reading..."
                      : item.status === "excluded"
                      ? "Excluded"
                      : item.status === "error"
                      ? "Error"
                      : "Ready"}
                  </span>
                  {!running && (
                    <button
                      type="button"
                      onClick={() => removeQueueItem(item.id)}
                      className="text-xs text-[var(--muted)] hover:text-red-400 cursor-pointer"
                    >
                      Remove
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}

        {globalError && (
          <div className="rounded-lg border border-red-500/40 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-300 flex items-center justify-between gap-2">
            <span>{globalError}</span>
            <button
              type="button"
              onClick={() => runAnalyze({ useFastModel: false })}
              className="underline shrink-0 cursor-pointer"
            >
              Retry
            </button>
          </div>
        )}

        {quotaPrompt && (
          <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3.5 text-xs text-amber-200 flex flex-col gap-3">
            <p>{quotaPrompt.message}</p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setQuotaPrompt(null)}
                className="px-3 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] cursor-pointer"
              >
                Resume tomorrow
              </button>
              <button
                type="button"
                onClick={() => runAnalyze({ useFastModel: true })}
                className="px-3 py-1.5 rounded-lg bg-[var(--accent)] text-white font-medium cursor-pointer"
              >
                Use fast model now (Lower confidence)
              </button>
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-[var(--muted)]">
            Free-tier AI data may be used by Google to improve its products, so do not upload personal information.
          </p>
          <button
            type="button"
            disabled={running || queue.length === 0 || !subjectId}
            onClick={() => runAnalyze({ useFastModel: false })}
            className="px-5 py-2.5 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-50 text-white text-sm font-medium transition-colors cursor-pointer"
          >
            {running ? "Analyzing..." : "Analyze"}
          </button>
        </div>
      </section>

      {/* Past Saved Analyses for this Subject */}
      {savedAnalyses.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="text-[var(--muted)]">Saved reports:</span>
          {savedAnalyses.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => openSavedAnalysis(item)}
              className={`px-3 py-1 rounded-full border cursor-pointer ${
                analysisData?.analysis?.id === item.id
                  ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                  : "border-[var(--border)] text-[var(--muted)] hover:text-[var(--text)]"
              }`}
            >
              {item.title}
            </button>
          ))}
        </div>
      )}

      {loadingHistory ? (
        <div className="text-sm text-[var(--muted)]">Loading report...</div>
      ) : analysisData ? (
        <ReportView
          analysis={analysisData.analysis}
          papers={analysisData.papers}
          questions={analysisData.questions}
          modules={analysisData.modules}
          subject={selectedSubject}
          onGroupsUpdated={(updated) =>
            setAnalysisData((prev) => (prev ? { ...prev, analysis: updated } : prev))
          }
        />
      ) : null}
    </main>
  );
}
