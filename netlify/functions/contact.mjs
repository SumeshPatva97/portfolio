// Contact form endpoint.
//   GET  /api/contact  returns a short-lived form token and the public reCAPTCHA key
//   POST /api/contact  checks the message and emails it to GMAIL_USER
// Needs GMAIL_USER and GMAIL_APP_PASSWORD.
// reCAPTCHA turns on when RECAPTCHA_SITE_KEY and RECAPTCHA_SECRET_KEY are also set.
import nodemailer from 'nodemailer';
import {
  captchaKeys, captchaPassed, checkToken, createToken, domainExists, looksLikeSpam, manyLines, oneLine, sameOrigin, underLimit, validEmail,
} from '../lib/guard.mjs';

const MAX_BODY = 30_000;

const reply = (status, text) =>
  new Response(text, {
    status,
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });

const refuse = (status, reason, text) => {
  console.warn('Refused:', reason);
  return reply(status, text);
};

export default async (request, context) => {
  const user = process.env.GMAIL_USER;
  const pass = process.env.GMAIL_APP_PASSWORD?.replace(/\s/g, '');
  if (!user || !pass) {
    console.error('GMAIL_USER or GMAIL_APP_PASSWORD is not set');
    return reply(500, 'Email is not configured.');
  }

  const captcha = captchaKeys();
  if (request.method === 'GET') {
    return Response.json(
      { token: createToken(), siteKey: captcha?.siteKey ?? null },
      { headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } },
    );
  }
  if (request.method !== 'POST') return reply(405, 'Method not allowed.');
  if (!sameOrigin(request)) return refuse(403, 'other origin', 'Please use the form on the website.');
  if (!request.headers.get('content-type')?.startsWith('application/x-www-form-urlencoded')) {
    return refuse(415, 'content type', 'Unsupported form data.');
  }
  if (Number(request.headers.get('content-length')) > MAX_BODY) return refuse(413, 'size', 'Your message is too long.');
  const body = await request.text();
  if (body.length > MAX_BODY) return refuse(413, 'size', 'Your message is too long.');

  const data = new URLSearchParams(body);
  const field = (key) => data.get(key) ?? '';

  // Hidden field: people never see it, so only bots fill it in. They are told it worked.
  if (field('company-site')) return refuse(200, 'hidden field', 'Message sent.');

  const token = checkToken(field('token'));
  if (token === 'expired') return refuse(403, token, 'The form was open for too long. Please send it again.');
  if (token !== 'ok') return refuse(403, `token ${token}`, 'Please reload the page and try again.');

  const name = oneLine(field('name'));
  const email = field('email').trim();
  const message = manyLines(field('message'));

  if (!name || name.length > 100) return refuse(400, 'name', 'Please enter your name, up to 100 characters.');
  if (!validEmail(email)) return refuse(400, 'email', 'Please enter a valid email address.');
  if (message.length < 10) return refuse(400, 'short message', 'Please write a message of at least 10 characters.');
  if (message.length > 5000) return refuse(400, 'long message', 'Please keep your message under 5000 characters.');
  if (looksLikeSpam({ name, message })) return refuse(400, 'spam', 'Please use no more than two links and no HTML.');
  if (!(await domainExists(email))) return refuse(400, 'email domain', 'Please check your email address. Its domain does not exist.');
  if (captcha) {
    try {
      if (!(await captchaPassed(field('g-recaptcha-response'), captcha.secret))) {
        return refuse(403, 'captcha', 'Please tick the reCAPTCHA box and send again.');
      }
    } catch (error) {
      console.error('reCAPTCHA check failed:', error.message);
      return reply(503, 'Your message could not be checked.');
    }
  }
  if (!(await underLimit(context?.ip ?? 'unknown'))) {
    return refuse(429, 'limit', 'Too many messages were sent. Please try again later.');
  }

  try {
    const transport = nodemailer.createTransport({
      host: 'smtp.gmail.com',
      port: 465,
      secure: true,
      auth: { user, pass },
      connectionTimeout: 8000,
      disableFileAccess: true,
      disableUrlAccess: true,
    });
    const info = await transport.sendMail({
      from: { name: 'Portfolio contact form', address: user },
      to: user,
      replyTo: { name, address: email },
      subject: `Portfolio message from ${name}`,
      text: `Name: ${name}\nEmail: ${email}\n\n${message}`,
    });
    console.log('Mail accepted:', info.response);
    return reply(200, 'Message sent.');
  } catch (error) {
    console.error('Mail failed:', error.code, error.message);
    return reply(502, 'Your message could not be sent.');
  }
};

// First line of defence, applied by Netlify before the code above runs.
export const config = {
  path: '/api/contact',
  rateLimit: { windowLimit: 10, windowSize: 60, aggregateBy: ['ip', 'domain'] },
};
