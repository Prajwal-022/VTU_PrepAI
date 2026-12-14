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
      pageEnd = 10,
    } = await request.json();

    if (!resourceId || !subjectId || !moduleNumber || !storagePath) {
      return NextResponse.json(
        { error: "Missing resourceId, subjectId, moduleNumber, or storagePath." },
        { status: 400 }
      );
    }

    const quota = await checkAndIncrementQuota({
      userId: user.id,
      tier: "fast",
      endpoint: "index-notes",
      count: 1,
    });

    if (!quota.allowed) {
      return NextResponse.json(
        { error: "Daily fast model quota reached." },
        { status: 429 }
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
    const extracted = await extractNotesBatchWithGemini({
      pdfBuffer,
      pageStart: Number(pageStart),
      pageEnd: Number(pageEnd),
    });

    const pages = Array.isArray(extracted?.pages) ? extracted.pages : [];
    const chunkRecords = [];
    const detectedFigures = [];

    for (const p of pages) {
      const pNum = Number(p.page_number);
      const chunks = chunkPageText(p.text);
      for (const content of chunks) {
        chunkRecords.push({
          resource_id: resourceId,
          subject_id: subjectId,
          module_number: Number(moduleNumber),
          page_number: pNum,
          content,
        });
      }

      for (const fig of p.figures || []) {
        if (fig?.bbox && fig?.caption) {
          detectedFigures.push({
            page_number: pNum,
            caption: String(fig.caption).trim(),
            bbox: fig.bbox,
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

    return NextResponse.json({
      chunksCreated: chunkRecords.length,
      figures: detectedFigures,
    });
  } catch (err) {
    console.error("Index notes error:", err);
    return NextResponse.json(
      { error: err.message || "Failed to index notes." },
      { status: 500 }
    );
  }
}
