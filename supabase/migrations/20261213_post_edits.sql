-- 投稿の編集：「編集済み」の印と、編集前の内容（管理者だけが見られる）
alter table public.reviews add column if not exists edited_at timestamptz;
alter table public.exams add column if not exists edited_at timestamptz;
create table if not exists public.post_edits (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('review','exam')),
  target_id uuid not null,
  user_id uuid,
  before jsonb not null,
  created_at timestamptz not null default now()
);
create index if not exists post_edits_target on public.post_edits(target_id, created_at desc);
alter table public.post_edits enable row level security;
drop policy if exists pe_admin on public.post_edits;
create policy pe_admin on public.post_edits for select using (public.is_admin());
create or replace view public.reviews_public as
select r.id, r.professor_id, r.course, r.quality, r.difficulty, r.would_take_again, r.attendance_required,
       r.grade, r.body, r.created_at, (r.user_id is not null and r.user_id = auth.uid()) as is_mine, r.edited_at
from public.reviews r
where r.status = 'published';
create or replace view public.exams_public as
select e.id, e.professor_id, e.course, e.year, e.term, e.kind, e.kind_note, e.pages, e.files, e.memo, e.created_at,
       (e.user_id is not null and e.user_id = auth.uid()) as is_mine, e.edited_at
from public.exams e
where e.status = 'published' and auth.uid() is not null;
select 'ok' as result;
