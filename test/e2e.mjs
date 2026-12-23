// npm test. Needs Chrome or Chromium: `npx playwright install chromium`, or point CHROME at one you have.
import { chromium } from 'playwright';
import { start, signIn, json, stamp, today } from './harness.mjs';

let failed = 0;
const ok = (name, pass, note = '') => { if (!pass) failed++; console.log(pass ? 'PASS' : 'FAIL', name, pass ? '' : note); };
const wait = ms => new Promise(r => setTimeout(r, ms));
const until = async (f, ms = 12000) => { const t = Date.now(); for (;;) { const v = await f(); if (v || Date.now() - t > ms) return v; await wait(100); } };
const text = t => json({ content: [{ type: 'text', text: t }], stop_reason: 'end_turn' });
const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });

async function door() {
  const s = await start({ port: 8801 });
  const post = (p, headers = {}) => fetch(s.url + p, { method: 'POST', headers: { origin: s.url, 'content-type': 'application/json', ...headers }, body: '{}' });
  for (const p of ['/cal', '/claude', '/say', '/hear', '/health', '/voice', '/voices', '/v']) ok('signed out: ' + p, (await post(p)).status === 401);
  for (const p of ['/app.js', '/config.js', '/bridge.js', '/w/hey.onnx']) ok('signed out: ' + p, (await fetch(s.url + p)).status === 401);
  ok('signed out: the page is a door', (await (await fetch(s.url)).text()).includes('Sign in with Google'));
  ok('a forged cookie is refused', (await post('/cal', { cookie: '__Host-wall=in:9999999999.AAAA' })).status === 401);
  for (const [name, who] of [['another account', { sub: 'x', email: 'someone@example.com', email_verified: true }], ['an unverified address', { sub: 'x', email: 'owner@example.com', email_verified: false }]]) {
    s.who = who; const c = await browser.newContext(), { page, enter } = await signIn(c, s.url); await enter();
    ok(name + ' is refused, even as the first to arrive', (await page.innerText('body')).includes('belongs') && !(await c.cookies()).some(k => k.name === '__Host-wall') && !await s.kv.get('owner'));
    await c.close();
  }
  await s.stop();
  for (const env of [{ SESSION_KEY: '' }, { SESSION_KEY: 'short' }, { OWNER_EMAIL: '' }]) {
    const q = await start({ port: 8802, env }), name = Object.keys(env)[0];
    ok(`nothing works with ${name} "${env[name]}"`, (await (await fetch(q.url)).text()).includes(name) && (await fetch(q.url + '/auth/start')).status === 200 && (await fetch(q.url + '/cal', { method: 'POST', headers: { origin: q.url } })).status === 503);
    await q.stop();
  }
}

