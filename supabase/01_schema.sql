-- SRKIT HACKFORGE 2026 : database, security rules and server functions
-- Run this whole file ONCE in Supabase > SQL Editor.

-- ───────────── Tables ─────────────
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  role text not null default 'student' check (role in ('student','organiser','judge','admin')),
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  full_name text not null default '',
  email text not null default '',
  phone text not null default '',
  requested_rooms text not null default '',
  created_at timestamptz not null default now()
);

create table public.rooms (
  id bigint generated always as identity primary key,
  number text not null unique,
  capacity int not null default 10 check (capacity > 0)
);

create sequence public.team_code_seq;

create table public.teams (
  id bigint generated always as identity primary key,
  code text not null unique default ('HF-' || lpad(nextval('public.team_code_seq')::text, 3, '0')),
  leader_id uuid not null unique references public.profiles(id) on delete cascade,
  team_name text not null,
  category text not null check (category in ('individual','duo','team')),
  track text not null check (track in ('ECE','CSE')),
  domain text not null,
  college text not null,
  project_title text not null,
  project_idea text not null default '',
  fee int not null,
  txn_id text,
  screenshot_path text,
  payment_status text not null default 'unpaid' check (payment_status in ('unpaid','review','success')),
  payment_note text not null default '',
  paid_at timestamptz,
  room_id bigint references public.rooms(id) on delete set null,
  checked_in_at timestamptz,
  created_at timestamptz not null default now()
);
create unique index teams_txn_unique on public.teams (upper(txn_id)) where txn_id is not null;

create table public.members (
  id bigint generated always as identity primary key,
  team_id bigint not null references public.teams(id) on delete cascade,
  name text not null,
  email text not null default '',
  phone text not null,
  branch text not null default '',
  year text not null default '',
  roll_no text not null default '',
  is_leader boolean not null default false
);

create table public.judge_rooms (
  judge_id uuid not null references public.profiles(id) on delete cascade,
  room_id bigint not null references public.rooms(id) on delete cascade,
  primary key (judge_id, room_id)
);

create table public.rounds (
  id bigint generated always as identity primary key,
  name text not null,
  seq int not null default 1,
  instructions text not null default '',
  is_open boolean not null default false
);

create table public.criteria (
  id bigint generated always as identity primary key,
  round_id bigint not null references public.rounds(id) on delete cascade,
  label text not null,
  options int[] not null check (cardinality(options) > 0),   -- marks shown in the judge's drop-down
  seq int not null default 1
);

create table public.evaluations (
  round_id bigint not null references public.rounds(id) on delete cascade,
  team_id bigint not null references public.teams(id) on delete cascade,
  judge_id uuid not null references public.profiles(id) on delete cascade,
  total int not null default 0,
  shortlisted boolean not null default false,
  position int check (position between 1 and 100),
  remarks text not null default '',
  updated_at timestamptz not null default now(),
  primary key (round_id, team_id, judge_id)
);

create table public.scores (
  round_id bigint not null,
  team_id bigint not null,
  judge_id uuid not null,
  criterion_id bigint not null references public.criteria(id) on delete cascade,
  marks int not null,
  primary key (team_id, judge_id, criterion_id),
  foreign key (round_id, team_id, judge_id)
    references public.evaluations(round_id, team_id, judge_id) on delete cascade
);

create table public.settings (
  id int primary key default 1 check (id = 1),
  registration_closes date not null default '2026-12-20',
  leaderboard_published boolean not null default false
);
insert into public.settings default values;

-- ───────────── Helpers ─────────────
create function public.my_role() returns text
language sql stable security definer set search_path = public as $$
  select role from profiles where id = auth.uid() and status = 'approved'
$$;

create function public.need_role(variadic p_roles text[]) returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if coalesce(my_role(), '') <> all (p_roles) then
    raise exception 'You do not have permission to do this.';
  end if;
end $$;

