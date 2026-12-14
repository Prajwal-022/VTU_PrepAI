-- VTU Study Coach - Complete Supabase Schema, RLS, Storage & Seed Subjects
-- Run this once in the Supabase Dashboard SQL Editor.

-- 1. Extensions & Private Schema
create extension if not exists vector with schema extensions;

create schema if not exists private;

-- 2. Tables

create table if not exists public.subjects (
  id uuid primary key default gen_random_uuid(),
  code text not null,
  name text not null,
  semester integer not null check (semester between 1 and 8),
  scheme text not null check (scheme in ('2022', '2025')),
  branch text not null default 'CSE',
  credits numeric(3,1),
  created_at timestamptz not null default now(),
  unique (code, scheme)
);

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text,
  full_name text,
  avatar_url text,
  role text not null default 'student' check (role in ('student', 'admin')),
  selected_subject_id uuid references public.subjects(id) on delete set null,
  scheme text not null default '2022' check (scheme in ('2022', '2025')),
  branch text not null default 'CSE',
  semester integer check (semester between 1 and 8),
  onboarding_completed boolean not null default false,
  onboarding_data jsonb not null default '{}'::jsonb,
  studied_keys jsonb not null default '{}'::jsonb,
  theme text not null default 'dark' check (theme in ('dark', 'light')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.modules (
  id uuid primary key default gen_random_uuid(),
  subject_id uuid not null references public.subjects(id) on delete cascade,
  module_number integer not null check (module_number between 1 and 5),
  title text not null,
  topics text[] not null default '{}',
  created_at timestamptz not null default now(),
  unique (subject_id, module_number)
);

create table if not exists public.papers (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  subject_id uuid not null references public.subjects(id) on delete cascade,
  exam_label text not null,
  paper_set text,
  is_model_paper boolean not null default false,
  max_marks integer not null default 100,
  file_hash text not null,
  storage_path text not null,
  is_published boolean not null default false,
  extracted_json jsonb,
  status text not null default 'uploaded' check (status in ('uploaded', 'extracted', 'needs_review', 'error')),
  error_message text,
  created_at timestamptz not null default now()
);

create table if not exists public.questions (
  id uuid primary key default gen_random_uuid(),
  paper_id uuid not null references public.papers(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  subject_id uuid not null references public.subjects(id) on delete cascade,
  module_number integer check (module_number between 1 and 5),
  ai_assigned boolean not null default false,
  number_as_printed text not null,
  text text not null,
  marks integer not null default 0,
  page integer not null default 1,
  has_figure boolean not null default false,
  needs_review boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.analyses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  subject_id uuid not null references public.subjects(id) on delete cascade,
  title text not null,
  paper_ids uuid[] not null default '{}',
  groups_json jsonb not null default '[]'::jsonb,
  is_published boolean not null default false,
  model_used text,
  lower_confidence boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.resources (
  id uuid primary key default gen_random_uuid(),
  subject_id uuid not null references public.subjects(id) on delete cascade,
  module_number integer check (module_number between 1 and 5),
  kind text not null check (kind in ('notes_file', 'notes_link', 'video', 'library_pdf')),
  title text not null,
  url text,
  storage_path text,
  source_name text,
  topic_tag text,
  scheme text not null default '2022',
  indexed boolean not null default false,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.note_chunks (
  id uuid primary key default gen_random_uuid(),
  resource_id uuid not null references public.resources(id) on delete cascade,
  subject_id uuid not null references public.subjects(id) on delete cascade,
  module_number integer not null check (module_number between 1 and 5),
  page_number integer not null,
  content text not null,
  embedding extensions.vector(768),
  created_at timestamptz not null default now()
);

create table if not exists public.figures (
  id uuid primary key default gen_random_uuid(),
  resource_id uuid not null references public.resources(id) on delete cascade,
  subject_id uuid not null references public.subjects(id) on delete cascade,
  module_number integer not null check (module_number between 1 and 5),
  page_number integer not null,
  caption text not null,
  bbox jsonb,
  storage_path text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.chats (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  subject_id uuid references public.subjects(id) on delete set null,
  title text not null default 'New chat',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  chat_id uuid not null references public.chats(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('user', 'assistant')),
  content text not null,
  mode text not null default 'ai' check (mode in ('notes', 'ai')),
  marks integer,
  module_number integer check (module_number between 1 and 5),
  citations jsonb not null default '[]'::jsonb,
  figure_ids uuid[] not null default '{}',
  created_at timestamptz not null default now()
);

create table if not exists public.study_tasks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  subject_id uuid references public.subjects(id) on delete cascade,
  module_number integer check (module_number between 1 and 5),
  title text not null,
  due_date date not null default current_date,
  completed boolean not null default false,
  completed_at timestamptz,
  source_analysis_id uuid references public.analyses(id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.exams (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  subject_id uuid not null references public.subjects(id) on delete cascade,
  exam_date date not null,
  exam_name text,
  created_at timestamptz not null default now(),
  unique (user_id, subject_id)
);

create table if not exists public.targets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  scheme text not null default '2022',
  target_cgpa numeric(4,2),
  target_sgpa numeric(4,2),
  past_cgpa numeric(4,2),
  past_credits numeric(5,1),
  subject_cies jsonb not null default '{}'::jsonb,
  plan_json jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, scheme)
);

create table if not exists public.api_usage (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete cascade,
  usage_date date not null default current_date,
  model_tier text not null check (model_tier in ('accurate', 'fast', 'embed')),
  endpoint text not null,
  calls_count integer not null default 1,
  created_at timestamptz not null default now()
);

-- 3. Indexes for RLS & Query Performance
create index if not exists idx_subjects_scheme_sem on public.subjects (scheme, semester, branch);
create index if not exists idx_modules_subject on public.modules (subject_id, module_number);
create index if not exists idx_papers_user_subject on public.papers (user_id, subject_id);
create index if not exists idx_papers_hash on public.papers (file_hash);
create index if not exists idx_questions_paper on public.questions (paper_id);
create index if not exists idx_questions_user on public.questions (user_id);
create index if not exists idx_analyses_user_subject on public.analyses (user_id, subject_id);
create index if not exists idx_analyses_published on public.analyses (subject_id) where is_published = true;
create index if not exists idx_resources_subject on public.resources (subject_id, module_number, kind);
create index if not exists idx_note_chunks_subject on public.note_chunks (subject_id, module_number);
create index if not exists idx_note_chunks_embedding on public.note_chunks using hnsw (embedding extensions.vector_cosine_ops);
create index if not exists idx_figures_subject on public.figures (subject_id, module_number);
create index if not exists idx_chats_user on public.chats (user_id, updated_at desc);
create index if not exists idx_messages_chat on public.messages (chat_id, created_at asc);
create index if not exists idx_messages_user on public.messages (user_id);
create index if not exists idx_study_tasks_user_date on public.study_tasks (user_id, due_date);
create index if not exists idx_exams_user on public.exams (user_id, exam_date);
create index if not exists idx_targets_user on public.targets (user_id);
create index if not exists idx_api_usage_user_date on public.api_usage (user_id, usage_date, model_tier);
create index if not exists idx_api_usage_date_tier on public.api_usage (usage_date, model_tier);

-- 4. Security Helpers & Triggers

-- Admin check helper (security definer in private schema to avoid recursive RLS)
create or replace function private.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles
    where id = (select auth.uid())
      and role = 'admin'
  );
$$;

grant usage on schema private to authenticated;
revoke execute on function private.is_admin() from public, anon;
grant execute on function private.is_admin() to authenticated;

-- Prevent students from escalating their own role via API
create or replace function private.prevent_role_escalation()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.role is distinct from old.role and (select auth.uid()) is not null then
    raise exception 'Role cannot be changed by user';
  end if;
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_profiles_role_guard on public.profiles;
create trigger trg_profiles_role_guard
  before update on public.profiles
  for each row execute function private.prevent_role_escalation();

-- Auto-create profile when a new auth user signs up
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, email, full_name, avatar_url, role)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data->>'full_name', new.raw_user_meta_data->>'name', split_part(coalesce(new.email, 'Student'), '@', 1)),
    coalesce(new.raw_user_meta_data->>'avatar_url', new.raw_user_meta_data->>'picture'),
    'student'
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Vector search function (SECURITY INVOKER so RLS on note_chunks applies)
create or replace function public.match_note_chunks(
  query_embedding extensions.vector(768),
  filter_subject_id uuid,
  filter_module_number integer default null,
  match_threshold float default 0.45,
  match_count int default 6
)
returns table (
  id uuid,
  resource_id uuid,
  subject_id uuid,
  module_number integer,
  page_number integer,
  content text,
  similarity float
)
language sql
stable
security invoker
set search_path = public, extensions
as $$
  select
    nc.id,
    nc.resource_id,
    nc.subject_id,
    nc.module_number,
    nc.page_number,
    nc.content,
    1 - (nc.embedding <=> query_embedding) as similarity
  from public.note_chunks nc
  where nc.subject_id = filter_subject_id
    and (filter_module_number is null or nc.module_number = filter_module_number)
    and nc.embedding is not null
    and 1 - (nc.embedding <=> query_embedding) >= match_threshold
  order by nc.embedding <=> query_embedding asc
  limit least(match_count, 20);
$$;

-- 5. Enable Row Level Security on EVERY Table
alter table public.profiles enable row level security;
alter table public.subjects enable row level security;
alter table public.modules enable row level security;
alter table public.papers enable row level security;
alter table public.questions enable row level security;
alter table public.analyses enable row level security;
alter table public.resources enable row level security;
alter table public.note_chunks enable row level security;
alter table public.figures enable row level security;
alter table public.chats enable row level security;
alter table public.messages enable row level security;
alter table public.study_tasks enable row level security;
alter table public.exams enable row level security;
alter table public.targets enable row level security;
alter table public.api_usage enable row level security;

-- 6. RLS Policies

-- profiles: users only see & update their own profile; role locked to 'student' on insert
drop policy if exists "profiles_select_own" on public.profiles;
create policy "profiles_select_own" on public.profiles
  for select to authenticated
  using ((select auth.uid()) = id);

drop policy if exists "profiles_insert_own" on public.profiles;
create policy "profiles_insert_own" on public.profiles
  for insert to authenticated
  with check ((select auth.uid()) = id and role = 'student');

drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own" on public.profiles
  for update to authenticated
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);

