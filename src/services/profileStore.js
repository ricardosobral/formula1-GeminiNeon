import {
  doc,
  getDoc,
  setDoc,
  addDoc,
  deleteDoc,
  collection,
  query,
  orderBy,
  limit,
  getDocs,
  serverTimestamp,
  Timestamp,
} from 'firebase/firestore';
import {
  auth,
  db,
  googleProvider,
  isFirebaseConfigured,
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult,
  signOut,
  onAuthStateChanged,
} from './firebase.js';

export const F1_POINTS_TABLE = [25, 18, 15, 12, 10, 8, 6, 4, 2, 1];
export const DEFAULT_TRACK_ID = 'interlagos';
export const DEFAULT_TRACK_NAME = 'Autódromo José Carlos Pace';

const LOCAL_HISTORY_KEY = 'f1_gn_race_history_v1';
const LOCAL_DRIVER_KEY = 'f1_gn_driver_card_v1';
const LOCAL_CAREER_KEY = 'f1_gn_career_v1';

export function pointsForPosition(pos) {
  return pos >= 1 && pos <= F1_POINTS_TABLE.length ? F1_POINTS_TABLE[pos - 1] : 0;
}

function defaultDriverCard(user = null) {
  const rawName = (user?.displayName || 'Driver').trim().slice(0, 48);
  const parts = rawName.toUpperCase().replace(/[^A-Z ]/g, '').trim().split(/\s+/).filter(Boolean);
  const codeBase = parts.length > 1 ? parts[parts.length - 1] : (parts[0] || 'YOU');
  const code = codeBase.slice(0, 3).padEnd(3, 'X');
  return {
    name: rawName,
    code: user ? code : 'YOU',
    number: 12,
    nationality: 'BRA',
    teamName: 'Brasil GP',
    livery: 'brasil',
    portraitUrl: user?.photoURL || null,
    helmetUrl: null,      // Phase 3: Nano Banana generated helmet wrap
    teamBadgeUrl: null,   // Phase 3: Nano Banana generated team crest
  };
}

function defaultCareerState() {
  return {
    season: 1,
    round: 1,
    points: 0,
    racesCompleted: 0,
    wins: 0,
    podiums: 0,
    poles: 0,
    fastestLaps: 0,
    reputation: 10,
    unlockedTracks: ['interlagos', 'imola', 'silverstone', 'monza', 'monaco'],
  };
}

function readJson(key, fallback) {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null;
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function writeJson(key, value) {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(key, JSON.stringify(value));
    }
  } catch {
    // ignore quota / private-browsing errors
  }
}

function sanitizeNumber(v, min, max, fallback) {
  return typeof v === 'number' && Number.isFinite(v) ? Math.max(min, Math.min(max, v)) : fallback;
}

function sanitizeInt(v, min, max, fallback) {
  return Math.round(sanitizeNumber(Number(v), min, max, fallback));
}

function sanitizeHttpUrl(raw, fallback = null) {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  if (trimmed.length === 0 || trimmed.length > 500) return fallback;
  return /^https?:\/\/[^\s]+$/i.test(trimmed) ? trimmed : fallback;
}

function sanitizeEmail(raw) {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim().slice(0, 160);
  return /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/.test(trimmed) ? trimmed : null;
}

function sanitizeLivery(raw) {
  if (typeof raw !== 'string') return 'brasil';
  const clean = raw.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 24);
  return clean.length >= 1 ? clean : 'brasil';
}

function sanitizeTrackId(raw) {
  if (typeof raw !== 'string') return DEFAULT_TRACK_ID;
  const clean = raw.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 32);
  return clean.length >= 2 ? clean : DEFAULT_TRACK_ID;
}

