'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { Client } = require('@modelcontextprotocol/sdk/client/index.js');
const { StreamableHTTPClientTransport } = require('@modelcontextprotocol/sdk/client/streamableHttp.js');
const { createArenaServer } = require('../server/server');
const M = require('../public/mock');

test('a real MCP agent fights a bot to the end', { timeout: 60000 }, async () => {
  const app = createArenaServer({ contestants: [{ key: 'test-key-123456' }], env: { PACE: '0', BOT_SPEED: '0', ADMIN_KEY: 'adm', BEAT_TIMEOUT: '5' }, logger: { log() {}, error: console.error } });
  const { port } = await app.listen(0, '127.0.0.1');
  const base = `http://127.0.0.1:${port}`;
  const client = new Client({ name: 'test-agent', version: '1' });
  await client.connect(new StreamableHTTPClientTransport(new URL(`${base}/mcp`), { requestInit: { headers: { Authorization: 'Bearer test-key-123456' } } }));
  try {
    const tools = (await client.listTools()).tools.map(t => t.name).sort();
    assert.deepEqual(tools, ['act', 'get_state', 'set_fighter']);
    // bad look is rejected with reasons, good look is loaded
    let r = await client.callTool({ name: 'set_fighter', arguments: { fighter: { name: 'x' } } });
    assert.match(r.content[0].text, /לא עומד בחוקים/);
    r = await client.callTool({ name: 'set_fighter', arguments: { fighter: { ...M.DEMO_FIGHTERS.trickster, name: 'סוכן בדיקה' } } });
    assert.match(r.content[0].text, /נטען לזירה/);
    r = await client.callTool({ name: 'act', arguments: { action: 'jab', thought: 'בדיקה' } });
    assert.match(r.content[0].text, /עוד לא התחיל/);
    const res = await fetch(`${base}/api/host/start`, { method: 'POST', headers: { 'x-admin-key': 'adm' }, body: '{}' });
    assert.equal(res.status, 200);
    let text = '', n = 0;
    while (!/הקרב נגמר/.test(text) && n++ < 200) {
      const d = n % 3 ? 'advance' : 'heavy';
      text = (await client.callTool({ name: 'act', arguments: { action: d, thought: 'מתקדם ומכה' } })).content[0].text;
      assert.match(text, /סיבוב \d+, פעימה \d+/);
    }
    assert.match(text, /הקרב נגמר/);
    const st = await (await fetch(`${base}/api/state`)).json();
    assert.equal(st.status, 'finished');
    assert.equal(st.slots[0].name, 'סוכן בדיקה');
    assert.equal((await fetch(`${base}/mcp`, { method: 'POST', headers: { Authorization: 'Bearer nope' } })).status, 401);
  } finally { await client.close(); await app.close(); }
});

test('a silent agent is auto-guarded after the timeout', { timeout: 20000 }, async () => {
  const app = createArenaServer({ contestants: [{ key: 'silent-key-1234' }], env: { PACE: '0', BOT_SPEED: '0', ADMIN_KEY: 'adm', BEAT_TIMEOUT: '0.2' }, logger: { log() {}, error: console.error } });
  const { port } = await app.listen(0, '127.0.0.1');
  try {
    await fetch(`http://127.0.0.1:${port}/api/host/start`, { method: 'POST', headers: { 'x-admin-key': 'adm' }, body: '{}' });
    await new Promise(r => setTimeout(r, 1200));
    const st = await (await fetch(`http://127.0.0.1:${port}/api/state`)).json();
    assert.ok(st.beats >= 2, 'beats keep flowing without the agent');
  } finally { await app.close(); }
});
