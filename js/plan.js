// Plan builder and progression rules.
import { EXERCISES, SWAPS, WARMUP, COOLDOWN } from './data.js';

export const LEVELS = {
  1: { name: 'Foundations', blurb: 'Learn the hinge, squat, press and pull with good form. Swings unlock once your deadlift is solid.' },
  2: { name: 'Builder', blurb: 'Swings, cleans, presses and get-ups. Strength plus conditioning.' },
  3: { name: 'Strong', blurb: 'One-arm swings, snatches and rack work. Heavier bells and denser sessions.' },
};

// Each day is a list of [exerciseId, format]. format: 'sets' or 'emom'.
const TEMPLATES = {
  1: [
    { key: 'A', title: 'Hinge and Push', items: [['deadlift'], ['goblet_squat'], ['row'], ['floor_press'], ['dead_bug']] },
    { key: 'B', title: 'Core and Control', items: [['halo'], ['swing'], ['half_getup'], ['suitcase_carry'], ['plank'], ['glute_bridge']] },
  ],
  2: [
    { key: 'A', title: 'Swing and Press', items: [['swing', 'emom'], ['goblet_squat'], ['press'], ['row'], ['dead_bug']] },
    { key: 'B', title: 'Clean and Get Up', items: [['clean'], ['getup'], ['reverse_lunge'], ['kickstand_rdl'], ['suitcase_carry']] },
    { key: 'C', title: 'Conditioning', items: [['halo'], ['swing', 'emom'], ['floor_press'], ['glute_bridge'], ['plank']] },
  ],
  3: [
    { key: 'A', title: 'Power and Press', items: [['one_arm_swing', 'emom'], ['front_squat'], ['press'], ['row']] },
    { key: 'B', title: 'Snatch Day', items: [['snatch', 'emom'], ['getup'], ['clean'], ['reverse_lunge'], ['suitcase_carry']] },
    { key: 'C', title: 'Strength Endurance', items: [['swing', 'emom'], ['kickstand_rdl'], ['floor_press'], ['goblet_squat'], ['plank']] },
  ],
};

// How much fits in the time you have.
function budget(minutes) {
  if (minutes <= 15) return { sets: 2, max: 3, warm: 4, cool: 3, rounds: 6 };
  if (minutes <= 20) return { sets: 2, max: 4, warm: 5, cool: 4, rounds: 8 };
  if (minutes <= 30) return { sets: 3, max: 5, warm: 7, cool: 6, rounds: 10 };
  if (minutes <= 45) return { sets: 4, max: 5, warm: 9, cool: 8, rounds: 12 };
  return { sets: 4, max: 6, warm: 9, cool: 8, rounds: 15 };
}

export function daysFor(level) { return TEMPLATES[level] || TEMPLATES[1]; }

export function historyFor(state, exId) {
  return state.sessions.filter((s) => s.exercises.some((e) => e.id === exId))
    .map((s) => ({ date: s.date, ...s.exercises.find((e) => e.id === exId) }));
}

export function isUnlocked(state, exId) {
  const ex = EXERCISES[exId];
  if (!ex.unlock || state.profile.level > 1) return true;
  const good = historyFor(state, ex.unlock.after).filter((h) => h.form === 'good').length;
  return good >= ex.unlock.sessions;
}

export function unlockProgress(state, exId) {
  const ex = EXERCISES[exId];
  const good = historyFor(state, ex.unlock.after).filter((h) => h.form === 'good').length;
  return { good, need: ex.unlock.sessions, after: ex.unlock.after };
}

function resolve(state, id) {
  let cur = id;
  const notes = [];
  if (!isUnlocked(state, cur)) {
    const u = EXERCISES[cur].unlock;
    notes.push(`${EXERCISES[cur].name} unlocks after ${u.sessions} solid ${EXERCISES[u.after].name} sessions`);
    cur = u.after;
  }
  for (const area of state.profile.injuries || []) {
    const map = SWAPS[area];
    if (map && cur in map) {
      const was = cur;
      cur = map[cur];
      if (cur) notes.push(`${EXERCISES[was].name} swapped for ${EXERCISES[cur].name} (${area})`);
      else { notes.push(`${EXERCISES[was].name} skipped (${area})`); break; }
    }
  }
  return { id: cur, notes };
}

export function nextDayIndex(state) {
  const days = daysFor(state.profile.level);
  const done = state.sessions.filter((s) => s.level === state.profile.level).length;
  return done % days.length;
}

export function buildWorkout(state, dayIndex) {
  const p = state.profile;
  const day = daysFor(p.level)[dayIndex];
  const b = budget(p.minutes);
  const items = [];
  const notes = [];
  const seen = new Set();
  for (const [rawId, fmt] of day.items) {
    const r = resolve(state, rawId);
    notes.push(...r.notes);
    if (!r.id || seen.has(r.id)) continue;
    seen.add(r.id);
    const ex = EXERCISES[r.id];
    const format = fmt === 'emom' && ex.pattern === 'ballistic' ? 'emom' : 'sets';
    const sets = format === 'emom' ? b.rounds : (ex.pattern === 'mobility' ? 2 : b.sets);
    const s = suggest(state, r.id);
    items.push({ id: r.id, format, sets, target: format === 'emom' ? [ex.reps[0], ex.reps[0]] : ex.reps, weight: s.weight, why: s.why });
    if (items.length >= b.max) break;
  }
  const warm = pickTimed(WARMUP, b.warm * 60);
  const cool = pickTimed(COOLDOWN, b.cool * 60);
  // Drop moves from the end until it fits the time you have.
  while (items.length > 2 && estimate(items, warm, cool) > p.minutes + 3) items.pop();
  return { dayKey: day.key, title: day.title, level: p.level, items, warmup: warm, cooldown: cool, notes, estMin: estimate(items, warm, cool) };
}

