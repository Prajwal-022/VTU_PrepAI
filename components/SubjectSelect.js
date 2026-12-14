"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useApp } from "@/components/AppContext";
import { Icon } from "@/components/Icons";

export function SubjectSelect() {
  const {
    subjects,
    selectedSubject,
    selectSubject,
    savingSubject,
    subjectError,
    setSubjectError,
  } = useApp();

  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [schemeFilter, setSchemeFilter] = useState("2022");
  const [branchFilter, setBranchFilter] = useState("ALL");
  const containerRef = useRef(null);
  const searchInputRef = useRef(null);

  const branches = useMemo(() => {
    const set = new Set(subjects.map((s) => s.branch).filter(Boolean));
    return ["ALL", ...Array.from(set).sort()];
  }, [subjects]);

  useEffect(() => {
    function handleClickOutside(e) {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setOpen(false);
      }
    }
    if (open) {
      document.addEventListener("mousedown", handleClickOutside);
      setTimeout(() => searchInputRef.current?.focus(), 20);
    }
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [open]);

  const groupedSubjects = useMemo(() => {
    const q = query.trim().toLowerCase();
    const filtered = subjects.filter((s) => {
      if (schemeFilter && s.scheme !== schemeFilter) return false;
      if (branchFilter !== "ALL" && s.branch !== branchFilter) return false;
      if (!q) return true;
      return (
        s.code.toLowerCase().includes(q) || s.name.toLowerCase().includes(q)
      );
    });

    const groups = new Map();
    for (const subj of filtered) {
      const sem = subj.semester;
      if (!groups.has(sem)) groups.set(sem, []);
      groups.get(sem).push(subj);
    }

    return Array.from(groups.entries()).sort((a, b) => a[0] - b[0]);
  }, [subjects, schemeFilter, branchFilter, query]);

  return (
    <div ref={containerRef} className="relative min-w-0">
      <button
        type="button"
        aria-expanded={open}
        aria-haspopup="listbox"
        onClick={() => setOpen((v) => !v)}
        className={`flex items-center gap-2 px-3 py-1.5 rounded-full bg-[var(--surface)] border text-xs sm:text-[13px] text-[var(--text)] transition-colors duration-150 max-w-full cursor-pointer ${
          open
            ? "border-[var(--accent)]"
            : "border-[var(--border)] hover:border-[var(--border-hover)]"
        }`}
      >
        <span className="w-2 h-2 rounded-full bg-[var(--accent)] shrink-0" />
        <span className="font-medium truncate max-w-[175px] sm:max-w-[340px]">
          {selectedSubject
            ? `${selectedSubject.code} — ${selectedSubject.name}`
            : "Select a VTU subject"}
        </span>
        {selectedSubject && (
          <span className="hidden sm:inline-flex px-2 py-0.5 rounded-full text-[11px] font-medium bg-[var(--accent-soft)] text-[var(--accent)] shrink-0">
            Sem {selectedSubject.semester}
          </span>
        )}
        <Icon
          name="chevronDown"
          className={`w-4 h-4 text-[var(--muted)] shrink-0 transition-transform duration-150 ${
            open ? "rotate-180 text-[var(--accent)]" : ""
          }`}
        />
      </button>

      {open && (
        <div
          role="listbox"
          className="absolute left-0 top-[calc(100%+8px)] w-[min(420px,calc(100vw-2rem))] bg-[var(--surface)] border border-[var(--border)] rounded-xl z-50 overflow-hidden shadow-xl"
        >
          <div className="p-3 border-b border-[var(--border)]">
            <div className="relative flex items-center">
              <Icon
                name="search"
                className="w-4 h-4 text-[var(--muted)] absolute left-3 pointer-events-none"
              />
              <input
                ref={searchInputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Type subject code or name..."
                className="w-full bg-[var(--surface-lowest)] border border-[var(--border)] focus:border-[var(--accent)] rounded-lg pl-9 pr-3 py-2 text-sm text-[var(--text)] placeholder:text-[var(--muted)] outline-none"
              />
            </div>

            <div className="flex flex-wrap items-center gap-1.5 mt-2.5">
              {["2022", "2025"].map((scheme) => {
                const active = schemeFilter === scheme;
                return (
                  <button
                    key={scheme}
                    type="button"
                    onClick={() => setSchemeFilter(scheme)}
                    className={`px-2.5 py-1 rounded-full text-xs font-medium border transition-colors cursor-pointer ${
                      active
                        ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                        : "border-[var(--border)] bg-[var(--bg)] text-[var(--muted)] hover:text-[var(--text)]"
                    }`}
                  >
                    {scheme} scheme
                  </button>
                );
              })}

              {branches.map((branch) => {
                const active = branchFilter === branch;
                return (
                  <button
                    key={branch}
                    type="button"
                    onClick={() => setBranchFilter(branch)}
                    className={`px-2.5 py-1 rounded-full text-xs font-medium border transition-colors cursor-pointer ${
                      active
                        ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                        : "border-[var(--border)] bg-[var(--bg)] text-[var(--muted)] hover:text-[var(--text)]"
                    }`}
                  >
                    {branch === "ALL" ? "All branches" : branch}
                  </button>
                );
              })}
            </div>
          </div>

          {subjectError && (
            <div className="px-3 py-2 bg-red-500/10 border-b border-red-500/30 text-xs text-red-300 flex items-center justify-between gap-2">
              <span>{subjectError}</span>
              <button
                type="button"
                onClick={() => setSubjectError("")}
                className="underline shrink-0"
              >
                Dismiss
              </button>
            </div>
          )}

          <div className="max-h-[320px] overflow-y-auto sidebar-scroll p-2 flex flex-col gap-3">
            {groupedSubjects.length === 0 ? (
              <div className="px-3 py-6 text-center text-sm text-[var(--muted)]">
                No subjects found for {schemeFilter} scheme
                {branchFilter !== "ALL" ? ` (${branchFilter})` : ""}.
                <br />
                <span className="text-xs">
                  Admins can add subjects in the Admin panel.
                </span>
              </div>
            ) : (
              groupedSubjects.map(([semester, list]) => (
                <div key={semester} className="flex flex-col gap-1">
                  <div className="px-2.5 py-1 text-[11px] font-medium text-[var(--muted)] uppercase tracking-wider">
                    Semester {semester}
                  </div>
                  {list.map((subj) => {
                    const isSelected = selectedSubject?.id === subj.id;
                    return (
                      <button
                        key={subj.id}
                        type="button"
                        disabled={savingSubject}
                        onClick={() => {
                          selectSubject(subj);
                          setOpen(false);
                        }}
                        className={`w-full flex items-center justify-between gap-2.5 px-2.5 py-2 rounded-lg text-left transition-colors cursor-pointer ${
                          isSelected
                            ? "bg-[var(--surface-elevated)] border border-[var(--border)] text-[var(--text)]"
                            : "hover:bg-[var(--surface-elevated)] text-[var(--muted)] hover:text-[var(--text)] border border-transparent"
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="text-sm truncate font-medium">
                            {subj.code} — {subj.name}
                          </span>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-[var(--bg)] border border-[var(--border)] text-[var(--muted)]">
                            Sem {subj.semester}
                          </span>
                          {isSelected && (
                            <Icon
                              name="check"
                              className="w-4 h-4 text-[var(--accent)]"
                            />
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
