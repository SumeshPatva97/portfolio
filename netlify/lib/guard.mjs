// Spam and abuse checks for the contact form.
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { resolveMx, resolve4 } from 'node:dns/promises';
import { getStore } from '@netlify/blobs';

const MINUTE = 60_000;
export const TOKEN_MIN_AGE = 3_000;
export const TOKEN_MAX_AGE = 120 * MINUTE;
export const LIMITS = { ipPerHour: 3, ipPerDay: 8, everyonePerDay: 60 };

// The signing key comes from the mail password, so there is no extra setting to manage.
const key = () => createHash('sha256').update(`contact-form:${process.env.GMAIL_APP_PASSWORD}`).digest();
const sign = (text) => createHmac('sha256', key()).update(text).digest('base64url');

// ---- Form token: proves the page was opened first, and how long ago.
export function createToken(now = Date.now()) {
  const body = `${now}.${randomBytes(9).toString('base64url')}`;
  return `${body}.${sign(body)}`;
}

export function checkToken(token, now = Date.now()) {
  const parts = String(token).split('.');
  if (parts.length !== 3) return 'missing';
  const expected = Buffer.from(sign(`${parts[0]}.${parts[1]}`));
  const given = Buffer.from(parts[2]);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return 'invalid';
  const age = now - Number(parts[0]);
  if (age < TOKEN_MIN_AGE) return 'too-fast';
  if (age > TOKEN_MAX_AGE) return 'expired';
  return 'ok';
}

// ---- Browsers always send Origin with a form post. It must be this site.
export function sameOrigin(request) {
  try {
    return new URL(request.headers.get('origin')).host === new URL(request.url).host;
  } catch {
    return false;
  }
}

// ---- Content checks
export const oneLine = (text) => text.replace(/[\p{Cc}\u200b\u202a-\u202e\u2066-\u2069\s]+/gu, ' ').trim();
export const manyLines = (text) =>
  text.replace(/\r\n?/g, '\n').replace(/[^\P{Cc}\n\t]/gu, '').replace(/\n{4,}/g, '\n\n\n').trim();

export const validEmail = (email) =>
  email.length <= 200 && /^[a-z0-9._%+'-]+@(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/i.test(email);

const LINK = /https?:\/\/|www\./gi;
export function looksLikeSpam({ name, message }) {
  if (name.match(LINK)) return true;
  if ((message.match(LINK) ?? []).length > 2) return true;
  return /\[(?:url|link)[=\]]|<a\s|<script|<iframe/i.test(message);
}

// Only a domain that certainly does not exist is refused. Lookup problems are ignored.
export async function domainExists(email) {
  const domain = email.split('@')[1];
  const timeout = new Promise((resolve) => setTimeout(resolve, 2_000, true).unref());
  const gone = (error) => ['ENOTFOUND', 'ENODATA'].includes(error.code);
  const lookup = resolveMx(domain).then(
    (records) => records.some((record) => record.exchange),
    (error) => (gone(error) ? resolve4(domain).then(() => true, (other) => !gone(other)) : true),
  );
  return Promise.race([lookup, timeout]);
}

// ---- Google reCAPTCHA v2. It is on only when both keys are set.
export const captchaKeys = () => {
  const { RECAPTCHA_SITE_KEY: siteKey, RECAPTCHA_SECRET_KEY: secret } = process.env;
  return siteKey && secret ? { siteKey, secret } : null;
};

export async function captchaPassed(answer, secret) {
  if (!answer || answer.length > 8_000) return false;
  const response = await fetch('https://www.google.com/recaptcha/api/siteverify', {
    method: 'POST',
    body: new URLSearchParams({ secret, response: answer }),
    signal: AbortSignal.timeout(5_000),
  });
  if (!response.ok) throw new Error(`reCAPTCHA answered ${response.status}`);
  const result = await response.json();
  if (!result.success) console.warn('reCAPTCHA refused:', result['error-codes']);
  return result.success === true;
}

// ---- Hourly and daily limits. IP addresses are stored only as a keyed hash, for one day.
const memory = new Map();
const memoryStore = {
  get: async (name) => memory.get(name) ?? null,
  setJSON: async (name, value) => void memory.set(name, value),
  list: async () => ({ blobs: [...memory.keys()].map((name) => ({ key: name })) }),
  delete: async (name) => void memory.delete(name),
};

function openStore() {
  try {
    return getStore({ name: 'contact-limits', consistency: 'strong' });
  } catch {
    return memoryStore; // local preview, where Netlify storage does not exist
  }
}

async function count(store, ip, now) {
  const day = new Date(now).toISOString().slice(0, 10);
  const ipKey = `${day}/ip-${sign(`ip:${ip}`).slice(0, 24)}`;
  const allKey = `${day}/all`;
  const [times, total] = await Promise.all([
    store.get(ipKey, { type: 'json' }).then((value) => value ?? []),
    store.get(allKey, { type: 'json' }).then((value) => value ?? 0),
  ]);

  if (total >= LIMITS.everyonePerDay) return false;
  if (times.length >= LIMITS.ipPerDay) return false;
  if (times.filter((time) => now - time < 60 * MINUTE).length >= LIMITS.ipPerHour) return false;

  await Promise.all([store.setJSON(ipKey, [...times, now]), store.setJSON(allKey, total + 1)]);

  if (total === 0) {
    const { blobs } = await store.list();
    await Promise.all(blobs.filter(({ key: name }) => !name.startsWith(day)).map(({ key: name }) => store.delete(name)));
  }
  return true;
}

export async function underLimit(ip, now = Date.now()) {
  try {
    return await count(openStore(), ip, now);
  } catch (error) {
    console.error('Limit storage failed, using memory:', error.message);
    return count(memoryStore, ip, now);
  }
}
