# SRKIT Hackforge 2026 portal

`site/` is the website (plain HTML, CSS, JavaScript; no build step). `supabase/` is the database.
Project: https://supabase.com/dashboard/project/sttweflrxyukgijvojal

## Setup (in this order)

0. **Replace the exposed secret key.** Project Settings > API Keys: create a new secret key and delete the old one.
   The website never uses a secret key.
1. **Database.** SQL Editor > New query > paste all of `supabase/01_schema.sql` > Run. Run it once, on a project
   without tables of the same names.
2. **Email sign-in.** Authentication > Sign In / Providers > Email: keep it enabled and turn **Confirm email OFF**.
3. **Admin account.** Authentication > Users > Add user: your admin email and a password, tick Auto Confirm User.
   Then run `supabase/02_make_admin.sql`. It must return one row with role `admin`.
   Do this before you share the website.
4. **Key.** Open `site/js/config.js`. Copy the **publishable** key (`sb_publishable_...`, use the copy button) into
   `SUPABASE_ANON_KEY`. Add your `UPI_ID` if students should see it.
5. **Publish on Vercel** (free). Either
   - upload this folder to a GitHub repository, then vercel.com > Add New > Project, set **Root Directory** to `site`,
     Framework Preset **Other**, Deploy; or
   - in a terminal: `cd site` then `npx vercel --prod`.
6. In Supabase, Authentication > URL Configuration: set **Site URL** to your Vercel address.

Why not host the pages on Supabase? Supabase serves HTML as a web page only with the Custom Domain add-on.
Database, logins and screenshot uploads all run on Supabase.

## Pages

| Page | Who | What they do |
|---|---|---|
| `index.html` | Everyone | Event details, domains, fees, countdown, QR |
| `student.html` | Team leader | Register, upload payment proof, see status, room and rank |
| `organiser.html` | Organising team (admin approval) | Search teams, check them in, download lists |
| `judge.html` | Judges (admin approval) | Score teams in their own rooms, rank and shortlist |
| `admin.html` | Admin | Approvals, payments, rooms, rounds, shortlists, leaderboard |

## Rules built in

- Only paid teams can be given a room.
- Judges see only the teams in their rooms, without phone numbers or payment details.
- Marks are chosen from the drop-down values the admin sets for each criterion (`0, 5, 10` or `0-10`).
- A round must be **opened** by the admin before judges can save marks.
- Criteria lock once any judge has scored that round.
- A judge cannot give two teams in one room the same position.
- Round score = average of judges' totals. Overall = sum of rounds. Ties share a rank.
- Students see results only after the admin presses **Publish results**.
- Registration closes at the end of 20-12-2026 (admin can change it).

## Test before opening registration

The database script has been syntax-checked only; it has not been run on a database. Do this once with test accounts:

1. Student: register a duo, upload a screenshot.
2. Admin: view the screenshot, Mark paid. Student: Refresh status shows Payment success.
3. Judge: register with room 101. Organiser: register. Admin: approve both.
4. Admin: assign the team to room 101, create a round, Open scoring.
5. Judge: save marks, position and shortlist. Admin: check Shortlists and Leaderboard, Publish results.
6. Student: room and position appear. Organiser: check the team in.
7. Check that a student account opening `admin.html` is refused.

Then delete test users (Authentication > Users; their teams are removed too) and test rounds and rooms.
To restart team codes at HF-001: `alter sequence public.team_code_seq restart;`

## Good to know

- Forgotten passwords: there is no reset email. Reset from the Supabase dashboard or SQL Editor.
- Free Supabase projects can be paused after a quiet spell. Open the dashboard in the days before the event.
- Many students registering from one college network can hit sign-up limits (Authentication > Rate Limits).
- Registrations made through the Google Form do **not** appear in this portal. To stop using the form, set
  `GOOGLE_FORM_URL: ""` in `config.js`.
