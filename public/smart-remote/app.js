// Pro Smart Remote Web Studio (IndexedDB + Real Google OAuth + MongoDB Sync)
const STORAGE_KEY = 'smart_remote_studio_v1';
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

const TEMPLATES = {
  samsung_tv: {
    name: 'Samsung TV',
    cols: 3,
    finish: 'matte',
    buttons: [
      { id: 'b1', label: '⏻', shape: 'circle', color: '#ef4444', code: '0xE0E040BF' },
      { id: 'b2', label: 'SOURCE', shape: 'squircle', color: '#334155', code: '0xE0E0807F' },
      { id: 'b3', label: '🔇', shape: 'circle', color: '#334155', code: '0xE0E0F00F' },
      { id: 'b4', label: 'VOL', shape: 'rocker', color: '#1e293b', codeUp: '0xE0E0E01F', codeDown: '0xE0E0D02F' },
      { id: 'b5', label: 'OK', shape: 'dpad', color: '#1e293b', code: '0xE0E016E9', codeUp: '0xE0E006F9', codeDown: '0xE0E08679', codeLeft: '0xE0E0A659', codeRight: '0xE0E046B9' },
      { id: 'b6', label: 'CH', shape: 'rocker', color: '#1e293b', codeUp: '0xE0E048B7', codeDown: '0xE0E008F7' },
      { id: 'b7', label: 'HOME', shape: 'wide', color: '#0284c7', code: '0xE0E09E61' }
    ]
  },
  lg_tv: {
    name: 'LG TV',
    cols: 3,
    finish: 'metal',
    buttons: [
      { id: 'b1', label: '⏻', shape: 'circle', color: '#ef4444', code: '0x20DF10EF' },
      { id: 'b2', label: 'INPUT', shape: 'pill', color: '#334155', code: '0x20DFD02F' },
      { id: 'b3', label: '🔇', shape: 'circle', color: '#334155', code: '0x20DF906F' },
      { id: 'b4', label: 'VOL', shape: 'rocker', color: '#1e293b', codeUp: '0x20DF40BF', codeDown: '0x20DFC03F' },
      { id: 'b5', label: 'OK', shape: 'dpad', color: '#1e293b', code: '0x20DF22DD', codeUp: '0x20DF02FD', codeDown: '0x20DF827D', codeLeft: '0x20DFE01F', codeRight: '0x20DF609F' },
      { id: 'b6', label: 'CH', shape: 'rocker', color: '#1e293b', codeUp: '0x20DF00FF', codeDown: '0x20DF807F' }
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
      { id: 'b6', label: 'CH', shape: 'rocker', color: '#0284c7', codeUp: '0x090', codeDown: '0x890' }
    ]
  },
  car_mp3: {
    name: 'Car MP3 21-Key',
    cols: 3,
    finish: 'matte',
    buttons: [
      { id: 'b1', label: 'CH-', shape: 'circle', color: '#334155', code: '0xFFA25D' },
      { id: 'b2', label: 'CH', shape: 'circle', color: '#334155', code: '0xFF629D' },
      { id: 'b3', label: 'CH+', shape: 'circle', color: '#334155', code: '0xFFE21D' },
      { id: 'b4', label: '⏮', shape: 'circle', color: '#1e293b', code: '0xFF22DD' },
      { id: 'b5', label: '⏭', shape: 'circle', color: '#1e293b', code: '0xFF02FD' },
      { id: 'b6', label: '⏯', shape: 'circle', color: '#0284c7', code: '0xFFC23D' },
      { id: 'b7', label: 'VOL-', shape: 'pill', color: '#334155', code: '0xFFE01F' },
      { id: 'b8', label: 'VOL+', shape: 'pill', color: '#334155', code: '0xFFA857' },
      { id: 'b9', label: 'EQ', shape: 'pill', color: '#0d9488', code: '0xFF906F' }
    ]
  },
  rgb_led: {
    name: 'RGB LED Strip',
    cols: 4,
    finish: 'cyan',
    buttons: [
      { id: 'b1', label: 'ON', shape: 'circle', color: '#10b981', code: '0xF7C03F' },
      { id: 'b2', label: 'OFF', shape: 'circle', color: '#ef4444', code: '0xF740BF' },
      { id: 'b3', label: '☀+', shape: 'circle', color: '#334155', code: '0xF700FF' },
      { id: 'b4', label: '☀-', shape: 'circle', color: '#334155', code: '0xF7807F' },
      { id: 'b5', label: 'R', shape: 'circle', color: '#dc2626', code: '0xF720DF' },
      { id: 'b6', label: 'G', shape: 'circle', color: '#16a34a', code: '0xF7A05F' },
      { id: 'b7', label: 'B', shape: 'circle', color: '#2563eb', code: '0xF7609F' },
      { id: 'b8', label: 'W', shape: 'circle', color: '#e2e8f0', code: '0xF7E01F' }
    ]
  }
};

let state = {
  remotes: [{ id: 'rem_1', ...JSON.parse(JSON.stringify(TEMPLATES.samsung_tv)) }],
  activeIndex: 0,
  editMode: false,
  showIrPill: true
};

let currentUser = null;
let googleClientId = '';
let touchStartX = 0;

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/smart-remote/sw.js', { scope: '/smart-remote' }).catch(() => {});
}

// --- REAL GOOGLE OAUTH & MONGODB CLOUD SYNC ---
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

