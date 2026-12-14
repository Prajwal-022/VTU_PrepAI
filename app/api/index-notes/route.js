import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  checkAndIncrementQuota,
  embedTexts,
  extractNotesBatchWithGemini,
} from "@/lib/gemini";

function chunkPageText(text, maxChars = 1100) {
  const cleaned = String(text || "").trim();
  if (!cleaned) return [];
  if (cleaned.length <= maxChars) return [cleaned];

  const paragraphs = cleaned.split(/\n{2,}/);
  const chunks = [];
  let buf = "";

  for (const p of paragraphs) {
    if ((buf + "\n\n" + p).length > maxChars && buf) {
      chunks.push(buf.trim());
      buf = p;
    } else {
      buf = buf ? `${buf}\n\n${p}` : p;
    }
  }
  if (buf.trim()) chunks.push(buf.trim());
  return chunks;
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

    const { data: profile } = await supabase
      .from("profiles")
      .select("role")
      .eq("id", user.id)
      .single();

    if (profile?.role !== "admin") {
      return NextResponse.json({ error: "Admin access required." }, { status: 403 });
    }

    const {
      resourceId,
      subjectId,
      moduleNumber,
      storagePath,
      pageStart = 1,
      pageEnd = 5,
      preExtractedPages = [],
    } = await request.json();

    if (!resourceId || !subjectId || !moduleNumber || !storagePath) {
      return NextResponse.json(
        { error: "Missing resourceId, subjectId, moduleNumber, or storagePath." },
        { status: 400 }
      );
    }

    const admin = createAdminClient();
    const { data: fileBlob, error: dlErr } = await admin.storage
      .from("notes-pdfs")
      .download(storagePath);

    if (dlErr || !fileBlob) {
      return NextResponse.json(
        { error: `Could not read notes PDF: ${dlErr?.message || "missing"}` },
        { status: 500 }
      );
    }

    const pdfBuffer = Buffer.from(await fileBlob.arrayBuffer());
    let extracted = { topics: [], pages: [] };

    const quota = await checkAndIncrementQuota({
      userId: user.id,
      tier: "fast",
      endpoint: "index-notes",
      count: 1,
    });

    if (quota.allowed) {
      try {
        extracted = await extractNotesBatchWithGemini({
          pdfBuffer,
          pageStart: Number(pageStart),
          pageEnd: Number(pageEnd),
        });
      } catch (gemErr) {
        console.warn("Gemini PDF extraction failed, using pdf.js text fallback:", gemErr?.message);
      }
    }

    const preMap = new Map(
      (Array.isArray(preExtractedPages) ? preExtractedPages : []).map((p) => [
        Number(p.page_number),
        String(p.text || "").trim(),
      ])
    );

    const gemPages = Array.isArray(extracted?.pages) ? extracted.pages : [];
    const gemMap = new Map(gemPages.map((p) => [Number(p.page_number), p]));

    const allPageNumbers = Array.from(
      new Set([...preMap.keys(), ...gemMap.keys()])
    ).sort((a, b) => a - b);

    const chunkRecords = [];
    const detectedFigures = [];

    for (const pNum of allPageNumbers) {
      const gp = gemMap.get(pNum);
      const text = (gp?.text && gp.text.trim().length > 20 ? gp.text : preMap.get(pNum)) || "";
      const chunks = chunkPageText(text);
      for (const content of chunks) {
        chunkRecords.push({
          resource_id: resourceId,
          subject_id: subjectId,
          module_number: Number(moduleNumber),
          page_number: pNum,
          content,
        });
      }

      for (const fig of gp?.figures || []) {
        if (fig?.bbox && fig?.caption) {
          const rx = Number(fig.bbox.x ?? 0);
          const ry = Number(fig.bbox.y ?? 0);
          const rw = Number(fig.bbox.width ?? 0);
          const rh = Number(fig.bbox.height ?? 0);
          const isThousand =
            rx > 100 || ry > 100 || rw > 100 || rh > 100 || rx + rw > 105 || ry + rh > 105;
          const factor = isThousand ? 10 : 1;
          detectedFigures.push({
            page_number: pNum,
            caption: String(fig.caption).trim(),
            bbox: {
              x: Number((rx / factor).toFixed(1)),
              y: Number((ry / factor).toFixed(1)),
              width: Number((rw / factor).toFixed(1)),
              height: Number((rh / factor).toFixed(1)),
            },
          });
        }
      }
    }

    if (chunkRecords.length > 0) {
      const embedQuota = await checkAndIncrementQuota({
        userId: user.id,
        tier: "embed",
        endpoint: "index-notes-embed",
        count: chunkRecords.length,
      });

      if (!embedQuota.allowed) {
        return NextResponse.json(
          { error: "Daily embedding quota reached." },
          { status: 429 }
        );
      }

      const vectors = await embedTexts(chunkRecords.map((c) => c.content));
      const rowsWithVectors = chunkRecords.map((c, idx) => ({
        ...c,
        embedding: JSON.stringify(vectors[idx]),
      }));

      const { error: insertErr } = await admin
        .from("note_chunks")
        .insert(rowsWithVectors);

      if (insertErr) throw insertErr;
    }

    await admin
      .from("resources")
      .update({ indexed: true })
      .eq("id", resourceId);

    // Merge extracted topics into public.modules so Notes & Videos can auto-generate topic YouTube searches
    const extractedTopics = Array.isArray(extracted?.topics)
      ? extracted.topics.map((t) => String(t || "").trim()).filter(Boolean)
      : [];

    let mergedTopics = extractedTopics;
    if (extractedTopics.length > 0) {
      const { data: existingMod } = await admin
        .from("modules")
        .select("id, title, topics")
        .eq("subject_id", subjectId)
        .eq("module_number", Number(moduleNumber))
        .maybeSingle();

      mergedTopics = Array.from(
        new Set([...(existingMod?.topics || []), ...extractedTopics])
      );

      await admin.from("modules").upsert(
        {
          subject_id: subjectId,
          module_number: Number(moduleNumber),
          title: existingMod?.title || `Module ${moduleNumber}`,
          topics: mergedTopics,
        },
        { onConflict: "subject_id,module_number" }
      );
    }

    return NextResponse.json({
      chunksCreated: chunkRecords.length,
      figures: detectedFigures,
      topics: mergedTopics,
    });
  } catch (err) {
    console.error("Index notes error:", err);
    return NextResponse.json(
      { error: err.message || "Failed to index notes." },
      { status: 500 }
    );
  }
}
