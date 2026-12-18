// Pro Smart Remote Web Studio
const STORAGE_KEY = 'smart_remote_studio_v1';
const FIREBASE_CFG_KEY = 'smart_remote_firebase_cfg';

const TEMPLATES = {
  samsung_tv: {
    name: 'Samsung TV',
    cols: 3,
    finish: 'matte',
    buttons: [
      { id: 'b1', label: '⏻', shape: 'circle', color: '#ef4444', code: '0xE0E040BF' },
      { id: 'b2', label: 'SOURCE', shape: 'squircle', color: '#334155', code: '0xE0E0807F' },
      { id: 'b3', label: '🔇', shape: 'circle', color: '#334155', code: '0xE0E0F00F' },
      { id: 'b4', label: 'VOL', shape: 'rocker', color: '#1e293b', code: '0xE0E0E01F / 0xE0E0D02F' },
      { id: 'b5', label: 'DPAD', shape: 'dpad', color: '#1e293b', code: '0xE0E006F9' },
      { id: 'b6', label: 'CH', shape: 'rocker', color: '#1e293b', code: '0xE0E048B7 / 0xE0E008F7' },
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
      { id: 'b4', label: 'VOL', shape: 'rocker', color: '#1e293b', code: '0x20DF40BF / 0x20DFC03F' },
      { id: 'b5', label: 'DPAD', shape: 'dpad', color: '#1e293b', code: '0x20DF22DD' },
      { id: 'b6', label: 'CH', shape: 'rocker', color: '#1e293b', code: '0x20DF00FF / 0x20DF807F' }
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
      { id: 'b4', label: 'DPAD', shape: 'dpad', color: '#1e293b', code: '0xA70' },
      { id: 'b5', label: 'VOL +', shape: 'pill', color: '#0284c7', code: '0x490' },
      { id: 'b6', label: 'VOL -', shape: 'pill', color: '#0284c7', code: '0xC90' }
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

let auth = null;
let db = null;
let currentUser = null;
let touchStartX = 0;

// --- 1. ISOLATED PWA ---
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/smart-remote/sw.js', { scope: '/smart-remote' }).catch(() => {});
}

// --- 2. FIREBASE GOOGLE AUTH & CLOUD SYNC ---
function initFirebase() {
  try {
    const raw = localStorage.getItem(FIREBASE_CFG_KEY);
    if (!raw) return;
    const cfg = JSON.parse(raw);
    if (!cfg.apiKey) return;
    if (!firebase.apps.length) firebase.initializeApp(cfg);
    auth = firebase.auth();
    db = firebase.firestore();
    db.enablePersistence({ synchronizeTabs: true }).catch(() => {});
    auth.onAuthStateChanged(async (user) => {
      currentUser = user;
      updateAuthUI();
      if (user) await loadFromCloud(user.uid);
    });
  } catch (_) {}
}

function updateAuthUI() {
  const icon = document.getElementById('authIcon');
  const label = document.getElementById('authLabel');
  const gate = document.getElementById('googleGateModal');
  if (currentUser) {
    icon.textContent = '🟢';
    label.textContent = currentUser.displayName ? currentUser.displayName.split(' ')[0] : 'Synced';
    if (gate) gate.classList.add('hidden');
  } else {
    icon.textContent = '🔐';
    label.textContent = 'Login with Google';
    if (gate) gate.classList.remove('hidden');
  }
}

window.addEventListener('online', () => {
  if (currentUser && currentUser.email) saveState();
});

async function handleAuthClick() {
  if (currentUser) {
    if (confirm(`Signed in as ${currentUser.email || currentUser.displayName}. Sign out?`)) {
      currentUser = null;
      localStorage.removeItem('sr_user_email');
      updateAuthUI();
    }
    return;
  }
  const email = prompt('Enter your Google Email to continue & sync with MongoDB Cloud:');
  if (!email || !email.includes('@')) return;
  currentUser = { email: email.trim().toLowerCase(), displayName: email.trim().split('@')[0] };
  localStorage.setItem('sr_user_email', JSON.stringify(currentUser));
  updateAuthUI();
  await loadFromCloud(currentUser.email);
}

async function loadFromCloud(email) {
  try {
    const res = await fetch(`/api/app-sync/smart-remote/${encodeURIComponent(email)}`);
    const data = await res.json();
    if (data && data.ok && data.state && data.state.remotes && data.state.remotes.length) {
      state = { ...state, ...data.state };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      renderAll();
    }
  } catch (_) {}
}

function saveState() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  if (currentUser && currentUser.email) {
    fetch('/api/app-sync/smart-remote', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: currentUser.email, state })
    }).catch(() => {});
  }
}

