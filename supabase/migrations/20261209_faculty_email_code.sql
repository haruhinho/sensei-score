-- 教員の本人確認：申請したメールアドレスに確認コードを送り、入力できた申請だけを承認できるようにする
-- （Supabase の SQL Editor で一度だけ実行してください。何度実行しても同じ結果になります）

-- 1) 申請に「メール確認済み」の日時を持たせる
alter table public.faculty_claims add column if not exists email_verified_at timestamptz;

-- 2) 確認コード（ハッシュだけを保存）。サーバー（サービスロール）だけが読み書きできる
create table if not exists public.faculty_email_codes (
  claim_id uuid primary key references public.faculty_claims(id) on delete cascade,
  code_hash text not null,
  expires_at timestamptz not null,
  tries int not null default 0,
  sent_at timestamptz not null default now()
);
alter table public.faculty_email_codes enable row level security;
revoke all on public.faculty_email_codes from anon, authenticated;

-- 3) コードを送った記録（送りすぎを防ぐため）。サーバーだけが使う
create table if not exists public.faculty_code_log (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  email text not null,
  sent_at timestamptz not null default now()
);
create index if not exists faculty_code_log_user on public.faculty_code_log (user_id, sent_at);
create index if not exists faculty_code_log_email on public.faculty_code_log (lower(email), sent_at);
alter table public.faculty_code_log enable row level security;
revoke all on public.faculty_code_log from anon, authenticated;

-- 4) 申請はサーバーだけが作る（画面から直接、確認していないメールアドレスで申請できないようにする）
drop policy if exists fc_insert on public.faculty_claims;

-- 5) メールが確認されていない申請は承認できない。管理者も、メールアドレスや確認の日時は書き換えられない
create or replace function public.faculty_claims_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'approved' and new.email_verified_at is null then
    raise exception 'email_not_verified';
  end if;
  if tg_op = 'UPDATE' and coalesce(auth.role(), '') = 'authenticated' and (
       new.email is distinct from old.email or new.email_verified_at is distinct from old.email_verified_at
    or new.user_id is distinct from old.user_id or new.professor_id is distinct from old.professor_id) then
    raise exception 'claim_readonly';
  end if;
  return new;
end $$;
drop trigger if exists faculty_claims_guard on public.faculty_claims;
create trigger faculty_claims_guard before insert or update on public.faculty_claims
  for each row execute function public.faculty_claims_guard();

-- 6) 「本人確認済み」の印は、メール確認済みの申請がある組み合わせにしか付けられない
create or replace function public.faculty_verified_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if coalesce(auth.role(), '') = 'authenticated' and not exists (
    select 1 from public.faculty_claims c
    where c.professor_id = new.professor_id and c.user_id = new.user_id and c.email_verified_at is not null and c.status <> 'rejected'
  ) then
    raise exception 'no_verified_claim';
  end if;
  return new;
end $$;
drop trigger if exists faculty_verified_guard on public.faculty_verified;
create trigger faculty_verified_guard before insert or update on public.faculty_verified
  for each row execute function public.faculty_verified_guard();

-- 7) 1つのメールアドレスで承認されるのは1件まで
create unique index if not exists faculty_claims_email_approved on public.faculty_claims (lower(email)) where status = 'approved';