-- subjects: readable by all signed-in users; only admin writes
drop policy if exists "subjects_select_auth" on public.subjects;
create policy "subjects_select_auth" on public.subjects
  for select to authenticated
  using (true);

drop policy if exists "subjects_admin_insert" on public.subjects;
create policy "subjects_admin_insert" on public.subjects
  for insert to authenticated
  with check ((select private.is_admin()));

drop policy if exists "subjects_admin_update" on public.subjects;
create policy "subjects_admin_update" on public.subjects
  for update to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));

drop policy if exists "subjects_admin_delete" on public.subjects;
create policy "subjects_admin_delete" on public.subjects
  for delete to authenticated
  using ((select private.is_admin()));

-- modules: readable by all signed-in users; only admin writes
drop policy if exists "modules_select_auth" on public.modules;
create policy "modules_select_auth" on public.modules
  for select to authenticated
  using (true);

drop policy if exists "modules_admin_insert" on public.modules;
create policy "modules_admin_insert" on public.modules
  for insert to authenticated
  with check ((select private.is_admin()));

drop policy if exists "modules_admin_update" on public.modules;
create policy "modules_admin_update" on public.modules
  for update to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));

drop policy if exists "modules_admin_delete" on public.modules;
create policy "modules_admin_delete" on public.modules
  for delete to authenticated
  using ((select private.is_admin()));

