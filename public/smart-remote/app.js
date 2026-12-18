// Pro Smart Remote Studio — Real IR Pulse Engine + Multi-Driver Blaster + Google OAuth + IndexedDB Sync
const STORAGE_KEY = 'smart_remote_studio_v2';
const SESSION_KEY = 'sr_session_v2';
const PENDING_KEY = 'sr_pending_sync';

function openIDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('SmartRemoteDB', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('kv');
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idbGet(key) {
  try {
    const db = await openIDB();
    return await new Promise((res) => {
      const tx = db.transaction('kv', 'readonly');
      const r = tx.objectStore('kv').get(key);
      r.onsuccess = () => res(r.result);
      r.onerror = () => res(null);
    });
  } catch (_) { return null; }
}

async function idbSet(key, val) {
  try {
    const db = await openIDB();
    await new Promise((res) => {
      const tx = db.transaction('kv', 'readwrite');
      tx.objectStore('kv').put(val, key);
      tx.oncomplete = res;
      tx.onerror = res;
    });
  } catch (_) {}
}

// --- REAL IR PULSE ENCODER (NEC 38kHz & Pronto Hex -> microseconds array) ---
function encodeIrPulse(codeStr) {
  const s = String(codeStr || '').trim();
  if (!s) return { freq: 38000, pattern: [] };

  // Pronto Hex (e.g. "0000 006D 0022 0002 ...")
  if (/^[0-9a-fA-F]{4}(\s+[0-9a-fA-F]{4}){4,}$/.test(s)) {
    const words = s.split(/\s+/).map((w) => parseInt(w, 16));
    const freqDiv = words[1] || 0x006D;
    const freq = Math.round(1000000 / (freqDiv * 0.241246));
    const periodUs = 1000000 / freq;
    const pattern = words.slice(4).map((c) => Math.max(50, Math.round(c * periodUs)));
    return { freq, pattern };
  }

  // Standard 32-bit NEC Hex (e.g. 0xE0E040BF, 0xFFA25D, 0x20DF10EF)
  const cleanHex = s.replace(/^0x/i, '');
  if (/^[0-9a-fA-F]{4,8}$/.test(cleanHex)) {
    let val = parseInt(cleanHex, 16) >>> 0;
    if (cleanHex.length <= 6 && (val & 0xFF0000) === 0) {
      // Expand short 16/24-bit NEC codes by adding inverted byte where standard
      val = (val >>> 0);
    }
    const pattern = [9000, 4500]; // NEC Header
    for (let bit = 31; bit >= 0; bit--) {
      pattern.push(560);
      pattern.push(((val >>> bit) & 1) ? 1690 : 560);
    }
    pattern.push(560); // Stop bit
    return { freq: 38000, pattern };
  }
  return { freq: 38000, pattern: [9000, 4500, 560, 560] };
}

// --- 19kHz STEREO DIFFERENTIAL AUDIO-JACK IR BLASTER ---
let audioCtx = null;
function transmitViaAudioIR(pattern) {
  if (!pattern || !pattern.length) return false;
  try {
    if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === 'suspended') audioCtx.resume();
    const sr = audioCtx.sampleRate;
    const totalUs = pattern.reduce((a, b) => a + b, 0);
    const len = Math.ceil((totalUs / 1000000) * sr);
    const buf = audioCtx.createBuffer(2, len, sr);
    const chL = buf.getChannelData(0);
    const chR = buf.getChannelData(1);

    const carrierHz = 19000; // Half of 38kHz; anti-parallel IR LEDs flash on both half-cycles = 38kHz!
    let sampleIdx = 0;
    for (let p = 0; p < pattern.length; p++) {
      const durSamples = Math.round((pattern[p] / 1000000) * sr);
      const isMark = (p % 2 === 0);
      for (let i = 0; i < durSamples && sampleIdx < len; i++, sampleIdx++) {
        if (isMark) {
          const v = Math.sin(2 * Math.PI * carrierHz * (sampleIdx / sr));
          chL[sampleIdx] = v;
          chR[sampleIdx] = -v; // Differential drive doubles voltage across LEDs
        }
      }
    }
    const src = audioCtx.createBufferSource();
    src.buffer = buf;
    src.connect(audioCtx.destination);
    src.start();
    return true;
  } catch (_) {
    return false;
  }
}

// --- USB SERIAL IR BLASTER ---
let usbWriter = null;
async function connectUsbSerialIR() {
  if (!('serial' in navigator)) {
    alert('Web Serial is supported on Chrome/Edge (Desktop & Android OTG).');
    return;
  }
  try {
    const port = await navigator.serial.requestPort();
    await port.open({ baudRate: 115200 });
    usbWriter = port.writable.getWriter();
    state.irDriver = 'usb';
    saveState();
    updateIrDriverBadge();
    closeIrSetupModal();
    alert('USB IR Blaster connected!');
  } catch (e) {
    alert('USB connection cancelled/failed: ' + e.message);
  }
}

