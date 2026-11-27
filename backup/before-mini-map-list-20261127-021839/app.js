const { invoke } = window.__TAURI__.core;
const { listen } = window.__TAURI__.event;
const $ = (id) => document.getElementById(id);
const panel = $("panel");
let guide, state, leagueRewards = { zones: [] };

const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const md = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, "<b>$1</b>");
const t = (v) => (v ? v[state.lang] || v.en || v.de : "");
// Goal line: task in white, **names** in gold, everything after "->" is the reward (mod blue).
function goal(s) {
  const [task, ...reward] = t(s.text).split(" -> ");
  return `<span class="task">${md(task)}</span>` + (reward.length ? ` <span class="reward">-&gt; ${md(reward.join(" -> "))}</span>` : "");
}

// XP penalty window: 3 levels + 1 per 16 character levels.
function levelWarn(char, area) {
  return char && area && Math.abs(area - char) > 3 + Math.floor(char / 16);
}

function xpRange(area) {
  if (!area) return null;
  const levels = [];
  for (let char = 1; char <= 100; char++) {
    if (Math.abs(area - char) <= 3 + Math.floor(char / 16)) levels.push(char);
  }
  return levels.length ? [levels[0], levels[levels.length - 1]] : null;
}

function miniDetails(zone, step) {
  const labels = {
    de: { mechanic: "League-Mechanik · Optional", xp: "XP-Bereich", area: "Gebiet", now: "jetzt", penalty: "XP-Strafe" },
    en: { mechanic: "League mechanic · Optional", xp: "Full XP range", area: "area", now: "now", penalty: "XP penalty" },
    tr: { mechanic: "Lig mekaniği · İsteğe bağlı", xp: "Tam XP aralığı", area: "alan", now: "şimdi", penalty: "XP cezası" },
  }[state.lang] || { mechanic: "League mechanic · Optional", xp: "Full XP range", area: "area", now: "now", penalty: "XP penalty" };
  const rewardZone = (name) => norm(name).replace("chimereal wetlands", "chimeral wetlands");
  const entry = leagueRewards.zones.find((item) => rewardZone(item.zone) === rewardZone(zone));
  const icon = '<svg class="league-icon" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1.5 14 4.7 8 8 2 4.7 8 1.5ZM2 4.7v6.6L8 14.5l6-3.2V4.7M8 8v6.5"/></svg>';
  const rewardRows = entry ? entry.rewards.slice(0, 2).map((reward) => '<div class="mini-detail mini-reward">' + icon + '<span>' + labels.mechanic + ' · </span><b>' + esc(reward) + '</b></div>').join("") : "";
  const tipText = state.lang === "tr" && norm(step.zone) === "grim tangle"
    ? "Una ile konuşun, diyaloğu geçin ve hemen kontrol noktasına gidin; şarkısını beklemeden köklerden geçebilirsiniz."
    : t(step.hint);
  const tipRow = step.hint ? '<div class="mini-tip" title="' + esc(tipText) + '"><span class="mini-tip-mark" aria-hidden="true">›</span><span class="mini-tip-text">' + md(tipText) + '</span></div>' : "";
  const range = xpRange(state.area_level);
  const inRange = range && state.char_level ? state.char_level >= range[0] && state.char_level <= range[1] : null;
  const xpRow = range
    ? '<div class="mini-detail mini-xp' + (inRange === false ? ' warn' : '') + '"><span>' + labels.xp + ' (' + labels.area + ' ' + state.area_level + '): </span><b>' + range[0] + '–' + range[1] + '</b>' + (state.char_level ? '<span> · ' + labels.now + ' ' + state.char_level + (inRange === false ? ' · ' + labels.penalty : ' ✓') + '</span>' : '') + '</div>'
    : "";
  return tipRow || rewardRows || xpRow ? '<div class="mini-details">' + tipRow + rewardRows + xpRow + '</div>' : "";
}
// Same matching as src/guide.rs: "A -> B" and "A / B" mean either, a leading "The" is ignored.
const norm = (z) => z.trim().toLowerCase().replace(/^the /, "");
const zonesOf = (z) => z.split("->").flatMap((p) => p.split("/")).map(norm).filter(Boolean);