-- Create a profile for every new login. "admin" can never be chosen at sign-up.
create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare r text := coalesce(new.raw_user_meta_data->>'role', 'student');
begin
  if r not in ('student','organiser','judge') then r := 'student'; end if;
  insert into profiles (id, role, status, full_name, email, phone, requested_rooms)
  values (new.id, r, case when r = 'student' then 'approved' else 'pending' end,
          left(coalesce(new.raw_user_meta_data->>'full_name',''), 100),
          coalesce(new.email,''),
          left(coalesce(new.raw_user_meta_data->>'phone',''), 20),
          left(coalesce(new.raw_user_meta_data->>'rooms',''), 200));
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ───────────── Student actions ─────────────
create function public.register_team(p jsonb) returns bigint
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
  if not ((v_cat = 'individual' and v_n = 1) or (v_cat = 'duo' and v_n = 2)
       or (v_cat = 'team' and v_n between 3 and 4)) then
    raise exception 'The number of members does not match the entry type.';
  end if;
  v_fee := case v_cat when 'individual' then 250 when 'duo' then 550 else 1000 end;
  if not (
       (p->>'track' = 'ECE' and p->>'domain' in ('Embedded Systems','VLSI','IoT','IoT with AI'))
    or (p->>'track' = 'CSE' and p->>'domain' in ('Generative AI','Agentic AI','Machine Learning','Deep Learning'))) then
    raise exception 'Choose one domain from your track.';
  end if;
  if trim(coalesce(p->>'team_name','')) = '' or trim(coalesce(p->>'college','')) = ''
     or trim(coalesce(p->>'project_title','')) = '' then
    raise exception 'Team name, college and project title are required.';
  end if;

  insert into teams (leader_id, team_name, category, track, domain, college, project_title, project_idea, fee)
  values (auth.uid(), left(trim(p->>'team_name'),80), v_cat, p->>'track', p->>'domain',
          left(trim(p->>'college'),150), left(trim(p->>'project_title'),150),
          left(coalesce(p->>'project_idea',''),1000), v_fee)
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

