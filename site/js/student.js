gate("student", async me => {
  const app = $("#app");

  async function load() {
    const [team, settings, rounds] = await Promise.all([
      q(sb.from("teams").select("*, members(*), rooms(number)").eq("leader_id", me.id).maybeSingle()),
      q(sb.from("settings").select("*").single()),
      q(sb.from("rounds").select("*").order("seq"))
    ]);
    if (!team) return teamForm(settings);
    await dashboard(team, settings, rounds);
  }

  function teamForm(settings) {
    const closed = new Date() > new Date(settings.registration_closes + "T23:59:59+05:30");
    if (closed) return render(app, html`<section class="panel narrow"><h1>Registration has closed</h1><p>The last date to register has passed. Contact the organisers for help.</p></section>`);
    const preset = new URLSearchParams(location.search).get("entry");
    let category = CATEGORIES[preset] ? preset : "team", size = CATEGORIES[category].min, track = "ECE";
    const saved = {};

    const draw = () => {
      const c = CATEGORIES[category];
      render(app, html`<form id="teamform" class="stack">
        <h1>Register your entry</h1>
        <section class="panel"><h2>Entry type</h2>
          <div class="choices">${Object.entries(CATEGORIES).map(([k, v]) => html`<label class="choice"><input type="radio" name="category" value="${k}" ${k === category ? html`checked` : ""}>
            <span><b>${v.label}</b><small>${v.who}</small><em>${rupees(v.fee)}</em></span></label>`)}</div>
        </section>
        <section class="panel"><h2>Project</h2><div class="grid2">
          <label>Team name<input name="team_name" required maxlength="80"></label>
          <label>College<input name="college" required maxlength="150"></label>
          <label>Track<select name="track">${Object.keys(DOMAINS).map(t => html`<option ${t === track ? html`selected` : ""}>${t}</option>`)}</select></label>
          <label>Domain<select name="domain" required>${DOMAINS[track].map(d => html`<option>${d}</option>`)}</select></label>
          <label class="span2">Project title<input name="project_title" required maxlength="150"></label>
          <label class="span2">Your idea in a few lines<textarea name="project_idea" rows="3" maxlength="1000"></textarea></label>
        </div></section>
        <section class="panel"><h2>Members</h2><p class="hint">Certificates use these names. Type them carefully.</p>
          ${Array.from({ length: size }, (_, i) => html`<fieldset><legend>${i === 0 ? "Team leader" : "Member " + (i + 1)}</legend><div class="grid3">
            <label>Full name<input name="m${i}_name" required maxlength="100" value="${i === 0 ? me.full_name : ""}"></label>
            <label>Mobile<input name="m${i}_phone" required pattern="[6-9][0-9]{9}" inputmode="numeric" title="10-digit mobile number" value="${i === 0 ? me.phone : ""}"></label>
            <label>Email<input name="m${i}_email" type="email" value="${i === 0 ? me.email : ""}"></label>
            <label>Roll number<input name="m${i}_roll_no" maxlength="30"></label>
            <label>Branch<input name="m${i}_branch" required maxlength="40" placeholder="ECE, CSE, EVT…"></label>
            <label>Year<select name="m${i}_year"><option>I</option><option>II</option><option selected>III</option><option>IV</option></select></label>
          </div></fieldset>`)}
          ${c.max > c.min ? html`<button type="button" class="btn ghost" id="sizebtn">${size < c.max ? "Add a fourth member" : "Remove the fourth member"}</button>` : ""}
        </section>
        <button class="btn big">Register and continue to payment of ${rupees(c.fee)}</button>
      </form>`);

      const form = $("#teamform");
      for (const [k, v] of Object.entries(saved)) {
        const el = form.elements[k];
        if (el && !["category", "track"].includes(k) && (k !== "domain" || DOMAINS[track].includes(v))) el.value = v;
      }
      const redraw = () => { Object.assign(saved, formData(form)); draw(); };
      form.onchange = e => {
        if (e.target.name === "category") { category = e.target.value; size = CATEGORIES[category].min; redraw(); }
        if (e.target.name === "track") { track = e.target.value; redraw(); }
      };
      $("#sizebtn")?.addEventListener("click", () => { size = size < c.max ? size + 1 : c.min; redraw(); });
      form.onsubmit = e => {
        e.preventDefault();
        const f = formData(form);
        const members = Array.from({ length: size }, (_, i) => Object.fromEntries(
          ["name", "phone", "email", "roll_no", "branch", "year"].map(k => [k, f[`m${i}_${k}`]])));
        act(e.submitter, async () => {
          await q(sb.rpc("register_team", { p: { ...f, category, members } }));
          await load(); window.scrollTo(0, 0);
        }, "Team registered");
      };
    };
    draw();
  }

  async function dashboard(t, settings, rounds) {
    const published = settings.leaderboard_published;
    const [results, board] = published
      ? await Promise.all([q(sb.rpc("my_results")), q(sb.rpc("leaderboard"))]) : [null, null];
    const paid = t.payment_status === "success";
    const upiLink = CONFIG.UPI_ID && `upi://pay?pa=${encodeURIComponent(CONFIG.UPI_ID)}&pn=${encodeURIComponent(CONFIG.UPI_NAME)}&am=${t.fee}&cu=INR&tn=${t.code}`;
    const steps = [["Registered", true], ["Payment verified", paid], ["Room allotted", !!t.room_id], ["Results published", published]];

    render(app, html`
      <div class="pagehead"><div><h1>${t.team_name}</h1><p>${t.code}, ${CATEGORIES[t.category].label} entry, ${t.domain}</p></div>
        <button class="btn ghost" id="refresh">Refresh status</button></div>
      <ol class="progress">${steps.map(([s, done]) => html`<li class="${done ? "done" : ""}">${s}</li>`)}</ol>

      <div class="stats">
        <div class="stat"><span>Payment</span>${payBadge(t.payment_status)}<small>${rupees(t.fee)}</small></div>
        <div class="stat room"><span>Your room</span><strong>${t.rooms?.number ?? "–"}</strong><small>${t.room_id ? "Report here on 23-12-2026" : "Not allotted yet"}</small></div>
        <div class="stat"><span>Leaderboard position</span><strong>${results?.rank ?? "–"}</strong>
          <small>${!published ? "Shown after results are published" : results?.shortlisted.length ? "Shortlisted: " + results.shortlisted.join(", ") : ""}</small></div>
      </div>

      ${!paid ? html`<section class="panel"><h2>${t.payment_status === "review" ? "We are checking your payment" : "Pay " + rupees(t.fee)}</h2>
        ${t.payment_note ? html`<p class="alert">${t.payment_note}</p>` : ""}
        ${t.payment_status === "review"
          ? html`<p>Transaction ID <b>${t.txn_id}</b> was submitted. Your status changes to “Payment success” after the admin verifies it. If the ID is wrong, submit again below.</p>`
          : CONFIG.UPI_ID
            ? html`<p>Pay to UPI ID <b>${CONFIG.UPI_ID}</b> (${CONFIG.UPI_NAME}) and add <b>${t.code}</b> in the note. <a class="btn ghost" href="${upiLink}">Open UPI app</a></p>`
            : html`<p>For payment details call V. Uma Manikanta on <a href="tel:9182365689">91823 65689</a> or <a href="tel:7207660201">72076 60201</a>.</p>`}
        <form id="payform" class="grid2">
          <label>Transaction ID (UTR)<input name="txn" required pattern="[A-Za-z0-9_\\-]{6,40}" maxlength="40"></label>
          <label>Payment screenshot<input name="shot" type="file" accept="image/jpeg,image/png,image/webp" required><small>JPG, PNG or WEBP, up to 5 MB</small></label>
          <button class="btn">Submit payment proof</button>
        </form></section>` : ""}

      <section class="panel"><h2>Your entry</h2>
        <p><b>${t.project_title}</b></p><p>${t.project_idea}</p><p class="hint">${t.college}</p>
        <div class="scroll"><table><thead><tr><th>Member</th><th>Mobile</th><th>Branch</th><th>Year</th><th>Roll no.</th></tr></thead>
          <tbody>${[...t.members].sort((a, b) => a.id - b.id).map(m => html`<tr><td>${m.name}${m.is_leader ? " (leader)" : ""}</td><td>${m.phone}</td><td>${m.branch}</td><td>${m.year}</td><td>${m.roll_no}</td></tr>`)}</tbody></table></div>
      </section>

      <section class="panel"><h2>Rounds</h2>
        ${rounds.length ? rounds.map(r => html`<details><summary>${r.name} ${r.is_open ? badge("Judging now", "wait") : ""}</summary><p class="pre">${r.instructions || "No instructions added."}</p></details>`)
                        : html`<p class="empty">Rounds will appear here once the admin creates them.</p>`}
      </section>
      ${published && board ? html`<section class="panel"><h2>Leaderboard</h2>${leaderboardTable(board, rounds, t.id)}</section>` : ""}`);

    $("#refresh").onclick = e => act(e.target, load);
    $("#payform")?.addEventListener("submit", e => {
      e.preventDefault();
      const f = e.target, file = f.shot.files[0];
      act(e.submitter, async () => {
        if (file.size > 5 * 1024 * 1024) throw new Error("The screenshot is larger than 5 MB. Choose a smaller image.");
        const ext = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" }[file.type];
        if (!ext) throw new Error("Upload a JPG, PNG or WEBP image.");
        const path = `${me.id}/${Date.now()}.${ext}`;
        await q(sb.storage.from("payments").upload(path, file));
        await q(sb.rpc("submit_payment", { p_txn: f.txn.value, p_path: path }));
        await load();
      }, "Payment proof submitted");
    });
  }

  await load();
});
