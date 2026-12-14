const express = require('express');
const fs = require('fs');
const path = require('path');

function createFestRouter({ getMongoDb, verifySyncToken, dataDir }) {
    const router = express.Router();
    const festsFile = path.join(dataDir, 'fests.json');
    const sseClients = new Map(); // slug -> Set<res>

    function getTokenEmail(authHeader) {
        if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
        if (!verifySyncToken(authHeader)) return null;
        try {
            const b64 = authHeader.slice(7).trim().split('.')[0];
            return Buffer.from(b64, 'base64url').toString('utf8').toLowerCase().trim();
        } catch (_) {
            return null;
        }
    }

    function readLocalFests() {
        try {
            if (!fs.existsSync(festsFile)) return [];
            const data = JSON.parse(fs.readFileSync(festsFile, 'utf8'));
            return Array.isArray(data) ? data : [];
        } catch (_) {
            return [];
        }
    }

    function writeLocalFests(fests) {
        if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });
        fs.writeFileSync(festsFile, JSON.stringify(fests, null, 2), 'utf8');
    }

    function isFestExpired(f) {
        if (!f || !f.expiresAt) return false;
        const ts = new Date(f.expiresAt).getTime();
        return Number.isFinite(ts) && ts <= Date.now();
    }

    async function purgeExpiredFestsAsync() {
        const db = getMongoDb();
        const nowIso = new Date().toISOString();
        if (db) {
            try {
                await db.collection('fests').deleteMany({ expiresAt: { $lte: nowIso } });
            } catch (_) {}
        }
        const local = readLocalFests();
        const kept = local.filter(f => !isFestExpired(f));
        if (kept.length !== local.length) writeLocalFests(kept);
    }

    // Periodic cleanup every hour
    setInterval(() => { purgeExpiredFestsAsync().catch(() => {}); }, 60 * 60 * 1000).unref?.();

    async function listFestsAsync() {
        await purgeExpiredFestsAsync();
        const db = getMongoDb();
        if (db) {
            try {
                return await db.collection('fests').find({}, { projection: { _id: 0 } }).sort({ updatedAt: -1 }).toArray();
            } catch (_) {}
        }
        return readLocalFests();
    }

    async function getFestAsync(slug) {
        const cleanSlug = String(slug || '').toLowerCase().trim();
        const db = getMongoDb();
        let found = null;
        if (db) {
            try {
                const doc = await db.collection('fests').findOne({ slug: cleanSlug }, { projection: { _id: 0 } });
                if (doc) found = doc;
            } catch (_) {}
        }
        if (!found) found = readLocalFests().find(f => f.slug === cleanSlug) || null;
        if (found && isFestExpired(found)) {
            await purgeExpiredFestsAsync();
            return null;
        }
        return found;
    }

    async function saveFestAsync(fest) {
        fest.updatedAt = new Date().toISOString();
        const db = getMongoDb();
        if (db) {
            try {
                await db.collection('fests').updateOne({ slug: fest.slug }, { $set: fest }, { upsert: true });
            } catch (_) {}
        }
        const local = readLocalFests();
        const idx = local.findIndex(f => f.slug === fest.slug);
        if (idx >= 0) local[idx] = fest;
        else local.unshift(fest);
        writeLocalFests(local);
        broadcastFestUpdate(fest.slug);
        return fest;
    }

    function broadcastFestUpdate(slug) {
        const set = sseClients.get(slug);
        if (!set || set.size === 0) return;
        const payload = `event: update\ndata: ${JSON.stringify({ slug, ts: Date.now() })}\n\n`;
        for (const res of set) {
            try { res.write(payload); } catch (_) {}
        }
    }

    function isAuthorizedForFest(req, fest) {
        const email = getTokenEmail(req.headers.authorization);
        if (email && fest.ownerEmail && email === fest.ownerEmail.toLowerCase().trim()) {
            return true;
        }
        const pin = String(req.headers['x-fest-pin'] || '').trim();
        if (fest.adminPin && pin && pin === String(fest.adminPin)) {
            return true;
        }
        return false;
    }

    function computeFestStandings(fest) {
        const rules = {
            ind1: 5, ind2: 3, ind3: 1,
            grp1: 10, grp2: 6, grp3: 3,
            gradeA: 5, gradeB: 3, gradeC: 1,
            ...(fest.scoringRules || {})
        };
        const teamMap = new Map();
        (fest.teams || []).forEach(t => {
            teamMap.set(t.id, {
                ...t,
                totalScore: 0,
                firsts: 0,
                seconds: 0,
                thirds: 0,
                gradeA: 0,
                gradeB: 0,
                gradeC: 0
            });
        });

        const studentMap = new Map();
        (fest.students || []).forEach(s => {
            studentMap.set(String(s.chestNo).toLowerCase(), {
                ...s,
                totalPoints: 0,
                wins: []
            });
        });

        const publishedProgrammes = (fest.programmes || []).filter(p => p.resultsPublished);
        for (const prog of publishedProgrammes) {
            const isGroup = prog.type === 'Group';
            for (const w of (prog.winners || [])) {
                let pts = 0;
                const r = Number(w.rank);
                if (r === 1) pts += Number(isGroup ? rules.grp1 : rules.ind1);
                else if (r === 2) pts += Number(isGroup ? rules.grp2 : rules.ind2);
                else if (r === 3) pts += Number(isGroup ? rules.grp3 : rules.ind3);

                const g = String(w.grade || '').toUpperCase();
                if (g === 'A') pts += Number(rules.gradeA);
                else if (g === 'B') pts += Number(rules.gradeB);
                else if (g === 'C') pts += Number(rules.gradeC);

                let tid = w.teamId;
                const wChest = String(w.chestNo || '').trim().toLowerCase();
                const wName = String(w.studentName || '').trim().toLowerCase();
                const stu = wChest
                    ? studentMap.get(wChest)
                    : (wName ? Array.from(studentMap.values()).find(s => String(s.name || '').trim().toLowerCase() === wName) : null);
                if (!tid && stu) tid = stu.teamId;

                const tm = tid ? teamMap.get(tid) : null;
                if (tm) {
                    tm.totalScore += pts;
                    if (r === 1) tm.firsts++;
                    else if (r === 2) tm.seconds++;
                    else if (r === 3) tm.thirds++;
                    if (g === 'A') tm.gradeA++;
                    else if (g === 'B') tm.gradeB++;
                    else if (g === 'C') tm.gradeC++;
                }

                if (stu) {
                    stu.totalPoints += pts;
                    stu.wins.push({
                        programmeId: prog.id,
                        programmeName: prog.name,
                        category: prog.category,
                        type: prog.type,
                        rank: r || null,
                        grade: g || null,
                        points: pts
                    });
                }
            }
        }

        const standings = Array.from(teamMap.values()).sort((a, b) => {
            if (b.totalScore !== a.totalScore) return b.totalScore - a.totalScore;
            return b.firsts - a.firsts;
        });
        // True tie-aware ranking (equal totalScore gets equal rank!)
        let prevScore = null;
        let currentRank = 0;
        standings.forEach((t, idx) => {
            if (prevScore === null || t.totalScore !== prevScore) {
                currentRank = idx + 1;
                prevScore = t.totalScore;
            }
            t.rank = currentRank;
            t.isTied = standings.filter(x => x.totalScore === t.totalScore).length > 1;
        });

        // Tie-aware student ranking
        const rankedStudents = Array.from(studentMap.values())
            .filter(s => s.totalPoints > 0)
            .sort((a, b) => b.totalPoints - a.totalPoints);
        let prevPts = null;
        let stuRank = 0;
        rankedStudents.forEach((s, idx) => {
            if (prevPts === null || s.totalPoints !== prevPts) {
                stuRank = idx + 1;
                prevPts = s.totalPoints;
            }
            s.rank = stuRank;
        });
        const topStudents = rankedStudents.slice(0, 10);
        const overallTop3 = rankedStudents.filter(s => s.rank <= 3);
        const overallChampion = rankedStudents[0] || null;

        const categoryChampions = {};
        const categoryTop3 = {};
        for (const cat of (fest.categories || ['Senior', 'Junior', 'Sub Junior'])) {
            const catList = rankedStudents.filter(s => (s.category || 'General') === cat);
            let cp = null, cr = 0;
            catList.forEach((s, idx) => {
                if (cp === null || s.totalPoints !== cp) { cr = idx + 1; cp = s.totalPoints; }
                s.catRank = cr;
            });
            if (catList[0]) categoryChampions[cat] = catList[0];
            categoryTop3[cat] = catList.filter(s => s.catRank <= 3);
        }

        return { standings, publishedProgrammes, studentMap, topStudents, overallTop3, overallChampion, categoryChampions, categoryTop3 };
    }

    function sanitizeFestPublic(fest) {
        const { standings, publishedProgrammes, topStudents, overallTop3, overallChampion, categoryChampions, categoryTop3 } = computeFestStandings(fest);
        return {
            slug: fest.slug,
            orgName: fest.orgName || '',
            name: fest.name,
            motto: fest.motto || '',
            year: fest.year || '2026',
            visibility: fest.visibility === 'private' ? 'private' : 'public',
            logoUrl: fest.logoUrl || '',
            bannerUrl: fest.bannerUrl || '',
            categories: fest.categories || ['Senior', 'Junior', 'Sub Junior'],
            scoringRules: fest.scoringRules || {},
            contacts: fest.contacts || {},
            teams: standings,
            topStudents,
            overallTop3,
            overallChampion,
            categoryChampions,
            categoryTop3,
            gallery: (fest.gallery || []).map(g => ({
                id: g.id,
                url: g.url,
                caption: g.caption || '',
                faceCount: Array.isArray(g.descriptors) ? g.descriptors.length : null,
                indexed: Array.isArray(g.descriptors),
                createdAt: g.createdAt
            })),
            studentCount: (fest.students || []).length,
            totalProgrammes: (fest.programmes || []).length,
            programmesList: (fest.programmes || []).map(p => ({ id: p.id, name: p.name, category: p.category, type: p.type })),
            publishedCount: publishedProgrammes.length,
            publishedProgrammes,
            students: (fest.students || []).map(s => ({
                id: s.id,
                chestNo: s.chestNo,
                name: s.name,
                teamId: s.teamId,
                category: s.category,
                photoUrl: s.photoUrl || ''
            })),
            updatedAt: fest.updatedAt
        };
    }

    // --- PUBLIC DIRECTORY & MY FESTS ---
    router.get('/', async (req, res) => {
        const all = await listFestsAsync();
        const list = all
            .filter(f => f.visibility !== 'private')
            .map(f => ({
                slug: f.slug,
                orgName: f.orgName || '',
                name: f.name,
                motto: f.motto || '',
                year: f.year || '2026',
                logoUrl: f.logoUrl || '',
                teamCount: (f.teams || []).length,
                studentCount: (f.students || []).length,
                publishedCount: (f.programmes || []).filter(p => p.resultsPublished).length,
                expiresAt: f.expiresAt || null,
                updatedAt: f.updatedAt
            }));
        res.json({ ok: true, fests: list });
    });

    router.get('/my', async (req, res) => {
        const email = getTokenEmail(req.headers.authorization);
        if (!email) return res.status(401).json({ error: 'Google login required' });
        const all = await listFestsAsync();
        const mine = all.filter(f => (f.ownerEmail || '').toLowerCase() === email).map(f => ({
            slug: f.slug,
            orgName: f.orgName || '',
            name: f.name,
            motto: f.motto || '',
            year: f.year || '2026',
            visibility: f.visibility === 'private' ? 'private' : 'public',
            logoUrl: f.logoUrl || '',
            teamCount: (f.teams || []).length,
            studentCount: (f.students || []).length,
            programmeCount: (f.programmes || []).length,
            expiresAt: f.expiresAt || null,
            durationMonths: f.durationMonths || 6,
            updatedAt: f.updatedAt
        }));
        res.json({ ok: true, fests: mine });
    });

    // --- CREATE NEW FEST (GOOGLE LOGIN MUST) ---
    router.post('/', async (req, res) => {
        const email = getTokenEmail(req.headers.authorization);
        if (!email) return res.status(401).json({ error: 'Google Sign-In is required to create a fest.' });

        const { orgName, name, motto, year, visibility, logoUrl, slug, categories, scoringRules, adminPin, contacts, durationMonths } = req.body || {};
        const cleanSlug = String(slug || name || '')
            .toLowerCase()
            .replace(/[^a-z0-9-]+/g, '-')
            .replace(/^-+|-+$/g, '')
            .slice(0, 40);

        if (!name || cleanSlug.length < 3) {
            return res.status(400).json({ error: 'Fest Name and valid URL slug (min 3 chars) are required.' });
        }
        if (['api', 'admin', 'create', 'my', 'public', 'stream'].includes(cleanSlug)) {
            return res.status(400).json({ error: 'This slug is reserved. Please choose another.' });
        }

        const existing = await getFestAsync(cleanSlug);
        if (existing) {
            return res.status(409).json({ error: `Slug "${cleanSlug}" is already taken. Try another.` });
        }

        const months = Math.min(6, Math.max(1, Number(durationMonths) || 6));
        const expiresAt = new Date(Date.now() + months * 30 * 24 * 60 * 60 * 1000).toISOString();

        const newFest = {
            slug: cleanSlug,
            orgName: String(orgName || '').trim().slice(0, 100),
            name: String(name).trim().slice(0, 80),
            motto: String(motto || '').trim().slice(0, 140),
            year: String(year || new Date().getFullYear()).trim().slice(0, 10),
            visibility: visibility === 'private' ? 'private' : 'public',
            durationMonths: months,
            expiresAt,
            logoUrl: String(logoUrl || '').trim(),
            ownerEmail: email,
            adminPin: String(adminPin || '').trim().slice(0, 20),
            categories: Array.isArray(categories) && categories.length ? categories : ['Senior', 'Junior', 'Sub Junior'],
            scoringRules: {
                ind1: 5, ind2: 3, ind3: 1,
                grp1: 10, grp2: 6, grp3: 3,
                gradeA: 5, gradeB: 3, gradeC: 1,
                ...(scoringRules || {})
            },
            contacts: contacts || { organizer: '', phone: '', whatsapp: '', email, venue: '', notes: '' },
            teams: [],
            students: [],
            programmes: [],
            appeals: [],
            messages: [],
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString()
        };

        await saveFestAsync(newFest);
        res.status(201).json({ ok: true, fest: sanitizeFestPublic(newFest) });
    });

    // --- PUBLIC DATA & QR STUDENT LOOKUP ---
    router.get('/:slug/public', async (req, res) => {
        const fest = await getFestAsync(req.params.slug);
        if (!fest) return res.status(404).json({ error: 'Fest not found' });
        res.json({ ok: true, fest: sanitizeFestPublic(fest) });
    });

    router.get('/:slug/student/:chestNo', async (req, res) => {
        const fest = await getFestAsync(req.params.slug);
        if (!fest) return res.status(404).json({ error: 'Fest not found' });
        const { studentMap } = computeFestStandings(fest);
        const key = String(req.params.chestNo || '').toLowerCase().trim();
        const student = studentMap.get(key) || Array.from(studentMap.values()).find(s => String(s.id).toLowerCase() === key);
        if (!student) return res.status(404).json({ error: 'Student not found for this Chest No / ID' });
        const team = (fest.teams || []).find(t => t.id === student.teamId) || null;

        const allRanked = Array.from(studentMap.values()).sort((a, b) => b.totalPoints - a.totalPoints);
        const overallRank = allRanked.findIndex(s => s.id === student.id) + 1;
        const ovLeader = allRanked[0] || student;
        const isOverallChamp = student.totalPoints > 0 && student.totalPoints >= ovLeader.totalPoints;

        const catRanked = allRanked.filter(s => (s.category || 'General') === (student.category || 'General'));
        const categoryRank = catRanked.findIndex(s => s.id === student.id) + 1;
        const catLeader = catRanked[0] || student;
        const isCatChamp = student.totalPoints > 0 && student.totalPoints >= catLeader.totalPoints;

        const allProgs = fest.programmes || [];
        const regNames = Array.isArray(student.programmes) ? student.programmes : [];
        const winProgNames = new Set((student.wins || []).map(w => String(w.programmeName || '').toLowerCase()));
        const seenNames = new Set();
        const registeredProgrammes = [];
        for (const nm of regNames) {
            const lk = String(nm || '').trim().toLowerCase();
            if (!lk || seenNames.has(lk)) continue;
            seenNames.add(lk);
            const p = allProgs.find(x => String(x.name || '').trim().toLowerCase() === lk);
            registeredProgrammes.push({
                name: p ? p.name : nm,
                category: p ? p.category : student.category,
                type: p ? p.type : 'Individual',
                stageType: p ? p.stageType : '',
                resultsPublished: p ? !!p.resultsPublished : winProgNames.has(lk)
            });
        }
        for (const w of (student.wins || [])) {
            const lk = String(w.programmeName || '').trim().toLowerCase();
            if (!lk || seenNames.has(lk)) continue;
            seenNames.add(lk);
            registeredProgrammes.push({
                name: w.programmeName,
                category: w.category,
                type: w.type,
                stageType: '',
                resultsPublished: true
            });
        }
        const pendingProgrammes = registeredProgrammes.filter(p => !p.resultsPublished);
        const publishedProgCount = registeredProgrammes.filter(p => p.resultsPublished).length;

        const dashboard = {
            overallRank,
            totalStudents: allRanked.length,
            categoryRank,
            categoryTotal: catRanked.length,
            registeredCount: registeredProgrammes.length,
            publishedCount: publishedProgCount,
            pendingCount: pendingProgrammes.length,
            registeredProgrammes,
            pendingProgrammes,
            overallChampion: {
                name: ovLeader.name,
                chestNo: ovLeader.chestNo,
                points: ovLeader.totalPoints || 0,
                isChampion: isOverallChamp,
                gapToTie: Math.max(0, (ovLeader.totalPoints || 0) - (student.totalPoints || 0)),
                gapToBeat: Math.max(0, (ovLeader.totalPoints || 0) - (student.totalPoints || 0) + (isOverallChamp ? 0 : 1))
            },
            categoryChampion: {
                category: student.category || 'General',
                name: catLeader.name,
                chestNo: catLeader.chestNo,
                points: catLeader.totalPoints || 0,
                isChampion: isCatChamp,
                gapToTie: Math.max(0, (catLeader.totalPoints || 0) - (student.totalPoints || 0)),
                gapToBeat: Math.max(0, (catLeader.totalPoints || 0) - (student.totalPoints || 0) + (isCatChamp ? 0 : 1))
            }
        };

        res.json({ ok: true, student, team, dashboard, festName: fest.name, festSlug: fest.slug });
    });

    // --- REAL-TIME SSE STREAM ---
    router.get('/:slug/stream', async (req, res) => {
        const slug = String(req.params.slug || '').toLowerCase().trim();
        res.setHeader('Content-Type', 'text/event-stream');
        res.setHeader('Cache-Control', 'no-cache');
        res.setHeader('Connection', 'keep-alive');
        res.flushHeaders?.();
        res.write(`event: connected\ndata: ${JSON.stringify({ slug })}\n\n`);

        if (!sseClients.has(slug)) sseClients.set(slug, new Set());
        sseClients.get(slug).add(res);

        const hb = setInterval(() => {
            try { res.write(': ping\n\n'); } catch (_) {}
        }, 25000);

        req.on('close', () => {
            clearInterval(hb);
            sseClients.get(slug)?.delete(res);
        });
    });

    // --- ADMIN ROUTES (GOOGLE OWNER OR FEST PIN) ---
    router.get('/:slug/admin', async (req, res) => {
        const fest = await getFestAsync(req.params.slug);
        if (!fest) return res.status(404).json({ error: 'Fest not found' });
        if (!isAuthorizedForFest(req, fest)) {
            return res.status(401).json({ error: 'Organizer Google Login or valid Fest PIN required.' });
        }
        const { standings } = computeFestStandings(fest);
        res.json({ ok: true, fest: { ...fest, adminPin: fest.adminPin ? '••••' : '', standings } });
    });

    router.put('/:slug/settings', async (req, res) => {
        const fest = await getFestAsync(req.params.slug);
        if (!fest) return res.status(404).json({ error: 'Fest not found' });
        if (!isAuthorizedForFest(req, fest)) return res.status(401).json({ error: 'Unauthorized' });

        const { orgName, name, motto, year, visibility, logoUrl, bannerUrl, categories, scoringRules, contacts, adminPin, durationMonths, idCardConfig, idCardTemplates } = req.body || {};
        if (orgName !== undefined) fest.orgName = String(orgName).trim().slice(0, 100);
        if (name) fest.name = String(name).trim().slice(0, 80);
        if (motto !== undefined) fest.motto = String(motto).trim().slice(0, 140);
        if (year) fest.year = String(year).trim().slice(0, 10);
        if (visibility === 'public' || visibility === 'private') fest.visibility = visibility;
        if (logoUrl !== undefined) fest.logoUrl = String(logoUrl).trim();
        if (bannerUrl !== undefined) fest.bannerUrl = String(bannerUrl).trim();
        if (Array.isArray(categories) && categories.length) fest.categories = categories;
        if (scoringRules) fest.scoringRules = { ...(fest.scoringRules || {}), ...scoringRules };
        if (contacts) fest.contacts = { ...(fest.contacts || {}), ...contacts };
        if (adminPin !== undefined && adminPin !== '••••') fest.adminPin = String(adminPin).trim();
        if (durationMonths !== undefined) {
            const months = Math.min(6, Math.max(1, Number(durationMonths) || 6));
            const baseTs = fest.createdAt ? new Date(fest.createdAt).getTime() : Date.now();
            fest.durationMonths = months;
            fest.expiresAt = new Date(baseTs + months * 30 * 24 * 60 * 60 * 1000).toISOString();
        }
        if (idCardConfig && typeof idCardConfig === 'object') fest.idCardConfig = idCardConfig;
        if (idCardTemplates && typeof idCardTemplates === 'object') fest.idCardTemplates = { ...(fest.idCardTemplates || {}), ...idCardTemplates };

        await saveFestAsync(fest);
        res.json({ ok: true });
    });

    // Permanently delete a fest (Owner Google login or Fest Admin PIN)
    router.delete('/:slug', async (req, res) => {
        const fest = await getFestAsync(req.params.slug);
        if (!fest) return res.status(404).json({ error: 'Fest not found' });
        if (!isAuthorizedForFest(req, fest)) return res.status(401).json({ error: 'Unauthorized' });

        const db = getMongoDb();
        if (db) {
            try { await db.collection('fests').deleteOne({ slug: fest.slug }); } catch (_) {}
        }
        const local = readLocalFests().filter(f => f.slug !== fest.slug);
        writeLocalFests(local);
        res.json({ ok: true });
    });

    // Teams CRUD
    router.post('/:slug/teams', async (req, res) => {
        const fest = await getFestAsync(req.params.slug);
        if (!fest) return res.status(404).json({ error: 'Fest not found' });
        if (!isAuthorizedForFest(req, fest)) return res.status(401).json({ error: 'Unauthorized' });

        const { id, name, color, captain, viceCaptain, captains, viceCaptains, members } = req.body || {};
        if (!name) return res.status(400).json({ error: 'Team name required' });

        const existingTeam = (fest.teams || []).find(t => t.id === id);
        const capList = Array.isArray(captains) ? captains.filter(c => c && (c.name || c.chestNo)) : [];
        const vcList = Array.isArray(viceCaptains) ? viceCaptains.filter(c => c && (c.name || c.chestNo)) : [];

        const teamObj = {
            id: id || 'tm_' + Date.now().toString(36),
            name: String(name).trim(),
            color: color || '#06b6d4',
            captain: String(captain || '').trim(),
            viceCaptain: String(viceCaptain || '').trim(),
            captains: capList,
            viceCaptains: vcList,
            members: Array.isArray(members) ? members : String(members || '').split(',').map(s => s.trim()).filter(Boolean),
            regToken: existingTeam?.regToken || Math.random().toString(36).slice(2, 10),
            registrationOpen: existingTeam ? (existingTeam.registrationOpen !== false) : true
        };
        const idx = (fest.teams || []).findIndex(t => t.id === teamObj.id);
        if (idx >= 0) fest.teams[idx] = teamObj;
        else fest.teams.push(teamObj);

        await saveFestAsync(fest);
        res.json({ ok: true, team: teamObj });
    });

    router.delete('/:slug/teams/:id', async (req, res) => {
        const fest = await getFestAsync(req.params.slug);
        if (!fest) return res.status(404).json({ error: 'Fest not found' });
        if (!isAuthorizedForFest(req, fest)) return res.status(401).json({ error: 'Unauthorized' });
        fest.teams = (fest.teams || []).filter(t => t.id !== req.params.id);
        await saveFestAsync(fest);
        res.json({ ok: true });
    });

    // Students CRUD & Bulk Import
    router.post('/:slug/students', async (req, res) => {
        const fest = await getFestAsync(req.params.slug);
        if (!fest) return res.status(404).json({ error: 'Fest not found' });
        if (!isAuthorizedForFest(req, fest)) return res.status(401).json({ error: 'Unauthorized' });

        const { id, chestNo, name, teamId, category, photoUrl } = req.body || {};
        if (!chestNo || !name) return res.status(400).json({ error: 'Chest No and Name are required' });

        const stu = {
            id: id || 'stu_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5),
            chestNo: String(chestNo).trim(),
            name: String(name).trim(),
            teamId: String(teamId || '').trim(),
            category: String(category || (fest.categories && fest.categories[0]) || 'Senior').trim(),
            photoUrl: String(photoUrl || '').trim()
        };
        const idx = (fest.students || []).findIndex(s => s.id === stu.id || s.chestNo.toLowerCase() === stu.chestNo.toLowerCase());
        if (idx >= 0) fest.students[idx] = { ...fest.students[idx], ...stu };
        else fest.students.push(stu);

        await saveFestAsync(fest);
        res.json({ ok: true, student: stu });
    });

    router.post('/:slug/students/bulk', async (req, res) => {
        const fest = await getFestAsync(req.params.slug);
        if (!fest) return res.status(404).json({ error: 'Fest not found' });
        if (!isAuthorizedForFest(req, fest)) return res.status(401).json({ error: 'Unauthorized' });

        const rows = Array.isArray(req.body?.students) ? req.body.students : [];
        let added = 0;
        for (const r of rows) {
            if (!r.chestNo || !r.name) continue;
            const teamMatch = (fest.teams || []).find(t => t.id === r.teamId || t.name.toLowerCase() === String(r.team || r.teamId || '').toLowerCase());
            const stu = {
                id: 'stu_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
                chestNo: String(r.chestNo).trim(),
                name: String(r.name).trim(),
                teamId: teamMatch ? teamMatch.id : String(r.teamId || '').trim(),
                category: String(r.category || (fest.categories && fest.categories[0]) || 'Senior').trim(),
                photoUrl: String(r.photoUrl || '').trim()
            };
            const idx = (fest.students || []).findIndex(s => s.chestNo.toLowerCase() === stu.chestNo.toLowerCase());
            if (idx >= 0) fest.students[idx] = { ...fest.students[idx], ...stu };
            else fest.students.push(stu);
            added++;
        }
        await saveFestAsync(fest);
        res.json({ ok: true, added });
    });

    router.delete('/:slug/students/:id', async (req, res) => {
        const fest = await getFestAsync(req.params.slug);
        if (!fest) return res.status(404).json({ error: 'Fest not found' });
        if (!isAuthorizedForFest(req, fest)) return res.status(401).json({ error: 'Unauthorized' });
        fest.students = (fest.students || []).filter(s => s.id !== req.params.id);
        await saveFestAsync(fest);
        res.json({ ok: true });
    });

    // Programmes & Results
    router.post('/:slug/programmes', async (req, res) => {
        const fest = await getFestAsync(req.params.slug);
        if (!fest) return res.status(404).json({ error: 'Fest not found' });
        if (!isAuthorizedForFest(req, fest)) return res.status(401).json({ error: 'Unauthorized' });

        const { id, name, category, type, stageType, venue, judges } = req.body || {};
        if (!name) return res.status(400).json({ error: 'Programme name required' });

        const existing = id ? (fest.programmes || []).find(p => p.id === id) : null;
        const prog = {
            id: id || 'prg_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5),
            name: String(name).trim(),
            category: String(category || (fest.categories && fest.categories[0]) || 'Senior').trim(),
            type: type === 'Group' ? 'Group' : 'Individual',
            stageType: stageType === 'Off-stage' ? 'Off-stage' : 'Stage',
            venue: String(venue || '').trim(),
            judges: String(judges || '').trim(),
            resultsPublished: existing ? existing.resultsPublished : false,
            winners: existing ? existing.winners : [],
            publishedAt: existing ? existing.publishedAt : null
        };

        const idx = (fest.programmes || []).findIndex(p => p.id === prog.id);
        if (idx >= 0) fest.programmes[idx] = prog;
        else fest.programmes.push(prog);

        await saveFestAsync(fest);
        res.json({ ok: true, programme: prog });
    });

    // --- APPEALS (Public Submit + Admin Manage) ---
    router.post('/:slug/appeals', async (req, res) => {
        const fest = await getFestAsync(req.params.slug);
        if (!fest) return res.status(404).json({ error: 'Fest not found' });
        const { name, chestNo, programme, reason, phone } = req.body || {};
        if (!name || !reason) return res.status(400).json({ error: 'Name and appeal reason are required' });

        if (!Array.isArray(fest.appeals)) fest.appeals = [];
        const appeal = {
            id: 'apl_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5),
            name: String(name).trim(),
            chestNo: String(chestNo || '').trim(),
            programme: String(programme || '').trim(),
            reason: String(reason).trim(),
            phone: String(phone || '').trim(),
            status: 'pending',
            createdAt: new Date().toISOString()
        };
        fest.appeals.unshift(appeal);
        await saveFestAsync(fest);
        res.json({ ok: true, appeal });
    });

    router.patch('/:slug/appeals/:id', async (req, res) => {
        const fest = await getFestAsync(req.params.slug);
        if (!fest) return res.status(404).json({ error: 'Fest not found' });
        if (!isAuthorizedForFest(req, fest)) return res.status(401).json({ error: 'Unauthorized' });
        const a = (fest.appeals || []).find(x => x.id === req.params.id);
        if (!a) return res.status(404).json({ error: 'Appeal not found' });
        const allowed = ['pending', 'reviewed', 'approved', 'rejected'];
        if (allowed.includes(req.body?.status)) a.status = req.body.status;
        a.updatedAt = new Date().toISOString();
        await saveFestAsync(fest);
        res.json({ ok: true, appeal: a });
    });

    router.delete('/:slug/appeals/:id', async (req, res) => {
        const fest = await getFestAsync(req.params.slug);
        if (!fest) return res.status(404).json({ error: 'Fest not found' });
        if (!isAuthorizedForFest(req, fest)) return res.status(401).json({ error: 'Unauthorized' });
        fest.appeals = (fest.appeals || []).filter(x => x.id !== req.params.id);
        await saveFestAsync(fest);
        res.json({ ok: true });
    });

    // --- CONTACT MESSAGES (Public Send + Admin Manage) ---
    router.post('/:slug/messages', async (req, res) => {
        const fest = await getFestAsync(req.params.slug);
        if (!fest) return res.status(404).json({ error: 'Fest not found' });
        const { name, contact, subject, message } = req.body || {};
        if (!name || !message) return res.status(400).json({ error: 'Name and message are required' });

        if (!Array.isArray(fest.messages)) fest.messages = [];
        const msg = {
            id: 'msg_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5),
            name: String(name).trim().slice(0, 80),
            contact: String(contact || '').trim().slice(0, 80),
            subject: String(subject || '').trim().slice(0, 120),
            message: String(message).trim().slice(0, 1000),
            createdAt: new Date().toISOString()
        };
        fest.messages.unshift(msg);
        await saveFestAsync(fest);
        res.json({ ok: true, message: msg });
    });

    // --- BULK PHOTO GALLERY (Admin Upload/Delete) ---
    router.post('/:slug/gallery', async (req, res) => {
        const fest = await getFestAsync(req.params.slug);
        if (!fest) return res.status(404).json({ error: 'Fest not found' });
        if (!isAuthorizedForFest(req, fest)) return res.status(401).json({ error: 'Unauthorized' });
        const { photos } = req.body || {};
        if (!Array.isArray(photos) || !photos.length) return res.status(400).json({ error: 'No photos provided' });

        if (!Array.isArray(fest.gallery)) fest.gallery = [];
        const added = [];
        for (const item of photos) {
            const url = typeof item === 'string' ? item : item?.url;
            if (!url) continue;
            const entry = {
                id: 'gal_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
                url,
                caption: typeof item === 'object' ? String(item.caption || '').trim().slice(0, 120) : '',
                createdAt: new Date().toISOString()
            };
            fest.gallery.unshift(entry);
            added.push(entry);
        }
        await saveFestAsync(fest);
        res.json({ ok: true, added, total: fest.gallery.length });
    });

    router.delete('/:slug/gallery/:id', async (req, res) => {
        const fest = await getFestAsync(req.params.slug);
        if (!fest) return res.status(404).json({ error: 'Fest not found' });
        if (!isAuthorizedForFest(req, fest)) return res.status(401).json({ error: 'Unauthorized' });
        fest.gallery = (fest.gallery || []).filter(g => g.id !== req.params.id);
        await saveFestAsync(fest);
        res.json({ ok: true });
    });

    // --- PRE-INDEXED FACE EMBEDDINGS (Admin Index + Public Instant Search) ---
    router.post('/:slug/gallery/descriptors', async (req, res) => {
        const fest = await getFestAsync(req.params.slug);
        if (!fest) return res.status(404).json({ error: 'Fest not found' });
        if (!isAuthorizedForFest(req, fest)) return res.status(401).json({ error: 'Unauthorized' });
        const { items } = req.body || {}; // [{ id, descriptors: number[][] }]
        if (!Array.isArray(items)) return res.status(400).json({ error: 'items array required' });
        let updated = 0;
        for (const it of items) {
            const g = (fest.gallery || []).find(x => x.id === it.id);
            if (!g || !Array.isArray(it.descriptors)) continue;
            g.descriptors = it.descriptors
                .filter(d => Array.isArray(d) && d.length === 128)
                .map(d => d.map(v => Math.round(Number(v) * 10000) / 10000));
            updated++;
        }
        await saveFestAsync(fest);
        res.json({ ok: true, updated });
    });

    router.post('/:slug/gallery/search-face', async (req, res) => {
        const fest = await getFestAsync(req.params.slug);
        if (!fest) return res.status(404).json({ error: 'Fest not found' });
        const { queryDescriptors, threshold } = req.body || {};
        if (!Array.isArray(queryDescriptors) || !queryDescriptors.length) {
            return res.status(400).json({ error: 'queryDescriptors required' });
        }
        const queries = queryDescriptors.filter(q => Array.isArray(q) && q.length === 128);
        if (!queries.length) return res.status(400).json({ error: 'Invalid 128-D descriptors' });
        const maxDist = Math.min(0.65, Math.max(0.30, Number(threshold) || 0.48));

        const l2 = (a, b) => {
            let sum = 0;
            for (let i = 0; i < 128; i++) {
                const diff = a[i] - b[i];
                sum += diff * diff;
            }
            return Math.sqrt(sum);
        };
        const toPct = (dist) => Math.round(Math.max(0, Math.min(99, (1 - Math.max(0, dist - 0.18) / 0.72) * 100)));

        const matches = [];
        const unindexedIds = [];
        for (const g of (fest.gallery || [])) {
            if (!Array.isArray(g.descriptors)) {
                unindexedIds.push(g.id);
                continue;
            }
            let bestDist = Infinity;
            for (const desc of g.descriptors) {
                for (const q of queries) {
                    const d = l2(q, desc);
                    if (d < bestDist) bestDist = d;
                }
            }
            if (bestDist <= maxDist) {
                matches.push({ id: g.id, url: g.url, caption: g.caption || '', dist: Math.round(bestDist * 1000) / 1000, matchPct: toPct(bestDist) });
            }
        }
        matches.sort((a, b) => a.dist - b.dist);
        res.json({ ok: true, matches, unindexedIds, indexedCount: (fest.gallery || []).length - unindexedIds.length, total: (fest.gallery || []).length });
    });

    router.delete('/:slug/messages/:id', async (req, res) => {
        const fest = await getFestAsync(req.params.slug);
        if (!fest) return res.status(404).json({ error: 'Fest not found' });
        if (!isAuthorizedForFest(req, fest)) return res.status(401).json({ error: 'Unauthorized' });
        fest.messages = (fest.messages || []).filter(x => x.id !== req.params.id);
        await saveFestAsync(fest);
        res.json({ ok: true });
    });

    // --- TEAM SHAREABLE REGISTRATION LINK (Captain / Vice-Captain Self-Add) ---
    router.post('/:slug/teams/:id/toggle-reg', async (req, res) => {
        const fest = await getFestAsync(req.params.slug);
        if (!fest) return res.status(404).json({ error: 'Fest not found' });
        if (!isAuthorizedForFest(req, fest)) return res.status(401).json({ error: 'Unauthorized' });
        const team = (fest.teams || []).find(t => t.id === req.params.id);
        if (!team) return res.status(404).json({ error: 'Team not found' });
        if (!team.regToken) team.regToken = Math.random().toString(36).slice(2, 10);
        team.registrationOpen = typeof req.body?.open === 'boolean' ? req.body.open : (team.registrationOpen === false);
        await saveFestAsync(fest);
        res.json({ ok: true, registrationOpen: team.registrationOpen, regToken: team.regToken });
    });

    router.get('/:slug/register/:token', async (req, res) => {
        const fest = await getFestAsync(req.params.slug);
        if (!fest) return res.status(404).json({ error: 'Fest not found' });
        const team = (fest.teams || []).find(t => t.regToken && t.regToken === req.params.token);
        if (!team) return res.status(404).json({ error: 'Invalid or expired team registration link' });
        const students = (fest.students || [])
            .filter(s => s.teamId === team.id)
            .map(s => ({ id: s.id, chestNo: s.chestNo, name: s.name, category: s.category, role: s.role || 'member', programmes: s.programmes || [], photoUrl: s.photoUrl || '' }));
        res.json({
            ok: true,
            fest: { slug: fest.slug, name: fest.name, orgName: fest.orgName || '', logoUrl: fest.logoUrl || '', categories: fest.categories || ['Senior', 'Junior', 'Sub Junior'] },
            team: { id: team.id, name: team.name, color: team.color || '#06b6d4', registrationOpen: team.registrationOpen !== false && fest.registrationOpen !== false },
            programmes: (fest.programmes || []).map(p => ({ id: p.id, name: p.name, category: p.category, type: p.type, stageType: p.stageType })),
            students
        });
    });

    router.post('/:slug/register/:token', async (req, res) => {
        const fest = await getFestAsync(req.params.slug);
        if (!fest) return res.status(404).json({ error: 'Fest not found' });
        const team = (fest.teams || []).find(t => t.regToken && t.regToken === req.params.token);
        if (!team) return res.status(404).json({ error: 'Invalid or expired team registration link' });
        if (team.registrationOpen === false || fest.registrationOpen === false) {
            return res.status(403).json({ error: 'Admin has closed participant registration for this team.' });
        }

        const { chestNo, name, category, role, programmes, photoUrl } = req.body || {};
        if (!name || !chestNo) return res.status(400).json({ error: 'Chest No and Name are required' });

        if (!Array.isArray(fest.students)) fest.students = [];
        const cleanChest = String(chestNo).trim();
        const cleanName = String(name).trim();
        const cleanRole = ['captain', 'vice'].includes(role) ? role : 'member';
        const cleanProgs = Array.isArray(programmes) ? programmes.filter(Boolean) : [];

        const stuObj = {
            id: 'stu_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5),
            chestNo: cleanChest,
            name: cleanName,
            teamId: team.id,
            category: String(category || (fest.categories || ['General'])[0]).trim(),
            role: cleanRole,
            programmes: cleanProgs,
            photoUrl: photoUrl || ''
        };
        const existingIdx = fest.students.findIndex(s => s.chestNo.toLowerCase() === cleanChest.toLowerCase());
        if (existingIdx >= 0) {
            stuObj.id = fest.students[existingIdx].id;
            if (!stuObj.photoUrl) stuObj.photoUrl = fest.students[existingIdx].photoUrl || '';
            fest.students[existingIdx] = stuObj;
        } else {
            fest.students.push(stuObj);
        }

        // Auto-sync into team members & captains/viceCaptains
        if (!Array.isArray(team.members)) team.members = [];
        const entry = `${cleanChest} - ${cleanName}`;
        if (!team.members.some(m => String(m).toLowerCase() === entry.toLowerCase())) {
            team.members.push(entry);
        }
        if (cleanRole === 'captain') {
            if (!Array.isArray(team.captains)) team.captains = [];
            if (!team.captains.some(c => (c.chestNo || '').toLowerCase() === cleanChest.toLowerCase())) {
                team.captains.push({ chestNo: cleanChest, name: cleanName });
            }
            team.captain = team.captains.map(c => c.name || c.chestNo).join(', ');
        } else if (cleanRole === 'vice') {
            if (!Array.isArray(team.viceCaptains)) team.viceCaptains = [];
            if (!team.viceCaptains.some(c => (c.chestNo || '').toLowerCase() === cleanChest.toLowerCase())) {
                team.viceCaptains.push({ chestNo: cleanChest, name: cleanName });
            }
            team.viceCaptain = team.viceCaptains.map(c => c.name || c.chestNo).join(', ');
        }

        await saveFestAsync(fest);
        res.json({ ok: true, student: stuObj });
    });

    router.delete('/:slug/programmes/:id', async (req, res) => {
        const fest = await getFestAsync(req.params.slug);
        if (!fest) return res.status(404).json({ error: 'Fest not found' });
        if (!isAuthorizedForFest(req, fest)) return res.status(401).json({ error: 'Unauthorized' });
        fest.programmes = (fest.programmes || []).filter(p => p.id !== req.params.id);
        await saveFestAsync(fest);
        res.json({ ok: true });
    });

    router.post('/:slug/programmes/:id/results', async (req, res) => {
        const fest = await getFestAsync(req.params.slug);
        if (!fest) return res.status(404).json({ error: 'Fest not found' });
        if (!isAuthorizedForFest(req, fest)) return res.status(401).json({ error: 'Unauthorized' });

        const prog = (fest.programmes || []).find(p => p.id === req.params.id);
        if (!prog) return res.status(404).json({ error: 'Programme not found' });

        const { winners, resultsPublished } = req.body || {};
        if (Array.isArray(winners)) {
            prog.winners = winners.map(w => {
                const stu = w.chestNo ? (fest.students || []).find(s => s.chestNo.toLowerCase() === String(w.chestNo).trim().toLowerCase()) : null;
                const tm = (fest.teams || []).find(t => t.id === (w.teamId || stu?.teamId));
                return {
                    rank: Number(w.rank) || 0,
                    grade: String(w.grade || '').toUpperCase(),
                    chestNo: stu ? stu.chestNo : String(w.chestNo || '').trim(),
                    studentName: stu ? stu.name : String(w.studentName || '').trim(),
                    teamId: tm ? tm.id : String(w.teamId || '').trim(),
                    teamName: tm ? tm.name : '',
                    teamColor: tm ? tm.color : '#06b6d4'
                };
            }).filter(w => w.chestNo || w.teamId || w.studentName);
        }
        if (typeof resultsPublished === 'boolean') {
            prog.resultsPublished = resultsPublished;
            prog.publishedAt = resultsPublished ? new Date().toISOString() : null;
        }

        await saveFestAsync(fest);
        res.json({ ok: true, programme: prog });
    });

    // --- APPEALS (Public Submit + Admin Manage) ---
    router.post('/:slug/appeals', async (req, res) => {
        const fest = await getFestAsync(req.params.slug);
        if (!fest) return res.status(404).json({ error: 'Fest not found' });
        const { name, chestNo, programme, reason, phone } = req.body || {};
        if (!name || !reason) return res.status(400).json({ error: 'Name and appeal reason are required' });

        if (!Array.isArray(fest.appeals)) fest.appeals = [];
        const appeal = {
            id: 'apl_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5),
            name: String(name).trim(),
            chestNo: String(chestNo || '').trim(),
            programme: String(programme || '').trim(),
            reason: String(reason).trim(),
            phone: String(phone || '').trim(),
            status: 'pending',
            createdAt: new Date().toISOString()
        };
        fest.appeals.unshift(appeal);
        await saveFestAsync(fest);
        res.json({ ok: true, appeal });
    });

    router.patch('/:slug/appeals/:id', async (req, res) => {
        const fest = await getFestAsync(req.params.slug);
        if (!fest) return res.status(404).json({ error: 'Fest not found' });
        if (!isAuthorizedForFest(req, fest)) return res.status(401).json({ error: 'Unauthorized' });
        const a = (fest.appeals || []).find(x => x.id === req.params.id);
        if (!a) return res.status(404).json({ error: 'Appeal not found' });
        const allowed = ['pending', 'reviewed', 'approved', 'rejected'];
        if (allowed.includes(req.body?.status)) a.status = req.body.status;
        a.updatedAt = new Date().toISOString();
        await saveFestAsync(fest);
        res.json({ ok: true, appeal: a });
    });

    router.delete('/:slug/appeals/:id', async (req, res) => {
        const fest = await getFestAsync(req.params.slug);
        if (!fest) return res.status(404).json({ error: 'Fest not found' });
        if (!isAuthorizedForFest(req, fest)) return res.status(401).json({ error: 'Unauthorized' });
        fest.appeals = (fest.appeals || []).filter(x => x.id !== req.params.id);
        await saveFestAsync(fest);
        res.json({ ok: true });
    });

    // --- CONTACT MESSAGES (Public Send + Admin Manage) ---
    router.post('/:slug/messages', async (req, res) => {
        const fest = await getFestAsync(req.params.slug);
        if (!fest) return res.status(404).json({ error: 'Fest not found' });
        const { name, contact, subject, message } = req.body || {};
        if (!name || !message) return res.status(400).json({ error: 'Name and message are required' });

        if (!Array.isArray(fest.messages)) fest.messages = [];
        const msg = {
            id: 'msg_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5),
            name: String(name).trim().slice(0, 80),
            contact: String(contact || '').trim().slice(0, 80),
            subject: String(subject || '').trim().slice(0, 120),
            message: String(message).trim().slice(0, 1000),
            createdAt: new Date().toISOString()
        };
        fest.messages.unshift(msg);
        await saveFestAsync(fest);
        res.json({ ok: true, message: msg });
    });

    // --- BULK PHOTO GALLERY (Admin Upload/Delete) ---
    router.post('/:slug/gallery', async (req, res) => {
        const fest = await getFestAsync(req.params.slug);
        if (!fest) return res.status(404).json({ error: 'Fest not found' });
        if (!isAuthorizedForFest(req, fest)) return res.status(401).json({ error: 'Unauthorized' });
        const { photos } = req.body || {};
        if (!Array.isArray(photos) || !photos.length) return res.status(400).json({ error: 'No photos provided' });

        if (!Array.isArray(fest.gallery)) fest.gallery = [];
        const added = [];
        for (const item of photos) {
            const url = typeof item === 'string' ? item : item?.url;
            if (!url) continue;
            const entry = {
                id: 'gal_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
                url,
                caption: typeof item === 'object' ? String(item.caption || '').trim().slice(0, 120) : '',
                createdAt: new Date().toISOString()
            };
            fest.gallery.unshift(entry);
            added.push(entry);
        }
        await saveFestAsync(fest);
        res.json({ ok: true, added, total: fest.gallery.length });
    });

    router.delete('/:slug/gallery/:id', async (req, res) => {
        const fest = await getFestAsync(req.params.slug);
        if (!fest) return res.status(404).json({ error: 'Fest not found' });
        if (!isAuthorizedForFest(req, fest)) return res.status(401).json({ error: 'Unauthorized' });
        fest.gallery = (fest.gallery || []).filter(g => g.id !== req.params.id);
        await saveFestAsync(fest);
        res.json({ ok: true });
    });

    // --- PRE-INDEXED FACE EMBEDDINGS (Admin Index + Public Instant Search) ---
    router.post('/:slug/gallery/descriptors', async (req, res) => {
        const fest = await getFestAsync(req.params.slug);
        if (!fest) return res.status(404).json({ error: 'Fest not found' });
        if (!isAuthorizedForFest(req, fest)) return res.status(401).json({ error: 'Unauthorized' });
        const { items } = req.body || {}; // [{ id, descriptors: number[][] }]
        if (!Array.isArray(items)) return res.status(400).json({ error: 'items array required' });
        let updated = 0;
        for (const it of items) {
            const g = (fest.gallery || []).find(x => x.id === it.id);
            if (!g || !Array.isArray(it.descriptors)) continue;
            g.descriptors = it.descriptors
                .filter(d => Array.isArray(d) && d.length === 128)
                .map(d => d.map(v => Math.round(Number(v) * 10000) / 10000));
            updated++;
        }
        await saveFestAsync(fest);
        res.json({ ok: true, updated });
    });

    router.post('/:slug/gallery/search-face', async (req, res) => {
        const fest = await getFestAsync(req.params.slug);
        if (!fest) return res.status(404).json({ error: 'Fest not found' });
        const { queryDescriptors, threshold } = req.body || {};
        if (!Array.isArray(queryDescriptors) || !queryDescriptors.length) {
            return res.status(400).json({ error: 'queryDescriptors required' });
        }
        const queries = queryDescriptors.filter(q => Array.isArray(q) && q.length === 128);
        if (!queries.length) return res.status(400).json({ error: 'Invalid 128-D descriptors' });
        const maxDist = Math.min(0.65, Math.max(0.30, Number(threshold) || 0.48));

        const l2 = (a, b) => {
            let sum = 0;
            for (let i = 0; i < 128; i++) {
                const diff = a[i] - b[i];
                sum += diff * diff;
            }
            return Math.sqrt(sum);
        };
        const toPct = (dist) => Math.round(Math.max(0, Math.min(99, (1 - Math.max(0, dist - 0.18) / 0.72) * 100)));

        const matches = [];
        const unindexedIds = [];
        for (const g of (fest.gallery || [])) {
            if (!Array.isArray(g.descriptors)) {
                unindexedIds.push(g.id);
                continue;
            }
            let bestDist = Infinity;
            for (const desc of g.descriptors) {
                for (const q of queries) {
                    const d = l2(q, desc);
                    if (d < bestDist) bestDist = d;
                }
            }
            if (bestDist <= maxDist) {
                matches.push({ id: g.id, url: g.url, caption: g.caption || '', dist: Math.round(bestDist * 1000) / 1000, matchPct: toPct(bestDist) });
            }
        }
        matches.sort((a, b) => a.dist - b.dist);
        res.json({ ok: true, matches, unindexedIds, indexedCount: (fest.gallery || []).length - unindexedIds.length, total: (fest.gallery || []).length });
    });

    router.delete('/:slug/messages/:id', async (req, res) => {
        const fest = await getFestAsync(req.params.slug);
        if (!fest) return res.status(404).json({ error: 'Fest not found' });
        if (!isAuthorizedForFest(req, fest)) return res.status(401).json({ error: 'Unauthorized' });
        fest.messages = (fest.messages || []).filter(x => x.id !== req.params.id);
        await saveFestAsync(fest);
        res.json({ ok: true });
    });

    // --- TEAM SHAREABLE REGISTRATION LINK (Captain / Vice-Captain Self-Add) ---
    router.post('/:slug/teams/:id/toggle-reg', async (req, res) => {
        const fest = await getFestAsync(req.params.slug);
        if (!fest) return res.status(404).json({ error: 'Fest not found' });
        if (!isAuthorizedForFest(req, fest)) return res.status(401).json({ error: 'Unauthorized' });
        const team = (fest.teams || []).find(t => t.id === req.params.id);
        if (!team) return res.status(404).json({ error: 'Team not found' });
        if (!team.regToken) team.regToken = Math.random().toString(36).slice(2, 10);
        team.registrationOpen = typeof req.body?.open === 'boolean' ? req.body.open : (team.registrationOpen === false);
        await saveFestAsync(fest);
        res.json({ ok: true, registrationOpen: team.registrationOpen, regToken: team.regToken });
    });

    router.get('/:slug/register/:token', async (req, res) => {
        const fest = await getFestAsync(req.params.slug);
        if (!fest) return res.status(404).json({ error: 'Fest not found' });
        const team = (fest.teams || []).find(t => t.regToken && t.regToken === req.params.token);
        if (!team) return res.status(404).json({ error: 'Invalid or expired team registration link' });
        const students = (fest.students || [])
            .filter(s => s.teamId === team.id)
            .map(s => ({ id: s.id, chestNo: s.chestNo, name: s.name, category: s.category, role: s.role || 'member', programmes: s.programmes || [], photoUrl: s.photoUrl || '' }));
        res.json({
            ok: true,
            fest: { slug: fest.slug, name: fest.name, orgName: fest.orgName || '', logoUrl: fest.logoUrl || '', categories: fest.categories || ['Senior', 'Junior', 'Sub Junior'] },
            team: { id: team.id, name: team.name, color: team.color || '#06b6d4', registrationOpen: team.registrationOpen !== false && fest.registrationOpen !== false },
            programmes: (fest.programmes || []).map(p => ({ id: p.id, name: p.name, category: p.category, type: p.type, stageType: p.stageType })),
            students
        });
    });

    router.post('/:slug/register/:token', async (req, res) => {
        const fest = await getFestAsync(req.params.slug);
        if (!fest) return res.status(404).json({ error: 'Fest not found' });
        const team = (fest.teams || []).find(t => t.regToken && t.regToken === req.params.token);
        if (!team) return res.status(404).json({ error: 'Invalid or expired team registration link' });
        if (team.registrationOpen === false || fest.registrationOpen === false) {
            return res.status(403).json({ error: 'Admin has closed participant registration for this team.' });
        }

        const { chestNo, name, category, role, programmes, photoUrl } = req.body || {};
        if (!name || !chestNo) return res.status(400).json({ error: 'Chest No and Name are required' });

        if (!Array.isArray(fest.students)) fest.students = [];
        const cleanChest = String(chestNo).trim();
        const cleanName = String(name).trim();
        const cleanRole = ['captain', 'vice'].includes(role) ? role : 'member';
        const cleanProgs = Array.isArray(programmes) ? programmes.filter(Boolean) : [];

        const stuObj = {
            id: 'stu_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5),
            chestNo: cleanChest,
            name: cleanName,
            teamId: team.id,
            category: String(category || (fest.categories || ['General'])[0]).trim(),
            role: cleanRole,
            programmes: cleanProgs,
            photoUrl: photoUrl || ''
        };
        const existingIdx = fest.students.findIndex(s => s.chestNo.toLowerCase() === cleanChest.toLowerCase());
        if (existingIdx >= 0) {
            stuObj.id = fest.students[existingIdx].id;
            if (!stuObj.photoUrl) stuObj.photoUrl = fest.students[existingIdx].photoUrl || '';
            fest.students[existingIdx] = stuObj;
        } else {
            fest.students.push(stuObj);
        }

        // Auto-sync into team members & captains/viceCaptains
        if (!Array.isArray(team.members)) team.members = [];
        const entry = `${cleanChest} - ${cleanName}`;
        if (!team.members.some(m => String(m).toLowerCase() === entry.toLowerCase())) {
            team.members.push(entry);
        }
        if (cleanRole === 'captain') {
            if (!Array.isArray(team.captains)) team.captains = [];
            if (!team.captains.some(c => (c.chestNo || '').toLowerCase() === cleanChest.toLowerCase())) {
                team.captains.push({ chestNo: cleanChest, name: cleanName });
            }
            team.captain = team.captains.map(c => c.name || c.chestNo).join(', ');
        } else if (cleanRole === 'vice') {
            if (!Array.isArray(team.viceCaptains)) team.viceCaptains = [];
            if (!team.viceCaptains.some(c => (c.chestNo || '').toLowerCase() === cleanChest.toLowerCase())) {
                team.viceCaptains.push({ chestNo: cleanChest, name: cleanName });
            }
            team.viceCaptain = team.viceCaptains.map(c => c.name || c.chestNo).join(', ');
        }

        await saveFestAsync(fest);
        res.json({ ok: true, student: stuObj });
    });

    return router;
}

module.exports = { createFestRouter };
