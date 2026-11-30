'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const E = require('../public/engine');
const M = require('../public/mock');
const F = M.DEMO_FIGHTERS;
const at = (m, xa, xb) => { m.p[0].x = xa; m.p[1].x = xb; };

test('demo fighters are valid and the validator catches rule breaks', () => {
  for (const f of Object.values(F)) assert.equal(E.validateFighter(f).ok, true, f.name);
  const bad = JSON.parse(JSON.stringify(F.counter));
  bad.stats.power = 5; // sum 14
  bad.accessories = ['cape', 'halo', 'tail'];
  bad.body.head = 'dragon';
  bad.colors.glow = 'red';
  const v = E.validateFighter(bad);
  assert.equal(v.ok, false);
  assert.ok(v.errors.some(e => e.startsWith('stats')));
  assert.ok(v.errors.some(e => e.startsWith('accessories')));
  assert.ok(v.errors.some(e => e.startsWith('body.head')));
  assert.ok(v.errors.some(e => e.startsWith('colors.glow')));
});

test('the counter cycle holds', () => {
  const m = () => { const x = new E.Match([F.counter, F.counter]); at(x, -0.7, 0.7); return x; };
  let r = m().resolve(['jab', 'guard']);           // guard blocks jab
  assert.equal(r.hits[0].blocked, true); assert.equal(r.hits[0].dmg, 0);
  r = m().resolve(['sweep', 'guard']);             // sweep goes under guard
  assert.equal(r.hits[0].blocked, false); assert.ok(r.hits[0].dmg > 0);
  r = m().resolve(['grab', 'guard']);              // grab beats guard
  assert.equal(r.hits[0].action, 'grab'); assert.ok(r.after[1].hp < 100);
  r = m().resolve(['jab', 'grab']);                // jab interrupts grab
  assert.equal(r.interrupted[1], true); assert.equal(r.after[0].hp, 100);
  r = m().resolve(['sweep', 'heavy']);             // sweep beats heavy
  assert.equal(r.interrupted[1], true);
  r = m().resolve(['jab', 'heavy']);               // heavy armor tanks a jab
  assert.equal(r.hits.length, 2); assert.equal(r.hits[0].armorTank, true); assert.ok(r.after[0].hp < r.after[1].hp);
});

test('evade dodges pulse; pulse costs energy; surge needs 100', () => {
  const m = new E.Match([F.counter, F.counter]);
  assert.ok(!m.legalActions(0).includes('pulse'));
  m.p[0].en = 50;
  const r = m.resolve(['pulse', 'evade']);
  assert.equal(r.hits.length, 0); assert.equal(r.after[0].en, 50 - 25 + 5);
  const r2 = m.resolve(['surge', 'guard']); // illegal -> guard
  assert.equal(r2.acts[0], 'guard'); assert.ok(r2.notes[0].length);
});

test('knockback past the edge is a ring-out', () => {
  const m = new E.Match([F.brawler, F.counter]);
  at(m, 5.6, 7.4);
  m.p[0].en = 100;
  const r = m.resolve(['surge', 'jab']);
  assert.equal(r.ringOut[1], true); assert.equal(r.end.reason, 'ringout'); assert.equal(r.end.winner, 0);
  assert.equal(m.round, 2); assert.equal(m.p[1].x, E.START_X); // reset for the next round
});

test('fights are deterministic and always finish', () => {
  const ids = Object.keys(F);
  for (let s = 1; s <= 10; s++) for (const a of ids) for (const b of ids) {
    if (a === b) continue;
    const x = M.simulate(F[a], F[b], a, b, s), y = M.simulate(F[a], F[b], a, b, s);
    assert.equal(x.match.over, true);
    assert.deepEqual(x.log.map(l => l.acts), y.log.map(l => l.acts));
    // replay from the action log gives the same result (what the live viewer does)
    const r = new E.Match([F[a], F[b]]);
    x.log.forEach(l => r.resolve(l.acts));
    assert.equal(r.winner, x.match.winner);
  }
});
