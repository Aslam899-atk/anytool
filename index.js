require('dotenv').config();
const express = require('express');
const cors = require('cors');
const multer = require('multer');
const { PDFDocument } = require('pdf-lib');
const createQpdf = require('@neslinesli93/qpdf-wasm');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { spawn } = require('child_process');
const { MongoClient } = require('mongodb');
const rateLimit = require('express-rate-limit');

let mongoDb = null;
if (process.env.MONGODB_URI) {
    MongoClient.connect(process.env.MONGODB_URI)
        .then(client => {
            mongoDb = client.db('anytool');
            console.log('[MongoDB] Connected successfully!');
        })
        .catch(err => console.error('[MongoDB] Connection error:', err.message));
}

const app = express();
const port = process.env.PORT || 3000;

app.set('trust proxy', 1);
const apiLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 300,
    standardHeaders: true,
    legacyHeaders: false
});
app.use(apiLimiter);

app.use(cors());
app.use(express.json({ limit: '15mb' }));
app.use(express.urlencoded({ extended: true, limit: '15mb' }));

// Security headers & HTTPS enforcement (prevents Chrome "Not secure" / Mixed Content warnings)
app.use((req, res, next) => {
    const proto = req.headers['x-forwarded-proto'];
    if (proto === 'http' && req.hostname && !/^(localhost|127\.0\.0\.1)$/i.test(req.hostname)) {
        return res.redirect(301, `https://${req.headers.host}${req.originalUrl}`);
    }
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    res.setHeader('Content-Security-Policy', 'upgrade-insecure-requests');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
});

// SEO: Redirect /index.html to / and add canonical Link header for .html aliases
app.use((req, res, next) => {
    if (req.path === '/index.html') {
        return res.redirect(301, '/');
    }
    if (req.path.endsWith('.html') && !req.path.startsWith('/google')) {
        const cleanPath = req.path.slice(0, -5);
        res.setHeader('Link', `<https://any-tools.onrender.com${cleanPath}>; rel="canonical"`);
    }
    next();
});

// Serve static files from the "public" directory (with clean .html extension resolution)
app.use(express.static(path.join(__dirname, 'public'), { extensions: ['html'] }));

// Configure Multer to store files in memory (zero disk storage, 100% privacy)
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 50 * 1024 * 1024 } });

// --- API ROUTES ---

// 1. Merge PDF API
app.post('/api/merge-pdf', upload.array('pdfs', 30), async (req, res) => {
    try {
        if (!Array.isArray(req.files) || req.files.length < 2) {
            return res.status(400).send('Please upload at least 2 PDF files.');
        }

        const mergedPdf = await PDFDocument.create();

        for (const file of req.files) {
            const pdf = await PDFDocument.load(file.buffer, { ignoreEncryption: true });

// 1b. Protect PDF API (256-bit AES Encryption)
app.post('/api/protect-pdf', upload.single('pdf'), async (req, res) => {
    try {
        if (!req.file) return res.status(400).json({ error: 'Please upload a PDF file.' });
        const userPassword = (req.body.password || '').trim();
        const ownerPassword = (req.body.ownerPassword || userPassword || '').trim();
        if (!userPassword) return res.status(400).json({ error: 'Password is required to protect PDF.' });

        const q = await createQpdf();
        const inName = `/in_${Date.now()}_${Math.random().toString(36).substr(2, 5)}.pdf`;
        const outName = `/out_${Date.now()}_${Math.random().toString(36).substr(2, 5)}.pdf`;

        q.FS.writeFile(inName, req.file.buffer);
        q.callMain([inName, '--encrypt', userPassword, ownerPassword, '256', '--', outName]);

        const encBytes = q.FS.readFile(outName);
        try { q.FS.unlink(inName); q.FS.unlink(outName); } catch (e) {}

        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', 'attachment; filename="protected_document.pdf"');
        res.send(Buffer.from(encBytes));
    } catch (err) {
        console.error('Error protecting PDF:', err);
        res.status(500).json({ error: 'Failed to protect PDF: ' + err.message });
    }
});

// 1c. Unlock PDF API (Remove Password & Security)
app.post('/api/unlock-pdf', upload.single('pdf'), async (req, res) => {
    try {
        if (!req.file) return res.status(400).json({ error: 'Please upload a PDF file.' });
        const password = (req.body.password || '').trim();

        const q = await createQpdf();
        const inName = `/in_${Date.now()}_${Math.random().toString(36).substr(2, 5)}.pdf`;
        const outName = `/out_${Date.now()}_${Math.random().toString(36).substr(2, 5)}.pdf`;

        q.FS.writeFile(inName, req.file.buffer);
        const args = [inName];
        if (password) {
            args.push('--password=' + password);
        }
        args.push('--decrypt', outName);

        q.callMain(args);

        const decBytes = q.FS.readFile(outName);
        try { q.FS.unlink(inName); q.FS.unlink(outName); } catch (e) {}

        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', 'attachment; filename="unlocked_document.pdf"');
        res.send(Buffer.from(decBytes));
    } catch (err) {
        console.error('Error unlocking PDF:', err);
        res.status(400).json({ error: 'Incorrect password or unable to unlock PDF: ' + err.message });
    }
});

// 1d. Remove PDF Pages API
app.post('/api/remove-pdf-pages', upload.single('pdf'), async (req, res) => {
    try {
        if (!req.file) return res.status(400).json({ error: 'Please upload a PDF file.' });
        const pagesToRemove = (req.body.pages || '')
            .toString()
            .split(',')
            .map(p => parseInt(p.trim(), 10))
            .filter(p => !isNaN(p) && p > 0);

        if (pagesToRemove.length === 0) {
            return res.status(400).json({ error: 'Please specify at least one page number to remove.' });
        }

        const pdfDoc = await PDFDocument.load(req.file.buffer, { ignoreEncryption: true });
        const totalPages = pdfDoc.getPageCount();

        const sortedIndices = [...new Set(pagesToRemove)]
            .map(p => p - 1)
            .filter(idx => idx >= 0 && idx < totalPages)
            .sort((a, b) => b - a);

        if (sortedIndices.length >= totalPages) {
            return res.status(400).json({ error: 'Cannot remove all pages from the PDF document.' });
        }

        for (const idx of sortedIndices) {
            pdfDoc.removePage(idx);
        }

        const newPdfBytes = await pdfDoc.save();

        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', 'attachment; filename="pages_removed_anytool.pdf"');
        res.send(Buffer.from(newPdfBytes));
    } catch (err) {
        console.error('Error removing PDF pages:', err);
        res.status(500).json({ error: 'Failed to remove pages from PDF: ' + err.message });
    }
});

            const copiedPages = await mergedPdf.copyPages(pdf, pdf.getPageIndices());
            copiedPages.forEach((page) => mergedPdf.addPage(page));
        }

        const mergedPdfBytes = await mergedPdf.save();

        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', 'attachment; filename="merged_anytool.pdf"');
        res.send(Buffer.from(mergedPdfBytes));
    } catch (error) {
        console.error('Error merging PDF:', error);
        res.status(500).send('An error occurred while merging PDFs.');
    }
});

