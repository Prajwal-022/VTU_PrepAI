import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import {
  checkAndIncrementQuota,
  groupQuestionsWithGemini,
  isLiteModel,
} from "@/lib/gemini";
import {
  buildReportData,
  sortPapersChronologically,
  validateAndNormalizeGroups,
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

    const { subjectId, paperIds, useFastModel = false, title } = await request.json();

    if (!subjectId || !Array.isArray(paperIds) || paperIds.length === 0) {
      return NextResponse.json(
        { error: "Select at least one extracted paper to analyze." },
        { status: 400 }
      );
    }

    const [{ data: subject }, { data: papers }, { data: questions }, { data: modules }] =
      await Promise.all([
        supabase
          .from("subjects")
          .select("id, code, name, semester, scheme")
          .eq("id", subjectId)
          .single(),
        supabase
          .from("papers")
          .select("*")
          .in("id", paperIds)
          .eq("subject_id", subjectId),
        supabase
          .from("questions")
          .select("*")
          .in("paper_id", paperIds)
          .eq("subject_id", subjectId),
        supabase
          .from("modules")
          .select("module_number, title")
          .eq("subject_id", subjectId)
          .order("module_number", { ascending: true }),
      ]);

    if (!subject || !papers?.length || !questions?.length) {
      return NextResponse.json(
        { error: "No extracted questions found for the selected papers." },
        { status: 404 }
      );
    }

    const orderedPapers = sortPapersChronologically(papers);
    const paperLabelById = new Map(
      orderedPapers.map((p) => [
        p.id,
        p.paper_set ? `${p.exam_label} (${p.paper_set})` : p.exam_label,
      ])
    );

    const paperOrderIndex = new Map(orderedPapers.map((p, idx) => [p.id, idx]));
    const orderedQuestions = [...questions]
      .sort(
        (a, b) =>
          (paperOrderIndex.get(a.paper_id) ?? 0) -
          (paperOrderIndex.get(b.paper_id) ?? 0)
      )
      .map((q) => ({
        ...q,
        exam_label: paperLabelById.get(q.paper_id) || "Paper",
      }));

    // Check free-tier quota
    const tier = useFastModel ? "fast" : "accurate";
    const quota = await checkAndIncrementQuota({
      userId: user.id,
      tier,
      endpoint: "group",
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

    let grouped = await groupQuestionsWithGemini({
      subjectCode: subject.code,
      subjectName: subject.name,
      questions: orderedQuestions,
      useFastModel,
    });

    let normalizedGroups = validateAndNormalizeGroups(
      grouped.data?.groups,
      orderedQuestions
    );

    // Retry once if every question wasn't covered properly
    const coveredCount = normalizedGroups.reduce(
      (sum, g) => sum + g.question_ids.length,
      0
    );
    if (coveredCount !== orderedQuestions.length) {
      const retryQuota = await checkAndIncrementQuota({
        userId: user.id,
        tier,
        endpoint: "group_retry",
        count: 1,
      });
      if (retryQuota.allowed) {
        grouped = await groupQuestionsWithGemini({
          subjectCode: subject.code,
          subjectName: subject.name,
          questions: orderedQuestions,
          useFastModel,
        });
        normalizedGroups = validateAndNormalizeGroups(
          grouped.data?.groups,
          orderedQuestions
        );
      }
    }

    // Assign stable IDs to groups
    const groupsWithIds = normalizedGroups.map((g, idx) => ({
      id: `grp-${idx + 1}`,
      ...g,
    }));

    const analysisTitle =
      title?.trim() || `${subject.code} Repeated Questions (${orderedPapers.length} papers)`;

    const { data: savedAnalysis, error: saveErr } = await supabase
      .from("analyses")
      .insert({
        user_id: user.id,
        subject_id: subjectId,
        title: analysisTitle,
        paper_ids: orderedPapers.map((p) => p.id),
        groups_json: groupsWithIds,
        is_published: false,
        model_used: grouped.modelUsed,
        lower_confidence: Boolean(useFastModel || isLiteModel(grouped.modelUsed)),
      })
      .select("*")
      .single();

    if (saveErr) throw saveErr;

    const report = buildReportData({
      groups: groupsWithIds,
      questions: orderedQuestions,
      papers: orderedPapers,
      modules: modules || [],
    });

    return NextResponse.json({
      analysis: savedAnalysis,
      papers: orderedPapers,
      questions: orderedQuestions,
      modules: modules || [],
      report,
    });
  } catch (err) {
    console.error("Group route error:", err);
    return NextResponse.json(
      { error: err.message || "Failed to group questions." },
      { status: 500 }
    );
  }
}
