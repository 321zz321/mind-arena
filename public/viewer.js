/* =====================================================================
   זירת הבינה — viewer: plays a fight (demo bots or live from the server)
   ===================================================================== */
import * as THREE from 'three';
import { buildFighter } from './fighter.js';
import { createArena } from './arena.js';

const E = window.ArenaEngine, MK = window.ArenaMock;
const $ = id => document.getElementById(id);
const params = new URLSearchParams(location.search);
const MODE = params.get('mode') === 'live' ? 'live' : 'demo';
let SPEED = Math.max(0.25, Math.min(4, Number(params.get('speed')) || 1));
const HE = Object.fromEntries(E.ACTION_IDS.map(a => [a, E.ACTIONS[a].he]));

/* ------------------------- game clock + scheduler ------------------------- */
let timeScale = 1, gameTime = 0;
const jobs = [];
function at(ms, fn) { jobs.push({ t: gameTime + ms / 1000, fn }); }
function sleep(ms) { return new Promise(r => at(ms, r)); }
function slowmo(scale, ms) { timeScale = scale; setTimeout(() => { timeScale = 1; }, ms); }

/* ------------------------------ UI helpers ------------------------------ */
function announce(text, small = false) {
  const el = $('announce').firstElementChild;
  el.textContent = text; el.className = ''; void el.offsetWidth; el.className = 'show' + (small ? ' small' : '');
}
function ticker(text) { $('ticker').innerHTML = ''; const s = document.createElement('span'); s.className = 'new'; s.textContent = text; $('ticker').appendChild(s); }
const disp = { hp: [100, 100], en: [0, 0] };
function setHp(i, hp) {
  disp.hp[i] = hp;
  $('hp' + i).style.width = hp + '%'; $('hp' + i).classList.toggle('low', hp < 30);
  setTimeout(() => { $('hpg' + i).style.width = hp + '%'; }, 50);
  $('hpn' + i).textContent = Math.ceil(hp);
}
function setEn(i, en) { $('en' + i).style.width = en + '%'; $('en' + i).parentElement.classList.toggle('full', en >= 100); }
function setPips(wins) {
  [0, 1].forEach(i => { $('pips' + i).innerHTML = Array.from({ length: E.ROUNDS_TO_WIN }, (_, k) => `<span class="${k < wins[i] ? 'won' : ''}"></span>`).join(''); });
}
function setThought(i, text, action) {
  const el = $('thought' + i); el.textContent = '';
  const full = text || '…'; let k = 0;
  const step = () => { if (k <= full.length) { el.textContent = full.slice(0, k); k += 2; setTimeout(step, 14); } };
  step();
  const chip = $('chip' + i);
  if (action) { chip.innerHTML = `${HE[action]} <code>${action}</code>`; chip.classList.add('on'); }
  else chip.classList.remove('on');
}
function thinking(i, on) { $('think' + i).classList.toggle('on', !!on); }

/* ------------------------------ commentary ------------------------------ */
function commentary(rec, F) {
  const n = i => F[i].name;
  if (rec.end) {
    const e = rec.end;
    if (e.reason === 'ringout') return `${n(1 - e.winner)} עף לבריכה! ${n(e.winner)} לוקח את הסיבוב`;
    if (e.reason === 'ko') return `נוקאאוט! ${n(e.winner)} מפיל את ${n(1 - e.winner)}`;
    if (e.reason === 'time') return e.winner < 0 ? 'הזמן נגמר — תיקו מושלם' : `הזמן נגמר. ${n(e.winner)} מוביל בחיים ולוקח את הסיבוב`;
    return 'שניהם נופלים יחד!';
  }
  const h = rec.hits.filter(x => x.by >= 0);
  const surge = h.find(x => x.action === 'surge');
  if (surge) return surge.blocked ? `${n(1 - surge.by)} עוצר את מכת־העל בהגנה!` : `${F[surge.by].signature}! מכת־העל של ${n(surge.by)} מתפוצצת`;
  if (rec.hits.some(x => x.action === 'clinch')) return 'שתי תפיסות מתנגשות — שניהם נהדפים';
  if (h.length === 2) return `חילופי מהלומות! ${HE[h[0].action]} מול ${HE[h[1].action]}`;
  if (h.length === 1) {
    const x = h[0], v = 1 - x.by;
    if (x.armorTank) return `השריון של ${n(x.by)} בולע את המכה וממשיך`;
    if (x.blocked) return `${n(v)} חוסם את ה${HE[x.action]}`;
    if (rec.interrupted[v]) return `${n(x.by)} מקדים — ה${HE[rec.acts[v]]} של ${n(v)} נקטעת`;
    if (x.action === 'grab') return `${n(x.by)} תופס וזורק את ${n(v)} לכיוון המים`;
    if (x.action === 'sweep' && rec.acts[v] === 'guard') return `${n(x.by)} הולך נמוך מתחת להגנה`;
    if (x.action === 'heavy') return `מכה כבדה נכנסת! ${x.dmg} נזק ל${n(v)}`;
    if (x.action === 'pulse') return `גל האנרגיה של ${n(x.by)} פוגע`;
    return `${n(x.by)} פוגע ב${HE[x.action]}`;
  }
  const ev = [0, 1].find(i => rec.acts[i] === 'evade' && !rec.evadeFailed[i] && rec.whiff[1 - i]);
  if (ev !== undefined) return `${n(ev)} מתחמק ברגע האחרון`;
  const wh = [0, 1].find(i => rec.whiff[i]);
  if (wh !== undefined) return `${n(wh)} מחטיא — ${HE[rec.acts[wh]]} באוויר`;
  if (rec.acts[0] === 'guard' && rec.acts[1] === 'guard') return 'שניהם מחכים. מי ימצמץ ראשון?';
  if (rec.acts.includes('advance')) return 'המרחק נסגר…';
  return 'מתמרנים על הבמה';
}