function loadLocalState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed?.remotes?.length) state = { ...state, ...parsed };
    }
  } catch (_) {}
}

// --- 3. RENDER REMOTE & SWIPE ---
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
    mk('✏', 'px-1.5 py-0.5 rounded bg-sky-600 text-[10px]', () => editBtn(idx)),
    mk('▶', 'px-1.5 py-0.5 rounded bg-slate-800 text-[10px]', () => moveBtn(idx, 1))
  );
  return bar;
}

function buildButtonEl(b, idx) {
  const wrap = document.createElement('div');

  if (b.shape === 'dpad') {
    wrap.className = 'col-span-1 flex flex-col items-center justify-center';
    const dpad = document.createElement('div');
    dpad.className = 'btn-3d w-24 h-24 rounded-full bg-slate-800 border-2 border-cyan-500/40 flex flex-col items-center justify-between p-1.5 cursor-pointer';
    dpad.addEventListener('click', () => pressCode(b.label, b.code));

    const up = document.createElement('span');
    up.className = 'text-[10px] font-black text-slate-300';
    up.textContent = '▲';
    const mid = document.createElement('div');
    mid.className = 'flex items-center justify-between w-full px-1';
    const lft = document.createElement('span');
    lft.className = 'text-[10px] font-black text-slate-300';
    lft.textContent = '◀';
    const ok = document.createElement('span');
    ok.className = 'w-8 h-8 rounded-full bg-cyan-500 text-white text-[10px] font-black flex items-center justify-center';
    ok.textContent = 'OK';
    const rgt = document.createElement('span');
    rgt.className = 'text-[10px] font-black text-slate-300';
    rgt.textContent = '▶';
    mid.append(lft, ok, rgt);
    const dn = document.createElement('span');
    dn.className = 'text-[10px] font-black text-slate-300';
    dn.textContent = '▼';

    dpad.append(up, mid, dn);
    wrap.appendChild(dpad);
    if (state.editMode) wrap.appendChild(buildEditBar(idx));
    return wrap;
  }

  if (b.shape === 'rocker') {
    wrap.className = 'flex flex-col items-center';
    const rock = document.createElement('div');
    rock.className = 'btn-3d w-14 h-24 rounded-full bg-slate-800 border border-slate-600 flex flex-col items-center justify-between py-2.5 cursor-pointer';
    rock.addEventListener('click', () => pressCode(b.label, b.code));

    const plus = document.createElement('span');
    plus.className = 'text-xs font-black text-white';
    plus.textContent = '+';
    const lbl = document.createElement('span');
    lbl.className = 'text-[10px] font-extrabold text-cyan-300';
    lbl.textContent = b.label;
    const minus = document.createElement('span');
    minus.className = 'text-xs font-black text-white';
    minus.textContent = '−';

    rock.append(plus, lbl, minus);
    wrap.appendChild(rock);
    if (state.editMode) wrap.appendChild(buildEditBar(idx));
    return wrap;
  }

  const shapeCls = b.shape === 'circle' ? 'rounded-full w-14 h-14 mx-auto'
    : b.shape === 'pill' ? 'rounded-full h-11 px-3'
    : b.shape === 'wide' ? 'col-span-full rounded-2xl h-12'
    : 'rounded-2xl h-14';
  const color = safeColor(b.color);
  const textColor = color.toLowerCase() === '#e2e8f0' ? 'text-slate-900' : 'text-white';

  wrap.className = `${b.shape === 'wide' ? 'col-span-full' : ''} flex flex-col`;
  const btn = document.createElement('button');
  btn.style.background = color;
  btn.className = `btn-3d ${shapeCls} ${textColor} font-black text-xs flex items-center justify-center w-full`;
  btn.textContent = b.label;
  btn.addEventListener('click', () => pressCode(b.label, b.code));
  wrap.appendChild(btn);
  if (state.editMode) wrap.appendChild(buildEditBar(idx));
  return wrap;
}