create function public.submit_payment(p_txn text, p_path text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform need_role('student');
  if trim(coalesce(p_txn,'')) !~ '^[A-Za-z0-9_-]{6,40}$' then
    raise exception 'Enter the transaction ID exactly as shown in your payment app (6 to 40 letters or digits).';
  end if;
  if p_path is null or split_part(p_path,'/',1) <> auth.uid()::text then
    raise exception 'Upload your payment screenshot.';
  end if;
  update teams set txn_id = upper(trim(p_txn)), screenshot_path = p_path,
         payment_status = 'review', payment_note = ''
   where leader_id = auth.uid() and payment_status <> 'success';
  if not found then raise exception 'No unpaid team found for this account.'; end if;
exception when unique_violation then
  raise exception 'This transaction ID has already been used.';
end $$;

-- ───────────── Admin actions ─────────────
create function public.set_judge_rooms(p_judge uuid, p_rooms text) returns void
language plpgsql security definer set search_path = public as $$
declare n text; v_room bigint;
begin
  perform need_role('admin');
  delete from judge_rooms where judge_id = p_judge;
  for n in select distinct upper(trim(x)) from regexp_split_to_table(coalesce(p_rooms,''), '[,;]+') x
            where trim(x) <> '' loop
    insert into rooms (number) values (left(n,20)) on conflict (number) do nothing;
    select id into v_room from rooms where number = left(n,20);
    insert into judge_rooms values (p_judge, v_room) on conflict do nothing;
  end loop;
  update profiles set requested_rooms = coalesce(p_rooms,'') where id = p_judge;
end $$;

create function public.set_account_status(p_user uuid, p_status text) returns void
language plpgsql security definer set search_path = public as $$
declare v profiles;
begin
  perform need_role('admin');
  select * into v from profiles where id = p_user;
  if v.id is null or v.role = 'admin' then raise exception 'This account cannot be changed.'; end if;
  update profiles set status = p_status where id = p_user;
  if v.role = 'judge' and p_status = 'approved' then
    perform set_judge_rooms(p_user, v.requested_rooms);
  end if;
end $$;

create function public.set_payment(p_team bigint, p_status text, p_note text default '') returns void
language plpgsql security definer set search_path = public as $$
begin
  perform need_role('admin');
  update teams set payment_status = p_status, payment_note = coalesce(p_note,''),
         paid_at = case when p_status = 'success' then now() end,
         room_id = case when p_status = 'success' then room_id end,
         txn_id = case when p_status = 'unpaid' then null else txn_id end
   where id = p_team;
end $$;

create function public.save_room(p_number text, p_capacity int) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform need_role('admin');
  if trim(coalesce(p_number,'')) = '' then raise exception 'Enter a room number.'; end if;
  insert into rooms (number, capacity) values (upper(trim(p_number)), p_capacity)
  on conflict (number) do update set capacity = excluded.capacity;
end $$;

create function public.delete_room(p_room bigint) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform need_role('admin');
  delete from rooms where id = p_room;
end $$;

create function public.assign_room(p_teams bigint[], p_room bigint) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform need_role('admin');
  if p_room is not null then
    if exists (select 1 from teams where id = any(p_teams) and payment_status <> 'success') then
      raise exception 'Only teams with a successful payment can be given a room.';
    end if;
    if (select count(*) from teams where room_id = p_room and id <> all(p_teams)) + cardinality(p_teams)
       > (select capacity from rooms where id = p_room) then
      raise exception 'That room does not have enough space for these teams.';
    end if;
  end if;
  update teams set room_id = p_room where id = any(p_teams);
end $$;

-- Place every paid team without a room into the emptiest room that has space.
create function public.auto_allot() returns int
language plpgsql security definer set search_path = public as $$
declare t record; v_room bigint; n int := 0;
begin
  perform need_role('admin');
  for t in select id from teams where payment_status = 'success' and room_id is null order by track, domain, id loop
    select r.id into v_room from rooms r left join teams x on x.room_id = r.id
     group by r.id having count(x.id) < r.capacity order by count(x.id), r.number limit 1;
    exit when v_room is null;
    update teams set room_id = v_room where id = t.id;
    n := n + 1;
  end loop;
  return n;
end $$;

-- p = {id?, name, seq, instructions, criteria:[{label, options:[0,5,10]}]}
create function public.save_round(p jsonb) returns bigint
language plpgsql security definer set search_path = public as $$
declare v_id bigint := nullif(p->>'id','')::bigint; c jsonb; i int := 0; v_opts int[];
begin
  perform need_role('admin');
  if trim(coalesce(p->>'name','')) = '' then raise exception 'Give the round a name.'; end if;
  if v_id is null then
    insert into rounds (name, seq, instructions)
    values (trim(p->>'name'), coalesce((p->>'seq')::int,1), coalesce(p->>'instructions',''))
    returning id into v_id;
  else
    update rounds set name = trim(p->>'name'), seq = coalesce((p->>'seq')::int,1),
           instructions = coalesce(p->>'instructions','') where id = v_id;
    -- Once judges have scored, only the name, order and instructions can change.
    if exists (select 1 from evaluations where round_id = v_id) then return v_id; end if;
    delete from criteria where round_id = v_id;
  end if;
  for c in select * from jsonb_array_elements(coalesce(p->'criteria','[]'::jsonb)) loop
    select array_agg(distinct o.mark::int order by o.mark::int) into v_opts
      from jsonb_array_elements_text(c->'options') as o(mark);
    if trim(coalesce(c->>'label','')) = '' or v_opts is null or v_opts[1] < 0 then
      raise exception 'Each criterion needs a name and at least one mark option (0 or more).';
    end if;
    i := i + 1;
    insert into criteria (round_id, label, options, seq) values (v_id, trim(c->>'label'), v_opts, i);
  end loop;
  if i = 0 then raise exception 'Add at least one marking criterion.'; end if;
  return v_id;
end $$;

create function public.set_round_open(p_round bigint, p_open boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform need_role('admin');
  update rounds set is_open = p_open where id = p_round;
end $$;

create function public.delete_round(p_round bigint) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform need_role('admin');
  delete from rounds where id = p_round;
end $$;

create function public.update_settings(p_closes date, p_published boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform need_role('admin');
  update settings set registration_closes = p_closes, leaderboard_published = p_published where id = 1;
end $$;

-- ───────────── Organiser ─────────────
create function public.set_checkin(p_team bigint, p_in boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform need_role('organiser','admin');
  update teams set checked_in_at = case when p_in then now() end where id = p_team;
end $$;

-- ───────────── Judge ─────────────
-- A judge receives ONLY the teams sitting in their own rooms (no phone numbers or payment data).
create function public.judge_board() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform need_role('judge');
  return jsonb_build_object(
    'rooms', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'number', r.number) order by r.number)
               from judge_rooms j join rooms r on r.id = j.room_id where j.judge_id = auth.uid()), '[]'),
    'teams', coalesce((select jsonb_agg(jsonb_build_object(
                 'id', t.id, 'code', t.code, 'team_name', t.team_name, 'domain', t.domain, 'track', t.track,
                 'college', t.college, 'project_title', t.project_title, 'project_idea', t.project_idea,
                 'room_id', t.room_id,
                 'members', (select jsonb_agg(m.name order by m.id) from members m where m.team_id = t.id)
               ) order by t.code)
               from teams t join judge_rooms j on j.room_id = t.room_id and j.judge_id = auth.uid()), '[]'),
    'rounds', coalesce((select jsonb_agg(jsonb_build_object(
                 'id', r.id, 'name', r.name, 'instructions', r.instructions, 'is_open', r.is_open,
                 'criteria', (select jsonb_agg(jsonb_build_object('id', c.id, 'label', c.label, 'options', c.options) order by c.seq)
                              from criteria c where c.round_id = r.id)
               ) order by r.seq, r.id) from rounds r), '[]'),
    'evaluations', coalesce((select jsonb_agg(jsonb_build_object(
                 'round_id', e.round_id, 'team_id', e.team_id, 'total', e.total, 'shortlisted', e.shortlisted,
                 'position', e.position, 'remarks', e.remarks,
                 'marks', (select jsonb_object_agg(s.criterion_id, s.marks) from scores s
                           where s.round_id = e.round_id and s.team_id = e.team_id and s.judge_id = e.judge_id)))
               from evaluations e where e.judge_id = auth.uid()), '[]'));
