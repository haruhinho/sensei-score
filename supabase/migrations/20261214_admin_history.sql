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
