/**
 * Formula 1 GeminiNeon — Google Cloud (GCP) Multiplayer Paddock Overlay Controller
 *
 * Handles:
 * - Public & Private lobby browser (live updates from Google Cloud Run WebSocket server)
 * - Smart low-population queue consolidation UI (locks extra public lobby creation below threshold)
 * - Private 6-character invite code creation, join-by-code & ?join=CODE URL deep-link
 * - AI grid-fill toggle, Collision policy toggle (Soft Contact + Auto-Ghost vs Ghost) and car damage,
 *   and Handling Parity control (Open + SF/PRO badge | Lock Sim-Fun | Lock Pro Sim)
 * - 10-slot live F1 starting grid preview, ready-up state, host config updates & sanitized paddock chat
 */

import { circuitWeather } from '../track/circuitWeather.js';
import { LIVERIES } from '../car/carModel.js';
import { saveCustomMpServerUrl } from './mpClient.js';

export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const TRACK_LABELS = {
  interlagos: 'Interlagos',
  imola: 'Imola',
  silverstone: 'Silverstone',
  monza: 'Monza',
  monaco: 'Monaco',
  spa: 'Spa',
};

const PARITY_LABELS = {
  open: 'OPEN (SF/PRO BADGE)',
  simfun: 'LOCKED: SIM-FUN',
  pro: 'LOCKED: PRO SIM',
};

const PARITY_TIPS = {
  open: 'Mixed handling allowed — keyboard/casual drivers can use Sim-Fun while wheel/gamepad pros run raw Pro Sim. Everyone shows an SF or PRO badge on the grid & results.',
  simfun: 'Strict parity — all racers are locked to Sim-Fun (catchable counter-steer stabilization & assist-friendly traction). Ideal for accessible public leagues.',
  pro: 'Strict raw parity — all racers are locked to Pro Sim (unassisted Pacejka slip & load transfer). Highest skill ceiling & spin risk.',
};

export class MultiplayerOverlay {
  constructor(mpClient, callbacks) {
    this.mp = mpClient;
    this.cb = callbacks; // { getDriverCard, getIdToken, onEnterRace, onReturnToMenu, showToast }
    this.isOpen = false;
    this.createDraft = {
      name: 'São Paulo GP — Open Race',
      visibility: 'public',
      trackId: 'interlagos',
      laps: 5,
      weather: 'golden',
      aiFill: true,
      aiDifficulty: 'club',
      collisions: 'soft',
      damage: 'off',
      penalties: 'low',
      qualifying: false,
      handlingParity: 'open',
    };
    this.pendingInviteCode = null;
    this.el = document.getElementById('mp-overlay');
    if (this.el && this.el.parentElement !== document.body) {
      document.body.appendChild(this.el);
    }
    this._bindDom();
    this._bindMpEvents();
  }

  _q(id) {
    return document.getElementById(id);
  }

  open(autoJoinCode = null) {
    if (!this.el) return;
    this.isOpen = true;
    this.el.classList.remove('hidden');
    if (autoJoinCode) {
      this.pendingInviteCode = String(autoJoinCode).toUpperCase().replace(/[^A-Z0-9]/g, '');
    }
    const urlInput = this._q('mp-server-url');
    if (urlInput) urlInput.value = this.mp.url || '';

    if (this.mp.status !== 'connected' && this.mp.status !== 'connecting') {
      this._connectWithAuth();
    } else if (this.pendingInviteCode && !this.mp.room) {
      const code = this.pendingInviteCode;
      this.pendingInviteCode = null;
      this.mp.joinRoomByCode(code, this.cb.getDriverCard());
    } else if (!this.mp.room) {
      this.mp.refreshLobbies();
    }
    this.render();
  }

  close() {
    if (!this.el) return;
    this.isOpen = false;
    this.el.classList.add('hidden');
  }

  async _connectWithAuth(customUrl) {
    const driver = this.cb.getDriverCard();
    let idToken = null;
    try {
      idToken = await this.cb.getIdToken();
    } catch {
      idToken = null;
    }
    this.mp.connect(customUrl ?? this.mp.url, driver, idToken);
  }

