// Receives the contact form and emails it to GMAIL_USER.
// Needs two environment variables: GMAIL_USER and GMAIL_APP_PASSWORD.
import nodemailer from 'nodemailer';

const reply = (status, text) =>
  new Response(text, { status, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });

export default async (request) => {
  if (request.method !== 'POST') return reply(405, 'Method not allowed');

  let data;
  try {
    data = await request.formData();
  } catch {
    return reply(400, 'Invalid form data');
  }
  const field = (key) => String(data.get(key) ?? '').trim();

  // Hidden field: people never see it, so only bots fill it in.
  if (field('company-site')) return reply(200, 'Message sent');

  const name = field('name').replace(/\s+/g, ' ');
  const email = field('email');
  const message = field('message');

  if (!name || !message || !/^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/.test(email)) {
    return reply(400, 'Please fill in your name, a valid email and a message');
  }
  if (name.length > 100 || email.length > 200 || message.length > 5000) {
    return reply(400, 'Message is too long');
  }

  const user = process.env.GMAIL_USER;
  const pass = process.env.GMAIL_APP_PASSWORD?.replace(/\s/g, '');
  if (!user || !pass) {
    console.error('GMAIL_USER or GMAIL_APP_PASSWORD is not set');
    return reply(500, 'Email is not configured');
  }

  try {
    const transport = nodemailer.createTransport({
      host: 'smtp.gmail.com',
      port: 465,
      secure: true,
      auth: { user, pass },
      connectionTimeout: 8000,
    });
    const info = await transport.sendMail({
      from: { name: 'Portfolio contact form', address: user },
      to: user,
      replyTo: { name, address: email },
      subject: `Portfolio message from ${name}`,
      text: `Name: ${name}\nEmail: ${email}\n\n${message}`,
    });
    console.log('Mail accepted:', info.response);
    return reply(200, 'Message sent');
  } catch (error) {
    console.error('Mail failed:', error.code, error.message);
    return reply(502, 'Email could not be sent');
  }
};

export const config = {
  path: '/api/contact',
  rateLimit: { windowLimit: 5, windowSize: 60, aggregateBy: ['ip', 'domain'] },
};
