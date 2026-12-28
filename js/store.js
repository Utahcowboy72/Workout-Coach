// Everything is saved only on this device (localStorage). Nothing is sent anywhere.
const KEY = 'workout-coach-v1';

const DEFAULT = {
  profile: {
    onboarded: false, units: 'lb', bells: [], level: 1, injuries: [], days: 3, minutes: 30,
    voice: true, sound: true, cueVoice: true,
  },
  sessions: [],
  deleted: [], // ids of deleted workouts, kept so a future sync can remove them everywhere
  deviceId: null,
  draft: null,
};

export function load() {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY));
    if (raw && raw.profile) return withDevice({ ...DEFAULT, ...raw, profile: { ...DEFAULT.profile, ...raw.profile } });
  } catch (e) { /* fall through */ }
  return withDevice(structuredClone(DEFAULT));
}

function withDevice(st) {
  if (!st.deviceId) st.deviceId = Math.random().toString(36).slice(2, 10);
  return st;
}

export function save(state) {
  localStorage.setItem(KEY, JSON.stringify(state));
}

export function exportJSON(state) {
  return JSON.stringify({ app: 'workout-coach', version: 1, exported: new Date().toISOString(), profile: state.profile, sessions: state.sessions, deleted: state.deleted }, null, 1);
}

export function importJSON(text) {
  const d = JSON.parse(text);
  if (!d || d.app !== 'workout-coach' || !Array.isArray(d.sessions)) throw new Error('Not a Workout Coach backup file');
  return withDevice({ ...structuredClone(DEFAULT), profile: { ...DEFAULT.profile, ...d.profile }, sessions: d.sessions, deleted: d.deleted || [] });
}

export function reset() { localStorage.removeItem(KEY); }