async function handleAuthClick() {
  if (currentUser && currentUser.token) {
    if (confirm(`Signed in as ${currentUser.email}. Sign out?`)) {
      currentUser = null;
      localStorage.removeItem(SESSION_KEY);
      updateAuthUI();
    }
    return;
  }
  if (!navigator.onLine) {
    alert('Connect to internet once to Sign in with Google.');
    return;
  }
  if (!googleClientId) await fetchAuthConfig();
  if (typeof google === 'undefined' || !google.accounts || !google.accounts.oauth2 || !googleClientId) {
    alert('Google Sign-In is still loading. Please try again in a moment.');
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
      state = { ...state, ...data.state };
      await idbSet(STORAGE_KEY, state);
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
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed?.remotes?.length) {
        state = { ...state, ...parsed };
        await idbSet(STORAGE_KEY, state);
        localStorage.removeItem(STORAGE_KEY);
      }
    }
  } catch (_) {}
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

  const allowedFinishes = ['matte', 'metal', 'cyan', 'carbon'];
  const finish = allowedFinishes.includes(rem.finish) ? rem.finish : 'matte';
  const body = document.getElementById('remoteSwipeArea');
  body.className = `w-full max-w-sm rounded-[2.2rem] p-5 shadow-2xl transition-all select-none finish-${finish}`;

  const cols = [2, 3, 4].includes(Number(rem.cols)) ? Number(rem.cols) : 3;
  const grid = document.getElementById('remoteGrid');
  grid.style.gridTemplateColumns = `repeat(${cols}, minmax(0, 1fr))`;
  grid.replaceChildren();
  rem.buttons.forEach((b, idx) => grid.appendChild(buildButtonEl(b, idx)));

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
    mk('◀', 'px-1.5 py-0.5 rounded bg-slate-800 text-[10px]', () => moveBtn(idx, -1)),
    mk('✏', 'px-1.5 py-0.5 rounded bg-sky-600 text-[10px]', () => openButtonEditor(idx)),
    mk('▶', 'px-1.5 py-0.5 rounded bg-slate-800 text-[10px]', () => moveBtn(idx, 1))
  );
  return bar;
}

function buildButtonEl(b, idx) {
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

  const shapeCls = b.shape === 'circle' ? 'rounded-full w-16 h-16 mx-auto'
    : b.shape === 'pill' ? 'rounded-full h-12 px-4'
    : b.shape === 'wide' ? 'col-span-full rounded-2xl h-14'
    : 'rounded-2xl h-14';
  const color = safeColor(b.color);
  const textColor = color.toLowerCase() === '#e2e8f0' ? 'text-slate-900' : 'text-white';

  wrap.className = `${b.shape === 'wide' ? 'col-span-full' : ''} flex flex-col`;
  const btn = document.createElement('button');
  btn.style.background = color;
  btn.className = `btn-3d ${shapeCls} ${textColor} font-black text-sm flex items-center justify-center w-full`;
  btn.textContent = b.label;
  btn.addEventListener('click', () => pressCode(b.label, b.code));
  wrap.appendChild(btn);
  if (state.editMode) wrap.appendChild(buildEditBar(idx));
  return wrap;
}

function pressCode(label, code) {
  if (navigator.vibrate) navigator.vibrate(25);
  const rem = getActiveRemote();
  if (state.showIrPill) {
    const pill = document.getElementById('irReadoutPill');
    pill.textContent = `IR: ${label} → ${code || 'N/A'}`;
  }
  if (rem && rem.hubUrl && /^https?:\/\//i.test(rem.hubUrl)) {
    fetch(rem.hubUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ label, code, remote: rem.name })
    }).catch(() => {});
  }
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

// --- + ADD / PHOTO SCAN / IMPORT ---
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

function scanRemotePhoto(e) {
  const file = e.target.files[0];
  if (!file) return;
  const img = new Image();
  img.onload = () => {
    const c = document.createElement('canvas');
    c.width = 24; c.height = 24;
    const ctx = c.getContext('2d');
    ctx.drawImage(img, 0, 0, 24, 24);
    const sampleHex = (x, y) => {
      const d = ctx.getImageData(x, y, 1, 1).data;
      return '#' + [d[0], d[1], d[2]].map((v) => v.toString(16).padStart(2, '0')).join('');
    };
    const primary = sampleHex(12, 12);
    const accent = sampleHex(6, 18);
    state.remotes.push({
      id: 'rem_' + Date.now(),
      name: 'Scanned Remote',
      cols: 3,
      finish: 'matte',
      buttons: [
        { id: 's1', label: '⏻', shape: 'circle', color: '#ef4444', code: '0xSCAN01' },
        { id: 's2', label: 'INPUT', shape: 'squircle', color: primary, code: '0xSCAN02' },
        { id: 's3', label: '🔇', shape: 'circle', color: primary, code: '0xSCAN03' },
        { id: 's4', label: 'VOL', shape: 'rocker', color: accent, codeUp: '0xSCAN04', codeDown: '0xSCAN05' },
        { id: 's5', label: 'OK', shape: 'dpad', color: primary, code: '0xSCAN06', codeUp: '0xSCAN07', codeDown: '0xSCAN08', codeLeft: '0xSCAN09', codeRight: '0xSCAN10' },
        { id: 's6', label: 'CH', shape: 'rocker', color: accent, codeUp: '0xSCAN11', codeDown: '0xSCAN12' }
      ]
    });
    state.activeIndex = state.remotes.length - 1;
    saveState();
    closeAddModal();
    renderAll();
  };
  img.src = URL.createObjectURL(file);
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

// --- STUDIO & CLEAN BUTTON EDITOR ---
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
