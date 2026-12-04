/* Shared helpers for every page */
const DOMAINS = {
  ECE: ["Embedded Systems", "VLSI", "IoT", "IoT with AI"],
  CSE: ["Generative AI", "Agentic AI", "Machine Learning", "Deep Learning"]
};
const CATEGORIES = {
  individual: { label: "Individual", fee: 250, min: 1, max: 1, who: "1 member" },
  duo:        { label: "Duo",        fee: 550, min: 2, max: 2, who: "2 members" },
  team:       { label: "Team",       fee: 1000, min: 3, max: 4, who: "3 to 4 members" }
};
const PAY = { unpaid: ["Need to pay", "bad"], review: ["Verification pending", "wait"], success: ["Payment success", "good"] };

const configured = !/YOUR-/.test(CONFIG.SUPABASE_URL + CONFIG.SUPABASE_ANON_KEY);
const sb = configured ? supabase.createClient(CONFIG.SUPABASE_URL, CONFIG.SUPABASE_ANON_KEY) : null;

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];

/* html`` escapes every value unless it is itself html`` output. This blocks script injection. */
class Safe { constructor(s) { this.s = s; } toString() { return this.s; } }
const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const val = v => v instanceof Safe ? v.s : Array.isArray(v) ? v.map(val).join("") : (v === false || v == null) ? "" : esc(v);
const html = (str, ...vals) => new Safe(str.reduce((out, s, i) => out + s + (i < vals.length ? val(vals[i]) : ""), ""));
const render = (el, content) => { el.innerHTML = val(content); };

const badge = (text, tone = "") => html`<span class="badge ${tone}">${text}</span>`;
const payBadge = s => badge(...PAY[s]);
const rupees = n => "₹" + Number(n).toLocaleString("en-IN");
const when = s => s ? new Date(s).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" }) : "";

function toast(message, isError) {
  let box = $("#toasts");
  if (!box) { box = document.createElement("div"); box.id = "toasts"; box.setAttribute("role", "status"); document.body.append(box); }
  const t = document.createElement("div");
  t.className = "toast" + (isError ? " error" : "");
  t.textContent = message;
  box.append(t);
  setTimeout(() => t.remove(), isError ? 6000 : 3000);
}

/* Supabase calls return {data, error}; this throws the error so one handler can show it. */
async function q(promise) {
  const { data, error } = await promise;
  if (error) throw new Error(error.message);
  return data;
}
async function act(button, fn, done) {
  if (button) button.disabled = true;
  try { await fn(); if (done) toast(done); }
  catch (e) { toast(e.message || "Something went wrong. Check your internet connection and try again.", true); }
  finally { if (button) button.disabled = false; }
}
const formData = form => Object.fromEntries(new FormData(form));

function downloadCSV(name, rows) {
  const cell = v => {
    let s = String(v ?? "");
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;           // stop spreadsheet formula injection
    return '"' + s.replace(/"/g, '""') + '"';
  };
  const blob = new Blob(["﻿" + rows.map(r => r.map(cell).join(",")).join("\r\n")], { type: "text/csv" });
  const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: name });
  a.click(); URL.revokeObjectURL(a.href);
}

function leaderboardTable(rows, rounds, mineId) {
  if (!rows.length) return html`<p class="empty">No scores yet. Teams appear here as soon as judges save marks.</p>`;
  return html`<div class="scroll"><table class="board-table">
    <thead><tr><th>Rank</th><th>Team</th><th>Domain</th><th>Room</th>${rounds.map(r => html`<th class="num">${r.name}</th>`)}<th class="num">Total</th></tr></thead>
    <tbody>${rows.map(x => html`<tr class="${x.team_id === mineId ? "mine" : ""} ${x.rank <= 3 ? "podium" : ""}">
      <td><b class="rank">${x.rank}</b></td><td><b>${x.team_name}</b><small>${x.code}, ${x.college}</small></td>
      <td>${x.domain}</td><td>${x.room}</td>${rounds.map(r => html`<td class="num">${x.rounds[r.id] ?? "–"}</td>`)}
      <td class="num"><b>${x.total}</b></td></tr>`)}</tbody></table></div>`;
}

/* ───── Sign in / register screen and role gate, used by all four portals ───── */
const ROLE_NAMES = { student: "Student", organiser: "Organising team", judge: "Judge", admin: "Admin" };

function shell(role, userName) {
  render($("#top"), html`
    <a class="brand" href="index.html"><span class="logos"><img src="img/srkit-logo.png" alt="SRK Institute of Technology"><img src="img/anitha-logo.png" alt="Anitha Technologies & Services"></span>
      <span><b>SRKIT Hackforge</b><small>${ROLE_NAMES[role]} portal</small></span></a>
    <nav>${userName ? html`<span class="who">${userName}</span><button class="btn ghost" id="signout">Sign out</button>`
                    : html`<a class="btn ghost" href="index.html">Back to home</a>`}</nav>`);
  $("#signout")?.addEventListener("click", async () => { await sb.auth.signOut(); location.reload(); });
}

function setupNotice() {
  render($("#app"), html`<section class="panel narrow"><h1>Connect your database</h1>
    <p>Open <code>js/config.js</code> and paste your Supabase project URL and anon key, then reload this page. The README lists each step.</p></section>`);
}

