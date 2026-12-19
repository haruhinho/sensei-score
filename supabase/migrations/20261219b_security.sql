-- 2026-12-19 セキュリティの見直し（何度実行しても大丈夫）

-- 1) 「本人確認済み」の印は、管理者が承認した申請（status = 'approved'）がある組み合わせにしか付けられない
--    （これまでは「メール確認済みで、却下されていない」申請があれば付けられた）
create or replace function public.faculty_verified_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not exists (
    select 1 from public.faculty_claims c
    where c.professor_id = new.professor_id and c.user_id = new.user_id
      and c.email_verified_at is not null and c.status = 'approved'
  ) then
    raise exception 'no_approved_claim';
  end if;
  return new;
end $$;
drop trigger if exists faculty_verified_guard on public.faculty_verified;
create trigger faculty_verified_guard before insert or update on public.faculty_verified
  for each row execute function public.faculty_verified_guard();

-- 2) 申請が「承認」でなくなったとき・申請が消えたとき（退会を含む）は、本人確認済みの印も必ず外す
create or replace function public.faculty_claims_unverify() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'DELETE' then
    delete from public.faculty_verified where professor_id = old.professor_id and user_id = old.user_id;
    return old;
  end if;
  if old.status = 'approved' and new.status <> 'approved' then
    delete from public.faculty_verified where professor_id = old.professor_id and user_id = old.user_id;
  end if;
  return new;
end $$;
drop trigger if exists faculty_claims_unverify on public.faculty_claims;
create trigger faculty_claims_unverify after update or delete on public.faculty_claims
  for each row execute function public.faculty_claims_unverify();

-- 今ある印のうち、承認済みの申請がないものは外す
delete from public.faculty_verified v
where not exists (
  select 1 from public.faculty_claims c
  where c.professor_id = v.professor_id and c.user_id = v.user_id and c.status = 'approved' and c.email_verified_at is not null
);

-- 3) 先生の返信：承認済みの本人確認がある先生が、自分のページのレビューにだけ返信できる。
--    自分で書いたレビューには返信できない（サーバーを通らない書き込みでも、データベースで必ず止める）
create or replace function public.replies_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not exists (
    select 1 from public.faculty_verified v
    join public.faculty_claims c on c.professor_id = v.professor_id and c.user_id = v.user_id and c.status = 'approved'
    where v.professor_id = new.professor_id and v.user_id = new.user_id
  ) then
    raise exception 'not_verified_faculty';
  end if;
  if not exists (select 1 from public.reviews r where r.id = new.review_id and r.professor_id = new.professor_id) then
    raise exception 'review_mismatch';
  end if;
  if exists (select 1 from public.reviews r where r.id = new.review_id and r.user_id = new.user_id) then
    raise exception 'own_review';
  end if;
  return new;
end $$;
drop trigger if exists replies_guard on public.replies;
create trigger replies_guard before insert or update on public.replies
  for each row execute function public.replies_guard();

-- 4) 本人確認済みの先生は、自分についてのレビューを書けない（評価ガイドラインの「先生ご本人による投稿」の禁止）
create or replace function public.reviews_self_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.user_id is not null and exists (
    select 1 from public.faculty_verified v where v.professor_id = new.professor_id and v.user_id = new.user_id
  ) then
    raise exception 'self_review';
  end if;
  return new;
end $$;
drop trigger if exists reviews_self_guard on public.reviews;
create trigger reviews_self_guard before insert on public.reviews
  for each row execute function public.reviews_self_guard();

-- 5) 過去問・資料のファイル：見られるのは、公開中の過去問のファイル・自分が共有したもの・管理者だけ
--    （これまではログインしていれば、非表示にしたものも含めて、場所が分かれば見られた）
drop policy if exists exams_files_read on storage.objects;
create policy exams_files_read on storage.objects for select to authenticated using (
  bucket_id = 'exams' and (
    public.is_admin()
    or exists (
      select 1 from public.exams e
      where e.id::text = split_part(storage.objects.name, '/', 1)
        and (e.status = 'published' or e.user_id = auth.uid())
    )
  )
);