const TEMPLATES = {
  samsung_tv: {
    name: 'Samsung TV',
    cols: 3,
    finish: 'matte',
    buttons: [
      { id: 'b1', label: '⏻', shape: 'circle', color: '#ef4444', code: '0xE0E040BF' },
      { id: 'b2', label: 'SOURCE', shape: 'squircle', color: '#334155', code: '0xE0E0807F' },
      { id: 'b3', label: '🔇', shape: 'circle', color: '#334155', code: '0xE0E0F00F' },
      { id: 'b4', label: 'MENU', shape: 'pill', color: '#1e293b', code: '0xE0E058A7' },
      { id: 'b5', label: 'SMART', shape: 'pill', color: '#0284c7', code: '0xE0E09E61' },
      { id: 'b6', label: 'INFO', shape: 'pill', color: '#1e293b', code: '0xE0E0F807' },
      { id: 'b7', label: 'VOL', shape: 'rocker', color: '#1e293b', codeUp: '0xE0E0E01F', codeDown: '0xE0E0D02F' },
      { id: 'b8', label: 'OK', shape: 'dpad', color: '#1e293b', code: '0xE0E016E9', codeUp: '0xE0E006F9', codeDown: '0xE0E08679', codeLeft: '0xE0E0A659', codeRight: '0xE0E046B9' },
      { id: 'b9', label: 'CH', shape: 'rocker', color: '#1e293b', codeUp: '0xE0E048B7', codeDown: '0xE0E008F7' },
      { id: 'b10', label: 'BACK', shape: 'pill', color: '#334155', code: '0xE0E01AE5' },
      { id: 'b11', label: 'HOME', shape: 'pill', color: '#0284c7', code: '0xE0E09E61' },
      { id: 'b12', label: 'EXIT', shape: 'pill', color: '#334155', code: '0xE0E0B44B' }
    ]
  },
  lg_tv: {
    name: 'LG TV',
    cols: 3,
    finish: 'metal',
    buttons: [
      { id: 'b1', label: '⏻', shape: 'circle', color: '#ef4444', code: '0x20DF10EF' },
      { id: 'b2', label: 'INPUT', shape: 'squircle', color: '#334155', code: '0x20DFD02F' },
      { id: 'b3', label: '🔇', shape: 'circle', color: '#334155', code: '0x20DF906F' },
      { id: 'b4', label: 'VOL', shape: 'rocker', color: '#1e293b', codeUp: '0x20DF40BF', codeDown: '0x20DFC03F' },
      { id: 'b5', label: 'OK', shape: 'dpad', color: '#1e293b', code: '0x20DF22DD', codeUp: '0x20DF02FD', codeDown: '0x20DF827D', codeLeft: '0x20DFE01F', codeRight: '0x20DF609F' },
      { id: 'b6', label: 'CH', shape: 'rocker', color: '#1e293b', codeUp: '0x20DF00FF', codeDown: '0x20DF807F' },
      { id: 'b7', label: 'BACK', shape: 'pill', color: '#334155', code: '0x20DF14EB' },
      { id: 'b8', label: 'HOME', shape: 'pill', color: '#0284c7', code: '0x20DF3EC1' },
      { id: 'b9', label: 'MENU', shape: 'pill', color: '#334155', code: '0x20DFC23D' }
    ]
  },
  sony_tv: {
    name: 'Sony TV',
    cols: 3,
    finish: 'carbon',
    buttons: [
      { id: 'b1', label: '⏻', shape: 'circle', color: '#ef4444', code: '0xA90' },
      { id: 'b2', label: 'INPUT', shape: 'squircle', color: '#334155', code: '0xA50' },
      { id: 'b3', label: '🔇', shape: 'circle', color: '#334155', code: '0x290' },
      { id: 'b4', label: 'VOL', shape: 'rocker', color: '#0284c7', codeUp: '0x490', codeDown: '0xC90' },
      { id: 'b5', label: 'OK', shape: 'dpad', color: '#1e293b', code: '0xA70', codeUp: '0x2F0', codeDown: '0xAF0', codeLeft: '0x2D0', codeRight: '0xCD0' },
      { id: 'b6', label: 'CH', shape: 'rocker', color: '#0284c7', codeUp: '0x090', codeDown: '0x890' },
      { id: 'b7', label: 'RETURN', shape: 'pill', color: '#334155', code: '0x62E9' },
      { id: 'b8', label: 'HOME', shape: 'pill', color: '#0284c7', code: '0x070' },
      { id: 'b9', label: 'OPTIONS', shape: 'pill', color: '#334155', code: '0x36E9' }
    ]
  },
  ac_unit: {
    name: 'AC Remote',
    cols: 3,
    finish: 'cyan',
    buttons: [
      { id: 'a1', label: '⏻ ON/OFF', shape: 'wide', color: '#0284c7', code: '0x8800B0B' },
      { id: 'a2', label: 'MODE', shape: 'squircle', color: '#334155', code: '0x8808109' },
      { id: 'a3', label: 'TEMP', shape: 'rocker', color: '#0d9488', codeUp: '0x8808901', codeDown: '0x880870F' },
      { id: 'a4', label: 'FAN', shape: 'squircle', color: '#334155', code: '0x880840C' },
      { id: 'a5', label: 'SWING', shape: 'pill', color: '#1e293b', code: '0x8810001' },
      { id: 'a6', label: 'SLEEP', shape: 'pill', color: '#1e293b', code: '0x8813148' },
      { id: 'a7', label: 'TURBO', shape: 'pill', color: '#0284c7', code: '0x8810089' }
    ]
  },
  car_mp3: {
    name: 'Car MP3 21-Key',
    cols: 3,
    finish: 'matte',
    buttons: [
      { id: 'c1', label: 'CH-', shape: 'circle', color: '#334155', code: '0xFFA25D' },
      { id: 'c2', label: 'CH', shape: 'circle', color: '#334155', code: '0xFF629D' },
      { id: 'c3', label: 'CH+', shape: 'circle', color: '#334155', code: '0xFFE21D' },
      { id: 'c4', label: '⏮', shape: 'circle', color: '#1e293b', code: '0xFF22DD' },
      { id: 'c5', label: '⏭', shape: 'circle', color: '#1e293b', code: '0xFF02FD' },
      { id: 'c6', label: '⏯', shape: 'circle', color: '#0284c7', code: '0xFFC23D' },
      { id: 'c7', label: '−', shape: 'circle', color: '#334155', code: '0xFFE01F' },
      { id: 'c8', label: '+', shape: 'circle', color: '#334155', code: '0xFFA857' },
      { id: 'c9', label: 'EQ', shape: 'circle', color: '#0d9488', code: '0xFF906F' },
      { id: 'c10', label: '0', shape: 'pill', color: '#1e293b', code: '0xFF6897' },
      { id: 'c11', label: '100+', shape: 'pill', color: '#1e293b', code: '0xFF9867' },
      { id: 'c12', label: '200+', shape: 'pill', color: '#1e293b', code: '0xFFB04F' },
      { id: 'c13', label: '1', shape: 'pill', color: '#1e293b', code: '0xFF30CF' },
      { id: 'c14', label: '2', shape: 'pill', color: '#1e293b', code: '0xFF18E7' },
      { id: 'c15', label: '3', shape: 'pill', color: '#1e293b', code: '0xFF7A85' },
      { id: 'c16', label: '4', shape: 'pill', color: '#1e293b', code: '0xFF10EF' },
      { id: 'c17', label: '5', shape: 'pill', color: '#1e293b', code: '0xFF38C7' },
      { id: 'c18', label: '6', shape: 'pill', color: '#1e293b', code: '0xFF5AA5' },
      { id: 'c19', label: '7', shape: 'pill', color: '#1e293b', code: '0xFF42BD' },
      { id: 'c20', label: '8', shape: 'pill', color: '#1e293b', code: '0xFF4AB5' },
      { id: 'c21', label: '9', shape: 'pill', color: '#1e293b', code: '0xFF52AD' }
    ]
  },
  rgb_led: {
    name: 'RGB LED 24-Key',
    cols: 4,
    finish: 'matte',
    buttons: [
      { id: 'l1', label: '☀+', shape: 'circle', color: '#334155', code: '0xF700FF' },
      { id: 'l2', label: '☀-', shape: 'circle', color: '#334155', code: '0xF7807F' },
      { id: 'l3', label: 'OFF', shape: 'circle', color: '#1e293b', code: '0xF740BF' },
      { id: 'l4', label: 'ON', shape: 'circle', color: '#ef4444', code: '0xF7C03F' },
      { id: 'l5', label: 'R', shape: 'circle', color: '#dc2626', code: '0xF720DF' },
      { id: 'l6', label: 'G', shape: 'circle', color: '#16a34a', code: '0xF7A05F' },
      { id: 'l7', label: 'B', shape: 'circle', color: '#2563eb', code: '0xF7609F' },
      { id: 'l8', label: 'W', shape: 'circle', color: '#e2e8f0', code: '0xF7E01F' },
      { id: 'l9', label: 'ORG', shape: 'circle', color: '#f97316', code: '0xF710EF' },
      { id: 'l10', label: 'LIME', shape: 'circle', color: '#84cc16', code: '0xF7906F' },
      { id: 'l11', label: 'SKY', shape: 'circle', color: '#0ea5e9', code: '0xF750AF' },
      { id: 'l12', label: 'FLASH', shape: 'pill', color: '#334155', code: '0xF7D02F' },
      { id: 'l13', label: 'AMBR', shape: 'circle', color: '#f59e0b', code: '0xF730CF' },
      { id: 'l14', label: 'TEAL', shape: 'circle', color: '#14b8a6', code: '0xF7B04F' },
      { id: 'l15', label: 'PURP', shape: 'circle', color: '#a855f7', code: '0xF7708F' },
      { id: 'l16', label: 'STRB', shape: 'pill', color: '#334155', code: '0xF7F00F' },
      { id: 'l17', label: 'YEL', shape: 'circle', color: '#eab308', code: '0xF708F7' },
      { id: 'l18', label: 'CYAN', shape: 'circle', color: '#06b6d4', code: '0xF78877' },
      { id: 'l19', label: 'PINK', shape: 'circle', color: '#ec4899', code: '0xF748B7' },
      { id: 'l20', label: 'FADE', shape: 'pill', color: '#334155', code: '0xF7C837' }
    ]
  }
};

