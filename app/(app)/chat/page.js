"use client";

import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import ReactMarkdown from "react-markdown";
import { createClient } from "@/lib/supabase/client";
import { useApp } from "@/components/AppContext";
import { Icon } from "@/components/Icons";

function ChatClient() {
  const searchParams = useSearchParams();
  const { userId, selectedSubject, setChats } = useApp();
  const subjectId = selectedSubject?.id || null;

  const [chatId, setChatId] = useState(searchParams.get("id") || null);
  const [moduleFilter, setModuleFilter] = useState(searchParams.get("module") || "");
  const [marks, setMarks] = useState(searchParams.get("marks") || "10");
  const [mode, setMode] = useState(searchParams.get("mode") === "notes" ? "notes" : "ai");
  const [input, setInput] = useState(searchParams.get("q") || "");

  const [messages, setMessages] = useState([]);
  const [modules, setModules] = useState([]);
  const [streaming, setStreaming] = useState(false);
  const [error, setError] = useState("");
  const bottomRef = useRef(null);

  const fetchChatAndModules = useCallback(async () => {
    const supabase = createClient();
    let mods = [];
    if (subjectId) {
      const { data } = await supabase
        .from("modules")
        .select("module_number, title")
        .eq("subject_id", subjectId)
        .order("module_number", { ascending: true });
      mods = data || [];
    }

    const urlChatId = searchParams.get("id");
    if (urlChatId) {
      const { data: msgRows } = await supabase
        .from("messages")
        .select("*")
        .eq("chat_id", urlChatId)
        .eq("user_id", userId)
        .order("created_at", { ascending: true });

      const mapped = await Promise.all(
        (msgRows || []).map(async (m) => {
          let figs = [];
          if (m.figure_ids?.length) {
            const { data: figRows } = await supabase
              .from("figures")
              .select("*")
              .in("id", m.figure_ids);
            figs = await Promise.all(
              (figRows || []).map(async (f) => {
                const { data: signed } = await supabase.storage
                  .from("note-figures")
                  .createSignedUrl(f.storage_path, 3600);
                return { ...f, url: signed?.signedUrl || null };
              })
            );
          }
          const rawCitations = Array.isArray(m.citations) ? m.citations : [];
          const textCitations = rawCitations.filter((c) => c.type !== "diagram");
          const generatedDiagrams = rawCitations.filter((c) => c.type === "diagram");
          return {
            ...m,
            citations: textCitations,
            figures: figs,
            generatedDiagrams,
          };
        })
      );
      return { mods, chatId: urlChatId, messages: mapped };
    }
    return { mods, chatId: null, messages: [] };
  }, [subjectId, searchParams, userId]);

  useEffect(() => {
    let active = true;
    fetchChatAndModules().then((res) => {
      if (!active) return;
      setModules(res.mods);
      setChatId(res.chatId);
      setMessages(res.messages);
    });
    return () => {
      active = false;
    };
  }, [fetchChatAndModules]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  async function sendQuestion(questionText, overrideMode = null) {
    const q = String(questionText || "").trim();
    if (!q || !subjectId || streaming) return;

    const activeMode = overrideMode || mode;
    setError("");
    setStreaming(true);

    const tempUserId = `u-${crypto.randomUUID()}`;
    const tempAssistantId = `a-${crypto.randomUUID()}`;

    setMessages((prev) => [
      ...prev,
      { id: tempUserId, role: "user", content: q, mode: activeMode, marks: Number(marks) },
      {
        id: tempAssistantId,
        role: "assistant",
        content: "",
        mode: activeMode,
        marks: Number(marks),
        citations: [],
        figures: [],
        generatedDiagrams: [],
        notFound: false,
      },
    ]);
    if (!overrideMode) setInput("");

    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          chatId,
          subjectId,
          moduleNumber: moduleFilter ? Number(moduleFilter) : null,
          marks: Number(marks),
          mode: activeMode,
          question: q,
        }),
      });

      const contentType = res.headers.get("content-type") || "";
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || "Failed to send question.");
      }

      if (contentType.includes("application/json")) {
        const data = await res.json();
        if (data.chatId && !chatId) {
          setChatId(data.chatId);
          setChats((prev) => [
            { id: data.chatId, title: q.slice(0, 60), updated_at: new Date().toISOString() },
            ...prev,
          ]);
        }
        setMessages((prev) =>
          prev.map((m) =>
            m.id === tempAssistantId
              ? {
                  ...m,
                  content: data.text,
                  notFound: Boolean(data.notFound),
                  sourceQuestion: q,
                }
              : m
          )
        );
        return;
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() || "";

        for (const line of lines) {
          if (!line.trim()) continue;
          const evt = JSON.parse(line);
          if (evt.type === "meta") {
            if (evt.chatId && !chatId) {
              setChatId(evt.chatId);
              setChats((prev) => [
                { id: evt.chatId, title: q.slice(0, 60), updated_at: new Date().toISOString() },
                ...prev,
              ]);
            }
            setMessages((prev) =>
              prev.map((m) =>
                m.id === tempAssistantId
                  ? {
                      ...m,
                      citations: evt.citations || [],
                      figures: evt.figures || [],
                    }
                  : m
              )
            );
          } else if (evt.type === "delta") {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === tempAssistantId
                  ? { ...m, content: (m.content || "") + evt.text }
                  : m
              )
            );
          } else if (evt.type === "diagram" && evt.diagram) {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === tempAssistantId
                  ? {
                      ...m,
                      generatedDiagrams: [
                        ...(m.generatedDiagrams || []),
                        evt.diagram,
                      ],
                    }
                  : m
              )
            );
          } else if (evt.type === "error") {
            throw new Error(evt.error);
          }
        }
      }
    } catch (err) {
      setError(err.message || "Something went wrong.");
      setMessages((prev) => prev.filter((m) => m.id !== tempAssistantId));
    } finally {
      setStreaming(false);
    }
  }

  return (
    <main className="flex-1 flex flex-col max-w-[820px] w-full mx-auto px-3 sm:px-6 py-4 pb-32 lg:pb-6">
      {/* Top Controls Bar */}
      <div className="bg-[var(--surface)] border border-[var(--border)] rounded-xl p-3 flex flex-wrap items-center justify-between gap-2 mb-4">
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filter by module"
            value={moduleFilter}
            onChange={(e) => setModuleFilter(e.target.value)}
            className="bg-[var(--bg)] border border-[var(--border)] rounded-lg px-2.5 py-1.5 text-xs text-[var(--text)]"
          >
            <option value="">All Modules</option>
            {[1, 2, 3, 4, 5].map((num) => {
              const title = modules.find((m) => Number(m.module_number) === num)?.title;
              return (
                <option key={num} value={num}>
                  Module {num}{title ? `: ${title}` : ""}
                </option>
              );
            })}
          </select>

          <div className="inline-flex items-center gap-1">
            {["2", "5", "6", "10"].map((mk) => (
              <button
                key={mk}
                type="button"
                onClick={() => setMarks(mk)}
                className={`px-2.5 py-1 rounded-full text-xs font-medium border cursor-pointer ${
                  marks === mk
                    ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]"
                    : "border-[var(--border)] text-[var(--muted)]"
                }`}
              >
                {mk}M
              </button>
            ))}
          </div>
        </div>

        <div className="inline-flex items-center p-0.5 rounded-lg bg-[var(--bg)] border border-[var(--border)]">
          <button
            type="button"
            onClick={() => setMode("notes")}
            className={`px-2.5 py-1 rounded-md text-xs font-medium cursor-pointer ${
              mode === "notes"
                ? "bg-[var(--surface-elevated)] text-[var(--accent)]"
                : "text-[var(--muted)]"
            }`}
          >
            From my notes
          </button>
          <button
            type="button"
            onClick={() => setMode("ai")}
            className={`px-2.5 py-1 rounded-md text-xs font-medium cursor-pointer ${
              mode === "ai"
                ? "bg-[var(--surface-elevated)] text-[var(--accent)]"
                : "text-[var(--muted)]"
            }`}
          >
            AI answer
          </button>
        </div>
      </div>

      {/* Message Stream */}
      <div className="flex-1 flex flex-col gap-5 mb-4">
        {messages.length === 0 ? (
          <div className="my-auto text-center py-10 px-4">
            <h1 className="text-xl font-semibold text-[var(--text)]">
              Ask AI · {selectedSubject?.code || "Select a subject"}
            </h1>
            <p className="text-sm text-[var(--muted)] mt-1 max-w-md mx-auto">
              Switch between <strong>From my notes</strong> (retrieved strictly from Admin-uploaded notes with page citations) and <strong>AI answer</strong>.
            </p>
          </div>
        ) : (
          messages.map((msg) =>
            msg.role === "user" ? (
              <div key={msg.id} className="self-end max-w-[85%] rounded-xl bg-[var(--surface)] border border-[var(--border)] px-4 py-3 text-sm text-[var(--text)]">
                {msg.content}
              </div>
            ) : (
              <div key={msg.id} className="flex flex-col gap-3 rounded-xl bg-[var(--surface)] border border-[var(--border)] p-4">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span
                    className={`font-medium ${
                      msg.mode === "notes" ? "text-[var(--accent)]" : "text-amber-300"
                    }`}
                  >
                    {msg.mode === "notes"
                      ? `From your notes · ${msg.marks || marks}M format`
                      : `AI-generated: verify with your notes · ${msg.marks || marks}M format`}
                  </span>
                  {msg.citations?.length > 0 && (
                    <span className="text-[var(--muted)]">
                      {msg.citations.map((c) => c.label).join(" · ")}
                    </span>
                  )}
                </div>

                {msg.notFound ? (
                  <div className="flex flex-wrap items-center justify-between gap-3 py-1">
                    <span className="text-sm text-[var(--muted)]">
                      Not found in your notes.
                    </span>
                    <button
                      type="button"
                      disabled={streaming}
                      onClick={() => sendQuestion(msg.sourceQuestion || "", "ai")}
                      className="px-3 py-1.5 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-xs font-medium cursor-pointer"
                    >
                      Get AI answer
                    </button>
                  </div>
                ) : (
                  <>
                    <div className="prose prose-invert prose-sm max-w-none text-[var(--text)] leading-relaxed">
                      <ReactMarkdown>{msg.content || "..."}</ReactMarkdown>
                    </div>

                    {(msg.figures?.length > 0 || msg.generatedDiagrams?.length > 0) && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-[var(--border)]">
                        {(msg.figures || []).map((fig) => (
                          <figure
                            key={fig.id}
                            className="rounded-lg bg-[var(--bg)] border border-[var(--border)] p-2.5"
                          >
                            {fig.url && (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img
                                src={fig.url}
                                alt={fig.caption}
                                className="w-full max-h-56 object-contain rounded bg-white"
                              />
                            )}
                            <figcaption className="text-xs text-[var(--muted)] mt-2">
                              {fig.caption} · From Module {fig.module_number} notes, p.{" "}
                              {fig.page_number}
                            </figcaption>
                          </figure>
                        ))}

                        {(msg.generatedDiagrams || []).map((diag, idx) => (
                          <figure
                            key={`diag-${idx}`}
                            className="rounded-lg bg-[var(--bg)] border border-[var(--border)] p-2.5"
                          >
                            {diag.dataUrl && (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img
                                src={diag.dataUrl}
                                alt={diag.title || "Generated diagram"}
                                className="w-full max-h-64 object-contain rounded bg-white"
                              />
                            )}
                            <figcaption className="text-xs text-[var(--muted)] mt-2">
                              {diag.title || "Diagram"} · AI-generated diagram
                            </figcaption>
                          </figure>
                        ))}
                      </div>
                    )}
                  </>
                )}
              </div>
            )
          )
        )}
        <div ref={bottomRef} />
      </div>

      {error && (
        <div className="mb-3 rounded-lg border border-red-500/40 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-300 flex items-center justify-between gap-2">
          <span>{error}</span>
          <button
            type="button"
            onClick={() => setError("")}
            className="underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Composer */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          sendQuestion(input);
        }}
        className="fixed bottom-0 left-0 right-0 z-20 p-3 bg-[var(--bg)]/95 backdrop-blur border-t border-[var(--border)] lg:static lg:p-0 lg:bg-transparent lg:border-0"
      >
        <div className="bg-[var(--surface)] border border-[var(--border)] focus-within:border-[var(--accent)] rounded-xl p-2.5 flex items-center gap-2">
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={
              selectedSubject
                ? `Ask a question about ${selectedSubject.code}...`
                : "Select a subject first..."
            }
            className="flex-1 min-w-0 bg-transparent px-2 py-1.5 text-sm text-[var(--text)] placeholder:text-[var(--muted)] outline-none"
          />
          <button
            type="submit"
            disabled={streaming || !input.trim() || !subjectId}
            aria-label="Send question"
            className="w-9 h-9 rounded-lg bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-50 text-white flex items-center justify-center shrink-0 cursor-pointer"
          >
            <Icon name="arrowUp" className="w-4 h-4" />
          </button>
        </div>
      </form>
    </main>
  );
}

export default function ChatPage() {
  return (
    <Suspense
      fallback={
        <main className="flex-1 p-8 text-center text-sm text-[var(--muted)]">
          Loading Ask AI...
        </main>
      }
    >
      <ChatClient />
    </Suspense>
  );
}
