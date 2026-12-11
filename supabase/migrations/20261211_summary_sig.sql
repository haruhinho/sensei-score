-- 要約：公開中のレビューの署名。署名が変わったとき（追加・削除・非表示）だけAIで作り直す
alter table public.summaries add column if not exists sig text;
-- レビューが2件未満になった先生の古い要約は消す
delete from public.summaries s
where (select count(*) from public.reviews r where r.professor_id = s.professor_id and r.status = 'published') < 2;
-- 削除依頼は、登録されている先生を選んだものだけ受け付ける
drop policy if exists rr_insert on public.removal_requests;
create policy rr_insert on public.removal_requests for insert to authenticated
  with check (user_id = auth.uid() and status = 'open' and professor_id is not null
              and exists (select 1 from public.professors p where p.id = professor_id));
select (select count(*) from public.summaries) as summaries_left;
