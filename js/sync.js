// Optional cloud sync with Firebase (Google sign-in + Firestore).
// Each signed-in person can only read and write their own folder: users/{uid}/...
// The app keeps working offline; Firestore queues changes and sends them when online.
import { firebaseConfig } from './firebase-config.js';

let fb = null, auth = null, db = null, user = null;
let unsubs = [];
let h = null; // handlers from app.js
let pushTimer = null;
let status = 'off'; // off | signed-out | syncing | synced | error
let lastError = '';

export const available = () => !!(firebaseConfig && firebaseConfig.apiKey);
export const current = () => ({ user: user ? { email: user.email, name: user.displayName } : null, status, error: lastError });

function setStatus(s, err = '') { status = s; lastError = err; h && h.onStatus && h.onStatus(); }

export async function start(handlers) {
  h = handlers;
  if (!available()) return;
  setStatus('signed-out');
  fb = await import('./vendor/firebase.js');
  const app = fb.initializeApp(firebaseConfig);
  auth = fb.getAuth(app);
  await fb.setPersistence(auth, fb.browserLocalPersistence).catch(() => {});
  try {
    db = fb.initializeFirestore(app, { localCache: fb.persistentLocalCache({ tabManager: fb.persistentSingleTabManager() }) });
  } catch (e) {
    db = fb.initializeFirestore(app, {});
  }
  fb.getRedirectResult(auth).catch((e) => setStatus('error', e.message));
  fb.onAuthStateChanged(auth, async (u) => {
    unsubs.forEach((f) => f()); unsubs = [];
    user = u;
    if (!u) { setStatus('signed-out'); return; }
    try { await firstSync(); listen(); } catch (e) { setStatus('error', e.message); }
  });
}

export async function signIn() {
  if (!auth) return;
  const provider = new fb.GoogleAuthProvider();
  try {
    await fb.signInWithPopup(auth, provider);
  } catch (e) {
    if (['auth/popup-blocked', 'auth/operation-not-supported-in-this-environment', 'auth/cancelled-popup-request'].includes(e.code)) {
      await fb.signInWithRedirect(auth, provider);
    } else if (e.code !== 'auth/popup-closed-by-user') {
      setStatus('error', e.message);
    }
  }
}

export async function signOutNow() { if (auth) await fb.signOut(auth); }

const base = () => `users/${user.uid}`;
const sessionsCol = () => fb.collection(db, `${base()}/sessions`);
const deletedCol = () => fb.collection(db, `${base()}/deleted`);
const profileDoc = () => fb.doc(db, `${base()}/meta/profile`);

// Merge what is on this device with what is in the cloud, then upload anything missing.
async function firstSync() {
  setStatus('syncing');
  const st = h.getState();
  const [rs, rd, rp] = await Promise.all([fb.getDocs(sessionsCol()), fb.getDocs(deletedCol()), fb.getDoc(profileDoc())]);
  const remote = new Map(rs.docs.map((d) => [d.id, d.data()]));
  const deleted = new Map(st.deleted.map((d) => [d.id, d.at]));
  rd.docs.forEach((d) => deleted.set(d.id, d.data().at || Date.now()));
  const merged = new Map();
  for (const s of [...remote.values(), ...st.sessions]) {
    if (deleted.has(s.id)) continue;
    const have = merged.get(s.id);
    if (!have || (s.updatedAt || 0) > (have.updatedAt || 0)) merged.set(s.id, s);
  }
  const sessions = [...merged.values()].sort((a, b) => new Date(a.date) - new Date(b.date));
  let profile = st.profile;
  const remoteProfile = rp.exists() ? rp.data() : null;
  const useRemote = remoteProfile && (remoteProfile.updatedAt || 0) > (st.profile.updatedAt || 0) && remoteProfile.onboarded;
  if (useRemote || (remoteProfile && remoteProfile.onboarded && !st.profile.onboarded)) profile = { ...st.profile, ...remoteProfile };
  h.applyRemote({ sessions, profile, deleted: [...deleted].map(([id, at]) => ({ id, at })) });

  const batch = fb.writeBatch(db);
  let n = 0;
  for (const s of sessions) if (!remote.has(s.id) || (remote.get(s.id).updatedAt || 0) < (s.updatedAt || 0)) { batch.set(fb.doc(sessionsCol(), s.id), clean(s)); n++; }
  for (const [id, at] of deleted) {
    batch.set(fb.doc(deletedCol(), id), { at });
    if (remote.has(id)) batch.delete(fb.doc(sessionsCol(), id));
    n++;
  }
  if (profile.onboarded && (!remoteProfile || (remoteProfile.updatedAt || 0) < (profile.updatedAt || 0))) { batch.set(profileDoc(), clean(profile)); n++; }
  if (n) await batch.commit();
  setStatus('synced');
}

// Live updates from your other devices.
function listen() {
  unsubs.push(fb.onSnapshot(sessionsCol(), (snap) => {
    if (snap.metadata.hasPendingWrites) return;
    const st = h.getState();
    const dead = new Set(st.deleted.map((d) => d.id));
    const map = new Map(st.sessions.map((s) => [s.id, s]));
    let changed = false;
    snap.docChanges().forEach((c) => {
      const s = c.doc.data();
      if (c.type === 'removed') { if (map.delete(c.doc.id)) changed = true; return; }
      if (dead.has(s.id)) return;
      const have = map.get(s.id);
      if (!have || (s.updatedAt || 0) > (have.updatedAt || 0)) { map.set(s.id, s); changed = true; }
    });
    if (changed) h.applyRemote({ sessions: [...map.values()].sort((a, b) => new Date(a.date) - new Date(b.date)) });
    setStatus('synced');
  }, (e) => setStatus('error', e.message)));
  unsubs.push(fb.onSnapshot(profileDoc(), (d) => {
    if (!d.exists() || d.metadata.hasPendingWrites) return;
    const p = d.data();
    if ((p.updatedAt || 0) > (h.getState().profile.updatedAt || 0)) h.applyRemote({ profile: { ...h.getState().profile, ...p } });
  }, (e) => setStatus('error', e.message)));
}

const clean = (o) => JSON.parse(JSON.stringify(o)); // drop undefined values Firestore rejects

export function putSession(s) {
  if (!user) return;
  fb.setDoc(fb.doc(sessionsCol(), s.id), clean(s)).catch((e) => setStatus('error', e.message));
}

export function deleteSession(id, at) {
  if (!user) return;
  fb.setDoc(fb.doc(deletedCol(), id), { at }).catch((e) => setStatus('error', e.message));
  fb.deleteDoc(fb.doc(sessionsCol(), id)).catch(() => {});
}

export function putProfile(p) {
  if (!user || !p.onboarded) return;
  clearTimeout(pushTimer);
  pushTimer = setTimeout(() => fb.setDoc(profileDoc(), clean(p)).catch((e) => setStatus('error', e.message)), 1200);
}

export async function eraseCloud() {
  if (!user) return;
  const [rs] = await Promise.all([fb.getDocs(sessionsCol())]);
  const batch = fb.writeBatch(db);
  rs.docs.forEach((d) => batch.delete(d.ref));
  batch.delete(profileDoc());
  await batch.commit();
}