function escapeHtml(text) {
    if (!text) return '';
    return text.toString()
    if (text === null || text === undefined) return '';
    const str = typeof text === 'string' ? text : String(text);
    return str
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
}

// 1B. Video / Audio / Thumbnail Downloader (Python yt-dlp)
app.post('/download', (req, res) => {
    const mediaUrl = (req.body.url || '').trim();
    const formatOption = req.body.formatOption || 'video';
    if (!mediaUrl || !/^https?:\/\//i.test(mediaUrl)) {
        return res.status(400).send('Please enter a valid http/https URL.');
    }

    const jobDir = fs.mkdtempSync(path.join(os.tmpdir(), 'anytool_dl_'));
    const outTemplate = path.join(jobDir, '%(title).80s.%(ext)s');
    const args = [
        '-m', 'yt_dlp',
        '--no-playlist',
        '--no-check-certificates',
        '--restrict-filenames',
        '--js-runtimes', `node:${process.execPath}`,
        '--extractor-args', 'youtube:player_client=android,web',
        '-o', outTemplate
    ];

    if (formatOption === 'audio') {
        args.push('-f', 'bestaudio[ext=m4a]/bestaudio/best');
    } else if (formatOption === 'image') {
        args.push('--skip-download', '--write-thumbnail', '--convert-thumbnails', 'jpg');
    } else {
        args.push('-f', 'best[ext=mp4]/best');
    }
    args.push(mediaUrl);

    const pyCmd = process.platform === 'win32' ? 'python' : 'python3';
    const child = spawn(pyCmd, args, { windowsHide: true });
    let errLog = '';
    child.stderr.on('data', d => { errLog += d.toString(); });
    child.on('error', (err) => {
        try { fs.rmSync(jobDir, { recursive: true, force: true }); } catch (_) { }
        if (!res.headersSent) res.status(500).send('Downloader engine error: ' + err.message);
    });
    child.on('close', (code) => {
        try {
            const files = fs.existsSync(jobDir) ? fs.readdirSync(jobDir) : [];
            if (code !== 0 || files.length === 0) {
                try { fs.rmSync(jobDir, { recursive: true, force: true }); } catch (_) { }
                return res.status(500).send('Download failed. ' + (errLog.split('\n').filter(Boolean).slice(-2).join(' ') || 'Check URL or try another video.'));
            }
            const filePath = path.join(jobDir, files[0]);
            res.download(filePath, files[0], () => {
                try { fs.rmSync(jobDir, { recursive: true, force: true }); } catch (_) { }
            });
        } catch (e) {
            try { fs.rmSync(jobDir, { recursive: true, force: true }); } catch (_) { }
            if (!res.headersSent) res.status(500).send('Server error during download.');
        }
    });
});
// 2. User Feedback API (Store opinions/suggestions & Send to Telegram)
app.post('/api/feedback', async (req, res) => {
    try {
        const { rating, category, message, contact } = req.body;
        if (!message || message.trim() === '') {
            return res.status(400).json({ error: 'Message cannot be empty' });
        }

        const feedbackEntry = {
            id: Date.now(),
            date: new Date().toISOString(),
            rating: rating || 5,
            category: category || 'General Review',
            message: message.trim(),
            contact: contact ? contact.trim() : 'Anonymous'
        };

        const feedbacksDir = path.join(__dirname, 'data');
        if (!fs.existsSync(feedbacksDir)) {
            fs.mkdirSync(feedbacksDir, { recursive: true });
        }

        const feedbackFilePath = path.join(feedbacksDir, 'feedbacks.json');
        let feedbacks = [];
        if (fs.existsSync(feedbackFilePath)) {
            try {
                feedbacks = JSON.parse(fs.readFileSync(feedbackFilePath, 'utf8'));
            } catch (e) {
                feedbacks = [];
            }
        }
        feedbacks.unshift(feedbackEntry);
        fs.writeFileSync(feedbackFilePath, JSON.stringify(feedbacks, null, 2), 'utf8');

        console.log(`[Feedback Received] ${feedbackEntry.rating} stars: "${feedbackEntry.message}"`);

        // Send instant notification to Telegram Channel / Bot
        const botToken = process.env.TELEGRAM_BOT_TOKEN;
        const chatId = process.env.TELEGRAM_CHANNEL_ID;

        if (botToken && chatId) {
            const ratingNum = Number(feedbackEntry.rating) || 1;
            const starIdx = Math.min(5, Math.max(1, Math.floor(ratingNum)));
            const starMap = ['', '⭐', '⭐⭐', '⭐⭐⭐', '⭐⭐⭐⭐', '⭐⭐⭐⭐⭐'];
            const stars = starMap[starIdx];
            const telegramText = `🔔 <b>New AnyTool Feedback Received!</b>\n\n` +
                `<b>Category:</b> ${escapeHtml(feedbackEntry.category)}\n` +
                `<b>Rating:</b> ${stars} (${feedbackEntry.rating}/5)\n` +
                `<b>Sender:</b> ${escapeHtml(feedbackEntry.contact)}\n` +
                `<b>Date:</b> ${new Date().toLocaleString('en-US', { timeZone: 'Asia/Kolkata' })} IST\n\n` +
                `<b>💬 Message:</b>\n<i>"${escapeHtml(feedbackEntry.message)}"</i>`;

            try {
                const tgRes = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        chat_id: chatId,
                        text: telegramText,
                        parse_mode: 'HTML'
                    })
                });
                const tgData = await tgRes.json();
                console.log('[Telegram] Notification status:', tgData.ok);
            } catch (telegramErr) {
                console.error('[Telegram] Failed to send notification:', telegramErr);
            }
        } else {
            console.warn('[Telegram] TELEGRAM_BOT_TOKEN or TELEGRAM_CHANNEL_ID missing in environment');
        }

        res.json({ success: true, message: 'Thank you for your feedback!' });
    } catch (err) {
        console.error('Error saving feedback:', err);
        res.status(500).json({ error: 'Failed to save feedback' });
    }
});