// The step's zone if the player is somewhere else (town, hideout, wrong zone), else "".
function goTo(s) {
  if (!state.zone || zonesOf(s.zone).includes(norm(state.zone))) return "";
  return s.zone.split("->")[0].split("/")[0].trim();
}

// Route mode like the presets on poe2speedrun (same rule as src/guide.rs).
function shown(s) {
  if (state.route === "must") return s.tags.includes("must");
  if (state.route === "buffs") return s.tags.includes("must") || s.tags.includes("buff");
  return true;
}
const after = (i) => guide.steps.slice(i + 1).filter(shown);

// First later shown step in a different zone: where to go once this step is done.
function nextZone(i) {
  const here = zonesOf(guide.steps[i].zone);
  const n = after(i).find((n) => !zonesOf(n.zone).some((z) => here.includes(z)));
  return n ? n.zone.split("->")[0].split("/")[0].trim() : "";
}

// Text size per mode (CSS zoom) and background opacity, from the settings.
function applyLook(look) {
  panel.style.zoom = (state.mini ? look.mini_size : look.full_size) / 100;
  panel.style.setProperty("--panel", `rgba(12,11,9,${look.opacity / 100})`);
  panel.classList.toggle("glass", look.opacity < 50);
  requestAnimationFrame(reportSize);
}

function render() {
  const i = state.step, s = guide.steps[i];
  const act = guide.acts[s.act];
  document.documentElement.lang = state.lang;
  panel.classList.toggle("mini", state.mini);
  panel.hidden = false;
  applyLook(state.look);

  const view = guide.steps.filter(shown);
  $("act").textContent = `${t(act.short)} · ${view.indexOf(s) + 1}/${view.length}`;
  const lv = $("levels");
  const levelLabel = ({ de: "Lvl", en: "Lvl", tr: "Sv." }[state.lang] || "Lvl");
  lv.textContent = state.char_level ? `${levelLabel} ${state.char_level}` + (state.area_level ? ` · ${({ de: "Gebiet", en: "Area", tr: "Bölge" }[state.lang] || "Area")} ${state.area_level}` : "") : "";
  lv.classList.toggle("warn", levelWarn(state.char_level, state.area_level));

  $("prev").title = ({ de: "Zurück", en: "Previous step", tr: "Önceki adım" }[state.lang]) + " (Ctrl+Alt+←)";
  $("next").title = ({ de: "Weiter", en: "Next step", tr: "Sonraki adım" }[state.lang]) + " (Ctrl+Alt+→)";
  $("mini").title = ({ de: "Mini-Modus", en: "Mini mode", tr: "Mini modu" }[state.lang]) + " (Ctrl+Alt+C)";
  $("off").title = ({ de: "Guide ausschalten", en: "Turn guide off", tr: "Rehberi kapat" }[state.lang]) + " (Ctrl+Alt+G)";
  $("nolog").textContent = ({ de: "Client.txt nicht gefunden: Zonen werden nicht erkannt. Weiter mit Strg+Alt+Rechts.", en: "Client.txt not found: zones cannot be detected. Continue with Ctrl+Alt+Right.", tr: "Client.txt bulunamadı: bölgeler algılanamıyor. Ctrl+Alt+Sağ ile ilerleyin." }[state.lang]);
  const cur = $("current");
  cur.className = s.tags.join(" ");
  const go = goTo(s);
  const goLabel = ({ de: "Gehe nach", en: "Go to", tr: "Şuraya git" }[state.lang] || "Go to");
  const next = nextZone(i);
  const then = next ? `<span class="then">${({ de: "danach", en: "then", tr: "sonra" }[state.lang] || "then")}: <span class="dest">${esc(next)}</span></span>` : "";
  if (state.mini) {
    // One line. Elsewhere: where to go and what to do there. In the zone: the task, then where to go next.
    const activeZone = state.zone || zonesOf(s.zone)[0] || "";
    cur.innerHTML = `<div class="mini-main">${go
      ? `<span class="go">${goLabel} <span class="dest">${esc(go)}</span>:</span> <span class="goal">${goal(s)}</span>`
      : `<span class="goal">${goal(s)}</span>${then}`}</div>${miniDetails(activeZone, s)}`;
    $("upcoming").innerHTML = "";
    $("nolog").hidden = true;
    return;
  }
  const opt = s.tags.includes("must") ? "" : `<span class="optional">${({ de: "optional", en: "optional", tr: "isteğe bağlı" }[state.lang] || "optional")}</span>`;
  cur.innerHTML =
    (go ? `<div class="go">${goLabel} <span class="dest">${esc(go)}</span><span class="here">${esc(state.zone)}</span></div>` : "") +
    `<div class="zone">${esc(s.zone)}${s.level ? `<span class="lvl">Lvl ${esc(s.level)}</span>` : ""}${opt}</div>` +
    `<div class="goal">${goal(s)}</div>` +
    (then ? `<div>${then}</div>` : "") +
    (s.hint ? `<div class="hint">${md(t(s.hint))}</div>` : "") +
    (s.notes.length ? `<ul class="notes">${s.notes.map((n) => `<li>${md(t(n))}</li>`).join("")}</ul>` : "");

  $("upcoming").innerHTML = after(i)
    .slice(0, 2)
    .map((n) => `<li><span class="z">${esc(n.zone)}</span>${md(t(n.text))}</li>`)
    .join("");
  $("nolog").hidden = state.log_found;
  $("hkerr").hidden = !state.hotkey_error;
  $("hkerr").textContent = state.hotkey_error || "";
}

