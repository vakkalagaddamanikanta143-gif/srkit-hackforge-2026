/* Countdown to 9:00 am IST on 23 December 2026 */
const START = Date.parse("2026-12-23T09:00:00+05:30"), END = Date.parse("2026-12-23T17:00:00+05:30");
function tick() {
  const now = Date.now();
  if (now >= START) {
    $("#countlabel").textContent = now < END ? "The hackathon is on today" : "The 2026 hackathon has concluded";
    $("#countdown").hidden = true;
    return;
  }
  const s = Math.floor((START - now) / 1000);
  const v = { days: Math.floor(s / 86400), hours: Math.floor(s / 3600) % 24, minutes: Math.floor(s / 60) % 60, seconds: s % 60 };
  for (const unit in v) $(`[data-unit="${unit}"]`).textContent = String(v[unit]).padStart(2, "0");
  setTimeout(tick, 1000);
}
tick();

if (CONFIG.GOOGLE_FORM_URL) $("#formlink").href = CONFIG.GOOGLE_FORM_URL;
else $("#formblock").remove();

if (configured) sb.from("settings").select("registration_closes").single().then(({ data }) => {
  if (data) $("#closes").textContent = new Date(data.registration_closes + "T12:00:00+05:30").toLocaleDateString("en-IN", { dateStyle: "long" });
});

/* Phone and tablet menu */
const menuButton = $("#menubtn"), menu = $(".menu");
function setMenu(open) { menu.classList.toggle("open", open); menuButton.setAttribute("aria-expanded", open); }
menuButton.onclick = () => setMenu(!menu.classList.contains("open"));
$("#menulinks").addEventListener("click", e => { if (e.target.closest("a")) setMenu(false); });
document.addEventListener("keydown", e => { if (e.key === "Escape") setMenu(false); });
