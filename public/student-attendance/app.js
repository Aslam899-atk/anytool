// Digital Attendance - Standalone App Logic (IndexedDB + Real Google OAuth + MongoDB Sync)
const STORAGE_KEY = 'digital_attendance_state_v1';
const SESSION_KEY = 'da_session_v2';
const PENDING_KEY = 'da_pending_sync';

const _blobCache = new Map();
function safeImgSrc(src) {
  if (typeof src !== 'string') return '/student-attendance/icon.svg';
  if (_blobCache.has(src)) return _blobCache.get(src);
  const m = /^data:image\/(png|jpeg|jpg|webp|gif);base64,([A-Za-z0-9+/=]+)$/i.exec(src);
  if (!m) return '/student-attendance/icon.svg';
  const mime = m[1].toLowerCase();
  const allowed = ['png', 'jpeg', 'jpg', 'webp', 'gif'];
  if (!allowed.includes(mime)) return '/student-attendance/icon.svg';
  try {
    const bin = atob(m[2]);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const url = URL.createObjectURL(new Blob([bytes], { type: mime === 'jpg' ? 'image/jpeg' : `image/${mime}` }));
    _blobCache.set(src, url);
    return url;
  } catch (_) {
    return '/student-attendance/icon.svg';
  }
}

function resizeDataUrl(dataUrl, maxDim = 256) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(img.width * scale));
      c.height = Math.max(1, Math.round(img.height * scale));
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      resolve(c.toDataURL('image/jpeg', 0.78));
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}

// --- Native IndexedDB Store ---
function openIDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('DigitalAttendanceDB', 1);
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

let state = {
  classes: [{ id: 'cls_default', name: 'Class 10 - A', sessions: ['Morning', 'Afternoon', 'Evening'] }],
  activeClassId: 'cls_default',
  students: [],
  attendance: {},
  holidays: {}
};

let currentUser = null; // { email, name, token }
let googleClientId = '';
let scanStream = null;
let scanTimer = null;
let faceModelsLoaded = false;
let tempPhoto = '';
let tempDescriptor = null;
let scanCooldown = false;
let currentFacingMode = 'environment';
let currentScannerMode = 'qr';
let soundEnabled = true;
let studentFilterClass = 'ALL';

// --- 1. ISOLATED PWA ---
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/student-attendance/sw.js', { scope: '/student-attendance' }).catch(() => {});
}

// --- 2. REAL GOOGLE OAUTH & MONGODB CLOUD SYNC ---
async function fetchAuthConfig() {
  try {
    const r = await fetch('/api/auth/config');
    const d = await r.json();
    if (d && d.clientId) googleClientId = d.clientId;
  } catch (_) {}
}

