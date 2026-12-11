-- 過去問・資料：種類が「その他」のときの説明
alter table public.exams add column if not exists kind_note text check (char_length(kind_note) <= 30);
drop view if exists public.exams_public;
create view public.exams_public as
select e.id, e.professor_id, e.course, e.year, e.term, e.kind, e.kind_note, e.pages, e.files, e.memo, e.created_at,
       (e.user_id is not null and e.user_id = auth.uid()) as is_mine
from public.exams e
where e.status = 'published' and auth.uid() is not null;
grant select on public.exams_public to anon, authenticated;

-- 管理者の対応の記録（非表示・削除・問題なし・表示に戻した）。管理画面の「対応済み」はここだけを見る
create table if not exists public.admin_log (
  id uuid primary key default gen_random_uuid(),
  admin_id uuid default auth.uid(),
  kind text not null check (kind in ('review','school','exam','reply','prof')),
  target_id uuid not null,
  action text not null check (action in ('hidden','deleted','kept','restored')),
  title text check (char_length(title) <= 300),
  body text check (char_length(body) <= 2000),
  n_reports int not null default 0,
  reasons text check (char_length(reasons) <= 1000),
  created_at timestamptz not null default now()
);
create index if not exists admin_log_time on public.admin_log(created_at desc);
alter table public.admin_log enable row level security;
drop policy if exists al_admin on public.admin_log;
create policy al_admin on public.admin_log for all using (public.is_admin()) with check (public.is_admin());

-- いま非表示になっているものを、記録に入れておく（初回だけ）
insert into public.admin_log (kind, target_id, action, title, body, created_at)
select 'review', r.id, 'hidden', left(coalesce(p.name, '') || '　' || r.course, 300), left(r.body, 2000), now()
from public.reviews r left join public.professors p on p.id = r.professor_id
where r.status = 'hidden' and not exists (select 1 from public.admin_log l where l.target_id = r.id);
insert into public.admin_log (kind, target_id, action, title, body, created_at)
select 'school', s.id, 'hidden', left(coalesce(u.name, ''), 300), left(coalesce(s.body, ''), 2000), now()
from public.school_ratings s left join public.universities u on u.id = s.university_id
where s.status = 'hidden' and not exists (select 1 from public.admin_log l where l.target_id = s.id);
insert into public.admin_log (kind, target_id, action, title, body, created_at)
select 'exam', e.id, 'hidden', left(coalesce(p.name, '') || '　' || e.course, 300), left(coalesce(e.memo, ''), 2000), now()
from public.exams e left join public.professors p on p.id = e.professor_id
where e.status = 'hidden' and not exists (select 1 from public.admin_log l where l.target_id = e.id);
insert into public.admin_log (kind, target_id, action, title, body, created_at)
select 'prof', p.id, 'hidden', left(coalesce(p.name, p.name_en, ''), 300), '', now()
from public.professors p
where p.status = 'hidden' and not exists (select 1 from public.admin_log l where l.target_id = p.id);
select (select count(*) from public.admin_log) as logged;
