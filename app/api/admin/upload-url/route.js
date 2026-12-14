import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

const ALLOWED_BUCKETS = new Set(["notes-pdfs", "library-pdfs", "note-figures"]);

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

    const { bucket, path } = await request.json();
    if (!ALLOWED_BUCKETS.has(bucket) || !path) {
      return NextResponse.json(
        { error: "Invalid storage bucket or path." },
        { status: 400 }
      );
    }

    const admin = createAdminClient();
    const { data, error } = await admin.storage
      .from(bucket)
      .createSignedUploadUrl(path, { upsert: true });

    if (error || !data) {
      return NextResponse.json(
        { error: error?.message || "Could not create upload URL." },
        { status: 500 }
      );
    }

    return NextResponse.json({
      path: data.path,
      token: data.token,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err.message || "Failed to prepare upload." },
      { status: 500 }
    );
  }
}
