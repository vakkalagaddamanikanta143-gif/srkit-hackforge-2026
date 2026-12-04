gate("judge", async () => {
  const app = $("#app");
  let data, roundId, roomId;

  async function load() {
    data = await q(sb.rpc("judge_board"));
    if (!data.rooms.some(r => r.id === roomId)) roomId = data.rooms[0]?.id;
    if (!data.rounds.some(r => r.id === roundId)) roundId = (data.rounds.find(r => r.is_open) ?? data.rounds[0])?.id;
    draw();
  }
  const evalFor = teamId => data.evaluations.find(e => e.round_id === roundId && e.team_id === teamId);

  function draw() {
    const round = data.rounds.find(r => r.id === roundId);
    const teams = data.teams.filter(t => t.room_id === roomId);
    const scored = teams.filter(t => evalFor(t.id));
    if (!data.rooms.length) return render(app, html`<section class="panel narrow"><h1>No room yet</h1><p>The admin has not linked a room to your account.</p></section>`);

    render(app, html`
      <div class="pagehead"><div><h1>Judging</h1><p>${scored.length} of ${teams.length} teams scored in this room.</p></div>
        <button class="btn ghost" id="refresh">Refresh</button></div>
      <div class="toolbar">
        <div class="switch">${data.rooms.map(r => html`<button data-room="${r.id}" aria-selected="${r.id === roomId}">Room ${r.number}</button>`)}</div>
        ${data.rounds.length ? html`<label class="inline-label">Round <select id="roundsel">${data.rounds.map(r => html`<option value="${r.id}" ${r.id === roundId ? html`selected` : ""}>${r.name}${r.is_open ? "" : " (closed)"}</option>`)}</select></label>` : ""}
      </div>
      ${!round ? html`<p class="empty">The admin has not created a round yet.</p>` : html`
        <section class="panel instructions"><h2>${round.name}: instructions</h2><p class="pre">${round.instructions || "No instructions added."}</p>
          ${round.is_open ? "" : html`<p class="alert">This round is closed. Marks are read-only.</p>`}</section>
        ${!teams.length ? html`<p class="empty">No teams are assigned to this room yet.</p>` : teams.map(t => card(t, round, teams.length))}
        ${scored.length ? html`<section class="panel"><h2>Your leaderboard for this room</h2>
          <div class="scroll"><table><thead><tr><th>Your position</th><th>Team</th><th class="num">Your marks</th><th>Shortlist</th></tr></thead><tbody>
          ${scored.map(t => [t, evalFor(t.id)]).sort((a, b) => (a[1].position ?? 999) - (b[1].position ?? 999) || b[1].total - a[1].total)
            .map(([t, e]) => html`<tr><td><b class="rank">${e.position ?? "–"}</b></td><td><b>${t.team_name}</b><small>${t.code}</small></td><td class="num">${e.total}</td><td>${e.shortlisted ? badge("Shortlisted", "good") : "–"}</td></tr>`)}
          </tbody></table></div></section>` : ""}`}`);

    $("#refresh").onclick = e => act(e.target, load);
    $$("[data-room]").forEach(b => b.onclick = () => { roomId = +b.dataset.room; draw(); });
    $("#roundsel")?.addEventListener("change", e => { roundId = +e.target.value; draw(); });
    $$("form.score").forEach(form => {
      const total = () => $(".total b", form).textContent = $$("[data-criterion]", form).reduce((n, s) => n + (+s.value || 0), 0);
      form.onchange = total;
      form.onsubmit = e => {
        e.preventDefault();
        const teamId = +form.dataset.team;
        const marks = Object.fromEntries($$("[data-criterion]", form).map(s => [s.dataset.criterion, +s.value]));
        act(e.submitter, async () => {
          await q(sb.rpc("submit_evaluation", { p_round: roundId, p_team: teamId, p_marks: marks,
            p_shortlisted: form.shortlisted.checked, p_position: form.position.value ? +form.position.value : null,
            p_remarks: form.remarks.value }));
          // Keep what the judge has typed on other cards: redraw only after remembering it.
          const drafts = $$("form.score").filter(f => f !== form && f.dataset.dirty).map(f => [f.dataset.team, [...f.elements].map(x => x.type === "checkbox" ? x.checked : x.value)]);
          await load();
          for (const [id, values] of drafts) {
            const f = $(`form.score[data-team="${id}"]`);
            if (!f) continue;
            [...f.elements].forEach((x, i) => x.type === "checkbox" ? x.checked = values[i] : x.tagName !== "BUTTON" && (x.value = values[i]));
            f.dataset.dirty = 1; f.closest("details").open = true; f.dispatchEvent(new Event("change"));
          }
        }, "Marks saved");
      };
      form.addEventListener("input", () => form.dataset.dirty = 1);
    });
  }

  function card(t, round, count) {
    const e = evalFor(t.id);
    const max = round.criteria.reduce((n, c) => n + Math.max(...c.options), 0);
    return html`<details class="panel team-card"><summary>
        <span><b>${t.team_name}</b><small>${t.code}, ${t.domain}</small></span>
        ${e ? badge(`${e.total} / ${max}`, "good") : badge("Not scored", "wait")}</summary>
      <p><b>${t.project_title}</b></p><p>${t.project_idea}</p>
      <p class="hint">${t.members.join(", ")} (${t.college})</p>
      <form class="score" data-team="${t.id}"><fieldset ${round.is_open ? "" : html`disabled`}>
        <div class="grid2">${round.criteria.map(c => html`<label>${c.label}<select data-criterion="${c.id}" required><option value="">Choose marks</option>
          ${c.options.map(o => html`<option value="${o}" ${e?.marks?.[c.id] === o ? html`selected` : ""}>${o} of ${Math.max(...c.options)}</option>`)}</select></label>`)}
          <label>Leaderboard position in this room<select name="position"><option value="">Not ranked</option>
            ${Array.from({ length: Math.max(count, e?.position ?? 0) }, (_, i) => html`<option value="${i + 1}" ${e?.position === i + 1 ? html`selected` : ""}>${i + 1}</option>`)}</select></label>
          <label>Remarks<input name="remarks" maxlength="500" value="${e?.remarks ?? ""}"></label></div>
        <label class="check"><input type="checkbox" name="shortlisted" ${e?.shortlisted ? html`checked` : ""}> Shortlist this team</label>
        <div class="score-foot"><span class="total">Total <b>${e?.total ?? 0}</b> / ${max}</span><button class="btn">Save marks</button></div>
      </fieldset></form></details>`;
  }
  await load();
});