function sanitizeDriverCard(raw, user = null) {
  const base = defaultDriverCard(user);
  const d = raw && typeof raw === 'object' ? raw : {};
  const name = typeof d.name === 'string' && d.name.trim() ? d.name.trim().slice(0, 48) : base.name;
  const codeRaw = typeof d.code === 'string' ? d.code.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 3) : '';
  const code = codeRaw.length === 3 ? codeRaw : base.code;
  const natRaw = typeof d.nationality === 'string' ? d.nationality.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 3) : '';
  const basePortrait = sanitizeHttpUrl(base.portraitUrl, null);
  return {
    name,
    code,
    number: sanitizeInt(d.number, 1, 99, base.number),
    nationality: natRaw.length === 3 ? natRaw : base.nationality,
    teamName: typeof d.teamName === 'string' && d.teamName.trim() ? d.teamName.trim().slice(0, 36) : base.teamName,
    livery: ['brasil', 'crimson', 'papaya', 'silver', 'cobalt', 'aston', 'alpine', 'williams', 'haas', 'sauber'].includes(d.livery) ? d.livery : base.livery,
    portraitUrl: sanitizeHttpUrl(d.portraitUrl, basePortrait),
    helmetUrl: sanitizeHttpUrl(d.helmetUrl, null),
    teamBadgeUrl: sanitizeHttpUrl(d.teamBadgeUrl, null),
  };
}

function sanitizeCareer(raw) {
  const base = defaultCareerState();
  const c = raw && typeof raw === 'object' ? raw : {};
  const tracks = Array.isArray(c.unlockedTracks)
    ? c.unlockedTracks.filter((t) => typeof t === 'string' && t.length >= 2 && t.length <= 32).slice(0, 32)
    : base.unlockedTracks;
  if (!tracks.includes('interlagos')) tracks.unshift('interlagos');
  if (!tracks.includes('imola')) tracks.push('imola');
  if (!tracks.includes('silverstone')) tracks.push('silverstone');
  if (!tracks.includes('monza')) tracks.push('monza');
  if (!tracks.includes('monaco')) tracks.push('monaco');
  return {
    season: sanitizeInt(c.season, 1, 99, base.season),
    round: sanitizeInt(c.round, 1, 30, base.round),
    points: sanitizeInt(c.points, 0, 100000, base.points),
    racesCompleted: sanitizeInt(c.racesCompleted, 0, 100000, base.racesCompleted),
    wins: sanitizeInt(c.wins, 0, 100000, base.wins),
    podiums: sanitizeInt(c.podiums, 0, 100000, base.podiums),
    poles: sanitizeInt(c.poles, 0, 100000, base.poles),
    fastestLaps: sanitizeInt(c.fastestLaps, 0, 100000, base.fastestLaps),
    reputation: sanitizeInt(c.reputation, 0, 100, base.reputation),
    unlockedTracks: tracks,
  };
}

function flattenGhostFrames(ghost) {
  if (!Array.isArray(ghost) || ghost.length === 0) return null;
  // Convert nested [[t,x,y,z,yaw,rp,rb], ...] to 1D numeric array (Firestore rejects nested arrays)
  let flat;
  if (Array.isArray(ghost[0])) {
    flat = [];
    for (let i = 0; i < ghost.length; i++) {
      const r = ghost[i];
      if (!Array.isArray(r) || r.length < 7) continue;
      for (let k = 0; k < 7; k++) {
        flat.push(typeof r[k] === 'number' && Number.isFinite(r[k]) ? r[k] : 0);
      }
    }
  } else {
    flat = ghost.map((v) => (typeof v === 'number' && Number.isFinite(v) ? v : 0));
  }
  return flat.length >= 140 && flat.length <= 20000 ? flat : null;
}

function unflattenGhostFrames(ghost) {
  if (!Array.isArray(ghost) || ghost.length === 0) return null;
  if (Array.isArray(ghost[0])) return ghost;
  if (ghost.length < 140) return null;
  const out = [];
  for (let i = 0; i + 6 < ghost.length; i += 7) {
    out.push([ghost[i], ghost[i + 1], ghost[i + 2], ghost[i + 3], ghost[i + 4], ghost[i + 5], ghost[i + 6]]);
  }
  return out;
}

