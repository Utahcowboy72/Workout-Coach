import { EXERCISES, WARMUP, COOLDOWN, BELLS } from './data.js';
import * as plan from './plan.js';
import * as store from './store.js';
import * as sfx from './audio.js';
import { lineChart, barChart } from './chart.js';
import * as sync from './sync.js';

const VERSION = 'v2';
const app = document.getElementById('app');
let state = store.load();
let tab = 'today';
let view = null; // sub-view inside a tab, e.g. exercise detail
let run = null; // active workout
let timer = null; // { end, paused, left, onEnd, onTick }
let chosenDay = null;
let onboard = { step: 0, quiz: {} };
let histEx = null;

sfx.configure({ sound: state.profile.sound, voice: state.profile.voice });

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const profKey = () => JSON.stringify({ ...state.profile, updatedAt: 0 });
let profHash = profKey();
// Save on this device; if your settings changed, stamp them and send to sync.
const persist = () => {
  const k = profKey();
  if (k !== profHash) { profHash = k; state.profile.updatedAt = Date.now(); sync.putProfile(state.profile); }
  store.save(state);
};
const unit = () => state.profile.units;
const wt = (w) => (w ? `${w} ${unit()}` : 'Bodyweight');
const mmss = (s) => { s = Math.max(0, Math.ceil(s)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const repsLabel = (ex, t) => {
  const r = t[0] === t[1] ? `${t[0]}` : `${t[0]}–${t[1]}`;
  return ex.mode === 'time' ? `${r} sec${ex.side ? ' each side' : ''}` : `${r} reps${ex.side ? ' each side' : ''}`;
};
const dayName = (d) => new Date(d).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });

// ---------------- Rendering shell ----------------

function render() {
  document.body.classList.toggle('in-workout', !!run);
  if (!state.profile.onboarded) { app.innerHTML = renderOnboard(); return; }
  if (run) { app.innerHTML = renderRun(); afterRun(); return; }
  const body = { today: renderToday, library: renderLibrary, history: renderHistory, settings: renderSettings }[tab]();
  app.innerHTML = `
    <main class="screen">${body}</main>
    <nav class="tabs">
      ${[['today', 'Today', '◉'], ['library', 'Moves', '◆'], ['history', 'Progress', '▲'], ['settings', 'Setup', '≡']]
        .map(([k, l, i]) => `<button data-act="tab" data-v="${k}" class="${tab === k ? 'on' : ''}"><span>${i}</span>${l}</button>`).join('')}
    </nav>`;
  if (tab === 'history') drawHistoryCharts();
  if (tab === 'library' && view) drawExerciseChart(view);
}

// ---------------- Onboarding ----------------

const INJ = [['back', 'Lower back'], ['knees', 'Knees'], ['shoulders', 'Shoulders'], ['wrists', 'Wrists or elbows']];

function renderOnboard() {
  const p = state.profile;
  const q = onboard.quiz;
  const steps = [
    () => `
      <div class="hero"><div class="logo">WORKOUT<br><b>COACH</b></div>
      <p class="lead">Kettlebell training that tells you what to do today, counts your reps, times your rest and remembers every bell you lifted.</p></div>
      <div class="card warn"><h3>Before you start</h3>
      <p>This app gives general training guidance, not medical advice. If you have an injury, heart condition or other health problem, check with a doctor or physical therapist first. Stop any exercise that causes sharp pain.</p>
      <p class="small">Your data stays on this device only. Nothing is uploaded.</p></div>
      <button class="big" data-act="ob-next">I understand, let's set up</button>
      ${sync.available() ? `<button class="big ghost" data-act="signin">Used it before? Sign in with Google</button><p class="small center">${syncLine()}</p>` : ''}`,
    () => `
      <h2>Your kettlebells</h2>
      <p>Tap every bell you own (or can use). The plan only picks from these.</p>
      <div class="seg">${['lb', 'kg'].map((u) => `<button data-act="units" data-v="${u}" class="${p.units === u ? 'on' : ''}">${u}</button>`).join('')}</div>
      <div class="bells">${BELLS[p.units].map((b) => `<button data-act="bell" data-v="${b}" class="${p.bells.includes(b) ? 'on' : ''}">${b}</button>`).join('')}</div>
      <p class="small">No bells yet? A common start for men is ${p.units === 'lb' ? '26 and 35 lb' : '12 and 16 kg'}, for women ${p.units === 'lb' ? '18 and 26 lb' : '8 and 12 kg'}. One light bell for presses and get-ups, one heavier for swings and deadlifts.</p>
      <button class="big" data-act="ob-next" ${p.bells.length ? '' : 'disabled'}>Next</button>`,
    () => `
      <h2>Where are you starting?</h2>
      ${quiz('experience', 'Kettlebell experience', [['never', 'Never used one'], ['some', 'A few months'], ['lots', 'A year or more']])}
      ${quiz('pushups', 'Push-ups in a row, good form', [['no', 'Under 5'], ['some', '5 to 15'], ['yes', 'Over 15']])}
      ${quiz('plank', 'Hold a plank for 60 seconds?', [['no', 'No'], ['yes', 'Yes']])}
      ${quiz('swing', 'Can you swing with a hip snap (not a squat)?', [['no', 'No or not sure'], ['yes', 'Yes, coached or filmed']])}
      <button class="big" data-act="ob-next" ${['experience', 'pushups', 'plank', 'swing'].every((k) => q[k]) ? '' : 'disabled'}>Next</button>`,
    () => `
      <h2>Anything that hurts?</h2>
      <p>The plan swaps out moves that load these areas. Tap none if you're fine.</p>
      <div class="chips">${INJ.map(([k, l]) => `<button data-act="inj" data-v="${k}" class="${p.injuries.includes(k) ? 'on' : ''}">${l}</button>`).join('')}</div>
      <h2>Your week</h2>
      <p>Days per week</p>
      <div class="seg">${[2, 3, 4, 5].map((d) => `<button data-act="days" data-v="${d}" class="${p.days === d ? 'on' : ''}">${d}</button>`).join('')}</div>
      <p>Minutes per workout, warm-up and stretches included</p>
      <div class="seg">${[15, 20, 30, 45, 60].map((m) => `<button data-act="mins" data-v="${m}" class="${p.minutes === m ? 'on' : ''}">${m}</button>`).join('')}</div>
      <button class="big" data-act="ob-next">See my plan</button>`,
    () => {
      const lv = plan.assessLevel(q);
      return `
      <h2>Your starting level</h2>
      <div class="card level"><div class="lvl">Level ${lv}</div><h3>${plan.LEVELS[lv].name}</h3><p>${plan.LEVELS[lv].blurb}</p></div>
      <p>${lv === 1 ? 'Starting here even if you feel strong is the safe bet: kettlebell moves are technique first. The app moves you up when your logs show you are ready.' : 'You can change level any time in Setup.'}</p>
      <p>Train ${p.days} days a week, never two hard days in a row if you can help it. Rest days count.</p>
      <button class="big" data-act="ob-finish" data-v="${lv}">Start training</button>`;
    },
  ];
  return `<main class="screen onboard"><div class="dots">${steps.map((_, i) => `<i class="${i <= onboard.step ? 'on' : ''}"></i>`).join('')}</div>${steps[onboard.step]()}
    ${onboard.step ? '<button class="link" data-act="ob-back">Back</button>' : ''}</main>`;
}

