gate("organiser", async () => {
  let filter = "", room = "";
  async function load() {
    const [teams, rooms, settings, rounds] = await Promise.all([
      q(sb.from("teams").select("*, members(*), rooms(number)").order("id")),
      q(sb.from("rooms").select("*").order("number")),
      q(sb.from("settings").select("*").single()),
      q(sb.from("rounds").select("*").order("seq"))
    ]);
    const board = settings.leaderboard_published ? await q(sb.rpc("leaderboard")) : null;
    const app = $("#app");
    render(app, html`
      <div class="pagehead"><div><h1>Event desk</h1><p>Find teams, direct them to rooms and mark who has arrived.</p></div>
        <button class="btn ghost" id="refresh">Refresh</button></div>
      <div class="stats">
        <div class="stat"><span>Teams registered</span><strong>${teams.length}</strong></div>
        <div class="stat"><span>Participants</span><strong>${teams.reduce((n, t) => n + t.members.length, 0)}</strong></div>
        <div class="stat"><span>Paid teams</span><strong>${teams.filter(t => t.payment_status === "success").length}</strong></div>
        <div class="stat"><span>Checked in</span><strong>${teams.filter(t => t.checked_in_at).length}</strong></div>
      </div>
      <section class="panel">
        <div class="toolbar"><input id="search" type="search" placeholder="Search team, code, name or mobile" aria-label="Search" value="${filter}">
          <select id="roomsel" aria-label="Room"><option value="">All rooms</option>${rooms.map(r => html`<option value="${r.id}" ${String(r.id) === room ? html`selected` : ""}>Room ${r.number}</option>`)}</select>
          <button class="btn ghost" id="csv">Download list (CSV)</button></div>
        <div id="list"></div>
      </section>
      <section class="panel"><h2>Results</h2>
        ${board ? html`<div class="toolbar"><button class="btn ghost" id="lcsv">Download results (CSV)</button></div>${leaderboardTable(board, rounds)}`
                : html`<p class="empty">Results will appear here after the admin publishes them.</p>`}
      </section>`);
    $("#lcsv")?.addEventListener("click", () => downloadCSV("hackforge-results.csv", [["Rank", "Number", "Name", "Room", ...rounds.map(r => r.name), "Total"],
      ...board.map(x => [x.rank, x.code, x.team_name, x.room, ...rounds.map(r => x.rounds[r.id]), x.total])]));

    const matches = t => (!room || String(t.room_id) === room) &&
      [t.code, t.team_name, ...t.members.flatMap(m => [m.name, m.phone])].join(" ").toLowerCase().includes(filter.toLowerCase());
    const list = () => render($("#list"), teams.filter(matches).length ? html`<div class="scroll"><table>
      <thead><tr><th>Team</th><th>Members</th><th>Payment</th><th>Room</th><th>Arrival</th></tr></thead>
      <tbody>${teams.filter(matches).map(t => html`<tr>
        <td><b>${t.team_name}</b><small>${t.code}${t.domain ? ", " + t.domain : ""}</small></td>
        <td>${t.members.map(m => html`<div>${m.name} <small class="inline">${m.phone}</small></div>`)}</td>
        <td>${payBadge(t.payment_status)}</td><td>${t.rooms?.number ?? "–"}</td>
        <td><button class="btn small ${t.checked_in_at ? "" : "ghost"}" data-checkin="${t.id}" data-in="${!t.checked_in_at}">${t.checked_in_at ? "Checked in ✓" : "Check in"}</button></td>
      </tr>`)}</tbody></table></div>` : html`<p class="empty">No teams match.</p>`);
    list();
    $("#search").oninput = e => { filter = e.target.value; list(); };
    $("#roomsel").onchange = e => { room = e.target.value; list(); };
    $("#refresh").onclick = e => act(e.target, load);
    $("#csv").onclick = () => downloadCSV("hackforge-attendance.csv", [["Code", "Team", "Domain", "Member", "Mobile", "Room", "Payment", "Checked in"],
      ...teams.filter(matches).flatMap(t => t.members.map(m => [t.code, t.team_name, t.domain, m.name, m.phone, t.rooms?.number, PAY[t.payment_status][0], when(t.checked_in_at)]))]);
    $("#list").onclick = e => {
      const b = e.target.closest("[data-checkin]");
      if (b) act(b, async () => { await q(sb.rpc("set_checkin", { p_team: +b.dataset.checkin, p_in: b.dataset.in === "true" })); await load(); });
    };
  }
  await load();
});
