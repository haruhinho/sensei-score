-- =====================================================================
--  Sensei 評価 / Sensei Score  データベース定義
--  Supabase の「SQL Editor」に全文を貼り付けて「Run」を押してください。
--  何度実行しても壊れないように書いてあります（初回は1回でOK）。
-- =====================================================================

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------
-- 管理者
-- ---------------------------------------------------------------------
create table if not exists public.admins (
  user_id uuid primary key references auth.users(id) on delete cascade
);
alter table public.admins enable row level security;

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.admins where user_id = auth.uid());
$$;
grant execute on function public.is_admin() to anon, authenticated;

drop policy if exists admins_self on public.admins;
create policy admins_self on public.admins for select using (user_id = auth.uid());

-- ---------------------------------------------------------------------
-- 利用規約への同意
-- ---------------------------------------------------------------------
create table if not exists public.consents (
  user_id uuid primary key references auth.users(id) on delete cascade,
  terms_version text not null,
  agreed_at timestamptz not null default now()
);
alter table public.consents enable row level security;
drop policy if exists consents_own on public.consents;
create policy consents_own on public.consents for all
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- ---------------------------------------------------------------------
-- 大学
--   id：文部科学省の学校コード（例 F113110102700）。利用者が追加した大学は u_ から始まる。
-- ---------------------------------------------------------------------
create table if not exists public.universities (
  id text primary key,
  name text not null,
  name_en text,
  kana text,
  pref text not null,
  status text not null default 'active' check (status in ('active','hidden')),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
alter table public.universities enable row level security;
drop policy if exists uni_read on public.universities;
drop policy if exists uni_insert on public.universities;
drop policy if exists uni_admin on public.universities;
create policy uni_read on public.universities for select using (status = 'active' or public.is_admin());
create policy uni_insert on public.universities for insert to authenticated
  with check (created_by = auth.uid() and status = 'active' and id like 'u\_%');
create policy uni_admin on public.universities for all using (public.is_admin()) with check (public.is_admin());

-- ---------------------------------------------------------------------
-- 先生
-- ---------------------------------------------------------------------
create table if not exists public.professors (
  id uuid primary key default gen_random_uuid(),
  university_id text not null references public.universities(id) on delete cascade,
  name text,
  name_en text,
  kana text,
  dept text not null check (char_length(dept) between 1 and 60),
  status text not null default 'active' check (status in ('active','hidden')),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  check (coalesce(name,'') <> '' or coalesce(name_en,'') <> '')
);
create index if not exists professors_uni_idx on public.professors(university_id);
alter table public.professors enable row level security;
alter table public.professors add column if not exists dept_en text;
alter table public.professors drop constraint if exists professors_name_en_required;
alter table public.professors add constraint professors_name_en_required check (name_en is not null and btrim(name_en) <> '');
drop policy if exists prof_read on public.professors;
drop policy if exists prof_insert on public.professors;
drop policy if exists prof_admin on public.professors;
create policy prof_read on public.professors for select using (status = 'active' or public.is_admin());
create policy prof_insert on public.professors for insert to authenticated
  with check (created_by = auth.uid() and status = 'active');
create policy prof_admin on public.professors for all using (public.is_admin()) with check (public.is_admin());

-- ---------------------------------------------------------------------
-- 先生のレビュー
--   書き込みはサーバー（AIチェック後）だけが行う。退会しても投稿を残せるよう user_id は null 可。
-- ---------------------------------------------------------------------
create table if not exists public.reviews (
  id uuid primary key default gen_random_uuid(),
  professor_id uuid not null references public.professors(id) on delete cascade,
  user_id uuid references auth.users(id) on delete set null,
  course text not null check (char_length(course) between 1 and 60),
  quality smallint not null check (quality between 1 and 5),
  difficulty smallint not null check (difficulty between 1 and 5),
  would_take_again boolean,
  attendance_required boolean,
  grade text check (grade is null or grade in ('秀','優','良','可','不可') or grade ~ '^(100|[1-9]?[0-9])$'),  -- 点数（0〜100）も可（2026-12-19）
  body text check (body is null or char_length(body) between 1 and 350),
  ai_checked boolean not null default false,
  status text not null default 'published' check (status in ('published','hidden')),
  created_at timestamptz not null default now()
);
create index if not exists reviews_prof_idx on public.reviews(professor_id);
drop index if exists public.reviews_one_per_course;
create unique index if not exists reviews_one_per_prof on public.reviews(user_id, professor_id) where user_id is not null;
alter table public.reviews enable row level security;
drop policy if exists rev_own_read on public.reviews;
drop policy if exists rev_own_delete on public.reviews;
drop policy if exists rev_admin on public.reviews;
create policy rev_own_read on public.reviews for select using (user_id = auth.uid() or public.is_admin());
create policy rev_own_delete on public.reviews for delete using (user_id = auth.uid() or public.is_admin());
create policy rev_admin on public.reviews for update using (public.is_admin()) with check (public.is_admin());

-- ---------------------------------------------------------------------
-- 先生からの返信（本人確認済みの先生だけ。書き込みはサーバー）
-- ---------------------------------------------------------------------
create table if not exists public.faculty_verified (
  professor_id uuid primary key references public.professors(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  verified_at timestamptz not null default now()
);
alter table public.faculty_verified enable row level security;
drop policy if exists fv_read on public.faculty_verified;
drop policy if exists fv_admin on public.faculty_verified;
create policy fv_read on public.faculty_verified for select using (user_id = auth.uid() or public.is_admin());
create policy fv_admin on public.faculty_verified for all using (public.is_admin()) with check (public.is_admin());

create table if not exists public.replies (
  review_id uuid primary key references public.reviews(id) on delete cascade,
  professor_id uuid not null references public.professors(id) on delete cascade,
  user_id uuid references auth.users(id) on delete cascade,
  body text not null check (char_length(body) between 10 and 300),
  created_at timestamptz not null default now()
);
alter table public.replies enable row level security;
drop policy if exists rep_own on public.replies;
drop policy if exists rep_own_delete on public.replies;
create policy rep_own on public.replies for select using (user_id = auth.uid() or public.is_admin());
create policy rep_own_delete on public.replies for delete using (user_id = auth.uid() or public.is_admin());

create table if not exists public.faculty_claims (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  university_id text not null references public.universities(id) on delete cascade,
  professor_id uuid not null references public.professors(id) on delete cascade,
  email text not null check (char_length(email) <= 120),
  title text check (char_length(title) <= 40),
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  created_at timestamptz not null default now()
);
alter table public.faculty_claims enable row level security;
drop policy if exists fc_insert on public.faculty_claims;
drop policy if exists fc_read on public.faculty_claims;
drop policy if exists fc_admin on public.faculty_claims;
create policy fc_insert on public.faculty_claims for insert to authenticated
  with check (user_id = auth.uid() and status = 'pending');
create policy fc_read on public.faculty_claims for select using (user_id = auth.uid() or public.is_admin());
create policy fc_admin on public.faculty_claims for update using (public.is_admin()) with check (public.is_admin());

-- ---------------------------------------------------------------------
-- 大学の評価（10項目）
-- ---------------------------------------------------------------------
create table if not exists public.school_ratings (
  id uuid primary key default gen_random_uuid(),
  university_id text not null references public.universities(id) on delete cascade,
  user_id uuid references auth.users(id) on delete set null,
  rep smallint not null check (rep between 1 and 5),
  loc smallint not null check (loc between 1 and 5),
  car smallint not null check (car between 1 and 5),
  fac smallint not null check (fac between 1 and 5),
  net smallint not null check (net between 1 and 5),
  food smallint not null check (food between 1 and 5),
  club smallint not null check (club between 1 and 5),
  life smallint not null check (life between 1 and 5),
  safe smallint not null check (safe between 1 and 5),
  happy smallint not null check (happy between 1 and 5),
  body text check (char_length(body) <= 200),
  ai_checked boolean not null default false,
  status text not null default 'published' check (status in ('published','hidden')),
  created_at timestamptz not null default now()
);
create index if not exists school_uni_idx on public.school_ratings(university_id);
-- 大学の評価は1つの大学につき1人1件まで（重複があれば、新しいほうを残して古いほうを消してから索引を作る）
delete from public.school_ratings a using public.school_ratings b
  where a.user_id is not null and a.user_id = b.user_id and a.university_id = b.university_id
    and (a.created_at, a.id) < (b.created_at, b.id);
create unique index if not exists school_one_per_user on public.school_ratings(user_id, university_id) where user_id is not null;
alter table public.school_ratings enable row level security;
drop policy if exists sr_own_read on public.school_ratings;
drop policy if exists sr_own_delete on public.school_ratings;
drop policy if exists sr_admin on public.school_ratings;
create policy sr_own_read on public.school_ratings for select using (user_id = auth.uid() or public.is_admin());
create policy sr_own_delete on public.school_ratings for delete using (user_id = auth.uid() or public.is_admin());
create policy sr_admin on public.school_ratings for update using (public.is_admin()) with check (public.is_admin());

-- ---------------------------------------------------------------------
-- 過去問・資料（写真は Storage の非公開バケット exams/<id>/<n>.jpg）
-- ---------------------------------------------------------------------
create table if not exists public.exams (
  id uuid primary key default gen_random_uuid(),
  professor_id uuid not null references public.professors(id) on delete cascade,
  user_id uuid references auth.users(id) on delete set null,
  course text not null check (char_length(course) between 1 and 60),
  year int not null check (year between 2000 and 2100),
  term text not null check (term in ('前期','後期','通年','集中')),
  kind text not null check (kind in ('期末試験','中間試験','小テスト','レポート課題','その他')),
  pages smallint not null check (pages between 1 and 6),
  memo text check (char_length(memo) <= 300),
  status text not null default 'published' check (status in ('published','hidden')),
  created_at timestamptz not null default now()
);
create index if not exists exams_prof_idx on public.exams(professor_id);
alter table public.exams enable row level security;
drop policy if exists ex_own_read on public.exams;
drop policy if exists ex_admin on public.exams;
create policy ex_own_read on public.exams for select using (user_id = auth.uid() or public.is_admin());
create policy ex_admin on public.exams for update using (public.is_admin()) with check (public.is_admin());

insert into storage.buckets (id, name, public) values ('exams','exams', false)
on conflict (id) do nothing;
drop policy if exists exams_files_read on storage.objects;
create policy exams_files_read on storage.objects for select to authenticated using (bucket_id = 'exams');

-- ---------------------------------------------------------------------
-- 通報・削除依頼
-- ---------------------------------------------------------------------
create table if not exists public.reports (
  id uuid primary key default gen_random_uuid(),
  user_id uuid default auth.uid() references auth.users(id) on delete set null,
  kind text not null check (kind in ('review','school','exam','reply')),
  target_id uuid not null,
  reason text not null check (reason in ('abuse','personal','false','offtopic','copyright','other')),
  note text check (char_length(note) <= 200),
  created_at timestamptz not null default now()
);
create unique index if not exists reports_once on public.reports(user_id, kind, target_id) where user_id is not null;
alter table public.reports enable row level security;
drop policy if exists rp_insert on public.reports;
drop policy if exists rp_read on public.reports;
drop policy if exists rp_admin on public.reports;
create policy rp_insert on public.reports for insert to authenticated with check (user_id = auth.uid());
create policy rp_read on public.reports for select using (user_id = auth.uid() or public.is_admin());
create policy rp_admin on public.reports for delete using (public.is_admin());

create table if not exists public.removal_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid default auth.uid() references auth.users(id) on delete set null,
  name text not null check (char_length(name) between 1 and 60),
  university text not null check (char_length(university) between 1 and 80),
  role text not null check (role in ('self','staff','other')),
  scope text not null check (scope in ('page','review','exam')),
  target text not null check (char_length(target) between 1 and 200),
  reason text not null check (char_length(reason) between 1 and 1000),
  email text not null check (char_length(email) <= 120),
  professor_id uuid references public.professors(id) on delete set null,
  status text not null default 'open' check (status in ('open','done')),
  created_at timestamptz not null default now()
);
alter table public.removal_requests enable row level security;
drop policy if exists rr_insert on public.removal_requests;
drop policy if exists rr_read on public.removal_requests;
drop policy if exists rr_admin on public.removal_requests;
-- 削除依頼はログインした人だけが送れる（20261211_removal_login.sql）
create policy rr_insert on public.removal_requests for insert to authenticated
  with check (user_id = auth.uid() and status = 'open');
create policy rr_read on public.removal_requests for select using (user_id = auth.uid() or public.is_admin());
create policy rr_admin on public.removal_requests for update using (public.is_admin()) with check (public.is_admin());

-- ---------------------------------------------------------------------
-- AI要約（サーバーが書き込む）
-- ---------------------------------------------------------------------
create table if not exists public.summaries (
  professor_id uuid not null references public.professors(id) on delete cascade,
  lang text not null check (lang in ('ja','en')),
  lines jsonb not null,
  review_count int not null,
  updated_at timestamptz not null default now(),
  primary key (professor_id, lang)
);
alter table public.summaries enable row level security;
drop policy if exists sum_read on public.summaries;
create policy sum_read on public.summaries for select using (true);

-- =====================================================================
--  公開用のビュー（投稿者が誰かは含めない。自分の投稿かどうかだけを返す）
-- =====================================================================
drop view if exists public.professor_stats;
create view public.professor_stats as
select p.id, p.university_id, p.name, p.name_en, p.kana, p.dept,
       count(r.id)::int as n,
       round(avg(r.quality)::numeric, 1) as q,
       round(avg(r.difficulty)::numeric, 1) as d,
       round(100.0 * avg(case when r.would_take_again then 1 when r.would_take_again = false then 0 end))::int as again_pct,
       exists (select 1 from public.faculty_verified v where v.professor_id = p.id) as verified,
       (p.created_by is not null and p.created_by = auth.uid()) as added_by_me,
       p.dept_en
from public.professors p
left join public.reviews r on r.professor_id = p.id and r.status = 'published'
where p.status = 'active'
group by p.id;

drop view if exists public.reviews_public;
create view public.reviews_public as
select r.id, r.professor_id, r.course, r.quality, r.difficulty, r.would_take_again, r.attendance_required,
       r.grade, r.body, r.created_at, (r.user_id is not null and r.user_id = auth.uid()) as is_mine
from public.reviews r
where r.status = 'published';

drop view if exists public.replies_public;
create view public.replies_public as
select x.review_id, x.professor_id, x.body, x.created_at, (x.user_id is not null and x.user_id = auth.uid()) as is_mine
from public.replies x
join public.faculty_verified v on v.professor_id = x.professor_id and v.user_id = x.user_id;

drop view if exists public.school_ratings_public;
create view public.school_ratings_public as
select s.id, s.university_id, s.rep, s.loc, s.car, s.fac, s.net, s.food, s.club, s.life, s.safe, s.happy,
       s.body, s.created_at, (s.user_id is not null and s.user_id = auth.uid()) as is_mine
from public.school_ratings s
where s.status = 'published';

-- 過去問はログインした人だけが読める
drop view if exists public.exams_public;
create view public.exams_public as
select e.id, e.professor_id, e.course, e.year, e.term, e.kind, e.pages, e.memo, e.created_at,
       (e.user_id is not null and e.user_id = auth.uid()) as is_mine
from public.exams e
where e.status = 'published' and auth.uid() is not null;

grant select on public.professor_stats, public.reviews_public, public.replies_public,
  public.school_ratings_public, public.exams_public to anon, authenticated;

-- =====================================================================
--  自分が追加した先生・大学の削除
-- =====================================================================
-- 自分が追加した先生を削除する。ほかの人のレビュー・資料・返信があるときは削除しない（削除依頼で対応）
create or replace function public.delete_own_professor(pid uuid)
returns text language plpgsql security definer set search_path = public as $$
declare owner uuid;
begin
  if auth.uid() is null then return 'not_signed_in'; end if;
  select created_by into owner from public.professors where id = pid;
  if not found then return 'not_found'; end if;
  if owner is distinct from auth.uid() then return 'not_owner'; end if;
  if exists (select 1 from public.reviews where professor_id = pid and user_id is distinct from auth.uid())
     or exists (select 1 from public.replies where professor_id = pid and user_id is distinct from auth.uid())
     or exists (select 1 from public.faculty_verified where professor_id = pid)
  then return 'has_others'; end if;
  if exists (select 1 from public.exams where professor_id = pid) then return 'has_exams'; end if;
  delete from public.professors where id = pid;
  return 'ok';
end $$;
revoke all on function public.delete_own_professor(uuid) from public, anon;
grant execute on function public.delete_own_professor(uuid) to authenticated;

-- 自分が追加した大学を削除する。先生やほかの人の大学評価があるときは削除しない
create or replace function public.delete_own_university(uid text)
returns text language plpgsql security definer set search_path = public as $$
declare owner uuid;
begin
  if auth.uid() is null then return 'not_signed_in'; end if;
  select created_by into owner from public.universities where id = uid;
  if not found then return 'not_found'; end if;
  if owner is distinct from auth.uid() then return 'not_owner'; end if;
  if exists (select 1 from public.professors where university_id = uid) then return 'has_profs'; end if;
  if exists (select 1 from public.school_ratings where university_id = uid and user_id is distinct from auth.uid()) then return 'has_others'; end if;
  delete from public.universities where id = uid;
  return 'ok';
end $$;
revoke all on function public.delete_own_university(text) from public, anon;
grant execute on function public.delete_own_university(text) to authenticated;

-- =====================================================================
--  大学ごとの学部一覧
-- =====================================================================
create table if not exists public.faculties (
  university_id text not null references public.universities(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 40),
  sort int not null default 0,
  primary key (university_id, name)
);
alter table public.faculties enable row level security;
drop policy if exists fac_read on public.faculties;
drop policy if exists fac_admin on public.faculties;
create policy fac_read on public.faculties for select using (true);
create policy fac_admin on public.faculties for all using (public.is_admin()) with check (public.is_admin());
grant select on public.faculties to anon, authenticated;


-- =====================================================================
--  マイページを速く開くための索引（自分が追加した先生・大学を新しい順に読む）
-- =====================================================================
create index if not exists professors_created_by_idx on public.professors(created_by, created_at desc, id) where created_by is not null;
create index if not exists universities_created_by_idx on public.universities(created_by, created_at desc, id) where created_by is not null;
create index if not exists reviews_user_idx on public.reviews(user_id) where user_id is not null;
create index if not exists exams_user_idx on public.exams(user_id) where user_id is not null;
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

-- 削除依頼はログインした人だけが送れる。連絡先は、本人のアカウントのメールアドレスを自動で入れる
drop policy if exists rr_insert on public.removal_requests;
create policy rr_insert on public.removal_requests for insert to authenticated
  with check (user_id = auth.uid() and status = 'open');

create or replace function public.removal_requests_fill() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if coalesce(auth.role(), '') = 'authenticated' then
    new.user_id := auth.uid();
    new.email := coalesce((select email from auth.users where id = auth.uid()), '');
  end if;
  return new;
end $$;
drop trigger if exists removal_requests_fill on public.removal_requests;
create trigger removal_requests_fill before insert on public.removal_requests
  for each row execute function public.removal_requests_fill();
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
-- 管理画面：対応の記録に「対応済みにした・未対応に戻した」と削除依頼を加え、通報された投稿を書いた人を残す
alter table public.admin_log drop constraint if exists admin_log_kind_check;
alter table public.admin_log add constraint admin_log_kind_check check (kind in ('review','school','exam','reply','prof','removal'));
alter table public.admin_log drop constraint if exists admin_log_action_check;
alter table public.admin_log add constraint admin_log_action_check check (action in ('hidden','deleted','kept','restored','done','reopened'));
alter table public.admin_log add column if not exists author_id uuid;
-- 管理者だけ：投稿した人のユーザー名とメールアドレス
create or replace function public.admin_user_info(ids uuid[])
returns table(id uuid, name text, email text)
language plpgsql security definer set search_path = public, auth as $$
begin
  if not public.is_admin() then raise exception 'forbidden'; end if;
  return query
    select u.id,
           coalesce(u.raw_user_meta_data->>'display_name', u.raw_user_meta_data->>'full_name', u.raw_user_meta_data->>'name', '')::text,
           u.email::text
    from auth.users u where u.id = any(ids);
end $$;
revoke all on function public.admin_user_info(uuid[]) from public, anon;
grant execute on function public.admin_user_info(uuid[]) to authenticated;
select 'ok' as result;
-- マイページ：自分の通報・削除依頼の結果（非表示になった・削除された・確認して変更なし・確認中）。本人の分だけ返す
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
      when q.status = 'done' then case when coalesce(q.scopes, array[q.scope]) <@ array['page'] then 'kept' else 'handled' end
      else 'open' end,
    q.professor_id, null, null
  from removal_requests q where q.user_id = auth.uid();
$$;
revoke all on function public.my_request_outcomes() from public, anon;
grant execute on function public.my_request_outcomes() to authenticated;
select 'ok' as result;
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

-- ===== 2026-12-19：気になる先生の保存 =====
create table if not exists public.favorites (
  user_id uuid not null references auth.users(id) on delete cascade,
  professor_id uuid not null references public.professors(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, professor_id)
);
alter table public.favorites enable row level security;
drop policy if exists favorites_select_own on public.favorites;
drop policy if exists favorites_insert_own on public.favorites;
drop policy if exists favorites_delete_own on public.favorites;
create policy favorites_select_own on public.favorites for select to authenticated using (user_id = auth.uid());
create policy favorites_insert_own on public.favorites for insert to authenticated with check (user_id = auth.uid());
create policy favorites_delete_own on public.favorites for delete to authenticated using (user_id = auth.uid());
grant select, insert, delete on public.favorites to authenticated;

-- ===== 2026-12-19：セキュリティの見直し（supabase/migrations/20261219b_security.sql と同じ） =====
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
