import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  checkAndIncrementQuota,
  extractPyqFromPdf,
  isLiteModel,
} from "@/lib/gemini";
import {
  assignModuleForQuestion,
  validateExtractedPaper,
} from "@/lib/analysis";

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
      subjectId,
      storagePath,
      fileHash,
      fileName,
      useFastModel = false,
      allowDuplicate = false,
    } = body;

    if (!subjectId || !storagePath || !fileHash) {
      return NextResponse.json(
        { error: "Missing subjectId, storagePath, or fileHash." },
        { status: 400 }
      );
    }

    // Verify storage path belongs to user (or user is admin)
    if (!storagePath.startsWith(`${user.id}/`)) {
      return NextResponse.json({ error: "Invalid storage path." }, { status: 403 });
    }

    const { data: subject, error: subjErr } = await supabase
      .from("subjects")
      .select("id, code, name, semester, scheme")
      .eq("id", subjectId)
      .single();

    if (subjErr || !subject) {
      return NextResponse.json({ error: "Subject not found." }, { status: 404 });
    }

    const { data: syllabusModules } = await supabase
      .from("modules")
      .select("module_number, title")
      .eq("subject_id", subjectId)
      .order("module_number", { ascending: true });

    const admin = createAdminClient();

    // 1. Check SHA-256 deduplication cache across already-extracted papers for this subject
    if (!allowDuplicate) {
      const { data: cachedPaper } = await admin
        .from("papers")
        .select("*")
        .eq("file_hash", fileHash)
        .eq("subject_id", subjectId)
        .eq("status", "extracted")
        .limit(1)
        .maybeSingle();

      if (cachedPaper && cachedPaper.extracted_json) {
        // Clone stored result for this user without calling Gemini
        const { data: cachedQuestions } = await admin
          .from("questions")
          .select("*")
          .eq("paper_id", cachedPaper.id);

        const { data: newPaper, error: insertPaperErr } = await supabase
          .from("papers")
          .insert({
            user_id: user.id,
            subject_id: subjectId,
            exam_label: cachedPaper.exam_label,
            paper_set: cachedPaper.paper_set,
            is_model_paper: cachedPaper.is_model_paper,
            max_marks: cachedPaper.max_marks,
            file_hash: fileHash,
            storage_path: storagePath,
            extracted_json: cachedPaper.extracted_json,
            status: "extracted",
          })
          .select("*")
          .single();

        if (insertPaperErr) throw insertPaperErr;

        if (cachedQuestions?.length) {
          const rows = cachedQuestions.map((q) => ({
            paper_id: newPaper.id,
            user_id: user.id,
            subject_id: subjectId,
            module_number: q.module_number,
            ai_assigned: q.ai_assigned,
            number_as_printed: q.number_as_printed,
            text: q.text,
            marks: q.marks,
            page: q.page,
            has_figure: q.has_figure,
            needs_review: q.needs_review,
          }));
          await supabase.from("questions").insert(rows);
        }

        const validation = validateExtractedPaper(
          cachedPaper.extracted_json,
          subject.code
        );

        return NextResponse.json({
          paper: newPaper,
          reusedCache: true,
          validation,
          lowerConfidence: false,
        });
      }
    }

    // 2. Check free-tier quota before calling Gemini
    const tier = useFastModel ? "fast" : "accurate";
    const quota = await checkAndIncrementQuota({
      userId: user.id,
      tier,
      endpoint: "extract",
      count: 1,
    });

    if (!quota.allowed) {
      return NextResponse.json(
        {
          error:
            quota.reason === "ACCURATE_QUOTA_EXHAUSTED"
              ? "Daily accurate model quota reached."
              : "Daily API quota reached.",
          errorCode: quota.reason,
          usedToday: quota.usedToday,
          limit: quota.limit,
        },
        { status: 429 }
      );
    }

    // 3. Download PDF from Supabase Storage
    const { data: fileBlob, error: downloadErr } = await admin.storage
      .from("pyq-pdfs")
      .download(storagePath);

    if (downloadErr || !fileBlob) {
      return NextResponse.json(
        { error: `Failed to read uploaded PDF: ${downloadErr?.message || "missing file"}` },
        { status: 500 }
      );
    }

    const pdfBuffer = Buffer.from(await fileBlob.arrayBuffer());

    // 4. Extract with Gemini (1 call per paper)
    let extraction = await extractPyqFromPdf({
      pdfBuffer,
      subjectCode: subject.code,
      subjectName: subject.name,
      syllabusModules: syllabusModules || [],
      useFastModel,
    });

    let validation = validateExtractedPaper(extraction.data, subject.code);

    // Retry once on validation failure (unless code mismatch)
    if (!validation.valid && !validation.codeMismatch) {
      const retryQuota = await checkAndIncrementQuota({
        userId: user.id,
        tier,
        endpoint: "extract_retry",
        count: 1,
      });
      if (retryQuota.allowed) {
        extraction = await extractPyqFromPdf({
          pdfBuffer,
          subjectCode: subject.code,
          subjectName: subject.name,
          syllabusModules: syllabusModules || [],
          useFastModel,
        });
        validation = validateExtractedPaper(extraction.data, subject.code);
      }
    }

    if (validation.codeMismatch) {
      return NextResponse.json(
        {
          error: validation.warnings[0],
          codeMismatch: true,
          validation,
        },
        { status: 422 }
      );
    }

    const ext = extraction.data;
    const examLabel =
      ext.exam_label?.trim() ||
      fileName?.replace(/\.pdf$/i, "") ||
      "Uploaded Paper";

    const { data: paperRow, error: paperErr } = await supabase
      .from("papers")
      .insert({
        user_id: user.id,
        subject_id: subjectId,
        exam_label: examLabel,
        paper_set: ext.set?.trim() || null,
        is_model_paper: Boolean(ext.is_model_paper),
        max_marks: Number(ext.max_marks || 100),
        file_hash: fileHash,
        storage_path: storagePath,
        extracted_json: ext,
        status: "extracted",
      })
      .select("*")
      .single();

    if (paperErr) throw paperErr;

    // 5. Assign modules deterministically in code and insert question rows
    const questionRows = (ext.questions || []).map((q) => {
      const modInfo = assignModuleForQuestion(
        { ...q, module_number: q.suggested_module },
        ext.max_marks
      );
      return {
        paper_id: paperRow.id,
        user_id: user.id,
        subject_id: subjectId,
        module_number: modInfo.module_number,
        ai_assigned: modInfo.ai_assigned,
        number_as_printed: String(q.number_as_printed || "").trim(),
        text: String(q.text || "").trim(),
        marks: Number(q.marks || 0),
        page: Number(q.page || 1),
        has_figure: Boolean(q.has_figure),
        needs_review: !validation.valid,
      };
    });

    if (questionRows.length > 0) {
      const { error: qErr } = await supabase.from("questions").insert(questionRows);
      if (qErr) throw qErr;
    }

    return NextResponse.json({
      paper: paperRow,
      reusedCache: false,
      validation,
      modelUsed: extraction.modelUsed,
      lowerConfidence: Boolean(useFastModel || isLiteModel(extraction.modelUsed)),
    });
  } catch (err) {
    console.error("Extract route error:", err);
    return NextResponse.json(
      { error: err.message || "Failed to extract question paper." },
      { status: 500 }
    );
  }
}