function quiz(key, label, opts) {
  return `<div class="q"><p>${label}</p><div class="seg wrap">${opts.map(([v, l]) => `<button data-act="quiz" data-k="${key}" data-v="${v}" class="${onboard.quiz[key] === v ? 'on' : ''}">${l}</button>`).join('')}</div></div>`;
}

// ---------------- Today ----------------

function weekStart(d = new Date()) { const x = new Date(d); x.setHours(0, 0, 0, 0); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x; }

function renderToday() {
  const p = state.profile;
  const days = plan.daysFor(p.level);
  const di = chosenDay ?? plan.nextDayIndex(state);
  const w = plan.buildWorkout(state, di);
  const thisWeek = state.sessions.filter((s) => new Date(s.date) >= weekStart()).length;
  const last = state.sessions[state.sessions.length - 1];
  const hint = plan.levelUpHint(state);
  const restToday = last && new Date(last.date).toDateString() === new Date().toDateString();
  return `
    <header class="top"><div><div class="eyebrow">Level ${p.level} · ${plan.LEVELS[p.level].name}</div><h1>Today</h1></div>
      <div class="week"><b>${thisWeek}</b>/${p.days}<span>this week</span></div></header>
    ${state.draft ? `<div class="card warn"><p>You have an unfinished workout.</p><div class="row"><button data-act="resume">Resume</button><button class="ghost" data-act="discard">Discard</button></div></div>` : ''}
    ${restToday ? '<div class="card ok"><p>You already trained today. Recovery is when you get stronger. Tomorrow is a better day for the next one.</p></div>' : ''}
    ${hint ? `<div class="card ok"><p>${hint}</p></div>` : ''}
    <div class="seg days">${days.map((d, i) => `<button data-act="day" data-v="${i}" class="${i === di ? 'on' : ''}">Day ${d.key}${i === plan.nextDayIndex(state) ? ' ·' : ''}</button>`).join('')}</div>
    <section class="card plan">
      <div class="plan-head"><div><h2>Day ${w.dayKey}: ${w.title}</h2><p class="small">About ${w.estMin} min · ${w.warmup.length} warm-up moves · ${w.cooldown.length} stretches</p></div></div>
      <ol class="plan-list">
        <li class="phase">Warm-up stretch · ${Math.round(w.warmup.reduce((a, s) => a + s.secs, 0) / 60)} min</li>
        ${w.items.map((it) => {
          const ex = EXERCISES[it.id];
          const fmt = it.format === 'emom' ? `EMOM ${it.sets} min · ${it.target[0]} reps${ex.side ? ' (switch sides each minute)' : ''}` : `${it.sets} × ${repsLabel(ex, it.target)}`;
          return `<li><button data-act="ex" data-v="${it.id}"><b>${ex.name}</b><span>${fmt}</span><em>${wt(it.weight)}</em></button><p class="why">${esc(it.why)}</p></li>`;
        }).join('')}
        <li class="phase">Cool-down stretch · ${Math.round(w.cooldown.reduce((a, s) => a + s.secs, 0) / 60)} min</li>
      </ol>
      ${w.notes.length ? `<ul class="notes">${[...new Set(w.notes)].map((n) => `<li>${esc(n)}</li>`).join('')}</ul>` : ''}
      <button class="big" data-act="start" data-v="${di}">Start workout</button>
    </section>
    ${last ? `<section class="card"><h3>Last workout</h3><p>${dayName(last.date)} · Day ${last.dayKey} · ${Math.round(last.durationSec / 60)} min${last.rpe ? ` · effort ${last.rpe}/10` : ''}</p></section>` : ''}
    <p class="foot">Workout Coach ${VERSION}</p>`;
}

// ---------------- Library ----------------

function renderLibrary() {
  if (view) return renderExercise(view);
  const groups = [1, 2, 3].map((lv) => {
    const list = Object.entries(EXERCISES).filter(([, e]) => e.level === lv);
    return `<h2>Level ${lv} · ${plan.LEVELS[lv].name}</h2><div class="lib">${list.map(([id, e]) => {
      const locked = !plan.isUnlocked(state, id);
      const n = plan.historyFor(state, id).length;
      return `<button data-act="ex" data-v="${id}" class="${locked ? 'locked' : ''}"><b>${e.name}</b><span>${e.pattern}${n ? ` · logged ${n}×` : ''}${locked ? ' · locked' : ''}</span></button>`;
    }).join('')}</div>`;
  }).join('');
  return `<header class="top"><h1>Moves</h1></header>
    <div class="card"><h3>Stretches</h3><p class="small">Warm-up: ${WARMUP.map((s) => s.name).join(', ')}.</p><p class="small">Cool-down: ${COOLDOWN.map((s) => s.name).join(', ')}.</p>
    <div class="row"><button data-act="stretch" data-v="warm">Warm-up only</button><button data-act="stretch" data-v="cool">Cool-down only</button></div></div>
    ${groups}`;
}

