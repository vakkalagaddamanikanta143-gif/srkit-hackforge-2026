-- Registration asks for the domain. Run this whole file once, after 03_team_numbers.sql. It deletes nothing.

create or replace function public.register_team(p jsonb) returns bigint
language plpgsql security definer set search_path = public as $$
declare
  v_id bigint; v_n int; v_cat text := p->>'category'; v_fee int; m jsonb; i int := 0;
  v_domain text := p->>'domain'; v_track text;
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

  v_track := case
    when v_domain in ('Embedded Systems','VLSI','IoT','IoT with AI') then 'ECE'
    when v_domain in ('Generative AI','Agentic AI','Machine Learning','Deep Learning') then 'CSE'
  end;
  if v_track is null then raise exception 'Choose your domain.'; end if;

  insert into teams (leader_id, category, fee, track, domain) values (auth.uid(), v_cat, v_fee, v_track, v_domain)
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

notify pgrst, 'reload schema';