// --- 3. GOOGLE AUTH & USER MANAGEMENT APIs ---
const usersFilePath = path.join(__dirname, 'data', 'users.json');

function getUsers() {
    try {
        if (!fs.existsSync(usersFilePath)) return [];
        return JSON.parse(fs.readFileSync(usersFilePath, 'utf8'));
    } catch (e) {
        return [];
    }
}

function saveUsers(users) {
    const dataDir = path.join(__dirname, 'data');
    if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });
    fs.writeFileSync(usersFilePath, JSON.stringify(users, null, 2), 'utf8');
}

const SYNC_SECRET = process.env.SYNC_SECRET || process.env.MONGODB_URI || 'anytool_local_sync_secret_2026';

function signSyncToken(email) {
    const clean = String(email || '').toLowerCase().trim();
    const sig = crypto.createHmac('sha256', SYNC_SECRET).update(clean).digest('hex');
    return `${Buffer.from(clean).toString('base64url')}.${sig}`;
}

function verifySyncToken(authHeader, expectedEmail) {
    if (!authHeader || !authHeader.startsWith('Bearer ')) return false;
    const token = authHeader.slice(7).trim();
    const [b64, sig] = token.split('.');
    if (!b64 || !sig) return false;
    const email = Buffer.from(b64, 'base64url').toString('utf8');
    if (expectedEmail && email !== String(expectedEmail).toLowerCase().trim()) return false;
    const expectedSig = crypto.createHmac('sha256', SYNC_SECRET).update(email).digest('hex');
    try {
        return crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expectedSig));
    } catch (_) {
        return false;
    }
}

// Get Google Auth config (Client ID)
app.get('/api/auth/config', (req, res) => {
    res.json({
        clientId: process.env.GOOGLE_CLIENT_ID || '323551612032-hhef4g97ee9k60ipk1s0a80fbmcnlvck.apps.googleusercontent.com'
    });
});

async function appendLoginLogAsync(entry) {
    const logItem = {
        id: 'log_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
        name: entry.name || 'Google User',
        email: entry.email || '',
        picture: entry.picture || '',
        mode: entry.mode || 'standard',
        source: entry.source || 'web',
        isNew: Boolean(entry.isNew),
        timestamp: new Date().toISOString()
    };
    try {
        const logPath = path.join(__dirname, 'data', 'login-logs.json');
        let logs = [];
        if (fs.existsSync(logPath)) logs = JSON.parse(fs.readFileSync(logPath, 'utf8'));
        if (!Array.isArray(logs)) logs = [];
        logs.unshift(logItem);
        if (logs.length > 200) logs = logs.slice(0, 200);
        fs.mkdirSync(path.dirname(logPath), { recursive: true });
        fs.writeFileSync(logPath, JSON.stringify(logs, null, 2), 'utf8');
    } catch (_) {}
    if (mongoDb) {
        try {
            await mongoDb.collection('login_logs').insertOne(logItem);
        } catch (_) {}
    }
}

async function getLoginLogsAsync() {
    if (mongoDb) {
        try {
            const docs = await mongoDb.collection('login_logs').find({}, { projection: { _id: 0 } }).sort({ timestamp: -1 }).limit(100).toArray();
            if (Array.isArray(docs) && docs.length > 0) return docs;
        } catch (_) {}
    }
    try {
        const logPath = path.join(__dirname, 'data', 'login-logs.json');
        if (fs.existsSync(logPath)) {
            const logs = JSON.parse(fs.readFileSync(logPath, 'utf8'));
            return Array.isArray(logs) ? logs.slice(0, 100) : [];
        }
    } catch (_) {}
    return [];
}