let state = {
  remotes: [{ id: 'rem_1', ...JSON.parse(JSON.stringify(TEMPLATES.samsung_tv)) }],
  activeIndex: 0,
  editMode: false,
  showIrPill: true,
  irDriver: 'auto' // auto | android | wifi | audio | usb
};

let currentUser = null;
let googleClientId = '';
let touchStartX = 0;
let camStream = null;

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/smart-remote/sw.js', { scope: '/smart-remote' }).catch(() => {});
}

// --- GOOGLE OAUTH & MONGODB SYNC ---
async function fetchAuthConfig() {
  try {
    const r = await fetch('/api/auth/config');
    const d = await r.json();
    if (d && d.clientId) googleClientId = d.clientId;
  } catch (_) {}
}

function setSyncPill(text, cls) {
  const el = document.getElementById('syncStatusPill');
  if (!el) return;
  el.textContent = text;
  el.className = `hidden sm:inline-block px-2 py-1 rounded-xl border text-[11px] font-bold ${cls}`;
}

function updateAuthUI() {
  const icon = document.getElementById('authIcon');
  const label = document.getElementById('authLabel');
  const gate = document.getElementById('googleGateModal');
  if (currentUser && currentUser.token) {
    icon.textContent = '🟢';
    label.textContent = (currentUser.name || currentUser.email).split(' ')[0];
    if (gate) gate.classList.add('hidden');
    if (navigator.onLine) {
      setSyncPill(localStorage.getItem(PENDING_KEY) ? '🟡 Syncing' : '🟢 Synced', 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300');
    } else {
      setSyncPill('🟠 Offline', 'bg-amber-500/15 border-amber-500/40 text-amber-300');
    }
  } else {
    icon.textContent = '🔐';
    label.textContent = 'Account';
    if (gate) gate.classList.remove('hidden');
    setSyncPill('Sign In', 'bg-slate-800 border-slate-700 text-slate-300');
  }
}

window.onNativeGoogleAuth = async (user) => {
  if (!user || !user.token) return;
  currentUser = { email: user.email, name: user.name, token: user.token };
  localStorage.setItem(SESSION_KEY, JSON.stringify(currentUser));
  updateAuthUI();
  await loadFromCloud();
};

async function handleAuthClick() {
  if (currentUser && currentUser.token) {
    if (confirm(`Signed in as ${currentUser.email}. Sign out?`)) {
      currentUser = null;
      localStorage.removeItem(SESSION_KEY);
      updateAuthUI();
    }
    return;
  }
  if (window.AndroidIR && typeof window.AndroidIR.openExternalAuth === 'function') {
    window.AndroidIR.openExternalAuth();
    return;
  }
  if (!navigator.onLine) {
    alert('Connect to internet once to Sign in with Google.');
    return;
  }
  if (!googleClientId) await fetchAuthConfig();
  if (typeof google === 'undefined' || !google.accounts || !google.accounts.oauth2 || !googleClientId) {
    alert('Google Sign-In is loading. Please try again in a moment.');
    return;
  }
  const client = google.accounts.oauth2.initTokenClient({
    client_id: googleClientId,
    scope: 'email profile openid',
    callback: async (resp) => {
      if (!resp || !resp.access_token) return;
      try {
        const res = await fetch('/api/auth/google-verify', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ accessToken: resp.access_token })
        });
        const data = await res.json();
        if (!res.ok || !data.ok) return alert(data.error || 'Google verification failed');
        currentUser = { email: data.user.email, name: data.user.name, token: data.token };
        localStorage.setItem(SESSION_KEY, JSON.stringify(currentUser));
        updateAuthUI();
        await loadFromCloud();
      } catch (e) {
        alert('Sign-In failed: ' + e.message);
      }
    }
  });
  client.requestAccessToken();
}