function pressCode(label, code) {
  if (navigator.vibrate) navigator.vibrate(25);
  if (state.showIrPill) {
    const pill = document.getElementById('irReadoutPill');
    pill.textContent = `IR: ${label} → ${code}`;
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

// --- 4. + ADD / PHOTO SCAN / IMPORT ---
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
    c.width = 16; c.height = 16;
    const ctx = c.getContext('2d');
    ctx.drawImage(img, 0, 0, 16, 16);
    const d = ctx.getImageData(8, 8, 1, 1).data;
    const hex = '#' + [d[0], d[1], d[2]].map((x) => x.toString(16).padStart(2, '0')).join('');
    state.remotes.push({
      id: 'rem_' + Date.now(),
      name: 'Scanned Remote',
      cols: 3,
      finish: 'matte',
      buttons: [
        { id: 's1', label: '⏻', shape: 'circle', color: '#ef4444', code: '0xSCAN01' },
        { id: 's2', label: 'MODE', shape: 'squircle', color: hex, code: '0xSCAN02' },
        { id: 's3', label: '🔇', shape: 'circle', color: hex, code: '0xSCAN03' },
        { id: 's4', label: 'DPAD', shape: 'dpad', color: hex, code: '0xSCAN04' }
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

// --- 5. STUDIO & EDIT MODE ---
function openStudioModal() {
  const rem = getActiveRemote();
  document.getElementById('studioNameInput').value = rem.name;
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

function editBtn(idx) {
  const b = getActiveRemote().buttons[idx];
  const label = prompt('Button Label:', b.label);
  if (label === null) return;
  const shape = prompt('Shape (circle, squircle, pill, wide, dpad, rocker):', b.shape);
  const color = prompt('Color HEX:', b.color);
  const code = prompt('IR HEX / Pronto Code:', b.code);
  if (label) b.label = label;
  if (shape) b.shape = shape;
  if (color) b.color = color;
  if (code) b.code = code;
  saveState();
  renderAll();
}

function addCustomButtonPrompt() {
  const label = prompt('New Button Label:', 'MENU');
  if (!label) return;
  const shape = prompt('Shape (circle, squircle, pill, wide, dpad, rocker):', 'squircle') || 'squircle';
  const code = prompt('IR HEX / Pronto Code:', '0xFF00FF') || '0xFF00FF';
  getActiveRemote().buttons.push({ id: 'b_' + Date.now(), label, shape, color: '#0284c7', code });
  saveState();
  renderAll();
}

function exportShareCode() {
  const rem = getActiveRemote();
  const code = 'IRREMOTE://v1/' + btoa(unescape(encodeURIComponent(JSON.stringify(rem))));
  navigator.clipboard?.writeText(code).catch(() => {});
  prompt('Share Code (copied to clipboard):', code);
}

function openIosModal() {
  document.getElementById('iosModal').classList.remove('hidden');
}

// --- BOOT & SWIPE ---
document.addEventListener('DOMContentLoaded', () => {
  loadLocalState();
  renderAll();
  try {
    const savedUser = localStorage.getItem('sr_user_email');
    if (savedUser) {
      currentUser = JSON.parse(savedUser);
      updateAuthUI();
      if (currentUser && currentUser.email) loadFromCloud(currentUser.email);
    }
  } catch (_) {}
  initFirebase();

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
