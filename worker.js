// Accounts API for Hypertrophy, on Cloudflare Workers + D1. Everything else is a static asset.
// Routes (all JSON): POST /api/signup, POST /api/login, POST /api/logout, GET /api/me,
// GET /api/data, PUT /api/data, POST /api/password, DELETE /api/account.
// AI: GET /api/ai says whether this server has a key; POST /api/ai/workout makes a workout with the
// server's key (Worker secret OPENROUTER_API_KEY, DEEPSEEK_API_KEY or OPENAI_API_KEY), for signed-in
// users only, AI_DAILY_LIMIT uses per account a day. AI_PROVIDER picks one when several are set; AI_MODEL overrides the model.
// Passwords: PBKDF2-SHA256, 100,000 iterations (the Workers maximum), 16-byte salt.
// Sessions: random 32-byte token in an HttpOnly cookie; only its SHA-256 is stored.
// Abuse limits (guard.js): throwaway-email domains refused, SIGNUP_IP_DAILY_LIMIT new accounts per
// network a day, optional Cloudflare Turnstile on sign-up (TURNSTILE_SITE_KEY + TURNSTILE_SECRET),
// optional email confirmation before the server's AI (RESEND_API_KEY + MAIL_FROM), and AI caps per
// network (AI_IP_DAILY_LIMIT) and for everyone together (AI_GLOBAL_DAILY_LIMIT).
// GET /api/config tells the app which of these are on; GET /api/verify?t= confirms an email;
// POST /api/verify/resend sends the link again.

const COOKIE = 'hyp_s';
const SESSION_DAYS = 60;
const ITER = 100000;
const MAX_FAILS = 10, FAIL_WINDOW = 15 * 60e3;
const MAX_DATA = 1_800_000; // bytes after gzip; D1 rows hold 2 MB