end $$;

create function public.submit_evaluation(
  p_round bigint, p_team bigint, p_marks jsonb, p_shortlisted boolean, p_position int, p_remarks text
) returns int
language plpgsql security definer set search_path = public as $$
declare c record; v int; v_total int := 0; v_room bigint;
begin
  perform need_role('judge');
  select t.room_id into v_room from teams t
    join judge_rooms j on j.room_id = t.room_id and j.judge_id = auth.uid()
   where t.id = p_team;
  if v_room is null then raise exception 'This team is not in one of your rooms.'; end if;
  if not exists (select 1 from rounds where id = p_round and is_open) then
    raise exception 'This round is closed for scoring.';
  end if;
  if p_position is not null and exists (
       select 1 from evaluations e join teams t on t.id = e.team_id
        where e.round_id = p_round and e.judge_id = auth.uid() and e.position = p_position
          and t.room_id = v_room and e.team_id <> p_team) then
    raise exception 'You have already given position % to another team in this room.', p_position;
  end if;
  for c in select * from criteria where round_id = p_round loop
    v := (p_marks->>c.id::text)::int;
    if v is null or not (v = any(c.options)) then
      raise exception 'Choose marks for "%".', c.label;
    end if;
    v_total := v_total + v;
  end loop;

  insert into evaluations (round_id, team_id, judge_id, total, shortlisted, position, remarks)
  values (p_round, p_team, auth.uid(), v_total, coalesce(p_shortlisted,false), p_position,
          left(coalesce(p_remarks,''),500))
  on conflict (round_id, team_id, judge_id) do update
     set total = excluded.total, shortlisted = excluded.shortlisted, position = excluded.position,
         remarks = excluded.remarks, updated_at = now();

  insert into scores (round_id, team_id, judge_id, criterion_id, marks)
  select p_round, p_team, auth.uid(), cr.id, (p_marks->>cr.id::text)::int
    from criteria cr where cr.round_id = p_round
  on conflict (team_id, judge_id, criterion_id) do update set marks = excluded.marks;
  return v_total;
end $$;

-- ───────────── Leaderboard and judging reports ─────────────
-- Round score = average of the judges' totals. Overall = sum of round scores.
create function public.leaderboard() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if coalesce(my_role(),'') <> 'admin' and not (select leaderboard_published from settings) then
    return null;
  end if;
  if my_role() is null then return null; end if;
  return coalesce((
    with per_round as (
      select team_id, round_id, round(avg(total),2) as score from evaluations group by team_id, round_id
    ), totals as (
      select team_id, sum(score) as total, jsonb_object_agg(round_id, score) as rounds
        from per_round group by team_id
    ), ranked as (
      select rank() over (order by x.total desc) as rank, t.id as team_id, t.code, t.team_name,
             t.domain, t.college, r.number as room, x.total, x.rounds
        from totals x join teams t on t.id = x.team_id left join rooms r on r.id = t.room_id
    )
    select jsonb_agg(to_jsonb(ranked) order by rank, code) from ranked), '[]'::jsonb);
