-- WARNING: PERMANENTLY DELETES the tables below and everything in them.
-- Use only if 00_check.sql shows an incomplete or different setup AND you do not need that data.
-- After this, run 01_schema.sql and then 02_make_admin.sql.
drop trigger if exists on_auth_user_created on auth.users;
drop policy if exists payments_upload on storage.objects;
drop policy if exists payments_read on storage.objects;

drop table if exists public.scores, public.evaluations, public.criteria, public.rounds, public.judge_rooms,
                     public.members, public.teams, public.rooms, public.settings, public.profiles cascade;
drop sequence if exists public.team_code_seq;

do $$
declare f record;
begin
  for f in select oid::regprocedure as sig from pg_proc
            where pronamespace = 'public'::regnamespace and proname in
            ('my_role','need_role','handle_new_user','register_team','submit_payment','set_judge_rooms','set_account_status',
             'set_payment','save_room','delete_room','assign_room','auto_allot','save_round','set_round_open','delete_round',
             'update_settings','set_checkin','judge_board','submit_evaluation','leaderboard','judging_report','my_results')
  loop
    execute 'drop function ' || f.sig || ' cascade';
  end loop;
end $$;