import { PROVIDERS, request as aiRequest, checkBody } from './ai.js';
import { disposable, limits, aiBlock, mailOn, verifyEmail } from './guard.js';

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY, email TEXT NOT NULL UNIQUE COLLATE NOCASE, pw_hash TEXT NOT NULL, pw_salt TEXT NOT NULL, pw_iter INTEGER NOT NULL, created INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS sessions (token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL, expires INTEGER NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user_id)`,
  `CREATE TABLE IF NOT EXISTS data (user_id INTEGER PRIMARY KEY, rev INTEGER NOT NULL, body BLOB NOT NULL, updated INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS attempts (email TEXT NOT NULL, at INTEGER NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS attempts_email ON attempts(email, at)`,
  `CREATE TABLE IF NOT EXISTS ai_uses (who TEXT NOT NULL, at INTEGER NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS ai_uses_who ON ai_uses(who, at)`,
  `CREATE TABLE IF NOT EXISTS signups (ip TEXT NOT NULL, at INTEGER NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS signups_ip ON signups(ip, at)`,
  `CREATE TABLE IF NOT EXISTS verify (token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL, expires INTEGER NOT NULL, at INTEGER NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS verify_user ON verify(user_id, at)`,
];
// Accounts made before email confirmation existed count as confirmed (the column's default);
// new ones are inserted with verified = 0 when the server can send mail.
const MIGRATE = [`ALTER TABLE users ADD COLUMN verified INTEGER NOT NULL DEFAULT 1`];
let ready = null;
const init = (db) => (ready ||= db.batch(SCHEMA.map((s) => db.prepare(s)))
  .then(() => Promise.all(MIGRATE.map((s) => db.prepare(s).run().catch(() => null)))) // fails once the column exists
  .catch((e) => { ready = null; throw e; }));

// ---------- helpers ----------
const enc = new TextEncoder();
const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const b64url = (buf) => b64(buf).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const sha256 = async (s) => b64(await crypto.subtle.digest('SHA-256', enc.encode(s)));

async function pbkdf2(password, salt, iter = ITER) {
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  return b64(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iter }, key, 256));
}
function same(a, b) {
  if (a.length !== b.length) return false;
  let x = 0;
  for (let i = 0; i < a.length; i++) x |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return x === 0;
}

const json = (data, status = 200, headers = {}) => new Response(JSON.stringify(data), {
  status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers },
});
const err = (status, error) => json({ error }, status);
const cookie = (token, maxAge) => `${COOKIE}=${token}; Path=/api; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;

const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/;
function checkCreds(b) {
  const email = String(b?.email || '').trim().toLowerCase(), password = String(b?.password || '');
  if (!EMAIL.test(email) || email.length > 254) return { error: 'Enter a valid email address.' };
  if (password.length < 10) return { error: 'Use at least 10 characters for the password.' };
  if (password.length > 200) return { error: 'That password is too long.' };
  return { email, password };
}

async function gzip(text) {
  const s = new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'));
  return new Uint8Array(await new Response(s).arrayBuffer());
}
async function gunzip(bytes) {
  const s = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Response(s).text();
}

async function newSession(db, userId) {
  const token = b64url(crypto.getRandomValues(new Uint8Array(32)));
  const expires = Date.now() + SESSION_DAYS * 86400e3;
  await db.prepare('INSERT INTO sessions (token_hash, user_id, expires) VALUES (?, ?, ?)').bind(await sha256(token), userId, expires).run();
  return cookie(token, SESSION_DAYS * 86400);
}

async function currentUser(db, req) {
  const m = (req.headers.get('Cookie') || '').match(new RegExp(`(?:^|;\\s*)${COOKIE}=([A-Za-z0-9_-]{20,})`));
  if (!m) return null;
  const hash = await sha256(m[1]);
  const row = await db.prepare('SELECT s.user_id AS id, s.expires, u.email FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?').bind(hash).first();
  if (!row) return null;
  if (row.expires < Date.now()) { await db.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(hash).run(); return null; }
  return { id: row.id, email: row.email, hash };
}
const isVerified = async (db, id) => !!(await db.prepare('SELECT verified FROM users WHERE id = ?').bind(id).first())?.verified;

// The visitor's network, hashed (raw IPs are never stored).
const ipOf = (req) => sha256(`ip:${req.headers.get('CF-Connecting-IP') || 'local'}`);

// Cloudflare Turnstile: on only when both keys are set.
async function humanCheck(env, token, req) {
  if (!env.TURNSTILE_SECRET || !env.TURNSTILE_SITE_KEY) return true;
  if (!token) return false;
  const form = new FormData();
  form.append('secret', env.TURNSTILE_SECRET); form.append('response', String(token).slice(0, 2048));
  const ip = req.headers.get('CF-Connecting-IP'); if (ip) form.append('remoteip', ip);
  const r = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body: form }).then((x) => x.json()).catch(() => null);
  return !!r?.success;
}

// Email a confirmation link (Resend). Returns false if the mail service refused.
async function sendVerify(db, env, userId, email, origin) {
  const token = b64url(crypto.getRandomValues(new Uint8Array(32))), now = Date.now();
  await db.batch([
    db.prepare('INSERT INTO verify (token_hash, user_id, expires, at) VALUES (?, ?, ?, ?)').bind(await sha256(token), userId, now + 2 * DAY, now),
    db.prepare('DELETE FROM verify WHERE expires < ?').bind(now),
  ]);
  const m = verifyEmail(`${origin}/api/verify?t=${token}`);
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST', headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: env.MAIL_FROM, to: [email], ...m }),
  }).catch(() => null);
  if (!res?.ok) console.error('resend', res?.status, await res?.text().catch(() => ''));
  return !!res?.ok;
}

async function tooManyFails(db, email) {
  const since = Date.now() - FAIL_WINDOW;
  const r = await db.prepare('SELECT COUNT(*) AS n FROM attempts WHERE email = ? AND at > ?').bind(email, since).first();
  return r.n >= MAX_FAILS;
}

// ---------- AI ----------
// The server's key is used only when the visitor has none of their own (theirs goes from the
// browser straight to the provider and never reaches this server).
const DAY = 86400e3;
const KEY_VAR = { openrouter: 'OPENROUTER_API_KEY', deepseek: 'DEEPSEEK_API_KEY', openai: 'OPENAI_API_KEY' };
function serverAi(env) {
  const want = env.AI_PROVIDER in PROVIDERS ? [env.AI_PROVIDER] : ['openrouter', 'deepseek', 'openai'];
  const provider = want.find((p) => env[KEY_VAR[p]]);
  return provider ? { provider, key: env[KEY_VAR[provider]], model: env.AI_MODEL || (provider === 'openai' && env.OPENAI_MODEL) || '' } : null;
}
async function aiRoute(req, env, url, path) {
  const ai = serverAi(env), key = ai?.key;
  if (path === 'ai' && req.method === 'GET') return json({ server: !!key, provider: ai?.provider || null });
  if (path !== 'ai/workout' || req.method !== 'POST') return err(404, 'Not found.');
  const origin = req.headers.get('Origin');
  if (origin && origin !== url.origin) return err(403, 'Wrong origin.');
  if (!(req.headers.get('Content-Type') || '').startsWith('application/json')) return err(415, 'Send JSON.');
  if (!key) return err(503, 'This server has no AI key. Add your own key in Settings → AI coach.');
  if (Number(req.headers.get('Content-Length') || 0) > 100_000) return err(413, 'Too much to send.');

  // The server's key is for signed-in users only, capped per account a day. Needs the D1 database.
  const db = env.DB;
  if (!db) return err(503, 'Accounts aren’t set up on this server, so its AI can’t be used. Add your own key in Settings → AI coach.');
  await init(db);
  const user = await currentUser(db, req);
  if (!user) return err(401, 'Sign in to use this site’s AI, or add your own key in Settings → AI coach.');
  const c = checkBody(await req.json().catch(() => ({})));
  if (c.error) return err(400, c.error);
  if (mailOn(env) && !(await isVerified(db, user.id))) return json({ error: 'Confirm your email to use this site’s AI. Check your inbox for the link, or add your own key in Settings → AI coach.', unverified: true }, 403);
  const who = `user:${user.id}`, ipWho = `ip:${await ipOf(req)}`, since = Date.now() - DAY;
  const [u, i, a] = await db.batch([
    db.prepare('SELECT COUNT(*) AS n FROM ai_uses WHERE who = ? AND at > ?').bind(who, since),
    db.prepare('SELECT COUNT(*) AS n FROM ai_uses WHERE who = ? AND at > ?').bind(ipWho, since),
    db.prepare("SELECT COUNT(*) AS n FROM ai_uses WHERE who LIKE 'user:%' AND at > ?").bind(since),
  ]);
  const block = aiBlock(limits(env), { user: u.results[0].n, ip: i.results[0].n, all: a.results[0].n });
  if (block) return err(block.status, block.error);

  const res = await fetch(PROVIDERS[ai.provider].url, {
    method: 'POST',
    // OpenRouter shows the app's name on its dashboard from these (optional for the others).
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', 'HTTP-Referer': url.origin, 'X-Title': 'Hypertrophy' },
    body: JSON.stringify(aiRequest(c.input, c.list, ai)),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) { console.error(ai.provider, res.status, data?.error?.message); return err(502, 'The AI service didn’t answer. Try again in a minute.'); }
  await db.batch([
    db.prepare('INSERT INTO ai_uses (who, at) VALUES (?, ?)').bind(who, Date.now()),
    db.prepare('INSERT INTO ai_uses (who, at) VALUES (?, ?)').bind(ipWho, Date.now()),
    db.prepare('DELETE FROM ai_uses WHERE at < ?').bind(Date.now() - DAY),
  ]);
  return json(data);
}

// ---------- routes ----------
async function route(req, env, url) {
  const db = env.DB;
  if (!db) return err(503, 'Accounts are not set up on this server yet.');
  await init(db);
  const path = url.pathname.replace(/^\/api\//, ''), method = req.method;

  if (path === 'config' && method === 'GET') return json({ turnstile: (env.TURNSTILE_SECRET && env.TURNSTILE_SITE_KEY) || null, verify: mailOn(env) });

  // The link in the confirmation email: confirm, then open the app.
  if (path === 'verify' && method === 'GET') {
    const t = url.searchParams.get('t') || '';
    const row = /^[A-Za-z0-9_-]{20,}$/.test(t) && await db.prepare('SELECT user_id, expires FROM verify WHERE token_hash = ?').bind(await sha256(t)).first();
    const ok = !!row && row.expires > Date.now();
    if (ok) await db.batch([
      db.prepare('UPDATE users SET verified = 1 WHERE id = ?').bind(row.user_id),
      db.prepare('DELETE FROM verify WHERE user_id = ?').bind(row.user_id),
    ]);
    return new Response(null, { status: 303, headers: { Location: `/?verified=${ok ? 1 : 0}`, 'Cache-Control': 'no-store' } });
  }

  // Writes must come from this site as JSON (blocks cross-site form posts).
  if (method !== 'GET') {
    const origin = req.headers.get('Origin');
    if (origin && origin !== url.origin) return err(403, 'Wrong origin.');
    if (!(req.headers.get('Content-Type') || '').startsWith('application/json')) return err(415, 'Send JSON.');
  }
  const body = method === 'GET' ? null : await req.json().catch(() => ({}));

  if (path === 'signup' && method === 'POST') {
    const c = checkCreds(body);
    if (c.error) return err(400, c.error);
    if (disposable(c.email)) return err(400, 'Use a permanent email address, not a throwaway inbox.');
    if (!(await humanCheck(env, body?.turnstile, req))) return err(400, 'Couldn’t check you’re a person. Try again.');
    const ip = await ipOf(req), lim = limits(env).signupsPerIp;
    if (lim) {
      const n = await db.prepare('SELECT COUNT(*) AS n FROM signups WHERE ip = ? AND at > ?').bind(ip, Date.now() - DAY).first();
      if (n.n >= lim) return err(429, 'Too many new accounts from this network today. Try again tomorrow.');
    }
    if (await db.prepare('SELECT 1 FROM users WHERE email = ?').bind(c.email).first()) return err(409, 'An account with that email already exists. Sign in instead.');
    const salt = crypto.getRandomValues(new Uint8Array(16)), mail = mailOn(env);
    const r = await db.prepare('INSERT INTO users (email, pw_hash, pw_salt, pw_iter, created, verified) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(c.email, await pbkdf2(c.password, salt), b64(salt), ITER, Date.now(), mail ? 0 : 1).run()
      .catch(() => null); // two sign-ups for one email at once: the unique index stops the second
    if (!r) return err(409, 'An account with that email already exists. Sign in instead.');
    await db.batch([
      db.prepare('INSERT INTO signups (ip, at) VALUES (?, ?)').bind(ip, Date.now()),
      db.prepare('DELETE FROM signups WHERE at < ?').bind(Date.now() - DAY),
    ]);
    const id = r.meta.last_row_id;
    const sent = mail ? await sendVerify(db, env, id, c.email, url.origin) : false;
    return json({ email: c.email, verified: !mail, sent }, 201, { 'Set-Cookie': await newSession(db, id) });
  }

  if (path === 'login' && method === 'POST') {
    const email = String(body?.email || '').trim().toLowerCase(), password = String(body?.password || '');
    if (await tooManyFails(db, email)) return err(429, 'Too many tries. Wait 15 minutes and try again.');
    const u = await db.prepare('SELECT id, pw_hash, pw_salt, pw_iter FROM users WHERE email = ?').bind(email).first();
    // Hash even when the email is unknown, so the answer takes the same time either way.
    const hash = await pbkdf2(password, u ? unb64(u.pw_salt) : new Uint8Array(16), u?.pw_iter || ITER);
    if (!u || !same(hash, u.pw_hash)) {
      await db.batch([
        db.prepare('INSERT INTO attempts (email, at) VALUES (?, ?)').bind(email, Date.now()),
        db.prepare('DELETE FROM attempts WHERE at < ?').bind(Date.now() - FAIL_WINDOW),
      ]);
      return err(401, 'That email and password don’t match.');
    }
    await db.prepare('DELETE FROM attempts WHERE email = ?').bind(email).run();
    return json({ email, verified: !mailOn(env) || await isVerified(db, u.id) }, 200, { 'Set-Cookie': await newSession(db, u.id) });
  }

  const user = await currentUser(db, req);
  if (path === 'logout' && method === 'POST') {
    if (user) await db.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(user.hash).run();
    return json({ ok: true }, 200, { 'Set-Cookie': cookie('', 0) });
  }
  if (!user) return err(401, 'Signed out.');

  if (path === 'me' && method === 'GET') return json({ email: user.email, verified: !mailOn(env) || await isVerified(db, user.id) });

  if (path === 'verify/resend' && method === 'POST') {
    if (!mailOn(env) || await isVerified(db, user.id)) return json({ ok: true, verified: true });
    const n = await db.prepare('SELECT COUNT(*) AS n FROM verify WHERE user_id = ? AND at > ?').bind(user.id, Date.now() - 3600e3).first();
    if (n.n >= limits(env).resendsPerHour) return err(429, 'We’ve sent a few already. Check your spam folder, or try again in an hour.');
    if (!(await sendVerify(db, env, user.id, user.email, url.origin))) return err(502, 'Couldn’t send the email. Try again in a minute.');
    return json({ ok: true });
  }

  if (path === 'data' && method === 'GET') {
    const row = await db.prepare('SELECT rev, body FROM data WHERE user_id = ?').bind(user.id).first();
    if (!row) return json({ rev: 0, data: null });
    return json({ rev: row.rev, data: JSON.parse(await gunzip(new Uint8Array(row.body))) });
  }

  if (path === 'data' && method === 'PUT') {
    if (!body?.data || typeof body.data !== 'object') return err(400, 'No data.');
    const row = await db.prepare('SELECT rev, body FROM data WHERE user_id = ?').bind(user.id).first();
    const cur = row?.rev || 0;
    // Someone else (another device) saved since this copy was loaded: send theirs back to merge.
    if (!body.force && Number(body.rev) !== cur) return json({ rev: cur, data: row ? JSON.parse(await gunzip(new Uint8Array(row.body))) : null }, 409);
    const packed = await gzip(JSON.stringify(body.data));
    if (packed.length > MAX_DATA) return err(413, 'Your data is too large to sync. Export a backup from Settings.');
    const rev = cur + 1;
    await db.prepare('INSERT INTO data (user_id, rev, body, updated) VALUES (?, ?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET rev = excluded.rev, body = excluded.body, updated = excluded.updated')
      .bind(user.id, rev, packed, Date.now()).run();
    return json({ rev });
  }

  if (path === 'password' && method === 'POST') {
    const u = await db.prepare('SELECT pw_hash, pw_salt, pw_iter FROM users WHERE id = ?').bind(user.id).first();
    if (!same(await pbkdf2(String(body?.old || ''), unb64(u.pw_salt), u.pw_iter), u.pw_hash)) return err(401, 'Your current password is wrong.');
    const c = checkCreds({ email: user.email, password: body?.password });
    if (c.error) return err(400, c.error);
    const salt = crypto.getRandomValues(new Uint8Array(16));
    await db.batch([
      db.prepare('UPDATE users SET pw_hash = ?, pw_salt = ?, pw_iter = ? WHERE id = ?').bind(await pbkdf2(c.password, salt), b64(salt), ITER, user.id),
      db.prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash != ?').bind(user.id, user.hash),
    ]);
    return json({ ok: true });
  }

  if (path === 'account' && method === 'DELETE') {
    const u = await db.prepare('SELECT pw_hash, pw_salt, pw_iter FROM users WHERE id = ?').bind(user.id).first();
    if (!same(await pbkdf2(String(body?.password || ''), unb64(u.pw_salt), u.pw_iter), u.pw_hash)) return err(401, 'Wrong password.');
    await db.batch([
      db.prepare('DELETE FROM data WHERE user_id = ?').bind(user.id),
      db.prepare('DELETE FROM sessions WHERE user_id = ?').bind(user.id),
      db.prepare('DELETE FROM verify WHERE user_id = ?').bind(user.id),
      db.prepare('DELETE FROM users WHERE id = ?').bind(user.id),
    ]);
    return json({ ok: true }, 200, { 'Set-Cookie': cookie('', 0) });
  }

  return err(404, 'Not found.');
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(req);
    const path = url.pathname.replace(/^\/api\//, '');
    try { return await (path === 'ai' || path.startsWith('ai/') ? aiRoute(req, env, url, path) : route(req, env, url)); }
    catch (e) { console.error(e); return err(500, 'Something went wrong. Try again.'); }
  },
};