-- papers: owner or published (and admin can publish/manage)
drop policy if exists "papers_select_own_or_published" on public.papers;
create policy "papers_select_own_or_published" on public.papers
  for select to authenticated
  using ((select auth.uid()) = user_id or is_published = true);

drop policy if exists "papers_insert_own" on public.papers;
create policy "papers_insert_own" on public.papers
  for insert to authenticated
  with check ((select auth.uid()) = user_id and (is_published = false or (select private.is_admin())));

drop policy if exists "papers_update_own" on public.papers;
create policy "papers_update_own" on public.papers
  for update to authenticated
  using ((select auth.uid()) = user_id or (select private.is_admin()))
  with check (((select auth.uid()) = user_id and is_published = false) or (select private.is_admin()));

drop policy if exists "papers_delete_own" on public.papers;
create policy "papers_delete_own" on public.papers
  for delete to authenticated
  using ((select auth.uid()) = user_id or (select private.is_admin()));

-- questions: owner or parent paper is published
drop policy if exists "questions_select_own_or_published" on public.questions;
create policy "questions_select_own_or_published" on public.questions
  for select to authenticated
  using (
    (select auth.uid()) = user_id
    or exists (
      select 1 from public.papers p
      where p.id = paper_id and p.is_published = true
    )
  );

drop policy if exists "questions_insert_own" on public.questions;
create policy "questions_insert_own" on public.questions
  for insert to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "questions_update_own" on public.questions;
create policy "questions_update_own" on public.questions
  for update to authenticated
  using ((select auth.uid()) = user_id or (select private.is_admin()))
  with check ((select auth.uid()) = user_id or (select private.is_admin()));

drop policy if exists "questions_delete_own" on public.questions;
create policy "questions_delete_own" on public.questions
  for delete to authenticated
  using ((select auth.uid()) = user_id or (select private.is_admin()));