function renderExercise(id) {
  const e = EXERCISES[id];
  const hist = plan.historyFor(state, id);
  const s = plan.suggest(state, id);
  const lock = e.unlock && !plan.isUnlocked(state, id) ? plan.unlockProgress(state, id) : null;
  return `
    <button class="link back" data-act="back">‹ Moves</button>
    <header class="top"><div><div class="eyebrow">Level ${e.level} · ${e.pattern}${e.side ? ' · each side' : ''}</div><h1>${e.name}</h1></div></header>
    ${lock ? `<div class="card warn"><p>Locked: log ${lock.need} sessions of ${EXERCISES[lock.after].name} with form rated Solid. You have ${lock.good}.</p></div>` : ''}
    <p class="lead">${e.why}</p>
    ${cues(e)}
    <button class="big ghost" data-act="mirror" data-v="${id}">Check my form with the camera</button>
    <section class="card"><h3>Your history</h3>
      ${hist.length ? `<canvas id="exChart"></canvas><p class="small">Bell used each session.</p>
        <p><b>Next time:</b> ${wt(s.weight)}. ${esc(s.why)}</p>
        <table class="tbl"><tr><th>Date</th><th>Bell</th><th>Sets</th><th>Form</th></tr>
        ${hist.slice(-8).reverse().map((h) => `<tr><td>${dayName(h.date)}</td><td>${wt(h.weight)}</td><td>${h.sets.map((x) => x.reps).join(', ')}</td><td>${h.form || ''}</td></tr>`).join('')}</table>`
        : `<p class="small">Not logged yet. Suggested start: ${wt(s.weight)}.</p>`}
    </section>`;
}

function cues(e) {
  return `<section class="card cues">
    <h3>Set-up</h3><ul>${e.setup.map((x) => `<li>${x}</li>`).join('')}</ul>
    <h3>Do it</h3><ol>${e.steps.map((x) => `<li>${x}</li>`).join('')}</ol>
    <h3>Watch out for</h3><ul class="bad">${e.avoid.map((x) => `<li>${x}</li>`).join('')}</ul></section>`;
}

function drawExerciseChart(id) {
  const c = document.getElementById('exChart');
  if (!c) return;
  const pts = plan.historyFor(state, id).map((h) => ({ x: h.date, y: h.weight || h.sets.reduce((a, s) => Math.max(a, s.reps), 0) }));
  lineChart(c, pts, { unit: EXERCISES[id].bodyweight ? (EXERCISES[id].mode === 'time' ? 's' : 'reps') : unit() });
}

// ---------------- History ----------------

function renderHistory() {
  const used = [...new Set(state.sessions.flatMap((s) => s.exercises.map((e) => e.id)))];
  if (!histEx || !used.includes(histEx)) histEx = used[0] || null;
  const total = state.sessions.length;
  const mins = Math.round(state.sessions.reduce((a, s) => a + s.durationSec, 0) / 60);
  const vol = Math.round(state.sessions.reduce((a, s) => a + s.exercises.reduce((b, e) => b + plan.volume(e), 0), 0));
  return `<header class="top"><h1>Progress</h1></header>
    <div class="stats"><div><b>${total}</b><span>workouts</span></div><div><b>${mins}</b><span>minutes</span></div><div><b>${vol >= 10000 ? Math.round(vol / 1000) + 'k' : vol}</b><span>${unit()} lifted</span></div></div>
    <section class="card"><h3>Workouts per week</h3><canvas id="wkChart"></canvas></section>
    <section class="card"><h3>Weight lifted per week</h3><canvas id="volChart"></canvas><p class="small">Bell × reps for every set, last 8 weeks.</p></section>
    ${used.length ? `<section class="card"><h3>By exercise</h3>
      <select data-act="histex">${used.map((id) => `<option value="${id}" ${id === histEx ? 'selected' : ''}>${EXERCISES[id]?.name || id}</option>`).join('')}</select>
      <canvas id="exLine"></canvas><canvas id="exVol"></canvas><p class="small">Top: bell used. Bottom: total reps × bell per session.</p></section>` : ''}
    <h2>Log</h2>
    ${total ? state.sessions.slice().reverse().map((s) => `
      <details class="card log"><summary><b>${dayName(s.date)}</b> · Day ${s.dayKey} · ${Math.round(s.durationSec / 60)} min${s.rpe ? ` · effort ${s.rpe}` : ''}</summary>
        <table class="tbl">${s.exercises.map((e) => `<tr><td>${EXERCISES[e.id]?.name || e.id}</td><td>${wt(e.weight)}</td><td>${e.sets.map((x) => x.reps).join(', ')}${EXERCISES[e.id]?.mode === 'time' ? ' s' : ''}</td><td>${e.form || ''}</td></tr>`).join('')}</table>
        ${s.notes ? `<p class="small">${esc(s.notes)}</p>` : ''}
        <button class="link danger" data-act="delsession" data-v="${s.id}">Delete this workout</button>
      </details>`).join('') : '<p class="small">Finish a workout and it shows up here.</p>'}`;
}

