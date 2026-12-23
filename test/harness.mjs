// Runs the real Worker in Miniflare with stand-ins for Google, Claude and Workers AI. No accounts and no internet needed.
import { Miniflare, Response } from 'miniflare';
import { build } from 'esbuild';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import '../public/config.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const TZ = globalThis.WALL.place.timezone;
export const today = new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(Date.now());
const zone = new Intl.DateTimeFormat('en-US', { timeZone: TZ, timeZoneName: 'longOffset' }).formatToParts(new Date(today + 'T12:00:00Z')).find(p => p.type === 'timeZoneName').value.replace('GMT', '') || 'Z';
export const stamp = local => local.slice(0, 16) + ':00' + zone;
export const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json' } });
export const OWNER = 'owner@example.com';
const TYPES = { html: 'text/html', js: 'text/javascript', css: 'text/css', png: 'image/png', json: 'application/json' };

// what Workers AI would say: `heard` is the transcript for any sound long enough to be speech; the voice is half a second of a quiet tone
const ai = heard => `import { WorkerEntrypoint } from 'cloudflare:workers';
export class AI extends WorkerEntrypoint { async run(model, input) {
  if (model.includes('aura')) { const b = new DataView(new ArrayBuffer(48000)); for (let i = 0; i < 24000; i++) b.setInt16(i * 2, Math.sin(i / 20) * 800, true); return new Response(b.buffer).body; }
  return { text: (input.audio?.length || 0) > 5000 ? ${JSON.stringify(heard)} : '' };
} }
export default { fetch() { return new Response(''); } };`;

export async function start({ port, heard = ' Taking a one hour break.', env = {}, files = {} }) {
  const s = { events: [], calls: [], claude: null, asked: null, who: { sub: 'me', email: OWNER, email_verified: true } };
  let n = 0;
  s.add = (from, to, summary, more = {}) => { const e = { id: 'e' + n++, summary, status: 'confirmed', recurringEventId: 'r', organizer: { self: true }, start: { dateTime: stamp(today + 'T' + from) }, end: { dateTime: stamp(today + 'T' + to) }, ...more }; s.events.push(e); return e; };
  const outside = async r => {
    const u = new URL(r.url), local = files[u.pathname.split('/').pop()];
    if (local) return new Response(readFileSync(local));
    if (u.host === 'oauth2.googleapis.com') {
      const b = new URLSearchParams(await r.text()); s.calls.push('token ' + b.get('grant_type') + (b.get('code_verifier') ? ' pkce' : ''));
      const id = 'a.' + Buffer.from(JSON.stringify({ aud: 'cid', ...s.who })).toString('base64url') + '.c';
      return json({ access_token: 'AT', expires_in: 3600, scope: 'openid https://www.googleapis.com/auth/calendar.events', ...(b.get('code') ? { refresh_token: 'RT', id_token: id } : {}) });
    }
    if (u.host === 'www.googleapis.com') {
      const id = u.pathname.split('/events/')[1], q = u.searchParams; s.calls.push(r.method + (q.get('sendUpdates') === 'none' ? ' quiet' : ''));
      if (r.method === 'GET' && !id) return json({ items: s.events.filter(e => e.status !== 'cancelled' && Date.parse(e.start.dateTime) < Date.parse(q.get('timeMax')) && Date.parse(e.end.dateTime) > Date.parse(q.get('timeMin'))) });
      const e = s.events.find(x => x.id === id);
      if (r.method === 'GET') return json(e);
      if (r.method === 'DELETE') { s.events = s.events.filter(x => x !== e); return new Response(null, { status: 204 }); }
      const b = await r.json(), when = x => ({ dateTime: stamp(x.dateTime) });
      if (r.method === 'POST') { s.events.push({ id: 'c' + n++, status: 'confirmed', summary: b.summary, start: when(b.start), end: when(b.end) }); return json({ id: 'c' }); }
      if (b.summary) e.summary = b.summary; e.start = when(b.start); e.end = when(b.end); return json({ id });
    }
    if (u.host === 'api.anthropic.com') { s.asked = await r.json(); return s.claude(s.asked); }
    return new Response('?', { status: 404 });
  };
  const { outputFiles } = await build({ entryPoints: [root + 'src/worker.js'], bundle: true, format: 'esm', write: false, logLevel: 'error' });
  const assets = async r => { const p = new URL(r.url).pathname; try { return new Response(readFileSync(root + 'public' + p), { headers: { 'content-type': TYPES[p.split('.').pop()] } }); } catch { return new Response('no', { status: 404 }); } };
  const mf = new Miniflare({ port, workers: [
    { name: 'wall', modules: true, script: outputFiles[0].text, compatibilityDate: '2026-01-01', kvNamespaces: ['STORE'], outboundService: outside,
      bindings: { OWNER_EMAIL: OWNER, SESSION_KEY: 'k'.repeat(44), GOOGLE_CLIENT_ID: 'cid', GOOGLE_CLIENT_SECRET: 'cs', CLAUDE_KEY: 'k', VERSION: { id: 'v1' }, ...env },
      serviceBindings: { ASSETS: assets, AI: { name: 'ai', entrypoint: 'AI' } } },
    { name: 'ai', modules: true, compatibilityDate: '2026-01-01', script: ai(heard) }] });
  await mf.ready;
  return Object.assign(s, { mf, kv: await mf.getKVNamespace('STORE', 'wall'), url: 'http://localhost:' + port, stop: () => mf.dispose() });
}

// a browser that signs in through a stand-in for Google's own page
export async function signIn(context, url) {
  await context.route(/fonts\.g/, r => r.abort());
  await context.route(/auth\/start/, async r => {
    const f = await r.fetch({ maxRedirects: 0 }), q = new URL(f.headers().location).searchParams;
    await r.fulfill({ status: 200, contentType: 'text/html', headers: { 'set-cookie': f.headers()['set-cookie'] }, body: `<a id="g" href="${q.get('redirect_uri')}?code=c&state=${q.get('state')}">go</a>` });
  });
  const page = await context.newPage(); page.setDefaultTimeout(8000);
  return { page, enter: async () => { await page.goto(url + '/auth/start'); await page.click('#g'); await page.waitForLoadState(); } };
}