async function gate(role, onReady) {
  shell(role);
  if (!configured) return setupNotice();
  const app = $("#app");
  try {
    const { data: { session } } = await sb.auth.getSession();
    if (!session) return authScreen(role);
    const me = await q(sb.from("profiles").select("*").eq("id", session.user.id).single());
    shell(role, me.full_name || me.email);
    if (me.role !== role) return render(app, html`<section class="panel narrow"><h1>Wrong portal</h1>
      <p>You are signed in with a ${ROLE_NAMES[me.role].toLowerCase()} account.</p>
      <p><a class="btn" href="${me.role}.html">Go to the ${ROLE_NAMES[me.role].toLowerCase()} portal</a></p>
      <p class="hint">Or sign out above to use a different account.</p></section>`);
    if (me.status !== "approved") return render(app, html`<section class="panel narrow">
      <h1>${me.status === "pending" ? "Waiting for approval" : "Account not approved"}</h1>
      <p>${me.status === "pending" ? "Your account is created. The admin has to approve it before you can use this portal. Reload this page after approval."
                                   : "The admin did not approve this account. Contact the organisers if you think this is a mistake."}</p></section>`);
    await onReady(me);
  } catch (e) {
    render(app, html`<section class="panel narrow"><h1>Could not load</h1><p>${e.message}</p><p><button class="btn" onclick="location.reload()">Try again</button></p></section>`);
  }
}

function authScreen(role) {
  const canRegister = role !== "admin";
  let mode = canRegister && location.hash.startsWith("#register") ? "register" : "login";
  const intro = {
    student: "One account per team. The team leader registers, pays and checks results here.",
    organiser: "Register as an organiser. You can sign in after the admin approves your account.",
    judge: "Register with the room numbers where you will take presentations. The admin approves your account.",
    admin: "Only the event admin can sign in here."
  }[role];
  const draw = () => {
    const reg = mode === "register";
    render($("#app"), html`<section class="auth">
      <div class="auth-side"><h1>${ROLE_NAMES[role]} ${reg ? "registration" : "sign in"}</h1><p>${intro}</p></div>
      <form class="panel" id="authform">
        ${canRegister ? html`<div class="switch" role="tablist">
          <button type="button" role="tab" data-mode="login" aria-selected="${!reg}">Sign in</button>
          <button type="button" role="tab" data-mode="register" aria-selected="${reg}">Register</button></div>` : ""}
        ${reg ? html`<label>${role === "student" ? "Team leader's full name" : "Full name"}<input name="full_name" required maxlength="100" autocomplete="name"></label>
          <label>Mobile number<input name="phone" required pattern="[6-9][0-9]{9}" inputmode="numeric" title="10-digit mobile number" autocomplete="tel"></label>` : ""}
        <label>Email<input name="email" type="email" required autocomplete="email"></label>
        <label>Password<input name="password" type="password" required minlength="${reg ? 8 : 1}" autocomplete="${reg ? "new-password" : "current-password"}">
          ${reg ? html`<small>At least 8 characters</small>` : ""}</label>
        ${reg && role === "judge" ? html`<label>Room numbers you will judge<input name="rooms" required placeholder="e.g. 101, 102"><small>Separate several rooms with commas</small></label>` : ""}
        <button class="btn wide">${reg ? "Create account" : "Sign in"}</button>
        ${!reg ? html`<p class="hint">Forgot your password? Ask the organisers to reset it.</p>` : ""}
      </form></section>`);
    $$("[data-mode]").forEach(b => b.onclick = () => { mode = b.dataset.mode; draw(); });
    $("#authform").onsubmit = e => {
      e.preventDefault();
      const f = formData(e.target);
      act(e.submitter, async () => {
        if (reg) {
          const data = await q(sb.auth.signUp({ email: f.email, password: f.password,
            options: { data: { role, full_name: f.full_name, phone: f.phone, rooms: f.rooms || "" } } }));
          if (!data.session) throw new Error("Account created. Confirm it from the email sent to you, then sign in.");
        } else {
          await q(sb.auth.signInWithPassword({ email: f.email, password: f.password }));
        }
        location.hash = ""; location.reload();
      });
    };
  };
  draw();
}

/* Tabs inside a portal. views = { key: [label, renderFunction] } */
function tabs(views) {
  const app = $("#app");
  render(app, html`<div class="tabs" role="tablist">${Object.entries(views).map(([k, v]) => html`<button role="tab" data-tab="${k}">${v[0]}</button>`)}</div><div id="view"></div>`);
  const show = async key => {
    if (!views[key]) key = Object.keys(views)[0];
    history.replaceState(null, "", "#" + key);
    $$("[data-tab]").forEach(b => b.setAttribute("aria-selected", b.dataset.tab === key));
    const view = document.createElement("div");   // fresh node so old event handlers are dropped
    view.id = "view";
    $("#view").replaceWith(view);
    try { await views[key][1](view); } catch (e) { render(view, html`<p class="empty">${e.message}</p>`); }
  };
  $$("[data-tab]").forEach(b => b.onclick = () => show(b.dataset.tab));
  show(location.hash.slice(1));
  return () => show(location.hash.slice(1));     // call to refresh the open tab
}

/* Small screens show each table row as a card. Copy the column headings onto the cells for that. */
function labelTables() {
  $$("table:not(.domains)").forEach(table => {
    const heads = $$("thead th", table).map(th => th.textContent.trim());
    table.classList.add("cards");
    $$("tbody tr", table).forEach(tr => [...tr.children].forEach((cell, i) => cell.dataset.label = heads[i] || ""));
  });
}
new MutationObserver(labelTables).observe(document.body, { childList: true, subtree: true });
labelTables();