function drawHistoryCharts() {
  const weeks = [];
  const ws = weekStart();
  for (let i = 7; i >= 0; i--) { const d = new Date(ws); d.setDate(d.getDate() - i * 7); weeks.push(d); }
  const inWeek = (s, d) => { const t = new Date(s.date); const e = new Date(d); e.setDate(e.getDate() + 7); return t >= d && t < e; };
  const lab = (d) => `${d.getMonth() + 1}/${d.getDate()}`;
  const wk = document.getElementById('wkChart');
  if (wk) barChart(wk, weeks.map((d) => ({ label: lab(d), y: state.sessions.filter((s) => inWeek(s, d)).length })));
  const vc = document.getElementById('volChart');
  if (vc) barChart(vc, weeks.map((d) => {
    const y = state.sessions.filter((s) => inWeek(s, d)).reduce((a, s) => a + s.exercises.reduce((b, e) => b + plan.volume(e), 0), 0);
    return { label: lab(d), y, short: y >= 1000 ? (y / 1000).toFixed(1) + 'k' : Math.round(y) };
  }), { unit: unit() });
  if (histEx) {
    const h = plan.historyFor(state, histEx);
    const ex = EXERCISES[histEx];
    const l = document.getElementById('exLine');
    if (l) lineChart(l, h.map((x) => ({ x: x.date, y: x.weight || Math.max(...x.sets.map((s) => s.reps)) })), { unit: ex.bodyweight ? (ex.mode === 'time' ? 's' : 'reps') : unit() });
    const v = document.getElementById('exVol');
    if (v) lineChart(v, h.map((x) => ({ x: x.date, y: x.sets.reduce((a, s) => a + s.reps, 0) * (x.weight || 1) })), { unit: ex.bodyweight ? '' : unit(), height: 140, color: getComputedStyle(document.documentElement).getPropertyValue('--chalk-2') });
  }
}

// ---------------- Settings ----------------

function renderSettings() {
  const p = state.profile;
  return `<header class="top"><h1>Setup</h1></header>
    <section class="card"><h3>Kettlebells</h3>
      <div class="seg">${['lb', 'kg'].map((u) => `<button data-act="units" data-v="${u}" class="${p.units === u ? 'on' : ''}">${u}</button>`).join('')}</div>
      <div class="bells">${BELLS[p.units].map((b) => `<button data-act="bell" data-v="${b}" class="${p.bells.includes(b) ? 'on' : ''}">${b}</button>`).join('')}</div></section>
    <section class="card"><h3>Level</h3>
      <div class="seg">${[1, 2, 3].map((l) => `<button data-act="level" data-v="${l}" class="${p.level === l ? 'on' : ''}">${l} · ${plan.LEVELS[l].name}</button>`).join('')}</div>
      <p class="small">${plan.LEVELS[p.level].blurb}</p></section>
    <section class="card"><h3>Sore or injured areas</h3>
      <div class="chips">${INJ.map(([k, l]) => `<button data-act="inj" data-v="${k}" class="${p.injuries.includes(k) ? 'on' : ''}">${l}</button>`).join('')}</div></section>
    <section class="card"><h3>Schedule</h3><p>Days per week</p>
      <div class="seg">${[2, 3, 4, 5].map((d) => `<button data-act="days" data-v="${d}" class="${p.days === d ? 'on' : ''}">${d}</button>`).join('')}</div>
      <p>Minutes per workout</p>
      <div class="seg">${[15, 20, 30, 45, 60].map((m) => `<button data-act="mins" data-v="${m}" class="${p.minutes === m ? 'on' : ''}">${m}</button>`).join('')}</div></section>
    <section class="card"><h3>Coach</h3>
      ${toggle('sound', 'Beeps')}${toggle('voice', 'Spoken countdowns and cues')}${toggle('cueVoice', 'Form reminders while counting reps')}</section>
    ${sync.available() ? syncCard() : ''}
    <section class="card"><h3>Your data</h3>
      <p class="small">${sync.current().user ? 'Saved on this device and synced to your account.' : 'Stored only on this device.'} A backup file is a good extra copy.</p>
      <div class="row"><button data-act="export">Save backup file</button><label class="btn">Load backup<input type="file" accept=".json,application/json" data-act="import" hidden></label></div>
      <button class="link danger" data-act="reset">Erase everything</button></section>
    <p class="foot">Workout Coach ${VERSION} · general guidance, not medical advice</p>`;
}

function syncLine() {
  const c = sync.current();
  if (!c.user) return c.status === 'error' ? `Sign-in problem: ${esc(c.error)}` : 'Not signed in. Workouts stay on this device only.';
  return { syncing: 'Syncing…', synced: 'Synced', error: `Sync problem: ${esc(c.error)}` }[c.status] || '';
}

function syncCard() {
  const c = sync.current();
  return `<section class="card"><h3>Sync across devices</h3>
    ${c.user ? `<p>Signed in as <b>${esc(c.user.email)}</b></p><p class="small">${syncLine()} · works offline, catches up when you have signal.</p>
      <button class="link" data-act="signout">Sign out on this device</button>`
    : `<p class="small">Sign in with Google to keep the same workouts on your phone and computer.</p><button class="big ghost" data-act="signin">Sign in with Google</button><p class="small">${syncLine()}</p>`}
  </section>`;
}

function toggle(k, label) {
  return `<label class="tog"><span>${label}</span><input type="checkbox" data-act="toggle" data-v="${k}" ${state.profile[k] ? 'checked' : ''}><i></i></label>`;
}

// ---------------- Workout runner ----------------

function startWorkout(di, only) {
  sfx.unlockAudio();
  const w = plan.buildWorkout(state, di);
  if (only === 'warm') { w.items = []; w.cooldown = []; }
  if (only === 'cool') { w.items = []; w.warmup = []; }
  run = { w, only: !!only, phase: w.warmup.length ? 'warmup' : (w.items.length ? 'main' : 'cooldown'), i: 0, set: 0, mode: 'intro', reps: 0, log: w.items.map((it) => ({ id: it.id, weight: it.weight, sets: [], form: null, target: it.target, format: it.format })), started: Date.now() };
  if (run.phase === 'main') run.mode = 'intro';
  saveDraft();
  sfx.keepAwake(true);
  enterStep();
}

function saveDraft() { if (run && !run.only) { state.draft = { ...run, savedAt: Date.now() }; persist(); } }

function stopTimer() { if (timer) { clearInterval(timer.h); timer = null; } }

function startTimer(secs, { onEnd, onTick, half } = {}) {
  stopTimer();
  timer = { end: Date.now() + secs * 1000, total: secs, paused: false, left: secs, onEnd, onTick, half, halfDone: false, lastWhole: Math.ceil(secs) };
  timer.h = setInterval(tickTimer, 200);
  tickTimer();
}