function toIsoDate(ts) {
  if (!ts) return new Date().toISOString();
  if (typeof ts === 'string') return ts;
  if (ts instanceof Timestamp) return ts.toDate().toISOString();
  if (typeof ts.toDate === 'function') return ts.toDate().toISOString();
  return new Date().toISOString();
}

/**
 * Unified localStorage + Firebase Auth/Firestore cloud store.
 * - Offline / guest mode works identically via localStorage.
 * - Signing in with Google automatically merges settings, best laps/ghosts (strictly keeping the faster lap!),
 *   race history, driver identity card (Phase 3 Nano Banana ready), and career stats (Phase 4 ready).
 */
export class ProfileStore {
  constructor() {
    this.configured = isFirebaseConfigured;
    this.user = null;
    this.syncState = isFirebaseConfigured ? 'guest' : 'offline'; // 'offline' | 'guest' | 'syncing' | 'synced' | 'error'
    this.lastSyncError = null;
    this.driver = sanitizeDriverCard(readJson(LOCAL_DRIVER_KEY, null));
    this.career = sanitizeCareer(readJson(LOCAL_CAREER_KEY, null));
    this.history = Array.isArray(readJson(LOCAL_HISTORY_KEY, [])) ? readJson(LOCAL_HISTORY_KEY, []) : [];
    this.trackRecords = {}; // keyed by `${trackId}_${handling}`
    this._hasCreatedDoc = false;
    this._hydratePromise = null;
    this._settingsTimer = null;
    this._pendingSettings = null;
    this._listeners = new Set();
    this._hooks = {
      collectSettings: null,
      applySettings: null,
      readLocalPB: null,
      writeLocalPB: null,
    };
  }

  bindHooks(hooks) {
    Object.assign(this._hooks, hooks);
  }

  subscribe(fn) {
    this._listeners.add(fn);
    fn(this.getSnapshot());
    return () => this._listeners.delete(fn);
  }

  getSnapshot() {
    return {
      configured: this.configured,
      user: this.user
        ? {
            uid: this.user.uid,
            displayName: this.user.displayName || this.driver.name,
            email: this.user.email || '',
            photoURL: this.user.photoURL || this.driver.portraitUrl || null,
          }
        : null,
      syncState: this.syncState,
      syncError: this.lastSyncError ? { ...this.lastSyncError } : null,
      driver: { ...this.driver },
      career: { ...this.career },
      history: this.history.slice(0, 40),
      trackRecords: { ...this.trackRecords },
    };
  }

  _emit() {
    const snap = this.getSnapshot();
    for (const fn of this._listeners) {
      try {
        fn(snap);
      } catch (e) {
        console.warn('[ProfileStore] listener error', e);
      }
    }
  }

  _setSyncState(state, err = null) {
    this.syncState = state;
    if (state === 'error' && err) {
      this.lastSyncError = {
        code: String(err?.code || err?.name || 'sync-error').slice(0, 64),
        message: String(err?.message || err || 'Cloud sync failed').slice(0, 240),
      };
    } else if (state === 'synced' || state === 'guest' || state === 'offline') {
      this.lastSyncError = null;
    }
    this._emit();
  }

  init() {
    if (!this.configured || !auth) {
      this._setSyncState('offline');
      return;
    }
    // Resolve any mobile/popup-blocked redirect sign-in cleanly
    getRedirectResult(auth).catch((err) => {
      if (err?.code && err.code !== 'auth/no-current-user') {
        console.warn('[ProfileStore] redirect result warning:', err.code);
      }
    });
    onAuthStateChanged(auth, async (user) => {
      this.user = user || null;
      this._hasCreatedDoc = false;
      if (!user) {
        this._hydratePromise = null;
        this.driver = sanitizeDriverCard(readJson(LOCAL_DRIVER_KEY, null));
        this.career = sanitizeCareer(readJson(LOCAL_CAREER_KEY, null));
        this.history = Array.isArray(readJson(LOCAL_HISTORY_KEY, [])) ? readJson(LOCAL_HISTORY_KEY, []) : [];
        this._setSyncState('guest');
        return;
      }
      this._hydratePromise = this._hydrateFromCloud(user);
      await this._hydratePromise;
    });
  }