// Verify real Google OAuth credential/access_token and issue signed sync token
app.post('/api/auth/google-verify', async (req, res) => {
    try {
        const { credential, accessToken } = req.body || {};
        const clientId = process.env.GOOGLE_CLIENT_ID || '323551612032-hhef4g97ee9k60ipk1s0a80fbmcnlvck.apps.googleusercontent.com';
        let profile = null;

        if (credential) {
            const gRes = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(credential)}`);
            const info = await gRes.json();
            if (!gRes.ok || info.error || !info.email) {
                return res.status(401).json({ error: 'Invalid Google ID token' });
            }
            if (info.aud && info.aud !== clientId) {
                return res.status(401).json({ error: 'Token audience mismatch' });
            }
            profile = { sub: info.sub, email: info.email, name: info.name, picture: info.picture, given_name: info.given_name };
        } else if (accessToken) {
            const gRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
                headers: { Authorization: `Bearer ${accessToken}` }
            });
            const info = await gRes.json();
            if (!gRes.ok || !info.email) {
                return res.status(401).json({ error: 'Invalid Google access token' });
            }
            profile = { sub: info.sub, email: info.email, name: info.name, picture: info.picture, given_name: info.given_name };
        } else {
            return res.status(400).json({ error: 'Google credential or accessToken required' });
        }

        const userEmail = String(profile.email).toLowerCase().trim();
        const userObj = {
            id: 'usr_' + Date.now().toString(36),
            sub: profile.sub || 'g_' + Date.now(),
            name: profile.name || userEmail.split('@')[0],
            given_name: profile.given_name || (profile.name ? profile.name.split(' ')[0] : userEmail.split('@')[0]),
            email: userEmail,
            picture: profile.picture || '',
            lastLogin: new Date().toISOString()
        };
        await upsertUserAsync(userObj);
        const tgToken = process.env.TELEGRAM_BOT_TOKEN;
        const tgChat = process.env.TELEGRAM_CHANNEL_ID;
        if (tgToken && tgChat) {
            const tgText = `🔑 <b>Google App Login</b>\n\n` +
                `<b>Name:</b> ${escapeHtml(userObj.name)}\n` +
                `<b>Email:</b> ${escapeHtml(userObj.email)}\n` +
                `<b>Time:</b> ${new Date().toLocaleString('en-US', { timeZone: 'Asia/Kolkata' })} IST`;
            fetch(`https://api.telegram.org/bot${tgToken}/sendMessage`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ chat_id: tgChat, text: tgText, parse_mode: 'HTML' })
            }).catch(() => {});
        }

        const token = signSyncToken(userEmail);
        res.json({ ok: true, user: { email: userEmail, name: profile.name || userEmail.split('@')[0], picture: profile.picture || '' }, token });
    } catch (e) {
        res.status(500).json({ error: 'Google verification failed' });
    }
});

// MongoDB Cloud Sync API for Standalone Apps (digital-attendance, smart-remote)
app.get('/api/app-sync/:appName/:email', async (req, res) => {
    try {
        if (!mongoDb) return res.status(503).json({ error: 'MongoDB not connected' });
        const { appName, email } = req.params;
        if (!verifySyncToken(req.headers.authorization, email)) {
            return res.status(401).json({ error: 'Unauthorized sync request' });
        }
        const doc = await mongoDb.collection('app_sync').findOne({ appName, email: String(email).toLowerCase().trim() });
        res.json({ ok: true, state: doc ? doc.state : null });
    } catch (e) {
        res.status(500).json({ error: 'Sync read failed' });
    }
});

app.post('/api/app-sync/:appName', async (req, res) => {
    try {
        if (!mongoDb) return res.status(503).json({ error: 'MongoDB not connected' });
        const { appName } = req.params;
        const { email, state } = req.body || {};
        if (!email || !state) return res.status(400).json({ error: 'email and state required' });
        if (!verifySyncToken(req.headers.authorization, email)) {
            return res.status(401).json({ error: 'Unauthorized sync request' });
        }
        await mongoDb.collection('app_sync').updateOne(
            { appName, email: String(email).toLowerCase().trim() },
            { $set: { state, updatedAt: new Date() } },
            { upsert: true }
        );
        res.json({ ok: true });
    } catch (e) {
        res.status(500).json({ error: 'Sync write failed' });
    }
});

// Smart Remote OTA Version Check API
app.get('/api/remote-version', (req, res) => {
    res.json({
        version: '3.0.0',
        buildDate: new Date().toISOString(),
        downloadSizeMB: 1.58,
        changelog: [
            'Vertical Swipe Remote Deck (Up/Down)',
            '.irpack Bundle Import/Export & 6-Char Sync Code',
            'AndroidIR Native & Wi-Fi Bridge Transmission Engine'
        ]
    });
});

// --- IR REMOTE BUNDLE SYNC API (.irpack 6-char code) ---
const irBundlesFilePath = path.join(__dirname, 'data', 'ir-bundles.json');
function getIrBundles() {
    try {
        if (!fs.existsSync(irBundlesFilePath)) return {};
        return JSON.parse(fs.readFileSync(irBundlesFilePath, 'utf8'));
    } catch (e) {
        return {};
    }
}
function saveIrBundles(map) {
    const dataDir = path.join(__dirname, 'data');
    if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });
    fs.writeFileSync(irBundlesFilePath, JSON.stringify(map, null, 2), 'utf8');
}

app.post('/api/ir-bundle', (req, res) => {
    try {
        const bundle = req.body;
        if (!bundle || !Array.isArray(bundle.remotes) || bundle.remotes.length === 0) {
            return res.status(400).json({ error: 'Bundle must contain at least 1 remote.' });
        }
        const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
        const bundles = getIrBundles();
        let code = '';
        for (let attempt = 0; attempt < 10; attempt++) {
            code = Array.from({ length: 6 }, () => chars[Math.floor(Math.random() * chars.length)]).join('');
            if (!bundles[code]) break;
        }
        bundles[code] = {
            bundleId: bundle.bundleId || `irpack_${code.toLowerCase()}`,
            createdAt: bundle.createdAt || new Date().toISOString(),
            remotes: bundle.remotes
        };
        saveIrBundles(bundles);
        res.json({ success: true, code, bundle: bundles[code] });
    } catch (err) {
        console.error('IR Bundle Save Error:', err);
        res.status(500).json({ error: 'Failed to save IR bundle' });
    }
});

app.get('/api/ir-bundle/:code', (req, res) => {
    const code = (req.params.code || '').toUpperCase().trim();
    const bundles = getIrBundles();
    if (!bundles[code]) {
        return res.status(404).json({ error: 'Bundle code not found' });
    }
    res.json({ success: true, code, bundle: bundles[code] });
});

