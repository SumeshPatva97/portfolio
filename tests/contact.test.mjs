// Run with: npm test. No real email is sent.
import assert from 'node:assert/strict';
import { beforeEach, mock, test } from 'node:test';

process.env.GMAIL_USER = 'owner@example.com';
process.env.GMAIL_APP_PASSWORD = 'test only';
const sent = [];
mock.module('nodemailer', { defaultExport: { createTransport: () => ({ sendMail: async (mail) => (sent.push(mail), { response: 'ok' }) }) } });
const missing = async (domain) => { if (domain === 'no-such-domain.com') throw Object.assign(new Error('gone'), { code: 'ENOTFOUND' }); return [{ exchange: 'mx' }]; };
mock.module('node:dns/promises', { namedExports: { resolveMx: missing, resolve4: missing } });
mock.method(console, 'warn', () => {});
mock.method(console, 'log', () => {});

const { default: contact } = await import('../netlify/functions/contact.mjs');
const { createToken, LIMITS, underLimit } = await import('../netlify/lib/guard.mjs');

const URL_ = 'https://site.example/api/contact';
let ip = 0;
const good = () => ({ name: 'Asha Rao', email: 'asha@example.com', message: 'Hello, I have a project for you.', token: createToken(Date.now() - 10_000) });
const post = (fields, { headers = {}, from = `10.0.0.${ip}` } = {}) =>
  contact(new Request(URL_, { method: 'POST', body: new URLSearchParams(fields), headers: { origin: 'https://site.example', ...headers } }), { ip: from });
beforeEach(() => { ip += 1; sent.length = 0; });

test('a normal message is emailed, and replies go to the sender', async () => {
  assert.equal((await post(good())).status, 200);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].to, 'owner@example.com');
  assert.equal(sent[0].replyTo.address, 'asha@example.com');
});

test('GET returns a token that is not usable straight away', async () => {
  const { token, siteKey } = await (await contact(new Request(URL_), {})).json();
  assert.equal(siteKey, null);
  assert.equal((await post({ ...good(), token })).status, 403);
});

const refused = [
  ['another website', {}, 403, { headers: { origin: 'https://evil.example' } }],
  ['a missing origin', {}, 403, { headers: { origin: '' } }],
  ['a missing token', { token: '' }, 403],
  ['a forged token', { token: `${Date.now() - 10_000}.abc.forged` }, 403],
  ['an expired token', { token: createToken(Date.now() - 3 * 3_600_000) }, 403],
  ['a filled hidden field', { 'company-site': 'x' }, 200],
  ['an empty name', { name: '  ' }, 400],
  ['a bad email', { email: 'asha@' }, 400],
  ['two email addresses', { email: 'a@example.com,b@example.com' }, 400],
  ['an email domain that does not exist', { email: 'a@no-such-domain.com' }, 400],
  ['a very short message', { message: 'hi' }, 400],
  ['a long message', { message: 'a'.repeat(5001) }, 400],
  ['a huge body', { message: 'a'.repeat(40_000) }, 413],
  ['many links', { message: 'see http://a.com http://b.com http://c.com' }, 400],
  ['link markup', { message: 'buy now [url=http://a.com]here[/url]' }, 400],
];
for (const [label, change, status, options] of refused) {
  test(`refuses ${label}`, async () => {
    assert.equal((await post({ ...good(), ...change }, options)).status, status);
    assert.equal(sent.length, 0);
  });
}

test('with reCAPTCHA keys set, only a solved check is emailed', async (t) => {
  process.env.RECAPTCHA_SITE_KEY = 'site';
  process.env.RECAPTCHA_SECRET_KEY = 'secret';
  t.after(() => { delete process.env.RECAPTCHA_SITE_KEY; delete process.env.RECAPTCHA_SECRET_KEY; });
  const google = t.mock.method(globalThis, 'fetch', async (url, { body }) => Response.json({ success: body.get('secret') === 'secret' && body.get('response') === 'solved' }));

  const shown = await (await contact(new Request(URL_), {})).text();
  assert.equal(JSON.parse(shown).siteKey, 'site');
  assert.ok(!shown.includes('secret'));
  assert.equal((await post(good())).status, 403);
  assert.equal((await post({ ...good(), 'g-recaptcha-response': 'wrong' })).status, 403);
  assert.equal(sent.length, 0);
  assert.equal((await post({ ...good(), 'g-recaptcha-response': 'solved' })).status, 200);
  assert.equal(sent.length, 1);
  google.mock.mockImplementation(async () => { throw new Error('offline'); });
  t.mock.method(console, 'error', () => {});
  assert.equal((await post({ ...good(), 'g-recaptcha-response': 'solved' })).status, 503);
  assert.equal(sent.length, 1);
});

test('line breaks in the name cannot add mail headers', async () => {
  await post({ ...good(), name: 'Asha\r\nBcc: victim@example.com' });
  assert.equal(sent[0].subject, 'Portfolio message from Asha Bcc: victim@example.com');
});

test('one visitor is limited per hour, others are not', async () => {
  const codes = [];
  for (let i = 0; i < LIMITS.ipPerHour + 1; i += 1) codes.push((await post(good(), { from: '9.9.9.9' })).status);
  assert.deepEqual(codes, [200, 200, 200, 429]);
  assert.equal((await post(good(), { from: '8.8.8.8' })).status, 200);
});

test('daily limits hold for one visitor and for everyone, and reset next day', async () => {
  const start = Date.parse('2030-01-01T00:00:00Z');
  let allowed = 0;
  for (let i = 0; i < 20; i += 1) allowed += await underLimit('7.7.7.7', start + i * 3_600_000) ? 1 : 0;
  assert.equal(allowed, LIMITS.ipPerDay);
  for (let i = 0; i < 100; i += 1) allowed += await underLimit(`6.6.6.${i}`, start + 1000) ? 1 : 0;
  assert.equal(allowed, LIMITS.everyonePerDay);
  assert.equal(await underLimit('7.7.7.7', start + 25 * 3_600_000), true);
});
