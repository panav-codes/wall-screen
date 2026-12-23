// The Worker behind the wall screen: serves the page to one signed-in person, and talks to Google Calendar, Claude and Workers AI for it.
// Calendar events are never stored or logged. KV holds: the encrypted Google token, the owner's Google id, the chosen voice, daily counts, result codes.
// Bindings: STORE (KV), AI, ASSETS, VERSION. Secrets: OWNER_EMAIL, SESSION_KEY, GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, CLAUDE_KEY.
import '../public/config.js';
const { place: PLACE, categories } = globalThis.WALL, TZ = PLACE.timezone;
const YEAR = 31536000, SCOPE = 'openid email https://www.googleapis.com/auth/calendar.events';
const enc = new TextEncoder(), dec = new TextDecoder();
const b64 = u => btoa(String.fromCharCode(...new Uint8Array(u))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const un64 = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
const rand = n => b64(crypto.getRandomValues(new Uint8Array(n)));
const sha = async s => crypto.subtle.digest('SHA-256', enc.encode(s));
const bad = (code, status) => Response.json({ code }, { status, headers: { 'cache-control': 'no-store' } });
class Err extends Error { constructor(code, status) { super(code); this.code = code; this.status = status || 502; } }

/* ---- session: a signed cookie, only ever given to the owner ---- */
const mac = async (env, use) => crypto.subtle.importKey('raw', await sha('sign:' + env.SESSION_KEY), { name: 'HMAC', hash: 'SHA-256' }, false, [use]);
const sign = async (env, text) => text + '.' + b64(await crypto.subtle.sign('HMAC', await mac(env, 'sign'), enc.encode(text)));
async function unsign(env, v) {
  const i = (v || '').lastIndexOf('.'); if (i < 1) return null;
  try { return await crypto.subtle.verify('HMAC', await mac(env, 'verify'), un64(v.slice(i + 1)), enc.encode(v.slice(0, i))) ? v.slice(0, i) : null; } catch { return null; }
}
const cookie = (req, n) => ((req.headers.get('cookie') || '').split(/;\s*/).find(c => c.startsWith(n + '=')) || '').slice(n.length + 1);
const setCookie = (n, v, age) => n + '=' + v + '; Path=/; Max-Age=' + age + '; HttpOnly; Secure; SameSite=Lax';
const newSession = async env => setCookie('__Host-wall', await sign(env, 'in:' + (Math.floor(Date.now() / 1000) + YEAR)), YEAR);
const signedIn = async (req, env) => { const v = await unsign(env, cookie(req, '__Host-wall')); return !!v && v.startsWith('in:') && +v.slice(3) > Date.now() / 1000; };

/* ---- the Google token, encrypted at rest ---- */
const box = async env => crypto.subtle.importKey('raw', await sha('box:' + env.SESSION_KEY), 'AES-GCM', false, ['encrypt', 'decrypt']);
async function put(env, k, text, opt) { const iv = crypto.getRandomValues(new Uint8Array(12)); await env.STORE.put(k, b64(iv) + '.' + b64(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await box(env), enc.encode(text))), opt); }
async function get(env, k) { const v = await env.STORE.get(k); if (!v) return null; const [iv, c] = v.split('.'); try { return dec.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: un64(iv) }, await box(env), un64(c))); } catch { return null; } }
const tokenCall = (env, f) => fetch('https://oauth2.googleapis.com/token', { method: 'POST', body: new URLSearchParams({ client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET, ...f }) });
let live = null;
async function access(env, fresh) {
  if (!fresh && live && live.until > Date.now()) return live.token;
  if (!fresh) { const c = await get(env, 'access'); if (c) { const j = JSON.parse(c); if (j.until > Date.now()) { live = j; return j.token; } } }
  const refresh = await get(env, 'refresh'); if (!refresh) throw new Err('needs_reauth', 409);
  const r = await tokenCall(env, { grant_type: 'refresh_token', refresh_token: refresh }), j = await r.json().catch(() => ({}));
  if (!r.ok) throw j.error === 'invalid_grant' ? new Err('needs_reauth', 409) : new Err('google_token');
  live = { token: j.access_token, until: Date.now() + (j.expires_in - 120) * 1000 };
  await put(env, 'access', JSON.stringify(live), { expirationTtl: 3600 });
  return live.token;
}