  _bindMpEvents() {
    this.mp.onEvent((evt) => {
      switch (evt.type) {
        case 'status':
          this.render();
          break;
        case 'welcome':
          if (this.pendingInviteCode && !this.mp.room) {
            const code = this.pendingInviteCode;
            this.pendingInviteCode = null;
            this.mp.joinRoomByCode(code, this.cb.getDriverCard());
          }
          this.render();
          break;
        case 'ping': {
          const el = this._q('mp-ping-pill');
          if (el) el.textContent = `${evt.rttMs} ms`;
          break;
        }
        case 'auth_ok':
        case 'lobby_list':
        case 'room_joined':
        case 'room_state':
        case 'room_left':
          this.render();
          break;
        case 'chat_msg':
          this._renderChatOnly();
          break;
        case 'error':
          this._showBanner(evt.message || 'Multiplayer request failed.', 'warn');
          this.render();
          break;
        case 'quali_start':
        case 'race_start':
          this.close();
          this.cb.onEnterRace(evt.room);
          break;
        default:
          break;
      }
    });
  }

  _showBanner(msg, kind = 'info') {
    const b = this._q('mp-banner');
    if (!b) return;
    b.textContent = msg;
    b.className = `mp-banner ${kind}`;
    b.classList.remove('hidden');
    clearTimeout(this._bannerTimer);
    this._bannerTimer = setTimeout(() => b.classList.add('hidden'), 5200);
  }

  _bindDom() {
    if (!this.el) return;

    this._q('btn-mp-close')?.addEventListener('click', () => {
      this.close();
      this.cb.onReturnToMenu?.();
    });
    this.el.addEventListener('click', (ev) => {
      if (ev.target === this.el) {
        this.close();
        this.cb.onReturnToMenu?.();
      }
      if (ev.target.closest('[data-mp-retry]')) {
        this._connectWithAuth();
      }
    });

    this._q('btn-mp-refresh')?.addEventListener('click', () => {
      if (this.mp.status === 'connected') this.mp.refreshLobbies();
      else this._connectWithAuth();
    });

    this._q('btn-mp-connect')?.addEventListener('click', () => {
      const val = (this._q('mp-server-url')?.value || '').trim();
      saveCustomMpServerUrl(val);
      this._connectWithAuth(val);
    });

    this._q('btn-mp-toggle-url')?.addEventListener('click', () => {
      this._q('mp-url-bar')?.classList.toggle('hidden');
    });

    // Join Private Lobby by 6-char code
    const joinByCode = () => {
      const code = (this._q('mp-join-code-input')?.value || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
      if (code.length < 4) {
        this._showBanner('Enter a 6-character invite code (e.g. F17K3M).', 'warn');
        return;
      }
      if (this.mp.status !== 'connected') {
        this.pendingInviteCode = code;
        this._connectWithAuth();
        return;
      }
      this.mp.joinRoomByCode(code, this.cb.getDriverCard());
    };
    this._q('btn-mp-join-code')?.addEventListener('click', joinByCode);
    this._q('mp-join-code-input')?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') joinByCode();
    });

    // Create Race Form pills
    const bindPills = (containerId, key, transform = (v) => v) => {
      const wrap = this._q(containerId);
      if (!wrap) return;
      wrap.addEventListener('click', (e) => {
        const btn = e.target.closest('button[data-val]');
        if (!btn) return;
        const val = transform(btn.dataset.val);
        this.createDraft[key] = val;
        if (key === 'trackId') {
          this.createDraft.weather = circuitWeather(val);
          for (const b of this._q('mp-weather-pills')?.querySelectorAll('button[data-val]') || []) {
            b.classList.toggle('active', b.dataset.val === this.createDraft.weather);
          }
          const nm = this._q('mp-room-name');
          if (nm && (!nm.dataset.edited || nm.dataset.edited === '0')) {
            const def =
              val === 'monaco'
                ? 'Monaco GP — Open Race'
                : val === 'monza'
                ? 'Italian GP — Open Race'
                : val === 'silverstone'
                ? 'British GP — Open Race'
                : val === 'imola'
                ? 'Imola GP — Open Race'
                : val === 'spa'
                ? 'Belgian GP — Open Race'
                : 'São Paulo GP — Open Race';
            nm.value = def;
            this.createDraft.name = def;
          }
        }
        for (const b of wrap.querySelectorAll('button[data-val]')) {
          b.classList.toggle('active', b === btn);
        }
        this.render();
      });
    };