function tickTimer() {
  if (!timer || timer.paused) return;
  timer.left = (timer.end - Date.now()) / 1000;
  const whole = Math.ceil(timer.left);
  if (whole !== timer.lastWhole) {
    timer.lastWhole = whole;
    if (whole <= 3 && whole > 0) sfx.tick();
    if (timer.half && !timer.halfDone && timer.left <= timer.total / 2) { timer.halfDone = true; sfx.go(); sfx.say('Switch sides'); }
    timer.onTick && timer.onTick(whole);
  }
  const el = document.getElementById('clock');
  if (el) el.textContent = mmss(timer.left);
  const bar = document.getElementById('clockbar');
  if (bar) bar.style.width = `${100 - (timer.left / timer.total) * 100}%`;
  if (timer.left <= 0) { const f = timer.onEnd; stopTimer(); f && f(); }
}

function pauseTimer() {
  if (!timer) return;
  if (timer.paused) { timer.end = Date.now() + timer.left * 1000; timer.paused = false; }
  else { timer.left = (timer.end - Date.now()) / 1000; timer.paused = true; }
  render();
}

function curItem() { return run.w.items[run.i]; }
function curLog() { return run.log[run.i]; }

function enterStep() {
  stopTimer();
  if (run.phase === 'warmup' || run.phase === 'cooldown') {
    const list = run.phase === 'warmup' ? run.w.warmup : run.w.cooldown;
    const s = list[run.i];
    sfx.say(`${s.name}. ${s.secs} seconds`);
    startTimer(s.secs, { half: s.side, onEnd: () => { sfx.done(); nextStretch(); } });
  }
  render();
}

function nextStretch(delta = 1) {
  const list = run.phase === 'warmup' ? run.w.warmup : run.w.cooldown;
  run.i += delta;
  if (run.i < 0) run.i = 0;
  if (run.i >= list.length) {
    if (run.phase === 'warmup') {
      if (run.w.items.length) { run.phase = 'main'; run.i = 0; run.set = 0; run.mode = 'intro'; sfx.say(`Warm-up done. First up, ${EXERCISES[run.w.items[0].id].name}`); }
      else if (run.w.cooldown.length && !run.only) { run.phase = 'cooldown'; run.i = 0; }
      else return finishRun();
    } else { return finishRun(); }
  }
  saveDraft();
  enterStep();
}

function beginSet() {
  const it = curItem();
  const ex = EXERCISES[it.id];
  run.reps = it.format === 'emom' ? it.target[0] : 0;
  if (it.format === 'emom') { run.mode = 'emom'; run.round = 0; startEmomMinute(); return; }
  if (ex.mode === 'time') {
    run.mode = 'timed';
    const secs = it.target[1] * (ex.side ? 2 : 1);
    sfx.go(); sfx.say(`Go. ${ex.voice[0]}`);
    startTimer(secs, { half: ex.side, onEnd: () => { sfx.done(); logSet(it.target[1]); } });
    render();
    return;
  }
  run.mode = 'count';
  sfx.go();
  sfx.say(`Set ${run.set + 1}. ${ex.voice[0]}`);
  render();
}

function startEmomMinute() {
  const it = curItem();
  const ex = EXERCISES[it.id];
  run.round += 1;
  sfx.go();
  const side = ex.side ? (run.round % 2 ? ' Left hand.' : ' Right hand.') : '';
  sfx.say(`Round ${run.round}.${side} ${run.reps} reps`);
  startTimer(60, {
    onTick: (s) => { if (s === 30 && run.round === 1) sfx.say(ex.voice[1] || ex.voice[0]); },
    onEnd: () => {
      curLog().sets.push({ reps: run.reps });
      if (run.round >= it.sets) { sfx.done(); sfx.say('Done. Rate your form'); run.mode = 'form'; saveDraft(); render(); }
      else { saveDraft(); startEmomMinute(); }
    },
  });
  render();
}

function logSet(reps) {
  const it = curItem();
  const ex = EXERCISES[it.id];
  curLog().sets.push({ reps });
  run.set += 1;
  saveDraft();
  if (run.set >= it.sets) { run.mode = 'form'; sfx.say('Last set done. How did your form feel?'); render(); return; }
  run.mode = 'rest';
  sfx.say('Rest');
  startTimer(ex.rest, { onEnd: () => beginSet() });
  render();
}

function rateForm(f) {
  curLog().form = f;
  if (f === 'pain') sfx.say('Noted. Skip anything that hurts. Lighter next time.');
  run.i += 1; run.set = 0; run.mode = 'intro';
  if (run.i >= run.w.items.length) {
    if (run.w.cooldown.length) { run.phase = 'cooldown'; run.i = 0; sfx.say('Strength work done. Time to stretch.'); saveDraft(); enterStep(); return; }
    return finishRun();
  }
  sfx.say(`Next, ${EXERCISES[curItem().id].name}`);
  saveDraft();
  render();
}

function skipExercise() {
  stopTimer();
  run.i += 1; run.set = 0; run.mode = 'intro';
  if (run.i >= run.w.items.length) { if (run.w.cooldown.length) { run.phase = 'cooldown'; run.i = 0; enterStep(); return; } return finishRun(); }
  saveDraft(); render();
}

function finishRun() {
  stopTimer();
  if (run.only) { run = null; sfx.keepAwake(false); render(); return; }
  run.phase = 'finish';
  run.mode = 'finish';
  run.duration = Math.round((Date.now() - run.started) / 1000);
  saveDraft();
  sfx.done();
  render();
}

