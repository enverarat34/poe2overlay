const { invoke } = window.__TAURI__.core;
const { listen } = window.__TAURI__.event;
const $ = (id) => document.getElementById(id);
const panel = $("panel");
let guide, state, leagueRewards = { zones: [] }, tipsOpen = false;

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

const EVENT_ICONS = {
  flask: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M6 1.5h4M6.5 1.5v4L3.7 9.2a3.5 3.5 0 0 0 2.9 5.3h2.8a3.5 3.5 0 0 0 2.9-5.3L9.5 5.5v-4M5 10h6"/></svg>',
  support: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="m8 1.5 6 6.5-6 6.5L2 8l6-6.5Z"/><path d="M8 4v8M5 8h6"/></svg>',
  skill: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="m8 1.5 6 6.5-6 6.5L2 8l6-6.5Z"/><circle cx="8" cy="8" r="2.2"/></svg>',
  waypoint: '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="6.2"/><circle cx="8" cy="8" r="2.2"/><path d="M8 0v3M8 13v3M0 8h3M13 8h3"/></svg>',
  currency: '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="6.2"/><path d="M10.3 5.3C9.8 4.7 9 4.5 8 4.5c-1.2 0-2 .6-2 1.5 0 2.3 4 1 4 3.5 0 1-.9 1.8-2.2 1.8-1 0-1.9-.4-2.5-1.1M8 3.2v9.6"/></svg>',
  shield: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1.5 13 3v4.2c0 3.2-2.1 5.5-5 7.3-2.9-1.8-5-4.1-5-7.3V3l5-1.5Z"/></svg>',
};

function xpLabel() {
  return ({ de: "EXP", en: "EXP", tr: "EXP" }[state.lang] || "EXP");
}

function miniItemIcon(item) {
  const icon = EVENT_ICONS[item.icon] || EVENT_ICONS.currency;
  const count = Math.max(1, Math.min(3, item.count || 1));
  const icons = Array.from({ length: count }, () => icon).join("");
  const label = typeof item.label === "object" ? t(item.label) : item.label || "";
  return '<span class="mini-item">' + icons + '<span>' + esc(label) + '</span></span>';
}

function rewardIconType(reward) {
  if (/resistance|\bresist\b|spirit|passive point|maximum life/i.test(reward)) return "shield";
  if (/waypoint|\bwp\b/i.test(reward)) return "waypoint";
  if (/support gem/i.test(reward)) return "support";
  if (/skill gem/i.test(reward)) return "skill";
  if (/flask/i.test(reward)) return "flask";
  return "currency";
}

function permanentReward(text) {
  return /(?:cold|fire|lightning) resistance|\+\s*\d+%.*resistance|passive (?:skill )?points|\+\s*\d+\s*(?:spirit|maximum life|life)|maximum life|maximum mana|specialisation points/i.test(text);
}

function permanentReward(text) {
  return /(?:cold|fire|lightning) resistance|\+\s*\d+%.*resistance|passive (?:skill )?points|\+\s*\d+\s*(?:spirit|maximum life|life)|maximum life|maximum mana|specialisation points/i.test(text);
}

function areaEvents(zone, step) {
  const overview = leagueRewards.overviews?.find((item) => norm(item.zone) === norm(zone));
  let events = overview ? overview.events.map((event) => ({ ...event })) : guide.steps
    .map((candidate, index) => ({ candidate, index }))
    .filter(({ candidate }) => candidate.act === step.act && zonesOf(candidate.zone).includes(norm(zone)))
    .map(({ candidate, index }) => {
      const [task, ...rewardParts] = t(candidate.text).split(" -> ");
      const reward = rewardParts.join(" -> ");
      const items = reward ? [{ icon: rewardIconType(reward), label: reward.replace(/\*\*/g, "") }] : [];
      if (!items.length && /waypoint|\bwp\b/i.test(task)) items.push({ icon: "waypoint", label: "Waypoint" });
      const main = candidate.tags.includes("must") || permanentReward(candidate.text.en || "");
      return { name: task.replace(/\*\*/g, ""), main, optional: !main, current: index === state.step, rewards: items };
    })
    .filter((event) => event.main || event.rewards.length);
  const league = leagueRewards.zones.find((item) => norm(item.zone) === norm(zone));
  if (league && !events.some((event) => event.league)) {
    const leagueEvent = {
      name: ({ de: "League-Mechanik", en: "League mechanic", tr: "Lig mekaniği" }[state.lang] || "League mechanic"),
      optional: true,
      league: true,
      rewards: league.rewards.slice(0, 2).map((reward) => ({ icon: rewardIconType(reward), label: reward })),
    };
    const mainIndex = events.findIndex((event) => event.main);
    events.splice(mainIndex < 0 ? events.length : mainIndex, 0, leagueEvent);
  }
  return events;
}

