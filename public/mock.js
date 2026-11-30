/* =====================================================================
   זירת הבינה — mock agents (used in demo mode and to fill empty slots)
   Each bot sees exactly what a real agent sees (Match.view) and returns
   { action, thought }. Seeded, so a demo fight replays identically.
   ===================================================================== */
(function (root) {
'use strict';
const E = (typeof module === 'object' && module.exports) ? require('./engine') : root.ArenaEngine;

function mulberry32(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
function hashSeed(s) { let h = 2166136261; for (const ch of String(s)) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }

const PERSONALITIES = [
  { id: 'brawler', name: 'פטיש הברזל', blurb: 'לוחץ קדימה ומחפש מכות כבדות' },
  { id: 'counter', name: 'מראה שקטה', blurb: 'סבלני, קורא את היריב ועונה' },
  { id: 'zoner', name: 'רוח רחוקה', blurb: 'שומר מרחק ויורה גלי אנרגיה' },
  { id: 'trickster', name: 'צל ערמומי', blurb: 'משנה קצב, אוהב תפיסות' },
];

// best reply to an expected opponent action, at close range
const ANSWER = {
  guard: ['grab', 'sweep'], jab: ['guard', 'heavy'], heavy: ['sweep', 'guard'], sweep: ['jab'],
  grab: ['jab'], advance: ['jab', 'heavy'], retreat: ['advance', 'pulse'], pulse: ['evade', 'guard'],
  evade: ['advance'], surge: ['guard', 'evade'],
};
const LINES = {
  advance: ['נכנס פנימה, צריך להיות קרוב', 'סוגר מרחק', 'הוא רחוק מדי, מתקרב'],
  retreat: ['לוקח צעד אחורה לנשום', 'מתרחק, לא רוצה להיתפס', 'נותן לו לבוא אליי'],
  guard: ['מרים ידיים, נראה מה הוא מנסה', 'מתגונן ואוסף אנרגיה', 'הוא בטח הולך על מכה גבוהה — חוסם'],
  evade: ['קופץ אחורה!', 'זה מרגיש כמו גל אנרגיה, מתחמק', 'יוצא מהטווח'],
  jab: ['מכה מהירה לפני שהוא זז', 'jab קצר לקטוע אותו', 'מהר מהר'],
  heavy: ['עכשיו מכה כבדה', 'הוא בטווח — הולך על הכל', 'השריון יחזיק, תוקף בכבדה'],
  sweep: ['נמוך! מתחת להגנה שלו', 'טאטוא לרגליים', 'הוא מתגונן גבוה, הולך נמוך'],
  grab: ['תופס אותו וזורק לכיוון המים', 'הוא מסתתר מאחורי ההגנה — תפיסה', 'קרוב מספיק לתפוס'],
  pulse: ['יורה גל אנרגיה מרחוק', 'אין לו איך להגיע — pulse', 'בוא נבדוק אם הוא קופץ'],
  surge: ['האנרגיה מלאה. עכשיו!', 'מכת־העל! זה הרגע', 'שובר את הקרב עכשיו'],
};

class MockBot {
  constructor(personality, seed = 1) {
    this.p = PERSONALITIES.find(x => x.id === personality) || PERSONALITIES[0];
    this.rng = mulberry32(hashSeed(`${seed}:${this.p.id}`));
  }
  pick(arr) { return arr[Math.floor(this.rng() * arr.length)]; }
  chance(x) { return this.rng() < x; }
  thinkingMs() { return 700 + Math.floor(this.rng() * 1400); }

  predict(v) {
    const h = v.opponentRecent;
    if (!h.length) return null;
    const counts = {};
    h.forEach((a, k) => { counts[a] = (counts[a] || 0) + 1 + k * 0.3; });
    return Object.entries(counts).sort((x, y) => y[1] - x[1])[0][0];
  }

  decide(v) {
    const d = v.distance, legal = new Set(v.legal), R = v.inRange;
    const can = a => legal.has(a);
    const id = this.p.id;
    let action, why = null;
    const expect = this.predict(v);
    const cornered = v.me.edgeBehind < 1.6, oppCornered = v.opponent.edgeBehind < 2.2;

    if (can('surge') && R.surge && (id !== 'counter' || expect !== 'guard') && this.chance(id === 'brawler' ? 0.9 : 0.7)) {
      action = 'surge';
      if (oppCornered) why = 'הוא על הקצה — מכת־העל תזרוק אותו למים';
    } else if (cornered && d < 2.6 && this.chance(0.6)) {
      action = this.pick(['advance', 'jab', 'sweep', 'grab'].filter(can));
      why = 'הגב שלי למים, חייב לצאת מהפינה';
    } else if (id === 'brawler') {
      if (!R.heavy) action = can('pulse') && this.chance(0.2) ? 'pulse' : 'advance';
      else if (!R.jab) action = this.chance(0.6) ? 'heavy' : 'advance';
      else action = this.pick(oppCornered ? ['heavy', 'heavy', 'grab', 'sweep'] : ['heavy', 'jab', 'heavy', 'sweep', 'grab', 'guard']);
      if (action === 'grab' && !R.grab) action = 'heavy';
    } else if (id === 'counter') {
      if (!R.heavy) action = this.chance(0.5) ? 'advance' : (can('pulse') && this.chance(0.4) ? 'pulse' : 'guard');
      else if (expect && this.chance(0.75)) { action = this.pick(ANSWER[expect] || ['guard']); why = `הוא חוזר על ${expect} — אני עונה ב־${action}`; }
      else action = R.jab ? this.pick(['guard', 'jab', 'sweep']) : this.pick(['guard', 'advance', 'heavy']);
      if (action === 'grab' && !R.grab) action = 'sweep';
    } else if (id === 'zoner') {
      if (d < 2.2) action = cornered ? this.pick(['jab', 'sweep', 'grab']) : this.pick(['evade', 'jab', 'retreat', 'sweep']);
      else if (d < 4) action = can('pulse') && this.chance(0.5) ? 'pulse' : this.pick(v.me.edgeBehind > 3 ? ['retreat', 'guard'] : ['guard', 'jab', 'advance']);
      else action = can('pulse') ? 'pulse' : this.pick(['guard', 'advance']);
      if (action === 'evade' && v.me.edgeBehind < 2.5) action = this.pick(['jab', 'sweep']);
      if (action === 'retreat' && v.me.edgeBehind < 2.5) action = 'guard';
      if (action === 'grab' && !R.grab) action = 'jab';
    } else { // trickster
      if (!R.jab) action = this.pick(['advance', 'advance', 'guard', ...(can('pulse') ? ['pulse'] : [])]);
      else if (R.grab && this.chance(0.4)) action = 'grab';
      else if (expect && this.chance(0.5)) { action = this.pick(ANSWER[expect] || ['jab']); why = `מנחש שהוא ילך על ${expect}`; }
      else action = this.pick(['jab', 'sweep', 'retreat', 'guard', 'heavy']);
      if (action === 'grab' && !R.grab) action = 'advance';
    }
    if (!can(action)) action = 'guard';
    let thought = why || this.pick(LINES[action]);
    if (v.me.hp < 30 && this.chance(0.3)) thought += ' — אני על הקצה, אין מקום לטעויות';
    else if (v.opponent.hp < 25 && this.chance(0.3)) thought += ' — עוד קצת והוא בחוץ';
    return { action, thought };
  }
}
MockBot.PERSONALITIES = PERSONALITIES;

/* -------- ready-made fighters for demo / empty slots -------- */
const DEMO_FIGHTERS = {
  brawler: { name: 'פטיש הברזל', motto: 'קדימה, תמיד קדימה', signature: 'סדן נופל',
    colors: { primary: '#c8412f', secondary: '#2b2d33', glow: '#ffb347' },
    body: { build: 'heavy', head: 'horned', torso: 'plated', arms: 'gauntlets', legs: 'pillars' },
    pattern: 'panels', accessories: ['shoulder_spikes', 'thrusters'], stats: { power: 5, speed: 1, toughness: 4, reach: 2 } },
  counter: { name: 'מראה שקטה', motto: 'כל מכה שלך היא תשובה שלי', signature: 'שבר הבבואה',
    colors: { primary: '#d9e4ee', secondary: '#3b5bdb', glow: '#6ee7ff' },
    body: { build: 'standard', head: 'visor', torso: 'core', arms: 'fists', legs: 'jointed' },
    pattern: 'stripes', accessories: ['halo', 'scarf'], stats: { power: 3, speed: 3, toughness: 3, reach: 3 } },
  zoner: { name: 'רוח רחוקה', motto: 'אל תתקרב', signature: 'סערת ניצוצות',
    colors: { primary: '#2f9e75', secondary: '#16302b', glow: '#b7ff5a' },
    body: { build: 'slim', head: 'orb', torso: 'hooded', arms: 'blades', legs: 'springs' },
    pattern: 'circuit', accessories: ['cape', 'antenna'], stats: { power: 2, speed: 4, toughness: 2, reach: 4 } },
  trickster: { name: 'צל ערמומי', motto: 'ראית אותי? לא נכון', signature: 'זנב העקרב',
    colors: { primary: '#5b2a86', secondary: '#121018', glow: '#ff4fd8' },
    body: { build: 'slim', head: 'mask', torso: 'ribbed', arms: 'claws', legs: 'jointed' },
    pattern: 'circuit', accessories: ['tail', 'crown'], stats: { power: 3, speed: 5, toughness: 2, reach: 2 } },
};

/** Run a whole fight between two bots (used by tests and to precompute). */
function simulate(fA, fB, persA, persB, seed = 1) {
  const m = new E.Match([fA, fB], seed);
  const bots = [new MockBot(persA, seed), new MockBot(persB, seed + 7)];
  const log = [];
  let guard = 0;
  while (!m.over && guard++ < 500) {
    const dec = [0, 1].map(i => bots[i].decide(m.view(i)));
    const rec = m.resolve(dec.map(x => x.action));
    log.push({ acts: dec.map(x => x.action), thoughts: dec.map(x => x.thought), rec });
  }
  return { match: m, log };
}

const api = { MockBot, PERSONALITIES, DEMO_FIGHTERS, simulate, mulberry32, hashSeed };
if (typeof module === 'object' && module.exports) module.exports = api;
else root.ArenaMock = api;
})(typeof self !== 'undefined' ? self : this);
