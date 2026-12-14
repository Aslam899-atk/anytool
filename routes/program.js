const express = require('express');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const multer = require('multer');

const ONE_MONTH_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

function createProgramRouter({ getMongoDb, verifySyncToken, dataDir, uploadsBaseDir }) {
    const router = express.Router();
    const programsFile = path.join(dataDir, 'programs.json');
    const programUploadsRoot = path.join(uploadsBaseDir, 'programs');

    if (!fs.existsSync(programUploadsRoot)) {
        fs.mkdirSync(programUploadsRoot, { recursive: true });
    }

    function getTokenEmail(authHeader) {
        if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
        if (!verifySyncToken(authHeader)) return null;
        try {
            const b64 = authHeader.slice(7).trim().split('.')[0];
            const email = Buffer.from(b64, 'base64url').toString('utf8').toLowerCase().trim();
            return email || null;
        } catch (_) {
            return null;
        }
    }

    function requireAuth(req, res, next) {
        const email = getTokenEmail(req.headers.authorization);
        if (!email) {
            return res.status(401).json({ error: 'Please sign in with your Google/email account to access Program Photos.' });
        }
        req.userEmail = email;
        next();
    }

    function slugify(str) {
        const base = String(str || 'program')
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-+|-+$/g, '')
            .slice(0, 40) || 'program';
        return `${base}-${crypto.randomBytes(3).toString('hex')}`;
    }

    function sanitizeSlug(raw) {
        return String(raw || '').toLowerCase().replace(/[^a-z0-9-]/g, '').trim();
    }

    function computeExpiresAt(createdAtIso) {
        const base = createdAtIso ? new Date(createdAtIso).getTime() : Date.now();
        const ts = Number.isFinite(base) ? base : Date.now();
        return new Date(ts + ONE_MONTH_MS).toISOString();
    }

    function isProgramExpired(p) {
        if (!p) return false;
        const exp = p.expiresAt || computeExpiresAt(p.createdAt);
        const ts = new Date(exp).getTime();
        return Number.isFinite(ts) && ts <= Date.now();
    }

    function readLocalPrograms() {
        try {
            if (!fs.existsSync(programsFile)) return [];
            const data = JSON.parse(fs.readFileSync(programsFile, 'utf8'));
            return Array.isArray(data) ? data : [];
        } catch (_) {
            return [];
        }
    }

    function writeLocalPrograms(list) {
        if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });
        fs.writeFileSync(programsFile, JSON.stringify(list, null, 2), 'utf8');
    }

    function removeDiskDir(slug) {
        const cleanSlug = sanitizeSlug(slug);
        if (!cleanSlug) return;
        const dir = path.join(programUploadsRoot, cleanSlug);
        if (fs.existsSync(dir)) {
            try { fs.rmSync(dir, { recursive: true, force: true }); } catch (_) {}
        }
    }

    // Full backend auto-delete for any program older than 30 days (1 month)
    async function purgeExpiredProgramsAsync() {
        const nowIso = new Date().toISOString();
        const db = getMongoDb();

        if (db) {
            try {
                // Ensure legacy programs without expiresAt get a 30-day expiry from createdAt
                const allDocs = await db.collection('programs').find({}, { projection: { _id: 0, slug: 1, createdAt: 1, expiresAt: 1 } }).toArray();
                const expiredSlugs = [];
                for (const doc of allDocs) {
                    const exp = doc.expiresAt || computeExpiresAt(doc.createdAt);
                    if (!doc.expiresAt) {
                        await db.collection('programs').updateOne({ slug: doc.slug }, { $set: { expiresAt: exp } });
                    }
                    if (new Date(exp).getTime() <= Date.now()) {
                        expiredSlugs.push(doc.slug);
                    }
                }
                if (expiredSlugs.length > 0) {
                    await db.collection('programs').deleteMany({ slug: { $in: expiredSlugs } });
                    await db.collection('program_photos').deleteMany({ programSlug: { $in: expiredSlugs } });
                    for (const s of expiredSlugs) removeDiskDir(s);
                    console.log(`[Program Auto-Delete] Purged ${expiredSlugs.length} expired program(s):`, expiredSlugs.join(', '));
                }
            } catch (err) {
                console.error('[Program Auto-Delete] Mongo purge error:', err.message);
            }
        }

        // Also purge local JSON + disk folders
        const local = readLocalPrograms();
        const kept = [];
        let changed = false;
        for (const p of local) {
            if (!p.expiresAt) {
                p.expiresAt = computeExpiresAt(p.createdAt);
                changed = true;
            }
            if (isProgramExpired(p)) {
                removeDiskDir(p.slug);
                changed = true;
            } else {
                kept.push(p);
            }
        }
        if (changed) writeLocalPrograms(kept);
    }

    // Run cleanup on startup (delayed slightly for Mongo connect) and every hour
    setTimeout(() => { purgeExpiredProgramsAsync().catch(() => {}); }, 8000).unref?.();
    setInterval(() => { purgeExpiredProgramsAsync().catch(() => {}); }, 60 * 60 * 1000).unref?.();

    async function listProgramsAsync() {
        await purgeExpiredProgramsAsync();
        const db = getMongoDb();
        if (db) {
            try {
                return await db.collection('programs').find({}, { projection: { _id: 0 } }).sort({ updatedAt: -1 }).toArray();
            } catch (_) {}
        }
        return readLocalPrograms();
    }

    async function getProgramAsync(slug) {
        const cleanSlug = sanitizeSlug(slug);
        if (!cleanSlug) return null;
        const db = getMongoDb();
        let found = null;
        if (db) {
            try {
                const doc = await db.collection('programs').findOne({ slug: cleanSlug }, { projection: { _id: 0 } });
                if (doc) found = doc;
            } catch (_) {}
        }
        if (!found) found = readLocalPrograms().find(p => p.slug === cleanSlug) || null;
        if (found && isProgramExpired(found)) {
            await purgeExpiredProgramsAsync();
            return null;
        }
        return found;
    }

    async function saveProgramAsync(program) {
        if (!program.expiresAt) program.expiresAt = computeExpiresAt(program.createdAt);
        program.updatedAt = new Date().toISOString();
        const db = getMongoDb();
        if (db) {
            try {
                await db.collection('programs').updateOne({ slug: program.slug }, { $set: program }, { upsert: true });
            } catch (_) {}
        }
        const local = readLocalPrograms();
        const idx = local.findIndex(p => p.slug === program.slug);
        if (idx >= 0) local[idx] = program;
        else local.unshift(program);
        writeLocalPrograms(local);
        return program;
    }

    async function deleteProgramAsync(slug) {
        const cleanSlug = sanitizeSlug(slug);
        const db = getMongoDb();
        if (db) {
            try {
                await db.collection('programs').deleteOne({ slug: cleanSlug });
                await db.collection('program_photos').deleteMany({ programSlug: cleanSlug });
            } catch (_) {}
        }
        const local = readLocalPrograms();
        writeLocalPrograms(local.filter(p => p.slug !== cleanSlug));
        removeDiskDir(cleanSlug);
    }

    function isOwner(req, program) {
        if (req.userEmail && program.ownerEmail && req.userEmail === program.ownerEmail.toLowerCase()) {
            return true;
        }
        const pin = String(req.headers['x-program-pin'] || '').trim();
        if (program.adminPin && pin && pin === String(program.adminPin)) {
            return true;
        }
        return false;
    }

    function hasAccess(req, program) {
        if (isOwner(req, program)) return true;
        if (program.visibility === 'public') return true;
        const allowed = Array.isArray(program.allowedEmails) ? program.allowedEmails : [];
        if (req.userEmail && allowed.includes(req.userEmail.toLowerCase())) return true;
        const code = String(req.headers['x-access-code'] || req.query.code || '').trim();
        if (program.accessCode && code && code.toUpperCase() === String(program.accessCode).toUpperCase()) {
            return true;
        }
        return false;
    }

    function publicSummary(program, req) {
        const photos = Array.isArray(program.photos) ? program.photos : [];
        const totalFaces = photos.reduce((sum, p) => sum + (Array.isArray(p.faces) ? p.faces.length : 0), 0);
        const owner = isOwner(req, program);
        const access = hasAccess(req, program);
        const expiresAt = program.expiresAt || computeExpiresAt(program.createdAt);
        const msLeft = new Date(expiresAt).getTime() - Date.now();
        const daysRemaining = Math.max(0, Math.ceil(msLeft / (24 * 60 * 60 * 1000)));
        return {
            slug: program.slug,
            name: program.name,
            date: program.date || '',
            location: program.location || '',
            description: program.description || '',
            visibility: program.visibility || 'public',
            ownerEmail: owner ? program.ownerEmail : undefined,
            accessCode: owner ? program.accessCode : undefined,
            allowedEmails: owner ? (program.allowedEmails || []) : undefined,
            photoCount: photos.length,
            totalFaces,
            coverUrl: (access && photos.length > 0) ? photos[0].url : null,
            isOwner: owner,
            hasAccess: access,
            expiresAt,
            daysRemaining,
            storageMode: getMongoDb() ? 'mongodb' : 'disk',
            createdAt: program.createdAt,
            updatedAt: program.updatedAt
        };
    }

    function euclideanDistance(a, b) {
        if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return 999;
        let sum = 0;
        for (let i = 0; i < a.length; i++) {
            const d = a[i] - b[i];
            sum += d * d;
        }
        return Math.sqrt(sum);
    }

    function sanitizeDescriptor(desc) {
        if (!Array.isArray(desc) || desc.length !== 128) return null;
        const out = [];
        for (let i = 0; i < 128; i++) {
            const v = Number(desc[i]);
            if (!Number.isFinite(v)) return null;
            out.push(Math.round(v * 100000) / 100000);
        }
        return out;
    }

    // Memory storage so uploaded photos are persisted in MongoDB (survives Render restarts/redeploys!)
    const photoUpload = multer({
        storage: multer.memoryStorage(),
        limits: { fileSize: 10 * 1024 * 1024, files: 40 },
        fileFilter: (req, file, cb) => {
            if (/^image\/(jpeg|jpg|png|webp)$/i.test(file.mimetype)) cb(null, true);
            else cb(new Error('Only JPG, PNG, and WebP images are allowed.'));
        }
    });

    // --- PUBLIC IMAGE ENDPOINT (NO Bearer needed so <img> tags render cleanly) ---
    router.get('/photo/:photoId', async (req, res) => {
        try {
            const photoId = String(req.params.photoId || '').replace(/[^a-zA-Z0-9_-]/g, '');
            if (!photoId) return res.status(400).end();

            const db = getMongoDb();
            if (db) {
                const doc = await db.collection('program_photos').findOne({ id: photoId });
                if (doc && doc.data) {
                    const buf = Buffer.isBuffer(doc.data)
                        ? doc.data
                        : (doc.data.buffer ? Buffer.from(doc.data.buffer) : Buffer.from(doc.data, 'base64'));
                    res.setHeader('Content-Type', doc.mimeType || 'image/jpeg');
                    res.setHeader('Cache-Control', 'public, max-age=86400');
                    return res.send(buf);
                }
            }

            // Fallback: check local disk file if MongoDB wasn't used
            const local = readLocalPrograms();
            for (const p of local) {
                const ph = (p.photos || []).find(x => x.id === photoId);
                if (ph && ph.storedName) {
                    const fp = path.join(programUploadsRoot, p.slug, ph.storedName);
                    if (fs.existsSync(fp)) {
                        res.setHeader('Cache-Control', 'public, max-age=86400');
                        return res.sendFile(fp);
                    }
                }
            }

            return res.status(404).send('Photo not found or expired.');
        } catch (err) {
            return res.status(500).send('Error loading photo.');
        }
    });

    // --- AUTHENTICATED API ROUTES ---
    router.use(requireAuth);

    router.get('/list', async (req, res) => {
        try {
            const all = await listProgramsAsync();
            const visible = all.filter(p => {
                if (p.visibility === 'public') return true;
                if (isOwner(req, p)) return true;
                const allowed = Array.isArray(p.allowedEmails) ? p.allowedEmails : [];
                return allowed.includes(req.userEmail);
            });
            res.json({ programs: visible.map(p => publicSummary(p, req)) });
        } catch (err) {
            res.status(500).json({ error: 'Failed to load programs: ' + err.message });
        }
    });

    router.post('/create', async (req, res) => {
        try {
            const name = String(req.body.name || '').trim();
            if (!name) return res.status(400).json({ error: 'Program name is required.' });
            const visibility = req.body.visibility === 'private' ? 'private' : 'public';
            const rawCode = String(req.body.accessCode || '').trim().toUpperCase();
            const accessCode = visibility === 'private'
                ? (rawCode || crypto.randomBytes(3).toString('hex').toUpperCase())
                : '';
            const allowedEmails = Array.isArray(req.body.allowedEmails)
                ? req.body.allowedEmails.map(e => String(e).toLowerCase().trim()).filter(Boolean)
                : String(req.body.allowedEmails || '')
                    .split(/[\s,;]+/)
                    .map(e => e.toLowerCase().trim())
                    .filter(Boolean);

            const now = new Date().toISOString();
            const program = {
                slug: slugify(name),
                name,
                date: String(req.body.date || '').trim(),
                location: String(req.body.location || '').trim(),
                description: String(req.body.description || '').trim(),
                visibility,
                accessCode,
                adminPin: String(req.body.adminPin || '').trim(),
                allowedEmails: [...new Set(allowedEmails)],
                ownerEmail: req.userEmail,
                photos: [],
                createdAt: now,
                updatedAt: now,
                expiresAt: computeExpiresAt(now) // Auto-delete after 30 days (1 month)
            };

            await saveProgramAsync(program);
            res.json({ program: publicSummary(program, req) });
        } catch (err) {
            res.status(500).json({ error: 'Failed to create program: ' + err.message });
        }
    });

    router.get('/:slug', async (req, res) => {
        try {
            const program = await getProgramAsync(req.params.slug);
            if (!program) return res.status(404).json({ error: 'Program not found or expired (auto-deleted after 30 days).' });
            res.json({ program: publicSummary(program, req) });
        } catch (err) {
            res.status(500).json({ error: err.message });
        }
    });

    router.put('/:slug', async (req, res) => {
        try {
            const program = await getProgramAsync(req.params.slug);
            if (!program) return res.status(404).json({ error: 'Program not found or expired.' });
            if (!isOwner(req, program)) return res.status(403).json({ error: 'Only the program admin can update settings.' });

            if (req.body.name !== undefined) program.name = String(req.body.name).trim() || program.name;
            if (req.body.date !== undefined) program.date = String(req.body.date).trim();
            if (req.body.location !== undefined) program.location = String(req.body.location).trim();
            if (req.body.description !== undefined) program.description = String(req.body.description).trim();
            if (req.body.visibility !== undefined) {
                program.visibility = req.body.visibility === 'private' ? 'private' : 'public';
                if (program.visibility === 'private' && !program.accessCode) {
                    program.accessCode = crypto.randomBytes(3).toString('hex').toUpperCase();
                }
            }
            if (req.body.accessCode !== undefined) {
                program.accessCode = String(req.body.accessCode).trim().toUpperCase();
            }
            if (req.body.allowedEmails !== undefined) {
                const list = Array.isArray(req.body.allowedEmails)
                    ? req.body.allowedEmails
                    : String(req.body.allowedEmails || '').split(/[\s,;]+/);
                program.allowedEmails = [...new Set(list.map(e => String(e).toLowerCase().trim()).filter(Boolean))];
            }

            await saveProgramAsync(program);
            res.json({ program: publicSummary(program, req) });
        } catch (err) {
            res.status(500).json({ error: err.message });
        }
    });

    router.delete('/:slug', async (req, res) => {
        try {
            const program = await getProgramAsync(req.params.slug);
            if (!program) return res.status(404).json({ error: 'Program not found or expired.' });
            if (!isOwner(req, program)) return res.status(403).json({ error: 'Only the program admin can delete this program.' });
            await deleteProgramAsync(program.slug);
            res.json({ ok: true });
        } catch (err) {
            res.status(500).json({ error: err.message });
        }
    });

    router.get('/:slug/photos', async (req, res) => {
        try {
            const program = await getProgramAsync(req.params.slug);
            if (!program) return res.status(404).json({ error: 'Program not found or expired.' });
            if (!hasAccess(req, program)) return res.status(403).json({ error: 'Access code required for this private program.' });
            const photos = (program.photos || []).map(p => ({
                id: p.id,
                url: p.url,
                filename: p.filename,
                faceCount: Array.isArray(p.faces) ? p.faces.length : 0,
                uploadedAt: p.uploadedAt
            }));
            res.json({ photos, isOwner: isOwner(req, program) });
        } catch (err) {
            res.status(500).json({ error: err.message });
        }
    });

    // Bulk upload photos -> Persist binary data directly in MongoDB (never lost on Render restart!)
    router.post('/:slug/photos', async (req, res, next) => {
        try {
            const program = await getProgramAsync(req.params.slug);
            if (!program) return res.status(404).json({ error: 'Program not found or expired.' });
            if (!isOwner(req, program)) return res.status(403).json({ error: 'Only the program admin can upload photos.' });
            req.programObj = program;
            next();
        } catch (err) {
            res.status(500).json({ error: err.message });
        }
    }, photoUpload.array('photos', 40), async (req, res) => {
        try {
            const program = req.programObj;
            const files = req.files || [];
            if (!files.length) return res.status(400).json({ error: 'No photos uploaded.' });

            let facesMeta = [];
            if (req.body.facesMeta) {
                try {
                    const parsed = JSON.parse(req.body.facesMeta);
                    if (Array.isArray(parsed)) facesMeta = parsed;
                } catch (_) {}
            }

            if (!Array.isArray(program.photos)) program.photos = [];
            const db = getMongoDb();
            const added = [];

            for (let idx = 0; idx < files.length; idx++) {
                const f = files[idx];
                const photoId = crypto.randomBytes(8).toString('hex');
                const mimeType = f.mimetype || 'image/jpeg';
                const rawFaces = Array.isArray(facesMeta[idx]) ? facesMeta[idx] : [];
                const faces = rawFaces.map(sanitizeDescriptor).filter(Boolean);

                let photoUrl;
                let storedName = null;

                if (db) {
                    // Persistent MongoDB storage (survives Render restarts/redeploys!)
                    await db.collection('program_photos').insertOne({
                        id: photoId,
                        programSlug: program.slug,
                        mimeType,
                        size: f.buffer.length,
                        data: f.buffer,
                        createdAt: new Date().toISOString()
                    });
                    photoUrl = `/api/program/photo/${photoId}`;
                } else {
                    // Local dev disk fallback when MONGODB_URI is not set
                    const ext = (path.extname(f.originalname) || '.jpg').toLowerCase().replace(/[^.a-z0-9]/g, '');
                    const safeExt = ['.jpg', '.jpeg', '.png', '.webp'].includes(ext) ? ext : '.jpg';
                    storedName = `${Date.now()}_${photoId}${safeExt}`;
                    const dir = path.join(programUploadsRoot, program.slug);
                    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
                    fs.writeFileSync(path.join(dir, storedName), f.buffer);
                    photoUrl = `/api/program/photo/${photoId}`;
                }

                const photo = {
                    id: photoId,
                    url: photoUrl,
                    filename: f.originalname || `${photoId}.jpg`,
                    storedName,
                    faces,
                    uploadedAt: new Date().toISOString()
                };
                program.photos.push(photo);
                added.push({
                    id: photo.id,
                    url: photo.url,
                    filename: photo.filename,
                    faceCount: faces.length,
                    uploadedAt: photo.uploadedAt
                });
            }

            await saveProgramAsync(program);
            res.json({ added, program: publicSummary(program, req) });
        } catch (err) {
            res.status(500).json({ error: 'Upload failed: ' + err.message });
        }
    });

    router.post('/:slug/photos/:photoId/faces', async (req, res) => {
        try {
            const program = await getProgramAsync(req.params.slug);
            if (!program) return res.status(404).json({ error: 'Program not found or expired.' });
            if (!isOwner(req, program)) return res.status(403).json({ error: 'Only the program admin can index photos.' });
            const photo = (program.photos || []).find(p => p.id === req.params.photoId);
            if (!photo) return res.status(404).json({ error: 'Photo not found.' });
            const rawFaces = Array.isArray(req.body.faces) ? req.body.faces : [];
            photo.faces = rawFaces.map(sanitizeDescriptor).filter(Boolean);
            await saveProgramAsync(program);
            res.json({ ok: true, faceCount: photo.faces.length });
        } catch (err) {
            res.status(500).json({ error: err.message });
        }
    });

    router.delete('/:slug/photos/:photoId', async (req, res) => {
        try {
            const program = await getProgramAsync(req.params.slug);
            if (!program) return res.status(404).json({ error: 'Program not found or expired.' });
            if (!isOwner(req, program)) return res.status(403).json({ error: 'Only the program admin can delete photos.' });
            const idx = (program.photos || []).findIndex(p => p.id === req.params.photoId);
            if (idx < 0) return res.status(404).json({ error: 'Photo not found.' });
            const [removed] = program.photos.splice(idx, 1);
            const db = getMongoDb();
            if (db && removed) {
                try { await db.collection('program_photos').deleteOne({ id: removed.id }); } catch (_) {}
            }
            if (removed && removed.storedName) {
                const filePath = path.join(programUploadsRoot, program.slug, removed.storedName);
                if (fs.existsSync(filePath)) {
                    try { fs.unlinkSync(filePath); } catch (_) {}
                }
            }
            await saveProgramAsync(program);
            res.json({ ok: true, program: publicSummary(program, req) });
        } catch (err) {
            res.status(500).json({ error: err.message });
        }
    });

    router.post('/:slug/match', async (req, res) => {
        try {
            const program = await getProgramAsync(req.params.slug);
            if (!program) return res.status(404).json({ error: 'Program not found or expired (auto-deleted after 30 days).' });
            if (!hasAccess(req, program)) return res.status(403).json({ error: 'Invalid or missing access code for this private program.' });

            const rawList = Array.isArray(req.body.descriptors) ? req.body.descriptors : [];
            const queryDescriptors = rawList.map(sanitizeDescriptor).filter(Boolean);
            if (!queryDescriptors.length) {
                return res.status(400).json({ error: 'Please scan at least one clear face photo.' });
            }

            const allQueries = [...queryDescriptors];
            if (queryDescriptors.length >= 2) {
                const mean = new Array(128).fill(0);
                for (const d of queryDescriptors) {
                    for (let i = 0; i < 128; i++) mean[i] += d[i];
                }
                for (let i = 0; i < 128; i++) mean[i] /= queryDescriptors.length;
                allQueries.push(mean);
            }

            const threshold = Math.min(0.68, Math.max(0.35, Number(req.body.threshold) || 0.58));
            const matches = [];
            let scannedPhotos = 0;
            let scannedFaces = 0;
            let closestOverall = Infinity;

            function distToPercent(d) {
                if (d <= 0.28) return 99;
                if (d <= 0.44) return Math.round(99 - ((d - 0.28) / 0.16) * 14);
                if (d <= 0.54) return Math.round(85 - ((d - 0.44) / 0.10) * 15);
                if (d <= 0.62) return Math.round(70 - ((d - 0.54) / 0.08) * 20);
                return Math.max(15, Math.round(50 - ((d - 0.62) / 0.14) * 35));
            }

            for (const photo of (program.photos || [])) {
                const faces = Array.isArray(photo.faces) ? photo.faces : [];
                if (faces.length > 0) scannedPhotos++;
                let bestDist = Infinity;
                for (const faceDesc of faces) {
                    scannedFaces++;
                    for (const qDesc of allQueries) {
                        const d = euclideanDistance(faceDesc, qDesc);
                        if (d < bestDist) bestDist = d;
                    }
                }
                if (bestDist < closestOverall) closestOverall = bestDist;
                if (bestDist <= threshold) {
                    const matchPercent = distToPercent(bestDist);
                    const tier = bestDist <= 0.46 ? 'exact' : (bestDist <= 0.55 ? 'strong' : 'possible');
                    matches.push({
                        id: photo.id,
                        url: photo.url,
                        filename: photo.filename,
                        faceCount: faces.length,
                        distance: Math.round(bestDist * 1000) / 1000,
                        matchPercent,
                        tier,
                        uploadedAt: photo.uploadedAt
                    });
                }
            }

            matches.sort((a, b) => a.distance - b.distance);
            res.json({
                program: { slug: program.slug, name: program.name, visibility: program.visibility, expiresAt: program.expiresAt },
                totalPhotos: (program.photos || []).length,
                scannedPhotos,
                scannedFaces,
                closestDistance: Number.isFinite(closestOverall) ? Math.round(closestOverall * 1000) / 1000 : null,
                threshold,
                matches
            });
        } catch (err) {
            res.status(500).json({ error: 'Face matching failed: ' + err.message });
        }
    });

    return router;
}

module.exports = { createProgramRouter };
