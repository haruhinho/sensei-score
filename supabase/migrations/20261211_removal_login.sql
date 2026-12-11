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
