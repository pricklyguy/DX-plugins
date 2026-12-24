// Loads server.mjs as DemonX does, with a stub api (no hardware), and checks the offline routes.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import activate from '../server.mjs';

const root = new URL('../', import.meta.url);
const version = JSON.parse(fs.readFileSync(new URL('plugin.json', root), 'utf8')).version;

test('package.json and every ?v= import match the plugin.json version', () => {
  assert.equal(JSON.parse(fs.readFileSync(new URL('package.json', root), 'utf8')).version, version);
  for (const f of ['server.mjs', ...fs.readdirSync(new URL('lib/', root)).map((n) => 'lib/' + n)])
    for (const [, spec] of fs.readFileSync(new URL(f, root), 'utf8').matchAll(/from '(\.[^']+)'/g))
      assert.ok(spec.endsWith(`.mjs?v=${version}`), `${f} imports ${spec}`);
});

test('materials and plan routes', async () => {
  const routes = {};
  const api = { route: (m, p, h) => { routes[`${m} ${p}`] = h; }, log() {}, setBusy() {}, serialport() { throw new Error('no hardware in tests'); } };
  await activate(api);
  const call = async (name, body) => { let out; await routes[name]({}, {}, { body: async () => Buffer.from(JSON.stringify(body ?? {})), json: (status, v) => { out = v; } }); return out; };
  assert.deepEqual((await call('GET materials')).materials.map((m) => m.key), ['vinyl']);
  const design = { page: { width: 300, height: 200 }, layers: [], selection: [], shapes: [{ id: 1, layer: 'Cut', closed: true, rings: [[[10, 100], [40, 100], [40, 130], [10, 130]]] }] };
  const ok = await call('POST plan', { design, mat: '12x12', material: 'vinyl' });
  assert.equal(ok.ok, true); assert.equal(ok.rings.length, 1);
  assert.match((await call('POST plan', { design, material: 'steel' })).error, /unknown material/);
  assert.match((await call('POST check')).error, /no hardware/);
});
