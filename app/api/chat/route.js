import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  checkAndIncrementQuota,
  checkStudentChatQuota,
  embedTexts,
  generateDiagramImage,
  streamChatAnswer,
} from "@/lib/gemini";

function marksGuidance(marks) {
  const m = Number(marks || 10);
  if (m === 2) {
    return "2-mark VTU format: give a crisp, accurate definition or direct short answer in 2-4 sentences.";
  }
  if (m === 5 || m === 6) {
    return `${m}-mark VTU format: use clear headings and concise exam-ready bullet points with key properties.`;
  }
  return "10-mark VTU format: structure clearly with Definition, Detailed Explanation, Steps/Algorithm, Worked Example, and Time/Space Complexity where relevant.";
}

export async function POST(request) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
      error: authErr,
    } = await supabase.auth.getUser();

    if (authErr || !user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await request.json();
    const {
      chatId,
      subjectId,
      moduleNumber = null,
      marks = 10,
      mode = "ai",
      question,
    } = body;

    const cleanQuestion = String(question || "").trim();
    if (!subjectId || !cleanQuestion) {
      return NextResponse.json(
        { error: "Subject and question are required." },
        { status: 400 }
      );
    }

    // Enforce per-student 30 chat questions/day limit
    const studentQuota = await checkStudentChatQuota(user.id, supabase);
    if (!studentQuota.allowed) {
      return NextResponse.json(
        {
          error: `Daily chat limit reached (${studentQuota.limit} questions/day). Come back tomorrow.`,
        },
        { status: 429 }
      );
    }

    // Load subject, syllabus modules, and student profile difficulty/learning preference
    const [{ data: subject }, { data: modules }, { data: profile }] = await Promise.all([
      supabase
        .from("subjects")
        .select("id, code, name, semester, scheme")
        .eq("id", subjectId)
        .single(),
      supabase
        .from("modules")
        .select("module_number, title, topics")
        .eq("subject_id", subjectId)
        .order("module_number", { ascending: true }),
      supabase
        .from("profiles")
        .select("onboarding_data")
        .eq("id", user.id)
        .single(),
    ]);

    if (!subject) {
      return NextResponse.json({ error: "Subject not found." }, { status: 404 });
    }

    // Ensure or create chat row
    let activeChatId = chatId;
    if (!activeChatId) {
      const { data: newChat, error: chatErr } = await supabase
        .from("chats")
        .insert({
          user_id: user.id,
          subject_id: subjectId,
          title: cleanQuestion.slice(0, 60),
        })
        .select("id")
        .single();
      if (chatErr) throw chatErr;
      activeChatId = newChat.id;
    } else {
      await supabase
        .from("chats")
        .update({ updated_at: new Date().toISOString() })
        .eq("id", activeChatId)
        .eq("user_id", user.id);
    }

    // Save user message
    await supabase.from("messages").insert({
      chat_id: activeChatId,
      user_id: user.id,
      role: "user",
      content: cleanQuestion,
      mode,
      marks: Number(marks),
      module_number: moduleNumber ? Number(moduleNumber) : null,
    });

    const admin = createAdminClient();
    let matchedChunks = [];
    let matchedFigures = [];

    // Retrieve notes chunks (used in 'notes' mode and optionally to attach matching figures in 'ai' mode)
    const embedQuota = await checkAndIncrementQuota({
      userId: user.id,
      tier: "embed",
      endpoint: "chat-embed",
      count: 1,
    });

    if (embedQuota.allowed) {
      try {
        const [queryVec] = await embedTexts([cleanQuestion]);
        const { data: rpcChunks } = await supabase.rpc("match_note_chunks", {
          query_embedding: JSON.stringify(queryVec),
          filter_subject_id: subjectId,
          filter_module_number: moduleNumber ? Number(moduleNumber) : null,
          match_threshold: 0.30,
          match_count: 6,
        });
        matchedChunks = rpcChunks || [];
      } catch (embErr) {
        console.warn("Vector retrieval warning:", embErr?.message);
      }
    }

    // Keyword fallback in case of short queries or minor typos
    if (matchedChunks.length === 0) {
      const stopWords = new Set(["what", "when", "where", "which", "with", "from", "that", "this", "explain", "explian", "define", "diagram", "draw", "notes", "about", "marks"]);
      const keywords = cleanQuestion
        .toLowerCase()
        .split(/[^a-z0-9]+/)
        .filter((w) => w.length >= 4 && !stopWords.has(w))
        .slice(0, 4);

      if (keywords.length > 0) {
        let kwQuery = supabase
          .from("note_chunks")
          .select("id, resource_id, subject_id, module_number, page_number, content")
          .eq("subject_id", subjectId)
          .or(keywords.map((kw) => `content.ilike.%${kw}%`).join(","))
          .limit(6);

        if (moduleNumber) {
          kwQuery = kwQuery.eq("module_number", Number(moduleNumber));
        }

        const { data: kwRows } = await kwQuery;
        matchedChunks = kwRows || [];
      }
    }

    // Find matching cropped figures from notes
    if (matchedChunks.length > 0) {
      const modNums = Array.from(new Set(matchedChunks.map((c) => c.module_number)));
      const pageNums = Array.from(new Set(matchedChunks.map((c) => c.page_number)));
      const { data: figs } = await supabase
        .from("figures")
        .select("*")
        .eq("subject_id", subjectId)
        .in("module_number", modNums)
        .in("page_number", pageNums)
        .limit(4);
      matchedFigures = figs || [];
    } else if (mode === "ai") {
      // Also check figure captions by keyword for AI mode
      const words = cleanQuestion
        .toLowerCase()
        .split(/\W+/)
        .filter((w) => w.length >= 4)
        .slice(0, 4);
      if (words.length > 0) {
        let figQuery = supabase
          .from("figures")
          .select("*")
          .eq("subject_id", subjectId)
          .limit(3);
        if (moduleNumber) {
          figQuery = figQuery.eq("module_number", Number(moduleNumber));
        }
        const { data: allFigs } = await figQuery;
        matchedFigures = (allFigs || []).filter((f) =>
          words.some((w) => f.caption.toLowerCase().includes(w))
        );
      }
    }

    // Sign figure URLs
    const figuresWithUrls = await Promise.all(
      matchedFigures.map(async (f) => {
        const { data } = await admin.storage
          .from("note-figures")
          .createSignedUrl(f.storage_path, 3600);
        return {
          id: f.id,
          caption: f.caption,
          module_number: f.module_number,
          page_number: f.page_number,
          url: data?.signedUrl || null,
        };
      })
    );

    // STRICT "From my notes" rule: if nothing relevant is found, return Not found immediately
    if (mode === "notes" && matchedChunks.length === 0) {
      const notFoundText = "Not found in your notes.";
      await supabase.from("messages").insert({
        chat_id: activeChatId,
        user_id: user.id,
        role: "assistant",
        content: notFoundText,
        mode: "notes",
        marks: Number(marks),
        module_number: moduleNumber ? Number(moduleNumber) : null,
        citations: [],
        figure_ids: [],
      });

      return NextResponse.json({
        chatId: activeChatId,
        notFound: true,
        text: notFoundText,
        citations: [],
        figures: [],
      });
    }

    // Check fast model daily quota & increment student chat usage
    const fastQuota = await checkAndIncrementQuota({
      userId: user.id,
      tier: "fast",
      endpoint: "chat",
      count: 1,
    });

    if (!fastQuota.allowed) {
      return NextResponse.json(
        { error: "Daily fast AI quota reached. Please try again tomorrow." },
        { status: 429 }
      );
    }

    const syllabusSummary =
      modules?.length > 0
        ? modules
            .map(
              (m) =>
                `Module ${m.module_number}: ${m.title}${
                  m.topics?.length ? ` (${m.topics.join(", ")})` : ""
                }`
            )
            .join("\n")
        : "VTU 5-module syllabus";

    const onboardingPrefs = profile?.onboarding_data || {};
    const styleNote = onboardingPrefs.mainDifficulty
      ? `Student's main difficulty: ${onboardingPrefs.mainDifficulty}. Preferred learning style: ${onboardingPrefs.preferredWay || "notes"}.`
      : "";

    const citations = matchedChunks.map((c) => ({
      module_number: c.module_number,
      page_number: c.page_number,
      label: `Module ${c.module_number} notes, p. ${c.page_number}`,
    }));

    const uniqueCitations = Array.from(
      new Map(citations.map((c) => [c.label, c])).values()
    );

    const systemInstruction =
      mode === "notes"
        ? [
            `You are VTU Study Coach answering strictly from the provided student notes for ${subject.code} (${subject.name}).`,
            `CRITICAL RULES:`,
            `1. Answer ONLY using the provided retrieved note chunks below. Do NOT use outside knowledge.`,
            `2. Cite sources inline as "(Module N notes, p. P)".`,
            `3. If the chunks do not actually answer the question, reply strictly: "Not found in your notes."`,
            `4. Do NOT output ASCII art or raw SVG code in text (a visual diagram image is attached separately when needed).`,
            `5. ${marksGuidance(marks)}`,
            styleNote,
          ].join("\n")
        : [
            `You are VTU Study Coach for ${subject.code} (${subject.name}, ${subject.scheme} scheme).`,
            `Syllabus:\n${syllabusSummary}`,
            `CRITICAL RULES:`,
            `1. Stay strictly within the VTU syllabus of ${subject.code} (${subject.name}). If the question is completely unrelated to this subject or VTU engineering syllabus, politely decline and ask the student to switch subjects or ask a syllabus question.`,
            `2. Do NOT output ASCII art or raw SVG code in text (a visual diagram image is attached separately when needed).`,
            `3. ${marksGuidance(marks)}`,
            styleNote,
          ].join("\n");

    const wantsDiagram =
      /\b(diagram|figure|architecture|flowchart|flow\s*chart|block\s*diagram|sketch|draw|image|illustrate|tree|graph)\b/i.test(
        cleanQuestion
      ) || Number(marks) >= 5;

    const contextPayload =
      mode === "notes"
        ? `Retrieved Notes Chunks:\n${matchedChunks
            .map(
              (c) =>
                `[Module ${c.module_number} notes, p. ${c.page_number}]\n${c.content}`
            )
            .join("\n\n---\n\n")}\n\nQuestion: ${cleanQuestion}`
        : cleanQuestion;

    const stream = await streamChatAnswer({
      systemInstruction,
      contents: contextPayload,
    });

    const encoder = new TextEncoder();
    let fullText = "";

    const readable = new ReadableStream({
      async start(controller) {
        try {
          controller.enqueue(
            encoder.encode(
              JSON.stringify({
                type: "meta",
                chatId: activeChatId,
                mode,
                citations: mode === "notes" ? uniqueCitations : [],
                figures: figuresWithUrls,
              }) + "\n"
            )
          );

          for await (const chunk of stream) {
            const delta = chunk.text || "";
            if (delta) {
              fullText += delta;
              controller.enqueue(
                encoder.encode(JSON.stringify({ type: "delta", text: delta }) + "\n")
              );
            }
          }

          let generatedDiagram = null;
          const isNotFoundReply =
            mode === "notes" && /^not found in your notes/i.test(fullText.trim());

          if (!isNotFoundReply && (wantsDiagram || figuresWithUrls.length === 0)) {
            try {
              generatedDiagram = await generateDiagramImage({
                question: cleanQuestion,
                subjectCode: subject.code,
                subjectName: subject.name,
                notesContext:
                  mode === "notes"
                    ? matchedChunks.map((c) => c.content).join("\n")
                    : "",
              });
              if (generatedDiagram) {
                controller.enqueue(
                  encoder.encode(
                    JSON.stringify({ type: "diagram", diagram: generatedDiagram }) +
                      "\n"
                  )
                );
              }
            } catch (diagErr) {
              console.warn("Diagram generation warning:", diagErr?.message);
            }
          }

          const persistedMeta = [
            ...(mode === "notes" ? uniqueCitations : []),
            ...(generatedDiagram
              ? [
                  {
                    type: "diagram",
                    title: generatedDiagram.title,
                    dataUrl: generatedDiagram.dataUrl,
                  },
                ]
              : []),
          ];

          await supabase.from("messages").insert({
            chat_id: activeChatId,
            user_id: user.id,
            role: "assistant",
            content: fullText,
            mode,
            marks: Number(marks),
            module_number: moduleNumber ? Number(moduleNumber) : null,
            citations: persistedMeta,
            figure_ids: figuresWithUrls.map((f) => f.id),
          });

          controller.enqueue(
            encoder.encode(JSON.stringify({ type: "done" }) + "\n")
          );
          controller.close();
        } catch (streamErr) {
          controller.enqueue(
            encoder.encode(
              JSON.stringify({
                type: "error",
                error: streamErr.message || "Streaming error",
              }) + "\n"
            )
          );
          controller.close();
        }
      },
    });

    return new Response(readable, {
      headers: {
        "Content-Type": "application/x-ndjson; charset=utf-8",
        "Cache-Control": "no-cache",
      },
    });
  } catch (err) {
    console.error("Chat API error:", err);
    return NextResponse.json(
      { error: err.message || "Chat failed." },
      { status: 500 }
    );
  }
}