    bindPills('mp-vis-pills', 'visibility');
    bindPills('mp-track-pills', 'trackId');
    bindPills('mp-laps-pills', 'laps', (v) => Number(v));
    bindPills('mp-weather-pills', 'weather');
    bindPills('mp-aifill-pills', 'aiFill', (v) => v === 'true');
    bindPills('mp-aidiff-pills', 'aiDifficulty');
    bindPills('mp-coll-pills', 'collisions');
    bindPills('mp-quali-pills', 'qualifying', (v) => v === 'true');
    bindPills('mp-damage-pills', 'damage');
    bindPills('mp-penalties-pills', 'penalties');
    bindPills('mp-parity-pills', 'handlingParity');

    const nameIn = this._q('mp-room-name');
    nameIn?.addEventListener('input', () => {
      nameIn.dataset.edited = '1';
      this.createDraft.name = nameIn.value.slice(0, 40);
    });

    this._q('btn-mp-create')?.addEventListener('click', () => {
      if (this.mp.status !== 'connected') {
        this._showBanner('Connect to the Google Cloud Run server first.', 'warn');
        return;
      }
      const cfg = {
        ...this.createDraft,
        name: (this._q('mp-room-name')?.value || this.createDraft.name || 'São Paulo GP').trim(),
      };
      this.mp.createRoom(cfg, this.cb.getDriverCard());
    });

    this._q('btn-mp-join-suggested')?.addEventListener('click', () => {
      const id = this.mp.directory?.suggestedRoomId;
      if (id) this.mp.joinRoomById(id, this.cb.getDriverCard());
    });

