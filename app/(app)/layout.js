import { Suspense } from "react";
import { io } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { AppProvider } from "@/components/AppContext";
import { AppShell } from "@/components/AppShell";

async function AuthenticatedShell({ children }) {
  await io();
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key =
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

  if (!url || !key) {
    return (
      <main className="min-h-screen flex items-center justify-center p-6 bg-[var(--bg)] text-[var(--text)]">
        <div className="max-w-lg w-full bg-[var(--surface)] border border-[var(--border)] rounded-xl p-6 space-y-3">
          <h1 className="text-lg font-semibold">Supabase environment variables missing</h1>
          <p className="text-sm text-[var(--muted)]">
            Create <code className="text-[var(--text)]">.env.local</code> from{" "}
            <code className="text-[var(--text)]">.env.example</code> with your Supabase URL
            and anon key, then restart the dev server.
          </p>
        </div>
      </main>
    );
  }

  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    redirect("/login");
  }

  // Ensure profile exists (in case user signed up before schema trigger ran)
  let { data: profile } = await supabase
    .from("profiles")
    .select("*")
    .eq("id", user.id)
    .maybeSingle();

  if (!profile) {
    const fallbackName =
      user.user_metadata?.full_name ||
      user.user_metadata?.name ||
      user.email?.split("@")[0] ||
      "Student";
    const { data: inserted } = await supabase
      .from("profiles")
      .upsert(
        {
          id: user.id,
          email: user.email,
          full_name: fallbackName,
          avatar_url: user.user_metadata?.avatar_url || null,
          role: "student",
        },
        { onConflict: "id" }
      )
      .select("*")
      .maybeSingle();
    profile = inserted || {
      id: user.id,
      email: user.email,
      full_name: fallbackName,
      role: "student",
      scheme: "2022",
      branch: "CSE",
      theme: "dark",
    };
  }

  const [{ data: subjects }, { data: chats }] = await Promise.all([
    supabase
      .from("subjects")
      .select("id, code, name, semester, scheme, branch, credits")
      .order("semester", { ascending: true })
      .order("code", { ascending: true }),
    supabase
      .from("chats")
      .select("id, title, subject_id, created_at, updated_at")
      .eq("user_id", user.id)
      .order("updated_at", { ascending: false })
      .limit(30),
  ]);

  return (
    <AppProvider
      initialProfile={profile}
      initialSubjects={subjects || []}
      initialChats={chats || []}
      userId={user.id}
      userEmail={user.email || ""}
    >
      <AppShell>{children}</AppShell>
    </AppProvider>
  );
}

function ShellFallback() {
  return (
    <div className="min-h-screen bg-[var(--bg)] flex items-center justify-center">
      <div className="text-sm text-[var(--muted)]">Loading workspace...</div>
    </div>
  );
}

export default function AppGroupLayout({ children }) {
  return (
    <Suspense fallback={<ShellFallback />}>
      <AuthenticatedShell>{children}</AuthenticatedShell>
    </Suspense>
  );
}
