// Cricut Maker plugin, server side. Runs inside DemonX Design's server.
// Routes: GET status | POST connect | POST read | POST disconnect  (read-only)
//         POST plan  { design }            -> validates the design, returns the mat-inch outline (no machine contact)
//         POST cut   { design, confirm }   -> runs ONE cut job; the user must press the machine's Go button
//         GET  job                         -> state + log of the current/last job
//         POST cancel                      -> only effective BEFORE the Go press; there is NO software stop once cutting starts.
import { CricutSession, openCutter } from './lib/session.mjs?v=0.5.2';
import { designToRings } from './lib/design.mjs?v=0.5.2';
import { materialFor, materialList } from './lib/materials.mjs?v=0.5.2';
import { planJob, runJob, readStatus } from './lib/runner.mjs?v=0.5.2';
import { matBounds } from './lib/job.mjs?v=0.5.2';

const CONFIRM = 'I-AM-AT-THE-MACHINE';

export default async function activate(api) {
  let conn = null; // read-only connection { port, path, session }
  let job = { state: 'idle', log: [], error: null, cancel: false };

  async function disconnect() {
    const c = conn; conn = null;
    if (c?.port?.isOpen) await new Promise((res) => c.port.close(() => res()));
  }
  const readBody = async (ctx) => { const raw = (await ctx.body()).toString(); return raw ? JSON.parse(raw) : {}; };
  const jobRunning = () => !['idle', 'done', 'error', 'cancelled'].includes(job.state);

  api.route('GET', 'status', async (req, res, ctx) => {
    ctx.json(200, { connected: !!conn && conn.port.isOpen, path: conn?.path ?? null, serial: conn?.session.serial ?? null, secure: !!conn?.session.sessionKey, job: job.state });
  });

  api.route('POST', 'connect', async (req, res, ctx) => {
    if (jobRunning()) return ctx.json(409, { error: 'a cut is in progress' });
    let body; try { body = await readBody(ctx); } catch { return ctx.json(400, { error: 'bad JSON' }); }
    await disconnect();
    const steps = [];
    try {
      const sp = await api.serialport();
      const { port, path } = await openCutter(sp, body.port);
      const session = new CricutSession(port, { log: (k, v) => api.log(k, JSON.stringify(v)) });
      conn = { port, path, session };
      const r = await session.handshake({ wrappingKeyHex: body.wrappingKeyHex, steps });
      ctx.json(200, { ok: true, path, serial: r.serial, status60: r.status60.toString('hex'), steps });
    } catch (e) { await disconnect(); ctx.json(500, { ok: false, error: e.message, steps }); }
  });

  // Workflow step 1: open, handshake, read status, close again (read-only; leaves the port free for the cut)
  api.route('POST', 'check', async (req, res, ctx) => {
    if (jobRunning()) return ctx.json(409, { ok: false, error: 'a cut is in progress' });
    await disconnect();
    let port;
    try {
      const sp = await api.serialport();
      ({ port } = await openCutter(sp));
      const session = new CricutSession(port, { log: (k, v) => api.log(k, JSON.stringify(v)) });
      const r = await session.handshake();
      const s = await readStatus(session);
      ctx.json(200, { ok: true, serial: r.serial, matLoaded: s.matLoaded, busy: s.busy, status60: s.s60.toString('hex') });
    } catch (e) { ctx.json(200, { ok: false, error: e.message }); }
    finally { if (port?.isOpen) await new Promise((r) => port.close(() => r())); }
  });

  api.route('POST', 'read', async (req, res, ctx) => {
    if (!conn?.session.sessionKey) return ctx.json(409, { error: 'not connected' });
    if (jobRunning()) return ctx.json(409, { error: 'a cut is in progress' });
    let hex; try { hex = (await readBody(ctx)).hex; } catch { return ctx.json(400, { error: 'bad JSON' }); }
    if (typeof hex !== 'string' || !/^([0-9a-f]{2}){1,16}$/i.test(hex)) return ctx.json(400, { error: 'hex must be 1-16 bytes' });
    try { ctx.json(200, { ok: true, payload: (await conn.session.secure(Buffer.from(hex, 'hex'))).payload.toString('hex') }); }
    catch (e) { ctx.json(400, { ok: false, error: e.message }); }
  });

  api.route('POST', 'disconnect', async (req, res, ctx) => {
    if (jobRunning()) return ctx.json(409, { error: 'a cut is in progress' });
    await disconnect(); ctx.json(200, { ok: true });
  });

  function planFromDesign(design, { mirror = false, mat = '12x24', material = 'vinyl' } = {}) {
    materialFor(material); // throws on an unknown material
    const rings = designToRings(design, { mirror });
    const bounds = matBounds(mat);
    const plan = planJob(rings, bounds);
    return { rings: plan.ordered, bounds, mat, material, records: plan.recs.length, messages: plan.messages };
  }

  api.route('GET', 'materials', async (req, res, ctx) => ctx.json(200, { materials: materialList() }));

  api.route('POST', 'plan', async (req, res, ctx) => {
    try { const body = await readBody(ctx); const p = planFromDesign(body.design, body); ctx.json(200, { ok: true, ...p }); }
    catch (e) { ctx.json(200, { ok: false, error: e.message }); }
  });

  api.route('GET', 'job', async (req, res, ctx) => ctx.json(200, { state: job.state, error: job.error, log: job.log.slice(-60) }));

  // clears a finished/failed job so a reopened window starts clean (never touches a running job)
  api.route('POST', 'reset', async (req, res, ctx) => {
    if (jobRunning()) return ctx.json(409, { ok: false, error: 'a cut is in progress' });
    job = { state: 'idle', log: [], error: null, cancel: false }; ctx.json(200, { ok: true });
  });

  api.route('POST', 'cancel', async (req, res, ctx) => {
    if (job.state === 'waiting-go') { job.cancel = true; return ctx.json(200, { ok: true, note: 'cancelling before the cut starts' }); }
    if (jobRunning()) return ctx.json(409, { ok: false, error: 'the cut has started: it cannot be stopped from software. Use the machine\'s Pause button or power switch.' });
    ctx.json(200, { ok: true, note: 'nothing to cancel' });
  });

  api.route('POST', 'cut', async (req, res, ctx) => {
    if (jobRunning()) return ctx.json(409, { error: 'a cut is already in progress' });
    let body; try { body = await readBody(ctx); } catch { return ctx.json(400, { error: 'bad JSON' }); }
    if (body.confirm !== CONFIRM) return ctx.json(400, { error: 'confirmation missing' });
    let plan; try { plan = planFromDesign(body.design, body); } catch (e) { return ctx.json(400, { error: e.message }); }

    await disconnect(); // the job opens its own connection
    job = { state: 'starting', log: [], error: null, cancel: false };
    ctx.json(200, { ok: true, rings: plan.rings, records: plan.records }); // answer now; the job runs in the background

    api.setBusy('cutting');
    let port;
    try {
      const sp = await api.serialport();
      ({ port } = await openCutter(sp));
      const session = new CricutSession(port, { timeoutMs: 5000, log: (k, v) => api.log(k, JSON.stringify(v)) });
      job.state = 'connecting';
      await session.handshake();
      session.arm(CONFIRM);
      const push = (k, v) => {
        const text = typeof v === 'string' ? v : JSON.stringify(v);
        job.log.push(`${k}: ${text}`);
        if (k === 'phase') {
          if (text.startsWith('WAITING')) job.state = 'waiting-go';
          else if (text.startsWith('prelude')) job.state = 'preparing';
          else if (text.startsWith('setup')) job.state = 'preparing';
          else if (text.startsWith('approach')) job.state = 'approach';
          else if (text.startsWith('path')) job.state = 'cutting';
          else if (text.startsWith('cut finished')) job.state = 'finishing';
          else if (text.startsWith('unload')) job.state = 'unloading';
        }
      };
      await runJob(session, plan.rings, { material: plan.material, bounds: plan.bounds, log: push, abort: () => job.cancel });
      session.disarm();
      job.state = 'done';
    } catch (e) {
      job.error = e.message;
      job.state = job.cancel ? 'cancelled' : 'error';
    } finally {
      if (port?.isOpen) await new Promise((r) => port.close(() => r()));
      api.setBusy(null);
    }
  });

  return { async stop() { job.cancel = true; await disconnect(); api.log('stopped'); } };
}