-- analyses: owner or published; only admin can publish
drop policy if exists "analyses_select_own_or_published" on public.analyses;
create policy "analyses_select_own_or_published" on public.analyses
  for select to authenticated
  using ((select auth.uid()) = user_id or is_published = true);

drop policy if exists "analyses_insert_own" on public.analyses;
create policy "analyses_insert_own" on public.analyses
  for insert to authenticated
  with check ((select auth.uid()) = user_id and (is_published = false or (select private.is_admin())));

drop policy if exists "analyses_update_own" on public.analyses;
create policy "analyses_update_own" on public.analyses
  for update to authenticated
  using ((select auth.uid()) = user_id or (select private.is_admin()))
  with check (((select auth.uid()) = user_id and is_published = false) or (select private.is_admin()));

drop policy if exists "analyses_delete_own" on public.analyses;
create policy "analyses_delete_own" on public.analyses
  for delete to authenticated
  using ((select auth.uid()) = user_id or (select private.is_admin()));

-- resources, note_chunks, figures: readable by all signed-in users; only admin writes
drop policy if exists "resources_select_auth" on public.resources;
create policy "resources_select_auth" on public.resources
  for select to authenticated
  using (true);

drop policy if exists "resources_admin_insert" on public.resources;
create policy "resources_admin_insert" on public.resources
  for insert to authenticated
  with check ((select private.is_admin()));

drop policy if exists "resources_admin_update" on public.resources;
create policy "resources_admin_update" on public.resources
  for update to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));

drop policy if exists "resources_admin_delete" on public.resources;
create policy "resources_admin_delete" on public.resources
  for delete to authenticated
  using ((select private.is_admin()));

drop policy if exists "note_chunks_select_auth" on public.note_chunks;
create policy "note_chunks_select_auth" on public.note_chunks
  for select to authenticated
  using (true);

drop policy if exists "note_chunks_admin_write" on public.note_chunks;
create policy "note_chunks_admin_write" on public.note_chunks
  for all to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));

drop policy if exists "figures_select_auth" on public.figures;
create policy "figures_select_auth" on public.figures
  for select to authenticated
  using (true);

drop policy if exists "figures_admin_write" on public.figures;
create policy "figures_admin_write" on public.figures
  for all to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));

-- User-owned tables: chats, messages, study_tasks, exams, targets, api_usage
drop policy if exists "chats_own" on public.chats;
create policy "chats_own" on public.chats
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "messages_own" on public.messages;
create policy "messages_own" on public.messages
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "study_tasks_own" on public.study_tasks;
create policy "study_tasks_own" on public.study_tasks
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "exams_own" on public.exams;
create policy "exams_own" on public.exams
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "targets_own" on public.targets;
create policy "targets_own" on public.targets
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "api_usage_select_own" on public.api_usage;
create policy "api_usage_select_own" on public.api_usage
  for select to authenticated
  using ((select auth.uid()) = user_id or (select private.is_admin()));

drop policy if exists "api_usage_insert_own" on public.api_usage;
create policy "api_usage_insert_own" on public.api_usage
  for insert to authenticated
  with check ((select auth.uid()) = user_id);

-- 7. Grants for Data API (anon gets nothing; authenticated gets table access gated by RLS)
grant usage on schema public to authenticated;
grant select, insert, update on public.profiles to authenticated;
grant select, insert, update, delete on public.subjects to authenticated;
grant select, insert, update, delete on public.modules to authenticated;
grant select, insert, update, delete on public.papers to authenticated;
grant select, insert, update, delete on public.questions to authenticated;
grant select, insert, update, delete on public.analyses to authenticated;
grant select, insert, update, delete on public.resources to authenticated;
grant select, insert, update, delete on public.note_chunks to authenticated;
grant select, insert, update, delete on public.figures to authenticated;
grant select, insert, update, delete on public.chats to authenticated;
grant select, insert, update, delete on public.messages to authenticated;
grant select, insert, update, delete on public.study_tasks to authenticated;
grant select, insert, update, delete on public.exams to authenticated;
grant select, insert, update, delete on public.targets to authenticated;
grant select, insert on public.api_usage to authenticated;
grant execute on function public.match_note_chunks(extensions.vector, uuid, integer, float, int) to authenticated;

-- Ensure server-side service_role has full access to all tables, sequences, and functions
grant usage on schema public to service_role;
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant execute on all functions in schema public to service_role;

-- 8. Storage Buckets & Storage RLS
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('pyq-pdfs', 'pyq-pdfs', false, 20971520, array['application/pdf']),
  ('notes-pdfs', 'notes-pdfs', false, 20971520, array['application/pdf']),
  ('library-pdfs', 'library-pdfs', false, 20971520, array['application/pdf']),
  ('note-figures', 'note-figures', false, 5242880, array['image/png', 'image/jpeg', 'image/webp'])
