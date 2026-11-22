// Cricut Maker plugin, server side. Runs inside DemonX Design's server.
// SAFETY: this version exposes READ-ONLY status only. There is deliberately no route that moves the carriage or cuts;
// lib/session.mjs also refuses any opcode outside a read-only allowlist.
import { CricutSession, openCutter } from './lib/session.mjs';

export default async function activate(api) {
  let conn = null; // { port, path, session, serial }

  async function disconnect() {
    const c = conn; conn = null;
    if (c?.port?.isOpen) await new Promise((res) => c.port.close(() => res()));
  }

  api.route('GET', 'status', async (req, res, ctx) => {
    ctx.json(200, { connected: !!conn && conn.port.isOpen, path: conn?.path ?? null, serial: conn?.session.serial ?? null, secure: !!conn?.session.sessionKey });
  });

  // POST connect  { port?: "COM7", wrappingKeyHex?: "<64 hex>" }  -> handshake + one authenticated encrypted read
  api.route('POST', 'connect', async (req, res, ctx) => {
    let body = {};
    try { const raw = (await ctx.body()).toString(); if (raw) body = JSON.parse(raw); } catch { return ctx.json(400, { error: 'bad JSON' }); }
    await disconnect();
    const steps = [];
    try {
      const sp = await api.serialport();
      const { port, path } = await openCutter(sp, body.port);
      const session = new CricutSession(port, { log: (k, v) => api.log(k, JSON.stringify(v)) });
      conn = { port, path, session };
      const r = await session.handshake({ wrappingKeyHex: body.wrappingKeyHex, steps });
      ctx.json(200, { ok: true, path, serial: r.serial, status60: r.status60.toString('hex'), steps });
    } catch (e) {
      await disconnect();
      ctx.json(500, { ok: false, error: e.message, steps });
    }
  });

  // POST read  { hex: "73" }  -> one encrypted read-only command (allowlisted in lib/session.mjs)
  api.route('POST', 'read', async (req, res, ctx) => {
    if (!conn?.session.sessionKey) return ctx.json(409, { error: 'not connected' });
    let hex;
    try { hex = JSON.parse((await ctx.body()).toString()).hex; } catch { return ctx.json(400, { error: 'bad JSON' }); }
    if (typeof hex !== 'string' || !/^([0-9a-f]{2}){1,16}$/i.test(hex)) return ctx.json(400, { error: 'hex must be 1-16 bytes' });
    try {
      const r = await conn.session.secure(Buffer.from(hex, 'hex'));
      ctx.json(200, { ok: true, payload: r.payload.toString('hex') });
    } catch (e) { ctx.json(400, { ok: false, error: e.message }); }
  });

  api.route('POST', 'disconnect', async (req, res, ctx) => { await disconnect(); ctx.json(200, { ok: true }); });

  return { async stop() { await disconnect(); api.log('stopped'); } };
}
