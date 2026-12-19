-- 2026-12-19
-- 1) 成績を点数（0〜100）でも保存できるようにする（秀・優・良・可・不可はそのまま）
do $$
declare c record;
begin
  for c in select conname from pg_constraint
           where conrelid = 'public.reviews'::regclass and contype = 'c' and pg_get_constraintdef(oid) ilike '%grade%'
  loop
    execute format('alter table public.reviews drop constraint %I', c.conname);
  end loop;
end $$;
alter table public.reviews add constraint reviews_grade_check
  check (grade is null or grade in ('秀','優','良','可','不可') or grade ~ '^(100|[1-9]?[0-9])$');

-- 2) 気になる先生の保存（マイページの「保存した先生」）。本人だけが見られ、追加・削除できる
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