function setSyncPill(text, colorCls) {
  const el = document.getElementById('syncStatusPill');
  if (!el) return;
  el.textContent = text;
  el.className = `px-2 py-1 rounded-lg border text-[10px] font-bold ${colorCls}`;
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
    alert('Please connect to internet once to Sign in with Google.');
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
    const res = await fetch(`/api/app-sync/digital-attendance/${encodeURIComponent(currentUser.email)}`, {
      headers: { Authorization: `Bearer ${currentUser.token}` }
    });
    const data = await res.json();
    if (data && data.ok && data.state) {
      const cs = data.state;
      if (localStorage.getItem(PENDING_KEY) && (state.students.length || Object.keys(state.attendance).length)) {
        const clsMap = new Map((cs.classes || []).map((c) => [c.id, c]));
        state.classes.forEach((c) => clsMap.set(c.id, c));
        const stuMap = new Map((cs.students || []).map((s) => [s.id, s]));
        state.students.forEach((s) => stuMap.set(s.id, s));
        const mergedAtt = { ...(cs.attendance || {}) };
        Object.keys(state.attendance || {}).forEach((k) => {
          mergedAtt[k] = { ...(mergedAtt[k] || {}), ...(state.attendance[k] || {}) };
        });
        state = {
          ...cs,
          ...state,
          classes: Array.from(clsMap.values()),
          students: Array.from(stuMap.values()),
          attendance: mergedAtt,
          holidays: { ...(cs.holidays || {}), ...(state.holidays || {}) }
        };
        await saveState();
      } else {
        state = { ...state, ...cs };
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
    const res = await fetch('/api/app-sync/digital-attendance', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${currentUser.token}` },
      body: JSON.stringify({ email: currentUser.email, state })
    });
    if (res.ok) {
      localStorage.removeItem(PENDING_KEY);
      setSyncPill('🟢 Synced', 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300');
    } else {
      localStorage.setItem(PENDING_KEY, '1');
      setSyncPill('🔴 Sync Err', 'bg-rose-500/15 border-rose-500/40 text-rose-300');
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
  if (fromIdb && Array.isArray(fromIdb.classes)) {
    state = { ...state, ...fromIdb };
    return;
  }
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      state = { ...state, ...JSON.parse(raw) };
      await idbSet(STORAGE_KEY, state);
      localStorage.removeItem(STORAGE_KEY);
    }
  } catch (_) {}
}

// --- 3. TABS & SELECTORS ---
function switchTab(name) {
  document.querySelectorAll('.tab-panel').forEach((el) => el.classList.add('hidden'));
  document.getElementById(`tab-${name}`).classList.remove('hidden');
  document.querySelectorAll('.tab-btn').forEach((btn) => {
    const active = btn.dataset.tab === name;
    btn.className = active
      ? 'tab-btn tab-active px-3.5 py-2 rounded-xl text-xs font-extrabold whitespace-nowrap transition'
      : 'tab-btn bg-slate-900 border border-slate-800 text-slate-300 px-3.5 py-2 rounded-xl text-xs font-bold whitespace-nowrap transition';
  });
  document.querySelectorAll('.mob-tab-btn').forEach((btn) => {
    const active = btn.dataset.tab === name;
    btn.className = active
      ? 'mob-tab-btn tab-active py-2 rounded-xl text-[11px] font-extrabold flex flex-col items-center gap-0.5'
      : 'mob-tab-btn text-slate-300 py-2 rounded-xl text-[11px] font-bold flex flex-col items-center gap-0.5';
  });
  if (name === 'reports') renderReports();
}

function getActiveClass() {
  return state.classes.find((c) => c.id === state.activeClassId) || state.classes[0];
}

function getSessionKey() {
  const date = document.getElementById('attDate').value;
  const session = document.getElementById('attSession').value;
  return `${date}|${state.activeClassId}|${session}`;
}

function renderAll() {
  renderClassSelectors();
  renderSessions();
  renderAttendanceRoll();
  renderStudentClassPills();
  renderStudents();
  renderClasses();
  renderReports();
}

function renderClassSelectors() {
  const top = document.getElementById('topClassSelect');
  const stuSel = document.getElementById('stuClassId');
  const buildOpts = (sel) => {
    sel.replaceChildren();
    state.classes.forEach((c) => {
      const opt = document.createElement('option');
      opt.value = c.id;
      opt.textContent = c.name;
      sel.appendChild(opt);
    });
  };
  buildOpts(top);
  top.value = state.activeClassId;
  if (stuSel) buildOpts(stuSel);
}

function detectClassMode(cls) {
  if (cls?.mode) return cls.mode;
  const first = (cls?.sessions?.[0] || '').toLowerCase();
  if (first.includes('period') || first.includes('hour')) return 'periods';
  if (first === 'morning' || first === 'afternoon' || first === 'evening') return 'shifts';
  return 'custom';
}

function renderSessions() {
  const cls = getActiveClass();
  const mode = detectClassMode(cls);
  const modeBadge = document.getElementById('topClassModeBadge');
  if (modeBadge) {
    modeBadge.textContent = mode === 'periods' ? '⏰ Periods' : mode === 'shifts' ? '☀️ Shifts' : '✏️ Custom';
  }
  const sel = document.getElementById('attSession');
  const prev = sel.value;
  const sessions = cls?.sessions?.length ? cls.sessions : ['Morning'];
  sel.replaceChildren();
  sessions.forEach((s) => {
    const opt = document.createElement('option');
    opt.value = s;
    opt.textContent = s;
    sel.appendChild(opt);
  });
  if (sessions.includes(prev)) sel.value = prev;
  renderQuickSessionPills();
}

function renderQuickSessionPills() {
  const cls = getActiveClass();
  const sessions = cls?.sessions?.length ? cls.sessions : ['Morning'];
  const activeSes = document.getElementById('attSession').value || sessions[0];
  const wrap = document.getElementById('quickSessionPills');
  if (!wrap) return;
  wrap.replaceChildren();
  sessions.forEach((s) => {
    const active = s === activeSes;
    const b = document.createElement('button');
    b.type = 'button';
    b.className = active
      ? 'px-4 py-2 rounded-full bg-teal-500 text-white text-sm font-black shadow min-h-[40px]'
      : 'px-4 py-2 rounded-full bg-slate-800 border border-slate-700 text-slate-300 text-sm font-bold min-h-[40px]';
    b.textContent = s;
    b.addEventListener('click', () => {
      document.getElementById('attSession').value = s;
      renderQuickSessionPills();
      renderAttendanceRoll();
    });
    wrap.appendChild(b);
  });
}

// --- 4. ATTENDANCE & HOLIDAY ---
function toggleScanModes() {
  if (state.holidays[getSessionKey()]) {
    if (!confirm('This session is marked as a Holiday. Take attendance anyway?')) return;
  }
  document.getElementById('scanModesRow').classList.toggle('hidden');
}

function toggleHoliday() {
  const key = getSessionKey();
  if (state.holidays[key]) delete state.holidays[key];
  else state.holidays[key] = true;
  saveState();
  renderAttendanceRoll();
}

function renderAttendanceRoll() {
  const key = getSessionKey();
  const isHoliday = !!state.holidays[key];
  const cls = getActiveClass();
  const dateVal = document.getElementById('attDate').value;
  const sessionVal = document.getElementById('attSession').value || 'Morning';
  const mode = detectClassMode(cls);
  const modeLabel = mode === 'periods' ? 'Periods Mode' : mode === 'shifts' ? 'Shifts Mode' : 'Custom Mode';
  const ctxEl = document.getElementById('activeSessionContext');
  if (ctxEl) ctxEl.textContent = `🏫 ${cls?.name || 'Class'} (${modeLabel}) • ⏰ ${sessionVal} • 📅 ${dateVal}`;
  const lblEl = document.getElementById('bigTakeLabel');
  if (lblEl) lblEl.textContent = `Take Attendance`;

  document.getElementById('holidayBanner').classList.toggle('hidden', !isHoliday);
  document.getElementById('holidayBtn').textContent = isHoliday ? '✅ Unmark Holiday' : '🌴 Mark Holiday';

  const classStudents = state.students.filter((s) => s.classId === state.activeClassId);
  const attMap = state.attendance[key] || {};
  const presentCount = classStudents.filter((s) => attMap[s.id]).length;
  document.getElementById('presentCounter').textContent = `${presentCount} / ${classStudents.length}`;

  const list = document.getElementById('todayRollList');
  list.replaceChildren();
  if (!classStudents.length) {
    const empty = document.createElement('p');
    empty.className = 'text-xs text-slate-400 col-span-2 py-4 text-center';
    empty.textContent = 'No students in this class yet. Add students in the Students tab.';
    list.appendChild(empty);
    return;
  }
  classStudents.forEach((s) => {
    const present = !!attMap[s.id];
    const btn = document.createElement('button');
    btn.className = `flex items-center justify-between p-3.5 rounded-2xl border min-h-[60px] ${present ? 'bg-emerald-500/15 border-emerald-500/40' : 'bg-slate-900/70 border-slate-800'} text-left active:scale-[0.98] transition`;
    btn.addEventListener('click', () => toggleStudentPresent(s.id));

    const left = document.createElement('div');
    left.className = 'flex items-center gap-3 min-w-0';
    const img = document.createElement('img');
    img.src = safeImgSrc(s.photo);
    img.className = 'w-11 h-11 rounded-full object-cover border border-slate-700 shrink-0';

    const info = document.createElement('div');
    info.className = 'min-w-0';
    const nm = document.createElement('div');
    nm.className = 'text-sm font-extrabold text-white truncate';
    nm.textContent = s.name;
    const rl = document.createElement('div');
    rl.className = 'text-xs text-slate-400';
    rl.textContent = `Roll: ${s.roll}`;
    info.append(nm, rl);
    left.append(img, info);

    const badge = document.createElement('span');
    badge.className = `text-sm font-black px-3 py-1.5 rounded-xl ${present ? 'bg-emerald-500 text-white' : 'bg-slate-800 text-slate-400'}`;
    badge.textContent = present ? '✓ P' : 'A';

    btn.append(left, badge);
    list.appendChild(btn);
  });
}

function toggleStudentPresent(stuId) {
  const key = getSessionKey();
  if (!state.attendance[key]) state.attendance[key] = {};
  if (state.attendance[key][stuId]) delete state.attendance[key][stuId];
  else state.attendance[key][stuId] = true;
  saveState();
  renderAttendanceRoll();
}

function markPresentByStudent(stu) {
  if (scanCooldown) return;
  scanCooldown = true;
  const key = getSessionKey();
  if (!state.attendance[key]) state.attendance[key] = {};
  const already = !!state.attendance[key][stu.id];
  if (!already) {
    state.attendance[key][stu.id] = true;
    saveState();
    renderAttendanceRoll();
  }
  playChime();
  if (navigator.vibrate) navigator.vibrate(40);

  const overlay = document.getElementById('confirmOverlay');
  document.getElementById('confirmPhoto').src = safeImgSrc(stu.photo);
  document.getElementById('confirmName').textContent = stu.name;
  document.getElementById('confirmSub').textContent = already
    ? `Roll ${stu.roll} • Already Marked ✓`
    : `Roll ${stu.roll} • Marked Present ✓`;
  overlay.classList.remove('hidden');

  setTimeout(() => {
    overlay.classList.add('hidden');
    scanCooldown = false;
  }, 1200);
}

function markPresentById(stuId) {
  const stu = state.students.find((s) => s.id === stuId);
  if (stu) markPresentByStudent(stu);
}

function toggleSound() {
  soundEnabled = !soundEnabled;
  document.getElementById('soundToggleBtn').textContent = soundEnabled ? '🔊' : '🔇';
}

function playChime() {
  if (!soundEnabled) return;
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(880, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(1320, ctx.currentTime + 0.12);
    gain.gain.setValueAtTime(0.15, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.2);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.2);
  } catch (_) {}
}

// --- 5. ULTRA-FAST CONTINUOUS SCANNER ---
function stopScannerMedia() {
  if (scanTimer) { cancelAnimationFrame(scanTimer); clearTimeout(scanTimer); scanTimer = null; }
  if (scanStream) { scanStream.getTracks().forEach((t) => t.stop()); scanStream = null; }
  const video = document.getElementById('scannerVideo');
  if (video) {
    try { video.pause(); } catch (_) {}
    video.srcObject = null;
  }
}

async function openCameraStream(video, facing) {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    throw new Error('Camera API not available. Open the app over HTTPS.');
  }
  try {
    scanStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: facing } }, audio: false });
  } catch (_) {
    scanStream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
  }
  video.srcObject = scanStream;
  video.setAttribute('playsinline', '');
  video.muted = true;
  await video.play();
}

async function openScanner(mode, facingOverride = null) {
  stopScannerMedia();
  currentScannerMode = mode;
  currentFacingMode = facingOverride || (mode === 'qr' ? 'environment' : 'user');
  const modal = document.getElementById('scannerModal');
  const video = document.getElementById('scannerVideo');
  const fingerView = document.getElementById('fingerView');
  modal.classList.remove('hidden');
  video.classList.add('hidden');
  fingerView.classList.add('hidden');

  const cls = getActiveClass();
  const dateVal = document.getElementById('attDate').value;
  const sessionVal = document.getElementById('attSession').value || 'Morning';
  const scCtx = document.getElementById('scannerContext');
  if (scCtx) scCtx.textContent = `🏫 ${cls?.name || 'Class'} • ⏰ ${sessionVal} • 📅 ${dateVal}`;

  if (mode === 'finger') {
    document.getElementById('scannerTitle').textContent = '👆 Fingerprint / USB Scanner';
    fingerView.classList.remove('hidden');
    const classStudents = state.students.filter((s) => s.classId === state.activeClassId);
    const fList = document.getElementById('fingerQuickList');
    fList.replaceChildren();
    if (!classStudents.length) {
      const p = document.createElement('p');
      p.className = 'col-span-2 text-xs text-slate-400 text-center py-3';
      p.textContent = 'No students in this class yet.';
      fList.appendChild(p);
    } else {
      classStudents.forEach((s) => {
        const b = document.createElement('button');
        b.className = 'p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-bold text-white truncate';
        b.textContent = `${s.name} (${s.roll})`;
        b.addEventListener('click', () => markPresentById(s.id));
        fList.appendChild(b);
      });
    }
    const inp = document.getElementById('fingerInput');
    inp.value = '';
    inp.focus();
    inp.onkeydown = (e) => {
      if (e.key === 'Enter') {
        const val = inp.value.trim();
        inp.value = '';
        const found = classStudents.find((s) => s.qr === val || s.roll === val || s.id === val);
        if (found) markPresentByStudent(found);
      }
    };
    return;
  }

  document.getElementById('scannerTitle').textContent = mode === 'qr' ? '📷 Continuous QR Scanner' : '😊 Continuous Face ID';
  video.classList.remove('hidden');
  try {
    await openCameraStream(video, currentFacingMode);
    if (mode === 'qr') startQRScanLoop(video);
    else await startFaceScanLoop(video);
  } catch (err) {
    alert('Camera error: ' + err.message);
    closeScanner();
  }
}

async function flipCamera() {
  if (currentScannerMode === 'finger') return;
  const nextFacing = currentFacingMode === 'environment' ? 'user' : 'environment';
  stopScannerMedia();
  if (currentScannerMode === 'stu_qr') await scanStudentQR(nextFacing);
  else if (currentScannerMode === 'stu_face') await captureStudentFace(nextFacing);
  else await openScanner(currentScannerMode, nextFacing);
}

function startQRScanLoop(video) {
  if (typeof jsQR === 'undefined') {
    alert('QR library not loaded. Connect to internet once to cache it.');
    closeScanner();
    return;
  }
  const canvas = document.getElementById('scannerCanvas');
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const tick = () => {
    if (!scanStream) return;
    if (video.readyState >= video.HAVE_ENOUGH_DATA && video.videoWidth > 0 && !scanCooldown) {
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const code = jsQR(img.data, img.width, img.height, { inversionAttempts: 'attemptBoth' });
      if (code && code.data) {
        const val = code.data.trim();
        const classStudents = state.students.filter((s) => s.classId === state.activeClassId);
        const stu = classStudents.find((s) => s.qr === val || s.id === val || s.roll === val);
        if (stu) markPresentByStudent(stu);
      }
    }
    scanTimer = requestAnimationFrame(tick);
  };
  scanTimer = requestAnimationFrame(tick);
}

async function ensureFaceModels() {
  if (faceModelsLoaded) return true;
  if (typeof faceapi === 'undefined') return false;
  try {
    const MODEL_URL = 'https://cdn.jsdelivr.net/npm/@vladmandic/face-api@1.7.14/model/';
    await Promise.all([
      faceapi.nets.tinyFaceDetector.loadFromUri(MODEL_URL),
      faceapi.nets.faceLandmark68Net.loadFromUri(MODEL_URL),
      faceapi.nets.faceRecognitionNet.loadFromUri(MODEL_URL)
    ]);
    faceModelsLoaded = true;
    return true;
  } catch (e) {
    return false;
  }
}

async function startFaceScanLoop(video) {
  const titleEl = document.getElementById('scannerTitle');
  titleEl.textContent = '⏳ Loading Face AI...';
  const ok = await ensureFaceModels();
  if (!ok) {
    alert('Face AI models could not load. Connect once to cache them.');
    closeScanner();
    return;
  }
  const enrolled = state.students.filter((s) => s.classId === state.activeClassId && Array.isArray(s.descriptor) && s.descriptor.length === 128);
  if (!enrolled.length) {
    alert('No students have Face ID enrolled in this class yet.');
    closeScanner();
    return;
  }
  titleEl.textContent = '😊 Continuous Face ID';
  const labeled = enrolled.map((s) => new faceapi.LabeledFaceDescriptors(s.id, [new Float32Array(s.descriptor)]));
  const matcher = new faceapi.FaceMatcher(labeled, 0.55);

  const loop = async () => {
    if (!scanStream) return;
    if (!scanCooldown && video.readyState >= 2 && video.videoWidth > 0) {
      try {
        const det = await faceapi.detectSingleFace(video, new faceapi.TinyFaceDetectorOptions()).withFaceLandmarks().withFaceDescriptor();
        if (det) {
          const best = matcher.findBestMatch(det.descriptor);
          if (best.label !== 'unknown') {
            const stu = state.students.find((s) => s.id === best.label);
            if (stu) markPresentByStudent(stu);
          }
        }
      } catch (_) {}
    }
    scanTimer = setTimeout(loop, 350);
  };
  loop();
}

function closeScanner() {
  document.getElementById('scannerModal').classList.add('hidden');
  document.getElementById('confirmOverlay').classList.add('hidden');
  scanCooldown = false;
  stopScannerMedia();
}

// --- 6. STUDENT MANAGEMENT & PRINTABLE QR CARDS ---
function renderStudentClassPills() {
  const wrap = document.getElementById('studentClassPills');
  wrap.replaceChildren();
  const addPill = (id, label) => {
    const b = document.createElement('button');
    const active = studentFilterClass === id;
    b.className = active
      ? 'px-3 py-1 rounded-full bg-teal-500 text-white text-xs font-black whitespace-nowrap'
      : 'px-3 py-1 rounded-full bg-slate-900 border border-slate-800 text-slate-400 text-xs font-bold whitespace-nowrap';
    b.textContent = label;
    b.addEventListener('click', () => { studentFilterClass = id; renderStudentClassPills(); renderStudents(); });
    wrap.appendChild(b);
  };
  addPill('ALL', 'All Classes');
  state.classes.forEach((c) => addPill(c.id, c.name));
}

function renderStudents() {
  const q = (document.getElementById('studentSearch').value || '').toLowerCase();
  const list = document.getElementById('studentsList');
  list.replaceChildren();
  const filtered = state.students.filter((s) => {
    const matchClass = studentFilterClass === 'ALL' || s.classId === studentFilterClass;
    const matchQuery = s.name.toLowerCase().includes(q) || s.roll.toLowerCase().includes(q) || (s.qr || '').toLowerCase().includes(q);
    return matchClass && matchQuery;
  });
  if (!filtered.length) {
    const empty = document.createElement('p');
    empty.className = 'text-xs text-slate-400 col-span-2 text-center py-6';
    empty.textContent = 'No students found.';
    list.appendChild(empty);
    return;
  }
  filtered.forEach((s) => {
    const cls = state.classes.find((c) => c.id === s.classId)?.name || 'Unassigned';
    const card = document.createElement('div');
    card.className = 'glass rounded-2xl p-3 flex items-center justify-between gap-2';

    const left = document.createElement('div');
    left.className = 'flex items-center gap-3 min-w-0';
    const img = document.createElement('img');
    img.src = safeImgSrc(s.photo);
    img.className = 'w-11 h-11 rounded-xl object-cover border border-slate-700 shrink-0';

    const info = document.createElement('div');
    info.className = 'min-w-0';
    const nm = document.createElement('div');
    nm.className = 'text-sm font-black text-white truncate';
    nm.textContent = s.name;
    const meta = document.createElement('div');
    meta.className = 'text-[11px] text-slate-400';
    meta.textContent = `Roll: ${s.roll} • ${cls}`;
    info.append(nm, meta);
    left.append(img, info);

    const actions = document.createElement('div');
    actions.className = 'flex items-center gap-1 shrink-0';
    const mkBtn = (txt, title, clsName, fn) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.title = title;
      b.className = clsName;
      b.textContent = txt;
      b.addEventListener('click', fn);
      return b;
    };
    actions.append(
      mkBtn('🪪', 'QR Card', 'p-2 rounded-lg bg-slate-800 text-sky-300 text-xs', () => showQRCard(s.id)),
      mkBtn('✏️', 'Edit', 'p-2 rounded-lg bg-slate-800 text-teal-300 text-xs', () => openStudentModal(s.id)),
      mkBtn('🗑️', 'Delete', 'p-2 rounded-lg bg-rose-500/15 text-rose-400 text-xs', () => deleteStudent(s.id))
    );
    card.append(left, actions);
    list.appendChild(card);
  });
}

function openStudentModal(id = null) {
  tempPhoto = '';
  tempDescriptor = null;
  document.getElementById('faceStatusText').textContent = '';
  renderClassSelectors();
  if (id) {
    const s = state.students.find((x) => x.id === id);
    document.getElementById('studentModalTitle').textContent = 'Edit Student';
    document.getElementById('stuId').value = s.id;
    document.getElementById('stuName').value = s.name;
    document.getElementById('stuRoll').value = s.roll;
    document.getElementById('stuAge').value = s.age || '';
    document.getElementById('stuPhone').value = s.phone || '';
    document.getElementById('stuClassId').value = s.classId;
    document.getElementById('stuQr').value = s.qr || '';
    document.getElementById('stuPhotoPreview').src = safeImgSrc(s.photo);
    tempPhoto = s.photo || '';
    tempDescriptor = s.descriptor || null;
  } else {
    document.getElementById('studentModalTitle').textContent = 'Add Student';
    document.getElementById('stuId').value = '';
    document.getElementById('stuName').value = '';
    document.getElementById('stuRoll').value = '';
    document.getElementById('stuAge').value = '';
    document.getElementById('stuPhone').value = '';
    document.getElementById('stuClassId').value = state.activeClassId;
    document.getElementById('stuQr').value = '';
    document.getElementById('stuPhotoPreview').src = '/student-attendance/icon.svg';
  }
  document.getElementById('studentModal').classList.remove('hidden');
}

function closeStudentModal() {
  document.getElementById('studentModal').classList.add('hidden');
}

async function scanStudentQR(facingOverride = 'environment') {
  stopScannerMedia();
  currentScannerMode = 'stu_qr';
  currentFacingMode = facingOverride;
  if (typeof jsQR === 'undefined') {
    alert('QR library not loaded. Connect once to cache it.');
    return;
  }
  const modal = document.getElementById('scannerModal');
  const video = document.getElementById('scannerVideo');
  const fingerView = document.getElementById('fingerView');
  modal.classList.remove('hidden');
  fingerView.classList.add('hidden');
  video.classList.remove('hidden');
  document.getElementById('scannerTitle').textContent = '📷 Scan Student QR Card';
  try {
    await openCameraStream(video, currentFacingMode);
    const canvas = document.getElementById('scannerCanvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const tick = () => {
      if (!scanStream) return;
      if (video.readyState >= video.HAVE_ENOUGH_DATA && video.videoWidth > 0) {
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const code = jsQR(img.data, img.width, img.height, { inversionAttempts: 'attemptBoth' });
        if (code && code.data) {
          document.getElementById('stuQr').value = code.data.trim();
          playChime();
          closeScanner();
          return;
        }
      }
      scanTimer = requestAnimationFrame(tick);
    };
    scanTimer = requestAnimationFrame(tick);
  } catch (err) {
    alert('Camera error: ' + err.message);
    closeScanner();
  }
}

async function captureStudentFace(facingOverride = 'user') {
  stopScannerMedia();
  currentScannerMode = 'stu_face';
  currentFacingMode = facingOverride;
  const modal = document.getElementById('scannerModal');
  const video = document.getElementById('scannerVideo');
  const fingerView = document.getElementById('fingerView');
  modal.classList.remove('hidden');
  fingerView.classList.add('hidden');
  video.classList.remove('hidden');
  document.getElementById('scannerTitle').textContent = '⏳ Loading Face AI...';
  try {
    await openCameraStream(video, currentFacingMode);
    const ok = await ensureFaceModels();
    if (!ok) {
      alert('Face AI models could not load. Connect once to cache them.');
      closeScanner();
      return;
    }
    document.getElementById('scannerTitle').textContent = '📸 Detecting Face... Hold Still';
    const loop = async () => {
      if (!scanStream) return;
      if (video.readyState >= 2 && video.videoWidth > 0) {
        try {
          const det = await faceapi.detectSingleFace(video, new faceapi.TinyFaceDetectorOptions()).withFaceLandmarks().withFaceDescriptor();
          if (det) {
            const canvas = document.getElementById('scannerCanvas');
            canvas.width = video.videoWidth;
            canvas.height = video.videoHeight;
            canvas.getContext('2d').drawImage(video, 0, 0);
            tempPhoto = await resizeDataUrl(canvas.toDataURL('image/jpeg', 0.8), 256);
            tempDescriptor = Array.from(det.descriptor);
            document.getElementById('stuPhotoPreview').src = safeImgSrc(tempPhoto);
            document.getElementById('faceStatusText').textContent = '✅ Face ID captured & enrolled!';
            playChime();
            closeScanner();
            return;
          }
        } catch (_) {}
      }
      scanTimer = setTimeout(loop, 300);
    };
    loop();
  } catch (err) {
    alert('Camera error: ' + err.message);
    closeScanner();
  }
}

async function handlePhotoUpload(e) {
  const file = e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = async () => {
    tempPhoto = await resizeDataUrl(reader.result, 256);
    document.getElementById('stuPhotoPreview').src = safeImgSrc(tempPhoto);
    const status = document.getElementById('faceStatusText');
    status.textContent = '⏳ Extracting Face ID...';
    try {
      const ok = await ensureFaceModels();
      if (!ok) { status.textContent = 'Photo saved (Face AI offline).'; return; }
      const img = await faceapi.fetchImage(tempPhoto);
      const det = await faceapi.detectSingleFace(img, new faceapi.TinyFaceDetectorOptions()).withFaceLandmarks().withFaceDescriptor();
      if (det) {
        tempDescriptor = Array.from(det.descriptor);
        status.textContent = '✅ Face ID enrolled!';
      } else {
        status.textContent = '⚠️ No face detected (photo saved).';
      }
    } catch {
      status.textContent = 'Photo saved.';
    }
  };
  reader.readAsDataURL(file);
}

function saveStudent() {
  const id = document.getElementById('stuId').value || 'stu_' + Date.now();
  const name = document.getElementById('stuName').value.trim();
  const roll = document.getElementById('stuRoll').value.trim();
  if (!name || !roll) return alert('Name and Roll No are required.');
  const obj = {
    id,
    name,
    roll,
    age: document.getElementById('stuAge').value.trim(),
    phone: document.getElementById('stuPhone').value.trim(),
    classId: document.getElementById('stuClassId').value,
    qr: document.getElementById('stuQr').value.trim() || `DA-${roll}-${id.slice(-4)}`,
    photo: tempPhoto,
    descriptor: tempDescriptor
  };
  const idx = state.students.findIndex((s) => s.id === id);
  if (idx >= 0) state.students[idx] = obj;
  else state.students.push(obj);
  saveState();
  closeStudentModal();
  renderAll();
}

function deleteStudent(id) {
  if (!confirm('Delete this student?')) return;
  state.students = state.students.filter((s) => s.id !== id);
  saveState();
  renderAll();
}

function showQRCard(id) {
  const s = state.students.find((x) => x.id === id);
  if (!s) return;
  document.getElementById('qrCardName').textContent = s.name;
  document.getElementById('qrCardMeta').textContent = `Roll: ${s.roll} • ${s.qr}`;
  const box = document.getElementById('qrCardBox');
  box.replaceChildren();
  new QRCode(box, { text: s.qr, width: 180, height: 180 });
  document.getElementById('qrCardModal').classList.remove('hidden');
}

function closeQRCardModal() {
  document.body.classList.remove('printing-qr');
  document.getElementById('qrCardModal').classList.add('hidden');
}

function printQRModal() {
  document.body.classList.add('printing-qr');
  window.print();
  setTimeout(() => document.body.classList.remove('printing-qr'), 500);
}

function openAllQRCards() {
  const grid = document.getElementById('qrSheetGrid');
  grid.replaceChildren();
  const list = studentFilterClass === 'ALL'
    ? state.students
    : state.students.filter((s) => s.classId === studentFilterClass);
  if (!list.length) return alert('No students to print.');
  list.forEach((s) => {
    const card = document.createElement('div');
    card.className = 'border border-slate-300 rounded-2xl p-3 text-center space-y-1.5';
    const nm = document.createElement('div');
    nm.className = 'font-black text-sm';
    nm.textContent = s.name;
    const meta = document.createElement('div');
    meta.className = 'text-[11px] text-slate-600 font-bold';
    meta.textContent = `Roll: ${s.roll}`;
    const qrBox = document.createElement('div');
    qrBox.className = 'flex justify-center py-1';
    new QRCode(qrBox, { text: s.qr, width: 110, height: 110 });
    const codeTxt = document.createElement('div');
    codeTxt.className = 'text-[10px] font-mono text-slate-500';
    codeTxt.textContent = s.qr;
    card.append(nm, meta, qrBox, codeTxt);
    grid.appendChild(card);
  });
  document.getElementById('qrSheetModal').classList.remove('hidden');
}

function closeQRSheetModal() {
  document.body.classList.remove('printing-qr');
  document.getElementById('qrSheetModal').classList.add('hidden');
}

// --- 7. CLASS, SCHEDULE & BACKUP ---
function renderClasses() {
  const list = document.getElementById('classesList');
  list.replaceChildren();
  state.classes.forEach((c) => {
    const card = document.createElement('div');
    card.className = 'glass rounded-2xl p-4 flex items-center justify-between gap-3';

    const left = document.createElement('div');
    const nm = document.createElement('div');
    nm.className = 'text-sm font-black text-white';
    nm.textContent = c.name;
    const ses = document.createElement('div');
    ses.className = 'text-xs text-slate-400 mt-0.5';
    ses.textContent = `Sessions: ${(c.sessions || []).join(', ')}`;
    left.append(nm, ses);

    const actions = document.createElement('div');
    actions.className = 'flex items-center gap-1.5';
    const editB = document.createElement('button');
    editB.className = 'p-2.5 min-w-[40px] min-h-[40px] rounded-xl bg-slate-800 text-teal-300 text-xs';
    editB.textContent = '✏️';
    editB.addEventListener('click', () => openClassModal(c.id));
    const delB = document.createElement('button');
    delB.className = 'p-2.5 min-w-[40px] min-h-[40px] rounded-xl bg-rose-500/15 text-rose-400 text-xs';
    delB.textContent = '🗑️';
    delB.addEventListener('click', () => deleteClass(c.id));
    actions.append(editB, delB);

    card.append(left, actions);
    list.appendChild(card);
  });
}

function applyClassPreset(mode) {
  document.getElementById('clsMode').value = mode;
  const presets = {
    shifts: 'Morning, Afternoon, Evening',
    periods: 'Period 1, Period 2, Period 3, Period 4, Period 5, Period 6'
  };
  if (presets[mode]) document.getElementById('clsSessions').value = presets[mode];
  ['shifts', 'periods', 'custom'].forEach((m) => {
    const b = document.getElementById(`preset${m[0].toUpperCase() + m.slice(1)}Btn`);
    if (!b) return;
    b.className = m === mode
      ? 'py-2.5 px-2 rounded-xl bg-teal-500/20 border border-teal-500/50 text-teal-300 text-xs font-extrabold'
      : 'py-2.5 px-2 rounded-xl bg-slate-800 border border-slate-700 text-slate-300 text-xs font-extrabold';
  });
}

function openClassModal(id = null) {
  if (id) {
    const c = state.classes.find((x) => x.id === id);
    document.getElementById('clsId').value = c.id;
    document.getElementById('clsName').value = c.name;
    document.getElementById('clsSessions').value = (c.sessions || []).join(', ');
    applyClassPreset(detectClassMode(c));
    document.getElementById('clsSessions').value = (c.sessions || []).join(', ');
  } else {
    document.getElementById('clsId').value = '';
    document.getElementById('clsName').value = '';
    applyClassPreset('shifts');
  }
  document.getElementById('classModal').classList.remove('hidden');
}

function closeClassModal() {
  document.getElementById('classModal').classList.add('hidden');
}

function saveClass() {
  const id = document.getElementById('clsId').value || 'cls_' + Date.now();
  const name = document.getElementById('clsName').value.trim();
  if (!name) return alert('Class name is required.');
  const mode = document.getElementById('clsMode').value || 'shifts';
  const sessions = document.getElementById('clsSessions').value.split(',').map((s) => s.trim()).filter(Boolean);
  const obj = { id, name, mode, sessions: sessions.length ? sessions : ['Morning'] };
  const idx = state.classes.findIndex((c) => c.id === id);
  if (idx >= 0) state.classes[idx] = obj;
  else state.classes.push(obj);
  state.activeClassId = id;
  saveState();
  closeClassModal();
  renderAll();
}

function deleteClass(id) {
  if (state.classes.length <= 1) return alert('At least one class is required.');
  if (!confirm('Delete this class?')) return;
  state.classes = state.classes.filter((c) => c.id !== id);
  if (state.activeClassId === id) state.activeClassId = state.classes[0].id;
  saveState();
  renderAll();
}

function exportBackupJSON() {
  const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `digital-attendance-backup-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
}

function importBackupJSON(e) {
  const file = e.target.files[0];
  if (!file) return;
  const r = new FileReader();
  r.onload = () => {
    try {
      const data = JSON.parse(r.result);
      if (!Array.isArray(data.classes) || !Array.isArray(data.students)) throw new Error('Invalid backup file');
      state = { ...state, ...data };
      saveState();
      renderAll();
      alert('Backup restored!');
    } catch (err) {
      alert('Failed to restore: ' + err.message);
    }
  };
  r.readAsText(file);
}

// --- 8. REPORTS & CSV EXPORT ---
function computeReportRows() {
  const monthVal = document.getElementById('reportMonth').value;
  const scope = document.getElementById('reportScope').value;
  const prefix = scope === 'year' ? monthVal.slice(0, 4) : monthVal;

  const classStudents = state.students.filter((s) => s.classId === state.activeClassId);
  const sessionKeys = Object.keys(state.attendance).filter((k) => {
    const [d, cid] = k.split('|');
    return cid === state.activeClassId && d.startsWith(prefix) && !state.holidays[k];
  });
  const holidayCount = Object.keys(state.holidays).filter((k) => {
    const [d, cid] = k.split('|');
    return cid === state.activeClassId && d.startsWith(prefix);
  }).length;

  return classStudents.map((s) => {
    let present = 0;
    const leaveMap = {};
    sessionKeys.slice().sort().forEach((k) => {
      if (state.attendance[k]?.[s.id]) {
        present++;
      } else {
        const [d, , ses] = k.split('|');
        if (!leaveMap[d]) leaveMap[d] = [];
        leaveMap[d].push(ses || 'Session');
      }
    });
    const leaveList = Object.keys(leaveMap).sort().map((d) => ({ date: d, sessions: leaveMap[d] }));
    const leaves = Math.max(0, sessionKeys.length - present);
    const pct = sessionKeys.length ? Math.round((present / sessionKeys.length) * 100) : 0;
    return { student: s, present, leaves, holidays: holidayCount, pct, leaveList };
  });
}

function renderReports() {
  const rows = computeReportRows();
  const tbody = document.getElementById('reportsTableBody');
  tbody.replaceChildren();
  if (!rows.length) {
    const tr = document.createElement('tr');
    const td = document.createElement('td');
    td.colSpan = 5;
    td.className = 'px-3 py-6 text-center text-slate-400';
    td.textContent = 'No students in this class.';
    tr.appendChild(td);
    tbody.appendChild(tr);
    return;
  }
  rows.forEach((r) => {
    const tr = document.createElement('tr');
    tr.className = 'hover:bg-slate-800/50 cursor-pointer';
    tr.addEventListener('click', () => openStudentDetail(r.student.id));

    const tdName = document.createElement('td');
    tdName.className = 'px-3 py-2.5 font-bold text-white';
    tdName.textContent = r.student.name + ' ';
    const rollSpan = document.createElement('span');
    rollSpan.className = 'text-[10px] text-slate-400';
    rollSpan.textContent = `(${r.student.roll})`;
    tdName.appendChild(rollSpan);

    const mkCell = (val, cls) => {
      const td = document.createElement('td');
      td.className = cls;
      td.textContent = String(val);
      return td;
    };
    tr.append(
      tdName,
      mkCell(r.present, 'px-3 py-2.5 text-center text-emerald-400 font-bold'),
      mkCell(r.leaves, 'px-3 py-2.5 text-center text-rose-400 font-bold'),
      mkCell(r.holidays, 'px-3 py-2.5 text-center text-amber-300 font-bold'),
      mkCell(`${r.pct}%`, `px-3 py-2.5 text-right font-black ${r.pct >= 75 ? 'text-emerald-400' : 'text-amber-400'}`)
    );
    tbody.appendChild(tr);
  });
}

function openStudentDetail(stuId) {
  const s = state.students.find((x) => x.id === stuId);
  if (!s) return;
  const monthVal = document.getElementById('reportMonth').value;
  const scope = document.getElementById('reportScope').value;
  const grid = document.getElementById('detailCalendarGrid');
  grid.replaceChildren();

  if (scope === 'year') {
    const yr = monthVal.slice(0, 4);
    document.getElementById('detailStuName').textContent = `${s.name} (${yr} Annual)`;
    grid.className = 'grid grid-cols-3 gap-2 text-center text-xs';
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    months.forEach((mName, i) => {
      const prefix = `${yr}-${String(i + 1).padStart(2, '0')}`;
      const keys = Object.keys(state.attendance).filter((k) => {
        const [d, cid] = k.split('|');
        return cid === state.activeClassId && d.startsWith(prefix) && !state.holidays[k];
      });
      let p = 0;
      keys.forEach((k) => { if (state.attendance[k]?.[stuId]) p++; });
      const pct = keys.length ? Math.round((p / keys.length) * 100) : '-';
      const cell = document.createElement('div');
      cell.className = 'p-2.5 rounded-xl bg-slate-800/80 border border-slate-700';
      const top = document.createElement('div');
      top.className = 'font-black text-white';
      top.textContent = mName;
      const sub = document.createElement('div');
      sub.className = 'text-[11px] text-teal-300 font-bold mt-0.5';
      sub.textContent = keys.length ? `${p}/${keys.length} (${pct}%)` : 'No data';
      cell.append(top, sub);
      grid.appendChild(cell);
    });
  } else {
    document.getElementById('detailStuName').textContent = `${s.name} (${monthVal})`;
    grid.className = 'grid grid-cols-7 gap-1.5 text-center text-xs';
    const [yr, mo] = monthVal.split('-').map(Number);
    const daysInMonth = new Date(yr, mo, 0).getDate();
    for (let d = 1; d <= daysInMonth; d++) {
      const ds = `${monthVal}-${String(d).padStart(2, '0')}`;
      const keys = Object.keys(state.attendance).filter((k) => k.startsWith(`${ds}|${state.activeClassId}|`));
      const hol = Object.keys(state.holidays).some((k) => k.startsWith(`${ds}|${state.activeClassId}|`));
      const pres = keys.some((k) => state.attendance[k]?.[stuId]);
      const cls = hol ? 'bg-amber-500/20 text-amber-300' : pres ? 'bg-emerald-500/25 text-emerald-300' : keys.length ? 'bg-rose-500/20 text-rose-300' : 'bg-slate-800/60 text-slate-500';
      const cell = document.createElement('div');
      cell.className = `p-2 rounded-lg font-bold ${cls}`;
      cell.textContent = String(d);
      grid.appendChild(cell);
    }
  }
  const rows = computeReportRows();
  const row = rows.find((r) => r.student.id === stuId);
  const leaveWrap = document.getElementById('detailLeaveDates');
  if (leaveWrap) {
    leaveWrap.replaceChildren();
    const list = row ? row.leaveList : [];
    if (!list.length) {
      const ok = document.createElement('div');
      ok.className = 'p-2.5 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 font-bold text-center';
      ok.textContent = '🎉 Zero Leaves in this period!';
      leaveWrap.appendChild(ok);
    } else {
      list.forEach((item) => {
        const div = document.createElement('div');
        div.className = 'flex items-center justify-between px-3 py-2 rounded-xl bg-rose-500/10 border border-rose-500/30';
        const dt = document.createElement('span');
        dt.className = 'font-extrabold text-rose-200';
        dt.textContent = item.date;
        const ses = document.createElement('span');
        ses.className = 'text-[11px] font-bold text-rose-300';
        ses.textContent = item.sessions.join(', ');
        div.append(dt, ses);
        leaveWrap.appendChild(div);
      });
    }
  }
  document.getElementById('studentDetailModal').classList.remove('hidden');
}

function exportCSV() {
  const rows = computeReportRows();
  const scope = document.getElementById('reportScope').value;
  const monthVal = document.getElementById('reportMonth').value;
  const lines = ['Name,Roll,Present,Leaves,Holidays,Attendance%,Leave Dates'];
  rows.forEach((r) => {
    const ld = (r.leaveList || []).map((x) => `${x.date} (${x.sessions.join('/')})`).join('; ');
    lines.push(`"${r.student.name}","${r.student.roll}",${r.present},${r.leaves},${r.holidays},${r.pct}%,"${ld}"`);
  });
  const blob = new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `attendance-${scope === 'year' ? monthVal.slice(0, 4) : monthVal}.csv`;
  a.click();
}

// --- BOOT ---
document.addEventListener('DOMContentLoaded', async () => {
  await loadLocalState();
  const today = new Date().toISOString().slice(0, 10);
  document.getElementById('attDate').value = today;
  document.getElementById('reportMonth').value = today.slice(0, 7);

  document.getElementById('topClassSelect').addEventListener('change', (e) => {
    state.activeClassId = e.target.value;
    saveState();
    renderAll();
  });
  document.getElementById('attDate').addEventListener('change', renderAttendanceRoll);
  document.getElementById('attSession').addEventListener('change', () => {
    renderQuickSessionPills();
    renderAttendanceRoll();
  });

  renderAll();
  if ((location.hostname === 'localhost' || location.hostname === '127.0.0.1') && new URLSearchParams(location.search).get('preview') === '1') {
    document.getElementById('googleGateModal').classList.add('hidden');
    if (state.classes.length < 2) {
      state.classes = [
        { id: 'cls_default', name: 'Class 10 - A', mode: 'shifts', sessions: ['Morning', 'Afternoon', 'Evening'] },
        { id: 'cls_p', name: 'Class 12 - Science', mode: 'periods', sessions: ['Period 1', 'Period 2', 'Period 3', 'Period 4', 'Period 5', 'Period 6'] }
      ];
      state.students = [
        { id: 's1', name: 'Amina Rahman', roll: '101', classId: 'cls_default', qr: 'DA-101' },
        { id: 's2', name: 'Rahul Krishna', roll: '102', classId: 'cls_default', qr: 'DA-102' },
        { id: 's3', name: 'Fathima N', roll: '201', classId: 'cls_p', qr: 'DA-201' }
      ];
      renderAll();
    }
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
});
