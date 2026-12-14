"use client";

import { useCallback, useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { useApp } from "@/components/AppContext";
import {
  cropPdfPageRegion,
  extractPdfPagesText,
  getPdfPageCount,
} from "@/lib/pdfNotesClient";

function PdfFilePicker({ file, onChange, disabled, label = "Choose PDF file (max 20 MB)" }) {
  return (
    <div className="flex items-center gap-2 min-w-0">
      <label
        className={`flex-1 min-w-0 flex items-center justify-between gap-2 rounded-lg border border-dashed border-[var(--border)] hover:border-[var(--accent)] bg-[var(--bg)] px-3 py-2 text-xs transition-colors ${
          disabled ? "opacity-50 cursor-not-allowed" : "cursor-pointer"
        }`}
      >
        <input
          type="file"
          accept="application/pdf"
          disabled={disabled}
          onChange={(e) => onChange(e.target.files?.[0] || null)}
          className="hidden"
        />
        <span className="flex items-center gap-2 min-w-0">
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={1.5}
            className="w-4 h-4 text-[var(--accent)] shrink-0"
          >
            <path d="M12 16V4m0 0-4 4m4-4 4 4" strokeLinecap="round" strokeLinejoin="round" />
            <path d="M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <span className={`truncate ${file ? "text-[var(--text)] font-medium" : "text-[var(--muted)]"}`}>
            {file ? file.name : label}
          </span>
        </span>
        <span className="px-2 py-0.5 rounded bg-[var(--surface)] border border-[var(--border)] text-[11px] text-[var(--text)] shrink-0">
          {file ? `${(file.size / (1024 * 1024)).toFixed(2)} MB` : "Browse"}
        </span>
      </label>
      {file && !disabled && (
        <button
          type="button"
          onClick={() => onChange(null)}
          aria-label="Clear selected file"
          className="px-2 py-2 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-xs text-[var(--muted)] hover:text-red-400 cursor-pointer shrink-0"
        >
          Clear
        </button>
      )}
    </div>
  );
}

export default function AdminPage() {
  const { userId, profile, selectedSubject, refreshSubjects } = useApp();
  const isAdmin = profile?.role === "admin";
  const subjectId = selectedSubject?.id || null;

  const [tab, setTab] = useState("subjects");
  const [statusMsg, setStatusMsg] = useState("");
  const [errorMsg, setErrorMsg] = useState("");
  const [busy, setBusy] = useState(false);

  // Subject form
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [semester, setSemester] = useState("5");
  const [scheme, setScheme] = useState("2022");
  const [branch, setBranch] = useState("CSE");
  const [credits, setCredits] = useState("");
  const [csvText, setCsvText] = useState("");

  // Syllabus modules for selectedSubject
  const [modules, setModules] = useState([]);
  const [moduleDrafts, setModuleDrafts] = useState({});

  // Resources, figures, analyses
  const [resources, setResources] = useState([]);
  const [figures, setFigures] = useState([]);
  const [figureUrls, setFigureUrls] = useState({});
  const [myAnalyses, setMyAnalyses] = useState([]);

  // Resource forms
  const [noteMod, setNoteMod] = useState("1");
  const [noteTitle, setNoteTitle] = useState("");
  const [notePdfFile, setNotePdfFile] = useState(null);
  const [linkTitle, setLinkTitle] = useState("");
  const [linkUrl, setLinkUrl] = useState("");
  const [linkSource, setLinkSource] = useState("VTU Circle");

  // Library PDF upload
  const [libTitle, setLibTitle] = useState("");
  const [libMod, setLibMod] = useState("");
  const [libFile, setLibFile] = useState(null);

  // Figure editor
  const [editingFig, setEditingFig] = useState(null);
  const [recropFile, setRecropFile] = useState(null);

  const fetchSubjectAdminData = useCallback(async () => {
    if (!subjectId || !isAdmin) return null;
    const supabase = createClient();
    const [{ data: mods }, { data: resRows }, { data: figRows }, { data: analysesRows }] =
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
          .order("created_at", { ascending: false }),
        supabase
          .from("figures")
          .select("*")
          .eq("subject_id", subjectId)
          .order("module_number", { ascending: true })
          .order("page_number", { ascending: true }),
        supabase
          .from("analyses")
          .select("*")
          .eq("subject_id", subjectId)
          .order("created_at", { ascending: false }),
      ]);

    const drafts = {};
    for (let m = 1; m <= 5; m++) {
      const existing = (mods || []).find((x) => Number(x.module_number) === m);
      drafts[m] = {
        title: existing?.title || "",
        topics: (existing?.topics || []).join(", "),
      };
    }

    const urlMap = {};
    if (figRows?.length) {
      await Promise.all(
        figRows.map(async (f) => {
          const { data } = await supabase.storage
            .from("note-figures")
            .createSignedUrl(f.storage_path, 3600);
          if (data?.signedUrl) urlMap[f.id] = data.signedUrl;
        })
      );
    }

    return {
      mods: mods || [],
      drafts,
      resRows: resRows || [],
      figRows: figRows || [],
      analysesRows: analysesRows || [],
      urlMap,
    };
  }, [subjectId, isAdmin]);

  const applySubjectAdminData = useCallback((payload) => {
    if (!payload) return;
    setModules(payload.mods);
    setModuleDrafts(payload.drafts);
    setResources(payload.resRows);
    setFigures(payload.figRows);
    setMyAnalyses(payload.analysesRows);
    setFigureUrls(payload.urlMap);
  }, []);

  const loadSubjectAdminData = useCallback(async () => {
    const payload = await fetchSubjectAdminData();
    applySubjectAdminData(payload);
  }, [fetchSubjectAdminData, applySubjectAdminData]);

  useEffect(() => {
    let active = true;
    fetchSubjectAdminData().then((payload) => {
      if (active) applySubjectAdminData(payload);
    });
    return () => {
      active = false;
    };
  }, [fetchSubjectAdminData, applySubjectAdminData]);

  if (!isAdmin) {
    return (
      <main className="flex-1 w-full max-w-[768px] mx-auto px-4 sm:px-8 py-8">
        <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-6 space-y-2">
          <h1 className="text-xl font-semibold text-[var(--text)]">Admin access required</h1>
          <p className="text-sm text-[var(--muted)]">
            Only accounts with <code className="text-[var(--text)]">profiles.role = &apos;admin&apos;</code> set in Supabase can manage subjects, syllabus, notes, and library reports.
          </p>
        </div>
      </main>
    );
  }

  async function handleSaveSubject(e) {
    e.preventDefault();
    setBusy(true);
    setErrorMsg("");
    setStatusMsg("");
    try {
      const supabase = createClient();
      const { error } = await supabase.from("subjects").upsert(
        {
          code: code.trim().toUpperCase(),
          name: name.trim(),
          semester: Number(semester),
          scheme,
          branch: branch.trim().toUpperCase(),
          credits: credits ? Number(credits) : null,
        },
        { onConflict: "code,scheme" }
      );
      if (error) throw error;
      await refreshSubjects();
      setCode("");
      setName("");
      setCredits("");
      setStatusMsg("Subject saved.");
    } catch (err) {
      setErrorMsg(err.message || "Could not save subject.");
    } finally {
      setBusy(false);
    }
  }

  async function handleCsvImport() {
    setBusy(true);
    setErrorMsg("");
    setStatusMsg("");
    try {
      const lines = csvText
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);
      const rows = [];
      for (const line of lines) {
        if (line.toLowerCase().startsWith("code,")) continue;
        const [c, n, sem, sch, br, cr] = line.split(",").map((x) => (x || "").trim());
        if (!c || !n || !sem) continue;
        rows.push({
          code: c.toUpperCase(),
          name: n,
          semester: Number(sem),
          scheme: sch || "2022",
          branch: (br || "CSE").toUpperCase(),
          credits: cr ? Number(cr) : null,
        });
      }
      if (rows.length === 0) throw new Error("No valid CSV rows found.");
      const supabase = createClient();
      const { error } = await supabase
        .from("subjects")
        .upsert(rows, { onConflict: "code,scheme" });
      if (error) throw error;
      await refreshSubjects();
      setCsvText("");
      setStatusMsg(`Imported ${rows.length} subject(s).`);
    } catch (err) {
      setErrorMsg(err.message || "CSV import failed.");
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveModules(e) {
    e.preventDefault();
    if (!subjectId) return;
    setBusy(true);
    setErrorMsg("");
    setStatusMsg("");
    try {
      const supabase = createClient();
      const rows = [];
      for (let m = 1; m <= 5; m++) {
        const draft = moduleDrafts[m] || {};
        if (!draft.title?.trim()) continue;
        rows.push({
          subject_id: subjectId,
          module_number: m,
          title: draft.title.trim(),
          topics: String(draft.topics || "")
            .split(",")
            .map((t) => t.trim())
            .filter(Boolean),
        });
      }
      if (rows.length > 0) {
        const { error } = await supabase
          .from("modules")
          .upsert(rows, { onConflict: "subject_id,module_number" });
        if (error) throw error;
      }
      await loadSubjectAdminData();
      setStatusMsg("Syllabus modules saved.");
    } catch (err) {
      setErrorMsg(err.message || "Could not save modules.");
    } finally {
      setBusy(false);
    }
  }

  async function uploadAdminFile(supabase, bucket, path, fileOrBlob) {
    const urlRes = await fetch("/api/admin/upload-url", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ bucket, path }),
    });
    const urlPayload = await urlRes.json();
    if (!urlRes.ok) {
      throw new Error(urlPayload.error || `Could not prepare upload for ${bucket}.`);
    }
    const { error: upErr } = await supabase.storage
      .from(bucket)
      .uploadToSignedUrl(urlPayload.path, urlPayload.token, fileOrBlob, {
        contentType: fileOrBlob.type || "application/pdf",
      });
    if (upErr) throw upErr;
    return urlPayload.path;
  }

  async function indexNotesResource({
    supabase,
    resourceId,
    moduleNumber,
    storagePath,
    pdfBytes,
  }) {
    const totalPages = await getPdfPageCount(pdfBytes);
    let totalChunks = 0;
    let totalFigs = 0;
    let discoveredTopics = [];

    for (let start = 1; start <= totalPages; start += 5) {
      const end = Math.min(totalPages, start + 4);
      setStatusMsg(`Indexing pages ${start}–${end} of ${totalPages}...`);

      const preExtractedPages = await extractPdfPagesText(pdfBytes, start, end);

      const resp = await fetch("/api/index-notes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          resourceId,
          subjectId,
          moduleNumber: Number(moduleNumber),
          storagePath,
          pageStart: start,
          pageEnd: end,
          preExtractedPages,
        }),
      });
      const payload = await resp.json();
      if (!resp.ok) throw new Error(payload.error || "Indexing failed.");
      totalChunks += payload.chunksCreated || 0;
      if (Array.isArray(payload.topics)) {
        discoveredTopics = Array.from(
          new Set([...discoveredTopics, ...payload.topics])
        );
      }

      for (let i = 0; i < (payload.figures || []).length; i++) {
        const fig = payload.figures[i];
        try {
          const pngBlob = await cropPdfPageRegion({
            fileOrArrayBuffer: pdfBytes,
            pageNumber: fig.page_number,
            bbox: fig.bbox,
          });
          const figRawPath = `${subjectId}/m${moduleNumber}-p${fig.page_number}-${crypto.randomUUID().slice(0, 8)}-${i}.png`;
          const figPath = await uploadAdminFile(
            supabase,
            "note-figures",
            figRawPath,
            pngBlob
          );
          await supabase.from("figures").insert({
            resource_id: resourceId,
            subject_id: subjectId,
            module_number: Number(moduleNumber),
            page_number: fig.page_number,
            caption: fig.caption,
            bbox: fig.bbox,
            storage_path: figPath,
          });
          totalFigs += 1;
        } catch {
          // Continue indexing even if a single figure crop fails
        }
      }
    }

    return { totalPages, totalChunks, totalFigs, discoveredTopics };
  }

  async function handleReindexNotes(resource) {
    if (!resource?.storage_path) return;
    setBusy(true);
    setErrorMsg("");
    setStatusMsg(`Clearing previous index & downloading ${resource.title}...`);
    try {
      const supabase = createClient();
      // Remove previous chunks and figures for this resource so re-index doesn't duplicate
      await Promise.all([
        supabase.from("note_chunks").delete().eq("resource_id", resource.id),
        supabase.from("figures").delete().eq("resource_id", resource.id),
      ]);

      const { data: signed, error: urlErr } = await supabase.storage
        .from("notes-pdfs")
        .createSignedUrl(resource.storage_path, 300);
      if (urlErr || !signed?.signedUrl) {
        throw new Error(urlErr?.message || "Could not access stored PDF.");
      }
      const resp = await fetch(signed.signedUrl);
      if (!resp.ok) throw new Error("Failed to download stored PDF.");
      const pdfBytes = await resp.arrayBuffer();

      const stats = await indexNotesResource({
        supabase,
        resourceId: resource.id,
        moduleNumber: resource.module_number || 1,
        storagePath: resource.storage_path,
        pdfBytes,
      });

      await loadSubjectAdminData();
      setStatusMsg(
        `Indexed ${stats.totalChunks} chunks, ${stats.discoveredTopics.length} topic(s), and ${stats.totalFigs} figure(s) from ${stats.totalPages} pages.`
      );
    } catch (err) {
      setErrorMsg(err.message || "Failed indexing stored notes.");
    } finally {
      setBusy(false);
    }
  }

  async function handleUploadAndIndexNotes(e) {
    e.preventDefault();
    if (!subjectId || !notePdfFile) return;
    if (notePdfFile.size > 20 * 1024 * 1024) {
      setErrorMsg("Notes PDF must be 20 MB or smaller.");
      return;
    }
    setBusy(true);
    setErrorMsg("");
    setStatusMsg("Uploading notes PDF...");
    try {
      const supabase = createClient();
      const rawPath = `${subjectId}/module-${noteMod}-${crypto.randomUUID().slice(0, 8)}.pdf`;
      const storagePath = await uploadAdminFile(
        supabase,
        "notes-pdfs",
        rawPath,
        notePdfFile
      );

      const { data: resRow, error: resErr } = await supabase
        .from("resources")
        .insert({
          subject_id: subjectId,
          module_number: Number(noteMod),
          kind: "notes_file",
          title: noteTitle.trim() || notePdfFile.name,
          storage_path: storagePath,
          source_name: "Admin Notes PDF",
          scheme: selectedSubject?.scheme || "2022",
          created_by: userId,
        })
        .select("*")
        .single();
      if (resErr) throw resErr;

      const pdfBytes = await notePdfFile.arrayBuffer();
      const stats = await indexNotesResource({
        supabase,
        resourceId: resRow.id,
        moduleNumber: Number(noteMod),
        storagePath,
        pdfBytes,
      });

      setNoteTitle("");
      setNotePdfFile(null);
      await loadSubjectAdminData();
      setStatusMsg(
        `Indexed ${stats.totalChunks} chunks, extracted ${stats.discoveredTopics.length} topic(s), and cropped ${stats.totalFigs} figure(s) from ${stats.totalPages} pages.`
      );
    } catch (err) {
      setErrorMsg(err.message || "Failed uploading/indexing notes.");
    } finally {
      setBusy(false);
    }
  }

  async function handleAddNotesLink(e) {
    e.preventDefault();
    if (!subjectId || !linkUrl.trim()) return;
    setBusy(true);
    setErrorMsg("");
    try {
      const supabase = createClient();
      const { error } = await supabase.from("resources").insert({
        subject_id: subjectId,
        module_number: Number(noteMod),
        kind: "notes_link",
        title: linkTitle.trim() || `Module ${noteMod} Notes`,
        url: linkUrl.trim(),
        source_name: linkSource.trim() || "External VTU Notes",
        scheme: selectedSubject?.scheme || "2022",
        created_by: userId,
      });
      if (error) throw error;
      setLinkTitle("");
      setLinkUrl("");
      await loadSubjectAdminData();
      setStatusMsg("Notes link added.");
    } catch (err) {
      setErrorMsg(err.message || "Could not add link.");
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteResource(id) {
    const supabase = createClient();
    await supabase.from("resources").delete().eq("id", id);
    await loadSubjectAdminData();
  }

  async function handleSaveFigureEdit(e) {
    e.preventDefault();
    if (!editingFig) return;
    setBusy(true);
    setErrorMsg("");
    try {
      const supabase = createClient();
      let newPath = editingFig.storage_path;

      if (recropFile) {
        const pngBlob = await cropPdfPageRegion({
          fileOrArrayBuffer: recropFile,
          pageNumber: Number(editingFig.page_number),
          bbox: editingFig.bbox,
        });
        const figRawPath = `${subjectId}/recrop-${Date.now()}.png`;
        newPath = await uploadAdminFile(
          supabase,
          "note-figures",
          figRawPath,
          pngBlob
        );
      }

      const { error } = await supabase
        .from("figures")
        .update({
          caption: editingFig.caption,
          bbox: editingFig.bbox,
          storage_path: newPath,
        })
        .eq("id", editingFig.id);
      if (error) throw error;

      setEditingFig(null);
      setRecropFile(null);
      await loadSubjectAdminData();
      setStatusMsg("Figure updated.");
    } catch (err) {
      setErrorMsg(err.message || "Failed updating figure.");
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteFigure(figId) {
    const supabase = createClient();
    await supabase.from("figures").delete().eq("id", figId);
    await loadSubjectAdminData();
  }

  async function togglePublishAnalysis(item) {
    const supabase = createClient();
    const nextPub = !item.is_published;
    await supabase
      .from("analyses")
      .update({ is_published: nextPub })
      .eq("id", item.id);
    if (nextPub && item.paper_ids?.length) {
      await supabase
        .from("papers")
        .update({ is_published: true })
        .in("id", item.paper_ids);
    }
    await loadSubjectAdminData();
  }

  async function handleUploadLibraryPdf(e) {
    e.preventDefault();
    if (!subjectId || !libFile) return;
    setBusy(true);
    setErrorMsg("");
    try {
      const supabase = createClient();
      const rawLibPath = `${subjectId}/lib-${Date.now()}.pdf`;
      const storagePath = await uploadAdminFile(
        supabase,
        "library-pdfs",
        rawLibPath,
        libFile
      );

      const { error } = await supabase.from("resources").insert({
        subject_id: subjectId,
        module_number: libMod ? Number(libMod) : null,
        kind: "library_pdf",
        title: libTitle.trim() || libFile.name,
        storage_path: storagePath,
        source_name: "Admin Library PDF",
        scheme: selectedSubject?.scheme || "2022",
        created_by: userId,
      });
      if (error) throw error;
      setLibTitle("");
      setLibMod("");
      setLibFile(null);
      await loadSubjectAdminData();
      setStatusMsg("Ready-made PDF added to PYQ Library.");
    } catch (err) {
      setErrorMsg(err.message || "Could not upload library PDF.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="flex-1 w-full max-w-[1040px] mx-auto px-4 sm:px-8 py-6 sm:py-8 flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-[var(--text)]">Admin Content Manager</h1>
          <p className="text-sm text-[var(--muted)] mt-0.5">
            Active subject: {selectedSubject ? `${selectedSubject.code} — ${selectedSubject.name}` : "None"}
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {[
            { id: "subjects", label: "Subjects & Syllabus" },
            { id: "resources", label: "Notes, Videos & Figures" },
            { id: "library", label: "PYQ Library Publisher" },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`px-3.5 py-2 rounded-lg text-xs sm:text-sm font-medium border cursor-pointer ${
                tab === t.id
                  ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                  : "border-[var(--border)] bg-[var(--surface)] text-[var(--muted)]"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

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

      {tab === "subjects" && (
        <div className="flex flex-col gap-6">
          {/* Add/Update Subject */}
          <form
            onSubmit={handleSaveSubject}
            className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-5 flex flex-col gap-4"
          >
            <h2 className="text-base font-semibold text-[var(--text)]">Add or Update Subject</h2>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <input
                required
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder="Code (e.g. BCS401)"
                className="rounded-lg bg-[var(--bg)] border border-[var(--border)] px-3 py-2 text-sm text-[var(--text)]"
              />
              <input
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Subject Name"
                className="sm:col-span-2 rounded-lg bg-[var(--bg)] border border-[var(--border)] px-3 py-2 text-sm text-[var(--text)]"
              />
              <select
                value={semester}
                onChange={(e) => setSemester(e.target.value)}
                className="rounded-lg bg-[var(--bg)] border border-[var(--border)] px-3 py-2 text-sm text-[var(--text)]"
              >
                {[1, 2, 3, 4, 5, 6, 7, 8].map((s) => (
                  <option key={s} value={s}>Semester {s}</option>
                ))}
              </select>
              <select
                value={scheme}
                onChange={(e) => setScheme(e.target.value)}
                className="rounded-lg bg-[var(--bg)] border border-[var(--border)] px-3 py-2 text-sm text-[var(--text)]"
              >
                <option value="2022">2022 Scheme</option>
                <option value="2025">2025 Scheme</option>
              </select>
              <div className="flex gap-2">
                <input
                  value={branch}
                  onChange={(e) => setBranch(e.target.value)}
                  placeholder="Branch (CSE)"
                  className="w-1/2 rounded-lg bg-[var(--bg)] border border-[var(--border)] px-3 py-2 text-sm text-[var(--text)]"
                />
                <input
                  type="number"
                  step="0.5"
                  value={credits}
                  onChange={(e) => setCredits(e.target.value)}
                  placeholder="Credits"
                  className="w-1/2 rounded-lg bg-[var(--bg)] border border-[var(--border)] px-3 py-2 text-sm text-[var(--text)]"
                />
              </div>
            </div>
            <button
              type="submit"
              disabled={busy}
              className="self-start px-4 py-2 rounded-lg bg-[var(--accent)] text-white text-sm font-medium cursor-pointer disabled:opacity-50"
            >
              Save subject
            </button>
          </form>

          {/* CSV Import */}
          <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-5 flex flex-col gap-3">
            <h2 className="text-base font-semibold text-[var(--text)]">CSV Subject Import</h2>
            <p className="text-xs text-[var(--muted)]">
              Format: <code>code,name,semester,scheme,branch,credits</code>
            </p>
            <textarea
              rows={4}
              value={csvText}
              onChange={(e) => setCsvText(e.target.value)}
              placeholder={"BCS401,Analysis and Design of Algorithms,4,2022,CSE,4"}
              className="w-full rounded-lg bg-[var(--bg)] border border-[var(--border)] p-3 text-xs text-[var(--text)]"
            />
            <button
              type="button"
              disabled={busy || !csvText.trim()}
              onClick={handleCsvImport}
              className="self-start px-4 py-2 rounded-lg bg-[var(--surface-elevated)] border border-[var(--border)] text-sm text-[var(--text)] cursor-pointer disabled:opacity-50"
            >
              Import CSV
            </button>
          </div>

          {/* Syllabus Modules Editor for Selected Subject */}
          <form
            onSubmit={handleSaveModules}
            className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-5 flex flex-col gap-4"
          >
            <h2 className="text-base font-semibold text-[var(--text)]">
              Module Titles &amp; Syllabus Topics ({selectedSubject?.code || "Select a subject"})
            </h2>
            {[1, 2, 3, 4, 5].map((m) => (
              <div key={m} className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 rounded-lg bg-[var(--bg)] border border-[var(--border)]">
                <input
                  value={moduleDrafts[m]?.title || ""}
                  onChange={(e) =>
                    setModuleDrafts((prev) => ({
                      ...prev,
                      [m]: { ...prev[m], title: e.target.value },
                    }))
                  }
                  placeholder={`Module ${m} title`}
                  className="rounded-lg bg-[var(--surface)] border border-[var(--border)] px-3 py-2 text-sm text-[var(--text)]"
                />
                <input
                  value={moduleDrafts[m]?.topics || ""}
                  onChange={(e) =>
                    setModuleDrafts((prev) => ({
                      ...prev,
                      [m]: { ...prev[m], topics: e.target.value },
                    }))
                  }
                  placeholder="Comma-separated topics"
                  className="rounded-lg bg-[var(--surface)] border border-[var(--border)] px-3 py-2 text-sm text-[var(--text)]"
                />
              </div>
            ))}
            <button
              type="submit"
              disabled={busy || !subjectId}
              className="self-start px-4 py-2 rounded-lg bg-[var(--accent)] text-white text-sm font-medium cursor-pointer disabled:opacity-50"
            >
              Save syllabus modules ({modules.length}/5 configured)
            </button>
          </form>
        </div>
      )}

      {tab === "resources" && (
        <div className="flex flex-col gap-6">
          {/* Upload Notes PDF + Auto-Index & Crop Figures */}
          <form
            onSubmit={handleUploadAndIndexNotes}
            className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-5 flex flex-col gap-4"
          >
            <h2 className="text-base font-semibold text-[var(--text)]">
              Upload &amp; Index Notes PDF ({selectedSubject?.code})
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <select
                value={noteMod}
                onChange={(e) => setNoteMod(e.target.value)}
                className="rounded-lg bg-[var(--bg)] border border-[var(--border)] px-3 py-2 text-sm text-[var(--text)]"
              >
                {[1, 2, 3, 4, 5].map((m) => (
                  <option key={m} value={m}>Module {m}</option>
                ))}
              </select>
              <input
                value={noteTitle}
                onChange={(e) => setNoteTitle(e.target.value)}
                placeholder="Notes title (e.g. Module 1 Notes)"
                className="rounded-lg bg-[var(--bg)] border border-[var(--border)] px-3 py-2 text-sm text-[var(--text)]"
              />
              <PdfFilePicker
                file={notePdfFile}
                onChange={setNotePdfFile}
                disabled={busy}
                label="Choose Notes PDF (max 20 MB)"
              />
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="submit"
                disabled={busy || !notePdfFile || !subjectId}
                className="px-4 py-2 rounded-lg bg-[var(--accent)] text-white text-sm font-medium cursor-pointer disabled:opacity-50"
              >
                {busy ? "Processing..." : "Upload, Index & Crop Figures"}
              </button>
            </div>
            {statusMsg && (
              <p className="text-xs text-emerald-300">{statusMsg}</p>
            )}
            {errorMsg && (
              <p className="text-xs text-red-300">{errorMsg}</p>
            )}
            {modules.some((m) => (m.topics || []).length > 0) && (
              <div className="pt-3 border-t border-[var(--border)] flex flex-col gap-2">
                <div className="text-xs font-medium text-[var(--muted)]">
                  Topics detected from notes (YouTube searches appear automatically in Notes &amp; Videos):
                </div>
                <div className="flex flex-wrap gap-2">
                  {modules.flatMap((m) =>
                    (m.topics || []).map((topic) => (
                      <a
                        key={`${m.module_number}-${topic}`}
                        href={`https://www.youtube.com/results?search_query=${encodeURIComponent(
                          `VTU ${selectedSubject?.code || ""} ${topic}`
                        )}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="px-2.5 py-1 rounded-full text-xs border border-[var(--border)] bg-[var(--bg)] text-[var(--accent)] hover:underline"
                      >
                        M{m.module_number}: {topic} ↗
                      </a>
                    ))
                  )}
                </div>
              </div>
            )}
          </form>

          {/* Add External Notes Link */}
          <form
            onSubmit={handleAddNotesLink}
            className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-5 flex flex-col gap-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-semibold text-[var(--text)]">Add External Notes Link</h2>
              <span className="text-xs text-[var(--muted)]">
                YouTube topic links are auto-generated for students from uploaded notes
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <select
                value={noteMod}
                onChange={(e) => setNoteMod(e.target.value)}
                className="rounded-lg bg-[var(--bg)] border border-[var(--border)] px-3 py-2 text-sm text-[var(--text)]"
              >
                {[1, 2, 3, 4, 5].map((m) => (
                  <option key={m} value={m}>Module {m}</option>
                ))}
              </select>
              <input
                required
                value={linkTitle}
                onChange={(e) => setLinkTitle(e.target.value)}
                placeholder="Link title"
                className="rounded-lg bg-[var(--bg)] border border-[var(--border)] px-3 py-2 text-sm text-[var(--text)]"
              />
              <input
                required
                type="url"
                value={linkUrl}
                onChange={(e) => setLinkUrl(e.target.value)}
                placeholder="https://..."
                className="rounded-lg bg-[var(--bg)] border border-[var(--border)] px-3 py-2 text-sm text-[var(--text)]"
              />
              <input
                value={linkSource}
                onChange={(e) => setLinkSource(e.target.value)}
                placeholder="Source name (e.g. VTU Circle)"
                className="rounded-lg bg-[var(--bg)] border border-[var(--border)] px-3 py-2 text-sm text-[var(--text)]"
              />
            </div>
            <button
              type="submit"
              disabled={busy}
              className="self-start px-4 py-2 rounded-lg bg-[var(--surface-elevated)] border border-[var(--border)] text-sm text-[var(--text)] cursor-pointer"
            >
              Add notes link
            </button>
          </form>

          {/* Existing Resources List */}
          <section className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-5 flex flex-col gap-3">
            <h2 className="text-base font-semibold text-[var(--text)]">
              Saved Resources ({resources.length})
            </h2>
            {resources.map((r) => (
              <div
                key={r.id}
                className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-lg bg-[var(--bg)] border border-[var(--border)] text-xs"
              >
                <div>
                  <span className="font-medium text-[var(--text)]">{r.title}</span>{" "}
                  <span className="text-[var(--muted)]">
                    · {r.kind} · M{r.module_number || "All"}{" "}
                    {r.indexed ? "· Indexed ✓" : r.kind === "notes_file" ? "· Not indexed yet" : ""}
                  </span>
                </div>
                <div className="flex items-center gap-3">
                  {r.kind === "notes_file" && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleReindexNotes(r)}
                      className="text-[var(--accent)] hover:underline cursor-pointer disabled:opacity-50"
                    >
                      {r.indexed ? "Re-index" : "Index now"}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => handleDeleteResource(r.id)}
                    className="text-red-400 hover:underline cursor-pointer"
                  >
                    Delete
                  </button>
                </div>
              </div>
            ))}
          </section>

          {/* Cropped Figures Manager (Rename / Re-crop / Delete) */}
          <section className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-5 flex flex-col gap-4">
            <h2 className="text-base font-semibold text-[var(--text)]">
              Cropped Notes Figures ({figures.length})
            </h2>
            {editingFig && (
              <form
                onSubmit={handleSaveFigureEdit}
                className="p-4 rounded-xl bg-[var(--bg)] border border-[var(--accent)] flex flex-col gap-3"
              >
                <div className="text-sm font-medium text-[var(--text)]">
                  Edit Figure (Module {editingFig.module_number}, p. {editingFig.page_number})
                </div>
                <input
                  value={editingFig.caption}
                  onChange={(e) =>
                    setEditingFig((prev) => ({ ...prev, caption: e.target.value }))
                  }
                  placeholder="Caption"
                  className="rounded-lg bg-[var(--surface)] border border-[var(--border)] px-3 py-2 text-sm text-[var(--text)]"
                />
                <div className="grid grid-cols-4 gap-2">
                  {["x", "y", "width", "height"].map((k) => (
                    <label key={k} className="text-xs text-[var(--muted)]">
                      {k} (%)
                      <input
                        type="number"
                        value={editingFig.bbox?.[k] ?? 0}
                        onChange={(e) =>
                          setEditingFig((prev) => ({
                            ...prev,
                            bbox: { ...prev.bbox, [k]: Number(e.target.value) },
                          }))
                        }
                        className="w-full mt-1 rounded bg-[var(--surface)] border border-[var(--border)] px-2 py-1 text-xs text-[var(--text)]"
                      />
                    </label>
                  ))}
                </div>
                <div className="flex flex-col gap-2 text-xs text-[var(--muted)]">
                  <span>Optional: attach the original PDF to re-crop with the updated coordinates:</span>
                  <PdfFilePicker
                    file={recropFile}
                    onChange={setRecropFile}
                    disabled={busy}
                    label="Choose original PDF to re-crop"
                  />
                </div>
                <div className="flex gap-2">
                  <button
                    type="submit"
                    disabled={busy}
                    className="px-3.5 py-1.5 rounded-lg bg-[var(--accent)] text-white text-xs font-medium cursor-pointer"
                  >
                    Save figure
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingFig(null);
                      setRecropFile(null);
                    }}
                    className="px-3.5 py-1.5 rounded-lg border border-[var(--border)] text-xs text-[var(--muted)] cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              </form>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {figures.map((fig) => (
                <div
                  key={fig.id}
                  className="rounded-lg bg-[var(--bg)] border border-[var(--border)] p-3 flex flex-col gap-2"
                >
                  {figureUrls[fig.id] && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={figureUrls[fig.id]}
                      alt={fig.caption}
                      className="w-full h-36 object-contain rounded bg-white"
                    />
                  )}
                  <div className="text-xs font-medium text-[var(--text)]">
                    {fig.caption}
                  </div>
                  <div className="text-[11px] text-[var(--muted)]">
                    Module {fig.module_number} · p. {fig.page_number}
                  </div>
                  <div className="flex gap-3 text-xs pt-1">
                    <button
                      type="button"
                      onClick={() => setEditingFig(fig)}
                      className="text-[var(--accent)] hover:underline cursor-pointer"
                    >
                      Rename / Re-crop
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteFigure(fig.id)}
                      className="text-red-400 hover:underline cursor-pointer"
                    >
                      Delete
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}

      {tab === "library" && (
        <div className="flex flex-col gap-6">
          <section className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-5 flex flex-col gap-3">
            <h2 className="text-base font-semibold text-[var(--text)]">
              Publish Analyzed PYQ Reports ({selectedSubject?.code})
            </h2>
            {myAnalyses.length === 0 ? (
              <p className="text-xs text-[var(--muted)]">
                Run an analysis in PYQ Analyzer first, then publish it here to the instant PYQ Library.
              </p>
            ) : (
              myAnalyses.map((a) => (
                <div
                  key={a.id}
                  className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-lg bg-[var(--bg)] border border-[var(--border)] text-sm"
                >
                  <div>
                    <div className="font-medium text-[var(--text)]">{a.title}</div>
                    <div className="text-xs text-[var(--muted)]">
                      {a.is_published ? "Published to Library" : "Private draft"}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => togglePublishAnalysis(a)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer ${
                      a.is_published
                        ? "border border-[var(--border)] text-[var(--muted)]"
                        : "bg-[var(--accent)] text-white"
                    }`}
                  >
                    {a.is_published ? "Unpublish" : "Publish to Library"}
                  </button>
                </div>
              ))
            )}
          </section>

          <form
            onSubmit={handleUploadLibraryPdf}
            className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-5 flex flex-col gap-3"
          >
            <h2 className="text-base font-semibold text-[var(--text)]">
              Upload Ready-Made PDF to Library
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <input
                required
                value={libTitle}
                onChange={(e) => setLibTitle(e.target.value)}
                placeholder="PDF Title"
                className="rounded-lg bg-[var(--bg)] border border-[var(--border)] px-3 py-2 text-sm text-[var(--text)]"
              />
              <select
                value={libMod}
                onChange={(e) => setLibMod(e.target.value)}
                className="rounded-lg bg-[var(--bg)] border border-[var(--border)] px-3 py-2 text-sm text-[var(--text)]"
              >
                <option value="">All Modules</option>
                {[1, 2, 3, 4, 5].map((m) => (
                  <option key={m} value={m}>Module {m}</option>
                ))}
              </select>
              <PdfFilePicker
                file={libFile}
                onChange={setLibFile}
                disabled={busy}
                label="Choose Library PDF (max 20 MB)"
              />
            </div>
            <button
              type="submit"
              disabled={busy || !libFile || !subjectId}
              className="self-start px-4 py-2 rounded-lg bg-[var(--accent)] text-white text-sm font-medium cursor-pointer disabled:opacity-50"
            >
              Upload Library PDF
            </button>
          </form>
        </div>
      )}
    </main>
  );
}
