-- Registration without project details, and team numbers given by the admin.
-- Run this whole file once in Supabase > SQL Editor. It deletes nothing.

alter table public.teams add column if not exists team_no int unique check (team_no > 0);
alter table public.teams
  alter column team_name set default 'Number not assigned',
  alter column track drop not null,
  alter column domain set default '',
  alter column college set default '',
  alter column project_title set default '';

create or replace function public.register_team(p jsonb) returns bigint
language plpgsql security definer set search_path = public as $$
declare
  v_id bigint; v_n int; v_cat text := p->>'category'; v_fee int; m jsonb; i int := 0;
begin
  perform need_role('student');
  if (now() at time zone 'Asia/Kolkata')::date > (select registration_closes from settings) then
    raise exception 'Registration has closed.';
  end if;
  if exists (select 1 from teams where leader_id = auth.uid()) then
    raise exception 'This account has already registered a team.';
  end if;
  v_n := coalesce(jsonb_array_length(p->'members'), 0);
  if not coalesce((v_cat = 'individual' and v_n = 1) or (v_cat = 'duo' and v_n = 2)
       or (v_cat = 'team' and v_n between 3 and 4), false) then
    raise exception 'The number of members does not match the entry type.';
  end if;
  v_fee := case v_cat when 'individual' then 250 when 'duo' then 550 else 1000 end;

  insert into teams (leader_id, category, fee) values (auth.uid(), v_cat, v_fee)
  returning id into v_id;

  for m in select * from jsonb_array_elements(p->'members') loop
    if trim(coalesce(m->>'name','')) = '' or coalesce(m->>'phone','') !~ '^[6-9][0-9]{9}$' then
      raise exception 'Every member needs a name and a 10-digit mobile number.';
    end if;
    insert into members (team_id, name, email, phone, branch, year, roll_no, is_leader)
    values (v_id, left(trim(m->>'name'),100), left(coalesce(m->>'email',''),120), m->>'phone',
            left(coalesce(m->>'branch',''),40), left(coalesce(m->>'year',''),10),
            left(coalesce(m->>'roll_no',''),30), i = 0);
    i := i + 1;
  end loop;
  return v_id;
end $$;

-- Give the next numbers to every registered team that has none, oldest first.
create or replace function public.assign_team_numbers() returns int
language plpgsql security definer set search_path = public as $$
declare t record; v_no int; n int := 0;
begin
  perform need_role('admin');
  lock table teams in share row exclusive mode;
  select coalesce(max(team_no), 0) into v_no from teams;
  for t in select id from teams where team_no is null order by id loop
    v_no := v_no + 1;
    update teams set team_no = v_no, team_name = 'Team ' || v_no where id = t.id;
    n := n + 1;
  end loop;
  return n;
end $$;

-- Change one team's number by hand.
create or replace function public.set_team_number(p_team bigint, p_no int) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform need_role('admin');
  if p_no is null or p_no < 1 then raise exception 'Enter a team number of 1 or more.'; end if;
  update teams set team_no = p_no, team_name = 'Team ' || p_no where id = p_team;
exception when unique_violation then
  raise exception 'Another team already has number %.', p_no;
end $$;

revoke execute on function public.assign_team_numbers() from public, anon;
revoke execute on function public.set_team_number(bigint, int) from public, anon;
grant execute on function public.assign_team_numbers() to authenticated;
grant execute on function public.set_team_number(bigint, int) to authenticated;

-- Refresh the website's view of the database.
notify pgrst, 'reload schema';