function saveRun() {
  const notes = document.getElementById('notes')?.value || '';
  const prevBest = {};
  for (const s of state.sessions) for (const e of s.exercises) prevBest[e.id] = Math.max(prevBest[e.id] || 0, e.weight || 0);
  const exercises = run.log.filter((l) => l.sets.length).map((l) => ({ id: l.id, weight: l.weight, sets: l.sets, form: l.form || 'good', format: l.format }));
  const session = { id: `${state.deviceId}-${Date.now().toString(36)}`, updatedAt: Date.now(), date: new Date(run.started).toISOString(), dayKey: run.w.dayKey, level: run.w.level, durationSec: run.duration, rpe: run.rpe || null, notes, exercises };
  state.sessions.push(session);
  state.draft = null;
  persist();
  sync.putSession(session);
  const prs = exercises.filter((e) => e.weight && prevBest[e.id] !== undefined && e.weight > prevBest[e.id]).map((e) => EXERCISES[e.id].name);
  run = { phase: 'done', session, prs };
  sfx.keepAwake(false);
  chosenDay = null;
  render();
}

function renderRun() {
  const exitBtn = `<button class="link exit" data-act="quit">✕ End</button>`;
  if (run.phase === 'done') {
    const s = run.session;
    const next = s.exercises.map((e) => ({ e, sg: plan.suggest(state, e.id) }));
    return `<main class="screen run done"><h1>Workout saved</h1>
      <div class="stats"><div><b>${Math.round(s.durationSec / 60)}</b><span>minutes</span></div><div><b>${s.exercises.reduce((a, e) => a + e.sets.length, 0)}</b><span>sets</span></div><div><b>${Math.round(s.exercises.reduce((a, e) => a + plan.volume(e), 0))}</b><span>${unit()} lifted</span></div></div>
      ${run.prs.length ? `<div class="card ok"><h3>New heaviest bell</h3><p>${run.prs.join(', ')}</p></div>` : ''}
      <section class="card"><h3>Next time</h3><ul class="next">${next.map(({ e, sg }) => `<li><b>${EXERCISES[e.id].name}</b>: ${wt(sg.weight)}${sg.up ? ' ▲' : ''}<br><span class="small">${esc(sg.why)}</span></li>`).join('')}</ul></section>
      <button class="big" data-act="close-run">Done</button></main>`;
  }
  if (run.phase === 'finish') {
    return `<main class="screen run">${exitBtn}<h1>Nice work</h1><p>${mmss(run.duration)} total.</p>
      <h3>How hard was that overall?</h3>
      <div class="rpe">${[...Array(10)].map((_, i) => `<button data-act="rpe" data-v="${i + 1}" class="${run.rpe === i + 1 ? 'on' : ''}">${i + 1}</button>`).join('')}</div>
      <p class="small">1–4 easy · 5–7 solid work · 8–9 very hard · 10 all-out. Most sessions should land 6–8.</p>
      <textarea id="notes" placeholder="Notes: how you slept, anything that felt off, what to remember next time"></textarea>
      <button class="big" data-act="save-run">Save workout</button></main>`;
  }
  if (run.phase === 'warmup' || run.phase === 'cooldown') {
    const list = run.phase === 'warmup' ? run.w.warmup : run.w.cooldown;
    const s = list[run.i];
    return `<main class="screen run">${exitBtn}
      <div class="eyebrow">${run.phase === 'warmup' ? 'Warm-up stretch' : 'Cool-down stretch'} · ${run.i + 1} of ${list.length}</div>
      <h1>${s.name}</h1><p class="lead">${s.how}</p>
      <div class="clock" id="clock">${mmss(timer ? timer.left : s.secs)}</div><div class="bar"><i id="clockbar"></i></div>
      ${s.side ? '<p class="small center">Switch sides at the beep halfway.</p>' : ''}
      <div class="row ctl"><button data-act="prev-stretch">‹ Back</button><button data-act="pause">${timer?.paused ? 'Resume' : 'Pause'}</button><button data-act="next-stretch">Skip ›</button></div>
      ${run.phase === 'warmup' ? '<button class="link" data-act="skip-warm">Skip the rest of the warm-up</button>' : ''}
      <p class="small center">Next: ${list[run.i + 1]?.name || (run.phase === 'warmup' ? (run.w.items[0] ? EXERCISES[run.w.items[0].id].name : 'Cool-down') : 'Finish')}</p></main>`;
  }
  // main block
  const it = curItem();
  const ex = EXERCISES[it.id];
  const log = curLog();
  const head = `${exitBtn}<div class="eyebrow">Exercise ${run.i + 1} of ${run.w.items.length}${it.format === 'emom' ? ' · EMOM' : ` · set ${Math.min(run.set + 1, it.sets)} of ${it.sets}`}</div><h1>${ex.name}</h1>`;
  const bells = !ex.bodyweight ? `<div class="bells small-bells">${plan.ownedBells(state).map((b) => `<button data-act="setbell" data-v="${b}" class="${log.weight === b ? 'on' : ''}">${b}</button>`).join('')}<span>${unit()}</span></div>` : '';
  if (run.mode === 'intro') {
    const fmt = it.format === 'emom'
      ? `Every minute on the minute for ${it.sets} minutes: ${it.target[0]} reps${ex.side ? ', switching hands each minute' : ''}. Rest for whatever is left of the minute.`
      : `${it.sets} sets of ${repsLabel(ex, it.target)}. Rest ${ex.rest} sec between sets.`;
    return `<main class="screen run">${head}<p class="lead">${fmt}</p>
      ${!ex.bodyweight ? `<h3>Bell</h3>${bells}<p class="small">${esc(it.why)}</p>` : ''}
      <details class="card cuebox" ${plan.historyFor(state, it.id).length < 3 ? 'open' : ''}><summary>Form cues</summary>${cues(ex)}</details>
      <div class="row"><button class="ghost" data-act="mirror" data-v="${it.id}">Camera mirror</button><button class="ghost" data-act="skip-ex">Skip move</button></div>
      <button class="big" data-act="begin">${it.format === 'emom' ? 'Start the clock' : 'Start set 1'}</button></main>`;
  }
  if (run.mode === 'count') {
    return `<main class="screen run">${head}
      <p class="target">Target ${repsLabel(ex, it.target)} · ${wt(log.weight)}</p>
      <button class="counter" data-act="rep"><b>${run.reps}</b><span>tap each rep${ex.side ? ' (count one side, then match the other)' : ''}</span></button>
      <div class="row"><button data-act="unrep">− 1</button><button class="ghost" data-act="cues-pop">Cues</button></div>
      <div class="cue-strip">${ex.voice.map((v) => `<span>${v}</span>`).join('')}</div>
      <button class="big" data-act="logset">Log ${run.reps} reps</button></main>`;
  }
  if (run.mode === 'timed') {
    return `<main class="screen run">${head}<p class="target">${repsLabel(ex, it.target)} · ${wt(log.weight)}</p>
      <div class="clock" id="clock">${mmss(timer ? timer.left : 0)}</div><div class="bar"><i id="clockbar"></i></div>
      ${ex.side ? '<p class="small center">Switch sides at the halfway beep.</p>' : ''}
      <div class="cue-strip">${ex.voice.map((v) => `<span>${v}</span>`).join('')}</div>
      <div class="row ctl"><button data-act="pause">${timer?.paused ? 'Resume' : 'Pause'}</button><button data-act="end-timed">Stop early</button></div></main>`;
  }
  if (run.mode === 'rest') {
    const last = log.sets[log.sets.length - 1];
    return `<main class="screen run rest">${head}<div class="eyebrow">Rest</div>
      <div class="clock" id="clock">${mmss(timer ? timer.left : ex.rest)}</div><div class="bar"><i id="clockbar"></i></div>
      <p class="center">Last set: ${last.reps}${ex.mode === 'time' ? ' sec' : ' reps'} · next is set ${run.set + 1} of ${it.sets}</p>
      <div class="row ctl"><button data-act="rest-adj" data-v="-15">−15 s</button><button data-act="pause">${timer?.paused ? 'Resume' : 'Pause'}</button><button data-act="rest-adj" data-v="15">+15 s</button></div>
      <p class="small">Change the bell for the next set if needed:</p>${bells}
      <button class="big" data-act="begin">Go now</button></main>`;
  }
  if (run.mode === 'emom') {
    return `<main class="screen run">${head}
      <p class="target">Round ${run.round} of ${it.sets}${ex.side ? (run.round % 2 ? ' · left hand' : ' · right hand') : ''} · ${wt(log.weight)}</p>
      <div class="clock" id="clock">${mmss(timer ? timer.left : 60)}</div><div class="bar"><i id="clockbar"></i></div>
      <p class="center">Do <b>${run.reps}</b> reps, rest the remainder of the minute.</p>
      <div class="row"><button data-act="emom-reps" data-v="-1">− rep</button><button data-act="emom-reps" data-v="1">+ rep</button></div>
      <div class="cue-strip">${ex.voice.map((v) => `<span>${v}</span>`).join('')}</div>
      <div class="row ctl"><button data-act="pause">${timer?.paused ? 'Resume' : 'Pause'}</button><button data-act="emom-stop">End here</button></div></main>`;
  }
  if (run.mode === 'form') {
    return `<main class="screen run">${head}<h2>How did your form feel?</h2>
      <p class="small">Be honest. This decides whether the bell goes up next time.</p>
      <div class="forms">
        <button data-act="form" data-v="good"><b>Solid</b><span>Every rep looked like the cues</span></button>
        <button data-act="form" data-v="shaky"><b>Shaky</b><span>Some reps broke down</span></button>
        <button data-act="form" data-v="pain" class="bad"><b>Pain</b><span>Something hurt (not just muscle burn)</span></button>
      </div></main>`;
  }
  return '';
}

