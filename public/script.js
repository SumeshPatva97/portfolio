// Sends the contact form to the email function without leaving the page.
const form = document.getElementById('contact-form');
const note = document.getElementById('form-note');
const ENDPOINT = '/api/contact';
const EMAIL_INSTEAD = 'Your message could not be sent. Please email sumeshpatva97.sp@gmail.com instead.';

// The server accepts a message only with a token that is a few seconds old.
// The token and reCAPTCHA are loaded shortly before the form scrolls into view.
const TOKEN_WAIT = 3500;
const TOKEN_LIFE = 100 * 60 * 1000;
let session = null;
let captcha = null;

const loadCaptcha = (siteKey) => new Promise((resolve, reject) => {
  window.captchaReady = () => {
    const box = document.getElementById('captcha');
    const id = window.grecaptcha.render(box, {
      sitekey: siteKey,
      theme: 'dark',
      size: box.clientWidth < 304 ? 'compact' : 'normal',
    });
    resolve({ answer: () => window.grecaptcha.getResponse(id), reset: () => window.grecaptcha.reset(id) });
  };
  const script = document.createElement('script');
  script.src = 'https://www.google.com/recaptcha/api.js?onload=captchaReady&render=explicit';
  script.onerror = () => reject(new Error('reCAPTCHA did not load'));
  document.head.append(script);
});

const openSession = () => {
  if (session && Date.now() - session.started < TOKEN_LIFE) return session.promise;
  const promise = fetch(ENDPOINT, { cache: 'no-store' }).then(async (response) => {
    if (!response.ok) throw new Error(response.status);
    const { token, siteKey } = await response.json();
    const ready = Date.now();
    if (siteKey) captcha ??= loadCaptcha(siteKey).catch((error) => { captcha = null; throw error; });
    return { token, ready, captcha: await captcha };
  });
  session = { started: Date.now(), promise };
  promise.catch(() => { session = null; });
  return promise;
};
form.addEventListener('focusin', () => openSession().catch(() => {}));
new IntersectionObserver((entries, observer) => {
  if (!entries.some((entry) => entry.isIntersecting)) return;
  openSession().catch(() => {});
  observer.disconnect();
}, { rootMargin: '400px 0px' }).observe(form);

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  const button = form.querySelector('button[type="submit"]');
  button.disabled = true;
  note.textContent = 'Sending…';

  try {
    const { token, ready, captcha: check } = await openSession();
    if (check && !check.answer()) {
      note.textContent = 'Please tick the reCAPTCHA box, then send your message.';
      return;
    }
    const body = new URLSearchParams(new FormData(form));
    body.set('token', token);
    const wait = ready + TOKEN_WAIT - Date.now();
    if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));

    const response = await fetch(ENDPOINT, { method: 'POST', body });
    if (response.status !== 400) check?.reset(); // an answer works only once
    if (response.ok) {
      form.reset();
      note.textContent = 'Message sent. I will reply by email.';
    } else {
      if (response.status === 403) session = null;
      const reason = response.status < 500 ? await response.text() : '';
      note.textContent = reason || (response.status === 429 ? 'Too many messages were sent. Please try again later.' : EMAIL_INSTEAD);
    }
  } catch {
    note.textContent = EMAIL_INSTEAD;
  } finally {
    button.disabled = false;
  }
});

// Back to top button: appears after some scrolling, shows progress, glides up on click.
const toTop = document.getElementById('to-top');
const updateToTop = () => {
  const total = document.documentElement.scrollHeight - window.innerHeight;
  toTop.classList.toggle('show', window.scrollY > 400);
  toTop.style.setProperty('--read', total > 0 ? Math.min(window.scrollY / total, 1) : 0);
};
window.addEventListener('scroll', updateToTop, { passive: true });
window.addEventListener('resize', updateToTop);
updateToTop();

let glide = 0;
const stopGlide = () => {
  cancelAnimationFrame(glide);
  glide = 0;
};
// The visitor can always take over while the page is moving.
['wheel', 'touchstart', 'keydown', 'mousedown'].forEach((type) =>
  window.addEventListener(type, stopGlide, { passive: true }));

toTop.addEventListener('click', (event) => {
  event.preventDefault();
  if (glide) return;
  const from = window.scrollY;
  const duration = Math.min(1400, 600 + from * 0.2);
  const began = performance.now();
  const ease = (t) => (t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2);

  toTop.classList.add('launch');
  const move = (now) => {
    const t = Math.min(Math.max(now - began, 0) / duration, 1);
    window.scrollTo({ top: from * (1 - ease(t)), behavior: 'instant' });
    glide = t < 1 ? requestAnimationFrame(move) : 0;
    if (t === 1) document.querySelector('.brand').focus({ preventScroll: true });
  };
  glide = requestAnimationFrame(move);
});
toTop.addEventListener('animationend', () => toTop.classList.remove('launch'));

// Print the receipt when it first scrolls into view.
const printer = document.querySelector('.printer');
new IntersectionObserver((entries, observer) => {
  if (!entries.some((entry) => entry.isIntersecting)) return;
  printer.querySelector('.receipt').classList.add('printing');
  observer.disconnect();
}, { threshold: 0.15 }).observe(printer);

// Custom mouse cursor. Touch screens keep their normal behaviour.
if (window.matchMedia('(hover: hover) and (pointer: fine)').matches) {
  const root = document.documentElement;
  const dot = document.createElement('div');
  const ring = document.createElement('div');
  dot.className = 'cursor-dot';
  ring.className = 'cursor-ring';
  document.body.append(dot, ring);

  const ease = 0.16;
  const mouse = { x: 0, y: 0 };
  const trail = { x: 0, y: 0 };
  let started = false;
  let frame = 0;
  let last = 0;

  const place = (element, point) => {
    element.style.transform = `translate3d(${point.x}px, ${point.y}px, 0)`;
  };

  // Uses elapsed time, so the ring moves at the same speed on any screen.
  const follow = (now) => {
    const step = 1 - (1 - ease) ** (Math.max(now - last, 1) / 16.7);
    last = now;
    trail.x += (mouse.x - trail.x) * step;
    trail.y += (mouse.y - trail.y) * step;
    place(ring, trail);
    const settled = Math.hypot(mouse.x - trail.x, mouse.y - trail.y) < 0.1;
    frame = settled ? 0 : requestAnimationFrame(follow);
  };

  const track = (event) => {
    if (event.pointerType !== 'mouse') return;
    mouse.x = event.clientX;
    mouse.y = event.clientY;
    if (!started) {
      started = true;
      Object.assign(trail, mouse);
      root.classList.add('has-cursor');
    }
    place(dot, mouse);
    if (!frame) {
      last = performance.now();
      frame = requestAnimationFrame(follow);
    }
  };
  document.addEventListener('pointermove', track);

  // Grow over links and buttons, and step aside for the text cursor in form fields.
  document.addEventListener('pointerover', (event) => {
    track(event);
    root.classList.toggle('cursor-big', Boolean(event.target.closest('a, button')));
    root.classList.toggle('cursor-on', event.pointerType === 'mouse' && !event.target.closest('input, textarea, iframe'));
  });
  root.addEventListener('pointerleave', () => root.classList.remove('cursor-on'));
}
