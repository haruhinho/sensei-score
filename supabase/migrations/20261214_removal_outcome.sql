-- 削除依頼の結果を正しく出すため、管理者の対応の記録に「どの先生の投稿か」を残す
alter table public.admin_log add column if not exists professor_id uuid;
create index if not exists admin_log_prof on public.admin_log(professor_id, created_at);
-- マイページの結果：「対応しました」はやめ、先生のページ・その先生の投稿が非表示・削除になったかで判断する
create or replace function public.my_request_outcomes()
returns table(kind text, id uuid, outcome text, professor_id uuid, course text, university_id text)
language sql security definer set search_path = public stable as $$
  select 'report', r.id,
    case
      when (r.kind = 'review' and not exists (select 1 from reviews x where x.id = r.target_id))
        or (r.kind = 'school' and not exists (select 1 from school_ratings x where x.id = r.target_id))
        or (r.kind = 'exam' and not exists (select 1 from exams x where x.id = r.target_id))
        or (r.kind = 'reply' and not exists (select 1 from replies x where x.review_id = r.target_id)) then 'deleted'
      when (r.kind = 'review' and exists (select 1 from reviews x where x.id = r.target_id and x.status = 'hidden'))
        or (r.kind = 'school' and exists (select 1 from school_ratings x where x.id = r.target_id and x.status = 'hidden'))
        or (r.kind = 'exam' and exists (select 1 from exams x where x.id = r.target_id and x.status = 'hidden')) then 'hidden'
      when r.status = 'done' then 'kept'
      else 'open' end,
    coalesce((select x.professor_id from reviews x where x.id = r.target_id), (select x.professor_id from exams x where x.id = r.target_id)),
    coalesce((select x.course from reviews x where x.id = r.target_id), (select x.course from exams x where x.id = r.target_id)),
    (select x.university_id from school_ratings x where x.id = r.target_id)
  from reports r where r.user_id = auth.uid()
  union all
  select 'removal', q.id,
    case
      when q.professor_id is null and q.status = 'done' then 'deleted'
      when exists (select 1 from professors p where p.id = q.professor_id and p.status = 'hidden') then 'hidden'
      when exists (select 1 from admin_log l where l.professor_id = q.professor_id and l.kind in ('review','exam') and l.action = 'deleted' and l.created_at >= q.created_at) then 'deleted'
      when exists (select 1 from admin_log l where l.professor_id = q.professor_id and l.kind in ('review','exam') and l.action = 'hidden' and l.created_at >= q.created_at) then 'hidden'
      when q.status = 'done' then 'kept'
      else 'open' end,
    q.professor_id, null, null
  from removal_requests q where q.user_id = auth.uid();
$$;
revoke all on function public.my_request_outcomes() from public, anon;
grant execute on function public.my_request_outcomes() to authenticated;
select 'ok' as result;
