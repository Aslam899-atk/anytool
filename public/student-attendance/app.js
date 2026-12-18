// Digital Attendance - Standalone App Logic
const STORAGE_KEY = 'digital_attendance_state_v1';
const FIREBASE_CFG_KEY = 'digital_attendance_firebase_cfg';

function escapeHtml(str) {
  return String(str == null ? '' : str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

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

let state = {
  classes: [
    { id: 'cls_default', name: 'Class 10 - A', sessions: ['Morning', 'Afternoon', 'Evening'] }
  ],
  activeClassId: 'cls_default',
  students: [], // { id, name, roll, age, phone, classId, qr, photo, descriptor }
  attendance: {}, // { "YYYY-MM-DD|classId|session": { studentId: true } }
  holidays: {}    // { "YYYY-MM-DD|classId|session": true }
};

let deferredPrompt = null;
let currentUser = null;
let db = null;
let auth = null;
let scanStream = null;
let scanTimer = null;
let faceModelsLoaded = false;
let tempPhoto = '';
let tempDescriptor = null;
let scanCooldown = false;
let currentFacingMode = 'environment';
let currentScannerMode = 'qr';

// --- 1. ISOLATED PWA & INSTALL ---
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/student-attendance/sw.js', { scope: '/student-attendance' }).catch(() => {});
}

window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredPrompt = e;
});

function isIOS() {
  return /iPad|iPhone|iPod/.test(navigator.userAgent) && !window.MSStream;
}

function handleDownloadApp() {
  if (isIOS()) {
    document.getElementById('iosInstallModal').classList.remove('hidden');
    return;
  }
  if (deferredPrompt) {
    deferredPrompt.prompt();
    deferredPrompt.userChoice.then(() => { deferredPrompt = null; });
    return;
  }
  alert('To install Digital Attendance: open your browser menu (⋮) and tap "Install app" or "Add to Home screen".');
}

// --- 2. FIREBASE AUTH & CLOUD SYNC ---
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
  } catch (e) {
    console.warn('Firebase init skipped:', e);
  }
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
    label.textContent = 'Login';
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
      localStorage.removeItem('da_user_email');
      updateAuthUI();
    }
    return;
  }
  const email = prompt('Enter your Google Email to continue & sync with MongoDB Cloud:');
  if (!email || !email.includes('@')) return;
  currentUser = { email: email.trim().toLowerCase(), displayName: email.trim().split('@')[0] };
  localStorage.setItem('da_user_email', JSON.stringify(currentUser));
  updateAuthUI();
  await loadFromCloud(currentUser.email);
}

async function loadFromCloud(email) {
  try {
    const res = await fetch(`/api/app-sync/digital-attendance/${encodeURIComponent(email)}`);
    const data = await res.json();
    if (data && data.ok && data.state) {
      state = { ...state, ...data.state };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      renderAll();
    }
  } catch (e) {
    console.warn('Cloud load error:', e);
  }
}

function saveState() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  if (currentUser && currentUser.email) {
    fetch('/api/app-sync/digital-attendance', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: currentUser.email, state })
    }).catch(() => {});
  }
}

function loadLocalState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) state = { ...state, ...JSON.parse(raw) };
  } catch (_) {}
}