function afterRun() {
  if (timer) tickTimer();
}

// ---------------- Camera mirror ----------------

let stream = null;
async function openMirror(id) {
  const ex = EXERCISES[id];
  const ov = document.createElement('div');
  ov.className = 'mirror';
  ov.innerHTML = `<video autoplay playsinline muted></video>
    <div class="mirror-ui"><div class="mirror-top"><b>${ex.name}</b><button data-act="close-mirror">Close</button></div>
    <div class="mirror-tip">Prop the phone side-on at hip height to check your back angle, or face-on to check knees and the bell path.</div>
    <div class="cue-strip">${ex.voice.map((v) => `<span>${v}</span>`).join('')}</div>
    <div class="mirror-avoid">${ex.avoid.map((a) => `<span>✕ ${a}</span>`).join('')}</div></div>`;
  document.body.appendChild(ov);
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user' }, audio: false });
    ov.querySelector('video').srcObject = stream;
  } catch (e) {
    ov.querySelector('.mirror-tip').textContent = 'Camera not available. Allow camera access for this site, or use a mirror and the cues below.';
  }
}
function closeMirror() {
  if (stream) stream.getTracks().forEach((t) => t.stop());
  stream = null;
  document.querySelector('.mirror')?.remove();
}

// ---------------- Events ----------------

function toggleIn(arr, v) { const i = arr.indexOf(v); if (i >= 0) arr.splice(i, 1); else arr.push(v); }