// The window is exactly the panel: Rust sizes it to what we render here.
function reportSize() {
  const r = panel.getBoundingClientRect();
  invoke("panel_size", { w: r.width, h: r.height });
}
new ResizeObserver(reportSize).observe(panel);

$("prev").onclick = () => invoke("step", { delta: -1 });
$("next").onclick = () => invoke("step", { delta: 1 });
$("mini").onclick = () => invoke("toggle_mini");
$("off").onclick = () => invoke("guide_off");

// Drag by the header (mini mode: by the whole line, a plain click opens the full panel).
// Rust moves the window from the real cursor position; pointer capture keeps
// the events coming even if the mouse outruns the window.
panel.addEventListener("pointerdown", (e) => {
  if (e.button !== 0 || e.target.closest("button") || (!state.mini && !e.target.closest("#bar"))) return;
  panel.setPointerCapture(e.pointerId);
  const sx = e.screenX, sy = e.screenY;
  let moved = false;
  invoke("drag", { phase: "start" });
  const move = (m) => {
    moved ||= Math.abs(m.screenX - sx) + Math.abs(m.screenY - sy) > 3;
    if (moved) invoke("drag", { phase: "move" });
  };
  const up = () => {
    panel.removeEventListener("pointermove", move);
    panel.removeEventListener("pointerup", up);
    invoke("drag", { phase: "end" });
    if (!moved && state.mini) invoke("toggle_mini");
  };
  panel.addEventListener("pointermove", move);
  panel.addEventListener("pointerup", up);
});

(async () => {
  const [guideJson, rewardJson] = await Promise.all([invoke("guide"), invoke("league_rewards")]);
  guide = JSON.parse(guideJson);
  leagueRewards = JSON.parse(rewardJson);
  state = await invoke("snapshot");
  render();
  listen("look", (e) => applyLook(e.payload));
  listen("state", (e) => {
    state = e.payload;
    render();
  });
  // A newer route arrived from poe2speedrun.
  listen("guide", async () => {
    guide = JSON.parse(await invoke("guide"));
    render();
  });
})();