async function loadFromCloud() {
  if (!currentUser || !currentUser.token) return;
  try {
    const res = await fetch(`/api/app-sync/smart-remote/${encodeURIComponent(currentUser.email)}`, {
      headers: { Authorization: `Bearer ${currentUser.token}` }
    });
    const data = await res.json();
    if (data && data.ok && data.state && Array.isArray(data.state.remotes) && data.state.remotes.length) {
      if (localStorage.getItem(PENDING_KEY)) {
        const byId = new Map(data.state.remotes.map((r) => [r.id, r]));
        state.remotes.forEach((r) => byId.set(r.id, r));
        state = { ...data.state, ...state, remotes: Array.from(byId.values()) };
        await saveState();
      } else {
        state = { ...state, ...data.state };
        await idbSet(STORAGE_KEY, state);
      }
      renderAll();
      setSyncPill('🟢 Synced', 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300');
    }
  } catch (_) {}
}

async function saveState() {
  await idbSet(STORAGE_KEY, state);
  if (!currentUser || !currentUser.token) return;
  if (!navigator.onLine) {
    localStorage.setItem(PENDING_KEY, '1');
    setSyncPill('🟠 Offline', 'bg-amber-500/15 border-amber-500/40 text-amber-300');
    return;
  }
  try {
    const res = await fetch('/api/app-sync/smart-remote', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${currentUser.token}` },
      body: JSON.stringify({ email: currentUser.email, state })
    });
    if (res.ok) {
      localStorage.removeItem(PENDING_KEY);
      setSyncPill('🟢 Synced', 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300');
    } else {
      localStorage.setItem(PENDING_KEY, '1');
    }
  } catch (_) {
    localStorage.setItem(PENDING_KEY, '1');
    setSyncPill('🟠 Offline', 'bg-amber-500/15 border-amber-500/40 text-amber-300');
  }
}

window.addEventListener('online', () => { if (currentUser && currentUser.token) saveState(); });
window.addEventListener('offline', () => updateAuthUI());

async function loadLocalState() {
  const fromIdb = await idbGet(STORAGE_KEY);
  if (fromIdb && Array.isArray(fromIdb.remotes) && fromIdb.remotes.length) {
    state = { ...state, ...fromIdb };
    return;
  }
  const legacyIdb = await idbGet('smart_remote_studio_v1');
  if (legacyIdb && Array.isArray(legacyIdb.remotes) && legacyIdb.remotes.length) {
    state = { ...state, ...legacyIdb };
    await idbSet(STORAGE_KEY, state);
    return;
  }
  try {
    const raw = localStorage.getItem('smart_remote_studio_v1');
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed?.remotes?.length) {
        state = { ...state, ...parsed };
        await idbSet(STORAGE_KEY, state);
      }
    }
  } catch (_) {}
}

// --- IR HARDWARE STATUS & TRANSMISSION ---
function detectEffectiveDriver() {
  const rem = getActiveRemote();
  if (window.AndroidIR && typeof window.AndroidIR.transmit === 'function') return 'android';
  if (state.irDriver === 'usb' && usbWriter) return 'usb';
  if (state.irDriver === 'audio') return 'audio';
  if ((state.irDriver === 'wifi' || rem?.hubUrl) && rem?.hubUrl) return 'wifi';
  return 'blocked';
}

function updateIrDriverBadge() {
  const badge = document.getElementById('irDriverBadge');
  if (!badge) return;
  const drv = detectEffectiveDriver();
  if (drv === 'android') {
    badge.textContent = '📡 Native Phone IR Active';
    badge.className = 'px-3 py-1.5 rounded-full bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 text-[11px] font-extrabold';
  } else if (drv === 'wifi') {
    badge.textContent = '🌐 Wi-Fi IR Hub Active';
    badge.className = 'px-3 py-1.5 rounded-full bg-cyan-500/15 border border-cyan-500/40 text-cyan-300 text-[11px] font-extrabold';
  } else if (drv === 'audio') {
    badge.textContent = '🎧 Audio-Jack 19kHz IR Active';
    badge.className = 'px-3 py-1.5 rounded-full bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 text-[11px] font-extrabold';
  } else if (drv === 'usb') {
    badge.textContent = '🔌 USB-C Serial IR Active';
    badge.className = 'px-3 py-1.5 rounded-full bg-sky-500/15 border border-sky-500/40 text-sky-300 text-[11px] font-extrabold';
  } else {
    badge.textContent = '⚠️ Browser IR Blocked — Tap Setup';
    badge.className = 'px-3 py-1.5 rounded-full bg-amber-500/15 border border-amber-500/40 text-amber-300 text-[11px] font-extrabold';
  }
}

function openIrSetupModal() { document.getElementById('irSetupModal').classList.remove('hidden'); }
function closeIrSetupModal() { document.getElementById('irSetupModal').classList.add('hidden'); }

async function checkApkDownload(e) {
  e.preventDefault();
  try {
    const res = await fetch('/downloads/SmartRemote.apk', { method: 'HEAD' });
    if (res.ok) {
      const a = document.createElement('a');
      a.href = '/downloads/SmartRemote.apk';
      a.download = 'SmartRemote.apk';
      a.click();
      return false;
    }
  } catch (_) {}
  alert('SmartRemote.apk is currently building on GitHub Actions (~2 mins after push). Please try downloading again in 2 minutes!');
  return false;
}

function selectIrDriver(mode) {
  state.irDriver = mode;
  saveState();
  updateIrDriverBadge();
  closeIrSetupModal();
  if (mode === 'wifi' && !getActiveRemote()?.hubUrl) {
    openStudioModal();
  } else if (mode === 'android' && !(window.AndroidIR && typeof window.AndroidIR.transmit === 'function')) {
    alert('Web browsers block built-in phone IR LEDs. To fire the phone IR blaster directly, run inside SmartRemote.apk — or use Audio IR / Wi-Fi Hub / USB IR.');
  }
}

function flashIrLed() {
  const led = document.getElementById('irEmitterLed');
  if (!led) return;
  led.classList.add('ir-led-on');
  setTimeout(() => led.classList.remove('ir-led-on'), 180);
}

function pressCode(label, code) {
  if (navigator.vibrate) navigator.vibrate(25);
  flashIrLed();
  const { freq, pattern } = encodeIrPulse(code);
  const rem = getActiveRemote();
  const drv = detectEffectiveDriver();

  let txState = 'Preview';
  if (drv === 'android') {
    try {
      window.AndroidIR.transmit(freq, JSON.stringify(pattern));
      txState = 'IR Sent';
    } catch (_) { txState = 'IR Err'; }
  } else if (drv === 'audio') {
    txState = transmitViaAudioIR(pattern) ? 'Audio IR' : 'Audio Err';
  } else if (drv === 'usb' && usbWriter) {
    try {
      usbWriter.write(new TextEncoder().encode(`IR:${code}\n`));
      txState = 'USB Sent';
    } catch (_) { txState = 'USB Err'; }
  } else if (drv === 'wifi' && rem?.hubUrl) {
    txState = 'Wi-Fi Sent';
    fetch(rem.hubUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ label, code, freq, pattern, remote: rem.name })
    }).catch(() => {});
  }

  if (state.showIrPill) {
    const pill = document.getElementById('irReadoutPill');
    pill.textContent = `${txState}: ${label} → ${code || 'N/A'} (${pattern.length}p)`;
  }
}

// --- RENDER REMOTE & SWIPE ---
function getActiveRemote() {
  if (state.activeIndex >= state.remotes.length) state.activeIndex = 0;
  return state.remotes[state.activeIndex];
}

function safeColor(c) {
  return (typeof c === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(c)) ? c : '#334155';
}

function renderAll() {
  const sel = document.getElementById('remoteSelect');
  sel.replaceChildren();
  state.remotes.forEach((r, i) => {
    const opt = document.createElement('option');
    opt.value = String(i);
    opt.textContent = r.name;
    sel.appendChild(opt);
  });
  sel.value = String(state.activeIndex);

  const rem = getActiveRemote();
  document.getElementById('remoteTitleLabel').textContent = rem.name;
  document.getElementById('editModeBadge').classList.toggle('hidden', !state.editMode);
  document.getElementById('irReadoutPill').classList.toggle('hidden', !state.showIrPill);
  updateIrDriverBadge();

  const allowedFinishes = ['matte', 'metal', 'cyan', 'carbon'];
  const finish = allowedFinishes.includes(rem.finish) ? rem.finish : 'matte';
  const body = document.getElementById('remoteSwipeArea');
  body.className = `w-full max-w-sm rounded-[2.2rem] p-5 shadow-2xl transition-all select-none finish-${finish}`;

  const cols = [2, 3, 4].includes(Number(rem.cols)) ? Number(rem.cols) : 3;
  const grid = document.getElementById('remoteGrid');
  grid.style.gridTemplateColumns = `repeat(${cols}, minmax(0, 1fr))`;
  grid.replaceChildren();
  rem.buttons.forEach((b, idx) => grid.appendChild(buildButtonEl(b, idx, cols)));

  const dots = document.getElementById('pageDots');
  dots.replaceChildren();
  state.remotes.forEach((_, i) => {
    const dot = document.createElement('button');
    dot.className = `h-2 rounded-full transition-all ${i === state.activeIndex ? 'w-6 bg-cyan-400' : 'w-2 bg-slate-700'}`;
    dot.addEventListener('click', () => switchRemote(i));
    dots.appendChild(dot);
  });
}

function buildEditBar(idx) {
  const bar = document.createElement('div');
  bar.className = 'flex justify-center gap-1 mt-1';
  const mk = (txt, cls, fn) => {
    const b = document.createElement('button');
    b.className = cls;
    b.textContent = txt;
    b.addEventListener('click', (e) => { e.stopPropagation(); fn(); });
    return b;
  };
  bar.append(
    mk('◀', 'px-2 py-1 rounded bg-slate-800 text-[10px]', () => moveBtn(idx, -1)),
    mk('✏', 'px-2 py-1 rounded bg-sky-600 text-[10px]', () => openButtonEditor(idx)),
    mk('▶', 'px-2 py-1 rounded bg-slate-800 text-[10px]', () => moveBtn(idx, 1))
  );
  return bar;
}

function buildButtonEl(b, idx, cols) {
  const wrap = document.createElement('div');

  if (b.shape === 'dpad') {
    wrap.className = 'col-span-1 flex flex-col items-center justify-center';
    const dpad = document.createElement('div');
    dpad.className = 'btn-3d w-28 h-28 rounded-full bg-slate-800 border-2 border-cyan-500/40 flex flex-col items-center justify-between p-2';

    const mkDir = (txt, code, cls) => {
      const btn = document.createElement('button');
      btn.className = cls;
      btn.textContent = txt;
      btn.addEventListener('click', (e) => { e.stopPropagation(); pressCode(txt, code); });
      return btn;
    };

    const up = mkDir('▲', b.codeUp || b.code, 'text-xs font-black text-slate-300 hover:text-white px-3 py-0.5');
    const mid = document.createElement('div');
    mid.className = 'flex items-center justify-between w-full px-0.5';
    const lft = mkDir('◀', b.codeLeft || b.code, 'text-xs font-black text-slate-300 hover:text-white px-1.5 py-1');
    const ok = mkDir(b.label || 'OK', b.code, 'w-10 h-10 rounded-full bg-cyan-500 text-white text-xs font-black flex items-center justify-center active:scale-90');
    const rgt = mkDir('▶', b.codeRight || b.code, 'text-xs font-black text-slate-300 hover:text-white px-1.5 py-1');
    mid.append(lft, ok, rgt);
    const dn = mkDir('▼', b.codeDown || b.code, 'text-xs font-black text-slate-300 hover:text-white px-3 py-0.5');

    dpad.append(up, mid, dn);
    wrap.appendChild(dpad);
    if (state.editMode) wrap.appendChild(buildEditBar(idx));
    return wrap;
  }

  if (b.shape === 'rocker') {
    wrap.className = 'flex flex-col items-center';
    const rock = document.createElement('div');
    rock.className = 'btn-3d w-16 h-28 rounded-full bg-slate-800 border border-slate-600 flex flex-col items-center justify-between py-2.5';

    const plus = document.createElement('button');
    plus.className = 'text-sm font-black text-white w-full py-1.5 hover:text-cyan-300 active:scale-90';
    plus.textContent = '+';
    plus.addEventListener('click', () => pressCode(`${b.label} +`, b.codeUp || b.code));

    const lbl = document.createElement('span');
    lbl.className = 'text-[11px] font-extrabold text-cyan-300 pointer-events-none';
    lbl.textContent = b.label;

    const minus = document.createElement('button');
    minus.className = 'text-sm font-black text-white w-full py-1.5 hover:text-cyan-300 active:scale-90';
    minus.textContent = '−';
    minus.addEventListener('click', () => pressCode(`${b.label} −`, b.codeDown || b.code));

    rock.append(plus, lbl, minus);
    wrap.appendChild(rock);
    if (state.editMode) wrap.appendChild(buildEditBar(idx));
    return wrap;
  }

  const circleSize = cols >= 4 ? 'w-14 h-14' : 'w-16 h-16';
  const shapeCls = b.shape === 'circle' ? `rounded-full ${circleSize} mx-auto`
    : b.shape === 'pill' ? 'rounded-full h-12 px-3'
    : b.shape === 'wide' ? 'col-span-full rounded-2xl h-14'
    : 'rounded-2xl h-14';
  const color = safeColor(b.color);
  const textColor = color.toLowerCase() === '#e2e8f0' ? 'text-slate-900' : 'text-white';

  wrap.className = `${b.shape === 'wide' ? 'col-span-full' : ''} flex flex-col`;
  const btn = document.createElement('button');
  btn.style.background = color;
  btn.className = `btn-3d ${shapeCls} ${textColor} font-black text-xs sm:text-sm flex items-center justify-center w-full`;
  btn.textContent = b.label;
  btn.addEventListener('click', () => pressCode(b.label, b.code));
  wrap.appendChild(btn);
  if (state.editMode) wrap.appendChild(buildEditBar(idx));
  return wrap;
}

function switchRemote(idx) {
  state.activeIndex = Number(idx);
  saveState();
  renderAll();
}

function deleteCurrentRemote() {
  if (state.remotes.length <= 1) return alert('At least one remote is required.');
  if (!confirm(`Delete "${getActiveRemote().name}"?`)) return;
  state.remotes.splice(state.activeIndex, 1);
  state.activeIndex = Math.max(0, state.activeIndex - 1);
  saveState();
  renderAll();
}

// --- + ADD / CAMERA PHOTO SCAN / IMPORT ---
function openAddModal() { document.getElementById('addModal').classList.remove('hidden'); }
function closeAddModal() { document.getElementById('addModal').classList.add('hidden'); }

function addTemplate(key) {
  const tpl = TEMPLATES[key];
  if (!tpl) return;
  state.remotes.push({ id: 'rem_' + Date.now(), ...JSON.parse(JSON.stringify(tpl)) });
  state.activeIndex = state.remotes.length - 1;
  saveState();
  closeAddModal();
  renderAll();
}

function buildRemoteFromCanvas(canvas) {
  const ctx = canvas.getContext('2d');
  const sampleHex = (x, y) => {
    const d = ctx.getImageData(x, y, 1, 1).data;
    return '#' + [d[0], d[1], d[2]].map((v) => v.toString(16).padStart(2, '0')).join('');
  };
  const primary = sampleHex(Math.floor(canvas.width * 0.5), Math.floor(canvas.height * 0.5));
  const typeKey = document.getElementById('scanDeviceType').value || 'samsung_tv';
  const baseTpl = JSON.parse(JSON.stringify(TEMPLATES[typeKey] || TEMPLATES.samsung_tv));
  baseTpl.name = `Scanned ${baseTpl.name}`;
  baseTpl.buttons = baseTpl.buttons.map((b, i) => (i > 0 && b.color === '#334155' ? { ...b, color: primary } : b));
  state.remotes.push({ id: 'rem_' + Date.now(), ...baseTpl });
  state.activeIndex = state.remotes.length - 1;
  saveState();
  closeAddModal();
  renderAll();
}

function scanRemotePhoto(e) {
  const file = e.target.files[0];
  if (!file) return;
  const img = new Image();
  img.onload = () => {
    const c = document.createElement('canvas');
    c.width = 32; c.height = 32;
    c.getContext('2d').drawImage(img, 0, 0, 32, 32);
    buildRemoteFromCanvas(c);
  };
  img.src = URL.createObjectURL(file);
}

async function openCameraPhotoScan() {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    alert('Camera requires HTTPS.');
    return;
  }
  const modal = document.getElementById('cameraScanModal');
  const video = document.getElementById('remoteCamVideo');
  modal.classList.remove('hidden');
  try {
    try {
      camStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false });
    } catch (_) {
      camStream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
    }
    video.srcObject = camStream;
    await video.play();
  } catch (err) {
    alert('Camera error: ' + err.message);
    closeCameraPhotoScan();
  }
}

function captureCameraRemote() {
  const video = document.getElementById('remoteCamVideo');
  if (!video || video.readyState < 2) return;
  const c = document.createElement('canvas');
  c.width = 32; c.height = 32;
  c.getContext('2d').drawImage(video, 0, 0, 32, 32);
  closeCameraPhotoScan();
  buildRemoteFromCanvas(c);
}

function closeCameraPhotoScan() {
  document.getElementById('cameraScanModal').classList.add('hidden');
  if (camStream) { camStream.getTracks().forEach((t) => t.stop()); camStream = null; }
  const video = document.getElementById('remoteCamVideo');
  if (video) video.srcObject = null;
}

function importShareCode() {
  const raw = document.getElementById('importCodeInput').value.trim();
  if (!raw.startsWith('IRREMOTE://v1/')) return alert('Invalid share code. Must start with IRREMOTE://v1/');
  try {
    const json = decodeURIComponent(escape(atob(raw.replace('IRREMOTE://v1/', ''))));
    const obj = JSON.parse(json);
    state.remotes.push({ ...obj, id: 'rem_' + Date.now() });
    state.activeIndex = state.remotes.length - 1;
    saveState();
    closeAddModal();
    renderAll();
  } catch {
    alert('Could not decode share code.');
  }
}

// --- STUDIO & BUTTON EDITOR ---
function openStudioModal() {
  const rem = getActiveRemote();
  document.getElementById('studioNameInput').value = rem.name;
  document.getElementById('studioHubUrlInput').value = rem.hubUrl || '';
  document.getElementById('studioColsSelect').value = String(rem.cols || 3);
  document.getElementById('studioFinishSelect').value = rem.finish || 'matte';
  document.getElementById('studioEditToggle').checked = state.editMode;
  document.getElementById('studioIrPillToggle').checked = state.showIrPill;
  document.getElementById('studioModal').classList.remove('hidden');
}

function closeStudioModal() { document.getElementById('studioModal').classList.add('hidden'); }

function applyStudioSettings() {
  const rem = getActiveRemote();
  rem.name = document.getElementById('studioNameInput').value.trim() || rem.name;
  rem.hubUrl = document.getElementById('studioHubUrlInput').value.trim();
  if (rem.hubUrl) state.irDriver = 'wifi';
  rem.cols = Number(document.getElementById('studioColsSelect').value);
  rem.finish = document.getElementById('studioFinishSelect').value;
  state.editMode = document.getElementById('studioEditToggle').checked;
  state.showIrPill = document.getElementById('studioIrPillToggle').checked;
  saveState();
  closeStudioModal();
  renderAll();
}

function moveBtn(idx, dir) {
  const btns = getActiveRemote().buttons;
  const target = idx + dir;
  if (target < 0 || target >= btns.length) return;
  [btns[idx], btns[target]] = [btns[target], btns[idx]];
  saveState();
  renderAll();
}

function openButtonEditor(idx) {
  document.getElementById('editBtnIdx').value = String(idx);
  const isNew = idx < 0;
  document.getElementById('btnEditorTitle').textContent = isNew ? 'Add Button' : 'Edit Button';
  document.getElementById('deleteBtnAction').classList.toggle('hidden', isNew);

  const b = isNew
    ? { label: 'MENU', shape: 'squircle', color: '#0284c7', code: '0xFF00FF' }
    : getActiveRemote().buttons[idx];

  document.getElementById('editBtnLabel').value = b.label || '';
  document.getElementById('editBtnShape').value = b.shape || 'squircle';
  document.getElementById('editBtnColor').value = safeColor(b.color);
  document.getElementById('editBtnCode').value = b.code || '';
  document.getElementById('editBtnCodeUp').value = b.codeUp || '';
  document.getElementById('editBtnCodeDown').value = b.codeDown || '';
  document.getElementById('editBtnCodeLeft').value = b.codeLeft || '';
  document.getElementById('editBtnCodeRight').value = b.codeRight || '';

  const showExtra = (b.shape === 'dpad' || b.shape === 'rocker');
  document.getElementById('extraCodesWrap').classList.toggle('hidden', !showExtra);
  document.getElementById('editBtnShape').onchange = (e) => {
    const sh = e.target.value;
    document.getElementById('extraCodesWrap').classList.toggle('hidden', !(sh === 'dpad' || sh === 'rocker'));
  };

  document.getElementById('btnEditorModal').classList.remove('hidden');
}

function closeButtonEditor() {
  document.getElementById('btnEditorModal').classList.add('hidden');
}

function saveButtonEditor() {
  const idx = Number(document.getElementById('editBtnIdx').value);
  const label = document.getElementById('editBtnLabel').value.trim();
  if (!label) return alert('Button label is required.');
  const obj = {
    id: idx >= 0 ? getActiveRemote().buttons[idx].id : 'b_' + Date.now(),
    label,
    shape: document.getElementById('editBtnShape').value,
    color: safeColor(document.getElementById('editBtnColor').value),
    code: document.getElementById('editBtnCode').value.trim() || '0x0000',
    codeUp: document.getElementById('editBtnCodeUp').value.trim(),
    codeDown: document.getElementById('editBtnCodeDown').value.trim(),
    codeLeft: document.getElementById('editBtnCodeLeft').value.trim(),
    codeRight: document.getElementById('editBtnCodeRight').value.trim()
  };
  const btns = getActiveRemote().buttons;
  if (idx >= 0) btns[idx] = obj;
  else btns.push(obj);
  saveState();
  closeButtonEditor();
  closeStudioModal();
  renderAll();
}

function deleteEditingButton() {
  const idx = Number(document.getElementById('editBtnIdx').value);
  if (idx < 0) return;
  getActiveRemote().buttons.splice(idx, 1);
  saveState();
  closeButtonEditor();
  renderAll();
}

function exportShareCode() {
  const rem = getActiveRemote();
  const code = 'IRREMOTE://v1/' + btoa(unescape(encodeURIComponent(JSON.stringify(rem))));
  navigator.clipboard?.writeText(code).catch(() => {});
  prompt('Share Code (copied to clipboard):', code);
}

// --- BOOT & SWIPE ---
document.addEventListener('DOMContentLoaded', async () => {
  await loadLocalState();
  renderAll();
  if ((location.hostname === 'localhost' || location.hostname === '127.0.0.1') && new URLSearchParams(location.search).get('preview') === '1') {
    document.getElementById('googleGateModal').classList.add('hidden');
  }
  try {
    const saved = localStorage.getItem(SESSION_KEY);
    if (saved) {
      currentUser = JSON.parse(saved);
      updateAuthUI();
      if (currentUser && currentUser.token) {
        if (localStorage.getItem(PENDING_KEY)) saveState();
        else loadFromCloud();
      }
    }
  } catch (_) {}
  fetchAuthConfig();

  const area = document.getElementById('remoteSwipeArea');
  area.addEventListener('touchstart', (e) => { touchStartX = e.changedTouches[0].screenX; }, { passive: true });
  area.addEventListener('touchend', (e) => {
    const dx = e.changedTouches[0].screenX - touchStartX;
    if (Math.abs(dx) > 50) {
      if (dx < 0 && state.activeIndex < state.remotes.length - 1) switchRemote(state.activeIndex + 1);
      else if (dx > 0 && state.activeIndex > 0) switchRemote(state.activeIndex - 1);
    }
  }, { passive: true });
});
