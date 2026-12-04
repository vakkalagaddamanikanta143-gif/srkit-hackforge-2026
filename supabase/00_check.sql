-- READ ONLY. Changes nothing. Shows what is already in the database.
with want_tables(n) as (values ('profiles'),('rooms'),('teams'),('members'),('judge_rooms'),('rounds'),('criteria'),('evaluations'),('scores'),('settings')),
want_funcs(n) as (values ('my_role'),('need_role'),('handle_new_user'),('register_team'),('submit_payment'),('set_judge_rooms'),('set_account_status'),
  ('set_payment'),('save_room'),('delete_room'),('assign_room'),('auto_allot'),('save_round'),('set_round_open'),('delete_round'),('update_settings'),
  ('set_checkin'),('judge_board'),('submit_evaluation'),('leaderboard'),('judging_report'),('my_results'))
select 1 as no, 'Tables found (need 10)' as item,
       (select count(*)::text from want_tables w where to_regclass('public.' || w.n) is not null) as result
union all select 2, 'Functions found (need 22)',
       (select count(distinct p.proname)::text from pg_proc p join want_funcs w on w.n = p.proname where p.pronamespace = 'public'::regnamespace)
union all select 3, 'Sign-up trigger (need 1)',
       (select count(*)::text from pg_trigger where tgname = 'on_auth_user_created' and tgrelid = 'auth.users'::regclass)
union all select 4, 'Payments bucket (need 1)', (select count(*)::text from storage.buckets where id = 'payments')
union all select 5, 'Screenshot policies (need 2)',
       (select count(*)::text from pg_policies where schemaname = 'storage' and policyname in ('payments_upload','payments_read'))
union all select 6, 'Columns of profiles',
       (select string_agg(column_name::text, ', ' order by ordinal_position) from information_schema.columns where table_schema = 'public' and table_name = 'profiles')
union all
select 7, 'Rows in ' || tablename,
       (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from public.%I', tablename), false, true, '')))[1]::text
  from pg_tables where schemaname = 'public'
order by no, item;