// --- 3. TABS & INITIALIZATION ---
function switchTab(name) {
  document.querySelectorAll('.tab-panel').forEach((el) => el.classList.add('hidden'));
  document.getElementById(`tab-${name}`).classList.remove('hidden');
  document.querySelectorAll('.tab-btn').forEach((btn) => {
    const active = btn.dataset.tab === name;
    btn.className = active
      ? 'tab-btn tab-active px-3.5 py-2 rounded-xl text-xs font-extrabold whitespace-nowrap transition'
      : 'tab-btn bg-slate-900 border border-slate-800 text-slate-300 px-3.5 py-2 rounded-xl text-xs font-bold whitespace-nowrap transition';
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

function renderSessions() {
  const cls = getActiveClass();
  const sel = document.getElementById('attSession');
  const prev = sel.value;
  sel.replaceChildren();
  (cls?.sessions || ['Morning']).forEach((s) => {
    const opt = document.createElement('option');
    opt.value = s;
    opt.textContent = s;
    sel.appendChild(opt);
  });
  if (cls?.sessions?.includes(prev)) sel.value = prev;
}

// --- 4. ATTENDANCE & HOLIDAY ---
function toggleScanModes() {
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
    btn.className = `flex items-center justify-between p-2.5 rounded-xl border ${present ? 'bg-emerald-500/15 border-emerald-500/40' : 'bg-slate-900/70 border-slate-800'} text-left active:scale-[0.98] transition`;
    btn.addEventListener('click', () => toggleStudentPresent(s.id));

    const left = document.createElement('div');
    left.className = 'flex items-center gap-2.5 min-w-0';
    const img = document.createElement('img');
    img.src = safeImgSrc(s.photo);
    img.className = 'w-9 h-9 rounded-full object-cover border border-slate-700 shrink-0';

    const info = document.createElement('div');
    info.className = 'min-w-0';
    const nm = document.createElement('div');
    nm.className = 'text-xs font-extrabold text-white truncate';
    nm.textContent = s.name;
    const rl = document.createElement('div');
    rl.className = 'text-[10px] text-slate-400';
    rl.textContent = `Roll: ${s.roll}`;
    info.append(nm, rl);
    left.append(img, info);

    const badge = document.createElement('span');
    badge.className = `text-xs font-black px-2 py-1 rounded-lg ${present ? 'bg-emerald-500 text-white' : 'bg-slate-800 text-slate-400'}`;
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
  state.attendance[key][stu.id] = true;
  saveState();
  renderAttendanceRoll();
  playChime();

  const overlay = document.getElementById('confirmOverlay');
  document.getElementById('confirmPhoto').src = safeImgSrc(stu.photo);
  document.getElementById('confirmName').textContent = stu.name;
  document.getElementById('confirmSub').textContent = `Roll ${stu.roll} • Marked Present`;
  overlay.classList.remove('hidden');

  setTimeout(() => {
    overlay.classList.add('hidden');
    scanCooldown = false;
  }, 1200);
}

function playChime() {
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

function markPresentById(stuId) {
  const stu = state.students.find((s) => s.id === stuId);
  if (stu) markPresentByStudent(stu);
}

// --- 5. ULTRA-FAST CONTINUOUS SCANNER (QR / FACE / FINGER) ---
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
        const found = state.students.find((s) => s.qr === val || s.roll === val || s.id === val);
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
  if (currentScannerMode === 'stu_qr') {
    await scanStudentQR(nextFacing);
  } else if (currentScannerMode === 'stu_face') {
    await captureStudentFace(nextFacing);
  } else {
    await openScanner(currentScannerMode, nextFacing);
  }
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
        const stu = state.students.find((s) => s.qr === val || s.id === val || s.roll === val);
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
    const MODEL_URL = 'https://cdn.jsdelivr.net/npm/@vladmandic/face-api/model/';
    await Promise.all([
      faceapi.nets.tinyFaceDetector.loadFromUri(MODEL_URL),
      faceapi.nets.faceLandmark68Net.loadFromUri(MODEL_URL),
      faceapi.nets.faceRecognitionNet.loadFromUri(MODEL_URL)
    ]);
    faceModelsLoaded = true;
    return true;
  } catch (e) {
    console.warn('Face model load failed:', e);
    return false;
  }
}

async function startFaceScanLoop(video) {
  const titleEl = document.getElementById('scannerTitle');
  titleEl.textContent = '⏳ Loading Face AI...';
  const ok = await ensureFaceModels();
  if (!ok) {
    alert('Face AI models could not load. Check internet connection once and retry.');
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

// --- 6. STUDENT MANAGEMENT ---
function renderStudents() {
  const q = (document.getElementById('studentSearch').value || '').toLowerCase();
  const list = document.getElementById('studentsList');
  list.replaceChildren();
  const filtered = state.students.filter((s) => s.name.toLowerCase().includes(q) || s.roll.toLowerCase().includes(q));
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
    alert('QR library not loaded. Connect to internet once to cache it.');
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
      alert('Face AI models could not load. Check internet connection once and retry.');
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
            tempPhoto = canvas.toDataURL('image/jpeg', 0.8);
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
    tempPhoto = reader.result;
    document.getElementById('stuPhotoPreview').src = safeImgSrc(tempPhoto);
    const status = document.getElementById('faceStatusText');
    status.textContent = '⏳ Extracting Face ID...';
    try {
      await ensureFaceModels();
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
  box.innerHTML = '';
  new QRCode(box, { text: s.qr, width: 180, height: 180 });
  document.getElementById('qrCardModal').classList.remove('hidden');
}

// --- 7. CLASS & SCHEDULE MANAGER ---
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
    editB.className = 'p-2 rounded-lg bg-slate-800 text-teal-300 text-xs';
    editB.textContent = '✏️';
    editB.addEventListener('click', () => openClassModal(c.id));
    const delB = document.createElement('button');
    delB.className = 'p-2 rounded-lg bg-rose-500/15 text-rose-400 text-xs';
    delB.textContent = '🗑️';
    delB.addEventListener('click', () => deleteClass(c.id));
    actions.append(editB, delB);

    card.append(left, actions);
    list.appendChild(card);
  });
}

function openClassModal(id = null) {
  if (id) {
    const c = state.classes.find((x) => x.id === id);
    document.getElementById('clsId').value = c.id;
    document.getElementById('clsName').value = c.name;
    document.getElementById('clsSessions').value = (c.sessions || []).join(', ');
  } else {
    document.getElementById('clsId').value = '';
    document.getElementById('clsName').value = '';
    document.getElementById('clsSessions').value = 'Morning, Afternoon, Evening';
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
  const sessions = document.getElementById('clsSessions').value.split(',').map((s) => s.trim()).filter(Boolean);
  const obj = { id, name, sessions: sessions.length ? sessions : ['Morning'] };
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
    sessionKeys.forEach((k) => { if (state.attendance[k]?.[s.id]) present++; });
    const leaves = Math.max(0, sessionKeys.length - present);
    const pct = sessionKeys.length ? Math.round((present / sessionKeys.length) * 100) : 0;
    return { student: s, present, leaves, holidays: holidayCount, pct };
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
  document.getElementById('detailStuName').textContent = `${s.name} (${monthVal})`;
  const [yr, mo] = monthVal.split('-').map(Number);
  const daysInMonth = new Date(yr, mo, 0).getDate();
  const grid = document.getElementById('detailCalendarGrid');
  grid.replaceChildren();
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
  document.getElementById('studentDetailModal').classList.remove('hidden');
}

function exportCSV() {
  const rows = computeReportRows();
  const lines = ['Name,Roll,Present,Leaves,Holidays,Attendance%'];
  rows.forEach((r) => lines.push(`"${r.student.name}","${r.student.roll}",${r.present},${r.leaves},${r.holidays},${r.pct}%`));
  const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `attendance-${document.getElementById('reportMonth').value}.csv`;
  a.click();
}

// --- BOOT ---
document.addEventListener('DOMContentLoaded', () => {
  loadLocalState();
  const today = new Date().toISOString().slice(0, 10);
  document.getElementById('attDate').value = today;
  document.getElementById('reportMonth').value = today.slice(0, 7);

  document.getElementById('topClassSelect').addEventListener('change', (e) => {
    state.activeClassId = e.target.value;
    saveState();
    renderAll();
  });
  document.getElementById('attDate').addEventListener('change', renderAttendanceRoll);
  document.getElementById('attSession').addEventListener('change', renderAttendanceRoll);

  renderAll();
  try {
    const savedUser = localStorage.getItem('da_user_email');
    if (savedUser) {
      currentUser = JSON.parse(savedUser);
      updateAuthUI();
      if (currentUser && currentUser.email) loadFromCloud(currentUser.email);
    }
  } catch (_) {}
  initFirebase();
});
