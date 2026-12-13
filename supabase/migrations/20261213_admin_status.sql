-- 通報：理由を複数、対応状況（未対応・対応済み）は管理者が決める。対応しても通報は消さない（1つの投稿に1人1回）
alter table public.reports add column if not exists reasons text[];
alter table public.reports add column if not exists status text not null default 'open';
alter table public.reports drop constraint if exists reports_status_check;
alter table public.reports add constraint reports_status_check check (status in ('open','done'));
alter table public.reports drop constraint if exists reports_reasons_check;
alter table public.reports add constraint reports_reasons_check check (reasons is null or (cardinality(reasons) between 1 and 6 and reasons <@ array['abuse','personal','false','offtopic','copyright','other']));
alter table public.reports add column if not exists done_at timestamptz;
drop policy if exists rp_admin_upd on public.reports;
create policy rp_admin_upd on public.reports for update using (public.is_admin()) with check (public.is_admin());
-- 削除依頼：対象を複数、対応した時刻
alter table public.removal_requests add column if not exists scopes text[];
alter table public.removal_requests drop constraint if exists removal_requests_scopes_check;
alter table public.removal_requests add constraint removal_requests_scopes_check check (scopes is null or (cardinality(scopes) between 1 and 4 and scopes <@ array['page','review','exam','other']));
alter table public.removal_requests add column if not exists done_at timestamptz;
-- 本人確認：承認・却下した時刻
alter table public.faculty_claims add column if not exists decided_at timestamptz;
select 'ok' as result;
