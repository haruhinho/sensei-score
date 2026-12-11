-- 削除依頼：立場に「学生」、対象に「その他」と、その説明を追加
alter table public.removal_requests drop constraint if exists removal_requests_role_check;
alter table public.removal_requests add constraint removal_requests_role_check check (role in ('self','staff','student','other'));
alter table public.removal_requests drop constraint if exists removal_requests_scope_check;
alter table public.removal_requests add constraint removal_requests_scope_check check (scope in ('page','review','exam','other'));
alter table public.removal_requests add column if not exists scope_note text check (char_length(scope_note) <= 300);

-- 過去問・資料：写真以外のファイル（PDF・Word・PowerPoint・Excel）の情報を持たせる
alter table public.exams add column if not exists files jsonb;
drop view if exists public.exams_public;
create view public.exams_public as
select e.id, e.professor_id, e.course, e.year, e.term, e.kind, e.pages, e.files, e.memo, e.created_at,
       (e.user_id is not null and e.user_id = auth.uid()) as is_mine
from public.exams e
where e.status = 'published' and auth.uid() is not null;
grant select on public.exams_public to anon, authenticated;
