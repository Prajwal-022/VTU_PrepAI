# VTU Study Coach

Exam-focused study coach, PYQ Analyzer, Notes & Videos hub, Ask AI (notes RAG + AI mode), Target Planner, and Study Plan for VTU students.

## Stack
- **Next.js 16** (App Router, JavaScript) + **Tailwind CSS**
- **Supabase** (Auth, Postgres, Storage, pgvector)
- **Google Gemini API** (`@google/genai`) — server routes only
- **`@react-pdf/renderer`** (with DejaVu Sans embedded in `public/fonts/`)
- **`pdfjs-dist`** (browser PDF page rendering and figure cropping)
- **`react-markdown`**

## Setup Steps

1. **Supabase**
   - Create a project in Supabase.
   - Open **SQL Editor** and run [`supabase/schema.sql`](supabase/schema.sql).
   - Enable Google OAuth under **Authentication → Providers → Google**, and add `http://localhost:3000/auth/callback` (and your Vercel URL `https://<app>.vercel.app/auth/callback`) to **URL Configuration → Redirect URLs**.
   - To make yourself an Admin, run in Supabase SQL Editor after signing in once:
     ```sql
     update public.profiles set role = 'admin' where email = 'your-email@gmail.com';
     ```

2. **Environment Variables (`.env.local`)**
   Copy `.env.example` to `.env.local` and fill in:
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   - `SUPABASE_SERVICE_ROLE_KEY` (server-only)
   - `GEMINI_API_KEY` (server-only)
   - `GEMINI_MODEL_ACCURATE=gemini-3.8-flash`
   - `GEMINI_MODEL_ACCURATE_FALLBACKS=gemini-4-hydrogen,gemini-3.6-flash,gemini-3-flash-preview,gemini-3.5-flash-lite,gemini-3.1-flash-lite`
   - `GEMINI_MODEL_FAST=gemini-3.5-flash-lite`
   - `GEMINI_MODEL_FAST_FALLBACKS=gemini-3.1-flash-lite,gemini-3.1-flash-lite-preview,gemini-3.6-flash,gemini-3.8-flash,gemini-4-hydrogen,gemini-3-flash-preview`
   - `GEMINI_MODEL_EMBED=gemini-embedding-2`
   - `CRON_SECRET` (optional, for `/api/keepalive`)

3. **Run Locally**
   ```bash
   npm install
   npm run dev
   ```

4. **Run Unit Tests & Lint**
   ```bash
   node --test tests/core.test.js
   npm run lint
   npm run build
   ```

5. **Deploy on Vercel (Hobby Plan)**
   - Push the repo to GitHub and import into Vercel.
   - Add all environment variables from `.env.local` in Vercel **Project Settings → Environment Variables**.
   - Deploy. `vercel.json` includes a daily cron calling `/api/keepalive` at `04:00 UTC` so your free Supabase project stays active.
   - Update Supabase **Authentication → URL Configuration → Site URL** and **Redirect URLs** with your production Vercel domain.