async function screen() {
  const s = await start({ port: 8803 });
  s.add('06:00', '07:00', 'Gym'); s.add('08:00', '13:00', 'Focus block'); s.add('13:00', '14:00', 'Lunch'); s.add('14:00', '18:00', 'Acme');
  const guest = s.add('18:00', '19:00', 'Shared', { attendees: [{ self: true }, { email: 'x@example.com' }] });
  const hidden = s.add('19:00', '20:00', 'Hidden guests', { attendees: [{ self: true }], organizer: { email: 'x@example.com' } });
  const series = s.add('01:00', '02:00', 'Series', { recurrence: ['x'], status: 'cancelled' });
  const context = await browser.newContext({ viewport: { width: 1180, height: 788 }, permissions: ['microphone'] });
  const { page, enter } = await signIn(context, s.url), errors = []; let spoken = 0;
  page.on('pageerror', e => errors.push(e.message)); page.on('console', m => m.type() === 'error' && !/ERR_FAILED|status of/.test(m.text()) && errors.push(m.text()));
  context.on('response', r => { if (r.url().endsWith('/say') && r.ok()) spoken++; });
  await page.clock.install({ time: new Date(stamp(today + 'T10:12')) });
  await enter();
  const state = () => page.evaluate(() => document.getElementById('claude').dataset.s + ': ' + document.getElementById('say').textContent);
  const is = (re, ms) => until(async () => re.test(await state()), ms);
  const tap = name => page.click(`#acts button:has-text("${name}")`);
  const type = async words => { await page.evaluate(() => { document.getElementById('typed').hidden = false; }); await page.fill('#words', words); await page.press('#words', 'Enter'); await is(/^(done|error|choose)/); return state(); };
  const plan = () => JSON.stringify(s.events.map(e => [e.summary, e.start.dateTime, e.end.dateTime]).sort());

  ok('signing in lands on the calendar', await until(async () => (await page.innerText('body')).includes('Focus block')));
  const c = (await context.cookies()).find(k => k.name === '__Host-wall'); ok('the cookie is HttpOnly and Secure', c?.httpOnly && c.secure);
  ok('the Google token is encrypted', !(await s.kv.get('refresh')).includes('RT'));
  const cookie = '__Host-wall=' + c.value, post = (p, b, h = {}) => fetch(s.url + p, { method: 'POST', headers: { origin: s.url, 'content-type': 'application/json', cookie, ...h }, body: JSON.stringify(b) });
  ok('another site is refused', (await post('/cal', {}, { origin: 'https://evil.example' })).status === 403);
  for (const [name, id, code] of [['an event with guests', guest.id, 'has_guests'], ['an event with a hidden guest list', hidden.id, 'has_guests'], ['a whole series', series.id, 'whole_series']]) ok(name + ' is left alone', (await (await post('/cal', { tool: 'delete_event', input: { eventId: id } })).json()).code === code);

  const before = plan();
  await page.click('#talk'); await is(/^choose/, 20000);
  ok('voice: a clash asks first and writes nothing', /^choose/.test(await state()) && plan() === before, await state());
  ok('voice: it speaks, then listens for the answer', await is(/^listening/, 8000) && spoken > 0, await state());
  await page.click('#acts button'); await is(/^done/);
  ok('voice: the choice is saved', s.events.some(e => e.summary === 'Break'), await state());
  await tap('Undo'); await is(/Undone/); ok('undo puts everything back exactly', plan() === before);

  s.claude = () => text('```json\n{"ops":[{"op":"add","title":"Dentist","start":"' + today + 'T20:00","end":"' + today + 'T21:00"}]}\n```');
  await type('dentist at eight tonight'); ok('Claude adds an event', s.events.some(e => e.summary === 'Dentist'), await state());
  ok('the prompt uses the categories from config.js', s.asked.messages[0].content.includes('Acme, Northwind'));
  let k = 0; s.claude = () => k++ ? json({ content: [{ type: 'web_search_tool_result', content: k === 2 ? { error_code: 'unavailable' } : [{ type: 'web_search_result' }] }, { type: 'text', text: 'Rain tonight.' }], stop_reason: 'end_turn' }) : text('{"ask":true,"search":true}');
  await type('is the shop open tonight?'); ok('a failed web search is tried again', k === 3 && (await state()).includes('Rain tonight'), k + await state());
  s.claude = () => json({ error: { type: 'authentication_error' } }, 401); ok('a bad key fails softly', /^error/.test(await type('move gym to five')));
  ok('nobody is ever notified', s.calls.filter(x => /^(POST|PATCH|DELETE)/.test(x)).every(x => x.endsWith('quiet')));

  await page.clock.runFor(4000); await wait(500);
  const kept = await Promise.all((await s.kv.list()).keys.map(x => s.kv.get(x.name)));
  ok('no event titles are stored', !/Gym|Focus|Dentist|Acme|Lunch/.test(kept.join()));
  await page.goto(s.url + '/voices'); ok('the voice page lists voices', await until(() => page.evaluate(() => document.querySelectorAll('.v').length === 3 && !!document.querySelector('.v.on'))));
  await page.click('.v:not(.on) .u'); ok('a voice can be picked', await until(async () => await s.kv.get('voice') === 'cordelia'));
  ok('no page errors', !errors.length, errors.join(' | '));
  await context.close(); await s.stop();
}

try { await Promise.all([door(), screen()]); } catch (e) { failed++; console.error(e); }
await browser.close(); console.log(failed ? failed + ' failed' : 'All passed'); process.exit(failed ? 1 : 0);
