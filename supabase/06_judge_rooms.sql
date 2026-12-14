-- Judges no longer type room numbers. The admin allots rooms in Approvals.
-- Approving a judge keeps any rooms already allotted. Run once; it deletes nothing.
create or replace function public.set_account_status(p_user uuid, p_status text) returns void
language plpgsql security definer set search_path = public as $$
declare v profiles;
begin
  perform need_role('admin');
  select * into v from profiles where id = p_user;
  if v.id is null or v.role = 'admin' then raise exception 'This account cannot be changed.'; end if;
  update profiles set status = p_status where id = p_user;
  if v.role = 'judge' and p_status = 'approved' and coalesce(v.requested_rooms, '') <> '' then
    perform set_judge_rooms(p_user, v.requested_rooms);
  end if;
end $$;
notify pgrst, 'reload schema';