/* ---- Google Calendar, primary only ---- */
const F = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
const LOCAL = /^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d)?$/;
function utc(s) { // wall time to a UTC stamp
  if (!LOCAL.test(s)) throw new Err('bad_time', 400);
  const asUtc = x => Date.parse(x.slice(0, 16) + ':00Z'), wall = t => { const o = {}; for (const p of F.formatToParts(t)) o[p.type] = p.value; return o.year + '-' + o.month + '-' + o.day + 'T' + o.hour + ':' + o.minute; };
  let t = asUtc(s); for (let i = 0; i < 2; i++) t += asUtc(s) - asUtc(wall(t));
  return new Date(t).toISOString();
}
async function google(env, method, path, query, body, retried) {
  const r = await fetch('https://www.googleapis.com/calendar/v3/calendars/primary/events' + path + '?' + new URLSearchParams(query), { method, headers: { authorization: 'Bearer ' + await access(env, retried), ...(body ? { 'content-type': 'application/json' } : {}) }, body: body && JSON.stringify(body) });
  if (r.status === 401 && !retried) return google(env, method, path, query, body, true);
  if (r.status === 204) return {};
  if (!r.ok) { const j = await r.json().catch(() => ({})); throw new Err('google_' + r.status + '_' + String(j.error?.errors?.[0]?.reason || '').replace(/\W/g, '').slice(0, 40)); }
  return r.json();
}
const EV = 'id,summary,status,start,end,colorId,recurringEventId,organizer(self),attendees(self,resource,responseStatus)';
const when = (i, k) => { if (!LOCAL.test(i[k])) throw new Err('bad_time', 400); return { dateTime: i[k].length === 16 ? i[k] + ':00' : i[k], timeZone: TZ, date: null }; };
async function mine(env, id) { // the two standing rules, checked again here: nobody else's event, never a whole series
  if (!/^[a-z0-9_]{1,1024}$/i.test(id || '')) throw new Err('bad_id', 400);
  const e = await google(env, 'GET', '/' + id, { fields: 'id,recurrence,organizer(self),attendees(self,resource)' });
  if (e.recurrence) throw new Err('whole_series', 403);
  if ((e.attendees || []).some(a => !a.self && !a.resource) || (e.organizer && !e.organizer.self)) throw new Err('has_guests', 403);
  return '/' + id;
}
async function cal(env, { tool, input: i = {} }) {
  if (tool === 'list_events') {
    const q = [['timeMin', utc(i.startTime)], ['timeMax', utc(i.endTime)], ['timeZone', TZ], ['singleEvents', 'true'], ['orderBy', 'startTime'], ['maxResults', '250'], ['fields', 'nextPageToken,items(' + EV + ')'], ...['default', 'focusTime', 'outOfOffice', 'fromGmail'].map(t => ['eventTypes', t])];
    if (i.pageToken) q.push(['pageToken', String(i.pageToken)]);
    const j = await google(env, 'GET', '', q); return { events: j.items || [], nextPageToken: j.nextPageToken };
  }
  const quiet = { sendUpdates: 'none', fields: 'id' }, title = i.summary === undefined ? {} : { summary: String(i.summary).slice(0, 200) };
  if (tool === 'create_event') return google(env, 'POST', '', quiet, { ...title, start: when(i, 'startTime'), end: when(i, 'endTime') });
  if (tool === 'update_event') return google(env, 'PATCH', await mine(env, i.eventId), quiet, { ...title, start: when(i, 'startTime'), end: when(i, 'endTime') });
  if (tool === 'delete_event') return google(env, 'DELETE', await mine(env, i.eventId), { sendUpdates: 'none' });
  throw new Err('unknown_tool', 400);
}