end $$;

create function public.judging_report() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform need_role('admin');
  return coalesce((
    select jsonb_agg(jsonb_build_object(
       'round_id', e.round_id, 'round', ro.name, 'judge', p.full_name, 'judge_id', e.judge_id,
       'room', r.number, 'code', t.code, 'team_name', t.team_name, 'total', e.total,
       'shortlisted', e.shortlisted, 'position', e.position, 'remarks', e.remarks)
       order by ro.seq, ro.id, r.number, p.full_name, e.position nulls last, e.total desc)
    from evaluations e
    join rounds ro on ro.id = e.round_id
    join teams t on t.id = e.team_id
    join profiles p on p.id = e.judge_id
    left join rooms r on r.id = t.room_id), '[]'::jsonb);
end $$;

-- What a student may know about their own results (only after admin publishes).
create function public.my_results() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_team bigint;
begin
  perform need_role('student');
  if not (select leaderboard_published from settings) then return null; end if;
  select id into v_team from teams where leader_id = auth.uid();
  return jsonb_build_object(
    'shortlisted', coalesce((select jsonb_agg(distinct ro.name) from evaluations e
        join rounds ro on ro.id = e.round_id where e.team_id = v_team and e.shortlisted), '[]'),
    'rank', (select x->'rank' from jsonb_array_elements(leaderboard()) x where (x->>'team_id')::bigint = v_team));
end $$;

-- ───────────── Security: read rules (all writes go through the functions above) ─────────────
alter table public.profiles    enable row level security;
alter table public.teams       enable row level security;
alter table public.members     enable row level security;
alter table public.rooms       enable row level security;
alter table public.judge_rooms enable row level security;
alter table public.rounds      enable row level security;
alter table public.criteria    enable row level security;
alter table public.evaluations enable row level security;
alter table public.scores      enable row level security;
alter table public.settings    enable row level security;

create policy read_profiles on public.profiles for select to authenticated
  using (id = auth.uid() or public.my_role() = 'admin');
create policy read_teams on public.teams for select to authenticated
  using (leader_id = auth.uid() or public.my_role() in ('admin','organiser'));
create policy read_members on public.members for select to authenticated
  using (public.my_role() in ('admin','organiser')
         or exists (select 1 from public.teams t where t.id = team_id and t.leader_id = auth.uid()));
create policy read_rooms on public.rooms for select to authenticated
  using (public.my_role() in ('admin','organiser','judge')
         or exists (select 1 from public.teams t where t.room_id = rooms.id and t.leader_id = auth.uid()));
create policy read_judge_rooms on public.judge_rooms for select to authenticated
  using (judge_id = auth.uid() or public.my_role() = 'admin');
create policy read_rounds on public.rounds for select to authenticated
  using (public.my_role() is not null);
create policy read_criteria on public.criteria for select to authenticated
  using (public.my_role() in ('admin','judge'));
create policy read_evaluations on public.evaluations for select to authenticated
  using (public.my_role() = 'admin');
create policy read_scores on public.scores for select to authenticated
  using (public.my_role() = 'admin');
create policy read_settings on public.settings for select to anon, authenticated using (true);

revoke all on all tables in schema public from anon, authenticated;
grant usage on schema public to anon, authenticated;
grant select on all tables in schema public to authenticated;
grant select on public.settings to anon;
revoke all on all sequences in schema public from anon, authenticated;
revoke execute on all functions in schema public from public, anon;
grant execute on all functions in schema public to authenticated;
revoke execute on function public.handle_new_user() from authenticated;

-- ───────────── Private bucket for payment screenshots ─────────────
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('payments', 'payments', false, 5242880, array['image/jpeg','image/png','image/webp'])
on conflict (id) do nothing;

create policy payments_upload on storage.objects for insert to authenticated
  with check (bucket_id = 'payments' and (storage.foldername(name))[1] = auth.uid()::text);
create policy payments_read on storage.objects for select to authenticated
  using (bucket_id = 'payments'
         and ((storage.foldername(name))[1] = auth.uid()::text or public.my_role() = 'admin'));