    // Dynamic click delegation for public lobby JOIN buttons
    this._q('mp-lobby-list')?.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-join-room]');
      if (!btn || btn.disabled) return;
      this.mp.joinRoomById(btn.dataset.joinRoom, this.cb.getDriverCard());
    });

    // Active Paddock (Waiting Room) actions
    this._q('btn-mp-leave')?.addEventListener('click', () => {
      this.mp.leaveRoom();
    });

    this._q('btn-mp-last-replay')?.addEventListener('click', () => {
      this.cb.onWatchLastReplay?.();
    });

    this._q('btn-mp-copy-invite')?.addEventListener('click', async () => {
      const code = this.mp.room?.code;
      if (!code) return;
      const shareUrl = `${window.location.origin}${window.location.pathname}?join=${code}`;
      try {
        await navigator.clipboard.writeText(shareUrl);
        this._showBanner(`Copied invite link (${code}) to clipboard!`, 'good');
      } catch {
        this._showBanner(`Invite code: ${code} — share ?join=${code}`, 'info');
      }
    });

    this._q('mp-my-compound')?.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-val]');
      if (!btn) return;
      const comp = btn.dataset.val;
      this.mp.updateDriver({ compound: comp });
      this.cb.onLocalCompoundChange?.(comp);
    });

    this._q('mp-my-handling')?.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-val]');
      if (!btn || btn.disabled) return;
      const h = btn.dataset.val;
      this.mp.updateDriver({ handling: h });
      this.cb.onLocalHandlingChange?.(h);
    });

    this._q('btn-mp-ready')?.addEventListener('click', () => {
      const me = this.mp.myPlayer;
      if (!me) return;
      this.mp.setReady(!me.ready, me.driver.compound);
    });

    this._q('btn-mp-start')?.addEventListener('click', () => {
      if (!this.mp.isHost) return;
      this.mp.startRace();
    });

    // Host inline config edits inside paddock
    const bindRoomSel = (id, key, transform = (v) => v) => {
      this._q(id)?.addEventListener('change', (e) => {
        if (!this.mp.isHost) return;
        this.mp.updateConfig({ [key]: transform(e.target.value) });
      });
    };
    bindRoomSel('mp-room-track', 'trackId');
    bindRoomSel('mp-room-laps', 'laps', Number);
    bindRoomSel('mp-room-weather', 'weather');
    bindRoomSel('mp-room-aifill', 'aiFill', (v) => v === 'true');
    bindRoomSel('mp-room-aidiff', 'aiDifficulty');
    bindRoomSel('mp-room-coll', 'collisions');
    bindRoomSel('mp-room-quali', 'qualifying', (v) => v === 'true');
    bindRoomSel('mp-room-damage', 'damage');
    bindRoomSel('mp-room-penalties', 'penalties');
    bindRoomSel('mp-room-parity', 'handlingParity');

    // Live paddock chat
    const sendChat = () => {
      const inp = this._q('mp-chat-input');
      if (!inp) return;
      const txt = inp.value.trim();
      if (!txt) return;
      inp.value = '';
      this.mp.sendChat(txt);
    };
    this._q('btn-mp-chat-send')?.addEventListener('click', sendChat);
    this._q('mp-chat-input')?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        sendChat();
      }
      e.stopPropagation();
    });
  }

  render() {
    if (!this.el) return;
    const statusDot = this._q('mp-conn-dot');
    const statusTxt = this._q('mp-conn-text');
    const onlinePill = this._q('mp-online-pill');
    const pingPill = this._q('mp-ping-pill');
    const authPill = this._q('mp-auth-pill');

    if (statusDot) {
      statusDot.className = `mp-dot ${this.mp.status}`;
    }
    if (statusTxt) {
      statusTxt.textContent =
        this.mp.status === 'connected'
          ? 'GCP CLOUD RUN LIVE'
          : this.mp.status === 'connecting'
          ? 'CONNECTING TO GCP…'
          : 'OFFLINE (LOCAL / UNCONFIGURED)';
    }
    if (onlinePill) {
      const n = this.mp.directory?.totalOnlineCount ?? (this.mp.room?.players?.length || 0);
      onlinePill.textContent = `${n} ONLINE`;
    }
    if (pingPill) {
      pingPill.textContent = this.mp.status === 'connected' ? `${Math.round(this.mp.rttMs)} ms` : '-- ms';
    }
    if (authPill) {
      authPill.textContent = this.mp.verified ? '✓ GOOGLE VERIFIED' : 'GUEST DRIVER';
      authPill.className = `mp-chip mono ${this.mp.verified ? 'verified' : ''}`;
    }

    const browserPane = this._q('mp-browser-view');
    const roomPane = this._q('mp-room-view');
    const inRoom = Boolean(this.mp.room && this.mp.status === 'connected');
    browserPane?.classList.toggle('hidden', inRoom);
    roomPane?.classList.toggle('hidden', !inRoom);

    if (inRoom) {
      this._renderRoomView();
    } else {
      this._renderBrowserView();
    }
  }

  _renderBrowserView() {
    const dir = this.mp.directory;
    const listEl = this._q('mp-lobby-list');
    const createBtn = this._q('btn-mp-create');
    const lockBox = this._q('mp-queue-lock');
    const lockMsg = this._q('mp-queue-lock-msg');
    const parityTip = this._q('mp-parity-tip');
    const aiDiffRow = this._q('mp-aidiff-group');

    if (parityTip) {
      parityTip.textContent = PARITY_TIPS[this.createDraft.handlingParity] || PARITY_TIPS.open;
    }
    if (aiDiffRow) {
      aiDiffRow.style.opacity = this.createDraft.aiFill ? '1' : '0.42';
      aiDiffRow.style.pointerEvents = this.createDraft.aiFill ? 'auto' : 'none';
    }

    // Low-population queue consolidation check!
    const isPublicCreate = this.createDraft.visibility === 'public';
    const publicLocked = Boolean(
      this.mp.status === 'connected' &&
      isPublicCreate &&
      dir &&
      dir.canCreatePublic === false
    );
    if (lockBox) lockBox.classList.toggle('hidden', !publicLocked);
    if (lockMsg && publicLocked) {
      lockMsg.textContent = dir.createPublicReason || 'Join the existing open public race below so players stay together!';
    }
    if (createBtn) {
      createBtn.disabled = this.mp.status !== 'connected' || publicLocked;
      createBtn.textContent = isPublicCreate
        ? (publicLocked ? 'JOIN OPEN RACE FIRST' : 'CREATE PUBLIC RACE')
        : 'CREATE PRIVATE RACE (CODE)';
    }

    if (!listEl) return;

    if (this.mp.status !== 'connected') {
      const isLocal = ['localhost', '127.0.0.1'].includes(window.location.hostname);
      const errHtml = this.mp.lastError ? `<p class="mp-empty-err">${escapeHtml(this.mp.lastError)}</p>` : '';
      const subHtml = isLocal
        ? `<p class="mp-empty-sub">Start the local server with <code>cd server && npm start</code> or point <strong>Server URL</strong> to a live multiplayer server.</p>`
        : `<p class="mp-empty-sub">Could not reach the multiplayer server right now. Check your connection or try reconnecting below.</p>`;
      listEl.innerHTML =
        `<div class="mp-empty">` +
          `<div class="mp-empty-title">Multiplayer Server Offline</div>` +
          `${errHtml}` +
          `${subHtml}` +
          `<button type="button" class="btn-acct-ghost mp-retry-btn" data-mp-retry="1">RETRY CONNECTION</button>` +
        `</div>`;
      return;
    }

    const rooms = dir?.rooms || [];
    if (rooms.length === 0) {
      listEl.innerHTML =
        `<div class="mp-empty">` +
          `<div class="mp-empty-title">No Open Public Races Right Now</div>` +
          `<p class="mp-empty-sub">Be the first on the grid! Configure a <strong>Public Race</strong> on the right (other racers will automatically join your lobby until ${dir?.minOnlineForExtraPublic ?? 10}+ players are online).</p>` +
        `</div>`;
      return;
    }

    listEl.innerHTML = rooms
      .map((r) => {
        const isOpen = r.status === 'lobby' && r.humanCount < r.maxPlayers;
        const statusCls = r.status === 'lobby' ? 'open' : 'racing';
        const statusLbl = r.status === 'lobby' ? 'IN PADDOCK' : r.status === 'lights' ? 'LIGHTS' : r.status === 'quali' || r.status === 'grid' ? 'QUALIFYING' : 'RACING';
        const trackLbl = TRACK_LABELS[r.trackId] || r.trackId;
        const aiLbl = r.aiFill ? `AI FILL (${String(r.aiDifficulty || 'club').toUpperCase()})` : 'HUMANS ONLY';
        const dmgLbl = r.damage === 'high' ? ' • HIGH DAMAGE' : r.damage === 'low' ? ' • LOW DAMAGE' : '';
        const collLbl = (r.collisions === 'ghost' ? 'GHOST' : r.collisions === 'realistic' ? 'REALISTIC' : 'SOFT CONTACT') + dmgLbl;
        const parLbl = PARITY_LABELS[r.handlingParity] || 'OPEN';
        const pitTag = r.laps >= 18 ? ' • 2-COMP' : '';
        return (
          `<div class="mp-lobby-card ${statusCls}">` +
            `<div class="mp-lc-main">` +
              `<div class="mp-lc-top">` +
                `<span class="mp-lc-status mono ${statusCls}">${statusLbl}</span>` +
                `<strong class="mp-lc-name">${escapeHtml(r.name)}</strong>` +
                `<span class="mp-lc-host mono">HOST: ${escapeHtml(r.hostCode)}</span>` +
              `</div>` +
              `<div class="mp-lc-tags mono">` +
                `<span>${trackLbl}</span>` +
                `<span>${r.qualifying ? 'QUALIFYING + ' : ''}${r.laps}L${pitTag}</span>` +
                `<span>${aiLbl}</span>` +
                `<span>${collLbl}</span>` +
                `<span>${parLbl}</span>` +
              `</div>` +
            `</div>` +
            `<div class="mp-lc-right">` +
              `<div class="mp-lc-seats mono"><strong>${r.humanCount}</strong>/${r.maxPlayers}</div>` +
              `<button class="mp-btn-join" data-join-room="${escapeHtml(r.id)}" ${isOpen ? '' : 'disabled'}>` +
                `${isOpen ? 'JOIN' : r.humanCount >= r.maxPlayers ? 'FULL' : 'LIVE'}` +
              `</button>` +
            `</div>` +
          `</div>`
        );
      })
      .join('');
  }

  _renderRoomView() {
    const room = this.mp.room;
    if (!room) return;
    const isHost = this.mp.isHost;
    const me = this.mp.myPlayer;
    const cfg = room.config;

    const titleEl = this._q('mp-room-title');
    if (titleEl) titleEl.textContent = cfg.name;
    const visBadge = this._q('mp-room-vis-badge');
    if (visBadge) {
      visBadge.textContent = cfg.visibility === 'private' ? 'PRIVATE' : 'PUBLIC';
      visBadge.className = `mp-chip mono ${cfg.visibility}`;
    }
    const codeEl = this._q('mp-room-code');
    if (codeEl) codeEl.textContent = room.code;
    const replayBtn = this._q('btn-mp-last-replay');
    if (replayBtn) {
      replayBtn.classList.toggle('hidden', !(this.cb.hasReplay && this.cb.hasReplay()));
    }

    // Sync host-editable selects (disabled for non-hosts)
    const setSel = (id, val) => {
      const s = this._q(id);
      if (!s) return;
      s.value = String(val);
      s.disabled = !isHost;
    };
    setSel('mp-room-track', cfg.trackId);
    setSel('mp-room-laps', cfg.laps);
    setSel('mp-room-weather', cfg.weather);
    setSel('mp-room-aifill', cfg.aiFill);
    setSel('mp-room-aidiff', cfg.aiDifficulty);
    setSel('mp-room-coll', cfg.collisions);
    setSel('mp-room-quali', Boolean(cfg.qualifying));
    setSel('mp-room-damage', cfg.damage || 'off');
    setSel('mp-room-penalties', cfg.penalties || 'low');
    setSel('mp-room-parity', cfg.handlingParity);

    // Local driver compound & handling pills
    const myComp = me?.driver.compound || 'soft';
    for (const b of this._q('mp-my-compound')?.querySelectorAll('button[data-val]') || []) {
      b.classList.toggle('active', b.dataset.val === myComp);
    }
    const myHand = me?.driver.handling || 'simfun';
    const handLocked = cfg.handlingParity === 'simfun' || cfg.handlingParity === 'pro';
    for (const b of this._q('mp-my-handling')?.querySelectorAll('button[data-val]') || []) {
      b.classList.toggle('active', b.dataset.val === myHand);
      b.disabled = handLocked;
    }
    const lockLbl = this._q('mp-my-handling-lock');
    if (lockLbl) {
      lockLbl.textContent = handLocked
        ? `LOCKED BY HOST (${cfg.handlingParity === 'pro' ? 'PRO SIM' : 'SIM-FUN'})`
        : 'OPEN • BADGE SHOWN ON GRID';
    }

    // 10-slot Starting Grid preview (Humans + AI Fill preview!)
    const gridEl = this._q('mp-grid-slots');
    if (gridEl) {
      const bySlot = new Map(room.players.map((p) => [p.slotId, p]));
      let html = '';
      for (let slot = 0; slot < room.maxPlayers; slot++) {
        const p = bySlot.get(slot);
        if (p) {
          const liv = LIVERIES[p.driver.livery] || LIVERIES.brasil;
          const compLetter = p.driver.compound === 'hard' ? 'H' : p.driver.compound === 'medium' ? 'M' : 'S';
          const hTag = p.driver.handling === 'pro' ? 'PRO' : 'SF';
          const isMe = p.id === this.mp.clientId;
          const safePhoto =
            typeof p.driver.photoURL === 'string' && /^https:\/\/[^\s<>"'`]+$/i.test(p.driver.photoURL)
              ? p.driver.photoURL
              : null;
          const avatarHtml = safePhoto
            ? `<span class="mp-slot-avatar" style="border-color:${liv.hexAccent}"><img src="${escapeHtml(safePhoto)}" alt="" referrerpolicy="no-referrer" onerror="this.remove();" /><span class="mp-slot-init mono">${escapeHtml((p.driver.code || 'DR').slice(0, 2))}</span></span>`
            : `<span class="mp-slot-avatar" style="border-color:${liv.hexAccent};background:radial-gradient(circle at 30% 25%, ${liv.hexAccent}55, rgba(15,23,42,0.95))"><span class="mp-slot-init mono">${escapeHtml((p.driver.code || 'DR').slice(0, 2))}</span></span>`;
          html +=
            `<div class="mp-slot human ${p.ready ? 'ready' : ''} ${isMe ? 'me' : ''}">` +
              `<span class="mp-slot-pos mono">P${slot + 1}</span>` +
              avatarHtml +
              `<span class="mp-slot-code mono">${escapeHtml(p.driver.code)}</span>` +
              `<span class="mp-slot-name">${escapeHtml(p.driver.name)}${p.isHost ? ' <em class="mp-host-tag mono">HOST</em>' : ''}${p.driver.verified ? ' <em class="v-ok" title="Verified Google Account">✓</em>' : ''}</span>` +
              `<span class="mp-slot-pill h-${p.driver.handling} mono">${hTag}</span>` +
              `<span class="res-comp sm ${p.driver.compound}">${compLetter}</span>` +
              `<span class="mp-slot-ping mono">${p.pingMs}ms</span>` +
              `<span class="mp-slot-state mono ${p.ready ? 'ok' : ''}">${p.ready ? 'READY ✓' : 'WAIT'}</span>` +
            `</div>`;
        } else if (cfg.aiFill) {
          html +=
            `<div class="mp-slot ai">` +
              `<span class="mp-slot-pos mono">P${slot + 1}</span>` +
              `<i class="mp-slot-dot ai-dot"></i>` +
              `<span class="mp-slot-code mono">AI</span>` +
              `<span class="mp-slot-name">AI Rival Bot (${escapeHtml(String(cfg.aiDifficulty).toUpperCase())})</span>` +
              `<span class="mp-slot-state mono">AUTO-FILL</span>` +
            `</div>`;
        } else {
          html +=
            `<div class="mp-slot empty">` +
              `<span class="mp-slot-pos mono">P${slot + 1}</span>` +
              `<span class="mp-slot-name">Open Human Seat</span>` +
            `</div>`;
        }
      }
      gridEl.innerHTML = html;
    }

    // Ready & Start buttons
    const readyBtn = this._q('btn-mp-ready');
    if (readyBtn && me) {
      readyBtn.textContent = me.ready ? '✓ READY (CLICK TO UNREADY)' : 'READY UP';
      readyBtn.classList.toggle('is-ready', me.ready);
    }
    const startBtn = this._q('btn-mp-start');
    if (startBtn) {
      startBtn.classList.toggle('hidden', !isHost);
      const readyCount = room.players.filter((p) => p.ready).length;
      const allReady = room.players.length > 0 && readyCount === room.players.length;
      startBtn.classList.toggle('all-ready', allReady);
      startBtn.textContent =
        room.players.length === 1 && cfg.aiFill
          ? 'START NOW (1 HUMAN + 9 AI)'
          : `START GRAND PRIX (${readyCount}/${room.players.length} READY)`;
    }

    this._renderChatOnly();
  }

  _renderChatOnly() {
    const box = this._q('mp-chat-log');
    if (!box || !this.mp.room) return;
    const msgs = this.mp.room.chat || [];
    box.innerHTML = msgs
      .map((m) =>
        m.system
          ? `<div class="mp-chat-line sys">${escapeHtml(m.text)}</div>`
          : `<div class="mp-chat-line"><strong class="mono">${escapeHtml(m.code)}:</strong> ${escapeHtml(m.text)}</div>`
      )
      .join('');
    box.scrollTop = box.scrollHeight;
  }
}