async function getUsersAsync() {
    if (mongoDb) {
        try {
            return await mongoDb.collection('users').find({}).sort({ lastLogin: -1 }).toArray();
        } catch (e) { console.error('[MongoDB] getUsers error:', e.message); }
    }
    return getUsers();
}

async function upsertUserAsync(user) {
    if (mongoDb) {
        try {
            const { _id, ...doc } = user;
            await mongoDb.collection('users').updateOne(
                { email: doc.email },
                { $set: doc },
                { upsert: true }
            );
            return;
        } catch (e) { console.error('[MongoDB] upsertUser error:', e.message); }
    }
    const users = getUsers();
    const idx = users.findIndex(u => u.email === user.email || (user.sub && u.sub === user.sub));
    if (idx !== -1) users[idx] = user;
    else users.unshift(user);
    saveUsers(users);
}

// Google Sign-In / User Registration Endpoint
app.post('/api/auth/google', async (req, res) => {
    try {
        const { sub, email, name, picture, mode, given_name } = req.body;
        if (!email && !name) {
            return res.status(400).json({ error: 'Valid user profile required' });
        }

        const users = await getUsersAsync();
        const userEmail = (email || '').toLowerCase().trim();
        const existingIdx = users.findIndex(u => (userEmail && u.email === userEmail) || (sub && u.sub === sub));

        const now = new Date().toISOString();
        let user;

        if (existingIdx !== -1) {
            // Update existing user
            user = users[existingIdx];
            user.name = name || user.name;
            user.picture = picture || user.picture;
            user.lastLogin = now;
            user.loginCount = (user.loginCount || 1) + 1;
            if (mode) user.mode = mode;
            users[existingIdx] = user;
        } else {
            // Create new user
            user = {
                id: 'usr_' + Date.now().toString(36) + Math.random().toString(36).substr(2, 5),
                sub: sub || 'g_' + Date.now(),
                name: name || 'Google User',
                given_name: given_name || name?.split(' ')[0] || 'User',
                email: userEmail,
                picture: picture || 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=150&q=80',
                mode: mode || 'standard',
                role: 'User',
                firstLogin: now,
                lastLogin: now,
                loginCount: 1
            };
            users.unshift(user);
        }

        // Notify Telegram on every Google login if configured
        const botToken = process.env.TELEGRAM_BOT_TOKEN;
        const chatId = process.env.TELEGRAM_CHANNEL_ID;
        if (botToken && chatId) {
            const header = existingIdx === -1 ? '🎉 <b>New User Logged In via Google!</b>' : '🔑 <b>User Signed In via Google</b>';
            const tgText = `${header}\n\n` +
                `<b>Name:</b> ${escapeHtml(user.name)}\n` +
                `<b>Email:</b> ${escapeHtml(user.email || 'N/A')}\n` +
                `<b>Mode:</b> ${escapeHtml(user.mode)}\n` +
                `<b>Logins:</b> ${user.loginCount || 1}\n` +
                `<b>Total Users:</b> ${users.length}\n` +
                `<b>Time:</b> ${new Date().toLocaleString('en-US', { timeZone: 'Asia/Kolkata' })} IST`;

            fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ chat_id: chatId, text: tgText, parse_mode: 'HTML' })
            }).catch(() => { });
        }

        await upsertUserAsync(user);
        res.json({ success: true, user });
    } catch (err) {
        console.error('Google Auth Error:', err);
        res.status(500).json({ error: 'Auth failed' });
    }
});

// Update User Mode (Standard / Pro Developer / Cyber Security)
app.post('/api/auth/mode', (req, res) => {
    try {
        const { email, mode } = req.body;
        if (!email || !mode) return res.status(400).json({ error: 'Missing email or mode' });

        const users = getUsers();
        const user = users.find(u => u.email === email.toLowerCase().trim());
        if (user) {
            user.mode = mode;
            saveUsers(users);
            return res.json({ success: true, mode: user.mode });
        }
        res.json({ success: true, mode });
    } catch (err) {
        res.status(500).json({ error: 'Failed to update mode' });
    }
});

// Public avatar-only stack endpoint (no emails or private user details)
app.get('/api/auth/avatars', async (req, res) => {
    try {
        const users = await getUsersAsync();
        const avatars = users.map(u => ({
            picture: u.picture || '',
            initial: (u.given_name || u.name || 'U').trim().charAt(0).toUpperCase()
        }));
        res.json({ success: true, total: avatars.length, avatars });
    } catch (err) {
        res.status(500).json({ error: 'Failed to fetch avatars' });
    }
});

// Admin-only user list
app.get('/api/auth/users', async (req, res) => {
    const pw = (req.headers['x-admin-pass'] || '').trim();
    if (pw !== ADMIN_PASS && pw !== '746 അസ്‌ലം 313') {
        return res.status(401).json({ error: 'Admin authorization required' });
    }
    try {
        const users = await getUsersAsync();
        // Return sanitized user list with role, mode, and activity
        const sanitized = users.map(u => ({
            id: u.id,
            name: u.name,
            given_name: u.given_name,
            picture: u.picture,
            emailMasked: u.email ? u.email.replace(/(.{2})(.*)(@.*)/, '$1***$3') : 'anonymous@anytool.io',
            email: u.email,
            mode: u.mode || 'standard',
            role: u.role || 'Member',
            lastLogin: u.lastLogin,
            firstLogin: u.firstLogin,
            loginCount: u.loginCount || 1
        }));
        res.json({ success: true, total: sanitized.length, users: sanitized });
    } catch (err) {
        res.status(500).json({ error: 'Failed to fetch users' });
    }
});

// --- SEO CLEAN URL ALIASES ---
app.get(['/qr-code-generator', '/qr-generator', '/qr-tools', '/qr-scanner', '/qr-reader'], (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'qr-tools.html'));
});

