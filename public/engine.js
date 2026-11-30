/* =====================================================================
   משחקי הבינה · זירת הבינה — fight engine (shared by browser + server)
   Pure, deterministic logic. No graphics, no timers, no Math.random.
   Same fighters + same list of beats  =>  same fight, everywhere.

   A fight is a series of BEATS. In every beat both agents choose one
   action at the same time (simultaneous, hidden). The engine resolves
   the two actions together: movement first, then strikes in order of
   speed. Three beats ≈ one exchange of a fighting game.
   ===================================================================== */
(function (root) {
'use strict';

/* ------------------------------ rules ------------------------------ */
const EDGE = 8;                 // platform spans x in [-EDGE, EDGE]; past it = into the pool
const START_X = 3;              // fighters start at -3 / +3
const MIN_GAP = 1.2;            // bodies can't overlap
const MAX_HP = 100;
const MAX_EN = 100;
const EN_PER_BEAT = 5;
const BEATS_PER_ROUND = 30;
const ROUNDS_TO_WIN = 2;
const MAX_ROUNDS = 3;
const STAT_KEYS = ['power', 'speed', 'toughness', 'reach'];
const STAT_BUDGET = 12, STAT_MIN = 1, STAT_MAX = 5;

// speed: lower = faster (lands first). range: max distance to connect.
const ACTIONS = {
  advance: { kind: 'move',   he: 'התקדמות',   desc: 'צעד קדימה אל היריב' },
  retreat: { kind: 'move',   he: 'נסיגה',      desc: 'צעד אחורה (לא ניתן ליפול מהזירה בכוונה)' },
  guard:   { kind: 'guard',  he: 'הגנה',       desc: 'חוסם מכות גבוהות (jab, heavy, pulse, surge). לא חוסם sweep או grab. חסימה ממלאת אנרגיה' },
  evade:   { kind: 'evade',  he: 'התחמקות',    desc: 'קפיצה אחורה ארוכה. מתחמקת מ־pulse תמיד, וממכות שלא מגיעות אחרי הקפיצה. לא עובדת כשהגב לקצה' },
  jab:     { kind: 'strike', he: 'מכה מהירה',  speed: 1, range: 1.9, dmg: 6,  push: 0.3, high: true,  gain: 6,  desc: 'מהירה וחלשה. מקדימה כל מכה אחרת ושוברת grab ו־sweep' },
  heavy:   { kind: 'strike', he: 'מכה כבדה',   speed: 3, range: 2.4, dmg: 15, push: 1.3, high: true,  gain: 10, armor: true, desc: 'איטית וחזקה, טווח ארוך. שריון: סופגת jab וממשיכה. נחסמת ב־guard (נזק שאריתי)' },
  sweep:   { kind: 'strike', he: 'טאטוא',      speed: 2, range: 2.0, dmg: 9,  push: 0.6, high: false, gain: 8,  desc: 'בעיטה נמוכה. עוברת את ה־guard ומקדימה heavy' },
  grab:    { kind: 'grab',   he: 'תפיסה',      speed: 2, range: 1.4, dmg: 12, push: 1.9, high: false, gain: 8,  desc: 'טווח קצר מאוד. שוברת guard ותופסת גם מי שמתחמק בלי מקום. כל מכה שפוגעת בך קודם מבטלת אותה' },
  pulse:   { kind: 'strike', he: 'גל אנרגיה',  speed: 2, range: 99,  dmg: 9,  push: 0.6, high: true,  gain: 0,  cost: 25, projectile: true, desc: 'מכה מרחוק בכל טווח. עולה 25 אנרגיה. נחסמת ב־guard, evade מדלג מעליה' },
  surge:   { kind: 'strike', he: 'מכת־על',     speed: 2, range: 2.3, dmg: 26, push: 2.6, high: true,  gain: 0,  cost: 100, armor: true, desc: 'המכה החתימתית. עולה 100 אנרגיה. שריון, נזק ענק, הדיפה חזקה. נחסמת חלקית ב־guard' },
};
const ACTION_IDS = Object.keys(ACTIONS);

/* --------------------------- fighter spec --------------------------- */
const LOOK = {
  build: ['slim', 'standard', 'heavy'],
  head: ['orb', 'visor', 'box', 'horned', 'crest', 'mask'],
  torso: ['plated', 'core', 'ribbed', 'hooded'],
  arms: ['fists', 'gauntlets', 'blades', 'claws'],
  legs: ['jointed', 'pillars', 'springs'],
  pattern: ['solid', 'stripes', 'panels', 'circuit'],
  accessories: ['cape', 'antenna', 'shoulder_spikes', 'halo', 'scarf', 'thrusters', 'tail', 'crown'],
};
const MAX_ACCESSORIES = 2;
const HEX = /^#[0-9a-f]{6}$/i;

function validateFighter(f) {
  const errors = [];
  if (!f || typeof f !== 'object' || Array.isArray(f)) return { ok: false, errors: ['הלוחם חייב להיות אובייקט JSON'] };
  const str = (v, max) => typeof v === 'string' && v.trim().length > 0 && v.length <= max;
  if (!str(f.name, 24)) errors.push('name: שם 1–24 תווים');
  if (f.motto !== undefined && !(typeof f.motto === 'string' && f.motto.length <= 60)) errors.push('motto: עד 60 תווים');
  if (f.signature !== undefined && !(typeof f.signature === 'string' && f.signature.length <= 24)) errors.push('signature: שם מכת־העל עד 24 תווים');
  const c = f.colors || {};
  for (const k of ['primary', 'secondary', 'glow']) if (!HEX.test(c[k] || '')) errors.push(`colors.${k}: צבע בפורמט #RRGGBB`);
  const b = f.body || {};
  for (const k of ['build', 'head', 'torso', 'arms', 'legs']) if (!LOOK[k].includes(b[k])) errors.push(`body.${k}: אחד מ־${LOOK[k].join(' / ')}`);
  if (!LOOK.pattern.includes(f.pattern)) errors.push(`pattern: אחד מ־${LOOK.pattern.join(' / ')}`);
  const acc = f.accessories === undefined ? [] : f.accessories;
  if (!Array.isArray(acc) || acc.length > MAX_ACCESSORIES || new Set(acc).size !== acc.length || acc.some(a => !LOOK.accessories.includes(a)))
    errors.push(`accessories: עד ${MAX_ACCESSORIES} שונים מתוך ${LOOK.accessories.join(' / ')}`);
  const s = f.stats || {};
  let total = 0;
  for (const k of STAT_KEYS) {
    if (!Number.isInteger(s[k]) || s[k] < STAT_MIN || s[k] > STAT_MAX) errors.push(`stats.${k}: מספר שלם ${STAT_MIN}–${STAT_MAX}`);
    else total += s[k];
  }
  if (!errors.some(e => e.startsWith('stats')) && total !== STAT_BUDGET) errors.push(`stats: סכום הנקודות חייב להיות בדיוק ${STAT_BUDGET} (כרגע ${total})`);
  return { ok: errors.length === 0, errors };
}

function normalizeFighter(f) {
  return {
    name: f.name.trim(), motto: (f.motto || '').trim(), signature: (f.signature || 'מכת־על').trim(),
    colors: { primary: f.colors.primary, secondary: f.colors.secondary, glow: f.colors.glow },
    body: { build: f.body.build, head: f.body.head, torso: f.body.torso, arms: f.body.arms, legs: f.body.legs },
    pattern: f.pattern, accessories: (f.accessories || []).slice(),
    stats: { power: f.stats.power, speed: f.stats.speed, toughness: f.stats.toughness, reach: f.stats.reach },
  };
}

// Stat effects — modest on purpose: strategy should matter more than the build.
function derived(stats) {
  return {
    dmgOut: 0.8 + 0.1 * stats.power,            // 0.9 … 1.3
    dmgIn: 1.15 - 0.075 * stats.toughness,      // 1.075 … 0.775
    step: 0.85 + 0.15 * stats.speed,            // 1.0 … 1.6
    reach: 0.12 * (stats.reach - 3),            // -0.24 … +0.24
    quick: stats.speed,                          // breaks speed ties
  };
}

/* ------------------------------ match ------------------------------ */
const r1 = n => Math.round(n * 10) / 10;

class Match {
  constructor(fighters, seed = 1) {
    if (!Array.isArray(fighters) || fighters.length !== 2) throw new Error('Match needs exactly 2 fighters');
    this.fighters = fighters.map((f, i) => {
      const v = validateFighter(f);
      if (!v.ok) throw new Error(`Fighter ${i + 1} invalid: ${v.errors.join('; ')}`);
      return normalizeFighter(f);
    });
    this.seed = seed;
    this.d = this.fighters.map(f => derived(f.stats));
    this.round = 1;
    this.beat = 0;                 // beats played in this round
    this.totalBeats = 0;
    this.roundWins = [0, 0];
    this.roundsPlayed = 0;
    this.damageDealt = [0, 0];
    this.history = [[], []];       // actions this round
    this.over = false;
    this.winner = null;            // 0 / 1 / -1 (draw)
    this.lastBeat = null;
    this.rounds = [];
    this._resetRound();
  }
  _resetRound() {
    this.p = [
      { x: -START_X, hp: MAX_HP, en: 0 },
      { x: START_X, hp: MAX_HP, en: 0 },
    ];
    this.beat = 0;
    this.history = [[], []];
  }
  dist() { return this.p[1].x - this.p[0].x; }
  // direction "forward" for player i (towards the other)
  fwd(i) { return i === 0 ? 1 : -1; }
  backRoom(i) { return i === 0 ? this.p[0].x + EDGE : EDGE - this.p[1].x; }

  legalActions(i) {
    return ACTION_IDS.filter(a => !ACTIONS[a].cost || this.p[i].en >= ACTIONS[a].cost);
  }

  /** Snapshot for agent i (what it can see). */
  view(i) {
    const me = this.p[i], op = this.p[1 - i];
    return {
      round: this.round, beat: this.beat + 1, beatsPerRound: BEATS_PER_ROUND,
      roundWins: { me: this.roundWins[i], opponent: this.roundWins[1 - i] }, roundsToWin: ROUNDS_TO_WIN,
      me: { name: this.fighters[i].name, hp: r1(me.hp), energy: me.en, stats: this.fighters[i].stats, edgeBehind: r1(this.backRoom(i)) },
      opponent: { name: this.fighters[1 - i].name, hp: r1(op.hp), energy: op.en, stats: this.fighters[1 - i].stats, edgeBehind: r1(this.backRoom(1 - i)) },
      distance: r1(this.dist()),
      inRange: Object.fromEntries(['jab', 'heavy', 'sweep', 'grab', 'surge'].map(a => [a, this.dist() <= ACTIONS[a].range + this.d[i].reach])),
      opponentRecent: this.history[1 - i].slice(-6),
      legal: this.legalActions(i),
      over: this.over,
    };
  }

  get state() {
    return {
      round: this.round, beat: this.beat, roundWins: this.roundWins.slice(), over: this.over, winner: this.winner,
      players: this.p.map(q => ({ x: r1(q.x), hp: r1(q.hp), en: q.en })),
    };
  }

  /**
   * Resolve one beat. acts = [actionA, actionB] (strings). Illegal / unknown
   * actions become 'guard' (and are reported). Returns a beat record that the
   * viewer animates: { round, beat, acts, before, after, moves, hits, notes, end }.
   */
  resolve(acts) {
    if (this.over) throw new Error('match is over');
    const a = [0, 1].map(i => {
      const id = String(acts[i] || '').toLowerCase().trim();
      return ACTIONS[id] && this.legalActions(i).includes(id) ? id : 'guard';
    });
    const notes = [[], []];
    [0, 1].forEach(i => { if (a[i] !== String(acts[i] || '').toLowerCase().trim()) notes[i].push(`הפעולה "${acts[i]}" לא חוקית עכשיו — בוצעה הגנה במקום`); });
    const before = this.p.map(q => ({ x: q.x, hp: q.hp, en: q.en }));
    const R = this.round, B = this.beat + 1;

    // 1. pay costs
    [0, 1].forEach(i => { const c = ACTIONS[a[i]].cost; if (c) this.p[i].en -= c; });

    // 2. movement (simultaneous)
    const moves = [0, 1].map(() => 0);
    const evadeOk = [true, true];
    [0, 1].forEach(i => {
      const f = this.fwd(i), step = this.d[i].step;
      if (a[i] === 'advance') moves[i] = f * step;
      if (a[i] === 'retreat') moves[i] = -f * step;
      if (a[i] === 'evade') moves[i] = -f * (step + 0.6);
    });
    [0, 1].forEach(i => {
      let nx = this.p[i].x + moves[i];
      const lim = EDGE - 0.4;
      if (nx < -lim) nx = -lim;
      if (nx > lim) nx = lim;
      if (a[i] === 'evade' && Math.abs(nx - this.p[i].x) < 0.5) evadeOk[i] = false; // back to the edge: no room
      this.p[i].x = nx;
    });
    if (this.dist() < MIN_GAP) { // both pushed apart symmetrically
      const mid = (this.p[0].x + this.p[1].x) / 2;
      this.p[0].x = mid - MIN_GAP / 2; this.p[1].x = mid + MIN_GAP / 2;
    }
    const d = this.dist();
    const midX = this.p.map(q => r1(q.x));

    // 3. who connects?
    const reaches = i => {
      const A = ACTIONS[a[i]];
      if (A.kind !== 'strike' && A.kind !== 'grab') return false;
      return d <= A.range + this.d[i].reach;
    };
    const conn = [reaches(0), reaches(1)];
    // evade dodges projectiles always, and a grab needs the victim to be planted
    [0, 1].forEach(i => {
      const o = 1 - i;
      if (!conn[i]) return;
      if (a[o] === 'evade' && evadeOk[o] && ACTIONS[a[i]].projectile) conn[i] = false;
      if (a[o] === 'evade' && evadeOk[o] && a[i] === 'grab') conn[i] = false;
    });

    // 4. order: faster first; a landed hit interrupts the slower unless it has armor
    const hits = [];
    const interrupted = [false, false];
    const land = (i) => {
      const o = 1 - i, A = ACTIONS[a[i]];
      let dmg = A.dmg * this.d[i].dmgOut * this.d[o].dmgIn;
      let push = A.push, blocked = false;
      if (a[o] === 'guard' && A.high) {
        blocked = true;
        dmg = a[i] === 'heavy' ? 3 : a[i] === 'surge' ? 8 : 0;
        push = a[i] === 'heavy' || a[i] === 'surge' ? push * 0.45 : 0.15;
        this.p[o].en = Math.min(MAX_EN, this.p[o].en + 8);
      } else {
        this.p[i].en = Math.min(MAX_EN, this.p[i].en + A.gain);
      }
      dmg = r1(dmg);
      this.p[o].hp = Math.max(0, this.p[o].hp - dmg);
      this.damageDealt[i] += dmg;
      // knockback — this is the only way to leave the platform
      this.p[o].x += this.fwd(i) * push;
      hits.push({ by: i, action: a[i], dmg, blocked, push: r1(push), armorTank: false });
    };
    const spd = i => ACTIONS[a[i]].speed;
    const both = conn[0] && conn[1];
    if (both) {
      let first;
      if (spd(0) !== spd(1)) first = spd(0) < spd(1) ? 0 : 1;
      else if (a[0] === 'grab' && a[1] !== 'grab') first = 1;       // strikes beat grabs on ties
      else if (a[1] === 'grab' && a[0] !== 'grab') first = 0;
      else if (a[0] === 'grab' && a[1] === 'grab') first = -2;      // clinch
      else if (this.d[0].quick !== this.d[1].quick) first = this.d[0].quick > this.d[1].quick ? 0 : 1;
      else first = -1;                                               // clean trade
      if (first === -2) {
        notes[0].push('שתי התפיסות התנגשו — שניכם נהדפים'); notes[1].push('שתי התפיסות התנגשו — שניכם נהדפים');
        this.p[0].x -= 0.6; this.p[1].x += 0.6;
        hits.push({ by: -1, action: 'clinch', dmg: 0 });
      } else if (first === -1) {
        land(0); land(1);
      } else {
        const second = 1 - first;
        land(first);
        if (ACTIONS[a[second]].armor && (a[first] === 'jab' || a[first] === 'pulse')) { hits[hits.length - 1].armorTank = true; land(second); }
        else interrupted[second] = true;
      }
    } else if (conn[0]) land(0);
    else if (conn[1]) land(1);

    // whiffs (strikes that didn't connect)
    const whiff = [0, 1].map(i => ['strike', 'grab'].includes(ACTIONS[a[i]].kind) && !conn[i] && !interrupted[i]);

    // 5. passive energy
    [0, 1].forEach(i => { this.p[i].en = Math.min(MAX_EN, this.p[i].en + EN_PER_BEAT); });

    // 6. round end?
    const ringOut = [0, 1].map(i => Math.abs(this.p[i].x) > EDGE);
    if (this.dist() < MIN_GAP && !ringOut[0] && !ringOut[1]) {
      const mid = (this.p[0].x + this.p[1].x) / 2;
      this.p[0].x = mid - MIN_GAP / 2; this.p[1].x = mid + MIN_GAP / 2;
    }
    this.beat++; this.totalBeats++;
    this.history[0].push(a[0]); this.history[1].push(a[1]);
    const ko = [0, 1].map(i => this.p[i].hp <= 0);
    let end = null;
    const lose = [0, 1].map(i => ko[i] || ringOut[i]);
    if (lose[0] || lose[1] || this.beat >= BEATS_PER_ROUND) {
      let winner, reason;
      if (lose[0] && lose[1]) { winner = -1; reason = 'double'; }
      else if (lose[0] || lose[1]) { winner = lose[0] ? 1 : 0; reason = ringOut[1 - winner] ? 'ringout' : 'ko'; }
      else {
        reason = 'time';
        winner = this.p[0].hp === this.p[1].hp ? -1 : this.p[0].hp > this.p[1].hp ? 0 : 1;
      }
      end = this._endRound(winner, reason);
    }

    const rec = {
      round: R, beat: B, acts: a, before, mid: midX, notes,
      after: this.p.map(q => ({ x: r1(q.x), hp: r1(q.hp), en: q.en })),
      moved: [0, 1].map(i => r1(this.p[i].x - before[i].x)),
      evadeFailed: [0, 1].map(i => a[i] === 'evade' && !evadeOk[i]),
      hits, interrupted, whiff, ringOut, ko, end,
    };
    if (end) this._resetRound();
    this.lastBeat = rec;
    return rec;
  }

  _endRound(winner, reason) {
    if (winner >= 0) this.roundWins[winner]++;
    this.roundsPlayed++;
    const end = { winner, reason, round: this.round, roundWins: this.roundWins.slice() };
    this.rounds.push(end);
    if (this.roundWins.some(w => w >= ROUNDS_TO_WIN) || this.roundsPlayed >= MAX_ROUNDS) {
      this.over = true;
      if (this.roundWins[0] !== this.roundWins[1]) this.winner = this.roundWins[0] > this.roundWins[1] ? 0 : 1;
      else if (this.damageDealt[0] !== this.damageDealt[1]) { this.winner = this.damageDealt[0] > this.damageDealt[1] ? 0 : 1; end.tiebreak = 'damage'; }
      else this.winner = -1;
      end.matchWinner = this.winner;
    } else this.round++;
    return end;
  }
}

/* -------------------------- text for agents -------------------------- */
function describeBeat(rec, i, fighters) {
  const o = 1 - i, me = fighters[i].name, op = fighters[o].name;
  const L = [];
  L.push(`סיבוב ${rec.round}, פעימה ${rec.beat}: אתה (${me}) → ${rec.acts[i]} | ${op} → ${rec.acts[o]}`);
  rec.notes[i].forEach(n => L.push('• ' + n));
  if (rec.evadeFailed[i]) L.push('• הגב שלך לקצה — לא היה לאן לקפוץ');
  for (const h of rec.hits) {
    if (h.by === -1) continue;
    const who = h.by === i ? 'פגעת' : 'ספגת';
    L.push(`• ${who}: ${h.action}${h.blocked ? ' (נחסם)' : ''} — ${h.dmg} נזק${h.armorTank ? ' (השריון ספג וממשיך)' : ''}`);
  }
  if (rec.interrupted[i]) L.push('• המכה שלך נקטעה — היריב היה מהיר יותר');
  if (rec.interrupted[o]) L.push('• קטעת את המכה של היריב');
  if (rec.whiff[i]) L.push('• המכה שלך לא הגיעה (מחוץ לטווח או שהיריב התחמק)');
  if (rec.whiff[o]) L.push('• היריב החטיא');
  if (rec.end) {
    const e = rec.end, why = { ko: 'נוקאאוט', ringout: 'נפילה לבריכה', time: 'הזמן נגמר', double: 'הפסד כפול' }[e.reason];
    L.push(`★ הסיבוב נגמר (${why}): ${e.winner === -1 ? 'תיקו' : e.winner === i ? 'ניצחת בסיבוב!' : 'הפסדת בסיבוב'}. מצב: ${e.roundWins[i]}–${e.roundWins[o]}`);
    if (e.matchWinner !== undefined) L.push(`★★ הקרב נגמר: ${e.matchWinner === -1 ? 'תיקו' : e.matchWinner === i ? 'ניצחת בקרב!' : 'הפסדת בקרב'}`);
  }
  return L.join('\n');
}

function describeView(v) {
  if (v.over) return 'הקרב נגמר.';
  const inr = Object.entries(v.inRange).filter(([, ok]) => ok).map(([k]) => k);
  return [
    `מצב: סיבוב ${v.round} (ניצחונות ${v.roundWins.me}–${v.roundWins.opponent}, צריך ${v.roundsToWin}), פעימה ${v.beat}/${v.beatsPerRound}`,
    `אתה: חיים ${v.me.hp}/100, אנרגיה ${v.me.energy}/100, מרחק לקצה מאחוריך ${v.me.edgeBehind}`,
    `היריב (${v.opponent.name}): חיים ${v.opponent.hp}/100, אנרגיה ${v.opponent.energy}/100, מרחק לקצה מאחוריו ${v.opponent.edgeBehind}`,
    `מרחק ביניכם: ${v.distance}. בטווח עכשיו (לפני תזוזה): ${inr.length ? inr.join(', ') : 'רק pulse'}`,
    `היריב עשה לאחרונה: ${v.opponentRecent.length ? v.opponentRecent.join(' → ') : '—'}`,
    `פעולות חוקיות: ${v.legal.join(', ')}`,
  ].join('\n');
}

const RULES_TEXT = [
  'זירת הבינה — קרב 1 על 1. הקרב מתנהל בפעימות: בכל פעימה שני הלוחמים בוחרים פעולה בו־זמנית, בלי לראות מה היריב בחר.',
  `הזירה היא במה מעל בריכה ברוחב ${EDGE * 2}. מי שנהדף מעבר לקצה נופל למים ומפסיד בסיבוב. ${MAX_HP} חיים, ${BEATS_PER_ROUND} פעימות לסיבוב, הראשון ל־${ROUNDS_TO_WIN} ניצחונות בסיבובים.`,
  'סדר: קודם כל התזוזות (advance/retreat/evade), אחר כך המכות לפי מהירות: jab (הכי מהירה) → sweep/grab/pulse/surge → heavy. מכה שפוגעת ראשונה קוטעת את האיטית, חוץ ממכה עם שריון (heavy, surge) שסופגת מכה קלה וממשיכה.',
  'מעגל הכוחות: guard חוסם jab/heavy/pulse · sweep ו־grab עוברים guard · jab מקדים sweep ו־grab · sweep מקדים heavy · heavy סופג jab.',
  'אנרגיה: +5 בכל פעימה, ועוד על פגיעה או חסימה. pulse עולה 25, surge עולה 100.',
  'פעולות: ' + ACTION_IDS.map(id => `${id} (${ACTIONS[id].he}${ACTIONS[id].range && ACTIONS[id].range < 50 ? `, טווח ${ACTIONS[id].range}` : ''}): ${ACTIONS[id].desc}`).join(' | '),
].join('\n');

const BEAT_MS = 1700, ROUND_END_MS = 3600, MATCH_END_MS = 5000;
function beatDurationMs(rec) {
  if (!rec.end) return BEAT_MS;
  return BEAT_MS + (rec.end.matchWinner !== undefined ? MATCH_END_MS : ROUND_END_MS);
}

const api = {
  Match, ACTIONS, ACTION_IDS, LOOK, STAT_KEYS, STAT_BUDGET, STAT_MIN, STAT_MAX, MAX_ACCESSORIES,
  EDGE, START_X, MAX_HP, MAX_EN, BEATS_PER_ROUND, ROUNDS_TO_WIN, MAX_ROUNDS, RULES_TEXT,
  validateFighter, normalizeFighter, derived, describeBeat, describeView, beatDurationMs, BEAT_MS,
};
if (typeof module === 'object' && module.exports) module.exports = api;
else root.ArenaEngine = api;
})(typeof self !== 'undefined' ? self : this);
