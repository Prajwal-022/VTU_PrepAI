"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { Icon } from "@/components/Icons";

export default function LoginPage() {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [showEmailTest, setShowEmailTest] = useState(false);
  const [isSignUp, setIsSignUp] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [notice, setNotice] = useState("");

  async function handleGoogleLogin() {
    setError("");
    setNotice("");
    setLoading(true);
    try {
      const supabase = createClient();
      const { error: oauthError } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: {
          redirectTo: `${window.location.origin}/auth/callback`,
        },
      });
      if (oauthError) throw oauthError;
    } catch (err) {
      setError(err.message || "Could not start Google sign-in. Please try again.");
      setLoading(false);
    }
  }

  async function handleEmailAuth(e) {
    e.preventDefault();
    setError("");
    setNotice("");
    setLoading(true);
    try {
      const supabase = createClient();
      if (isSignUp) {
        const { data, error: signUpErr } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: {
            emailRedirectTo: `${window.location.origin}/auth/callback`,
          },
        });
        if (signUpErr) throw signUpErr;
        if (data?.session) {
          router.push("/home");
          router.refresh();
          return;
        }
        setNotice("Check your email for the confirmation link, then sign in.");
      } else {
        const { error: signInErr } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        });
        if (signInErr) throw signInErr;
        router.push("/home");
        router.refresh();
      }
    } catch (err) {
      setError(err.message || "Authentication failed. Please check your details.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="min-h-screen flex items-center justify-center p-4 sm:p-6 bg-[var(--bg)]">
      <div className="w-full max-w-[400px] bg-[var(--surface)] border border-[var(--border)] rounded-xl p-6 sm:p-8 flex flex-col items-center text-center">
        <div className="w-12 h-12 rounded-xl bg-[var(--surface-elevated)] border border-[var(--border)] flex items-center justify-center mb-5 text-[var(--accent)]">
          <Icon name="school" className="w-6 h-6" />
        </div>

        <h1 className="text-2xl font-semibold tracking-tight text-[var(--text)] mb-1">
          VTU Study Coach
        </h1>
        <p className="text-[15px] text-[var(--muted)] mb-7">
          Your exam study coach for VTU
        </p>

        {error && (
          <div className="w-full mb-4 rounded-lg border border-red-500/40 bg-red-500/10 px-3.5 py-2.5 text-left text-sm text-red-300 flex items-start justify-between gap-2">
            <span>{error}</span>
            <button
              type="button"
              onClick={() => setError("")}
              className="text-xs underline shrink-0 hover:text-white"
            >
              Dismiss
            </button>
          </div>
        )}

        {notice && (
          <div className="w-full mb-4 rounded-lg border border-[var(--accent)]/40 bg-[var(--accent-soft)] px-3.5 py-2.5 text-left text-sm text-[var(--text)]">
            {notice}
          </div>
        )}

        <button
          type="button"
          onClick={handleGoogleLogin}
          disabled={loading}
          className="w-full bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-60 text-white font-medium text-sm rounded-lg py-3 px-4 flex items-center justify-center gap-3 transition-colors duration-150 cursor-pointer"
        >
          <svg aria-hidden="true" className="w-4 h-4 shrink-0" viewBox="0 0 24 24">
            <path
              d="M21.35 11.1h-9.17v2.73h6.51c-.33 3.81-3.5 5.44-6.5 5.44C8.36 19.27 5 16.25 5 12c0-4.1 3.2-7.27 7.2-7.27c3.09 0 4.9 1.97 4.9 1.97L19 4.72S16.56 2 12.1 2C6.42 2 2.03 6.8 2.03 12c0 5.05 4.13 10 10.22 10c5.35 0 9.25-3.67 9.25-9.09c0-1.15-.15-1.81-.15-1.81Z"
              fill="currentColor"
            />
          </svg>
          <span>{loading ? "Connecting..." : "Continue with Google"}</span>
        </button>

        <button
          type="button"
          onClick={() => setShowEmailTest((v) => !v)}
          className="mt-4 text-xs text-[var(--muted)] hover:text-[var(--text)] transition-colors cursor-pointer"
        >
          {showEmailTest ? "Hide email sign-in" : "Use email sign-in (testing)"}
        </button>

        {showEmailTest && (
          <form onSubmit={handleEmailAuth} className="w-full mt-4 pt-4 border-t border-[var(--border)] flex flex-col gap-3 text-left">
            <div>
              <label htmlFor="email" className="block text-xs font-medium text-[var(--muted)] mb-1">
                Email
              </label>
              <input
                id="email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="student@example.com"
                className="w-full rounded-lg bg-[var(--bg)] border border-[var(--border)] focus:border-[var(--accent)] px-3 py-2 text-sm text-[var(--text)] placeholder:text-[var(--muted)] outline-none"
              />
            </div>
            <div>
              <label htmlFor="password" className="block text-xs font-medium text-[var(--muted)] mb-1">
                Password
              </label>
              <input
                id="password"
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="At least 6 characters"
                className="w-full rounded-lg bg-[var(--bg)] border border-[var(--border)] focus:border-[var(--accent)] px-3 py-2 text-sm text-[var(--text)] placeholder:text-[var(--muted)] outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={loading}
              className="w-full rounded-lg bg-[var(--surface-elevated)] hover:border-[var(--border-hover)] border border-[var(--border)] text-[var(--text)] text-sm font-medium py-2.5 transition-colors cursor-pointer disabled:opacity-60"
            >
              {loading ? "Please wait..." : isSignUp ? "Create test account" : "Sign in with email"}
            </button>
            <button
              type="button"
              onClick={() => setIsSignUp((v) => !v)}
              className="text-xs text-center text-[var(--accent)] hover:underline cursor-pointer"
            >
              {isSignUp ? "Already have an account? Sign in" : "Need a second test account? Sign up"}
            </button>
          </form>
        )}

        <p className="text-[11px] text-[var(--muted)] mt-6 leading-relaxed">
          Your study sessions, uploaded papers, and targets are private to your account.
        </p>
      </div>
    </main>
  );
}