on conflict (id) do update
set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- pyq-pdfs: students manage only their own folder (<user_id>/...)
drop policy if exists "pyq_pdfs_own_select" on storage.objects;
create policy "pyq_pdfs_own_select" on storage.objects
  for select to authenticated
  using (bucket_id = 'pyq-pdfs' and (storage.foldername(name))[1] = (select auth.uid()::text));

drop policy if exists "pyq_pdfs_own_insert" on storage.objects;
create policy "pyq_pdfs_own_insert" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'pyq-pdfs' and (storage.foldername(name))[1] = (select auth.uid()::text));

drop policy if exists "pyq_pdfs_own_update" on storage.objects;
create policy "pyq_pdfs_own_update" on storage.objects
  for update to authenticated
  using (bucket_id = 'pyq-pdfs' and (storage.foldername(name))[1] = (select auth.uid()::text))
  with check (bucket_id = 'pyq-pdfs' and (storage.foldername(name))[1] = (select auth.uid()::text));

drop policy if exists "pyq_pdfs_own_delete" on storage.objects;
create policy "pyq_pdfs_own_delete" on storage.objects
  for delete to authenticated
  using (bucket_id = 'pyq-pdfs' and (storage.foldername(name))[1] = (select auth.uid()::text));

-- notes-pdfs, library-pdfs, note-figures: all signed-in users read; only admin writes
drop policy if exists "published_buckets_select" on storage.objects;
create policy "published_buckets_select" on storage.objects
  for select to authenticated
  using (bucket_id in ('notes-pdfs', 'library-pdfs', 'note-figures'));

drop policy if exists "published_buckets_admin_insert" on storage.objects;
create policy "published_buckets_admin_insert" on storage.objects
  for insert to authenticated
  with check (bucket_id in ('notes-pdfs', 'library-pdfs', 'note-figures') and (select private.is_admin()));

drop policy if exists "published_buckets_admin_update" on storage.objects;
create policy "published_buckets_admin_update" on storage.objects
  for update to authenticated
  using (bucket_id in ('notes-pdfs', 'library-pdfs', 'note-figures') and (select private.is_admin()))
  with check (bucket_id in ('notes-pdfs', 'library-pdfs', 'note-figures') and (select private.is_admin()));

drop policy if exists "published_buckets_admin_delete" on storage.objects;
create policy "published_buckets_admin_delete" on storage.objects
  for delete to authenticated
  using (bucket_id in ('notes-pdfs', 'library-pdfs', 'note-figures') and (select private.is_admin()));

-- 9. Seed Subjects (2022 Scheme CSE - Credits left NULL until configured in Admin)
insert into public.subjects (code, name, semester, scheme, branch, credits)
values
  ('BCS401', 'Analysis and Design of Algorithms', 4, '2022', 'CSE', null),
  ('BCS501', 'Software Engineering and Project Management', 5, '2022', 'CSE', null),
  ('BCS502', 'Computer Networks', 5, '2022', 'CSE', null),
  ('BCS503', 'Theory of Computation', 5, '2022', 'CSE', null),
  ('BCS508', 'Environmental Studies and E-waste Management', 5, '2022', 'CSE', null),
  ('BCS515A', 'Computer Graphics', 5, '2022', 'CSE', null),
  ('BCS515B', 'Artificial Intelligence', 5, '2022', 'CSE', null),
  ('BCS515C', 'Unix System Programming', 5, '2022', 'CSE', null),
  ('BCS515D', 'Distributed Systems', 5, '2022', 'CSE', null),
  ('BCS586', 'Mini Project', 5, '2022', 'CSE', null),
  ('BCSL504', 'Web Technology Lab', 5, '2022', 'CSE', null),
  ('BRMK557', 'Research Methodology and IPR', 5, '2022', 'CSE', null),
  ('BAI654D', 'Introduction to Artificial Intelligence', 6, '2022', 'CSE', null),
  ('BAIL657C', 'Generative AI', 6, '2022', 'CSE', null),
  ('BCS601', 'Cloud Computing', 6, '2022', 'CSE', null),
  ('BCS602', 'Machine Learning', 6, '2022', 'CSE', null),
  ('BCS613A', 'Blockchain Technology', 6, '2022', 'CSE', null),
  ('BCS613B', 'Computer Vision', 6, '2022', 'CSE', null),
  ('BCS613C', 'Compiler Design', 6, '2022', 'CSE', null)
on conflict (code, scheme) do nothing;
