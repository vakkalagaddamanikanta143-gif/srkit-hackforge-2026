-- STEP 1 (in the dashboard, not here): Authentication > Users > Add user > Create new user
--        Email: anithatechnologiesandservices@gmail.com
--        Password: your admin password        Tick "Auto Confirm User"
--        (If this user already exists, skip this step.)
-- STEP 2: run this file in the SQL Editor. It is safe to run more than once.
-- It also works if the user was created before the tables existed.
insert into public.profiles (id, role, status, full_name, email)
select id, 'admin', 'approved', 'V. Uma Manikanta', email
  from auth.users where lower(email) = 'anithatechnologiesandservices@gmail.com'
on conflict (id) do update set role = 'admin', status = 'approved', full_name = excluded.full_name;

-- This must return one row with role = admin:
select email, role, status from public.profiles where role = 'admin';