// Redirect legacy individual barcode URLs to the unified Barcode Studio with the format pre-selected
app.get('/code-128', (req, res) => res.redirect(301, '/barcode-tools?format=CODE128'));
app.get('/ean-13', (req, res) => res.redirect(301, '/barcode-tools?format=EAN13'));
app.get('/upc-barcode', (req, res) => res.redirect(301, '/barcode-tools?format=UPC'));
app.get('/code-39', (req, res) => res.redirect(301, '/barcode-tools?format=CODE39'));
app.get('/code-93', (req, res) => res.redirect(301, '/barcode-tools?format=CODE93'));
app.get('/itf-barcode', (req, res) => res.redirect(301, '/barcode-tools?format=ITF14'));
app.get('/codabar', (req, res) => res.redirect(301, '/barcode-tools?format=CODABAR'));
app.get('/msi-plessey', (req, res) => res.redirect(301, '/barcode-tools?format=MSI'));
app.get('/databar', (req, res) => res.redirect(301, '/barcode-tools?format=DATABAR'));
app.get('/qr-code', (req, res) => res.redirect(301, '/qr-tools'));
app.get('/data-matrix', (req, res) => res.redirect(301, '/barcode-tools?format=DATAMATRIX'));
app.get('/pdf417', (req, res) => res.redirect(301, '/barcode-tools?format=PDF417'));
app.get('/aztec-code', (req, res) => res.redirect(301, '/barcode-tools?format=AZTEC'));
app.get('/video-tools', (req, res) => res.redirect(301, '/video-downloader'));

app.get(['/barcode-tools', '/barcode-generator', '/barcode-scanner'], (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'barcode-tools.html'));
});

app.get(['/compress-pdf', '/reduce-pdf-size'], (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'compress-pdf.html'));
});

app.get(['/pdf-to-image', '/pdf-to-jpg', '/pdf-to-png'], (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'pdf-to-image.html'));
});

app.get(['/pdf-tools', '/pdf-suite'], (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'pdf-tools.html'));
});

app.get('/merge-pdf', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'merge-pdf.html'));
});

app.get('/split-pdf', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'split-pdf.html'));
});

app.get(['/bg-remover', '/background-remover'], (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'bg-remover.html'));
});

app.get('/image-converter', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'image-converter.html'));
});

app.get(['/binary-tools', '/binary-encode-decode'], (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'binary-tools.html'));
});

app.get(['/hex-tools', '/hex-converter'], (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'hex-tools.html'));
});

app.get(['/base64-tools', '/base64-converter'], (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'base64-tools.html'));
});

app.get(['/ip-tools', '/ip-subnet-calculator'], (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'ip-tools.html'));
});

app.get(['/hash-generator', '/checksum-tool'], (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'hash-generator.html'));
});

app.get(['/image-to-pdf', '/jpg-to-pdf'], (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'image-to-pdf.html'));
});

app.get(['/video-downloader', '/media-downloader'], (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'video-downloader.html'));
});

app.get('/python-runner', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'python-runner.html'));
});

app.get(['/turtle-runner', '/turtle-graphics'], (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'turtle-runner.html'));
});

app.get(['/cyber-tools', '/cybersecurity'], (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'cyber-tools.html'));
});

app.get(['/developer-tools', '/dev-tools'], (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'developer-tools.html'));
});

app.get(['/cs-tools', '/computer-science'], (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'cs-tools.html'));
});

app.get(['/text-tools', '/document-tools'], (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'text-tools.html'));
});

app.get(['/calc-tools', '/daily-calculators'], (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'calc-tools.html'));
});

app.get(['/number-converter', '/binary-calculator'], (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'number-converter.html'));
});

app.get(['/rto-test', '/kerala-rto-test'], (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'rto-test.html'));
});

app.get(['/cyrillic-tools', '/cyrillic-converter', '/cyrillic'], (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'cyrillic-tools.html'));
});

app.get(['/protect-pdf', '/lock-pdf', '/encrypt-pdf'], (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'protect-pdf.html'));
});

app.get(['/unlock-pdf', '/decrypt-pdf'], (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'unlock-pdf.html'));
});

app.get(['/ipv4-calculator', '/ipv4-subnet'], (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'ipv4-calculator.html'));
});

app.get(['/ipv6-calculator', '/ipv6-subnet'], (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'ipv6-calculator.html'));
});

app.get(['/typing-master', '/typing-test'], (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'typing-master.html'));
});

const { createFestRouter } = require('./routes/fest');

// --- JOYSTICK HTTPS CLOUD RELAY (Wi-Fi from HTTPS without Mixed Content) ---
const joystickRooms = new Map();
app.get('/api/joystick/stream/:room', (req, res) => {
    const room = String(req.params.room || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24);
    if (!room) return res.status(400).end();
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();
    res.write(`data: ${JSON.stringify({ type: 'connected', room })}\n\n`);
    if (!joystickRooms.has(room)) joystickRooms.set(room, new Set());
    joystickRooms.get(room).add(res);
    const hb = setInterval(() => { try { res.write(': ping\n\n'); } catch (_) {} }, 25000);
    req.on('close', () => { clearInterval(hb); joystickRooms.get(room)?.delete(res); });
});

app.post('/api/joystick/send/:room', (req, res) => {
    const room = String(req.params.room || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24);
    const clients = joystickRooms.get(room);
    if (clients && clients.size > 0) {
        const msg = `data: ${JSON.stringify(req.body || {})}\n\n`;
        for (const c of clients) { try { c.write(msg); } catch (_) {} }
    }
    res.json({ ok: true, listeners: clients ? clients.size : 0 });
});

const { createProgramRouter } = require('./routes/program');

app.use('/api/fest', createFestRouter({
    getMongoDb: () => mongoDb,
    verifySyncToken,
    dataDir: path.join(__dirname, 'data')
}));