/* ------------------------------ setup ------------------------------ */
let arena, F = [], match, figs = [], excite = 0, onMatchEnd = null;

function introCards(fs) {
  const statHe = { power: 'כוח', speed: 'מהירות', toughness: 'עמידות', reach: 'טווח' };
  fs.forEach((f, i) => {
    $('iname' + i).textContent = f.name; $('imotto' + i).textContent = f.motto || '';
    $('istats' + i).innerHTML = E.STAT_KEYS.map(k => `<div><span>${statHe[k]}</span><span class="pts">${[1, 2, 3, 4, 5].map(n => `<i class="${n <= f.stats[k] ? 'on' : ''}"></i>`).join('')}</span></div>`).join('');
    $('name' + i).textContent = f.name; $('motto' + i).textContent = f.motto || '';
    $('mlabel' + i).textContent = `מה עובר ל${f.name} בראש`;
  });
  document.documentElement.style.setProperty('--c0', fs[0].colors.glow);
  document.documentElement.style.setProperty('--c1', fs[1].colors.glow);
}

function setupFight(fighters) {
  F = fighters.map(f => E.normalizeFighter(f));
  match = new E.Match(F, 1);
  introCards(F);
  if (!arena) {
    arena = createArena($('stage'), F);
    let last = performance.now();
    const loop = (now) => {
      const real = Math.min(0.05, (now - last) / 1000); last = now;
      const dt = real * timeScale; gameTime += dt;
      for (let k = jobs.length - 1; k >= 0; k--) if (jobs[k].t <= gameTime) { const j = jobs.splice(k, 1)[0]; j.fn(); }
      figs.forEach(f => f.update(dt));
      excite *= Math.exp(-real * 1.5);
      if (figs.length) arena.update(dt, figs[0], figs[1], excite);
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }
  figs.forEach(f => arena.scene.remove(f.root));
  figs = F.map((f, i) => { const g = buildFighter(f); g.facing = i ? -1 : 1; arena.add(g.root); return g; });
  resetRound(true);
  setPips([0, 0]);
}

function resetRound(instant) {
  figs.forEach((f, i) => {
    f.alive = true; f.idle = true; f.targetX = (i ? 1 : -1) * E.START_X; f.targetY = 0; f.y = 0; f.xSpeed = 6;
    if (instant) f.x = f.targetX;
    f.pose('idle', 6);
  });
  [0, 1].forEach(i => { setHp(i, 100); setEn(i, 0); });
  $('round').textContent = `סיבוב ${match.round}`; $('beat').textContent = '0';
}

/* ------------------------------ one beat ------------------------------ */
const WIND = { jab: 'jabWind', heavy: 'heavyWind', sweep: 'sweepWind', grab: 'guard', pulse: 'pulseWind', surge: 'surgeWind', guard: 'guard', evade: 'hop' };
const STRIKE = { jab: 'jabHit', heavy: 'heavyHit', sweep: 'sweepHit', grab: 'grabReach', pulse: 'pulseHit', surge: 'surgeHit' };
const CONTACT = { jab: 380, sweep: 470, grab: 470, pulse: 560, surge: 520, heavy: 640 };

async function playBeat(rec, thoughts) {
  const S = 1 / SPEED, a = rec.acts;
  $('beat').textContent = rec.beat; $('round').textContent = `סיבוב ${rec.round}`;
  [0, 1].forEach(i => { setThought(i, thoughts?.[i], a[i]); thinking(i, false); });
  const hp = rec.before.map(p => p.hp);

  // ---- windup + movement ----
  figs.forEach((f, i) => {
    f.idle = false;
    f.pose(WIND[a[i]] || 'idle', a[i] === 'heavy' || a[i] === 'surge' ? 7 : 12);
    f.xSpeed = a[i] === 'evade' ? 9 : 7;
    f.targetX = rec.mid[i];
    if (a[i] === 'advance' || a[i] === 'retreat') { f.pose('stepA', 14); at(170 * S, () => f.pose('stepB', 14)); at(340 * S, () => f.pose('idleB', 10)); }
    if (a[i] === 'evade') at(330 * S, () => f.pose(rec.evadeFailed[i] ? 'hurt' : 'idle', 10));
    if (a[i] === 'surge') { arena.particles.burst(new THREE.Vector3(f.targetX, 1.2, 0), F[i].colors.glow, 120, 3, -1, 1.0); arena.flashWater(F[i].colors.glow, 0.5); }
  });

  // ---- strikes ----
  [0, 1].forEach(i => {
    if (!STRIKE[a[i]]) return;
    const t = (CONTACT[a[i]] - 110) * S;
    at(t, () => {
      if (rec.interrupted[i] && !rec.hits.some(h => h.by === i)) return;
      figs[i].pose(STRIKE[a[i]], 22);
      if (a[i] === 'pulse') {
        const from = figs[i].handWorld('L');
        const evaded = rec.acts[1 - i] === 'evade' && !rec.evadeFailed[1 - i];
        const to = new THREE.Vector3(rec.mid[1 - i] + (evaded ? -figs[i].facing * -3 : 0), evaded ? 0.6 : 1.3, 0);
        arena.projectile(from, to, F[i].colors.glow, 150 * S, () => {});
      }
    });
  });
  // contacts in landing order
  const landed = rec.hits.filter(h => h.by >= 0);
  landed.forEach((h, k) => {
    const v = 1 - h.by;
    const t = (landed.length === 2 && k === 1 && !h.armorTank ? Math.max(CONTACT[h.action], CONTACT[landed[0].action] + 40) : CONTACT[h.action]) * S;
    at(t, () => {
      hp[v] = Math.max(0, hp[v] - h.dmg); setHp(v, hp[v]);
      const victim = figs[v], att = figs[h.by];
      const lowHit = h.action === 'sweep' || h.action === 'grab';
      if (h.blocked) victim.pose('block', 20);
      else if (h.action === 'grab') { att.pose('grabThrow', 14); victim.pose('hurtLow', 14); victim.targetY = 0; }
      else victim.pose(lowHit ? 'hurtLow' : 'hurt', 22);
      const p = victim.chestWorld(); p.x -= victim.facing * 0.15;
      if (lowHit && h.action === 'sweep') p.y = 0.45;
      const big = h.action === 'heavy' || h.action === 'surge';
      const col = h.blocked ? '#9fd8ff' : F[h.by].colors.glow;
      arena.particles.burst(p, col, h.blocked ? 40 : big ? 160 : 70, big ? 7 : 4.5, 6, big ? 0.9 : 0.6, [1, 1, 0.7], new THREE.Vector3(att.facing, 0.2, 0));
      arena.particles.burst(p, '#ffffff', big ? 40 : 15, 2.5, 0, 0.25);
      arena.shake(h.blocked ? 0.25 : big ? 1.4 : 0.6);
      if (big && !h.blocked) { slowmo(0.35, 260); arena.flashWater(F[h.by].colors.glow, 0.6); }
      excite = Math.min(1, excite + (big ? 0.7 : 0.3));
      victim.xSpeed = big ? 5 : 8;
      // knockback: final position after the last hit; intermediate shove otherwise
      victim.targetX = k === landed.length - 1 ? rec.after[v].x : victim.targetX - victim.facing * h.push;
      if (h.by >= 0 && k === landed.length - 1) att.targetX = rec.after[h.by].x;
    });
  });
  if (rec.hits.some(h => h.action === 'clinch')) at(470 * S, () => { figs.forEach((f, i) => { f.pose('grabReach', 18); f.targetX = rec.after[i].x; }); arena.shake(0.4); });
  at(700 * S, () => [0, 1].forEach(i => setEn(i, rec.after[i].en)));

  // ---- recover ----
  const endT = 1050 * S;
  at(endT, () => figs.forEach((f, i) => {
    if (rec.ringOut[i] || rec.ko[i]) return;
    f.targetX = rec.after[i].x; f.idle = true; f.pose(a[i] === 'guard' ? 'guard' : 'idle', 8);
  }));

  // ---- ring out / KO ----
  [0, 1].forEach(i => {
    const lastHit = landed.length ? CONTACT[landed[landed.length - 1].action] : 600;
    if (rec.ringOut[i]) {
      const f = figs[i];
      at((lastHit + 60) * S, () => {
        f.alive = false; f.idle = false; f.xSpeed = 3.5; f.targetX = Math.sign(rec.after[i].x) * (E.EDGE + 1.6); f.pose('fall', 5);
        announce('לבריכה!'); slowmo(0.4, 700);
      });
      at((lastHit + 520) * S, () => { f.ySpeed = 3; f.targetY = -2.6; });
      at((lastHit + 820) * S, () => {
        const p = new THREE.Vector3(Math.sign(rec.after[i].x) * (E.EDGE + 1.6), -0.9, 0);
        arena.particles.burst(p, '#bdf3ff', 380, 9, 14, 1.4, [0.7, 1.6, 0.7]);
        arena.particles.burst(p, '#ffffff', 120, 5, 10, 1.0, [1, 1.4, 1]);
        arena.flashWater('#4fd9ff', 1.2); arena.shake(1.2); excite = 1;
      });
    } else if (rec.ko[i]) {
      at((lastHit + 40) * S, () => { const f = figs[i]; f.alive = false; f.idle = false; f.pose('ko', 6); announce('נוקאאוט!'); slowmo(0.3, 900); excite = 1; });
    }
  });

  ticker(commentary(rec, F));
  if (rec.end) await playRoundEnd(rec, S);
  else await sleep(E.BEAT_MS * S);
}

async function playRoundEnd(rec, S) {
  await sleep(1300 * S);
  const e = rec.end;
  if (e.winner >= 0) { figs[e.winner].idle = false; figs[e.winner].pose('win', 6); if (!rec.ringOut[1 - e.winner] && !rec.ko[1 - e.winner]) figs[1 - e.winner].pose('sad', 5); }
  setPips(e.roundWins);
  if (e.matchWinner !== undefined) {
    announce(e.matchWinner < 0 ? 'תיקו!' : `${F[e.matchWinner].name} מנצח!`, true);
    arena.drawScreen(e.matchWinner < 0 ? 'תיקו' : F[e.matchWinner].name, 'מנצח הקרב');
    excite = 1;
    await sleep(2600 * S);
    showResults(e);
    return;
  }
  const why = { ko: 'נוקאאוט', ringout: 'נפילה לבריכה', time: 'הזמן נגמר', double: 'הפסד כפול' }[e.reason];
  announce(e.winner < 0 ? 'תיקו בסיבוב' : `${F[e.winner].name} לוקח את הסיבוב`, true);
  ticker(`${why} · מצב הסיבובים ${e.roundWins[0]}–${e.roundWins[1]}`);
  await sleep(2000 * S);
  resetRound(false);
  announce(`סיבוב ${match.round}`);
  await sleep(1200 * S);
  announce('קרב!');
  await sleep(600 * S);
}

function showResults(e) {
  const w = e.matchWinner;
  $('rtitle').textContent = w < 0 ? 'תיקו!' : `${F[w].name} מנצח!`;
  $('rsub').textContent = w < 0 ? 'אף לוחם לא הכריע' : (F[w].motto || '') + (e.tiebreak ? ' · הוכרע לפי נזק כולל' : '');
  const why = { ko: 'נוקאאוט', ringout: 'לבריכה', time: 'זמן', double: 'כפול' };
  $('rrounds').innerHTML = match.rounds.map(r => `<span>סיבוב ${r.round}: ${r.winner < 0 ? 'תיקו' : F[r.winner].name} · ${why[r.reason]}</span>`).join('');
  $('results').hidden = false;
  onMatchEnd && onMatchEnd();
}

async function intro() {
  $('intro').hidden = false;
  arena.setCamera('side', { override: t => ({ focus: new THREE.Vector3(0, 1.4, 0), pos: new THREE.Vector3(Math.sin(t * 0.25) * 9, 3.2, Math.cos(t * 0.25) * 9) }) });
  await sleep(3400 / SPEED);
  $('intro').hidden = true;
  arena.setCamera('side', { override: null });
  announce(`סיבוב ${match.round}`);
  await sleep(1100 / SPEED);
  announce('קרב!');
  await sleep(700 / SPEED);
}

/* ------------------------------ demo mode ------------------------------ */
function pickDemoFighters() {
  const ids = Object.keys(MK.DEMO_FIGHTERS);
  const seed = params.get('seed') || String(Math.floor(Math.random() * 1e6));
  const R = MK.mulberry32(MK.hashSeed(seed));
  let a = params.get('a'), b = params.get('b');
  let mine = null;
  try { mine = JSON.parse(localStorage.getItem('arena.myFighter') || 'null'); } catch (_) { /* private mode */ }
  const get = id => id === 'mine' && mine && E.validateFighter(mine).ok ? mine : MK.DEMO_FIGHTERS[id];
  if (!MK.DEMO_FIGHTERS[a] && a !== 'mine') a = ids[Math.floor(R() * ids.length)];
  if ((!MK.DEMO_FIGHTERS[b] && b !== 'mine') || b === a) b = ids.filter(x => x !== a)[Math.floor(R() * (ids.length - 1))];
  const fA = get(a) || MK.DEMO_FIGHTERS.brawler, fB = get(b) || MK.DEMO_FIGHTERS.zoner;
  const pers = id => MK.DEMO_FIGHTERS[id] ? id : 'counter';
  return { fighters: [fA, fB], pers: [pers(a), pers(b)], seed };
}

async function runDemo() {
  $('mode').textContent = 'קרב הדגמה · סוכנים מדומים';
  const { fighters, pers, seed } = pickDemoFighters();
  setupFight(fighters);
  $('loading').hidden = true;
  const bots = [new MK.MockBot(pers[0], seed), new MK.MockBot(pers[1], seed + ':b')];
  await intro();
  while (!match.over) {
    [0, 1].forEach(i => thinking(i, true));
    await sleep(Math.max(bots[0].thinkingMs(), bots[1].thinkingMs()) * 0.6 / SPEED);
    const dec = [0, 1].map(i => bots[i].decide(match.view(i)));
    const rec = match.resolve(dec.map(d => d.action));
    await playBeat(rec, dec.map(d => d.thought));
  }
  window.__fightDone = true;
}

/* ------------------------------ live mode ------------------------------ */
function runLive() {
  $('mode').textContent = 'שידור חי · סוכנים אמיתיים';
  const queue = []; let busy = false, started = false, fightersKey = '';
  async function pump() {
    if (busy) return; busy = true;
    while (queue.length) {
      const item = queue.shift();
      if (item.type === 'intro') { await intro(); continue; }
      const rec = match.resolve(item.acts);
      SPEED = queue.length > 3 ? 3 : Number(params.get('speed')) || 1;
      await playBeat(rec, item.thoughts);
    }
    busy = false;
  }
  const es = new EventSource('api/events');
  es.addEventListener('init', ev => {
    const d = JSON.parse(ev.data);
    const key = JSON.stringify(d.fighters);
    if (key !== fightersKey || d.log.length < match?.totalBeats || !match) {
      fightersKey = key; queue.length = 0; $('results').hidden = true;
      setupFight(d.fighters);
      d.log.forEach(b => { const rec = match.resolve(b.acts); if (rec.end) setPips(rec.end.roundWins); });
      if (d.log.length) {
        const last = d.log[d.log.length - 1];
        [0, 1].forEach(i => { setThought(i, last.thoughts[i], last.acts[i]); setHp(i, match.p[i].hp); setEn(i, match.p[i].en); });
        $('round').textContent = `סיבוב ${match.round}`; $('beat').textContent = match.beat;
      }
      started = d.status !== 'lobby';
      if (d.status === 'lobby') { announce('ממתינים למנחה', true); ticker(`${F[0].name} נגד ${F[1].name} — הקרב יתחיל בקרוב`); }
    }
    $('loading').hidden = true;
  });
  es.addEventListener('status', ev => {
    const d = JSON.parse(ev.data);
    if (d.state === 'running' && !started) { started = true; queue.push({ type: 'intro' }); pump(); }
  });
  es.addEventListener('pending', ev => { const d = JSON.parse(ev.data); [0, 1].forEach(i => thinking(i, !d.submitted[i])); });
  es.addEventListener('beat', ev => { queue.push(JSON.parse(ev.data)); pump(); });
  es.onerror = () => ticker('החיבור לשרת נקטע — מנסים שוב…');
}

$('again').addEventListener('click', () => {
  if (MODE === 'demo') { const p = new URLSearchParams(location.search); p.delete('seed'); location.search = p.toString(); }
  else $('results').hidden = true;
});

try { if (MODE === 'live') runLive(); else runDemo(); }
catch (err) { $('loading-msg').textContent = 'שגיאה בטעינה: ' + err.message; console.error(err); }
window.__arena = { get match() { return match; } };