function pickTimed(list, maxSecs) {
  const out = [];
  let t = 0;
  for (const s of list) {
    if (t + s.secs > maxSecs && out.length >= 3) continue;
    out.push(s);
    t += s.secs;
  }
  return out;
}

export function estimate(items, warm, cool) {
  let secs = warm.reduce((a, s) => a + s.secs + 5, 0) + cool.reduce((a, s) => a + s.secs + 5, 0);
  for (const it of items) {
    const ex = EXERCISES[it.id];
    if (it.format === 'emom') secs += it.sets * 60;
    else {
      const work = (ex.mode === 'time' ? it.target[1] : it.target[1] * 3) * (ex.side ? 2 : 1);
      secs += it.sets * (work + ex.rest) + 30;
    }
  }
  return Math.round(secs / 60);
}

// ---------- Weights and progression ----------

export function ownedBells(state) { return [...state.profile.bells].sort((a, b) => a - b); }

function defaultBell(state, exId) {
  const ex = EXERCISES[exId];
  const bells = ownedBells(state);
  if (ex.bodyweight || !bells.length) return 0;
  const n = bells.length;
  let i = { light: 0, medium: Math.floor((n - 1) / 2), heavy: n - 1 }[ex.bell] ?? 0;
  if (state.profile.level === 1 && ex.bell === 'heavy') i = Math.min(i, Math.ceil((n - 1) / 2));
  return bells[i];
}

export function suggest(state, exId) {
  const ex = EXERCISES[exId];
  if (ex.bodyweight) return { weight: 0, why: 'Bodyweight' };
  const bells = ownedBells(state);
  const hist = historyFor(state, exId);
  if (!hist.length) return { weight: defaultBell(state, exId), why: 'First time: a learning weight. Form first.' };
  const last = hist[hist.length - 1];
  const w = last.weight;
  const idx = bells.indexOf(w);
  const up = idx >= 0 ? bells[idx + 1] : bells.find((b) => b > w);
  const down = idx > 0 ? bells[idx - 1] : [...bells].reverse().find((b) => b < w);
  const lo = ex.reps[0], hi = ex.reps[1];
  const done = last.sets.map((s) => s.reps);
  if (last.form === 'pain') return { weight: down ?? w, why: 'You noted pain last time. Lighter bell, and stop if it hurts again.' };
  if (done.length && done.every((r) => r >= hi) && last.form === 'good') {
    if (up && up / w <= 1.35) return { weight: up, why: `You hit ${hi} on every set with good form. Move up a bell.`, up: true };
    if (up) return { weight: w, why: `Ready to progress, but ${up} is a big jump. Stay here and add a set, or slow the lowering.` };
    return { weight: w, why: 'Top of your bells. Add a set or slow the reps down.' };
  }
  if (last.form === 'shaky') return { weight: w, why: 'Form felt shaky last time. Same bell, own every rep.' };
  if (done.some((r) => r < lo)) {
    const prev = hist[hist.length - 2];
    if (prev && prev.weight === w && prev.sets.some((s) => s.reps < lo) && down) return { weight: down, why: 'Missed the rep range twice. Drop a bell and build back up.' };
    return { weight: w, why: `Same bell. Aim for at least ${lo} reps every set.` };
  }
  return { weight: w, why: `Same bell. Add a rep or two per set toward ${hi}.` };
}

// Suggest a level from the quick quiz.
export function assessLevel(a) {
  let s = 0;
  s += { never: 0, some: 2, lots: 4 }[a.experience] ?? 0;
  s += { no: 0, some: 1, yes: 2 }[a.pushups] ?? 0;
  s += { no: 0, yes: 1 }[a.plank] ?? 0;
  s += { no: 0, yes: 1 }[a.swing] ?? 0;
  if (s >= 7) return 3;
  if (s >= 4) return 2;
  return 1;
}

export function levelUpHint(state) {
  const p = state.profile;
  const atLevel = state.sessions.filter((s) => s.level === p.level).length;
  if (p.level === 1 && atLevel >= 12 && isUnlocked(state, 'swing')) return 'You have 12+ Foundations sessions and solid swings. Ready to try Builder (level 2) in Settings.';
  if (p.level === 2 && atLevel >= 18) return 'You have 18+ Builder sessions. If presses and get-ups feel smooth, try Strong (level 3) in Settings.';
  return '';
}

export function volume(entry) {
  const ex = EXERCISES[entry.id];
  if (!ex || ex.mode === 'time') return 0;
  return entry.sets.reduce((a, s) => a + (s.reps || 0) * (entry.weight || 0) * (ex.side ? 2 : 1), 0);
}
