-- Lets the admin permanently delete a student, organiser or judge account.
-- Run this whole file once in Supabase > SQL Editor. Running it deletes nothing.

create or replace function public.remove_account(p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_role text;
begin
  perform need_role('admin');
  select role into v_role from profiles where id = p_user;
  if v_role is null then raise exception 'This account no longer exists.'; end if;
  if v_role = 'admin' or p_user = auth.uid() then
    raise exception 'The admin account cannot be removed.';
  end if;
  -- Removing the login also removes the profile, team, members, room links and marks linked to it.
  delete from auth.users where id = p_user;
end $$;

revoke execute on function public.remove_account(uuid) from public, anon;
grant execute on function public.remove_account(uuid) to authenticated;
notify pgrst, 'reload schema';
