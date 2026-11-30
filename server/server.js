'use strict';
/* =====================================================================
   זירת הבינה — server: viewer + live feed (SSE) + MCP for contestants
   ===================================================================== */
const http = require('node:http');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const { randomBytes, timingSafeEqual } = require('node:crypto');
const { setTimeout: delay } = require('node:timers/promises');
const { McpServer } = require('@modelcontextprotocol/sdk/server/mcp.js');
const { StreamableHTTPServerTransport } = require('@modelcontextprotocol/sdk/server/streamableHttp.js');
const { z } = require('zod');
const E = require('../public/engine');
const { MockBot, DEMO_FIGHTERS } = require('../public/mock');

const PUBLIC = path.resolve(__dirname, '../public');
const THREE_DIR = path.resolve(__dirname, '../node_modules/three');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.wasm': 'application/wasm' };

function problem(status, message) { return Object.assign(new Error(message), { status }); }
function matches(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}
function bearer(req) { return /^Bearer\s+(.+)$/i.exec(req.headers.authorization || '')?.[1]; }
function num(v, def, name, min = 0, max = 1000) {
  const n = v === undefined || v === '' ? def : Number(v);
  if (!Number.isFinite(n) || n < min || n > max) throw new Error(`${name} must be between ${min} and ${max}`);
  return n;
}
function json(res, status, value) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(value));
}
async function body(req) {
  let bytes = 0; const chunks = [];
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    bytes += chunk.length;
    if (bytes > 65536) { req.resume(); throw problem(413, 'הבקשה גדולה מדי.'); }
    chunks.push(chunk);
  }
  try { return bytes ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}; }
  catch (_) { throw problem(400, 'JSON לא תקין.'); }
}
function readContestants(env) {
  const file = env.CONTESTANTS_FILE || [path.join(__dirname, 'contestants.json'), path.join(__dirname, 'contestants.example.json')].find(f => fs.existsSync(f));
  const list = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^﻿/, ''));
  if (!Array.isArray(list) || list.length > 2) throw new Error('contestants.json: up to 2 contestants');
  return list.map((c, i) => {
    if (!c || typeof c.key !== 'string' || c.key.length < 8) throw new Error(`contestant ${i + 1}: key of 8+ characters required`);
    let fighter = c.fighter;
    if (!fighter && c.fighterFile) fighter = JSON.parse(fs.readFileSync(path.resolve(path.dirname(file), c.fighterFile), 'utf8').replace(/^﻿/, ''));
    if (fighter) { const v = E.validateFighter(fighter); if (!v.ok) throw new Error(`contestant ${i + 1} fighter: ${v.errors.join('; ')}`); }
    return { key: c.key, fighter: fighter || null };
  });
}