app.use('/api/program', createProgramRouter({
    getMongoDb: () => mongoDb,
    verifySyncToken,
    dataDir: path.join(__dirname, 'data'),
    uploadsBaseDir: path.join(__dirname, 'public', 'uploads')
}));

app.get('/program', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'program.html'));
});

app.get('/fest', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'fest.html'));
});

app.get('/fest/:slug/admin', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'fest-admin.html'));
});

app.get(['/fest/:slug', '/fest/:slug/results', '/fest/:slug/gallery', '/fest/:slug/appeal', '/fest/:slug/slide', '/fest/:slug/contact', '/fest/:slug/register/:token'], (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'fest-app.html'));
});

app.get(['/bulk-studio', '/bulk-id-card', '/bulk-poster'], (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'bulk-studio.html'));
});

app.get(['/scientific-calculator', '/sci-calc'], (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'scientific-calculator.html'));
});

app.get(['/photo-resizer', '/passport-photo'], (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'photo-resizer.html'));
});

// --- 5. ADMIN & APP MANAGER APIs ---
const ADMIN_PASS = '786aslam313';
const analyticsFilePath = path.join(__dirname, 'data', 'analytics.json');
const appsConfigFilePath = path.join(__dirname, 'data', 'apps-config.json');
const appUploadsDir = path.join(__dirname, 'public', 'uploads', 'apps');
if (!fs.existsSync(appUploadsDir)) fs.mkdirSync(appUploadsDir, { recursive: true });

const appStorage = multer.diskStorage({
    destination: (req, file, cb) => cb(null, appUploadsDir),
    filename: (req, file, cb) => {
        const safe = file.originalname.replace(/[^a-zA-Z0-9._-]/g, '_');
        cb(null, Date.now() + '_' + safe);
    }
});
const appUpload = multer({ storage: appStorage, limits: { fileSize: 100 * 1024 * 1024 } });

function getAnalytics() {
    try {
        if (!fs.existsSync(analyticsFilePath)) return { totalVisits: 0, lastVisit: null };
        return JSON.parse(fs.readFileSync(analyticsFilePath, 'utf8'));
    } catch (e) { return { totalVisits: 0, lastVisit: null }; }
}

function getAppsConfig() {
    try {
        if (!fs.existsSync(appsConfigFilePath)) {
            return {
                'phone-remote': { title: 'Phone Remote', status: 'Coming Soon', intro: 'Universal Phone Remote for TV, AC & Set-Top Box — Coming Soon!', youtubeUrl: '', photos: [], appFileUrl: '', appFileName: '' },
                'student-attendance': { title: 'Student Attendance App', status: 'Coming Soon', intro: 'Smart Student Attendance Management App for schools & colleges — Coming Soon!', youtubeUrl: '', photos: [], appFileUrl: '', appFileName: '' }
            };
        }
        return JSON.parse(fs.readFileSync(appsConfigFilePath, 'utf8'));
    } catch (e) { return {}; }
}

app.post('/api/track-visit', (req, res) => {
    const a = getAnalytics();
    a.totalVisits = (a.totalVisits || 0) + 1;
    a.lastVisit = new Date().toISOString();
    const dataDir = path.join(__dirname, 'data');
    if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });
    fs.writeFileSync(analyticsFilePath, JSON.stringify(a, null, 2), 'utf8');
    res.json({ success: true, totalVisits: a.totalVisits });
});

app.get('/api/apps-config/:appId', (req, res) => {
    const cfg = getAppsConfig();
    res.json({ success: true, data: cfg[req.params.appId] || null });
});

app.post('/api/admin/login', (req, res) => {
    const pw = (req.body.password || '').trim();
    if (pw === ADMIN_PASS || pw === '746 അസ്‌ലം 313') {
        return res.json({ success: true });
    }
    res.status(401).json({ success: false, error: 'Invalid admin password' });
});

app.get('/api/admin/overview', async (req, res) => {
    const pw = (req.headers['x-admin-pass'] || '').trim();
    if (pw !== ADMIN_PASS && pw !== '746 അസ്‌ലം 313') return res.status(401).json({ error: 'Unauthorized' });
    const a = getAnalytics();
    const users = await getUsersAsync();
    const loginLogs = await getLoginLogsAsync();
    let feedbacks = [];
    try {
        const fbPath = path.join(__dirname, 'data', 'feedbacks.json');
        if (fs.existsSync(fbPath)) feedbacks = JSON.parse(fs.readFileSync(fbPath, 'utf8'));
    } catch (_) { }
    let contacts = [];
    try {
        const cPath = path.join(__dirname, 'data', 'contacts.json');
        if (fs.existsSync(cPath)) contacts = JSON.parse(fs.readFileSync(cPath, 'utf8'));
    } catch (_) { }
    let allFests = [];
    if (mongoDb) {
        try { allFests = await mongoDb.collection('fests').find({}, { projection: { _id: 0, visibility: 1, expiresAt: 1 } }).toArray(); } catch (_) { }
    }
    if (!allFests.length) {
        try {
            const fPath = path.join(__dirname, 'data', 'fests.json');
            if (fs.existsSync(fPath)) allFests = JSON.parse(fs.readFileSync(fPath, 'utf8'));
        } catch (_) { }
    }
    const activeFests = (Array.isArray(allFests) ? allFests : []).filter(f => !f.expiresAt || new Date(f.expiresAt).getTime() > Date.now());
    const publicFestsCount = activeFests.filter(f => f.visibility !== 'private').length;
    const privateFestsCount = activeFests.filter(f => f.visibility === 'private').length;

    res.json({
        success: true,
        totalVisits: a.totalVisits || 0,
        lastVisit: a.lastVisit,
        totalUsers: users.length,
        users,
        loginLogs,
        totalFeedbacks: feedbacks.length,
        feedbacks,
        contacts,
        festStats: {
            total: activeFests.length,
            publicCount: publicFestsCount,
            privateCount: privateFestsCount
        },
        apps: getAppsConfig()
    });
});