  async signInWithGoogle() {
    if (!this.configured || !auth || !googleProvider) {
      return { ok: false, reason: 'unconfigured' };
    }
    try {
      this._setSyncState('syncing');
      await signInWithPopup(auth, googleProvider);
      return { ok: true };
    } catch (err) {
      const code = err?.code || '';
      if (code === 'auth/popup-blocked' || code === 'auth/operation-not-supported-in-this-environment') {
        try {
          await signInWithRedirect(auth, googleProvider);
          return { ok: true, redirected: true };
        } catch (redirErr) {
          this._setSyncState('error', redirErr);
          return { ok: false, reason: redirErr?.code || 'redirect_failed', message: redirErr?.message };
        }
      }
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        this._setSyncState(this.user ? 'synced' : 'guest');
        return { ok: false, reason: 'cancelled' };
      }
      this._setSyncState('error', err);
      return { ok: false, reason: code || 'unknown', message: err?.message };
    }
  }

  async signOutUser() {
    if (!this.configured || !auth) return;
    if (this._settingsTimer) {
      clearTimeout(this._settingsTimer);
      this._settingsTimer = null;
    }
    await signOut(auth);
  }

  async _hydrateFromCloud(user) {
    this._setSyncState('syncing');
    try {
      const userRef = doc(db, 'users', user.uid);
      const snap = await getDoc(userRef);
      const localSettings = this._hooks.collectSettings ? this._hooks.collectSettings() : {};
      const localDriver = readJson(LOCAL_DRIVER_KEY, null);
      const localCareer = readJson(LOCAL_CAREER_KEY, null);
      const localHistory = Array.isArray(readJson(LOCAL_HISTORY_KEY, [])) ? readJson(LOCAL_HISTORY_KEY, []) : [];

      if (snap.exists()) {
        this._hasCreatedDoc = true;
        const data = snap.data() || {};
        this.driver = sanitizeDriverCard(data.driver || localDriver, user);
        if (!this.driver.portraitUrl && user.photoURL) {
          this.driver.portraitUrl = sanitizeHttpUrl(user.photoURL, null);
        }
        this.career = sanitizeCareer(data.career || localCareer);
        writeJson(LOCAL_DRIVER_KEY, this.driver);
        writeJson(LOCAL_CAREER_KEY, this.career);

        if (data.settings && typeof data.settings === 'object' && this._hooks.applySettings) {
          this._hooks.applySettings(data.settings);
        }
        await setDoc(
          userRef,
          {
            displayName: (user.displayName || this.driver.name || 'Driver').slice(0, 80),
            email: sanitizeEmail(user.email),
            photoURL: sanitizeHttpUrl(user.photoURL, null),
            lastLoginAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        );
      } else {
        // First-ever Google sign-in: seed cloud profile directly from current local settings & driver card!
        this.driver = sanitizeDriverCard(localDriver, user);
        this.career = sanitizeCareer(localCareer);
        writeJson(LOCAL_DRIVER_KEY, this.driver);
        writeJson(LOCAL_CAREER_KEY, this.career);
        await setDoc(userRef, {
          schemaVersion: 1,
          displayName: (user.displayName || this.driver.name || 'Driver').slice(0, 80),
          email: sanitizeEmail(user.email),
          photoURL: sanitizeHttpUrl(user.photoURL, null),
          driver: this.driver,
          settings: localSettings,
          career: this.career,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
          lastLoginAt: serverTimestamp(),
        });
        this._hasCreatedDoc = true;

        // Upload up to 10 local guest race history entries on first sign-in
        for (const item of localHistory.slice(0, 10)) {
          if (item && !item._synced) {
            await this._writeRaceDoc(user.uid, item).catch(() => {});
          }
        }
      }

      // Merge per-track Personal Bests & Ghosts across playable circuits (both simfun and pro!)
      for (const tId of ['interlagos', 'imola', 'silverstone', 'monza', 'monaco']) {
        for (const handling of ['simfun', 'pro']) {
          await this._mergeTrackRecord(user.uid, tId, handling);
        }
      }

      // Fetch recent 30 cloud race history records and reconcile career totals if prior career updates failed
      await this.refreshHistory();
      if (this.history.length > this.career.racesCompleted) {
        let sumPts = 0;
        let sumWins = 0;
        let sumPods = 0;
        let sumPoles = 0;
        let sumFL = 0;
        let sumRep = 10;
        for (const row of this.history) {
          const finishPos = sanitizeInt(row?.finishPos, 1, 20, 10);
          const startPos = sanitizeInt(row?.startPos, 1, 20, 5);
          sumPts += typeof row?.pointsAwarded === 'number' && Number.isFinite(row.pointsAwarded)
            ? row.pointsAwarded
            : pointsForPosition(finishPos);
          if (finishPos === 1) sumWins++;
          if (finishPos <= 3) sumPods++;
          if (startPos === 1) sumPoles++;
          if (typeof row?.fastestLap === 'number' && Number.isFinite(row.fastestLap) && row.fastestLap > 30) sumFL++;
          sumRep += finishPos === 1 ? 6 : finishPos <= 3 ? 4 : finishPos <= 6 ? 2 : 1;
        }
        this.career = sanitizeCareer({
          ...this.career,
          racesCompleted: Math.max(this.career.racesCompleted, this.history.length),
          points: Math.max(this.career.points, sumPts),
          wins: Math.max(this.career.wins, sumWins),
          podiums: Math.max(this.career.podiums, sumPods),
          poles: Math.max(this.career.poles, sumPoles),
          fastestLaps: Math.max(this.career.fastestLaps, sumFL),
          reputation: Math.max(this.career.reputation, Math.min(100, sumRep)),
        });
        writeJson(LOCAL_CAREER_KEY, this.career);
        await setDoc(
          userRef,
          {
            career: this.career,
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        );
      }

      this._setSyncState('synced');

      if (this._pendingSettings && !this._settingsTimer) {
        this.scheduleSettingsSync(this._pendingSettings);
      }
    } catch (err) {
      console.warn('[ProfileStore] cloud hydrate failed:', err);
      this._setSyncState('error', err);
    }
  }

  async _mergeTrackRecord(uid, trackId, handling) {
    const recId = `${trackId}_${handling}`;
    const recRef = doc(db, 'users', uid, 'trackRecords', recId);
    const localPB = this._hooks.readLocalPB ? this._hooks.readLocalPB(handling, trackId) : null;
    const cloudSnap = await getDoc(recRef);
    const cloudPB = cloudSnap.exists() ? cloudSnap.data() : null;

    const localBest = localPB && Number.isFinite(localPB.bestLap) ? localPB.bestLap : Infinity;
    const cloudBest = cloudPB && Number.isFinite(cloudPB.bestLap) ? cloudPB.bestLap : Infinity;

    if (cloudBest < localBest && cloudPB) {
      this.trackRecords[recId] = {
        trackId,
        handling,
        bestLap: cloudPB.bestLap,
        bestSectors: cloudPB.bestSectors || [null, null, null],
      };
      if (this._hooks.writeLocalPB) {
        this._hooks.writeLocalPB(handling, {
          bestLap: cloudPB.bestLap,
          bestSectors: cloudPB.bestSectors || [null, null, null],
          splits: cloudPB.splits || null,
          ghost: unflattenGhostFrames(cloudPB.ghost),
        }, trackId);
      }
    } else if (Number.isFinite(localBest) && localBest < cloudBest && localPB) {
      this.trackRecords[recId] = {
        trackId,
        handling,
        bestLap: localPB.bestLap,
        bestSectors: localPB.bestSectors || [null, null, null],
      };
      await this.saveTrackRecord(trackId, handling, localPB);
    } else if (Number.isFinite(cloudBest)) {
      this.trackRecords[recId] = {
        trackId,
        handling,
        bestLap: cloudBest,
        bestSectors: cloudPB?.bestSectors || [null, null, null],
      };
    }
  }

  /** Debounced cloud sync whenever any slider, toggle, or mixer channel changes */
  scheduleSettingsSync(settingsSnapshot) {
    if (!this.user || !db) return;
    this._pendingSettings = settingsSnapshot;
    if (!this._hasCreatedDoc) return; // Will flush once _hydrateFromCloud ensures users/{uid} exists
    if (this._settingsTimer) clearTimeout(this._settingsTimer);
    this._settingsTimer = setTimeout(async () => {
      const payload = this._pendingSettings;
      this._pendingSettings = null;
      this._settingsTimer = null;
      if (!this.user || !db || !payload || !this._hasCreatedDoc) return;
      try {
        this._setSyncState('syncing');
        await setDoc(
          doc(db, 'users', this.user.uid),
          {
            settings: payload,
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        );
        this._setSyncState('synced');
      } catch (err) {
        console.warn('[ProfileStore] settings sync error:', err);
        this._setSyncState('error', err);
      }
    }, 650);
  }

  async updateDriverCard(patch) {
    this.driver = sanitizeDriverCard({ ...this.driver, ...patch }, this.user);
    writeJson(LOCAL_DRIVER_KEY, this.driver);
    this._emit();
    if (!this.user || !db) return { ok: true, localOnly: true };
    if (!this._hasCreatedDoc && this._hydratePromise) {
      await this._hydratePromise;
    }
    if (!this._hasCreatedDoc) {
      return { ok: false, error: 'Profile document not initialized yet' };
    }
    try {
      this._setSyncState('syncing');
      await setDoc(
        doc(db, 'users', this.user.uid),
        {
          driver: this.driver,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
      this._setSyncState('synced');
      return { ok: true };
    } catch (err) {
      console.warn('[ProfileStore] driver update error:', err);
      this._setSyncState('error', err);
      return { ok: false, error: err?.message };
    }
  }

  async saveTrackRecord(trackId, handling, payload) {
    const safeTrackId = sanitizeTrackId(trackId);
    const mode = handling === 'pro' ? 'pro' : 'simfun';
    const recId = `${safeTrackId}_${mode}`;
    if (!payload || !Number.isFinite(payload.bestLap) || payload.bestLap <= 38 || payload.bestLap >= 600) return;

    const cleanSectors = Array.isArray(payload.bestSectors) && payload.bestSectors.length === 3
      ? payload.bestSectors.map((v) => (typeof v === 'number' && Number.isFinite(v) && v > 5 && v < 600 ? Math.round(v * 1000) / 1000 : null))
      : [null, null, null];
    const cleanSplits = Array.isArray(payload.splits) && payload.splits.length <= 100
      ? payload.splits.map((v) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v < 600 ? Math.round(v * 100) / 100 : 0))
      : null;
    const cleanGhost = flattenGhostFrames(payload.ghost);

    this.trackRecords[recId] = {
      trackId: safeTrackId,
      handling: mode,
      bestLap: Math.round(payload.bestLap * 1000) / 1000,
      bestSectors: cleanSectors,
    };
    this._emit();

    if (!this.user || !db) return;
    try {
      this._setSyncState('syncing');
      await setDoc(doc(db, 'users', this.user.uid, 'trackRecords', recId), {
        trackId: safeTrackId,
        handling: mode,
        bestLap: this.trackRecords[recId].bestLap,
        bestSectors: cleanSectors,
        splits: cleanSplits,
        ghost: cleanGhost,
        updatedAt: serverTimestamp(),
      });

      // Mirror best lap to public per-track global hotlap leaderboard
      const lbRef = doc(db, 'leaderboards', recId, 'entries', this.user.uid);
      const lbSnap = await getDoc(lbRef);
      const prevLbBest = lbSnap.exists() ? lbSnap.data()?.bestLap : Infinity;
      if (!(typeof prevLbBest === 'number' && prevLbBest < this.trackRecords[recId].bestLap)) {
        await setDoc(lbRef, {
          uid: this.user.uid,
          driverName: this.driver.name,
          driverCode: this.driver.code,
          driverNumber: this.driver.number,
          photoURL: sanitizeHttpUrl(this.driver.portraitUrl || this.user.photoURL, null),
          livery: sanitizeLivery(this.driver.livery),
          trackId: safeTrackId,
          handling: mode,
          bestLap: this.trackRecords[recId].bestLap,
          bestSectors: cleanSectors,
          updatedAt: serverTimestamp(),
        });
      }
      this._setSyncState('synced');
    } catch (err) {
      console.warn('[ProfileStore] trackRecord sync error:', err);
      this._setSyncState('error', err);
    }
  }

  async clearTrackRecord(trackId, handling) {
    const mode = handling === 'pro' ? 'pro' : 'simfun';
    const recId = `${trackId}_${mode}`;
    delete this.trackRecords[recId];
    this._emit();
    if (!this.user || !db) return;
    try {
      await Promise.allSettled([
        deleteDoc(doc(db, 'users', this.user.uid, 'trackRecords', recId)),
        deleteDoc(doc(db, 'leaderboards', recId, 'entries', this.user.uid)),
      ]);
    } catch {
      // ignore
    }
  }

  async recordCompletedRace(summary) {
    const pos = sanitizeInt(summary.finishPos, 1, 20, 10);
    const startPos = sanitizeInt(summary.startPos, 1, 20, 5);
    const pts = pointsForPosition(pos);
    const cleanLapTimes = Array.isArray(summary.lapTimes)
      ? summary.lapTimes
          .slice(0, 100)
          .map((v) => (typeof v === 'number' && Number.isFinite(v) && v > 0 && v < 36000 ? Math.round(v * 1000) / 1000 : 0))
      : [];
    const cleanSectors = Array.isArray(summary.bestSectors) && summary.bestSectors.length === 3
      ? summary.bestSectors.map((v) => (typeof v === 'number' && Number.isFinite(v) && v > 5 && v < 36000 ? Math.round(v * 1000) / 1000 : null))
      : [null, null, null];
    const cleanStints = Array.isArray(summary.stints)
      ? summary.stints.filter((s) => typeof s === 'string').map((s) => s.slice(0, 12)).slice(0, 51)
      : ['soft'];

    const entry = {
      trackId: sanitizeTrackId(summary.trackId),
      trackName: (summary.trackName || DEFAULT_TRACK_NAME).slice(0, 80),
      handling: summary.handling === 'pro' ? 'pro' : 'simfun',
      sessionType: ['race', 'trackday', 'timetrial', 'qualifying', 'career'].includes(summary.sessionType)
        ? summary.sessionType
        : 'race',
      aiLevel: String(summary.aiLevel || 'club').slice(0, 16),
      laps: sanitizeInt(summary.laps, 1, 100, 5),
      startPos,
      finishPos: pos,
      totalTime: Math.round(sanitizeNumber(summary.totalTime, 1, 35999, 60) * 1000) / 1000,
      fastestLap:
        typeof summary.fastestLap === 'number' && Number.isFinite(summary.fastestLap) && summary.fastestLap > 30 && summary.fastestLap < 600
          ? Math.round(summary.fastestLap * 1000) / 1000
          : null,
      bestSectors: cleanSectors,
      theoreticalBest:
        typeof summary.theoreticalBest === 'number' && Number.isFinite(summary.theoreticalBest) && summary.theoreticalBest > 30 && summary.theoreticalBest < 600
          ? Math.round(summary.theoreticalBest * 1000) / 1000
          : null,
      speedTrapKmh: sanitizeInt(summary.speedTrapKmh, 0, 450, 0),
      pitStops: sanitizeInt(summary.pitStops, 0, 50, 0),
      stints: cleanStints,
      penaltySec: Math.round(sanitizeNumber(summary.penaltySec, 0, 600, 0) * 10) / 10,
      trackLimits: sanitizeInt(summary.trackLimits, 0, 500, 0),
      contacts: sanitizeInt(summary.contacts, 0, 500, 0),
      weather: String(summary.weather || 'golden').slice(0, 24),
      livery: sanitizeLivery(summary.livery),
      pointsAwarded: pts,
      lapTimes: cleanLapTimes,
      createdAtIso: new Date().toISOString(),
    };

    // Update career totals locally immediately
    this.career = sanitizeCareer({
      ...this.career,
      racesCompleted: this.career.racesCompleted + 1,
      points: this.career.points + pts,
      wins: this.career.wins + (pos === 1 ? 1 : 0),
      podiums: this.career.podiums + (pos <= 3 ? 1 : 0),
      poles: this.career.poles + (startPos === 1 ? 1 : 0),
      fastestLaps: this.career.fastestLaps + (entry.fastestLap ? 1 : 0),
      reputation: Math.min(100, this.career.reputation + (pos === 1 ? 6 : pos <= 3 ? 4 : pos <= 6 ? 2 : 1)),
    });
    writeJson(LOCAL_CAREER_KEY, this.career);

    const localEntry = { ...entry, _synced: Boolean(this.user && db) };
    this.history = [localEntry, ...this.history].slice(0, 30);
    writeJson(LOCAL_HISTORY_KEY, this.history);
    this._emit();

    if (!this.user || !db) return;
    if (!this._hasCreatedDoc && this._hydratePromise) {
      await this._hydratePromise;
    }
    try {
      this._setSyncState('syncing');
      await this._writeRaceDoc(this.user.uid, entry);
      if (this._hasCreatedDoc) {
        await setDoc(
          doc(db, 'users', this.user.uid),
          {
            career: this.career,
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        );
      }
      this._setSyncState('synced');
    } catch (err) {
      console.warn('[ProfileStore] race history sync error:', err);
      this._setSyncState('error', err);
    }
  }

  async _writeRaceDoc(uid, entry) {
    const { createdAtIso: _omitIso, _synced: _omitSynced, id: _omitId, ...fields } = entry;
    await addDoc(collection(db, 'users', uid, 'raceHistory'), {
      ...fields,
      createdAt: serverTimestamp(),
    });
  }

  async refreshHistory() {
    if (!this.user || !db) return this.history;
    try {
      const q = query(
        collection(db, 'users', this.user.uid, 'raceHistory'),
        orderBy('createdAt', 'desc'),
        limit(30)
      );
      const snap = await getDocs(q);
      const rows = [];
      snap.forEach((d) => {
        const data = d.data() || {};
        rows.push({
          id: d.id,
          ...data,
          createdAtIso: toIsoDate(data.createdAt),
          _synced: true,
        });
      });
      this.history = rows;
      writeJson(LOCAL_HISTORY_KEY, this.history);
      this._emit();
      return rows;
    } catch (err) {
      console.warn('[ProfileStore] refreshHistory error:', err);
      return this.history;
    }
  }

  async fetchLeaderboard(trackId = DEFAULT_TRACK_ID, handling = 'simfun', maxRows = 25) {
    if (!this.configured || !db) return [];
    const mode = handling === 'pro' ? 'pro' : 'simfun';
    const boardId = `${trackId}_${mode}`;
    try {
      const q = query(
        collection(db, 'leaderboards', boardId, 'entries'),
        orderBy('bestLap', 'asc'),
        limit(Math.min(50, maxRows))
      );
      const snap = await getDocs(q);
      const rows = [];
      snap.forEach((d) => rows.push({ id: d.id, ...d.data() }));
      return rows;
    } catch (err) {
      console.warn('[ProfileStore] fetchLeaderboard error:', err);
      return [];
    }
  }
}

export const profileStore = new ProfileStore();