/* ---- Claude ---- */
async function count(env, what, max) { const k = 'n:' + what + ':' + new Date().toISOString().slice(0, 10), n = +(await env.STORE.get(k).catch(() => 0)) || 0; if (n >= max) throw new Err('rate_limited', 429); await env.STORE.put(k, String(n + 1), { expirationTtl: 172800 }).catch(() => {}); }
// searches directly, not from inside code Claude writes first: one less thing to break
const WEB = [{ type: 'web_search_20260318', name: 'web_search', max_uses: 3, allowed_callers: ['direct'], user_location: { type: 'approximate', ...PLACE } }];
async function turn(env, messages, web) {
  const blocks = [];
  for (let i = 0; i < 3; i++) {
    const r = await fetch('https://api.anthropic.com/v1/messages', { method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': env.CLAUDE_KEY, 'anthropic-version': '2026-10-21', 'anthropic-beta': 'server-side-fallback-2026-07-01' },
      body: JSON.stringify({ model: env.MODEL || 'claude-opus-5-6', max_tokens: 8000, output_config: { effort: 'low' }, fallbacks: 'default', messages, ...(web ? { tools: WEB } : {}) }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw r.status === 429 ? new Err('rate_limited', 429) : new Err('claude_' + r.status + '_' + String(j.error?.type || '').slice(0, 40));
    blocks.push(...(j.content || []));
    if (j.stop_reason === 'pause_turn') { messages = [...messages, { role: 'assistant', content: j.content }]; continue; }
    if (j.stop_reason === 'refusal') throw new Err('refused');
    break;
  }
  return blocks;
}
async function claude(env, b) {
  if (!env.CLAUDE_KEY) throw new Err('no_key', 503);
  await count(env, 'claude', 300);
  const first = b.prompt ? [{ role: 'user', content: String(b.prompt).slice(0, 60000) }] : (b.messages || []).slice(-8).map(m => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: String(m.content).slice(0, 8000) }));
  let blocks; const tried = [];
  for (;;) {
    blocks = await turn(env, first, b.web); if (!b.web) break;
    // a failed search comes back as a normal reply that says so: look at the results themselves, and search again rather than read out the failure
    const res = blocks.filter(x => x.type === 'web_search_tool_result'), err = res.find(x => !Array.isArray(x.content));
    if (res.some(x => Array.isArray(x.content) && x.content.length) || (res.length && !err)) break;
    tried.push(err ? String(err.content?.error_code || 'unknown').slice(0, 30) : 'none');
    if (tried.length > (err ? 2 : 1)) { if (err) throw new Err('search_' + tried[tried.length - 1]); break; }
    await new Promise(d => setTimeout(d, 700 * tried.length));
  }
  const from = blocks.findLastIndex(x => x.type === 'web_search_tool_result') + 1, texts = blocks.slice(from).filter(x => x.type === 'text'), seen = new Map();
  for (const t of texts) for (const c of t.citations || []) if (c.url && !seen.has(c.url)) seen.set(c.url, { url: c.url, title: c.title || c.url });
  const text = texts.map(t => t.text).join('').trim(); if (!text) throw new Err('empty');
  return { text, sources: [...seen.values()].slice(0, 3), ...(tried.length ? { tried } : {}) };
}

/* ---- hearing: the sound is turned into words and dropped ---- */
async function hear(env, req) {
  const buf = new Uint8Array(await req.arrayBuffer()); if (buf.length < 1000 || buf.length > 700000) throw new Err('size', 413);
  await count(env, 'hear', 400);
  // Nova answers in about 0.6 s where Whisper took 2 s; Whisper steps in if it fails or hears nothing
  try {
    const n = await env.AI.run('@cf/deepgram/nova-3', { audio: { body: new Response(buf).body, contentType: 'audio/wav' }, language: 'en', punctuate: true, keyterm: 'Claude' }), j = n instanceof Response ? await n.json() : n;
    const t = j?.results?.channels?.[0]?.alternatives?.[0]?.transcript; if (t) return { text: t };
  } catch (e) { console.log('nova', e.name); }
  let s = ''; for (let i = 0; i < buf.length; i += 8192) s += String.fromCharCode(...buf.subarray(i, i + 8192));
  const r = await env.AI.run('@cf/openai/whisper-large-v3-turbo', { audio: btoa(s), language: 'en', vad_filter: true, condition_on_previous_text: false, initial_prompt: 'Calendar changes: ' + categories.map(c => c.name).join(', ') + ', gym, focus block, break.' });
  return { text: r.text || '' };
}

/* ---- speaking: the pick lives in KV and is made on /voices ---- */
const VOICES = { delia: 'Light and breathy, young', cordelia: 'Warm and gentle, young', pandora: 'Calm and breathy, British' };
async function say(env, b) {
  const speaker = Object.hasOwn(VOICES, b.v || '') ? b.v : (await env.STORE.get('voice', { cacheTtl: 60 })) || 'delia';
  const text = String(b.text || '').slice(0, 320); if (!text) throw new Err('empty', 400);
  await count(env, 'say', 150);
  const r = await env.AI.run('@cf/deepgram/aura-2-en', { text, speaker, encoding: 'linear16', container: 'none', sample_rate: 48000 });
  return new Response(r instanceof Response ? r.body : r, { headers: { 'content-type': 'application/octet-stream', 'cache-control': 'no-store' } });
}

/* ---- the files "Hey Claude" runs on, fixed versions only, checked, kept in KV after the first fetch ---- */
const NPM = 'https://cdn.jsdelivr.net/npm/', FILES = {
  'ort.mjs': [NPM + 'onnxruntime-web@1.31.1/dist/ort.wasm.bundle.min.mjs', '51bd7168175767324ab0acfcfc4ca94a096a3826e3ebac9ccc4f195eb865f8dd', 'text/javascript'],
  'ort.wasm': [NPM + 'onnxruntime-web@1.31.1/dist/ort-wasm-simd-threaded.wasm', '4b884c203b0fa48d057be3332c65513ff85aa3c5bddd6946acc0fab7ecda001d', 'application/wasm'],
  'mel.onnx': [NPM + 'openwakeword-wasm-browser@0.1.1/models/melspectrogram.onnx', 'ba2b0e0f8b7b875369a2c89cb13360ff53bac436f2895cced9f479fa65eb176f', 'application/octet-stream'],
  'emb.onnx': [NPM + 'openwakeword-wasm-browser@0.1.1/models/embedding_model.onnx', '70d164290c1d095d1d4ee149bc5e00543250a7316b59f31d056cff7bd3075c1f', 'application/octet-stream'],
  'hey.onnx': ['https://huggingface.co/gdiamos/hey-claude/resolve/0dea8e4d7c7814a8f6d6168e41bff70f7d8858e6/hey_claude.onnx', 'fe44a8d9c90f55b15b833ed63b97c6be1567d7a77129dd4e0e5fa3f73b23a8b4', 'application/octet-stream'] };
async function file(env, name) {
  const f = Object.hasOwn(FILES, name) && FILES[name]; if (!f) return new Response('Not found', { status: 404 });
  const head = { 'content-type': f[2], 'cache-control': 'private, max-age=31536000, immutable', 'x-content-type-options': 'nosniff' };
  if (name === 'ort.wasm') { const r = await fetch(f[0], { cf: { cacheEverything: true, cacheTtl: 31536000 } }); return r.ok ? new Response(r.body, { headers: head }) : new Response('Not ready', { status: 502 }); } // 15 MB: passed straight through, the page checks it
  const k = 'w:' + f[1].slice(0, 16); let b = await env.STORE.get(k, 'arrayBuffer');
  if (!b) {
    const r = await fetch(f[0]); if (!r.ok) return new Response('Not ready', { status: 502 });
    b = await r.arrayBuffer(); const h = [...new Uint8Array(await crypto.subtle.digest('SHA-256', b))].map(x => x.toString(16).padStart(2, '0')).join('');
    if (h !== f[1]) return new Response('Changed', { status: 502 });
    await env.STORE.put(k, b).catch(() => {});
  }
  return new Response(b, { headers: head });
}

/* ---- sign-in ---- */
const HEAD = { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'referrer-policy': 'no-referrer', 'x-content-type-options': 'nosniff', 'permissions-policy': 'microphone=(self)',
  'content-security-policy': "default-src 'none'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self'; img-src 'self'; manifest-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'" };
const door = (say, link) => new Response('<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>Wall screen</title><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><meta name="apple-mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-title" content="Wall screen"><meta name="apple-mobile-web-app-status-bar-style" content="black"><link rel="manifest" href="/manifest.json"><link rel="apple-touch-icon" href="/icon.png"><style>body{margin:0;height:100vh;display:grid;place-content:center;justify-items:center;gap:32px;padding:32px;background:#0c0b0d;color:#f1ece4;font:600 24px/1.35 system-ui;text-align:center}a{background:#e8703f;color:#140a05;text-decoration:none;font-size:28px;font-weight:700;padding:26px 44px;border-radius:20px}</style></head><body><div>' + say + '</div>' + (link ? '<a href="' + link + '">Sign in with Google</a>' : '') + '</body></html>', { headers: HEAD });
// without these the lock on the door means nothing, so nothing works until they are set
const missing = env => [['SESSION_KEY', 32], ['OWNER_EMAIL', 3], ['GOOGLE_CLIENT_ID', 1], ['GOOGLE_CLIENT_SECRET', 1]].filter(([k, n]) => String(env[k] || '').trim().length < n).map(([k]) => k);
async function start(url, env) {
  const state = rand(24), verifier = rand(48), q = { client_id: env.GOOGLE_CLIENT_ID, redirect_uri: url.origin + '/auth/callback', response_type: 'code', scope: SCOPE, access_type: 'offline', state, code_challenge: b64(await sha(verifier)), code_challenge_method: 'S256' };
  if (url.searchParams.has('again') || !await env.STORE.get('refresh')) q.prompt = 'consent';
  return new Response(null, { status: 302, headers: { location: 'https://accounts.google.com/o/oauth2/v2/auth?' + new URLSearchParams(q), 'cache-control': 'no-store', 'set-cookie': setCookie('__Host-go', await sign(env, state + ':' + verifier), 900) } });
}
async function callback(req, url, env) {
  const [state, verifier] = (await unsign(env, cookie(req, '__Host-go')) || '').split(':'), p = url.searchParams;
  if (!state || state !== p.get('state')) return door('That sign-in ran out of time.', '/auth/start');
  if (!p.get('code')) return door('Google didn&rsquo;t finish the sign-in.', '/auth/start');
  const r = await tokenCall(env, { grant_type: 'authorization_code', code: p.get('code'), redirect_uri: url.origin + '/auth/callback', code_verifier: verifier }), j = await r.json().catch(() => ({}));
  if (!r.ok || !j.id_token) return door('Google didn&rsquo;t accept that sign-in.', '/auth/start');
  const who = JSON.parse(dec.decode(un64(j.id_token.split('.')[1]))); // straight from Google over TLS, so no signature check needed
  if (who.aud !== env.GOOGLE_CLIENT_ID || !who.sub) return door('Google didn&rsquo;t accept that sign-in.', '/auth/start');
  if (who.email_verified !== true || String(who.email || '').toLowerCase() !== env.OWNER_EMAIL.trim().toLowerCase()) return door('This screen belongs to someone else.');
  const owner = await env.STORE.get('owner');
  if (owner && owner !== who.sub) return door('This screen belongs to someone else.');
  if (!(j.scope || '').includes('calendar.events')) return door('The calendar box wasn&rsquo;t ticked. Sign in again and tick it.', '/auth/start?again=1');
  if (!j.refresh_token && !await env.STORE.get('refresh')) return door('One more time, please.', '/auth/start?again=1');
  if (!owner) await env.STORE.put('owner', who.sub);
  if (j.refresh_token) await put(env, 'refresh', j.refresh_token);
  live = { token: j.access_token, until: Date.now() + (j.expires_in - 120) * 1000 }; await put(env, 'access', JSON.stringify(live), { expirationTtl: 3600 });
  const h = new Headers({ location: '/', 'cache-control': 'no-store' }); h.append('set-cookie', await newSession(env)); h.append('set-cookie', setCookie('__Host-go', '', 0));
  return new Response(null, { status: 302, headers: h });
}

const PUBLIC = ['/icon.png', '/manifest.json'], PAGE = ['/style.css', '/config.js', '/voice.js', '/bridge.js', '/app.js', '/voices.js'];
const asset = (env, path) => env.ASSETS.fetch(new Request('https://assets.local' + path));
export default {
  async fetch(req, env) {
    const url = new URL(req.url), p = url.pathname, gaps = missing(env);
    if (req.method === 'GET' && PUBLIC.includes(p)) return asset(env, p);
    if (gaps.length) return req.method === 'GET' ? door('Nearly ready. Still to set: ' + gaps.join(', ')) : bad('not_set_up', 503);
    if (req.method === 'GET') {
      if (p === '/auth/start') return start(url, env);
      if (p === '/auth/callback') return callback(req, url, env);
      const inside = await signedIn(req, env);
      if (p.startsWith('/w/')) return inside ? file(env, p.slice(3)) : new Response('Sign in first', { status: 401 });
      if (PAGE.includes(p)) {
        if (!inside) return new Response('Sign in first', { status: 401 });
        const r = await asset(env, p), h = new Headers(r.headers); h.set('cache-control', 'no-cache'); h.set('x-content-type-options', 'nosniff');
        return new Response(r.body, { status: r.status, headers: h });
      }
      if (p !== '/' && p !== '/voices') return new Response('Not found', { status: 404 });
      if (!inside) return door('Your wall screen', '/auth/start');
      const r = await asset(env, p === '/' ? '/index.html' : '/voices.html');
      return new Response(r.body, { status: r.status, headers: { ...HEAD, 'set-cookie': await newSession(env) } });
    }
    if (req.method !== 'POST') return bad('method', 405);
    if (req.headers.get('origin') !== url.origin) return bad('origin', 403);
    if (!await signedIn(req, env)) return bad('signed_out', 401);
    try {
      if (p === '/hear') return Response.json(await hear(env, req));
      const raw = await req.text(); if (raw.length > 100000) return bad('too_big', 413);
      let b; try { b = JSON.parse(raw); } catch { return bad('bad_json', 400); }
      if (p === '/cal') return Response.json(await cal(env, b), { headers: { 'cache-control': 'no-store' } });
      if (p === '/v') return Response.json({ v: env.VERSION?.id || '' }); // changes with every deploy, so the page knows to reload
      if (p === '/voices') return Response.json({ now: (await env.STORE.get('voice')) || 'delia', all: VOICES });
      if (p === '/voice') { if (!Object.hasOwn(VOICES, b.v || '')) return bad('voice', 400); await env.STORE.put('voice', b.v); return Response.json({ v: b.v }); }
      if (p === '/say') return await say(env, b);
      if (p === '/claude') return Response.json(await claude(env, b));
      if (p === '/health') { const id = String(b.id || '').replace(/[^a-z0-9]/g, '').slice(0, 12); if (id && raw.length < 3000) await env.STORE.put('results:' + id, raw, { expirationTtl: 2592000 }); return new Response(null, { status: 204 }); }
      return bad('not_found', 404);
    } catch (e) { console.log('failed', p, e.code || e.name); return bad(e.code || 'error', e.status || 502); }
  },
};