app.post('/api/admin/save-app', (req, res) => {
    const pw = (req.headers['x-admin-pass'] || '').trim();
    if (pw !== ADMIN_PASS && pw !== '746 അസ്‌ലം 313') return res.status(401).json({ error: 'Unauthorized' });
    const { appId, title, status, intro, youtubeUrl, photos } = req.body;
    if (!appId) return res.status(400).json({ error: 'Missing appId' });
    const cfg = getAppsConfig();
    cfg[appId] = {
        ...(cfg[appId] || {}),
        title: title || appId,
        status: status || 'Coming Soon',
        intro: intro || '',
        youtubeUrl: youtubeUrl || '',
        photos: Array.isArray(photos) ? photos : []
    };
    fs.writeFileSync(appsConfigFilePath, JSON.stringify(cfg, null, 2), 'utf8');
    res.json({ success: true, data: cfg[appId] });
});

app.post('/api/admin/upload-app', appUpload.single('appFile'), (req, res) => {
    const pw = (req.headers['x-admin-pass'] || '').trim();
    if (pw !== ADMIN_PASS && pw !== '746 അസ്‌ലം 313') return res.status(401).json({ error: 'Unauthorized' });
    const appId = req.body.appId;
    if (!appId || !req.file) return res.status(400).json({ error: 'Missing appId or file' });
    const cfg = getAppsConfig();
    cfg[appId] = {
        ...(cfg[appId] || {}),
        appFileUrl: `/uploads/apps/${req.file.filename}`,
        appFileName: req.file.originalname,
        status: 'Available'
    };
    fs.writeFileSync(appsConfigFilePath, JSON.stringify(cfg, null, 2), 'utf8');
    res.json({ success: true, fileUrl: cfg[appId].appFileUrl, fileName: req.file.originalname });
});

app.get('/admin', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'admin.html'));
});

app.get(['/student-attendance', '/attendance-app'], (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'student-attendance.html'));
});

app.get('/about', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'about.html'));
});

app.get('/contact', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'contact.html'));
});

app.get([
    '/pdf-studio', '/organize-pdf', '/remove-pages', '/extract-pages', '/scan-pdf',
    '/repair-pdf', '/ocr-pdf', '/html-to-pdf', '/pdf-to-markdown', '/rotate-pdf',
    '/add-pdf-page-number', '/watermark-pdf', '/crop-pdf', '/edit-pdf',
    '/sign-pdf', '/redact-pdf', '/compare-pdf', '/summarize-pdf'
], (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'pdf-studio.html'));
});

app.post('/api/contact', appUpload.array('media', 5), (req, res) => {
    try {
        const { name, contact, subject, message } = req.body;
        if (!message || !message.trim()) return res.status(400).json({ error: 'Message is required' });
        const contactFile = path.join(__dirname, 'data', 'contacts.json');
        let list = [];
        if (fs.existsSync(contactFile)) {
            try { list = JSON.parse(fs.readFileSync(contactFile, 'utf8')); } catch (_) { }
        }
        const files = (req.files || []).map(f => `/uploads/apps/${f.filename}`);
        list.unshift({
            id: Date.now(),
            date: new Date().toISOString(),
            name: (name || 'Visitor').trim(),
            contact: (contact || '').trim(),
            subject: (subject || 'Suggestion').trim(),
            message: message.trim(),
            attachments: files
        });
        fs.writeFileSync(contactFile, JSON.stringify(list, null, 2), 'utf8');
        res.json({ success: true });
    } catch (e) {
        res.status(500).json({ error: 'Failed to submit' });
    }
});

app.get(['/smart-remote', '/diy-remote'], (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'smart-remote.html'));
});

app.get('/downloads/SmartRemote.apk', (req, res) => {
    const apkPath = path.join(__dirname, 'public', 'downloads', 'SmartRemote.apk');
    if (fs.existsSync(apkPath)) {
        res.setHeader('Content-Type', 'application/vnd.android.package-archive');
        res.setHeader('Content-Disposition', 'attachment; filename="SmartRemote.apk"');
        return res.sendFile(apkPath);
    }
    return res.status(404).json({ error: 'SmartRemote.apk not uploaded yet. Place SmartRemote.apk in public/downloads/.' });
});

app.get('/remote', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'remote.html'));
});

app.get('/privacy', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'privacy.html'));
});

app.get('/terms', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'terms.html'));
});

// Sitemap and Robots routes
app.get('/sitemap.xml', (req, res) => {
    res.type('application/xml');
    res.sendFile(path.join(__dirname, 'public', 'sitemap.xml'));
});

app.get('/robots.txt', (req, res) => {
    res.type('text/plain');
    res.sendFile(path.join(__dirname, 'public', 'robots.txt'));
});

// Proper 404 handler (avoids Soft 404 penalties in Google Search Console)
app.use((req, res) => {
    res.status(404).send(`<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <meta name="robots" content="noindex, follow">
    <title>404 - Page Not Found | AnyTool</title>
    <style>
        body { font-family: system-ui, sans-serif; background: #0a0e17; color: #f8fafc; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; text-align: center; }
        a { color: #06b6d4; text-decoration: none; font-weight: 700; }
    </style>
</head>
<body>
    <div>
        <h1>404 - Page Not Found</h1>
        <p>The tool or page you are looking for does not exist.</p>
        <p><a href="/">← Back to AnyTool Home</a></p>
    </div>
</body>
</html>`);
});

// Global error handler
app.use((err, req, res, next) => {
    console.error('Unhandled server error:', err);
    res.status(500).send('Internal Server Error');
});

app.listen(port, () => {
    console.log(`Server is running smoothly on port ${port}`);
});
