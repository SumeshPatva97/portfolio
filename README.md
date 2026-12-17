# Sumesh Patva – Portfolio

My portfolio site, with a contact form that emails me through a serverless function.

**Live:** https://sumesh-patva.netlify.app

Built with HTML, CSS and JavaScript, Netlify Functions, Nodemailer and Google reCAPTCHA v2.

## Project structure

| Path | What it holds |
|---|---|
| `public/` | The website. Only this folder is published. |
| `netlify/functions/contact.mjs` | Contact form endpoint, `/api/contact` |
| `netlify/lib/guard.mjs` | Spam and abuse checks used by the endpoint |
| `netlify.toml` | Netlify settings and browser security headers |
| `dev-server.mjs` | Local preview server |
| `tests/` | Automated tests for the contact form |

## Contact form security

Every message goes through these checks on the server. If one fails, no email is sent.

### Bots and spam

| Check | What it does |
|---|---|
| Google reCAPTCHA v2 | The visitor ticks "I'm not a robot", and the server confirms the answer with Google. |
| Hidden field | People never see this field. If it is filled in, the sender is a bot and the message is dropped. |
| Signed form token | Shows that the form was opened first. It is refused if changed, if used within 3 seconds, or after 2 hours. |
| Spam content | Refuses links in the name, more than two links in the message, and common HTML or BBCode link spam. |
| Email address | Checks the format, and refuses domains that do not exist. |

### Message limits

| Limit | Value |
|---|---|
| Requests from one IP address | 10 per minute |
| Messages from one IP address | 3 per hour, 8 per day |
| Messages from all visitors together | 60 per day |

Netlify applies the per-minute limit before the function runs. The other counts are kept in Netlify Blobs, and days follow UTC.

### Request and email safety

- Only form posts sent from this website are accepted.
- Requests over 30,000 characters are refused. Names can have up to 100 characters and messages 10 to 5,000.
- Line breaks and control characters are removed from the name, so it cannot add extra email headers.
- Messages are sent as plain text, and only to the site owner's address.

### Browser protection

`netlify.toml` sets these headers on the site's pages:

- `Content-Security-Policy` limits where scripts, frames, fonts and other content can load from.
- `X-Frame-Options` stops other sites from showing this one inside a frame.
- `X-Content-Type-Options`, `Referrer-Policy` and `Permissions-Policy` limit file type guessing, shared referrer details, and camera, microphone, location and payment access.

### Privacy and secrets

- The message limits store IP addresses only as keyed hashes. Old entries are deleted when the first message of a new day arrives.
- The reCAPTCHA script loads only when a visitor scrolls near the form.
- Passwords and secret keys are kept in environment variables, never in this repository.

### Responses

| Status | Meaning |
|---|---|
| 200 | Message sent (also returned to bots caught by the hidden field) |
| 400 | A field is missing or invalid, or the message looks like spam |
| 403 | Wrong origin, invalid or expired token, or reCAPTCHA not passed |
| 405, 413, 415 | Wrong method, too large, or wrong content type |
| 429 | Too many messages or requests |
| 500, 502, 503 | Email not configured, email failed, or Google could not be reached |

## Environment variables

Set these in Netlify under **Project configuration → Environment variables**, and in a local `.env` file. Git ignores `.env`.

| Name | Required | Value |
|---|---|---|
| `GMAIL_USER` | Yes | Gmail address that sends and receives the messages |
| `GMAIL_APP_PASSWORD` | Yes | Google app password for that account |
| `RECAPTCHA_SITE_KEY` | No | reCAPTCHA v2 checkbox site key |
| `RECAPTCHA_SECRET_KEY` | No | reCAPTCHA v2 secret key |

reCAPTCHA is on only when both of its keys are set. Netlify uses changed values from the next deploy.

## Run locally

Needs Node.js 22.3 or later.

```bash
npm install
npm run dev    # http://localhost:5500
npm test
```

To use reCAPTCHA locally, add `localhost` to the key's domains in the [reCAPTCHA admin console](https://www.google.com/recaptcha/admin).

With real Gmail details in `.env`, the local form sends real emails.

## Deploy

Every push to `main` is deployed by Netlify.