function renderMiniEvents(zone, step) {
  const events = areaEvents(zone, step);
  if (!events.length) return "";
  return '<ol class="mini-events">' + events.map((event) => {
    const main = event.main || (event.rewards || []).some((reward) => permanentReward(reward.label || ""));
    const hasReward = (event.rewards || []).length > 0;
    const classes = ["mini-event", main ? "main" : "", !main && hasReward ? "reward" : "", event.current ? "current" : "", event.league ? "league" : ""].filter(Boolean).join(" ");
    const items = (event.rewards || []).map(miniItemIcon).join("");
    return '<li class="' + classes + '"><span class="mini-event-name">' + md(event.name) + '</span><span class="mini-event-items">' + items + '</span></li>';
  }).join("") + '</ol>';
}

function miniTipSteps(zone, step) {
  const overview = leagueRewards.overviews?.find((item) => norm(item.zone) === norm(zone));
  const title = ({ de: "Gebietstipps", en: "Area tips", tr: "Tips" }[state.lang] || "Tips");
  let entries;
  if (overview?.tips?.length) {
    entries = overview.tips.map((tip) => ({ zone, text: t(tip) }));
  } else {
    const relatedNames = areaEvents(zone, step).filter((event) => !event.league).map((event) => norm(event.name));
    const relevantNote = /minimal|skip|atla|checkpoint|kontrol noktası|waypoint|boss|portal|ışınlan|rune|spike|çivi|skill gem|support gem|ritüel|obelisk|dikilitaş/i;
    entries = guide.steps
      .filter((candidate) => candidate.act === step.act && shown(candidate) &&
        (zonesOf(candidate.zone).includes(norm(zone)) || relatedNames.includes(norm(candidate.zone))))
      .flatMap((tip) => {
        const tipZone = tip.zone.split("->")[0].split("/")[0].trim();
        const parts = [];
        if (tip.hint) parts.push(t(tip.hint));
        (tip.notes || []).map(t).filter((note) => relevantNote.test(note)).forEach((note) => parts.push(note));
        return parts.map((text) => ({ zone: tipZone, text }));
      });
  }
  if (!entries.length) return "";
  const button = '<button id="mini-tips-toggle" class="mini-tips-toggle" type="button" aria-expanded="' + tipsOpen + '"><span>' + title + '</span><span class="mini-tips-plus">' + (tipsOpen ? '−' : '+') + '</span></button>';
  if (!tipsOpen) return '<section class="mini-tips">' + button + '</section>';
  const content = entries.map((entry) => '<article class="mini-tip-step"><div class="mini-tip-heading"><span>' + esc(entry.zone) + '</span></div><div class="mini-tip-copy">' + md(entry.text) + '</div></article>').join("");
  return '<section class="mini-tips">' + button + '<div class="mini-tips-content">' + content + '</div></section>';
}

function renderMiniOverview(step) {
  const zone = zonesOf(step.zone)[0] || state.zone || step.zone.split("->")[0].trim();
  const matchesDetectedZone = !!state.zone && zonesOf(step.zone).includes(norm(state.zone));
  const displayedAreaLevel = step.level || (matchesDetectedZone ? state.area_level : null);
  const range = matchesDetectedZone ? xpRange(state.area_level) : null;
  const inRange = range && state.char_level ? state.char_level >= range[0] && state.char_level <= range[1] : null;
  const xp = range
    ? '<span class="mini-exp' + (inRange === false ? ' outside' : '') + '">' + xpLabel() + ' (' + range[0] + '–' + range[1] + ')' + (state.char_level ? ' · ' + state.char_level + ' <b>' + (inRange ? '✓' : '✕') + '</b>' : '') + '</span>'
    : "";
  const level = displayedAreaLevel ? '<span class="mini-area-level">Area Lv. ' + esc(String(displayedAreaLevel)) + '</span>' : "";
  const rawText = t(step.text).split(" -> ")[0].replace(/\*\*/g, "").trim().replace(/[.!?]+$/, "");
  const next = nextZone(state.step);
  const alreadyNamesNext = next && norm(rawText).includes(norm(next));
  const summaryText = next && !alreadyNamesNext
    ? ({ de: rawText + ", danach nach " + next + " weitergehen.", en: rawText + ", then continue to " + next + ".", tr: rawText + ", ardından " + next + " bölgesine geçin." }[state.lang] || rawText + ", then continue to " + next + ".")
    : rawText + ".";
  const summary = '<div class="mini-summary">' + md(summaryText) + '</div>';
  return '<div class="mini-overview"><header class="mini-overview-header"><span class="mini-area-name">' + esc(zone) + '</span>' + level + xp + '</header>' + renderMiniEvents(zone, step) + miniTipSteps(zone, step) + summary + '</div>';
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
    cur.innerHTML = renderMiniOverview(s);
    $("upcoming").innerHTML = "";
    $("nolog").hidden = true;
    const toggleTips = $("mini-tips-toggle");
    if (toggleTips) toggleTips.onclick = () => { tipsOpen = !tipsOpen; render(); };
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