document.addEventListener('click', (ev) => {
  const t = ev.target.closest('[data-act]');
  if (!t || t.tagName === 'SELECT' || t.type === 'file' || t.type === 'checkbox') return;
  const a = t.dataset.act, v = t.dataset.v;
  const p = state.profile;
  sfx.unlockAudio();
  switch (a) {
    case 'tab': tab = v; view = null; break;
    case 'ob-next': onboard.step++; break;
    case 'ob-back': onboard.step = Math.max(0, onboard.step - 1); break;
    case 'ob-finish': p.level = +v; p.onboarded = true; persist(); break;
    case 'quiz': onboard.quiz[t.dataset.k] = v; break;
    case 'units':
      if (p.units !== v) {
        const conv = (b) => { const target = v === 'kg' ? b / 2.2046 : b * 2.2046; return BELLS[v].reduce((x, y) => (Math.abs(y - target) < Math.abs(x - target) ? y : x)); };
        p.bells = [...new Set(p.bells.map(conv))];
        p.units = v;
      }
      persist(); break;
    case 'bell': toggleIn(p.bells, +v); persist(); break;
    case 'inj': toggleIn(p.injuries, v); persist(); break;
    case 'days': p.days = +v; persist(); break;
    case 'mins': p.minutes = +v; persist(); break;
    case 'level': p.level = +v; chosenDay = null; persist(); break;
    case 'day': chosenDay = +v; break;
    case 'ex': tab = 'library'; view = v; window.scrollTo(0, 0); break;
    case 'back': view = null; break;
    case 'start': startWorkout(+v); return;
    case 'stretch': startWorkout(0, v); return;
    case 'resume': run = { ...state.draft }; sfx.keepAwake(true); if (run.phase === 'warmup' || run.phase === 'cooldown') { enterStep(); return; } if (['count', 'rest', 'timed', 'emom'].includes(run.mode)) run.mode = 'intro'; break;
    case 'discard': if (confirmTap(t)) { state.draft = null; persist(); } else return; break;
    case 'quit':
      if (!confirmTap(t, 'Tap again to end')) return;
      stopTimer();
      if (run.only || !run.log || !run.log.some((l) => l.sets.length)) { run = null; state.draft = null; persist(); sfx.keepAwake(false); }
      else { finishRun(); return; }
      break;
    case 'prev-stretch': nextStretch(-1); return;
    case 'next-stretch': nextStretch(1); return;
    case 'skip-warm': run.i = run.w.warmup.length - 1; nextStretch(1); return;
    case 'pause': pauseTimer(); return;
    case 'begin': beginSet(); return;
    case 'rep': {
      run.reps += 1; sfx.tick(); sfx.vibrate(15);
      const ex = EXERCISES[curItem().id];
      if (p.cueVoice && run.reps % 5 === 0) sfx.say(ex.voice[(run.reps / 5) % ex.voice.length]);
      const b = t.querySelector('b'); if (b) { b.textContent = run.reps; document.querySelector('[data-act="logset"]').textContent = `Log ${run.reps} reps`; }
      return;
    }
    case 'unrep': run.reps = Math.max(0, run.reps - 1); break;
    case 'logset': stopTimer(); logSet(run.reps); return;
    case 'end-timed': {
      const it = curItem(); const ex = EXERCISES[it.id];
      const total = it.target[1] * (ex.side ? 2 : 1);
      const did = Math.round((total - Math.max(0, timer ? timer.left : 0)) / (ex.side ? 2 : 1));
      stopTimer(); logSet(did); return;
    }
    case 'rest-adj': if (timer) { timer.end += +v * 1000; timer.total = Math.max(timer.total + +v, 1); } return;
    case 'setbell': curLog().weight = +v; saveDraft(); break;
    case 'emom-reps': run.reps = Math.max(1, run.reps + +v); break;
    case 'emom-stop': stopTimer(); run.mode = 'form'; saveDraft(); break;
    case 'form': rateForm(v); return;
    case 'skip-ex': skipExercise(); return;
    case 'cues-pop': { const ex = EXERCISES[curItem().id]; sfx.say(ex.steps.slice(0, 3).join(' ')); return; }
    case 'rpe': run.rpe = +v; { const n = document.getElementById('notes')?.value; render(); if (n) document.getElementById('notes').value = n; } return;
    case 'save-run': saveRun(); return;
    case 'close-run': run = null; tab = 'today'; break;
    case 'mirror': openMirror(v); return;
    case 'close-mirror': closeMirror(); return;
    case 'export': download(); return;
    case 'reset': if (confirmTap(t, 'Tap again: erases this device')) { sync.signOutNow(); store.reset(); state = store.load(); profHash = profKey(); onboard = { step: 0, quiz: {} }; } else return; break;
    case 'signin': sync.signIn(); return;
    case 'signout': sync.signOutNow(); return;
    case 'delsession': if (confirmTap(t, 'Tap again to delete')) { state.sessions = state.sessions.filter((s) => s.id !== v); { const at = Date.now(); state.deleted.push({ id: v, at }); sync.deleteSession(v, at); } persist(); } else return; break;
    default: return;
  }
  render();
});

// Two-tap confirm instead of pop-up dialogs.
function confirmTap(el, msg = 'Tap again to confirm') {
  if (el.dataset.armed) return true;
  el.dataset.armed = '1';
  const old = el.textContent;
  el.textContent = msg;
  setTimeout(() => { if (el.isConnected) { delete el.dataset.armed; el.textContent = old; } }, 3000);
  return false;
}

document.addEventListener('change', (ev) => {
  const t = ev.target;
  if (t.dataset.act === 'toggle') {
    state.profile[t.dataset.v] = t.checked;
    sfx.configure({ sound: state.profile.sound, voice: state.profile.voice });
    persist();
  } else if (t.dataset.act === 'histex') { histEx = t.value; render(); }
  else if (t.dataset.act === 'import' && t.files[0]) {
    t.files[0].text().then((txt) => {
      try { state = store.importJSON(txt); persist(); state.sessions.forEach((x) => sync.putSession(x)); alertMsg(`Loaded ${state.sessions.length} workouts.`); } catch (e) { alertMsg(e.message); }
      render();
    });
  }
});

function alertMsg(m) {
  const d = document.createElement('div');
  d.className = 'toast'; d.textContent = m;
  document.body.appendChild(d);
  setTimeout(() => d.remove(), 3000);
}

function download() {
  const blob = new Blob([store.exportJSON(state)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `workout-coach-backup-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

window.addEventListener('resize', () => { if (!run && (tab === 'history' || view)) render(); });

if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js');

render();

sync.start({
  getState: () => state,
  applyRemote: ({ sessions, profile, deleted }) => {
    if (sessions) state.sessions = sessions;
    if (profile) state.profile = profile;
    if (deleted) state.deleted = deleted;
    profHash = profKey();
    store.save(state);
    sfx.configure({ sound: state.profile.sound, voice: state.profile.voice });
    if (!run) render();
  },
  onStatus: () => { if (!run && (tab === 'settings' || !state.profile.onboarded)) render(); },
}).catch((e) => console.warn('sync off', e));
