gate("admin", async () => {
  let refresh;
  const all = () => Promise.all([
    q(sb.from("teams").select("*, members(*), rooms(number)").order("id")),
    q(sb.from("rooms").select("*").order("number")),
    q(sb.from("profiles").select("*").neq("role", "admin").order("created_at")),
    q(sb.from("judge_rooms").select("*"))
  ]);
  const rpc = (button, name, args, done) => act(button, async () => { await q(sb.rpc(name, args)); await refresh(); }, done);
  const removeAccount = (button, who, effect) => {
    if (confirm(`Permanently delete ${who}? ${effect} This cannot be undone.`))
      rpc(button, "remove_account", { p_user: button.dataset.remove }, "Account deleted");
  };
  const judgesIn = (roomId, people, links) => links.filter(l => l.room_id === roomId)
    .map(l => people.find(p => p.id === l.judge_id)).filter(p => p?.status === "approved").map(p => p.full_name).join(", ");

  /* ───── Overview ───── */
  async function overview(view) {
    const [[teams, rooms, people], settings] = await Promise.all([all(), q(sb.from("settings").select("*").single())]);
    const count = s => teams.filter(t => t.payment_status === s).length;
    const stat = (label, value, note) => html`<div class="stat"><span>${label}</span><strong>${value}</strong><small>${note}</small></div>`;
    render(view, html`<div class="stats">
        ${stat("Teams", teams.length, teams.reduce((n, t) => n + t.members.length, 0) + " participants")}
        ${stat("Payment verified", count("success"), "marked by you")}
        ${stat("To verify", teams.length - count("success"), "payment not yet marked")}
        ${stat("Without a number", teams.filter(t => !t.team_no).length, "teams")}
        ${stat("Approvals waiting", people.filter(p => p.status === "pending").length, "organisers and judges")}
        ${stat("Without a room", teams.filter(t => t.payment_status === "success" && !t.room_id).length, "paid teams")}
      </div>
      <section class="panel"><h2>Registration</h2><form id="closeform" class="toolbar">
        <label class="inline-label">Last date to register <input type="date" name="closes" value="${settings.registration_closes}" required></label>
        <button class="btn">Save date</button></form></section>`);
    $("#closeform").onsubmit = e => { e.preventDefault(); rpc(e.submitter, "update_settings", { p_closes: e.target.closes.value, p_published: settings.leaderboard_published }, "Date saved"); };
  }

  /* ───── Account approvals ───── */
  async function accounts(view) {
    const [, , people, links] = await all();
    const rooms = await q(sb.from("rooms").select("*"));
    const staff = people.filter(p => p.role !== "student").sort((a, b) => (b.status === "pending") - (a.status === "pending"));
    render(view, html`<section class="panel"><h2>Organiser and judge accounts</h2>
      ${!staff.length ? html`<p class="empty">No requests yet. Share the organiser and judge registration pages.</p>` : html`<div class="scroll"><table>
      <thead><tr><th>Person</th><th>Role</th><th>Judge's rooms (type numbers, e.g. 101, 102)</th><th>Status</th><th>Decision</th></tr></thead><tbody>
      ${staff.map(p => {
        const current = links.filter(l => l.judge_id === p.id).map(l => rooms.find(r => r.id === l.room_id)?.number).join(", ");
        return html`<tr><td><b>${p.full_name}</b><small>${p.email}, ${p.phone}</small></td><td>${ROLE_NAMES[p.role]}</td>
          <td>${p.role !== "judge" ? "–" : p.status === "approved"
              ? html`<form class="inline-form" data-rooms="${p.id}"><input name="rooms" value="${current}" aria-label="Rooms for ${p.full_name}"><button class="btn small ghost">Save</button></form>`
              : "Allot after approval"}</td>
          <td>${badge(p.status, { approved: "good", pending: "wait", rejected: "bad" }[p.status])}</td>
          <td class="actions">${p.status !== "approved" ? html`<button class="btn small" data-user="${p.id}" data-status="approved">Approve</button>` : ""}
            ${p.status !== "rejected" ? html`<button class="btn small ghost" data-user="${p.id}" data-status="rejected">${p.status === "approved" ? "Remove access" : "Reject"}</button>` : ""}
            <button class="btn small ghost" data-remove="${p.id}" data-who="${p.full_name || p.email}" data-role="${p.role}">Delete</button></td></tr>`; })}
      </tbody></table></div>`}</section>`);
    view.onclick = e => {
      const b = e.target.closest("[data-user]"), d = e.target.closest("[data-remove]");
      if (b) rpc(b, "set_account_status", { p_user: b.dataset.user, p_status: b.dataset.status }, "Account " + b.dataset.status);
      if (d) removeAccount(d, d.dataset.who, d.dataset.role === "judge" ? "Every mark this judge has given is deleted too." : "They will no longer be able to sign in.");
    };
    $$("[data-rooms]", view).forEach(f => f.onsubmit = e => { e.preventDefault(); rpc(e.submitter, "set_judge_rooms", { p_judge: f.dataset.rooms, p_rooms: f.rooms.value }, "Rooms saved"); });
  }

  /* ───── Teams and payments ───── */
  let payFilter = "", search = "";
  async function teamsView(view) {
    const [teams, , people] = await all();
    const noTeam = people.filter(p => p.role === "student" && !teams.some(t => t.leader_id === p.id));
    teams.sort((a, b) => (a.team_no ?? 1e9) - (b.team_no ?? 1e9) || a.id - b.id);
    const unnumbered = teams.filter(t => !t.team_no).length;
    render(view, html`<section class="panel"><h2>Teams and payments</h2>
      <div class="toolbar"><button class="btn" id="number" ${unnumbered ? "" : html`disabled`}>Assign team numbers (${unnumbered} waiting)</button></div>
      <div class="toolbar"><input id="search" type="search" placeholder="Search team, name or mobile" aria-label="Search" value="${search}">
        <select id="payfilter" aria-label="Payment status"><option value="">All payments</option><option value="pending" ${payFilter === "pending" ? html`selected` : ""}>Verification pending</option><option value="success" ${payFilter === "success" ? html`selected` : ""}>Payment success</option></select>
        <button class="btn ghost" id="csv">Download all (CSV)</button></div>
      <div id="list"></div></section>
      ${noTeam.length ? html`<section class="panel"><h2>Student accounts without a team (${noTeam.length})</h2>
        <div class="scroll"><table><thead><tr><th>Name</th><th>Contact</th><th>Action</th></tr></thead><tbody>
        ${noTeam.map(p => html`<tr><td><b>${p.full_name}</b></td><td>${p.phone}<small>${p.email}</small></td>
          <td class="actions"><button class="btn small ghost" data-remove="${p.id}" data-who="${p.full_name || p.email}">Delete</button></td></tr>`)}
        </tbody></table></div></section>` : ""}`);
    const list = () => {
      const rows = teams.filter(t => (!payFilter || (t.payment_status === "success") === (payFilter === "success")) &&
        [t.code, t.team_name, t.domain, ...t.members.flatMap(m => [m.name, m.phone])].join(" ").toLowerCase().includes(search.toLowerCase()));
      render($("#list"), rows.length ? html`<div class="scroll"><table>
        <thead><tr><th>Team</th><th>Team number</th><th>Members</th><th>Domain and entry</th><th>Status</th><th>Action</th></tr></thead><tbody>
        ${rows.map(t => html`<tr><td><b>${t.team_name}</b><small>${t.code}</small></td>
          <td><form class="inline-form" data-number="${t.id}"><input name="no" type="number" min="1" required value="${t.team_no ?? ""}" aria-label="Team number for ${t.code}"><button class="btn small ghost">Save</button></form></td>
          <td>${t.members.map(m => html`<div>${m.name} <small class="inline">${m.phone}</small></div>`)}</td>
          <td><b>${t.domain || "No domain"}</b><small>${CATEGORIES[t.category].label}, ${rupees(t.fee)}</small></td>
          <td>${payBadge(t.payment_status)}</td>
          <td class="actions">${t.payment_status !== "success"
              ? html`<button class="btn small" data-pay="${t.id}" data-status="success">Mark paid</button>`
              : html`<button class="btn small ghost" data-pay="${t.id}" data-status="unpaid">Undo payment</button>`}
            <button class="btn small ghost" data-remove="${t.leader_id}" data-who="${t.team_no ? t.team_name : t.code}">Delete</button></td></tr>`)}
        </tbody></table></div>` : html`<p class="empty">No teams match.</p>`);
      $$("[data-number]", view).forEach(f => f.onsubmit = e => { e.preventDefault(); rpc(e.submitter, "set_team_number", { p_team: +f.dataset.number, p_no: +f.elements.no.value }, "Team number saved"); });
    };
    list();
    $("#number").onclick = e => rpc(e.target, "assign_team_numbers", {}, "Team numbers assigned");
    $("#search").oninput = e => { search = e.target.value; list(); };
    $("#payfilter").onchange = e => { payFilter = e.target.value; list(); };
    $("#csv").onclick = () => downloadCSV("hackforge-teams.csv", [["Team number", "Registration", "Domain", "Entry", "Fee", "Payment", "Room", "Member", "Mobile", "Email", "Branch", "Year", "Roll no", "Leader"],
      ...teams.flatMap(t => t.members.map(m => [t.team_no, t.code, t.domain, t.category, t.fee, PAY[t.payment_status][0], t.rooms?.number, m.name, m.phone, m.email, m.branch, m.year, m.roll_no, m.is_leader ? "yes" : ""]))]);
    view.onclick = e => {
      const d = e.target.closest("[data-remove]");
      if (d) removeAccount(d, d.dataset.who, "The student's login, team, members and marks are all deleted.");
      const pay = e.target.closest("[data-pay]");
      if (pay) rpc(pay, "set_payment", { p_team: +pay.dataset.pay, p_status: pay.dataset.status, p_note: "" }, "Payment status updated");
    };
  }

  /* ───── Rooms ───── */
  async function roomsView(view) {
    const [teams, rooms, people, links] = await all();
    const paid = teams.filter(t => t.payment_status === "success");
    const waiting = paid.filter(t => !t.room_id);
    render(view, html`
      <section class="panel"><h2>Rooms</h2>
        <form id="roomform" class="toolbar"><label class="inline-label">Room number <input name="number" required maxlength="20"></label>
          <label class="inline-label">Team capacity <input name="capacity" type="number" min="1" value="10" required class="short"></label>
          <button class="btn">Save room</button></form>
        <p class="hint">Saving an existing room number changes its capacity.</p>
        <div class="rooms">${rooms.map(r => {
          const inside = teams.filter(t => t.room_id === r.id);
          return html`<article class="room-card"><header><strong>${r.number}</strong><span>${inside.length} / ${r.capacity} teams</span></header>
            <p class="hint">Judges: ${judgesIn(r.id, people, links) || "none yet"}</p>
            <ul>${inside.map(t => html`<li><span>${t.code} ${t.team_name}</span><button class="link" data-unassign="${t.id}">Remove</button></li>`)}</ul>
            ${!inside.length ? html`<button class="link" data-delroom="${r.id}">Delete room</button>` : ""}</article>`; })}</div>
      </section>
      <section class="panel"><h2>Paid teams waiting for a room (${waiting.length})</h2>
        ${!waiting.length ? html`<p class="empty">Every paid team has a room.</p>` : !rooms.length ? html`<p class="empty">Add a room first.</p>` : html`
          <div class="toolbar"><select id="target" aria-label="Room">${rooms.map(r => html`<option value="${r.id}">Room ${r.number} (${r.capacity - teams.filter(t => t.room_id === r.id).length} free)</option>`)}</select>
            <button class="btn" id="assign">Assign selected teams</button><button class="btn ghost" id="auto">Auto-allot all</button></div>
          <div class="scroll"><table><thead><tr><th><input type="checkbox" id="every" aria-label="Select all"></th><th>Team</th></tr></thead>
          <tbody>${waiting.map(t => html`<tr><td><input type="checkbox" class="pick" value="${t.id}" aria-label="Select ${t.team_name}"></td><td><b>${t.team_name}</b><small>${t.code}</small></td></tr>`)}</tbody></table></div>`}
      </section>`);
    $("#roomform").onsubmit = e => { e.preventDefault(); rpc(e.submitter, "save_room", { p_number: e.target.number.value, p_capacity: +e.target.capacity.value }, "Room saved"); };
    $("#every")?.addEventListener("change", e => $$(".pick", view).forEach(c => c.checked = e.target.checked));
    $("#assign")?.addEventListener("click", e => {
      const ids = $$(".pick:checked", view).map(c => +c.value);
      if (!ids.length) return toast("Tick at least one team.", true);
      rpc(e.target, "assign_room", { p_teams: ids, p_room: +$("#target").value }, "Teams assigned");
    });
    $("#auto")?.addEventListener("click", e => act(e.target, async () => {
      const n = await q(sb.rpc("auto_allot")); await refresh();
      toast(n < waiting.length ? `${n} assigned. ${waiting.length - n} still need space: add rooms or raise capacity.` : `${n} teams assigned`, n < waiting.length);
    }));
    view.onclick = e => {
      const u = e.target.closest("[data-unassign]"), d = e.target.closest("[data-delroom]");
      if (u) rpc(u, "assign_room", { p_teams: [+u.dataset.unassign], p_room: null }, "Team removed from room");
      if (d && confirm("Delete this room? Judges linked to it lose that link.")) rpc(d, "delete_room", { p_room: +d.dataset.delroom }, "Room deleted");
    };
  }

  /* ───── Rounds and marking scheme ───── */
  let editing = null;
  const parseOptions = text => {
    const out = [];
    for (const part of text.split(",").map(s => s.trim()).filter(Boolean)) {
      const range = part.match(/^(\d+)\s*-\s*(\d+)$/);
      if (range && +range[2] >= +range[1] && +range[2] - +range[1] <= 100) for (let i = +range[1]; i <= +range[2]; i++) out.push(i);
      else if (/^\d+$/.test(part)) out.push(+part);
      else throw new Error(`"${part}" is not a mark. Use numbers like 0, 5, 10 or a range like 0-10.`);
    }
    return out;
  };
  async function roundsView(view) {
    const [rounds, criteria, report] = await Promise.all([
      q(sb.from("rounds").select("*").order("seq").order("id")), q(sb.from("criteria").select("*").order("seq")), q(sb.rpc("judging_report"))]);
    const current = rounds.find(r => r.id === editing);
    const locked = current && report.some(e => e.round_id === current.id);
    const row = (c = { label: "", options: "0-10" }) => html`<div class="crit"><label>Criterion<input name="label" value="${c.label}" required placeholder="Innovation" ${locked ? html`disabled` : ""}></label>
      <label>Marks in the judge's drop-down<input name="options" value="${Array.isArray(c.options) ? c.options.join(", ") : c.options}" required placeholder="0, 5, 10 or 0-10" ${locked ? html`disabled` : ""}></label>
      ${locked ? "" : html`<button type="button" class="link" data-remove>Remove</button>`}</div>`;

    render(view, html`
      <section class="panel"><h2>Rounds</h2>
        ${!rounds.length ? html`<p class="empty">Create your first round below.</p>` : rounds.map(r => html`<div class="round-row">
          <div><b>${r.seq}. ${r.name}</b> ${badge(r.is_open ? "Open for scoring" : "Closed", r.is_open ? "good" : "")}
            <small>${criteria.filter(c => c.round_id === r.id).map(c => `${c.label} (max ${Math.max(...c.options)})`).join(", ")}</small></div>
          <div class="actions"><button class="btn small" data-open="${r.id}" data-to="${!r.is_open}">${r.is_open ? "Close scoring" : "Open scoring"}</button>
            <button class="btn small ghost" data-edit="${r.id}">Edit</button><button class="btn small ghost" data-del="${r.id}">Delete</button></div></div>`)}
      </section>
      <section class="panel"><h2>${current ? "Edit " + current.name : "New round"}</h2>
        ${locked ? html`<p class="alert">Judges have already scored this round, so the criteria are locked. You can still change the name, order and instructions.</p>` : ""}
        <form id="roundform" class="stack"><div class="grid2">
          <label>Round name<input name="name" required value="${current?.name ?? ""}" placeholder="Round 1: Idea pitch"></label>
          <label>Order<input name="seq" type="number" min="1" required value="${current?.seq ?? rounds.length + 1}"></label>
          <label class="span2">Instructions for judges<textarea name="instructions" rows="4" placeholder="What to look for, time per team, how to award marks">${current?.instructions ?? ""}</textarea></label></div>
          <div id="crits">${current ? criteria.filter(c => c.round_id === current.id).map(c => row(c)) : [row({ label: "", options: "0-10" })]}</div>
          <div class="toolbar">${locked ? "" : html`<button type="button" class="btn ghost" id="addcrit">Add criterion</button>`}
            <button class="btn">${current ? "Save changes" : "Create round"}</button>
            ${current ? html`<button type="button" class="link" id="cancel">Cancel editing</button>` : ""}</div>
        </form></section>`);

    $("#addcrit")?.addEventListener("click", () => $("#crits").insertAdjacentHTML("beforeend", val(row())));
    $("#cancel")?.addEventListener("click", () => { editing = null; refresh(); });
    $("#roundform").onsubmit = e => {
      e.preventDefault();
      const f = e.target;
      act(e.submitter, async () => {
        const crit = locked ? [] : $$(".crit", f).map(d => ({ label: $("[name=label]", d).value, options: parseOptions($("[name=options]", d).value) }));
        await q(sb.rpc("save_round", { p: { id: editing ?? "", name: f.elements.name.value, seq: f.seq.value, instructions: f.instructions.value, criteria: crit } }));
        editing = null; await refresh();
      }, "Round saved");
    };
    view.onclick = e => {
      const t = e.target;
      if (t.matches("[data-remove]")) t.closest(".crit").remove();
      if (t.dataset.open) rpc(t, "set_round_open", { p_round: +t.dataset.open, p_open: t.dataset.to === "true" }, "Round updated");
      if (t.dataset.edit) { editing = +t.dataset.edit; refresh(); }
      if (t.dataset.del && confirm("Delete this round and every mark given in it? This cannot be undone.")) { editing = null; rpc(t, "delete_round", { p_round: +t.dataset.del }, "Round deleted"); }
    };
  }

  /* ───── Judges' shortlists ───── */
  let jRound = "", jJudge = "", onlyShort = false;
  async function judgingView(view) {
    const [[teams, rooms, people, links], report, rounds] = await Promise.all([all(), q(sb.rpc("judging_report")), q(sb.from("rounds").select("*").order("seq"))]);
    const judges = people.filter(p => p.role === "judge" && p.status === "approved");
    render(view, html`
      <section class="panel"><h2>Judges, rooms and progress</h2>
        ${!judges.length ? html`<p class="empty">No approved judges yet.</p>` : html`<div class="scroll"><table><thead><tr><th>Judge</th><th>Room</th><th>Teams in the room</th>${rounds.map(r => html`<th class="num">${r.name}</th>`)}</tr></thead><tbody>
        ${judges.flatMap(j => links.filter(l => l.judge_id === j.id).map(l => {
          const inside = teams.filter(t => t.room_id === l.room_id), number = rooms.find(r => r.id === l.room_id)?.number;
          return html`<tr><td><b>${j.full_name}</b></td><td>${number}</td><td>${inside.map(t => t.code).join(", ") || "none"}</td>
            ${rounds.map(r => html`<td class="num">${report.filter(e => e.round_id === r.id && e.judge_id === j.id && inside.some(t => t.code === e.code)).length} / ${inside.length}</td>`)}</tr>`; }))}
        </tbody></table></div>`}
      </section>
      <section class="panel"><h2>Marks, positions and shortlists</h2>
        <div class="toolbar"><select id="jround" aria-label="Round"><option value="">All rounds</option>${rounds.map(r => html`<option value="${r.id}" ${String(r.id) === jRound ? html`selected` : ""}>${r.name}</option>`)}</select>
          <select id="jjudge" aria-label="Judge"><option value="">All judges</option>${judges.map(j => html`<option value="${j.id}" ${j.id === jJudge ? html`selected` : ""}>${j.full_name}</option>`)}</select>
          <label class="check"><input type="checkbox" id="jshort" ${onlyShort ? html`checked` : ""}> Shortlisted only</label>
          <button class="btn ghost" id="jcsv">Download (CSV)</button></div>
        <div id="jlist"></div></section>`);
    const rows = () => report.filter(e => (!jRound || String(e.round_id) === jRound) && (!jJudge || e.judge_id === jJudge) && (!onlyShort || e.shortlisted));
    const list = () => render($("#jlist"), rows().length ? html`<div class="scroll"><table>
      <thead><tr><th>Round</th><th>Room</th><th>Judge</th><th>Position</th><th>Team</th><th class="num">Marks</th><th>Shortlist</th><th>Remarks</th></tr></thead>
      <tbody>${rows().map(e => html`<tr><td>${e.round}</td><td>${e.room}</td><td>${e.judge}</td><td><b class="rank">${e.position ?? "–"}</b></td><td><b>${e.team_name}</b><small>${e.code}</small></td>
        <td class="num">${e.total}</td><td>${e.shortlisted ? badge("Shortlisted", "good") : "–"}</td><td>${e.remarks}</td></tr>`)}</tbody></table></div>`
      : html`<p class="empty">Nothing to show yet.</p>`);
    list();
    $("#jround").onchange = e => { jRound = e.target.value; list(); };
    $("#jjudge").onchange = e => { jJudge = e.target.value; list(); };
    $("#jshort").onchange = e => { onlyShort = e.target.checked; list(); };
    $("#jcsv").onclick = () => downloadCSV("hackforge-judging.csv", [["Round", "Room", "Judge", "Position", "Code", "Team", "Marks", "Shortlisted", "Remarks"],
      ...rows().map(e => [e.round, e.room, e.judge, e.position, e.code, e.team_name, e.total, e.shortlisted ? "yes" : "", e.remarks])]);
  }

  /* ───── Leaderboard ───── */
  async function boardView(view) {
    const [rows, rounds, settings] = await Promise.all([q(sb.rpc("leaderboard")), q(sb.from("rounds").select("*").order("seq")), q(sb.from("settings").select("*").single())]);
    const pub = settings.leaderboard_published;
    render(view, html`<section class="panel"><h2>Leaderboard</h2>
      <p>A team's round score is the average of its judges' totals. Rounds are added together.</p>
      <div class="toolbar">${badge(pub ? "Visible to students" : "Hidden from students", pub ? "good" : "wait")}
        <button class="btn" id="publish">${pub ? "Hide results" : "Publish results"}</button><button class="btn ghost" id="lcsv">Download (CSV)</button></div>
      ${leaderboardTable(rows, rounds)}</section>`);
    $("#publish").onclick = e => rpc(e.target, "update_settings", { p_closes: settings.registration_closes, p_published: !pub }, pub ? "Results hidden" : "Results published");
    $("#lcsv").onclick = () => downloadCSV("hackforge-leaderboard.csv", [["Rank", "Code", "Team", "Room", ...rounds.map(r => r.name), "Total"],
      ...rows.map(x => [x.rank, x.code, x.team_name, x.room, ...rounds.map(r => x.rounds[r.id]), x.total])]);
  }

  refresh = tabs({
    overview: ["Overview", overview], accounts: ["Approvals", accounts], teams: ["Teams and payments", teamsView],
    rooms: ["Rooms", roomsView], rounds: ["Rounds", roundsView], judging: ["Shortlists", judgingView], board: ["Leaderboard", boardView]
  });
});