function createArenaServer(options = {}) {
  const env = options.env || process.env;
  const logger = options.logger || console;
  const contestants = options.contestants ? JSON.parse(JSON.stringify(options.contestants)) : readContestants(env);
  if (new Set(contestants.map(c => c.key)).size !== contestants.length) throw new Error('contestant keys must be unique');
  const adminKey = env.ADMIN_KEY || randomBytes(18).toString('hex');
  const pace = num(env.PACE, 1, 'PACE', 0, 100);              // animation wait multiplier (0 in tests)
  const botSpeed = num(env.BOT_SPEED, 1, 'BOT_SPEED', 0, 100); // bot thinking multiplier
  const beatTimeout = num(env.BEAT_TIMEOUT, 45, 'BEAT_TIMEOUT', 0.05, 600) * 1000;
  const viewers = new Set(), connections = new Set();
  let fight, closed = false, closePromise, heartbeat;

  // slot i: a contestant (human agent) or a bot
  const slots = [0, 1].map(i => {
    const c = contestants[i];
    const botId = i ? 'zoner' : 'brawler';
    return { human: !!c, key: c?.key, fighter: c?.fighter || DEMO_FIGHTERS[c ? (i ? 'trickster' : 'counter') : botId], bot: c ? null : botId, connected: false };
  });
  const fighters = () => slots.map(s => E.normalizeFighter(s.fighter));
  const publicInit = () => ({ fighters: fighters(), seed: fight.seed, status: fight.status, log: fight.log.map(b => ({ acts: b.acts, thoughts: b.thoughts })),
    slots: slots.map(s => ({ human: s.human, connected: s.connected })) });

  function send(res, type, value) {
    if (res.destroyed || res.writableEnded) { viewers.delete(res); return; }
    if (res.writableLength > 1024 * 1024) { viewers.delete(res); res.destroy(); return; }
    res.write(`event: ${type}\ndata: ${JSON.stringify(value)}\n\n`);
  }
  function broadcast(type, value) { for (const res of viewers) send(res, type, value); }

  function lobby(seed = randomBytes(4).toString('hex')) {
    fight?.controller.abort();
    fight = { seed, match: new E.Match(fighters(), seed), status: 'lobby', log: [], controller: new AbortController(), beat: null, waiters: [] };
    broadcast('init', publicInit());
    return state();
  }
  const current = f => !closed && f === fight && !f.controller.signal.aborted;
  async function wait(f, ms) {
    try { await delay(ms, undefined, { signal: f.controller.signal }); return current(f); }
    catch (e) { if (e.name !== 'AbortError') throw e; return false; }
  }
  function state() {
    return { status: fight.status, seed: fight.seed, round: fight.match.round, beat: fight.match.beat, roundWins: fight.match.roundWins,
      winner: fight.match.winner, beats: fight.log.length, slots: slots.map((s, i) => ({ name: s.fighter.name, human: s.human, connected: s.connected, bot: s.bot, submitted: !!fight.beat?.subs[i] })) };
  }

  // the host page only (behind the admin key): looks, health, connection details and the recent feed
  function hostState() {
    const m = fight.match, fs = fighters();
    return { ...state(), roundsToWin: E.ROUNDS_TO_WIN, maxHp: E.MAX_HP, maxEn: E.MAX_EN, beatsPerRound: E.BEATS_PER_ROUND, beatTimeout: beatTimeout / 1000,
      players: [0, 1].map(i => ({ hp: Math.round(m.p[i].hp), energy: m.p[i].en, fighter: fs[i], key: slots[i].human ? slots[i].key : null })),
      feed: fight.log.slice(-8).map((b, n, a) => ({ n: fight.log.length - a.length + n + 1, acts: b.acts.map(x => typeof x === 'string' ? x : x?.action ?? x?.id ?? ''), actsHe: b.acts.map(x => E.ACTIONS[typeof x === 'string' ? x : x?.action ?? x?.id]?.he || ''), thoughts: b.thoughts, t: b.t })) };
  }

  /* ---------- the beat loop ---------- */
  function openBeat(f) {
    let release, finish;
    const done = new Promise(r => { release = r; });
    const finished = new Promise(r => { finish = r; });
    f.beat = { subs: [null, null], done, release, finished, finish, results: null, opened: Date.now() };
    broadcast('pending', { submitted: [false, false] });
    // a contestant who already queued an action for this beat
    return f.beat;
  }
  function submit(f, i, action, thought) {
    const b = f.beat;
    if (!b || b.subs[i]) return null;
    b.subs[i] = { action, thought: String(thought || '').slice(0, 600) };
    broadcast('pending', { submitted: b.subs.map(Boolean) });
    if (b.subs[0] && b.subs[1]) b.release();
    return b;
  }
  async function runFight(f) {
    const bots = slots.map((s, i) => s.bot ? new MockBot(s.bot, `${f.seed}:${i}`) : null);
    while (current(f) && !f.match.over) {
      const b = openBeat(f);
      // wake contestants that were waiting for a beat to open
      f.waiters.splice(0).forEach(w => w());
      bots.forEach((bot, i) => {
        if (!bot) return;
        const dec = bot.decide(f.match.view(i));
        delay(bot.thinkingMs() * botSpeed, undefined, { signal: f.controller.signal }).then(() => submit(f, i, dec.action, dec.thought)).catch(() => {});
      });
      const timer = delay(beatTimeout, 'timeout', { signal: f.controller.signal }).catch(() => 'abort');
      const why = await Promise.race([b.done.then(() => 'ok'), timer]);
      if (!current(f)) return;
      if (why === 'timeout') [0, 1].forEach(i => { if (!b.subs[i]) b.subs[i] = { action: 'guard', thought: '(לא ענה בזמן — מתגונן אוטומטית)', late: true }; });
      const acts = b.subs.map(s => s.action), thoughts = b.subs.map(s => s.thought);
      const rec = f.match.resolve(acts);
      f.log.push({ acts: rec.acts, thoughts, t: Date.now() });
      broadcast('beat', { acts: rec.acts, thoughts });
      b.results = [0, 1].map(i => {
        const lines = [E.describeBeat(rec, i, f.match.fighters)];
        if (b.subs[i].late) lines.unshift('⚠ לא שלחת פעולה בזמן — בוצעה הגנה אוטומטית.');
        lines.push('', E.describeView(f.match.view(i)));
        return lines.join('\n');
      });
      if (f.match.over) { f.status = 'finished'; broadcast('status', { state: 'finished', winner: f.match.winner }); }
      if (!await wait(f, E.beatDurationMs(rec) * pace)) return;
      b.finish();
    }
  }
  function start() {
    if (fight.status === 'running') return state();
    if (fight.status !== 'lobby') throw problem(409, 'פתחו לובי חדש לפני קרב נוסף.');
    fight.status = 'running';
    broadcast('status', { state: 'running' });
    const f = fight;
    runFight(f).catch(e => logger.error('fight loop error:', e));
    return state();
  }

  /* ---------- contestant actions (MCP) ---------- */
  const RULES = E.RULES_TEXT + '\n\nכלים: get_state (מצב ובחירת אסטרטגיה), act (פעולה אחת לפעימה + thought בעברית שמוצג לקהל בשידור), set_fighter (לפני הקרב: לטעון את מראה הלוחם שלכם).';
  async function act(i, action, thought) {
    const f = fight;
    if (f.status === 'lobby') return 'הקרב עוד לא התחיל — המנחה יתחיל אותו בקרוב. קראו את החוקים ב־get_state ונסו שוב.\n\n' + RULES;
    if (f.status === 'finished' || f.match.over) return 'הקרב נגמר. ' + (f.match.winner === i ? 'ניצחתם!' : f.match.winner === -1 ? 'תיקו.' : 'הפסדתם.');
    if (!f.beat) await new Promise(r => f.waiters.push(r));
    const b = submit(f, i, action, thought);
    if (!b) return `כבר שלחתם פעולה לפעימה הזו — מחכים ליריב.\n\n${E.describeView(f.match.view(i))}`;
    await Promise.race([b.finished, new Promise(r => f.controller.signal.addEventListener('abort', r, { once: true }))]);
    if (!current(f)) return 'הקרב אופס על ידי המנחה. קראו get_state.';
    return b.results[i];
  }
  function getState(i) {
    const f = fight;
    const head = f.status === 'lobby' ? 'הקרב עוד לא התחיל.' : f.status === 'finished' ? 'הקרב נגמר.' : 'הקרב רץ — שלחו act.';
    return `${head}\n\n${RULES}\n\n${E.describeView(f.match.view(i))}`;
  }
  function setFighter(i, spec) {
    if (fight.status !== 'lobby') return 'אפשר להחליף מראה רק לפני שהקרב מתחיל.';
    const v = E.validateFighter(spec);
    if (!v.ok) return 'הלוחם לא עומד בחוקים:\n- ' + v.errors.join('\n- ');
    slots[i].fighter = E.normalizeFighter(spec);
    lobby(fight.seed);
    return `הלוחם "${slots[i].fighter.name}" נטען לזירה. בהצלחה!`;
  }

  function makeMcp(i) {
    const mcp = new McpServer({ name: 'mind-arena', version: '1.0.0' }, { instructions: RULES });
    const thought = z.string().min(1).max(600).describe('מה אתה חושב עכשיו — בעברית. מוצג לקהל בשידור החי');
    mcp.registerTool('get_state', { description: 'קבלו את חוקי הקרב והמצב הנוכחי (חיים, אנרגיה, מרחק, מה היריב עשה). לא צורך פעימה. Get rules + current state.', inputSchema: {} },
      async () => ({ content: [{ type: 'text', text: getState(i) }] }));
    mcp.registerTool('act', {
      description: 'שלחו פעולה אחת לפעימה הנוכחית. התשובה מגיעה אחרי ששני הלוחמים בחרו והפעימה הוצגה בזירה, וכוללת מה קרה ואת המצב החדש. Submit one action for this beat.\n' + E.ACTION_IDS.map(a => `${a}: ${E.ACTIONS[a].desc}`).join('\n'),
      inputSchema: { action: z.enum(E.ACTION_IDS), thought },
    }, async ({ action, thought: t }) => ({ content: [{ type: 'text', text: await act(i, action, t) }] }));
    mcp.registerTool('set_fighter', {
      description: `לפני הקרב: טענו את מראה הלוחם שלכם (JSON לפי חוקי הבנייה). Load your fighter look before the fight. Rules: name ≤24, colors {primary,secondary,glow} #RRGGBB, body {build:${E.LOOK.build.join('|')}, head:${E.LOOK.head.join('|')}, torso:${E.LOOK.torso.join('|')}, arms:${E.LOOK.arms.join('|')}, legs:${E.LOOK.legs.join('|')}}, pattern:${E.LOOK.pattern.join('|')}, accessories ≤${E.MAX_ACCESSORIES} of ${E.LOOK.accessories.join('|')}, stats {power,speed,toughness,reach} each ${E.STAT_MIN}-${E.STAT_MAX}, sum exactly ${E.STAT_BUDGET}.`,
      inputSchema: { fighter: z.record(z.string(), z.any()).describe('Fighter spec JSON (see builder.html)') },
    }, async ({ fighter }) => ({ content: [{ type: 'text', text: setFighter(i, fighter) }] }));
    return mcp;
  }

  /* ---------- HTTP ---------- */
  function admin(req, url) {
    if (!matches(req.headers['x-admin-key'] || bearer(req) || url.searchParams.get('admin'), adminKey)) throw problem(401, 'מפתח מנחה חסר או שגוי.');
  }
  async function file(req, res, filename) {
    const data = await fsp.readFile(filename);
    res.writeHead(200, { 'Content-Type': MIME[path.extname(filename).toLowerCase()] || 'application/octet-stream', 'Content-Length': data.length, 'Cache-Control': 'no-cache' });
    res.end(req.method === 'HEAD' ? undefined : data);
  }
  function safeJoin(base, rel) {
    const p = path.resolve(base, '.' + rel);
    const r = path.relative(base, p);
    if (r.startsWith('..') || path.isAbsolute(r) || rel.split('/').some(s => s.startsWith('.'))) throw problem(404, 'קובץ לא נמצא.');
    return p;
  }
  async function route(req, res) {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname === '/mcp') {
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, MCP-Protocol-Version, Mcp-Session-Id');
      if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }
      const key = bearer(req) || url.searchParams.get('key');
      const i = slots.findIndex(s => s.human && matches(key, s.key));
      if (i < 0) { res.setHeader('WWW-Authenticate', 'Bearer realm="mind-arena"'); throw problem(401, 'מפתח מתמודד חסר או שגוי.'); }
      if (req.method !== 'POST') return json(res, 405, { jsonrpc: '2.0', id: null, error: { code: -32000, message: 'Use POST (stateless MCP).' } });
      if (!slots[i].connected) { slots[i].connected = true; broadcast('init', publicInit()); }
      const parsed = await body(req);
      const mcp = makeMcp(i);
      const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
      res.once('close', () => mcp.close().catch(() => {}));
      await mcp.connect(transport);
      await transport.handleRequest(req, res, parsed);
      return;
    }
    if (url.pathname.startsWith('/api/host/')) {
      admin(req, url);
      const action = url.pathname.slice('/api/host/'.length);
      if (action === 'state' && req.method === 'GET') return json(res, 200, hostState());
      if (req.method !== 'POST') throw problem(405, 'נדרשת בקשת POST.');
      const data = await body(req);
      if (action === 'lobby') return json(res, 200, lobby(typeof data.seed === 'string' && data.seed ? data.seed.slice(0, 64) : undefined));
      if (action === 'start') return json(res, 200, start());
      throw problem(404, 'נתיב לא נמצא.');
    }
    if (url.pathname === '/api/validate' && req.method === 'POST') {
      const v = E.validateFighter(await body(req));
      return json(res, 200, v);
    }
    if (!['GET', 'HEAD'].includes(req.method)) throw problem(405, 'שיטה לא נתמכת.');
    if (url.pathname === '/api/events') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
      res.flushHeaders(); viewers.add(res);
      res.once('close', () => viewers.delete(res));
      send(res, 'init', publicInit());
      if (fight.status === 'running') send(res, 'status', { state: 'running' });
      return;
    }
    if (url.pathname === '/api/state') return json(res, 200, state());
    if (url.pathname === '/host') { admin(req, url); return file(req, res, path.join(__dirname, 'host.html')); }
    let p;
    try { p = decodeURIComponent(url.pathname); } catch (_) { throw problem(400, 'כתובת לא תקינה.'); }
    if (p.includes('\0') || p.includes('\\')) throw problem(404, 'קובץ לא נמצא.');
    if (p.startsWith('/vendor/three/')) return file(req, res, safeJoin(THREE_DIR, p.slice('/vendor/three'.length)));
    return file(req, res, safeJoin(PUBLIC, p === '/' ? '/index.html' : p));
  }
  const server = http.createServer((req, res) => {
    route(req, res).catch(error => {
      const code = error.status || (['ENOENT', 'EISDIR', 'ENOTDIR'].includes(error.code) ? 404 : 500);
      if (code === 500) logger.error('HTTP error:', error.message);
      if (res.headersSent) { res.destroy(); return; }
      json(res, code, { error: code === 500 ? 'שגיאה פנימית.' : code === 404 ? 'לא נמצא.' : error.message });
    });
  });
  server.on('connection', s => { connections.add(s); s.once('close', () => connections.delete(s)); });
  lobby(options.seed || env.SEED || undefined);

  async function listen(port = env.PORT === undefined ? 3100 : Number(env.PORT), host = '0.0.0.0') {
    await new Promise((resolve, reject) => { server.once('error', reject); server.listen(port, host, () => { server.removeListener('error', reject); resolve(); }); });
    heartbeat = setInterval(() => { for (const r of viewers) r.write(': hb\n\n'); }, 15000); heartbeat.unref();
    if (env.AUTO_START === '1') start();
    return server.address();
  }
  function close() {
    if (closePromise) return closePromise;
    closed = true; fight.controller.abort(); clearInterval(heartbeat);
    for (const r of viewers) r.end(); viewers.clear();
    closePromise = new Promise(resolve => { server.listening ? server.close(resolve) : resolve(); for (const s of connections) s.destroy(); });
    return closePromise;
  }
  function banner() {
    const base = `http://localhost:${server.address().port}`;
    logger.log(`\nזירת הבינה — Mind Arena\nצפייה חיה:  ${base}/?mode=live\nהדגמה:      ${base}/?mode=demo\nבניית לוחם: ${base}/builder.html\nמנחה:       ${base}/host?admin=${encodeURIComponent(adminKey)}\nMCP:        ${base}/mcp`);
    slots.forEach((s, i) => logger.log(`פינה ${i + 1}: ${s.fighter.name} — ${s.human ? `סוכן (Authorization: Bearer ${s.key})` : `בוט (${s.bot})`}`));
    logger.log(`BEAT_TIMEOUT=${beatTimeout / 1000}s  PACE=${pace}\n`);
  }
  return { server, listen, close, banner, start, lobby, state, adminKey };
}

if (require.main === module) {
  const app = createArenaServer();
  app.listen().then(() => app.banner()).catch(e => { console.error('Could not start:', e.message); process.exitCode = 1; });
  const stop = () => app.close();
  process.once('SIGINT', stop); process.once('SIGTERM', stop);
}
module.exports = { createArenaServer };
