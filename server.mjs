import { createHash, createHmac, randomBytes, scrypt as deriveKey, timingSafeEqual } from 'node:crypto';
import { constants, createReadStream } from 'node:fs';
import { access, mkdir, open, readFile, realpath, rename, stat, unlink } from 'node:fs/promises';
import { createServer } from 'node:http';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { readIntegrationEnvironment } from './integrations.mjs';
import { createIntegrationSettings } from './integration-settings.mjs';
import { createImmich } from './immich.mjs';
import { createSharedTimers } from './timer-service.mjs';

const scrypt = promisify(deriveKey);
const maxStateBytes = 40 * 1024 * 1024;
const sessionSeconds = 365 * 24 * 60 * 60;
const sessionRefreshMs = (sessionSeconds - 30 * 24 * 60 * 60) * 1000;
const maxSessions = 100;
const loginPeriod = 15 * 60 * 1000;
const maxLoginAttempts = 8;
const requestsByAddress = new Map();
const securityHeaders = {
  'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:; connect-src 'self'; font-src 'self'; worker-src 'self'; manifest-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(self)',
  'Referrer-Policy': 'same-origin',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
};
const mimeTypes = {
  '.css': 'text/css; charset=utf-8',
  '.gif': 'image/gif',
  '.html': 'text/html; charset=utf-8',
  '.ico': 'image/x-icon',
  '.jpeg': 'image/jpeg',
  '.jpg': 'image/jpeg',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
};

class RequestError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

async function readSecret(name) {
  const file = process.env[name + '_FILE'];
  if (file) return (await readFile(file, 'utf8')).replace(/\r?\n$/, '');
  return process.env[name] || '';
}

const password = await readSecret('BLOOM_PASSWORD');
if (password.length < 12 || Buffer.byteLength(password) > 1024) {
  throw new Error('Set BLOOM_PASSWORD or BLOOM_PASSWORD_FILE to a password of at least 12 characters and at most 1024 bytes.');
}
const cookieSecure = /^(1|true|yes)$/i.test(process.env.BLOOM_COOKIE_SECURE || '');
const cookieName = cookieSecure ? '__Host-bloom_session' : 'bloom_session';
const publicOrigin = process.env.BLOOM_PUBLIC_ORIGIN
  ? new URL(process.env.BLOOM_PUBLIC_ORIGIN).origin
  : null;
const port = Number(process.env.PORT || 8080);
const staticRoot = await realpath(fileURLToPath(new URL('./public/', import.meta.url)));
const configuredDataDir = path.resolve(process.env.BLOOM_DATA_DIR || './data');
await mkdir(configuredDataDir, { recursive: true, mode: 0o700 });
const dataDir = await realpath(configuredDataDir);
if (dataDir === staticRoot || dataDir.startsWith(staticRoot + path.sep)) {
  throw new Error('BLOOM_DATA_DIR must be outside the public web directory.');
}
await access(dataDir, constants.R_OK | constants.W_OK).catch(() => {
  throw new Error('BLOOM_DATA_DIR must be readable and writable by the server user.');
});
const stateFile = path.join(dataDir, 'state.json');
const sessionFile = path.join(dataDir, '.sessions.json');
const savedSessions = await loadSessions();
const salt = savedSessions?.salt ?? randomBytes(16).toString('hex');
const passwordHash = await scrypt(password, salt, 64);
let sessions = new Map();
let sessionQueue = Promise.resolve();
if (savedSessions) {
  const signature = Buffer.from(savedSessions.signature, 'hex');
  if (timingSafeEqual(signature, signSessions(savedSessions.entries))) {
    const now = Date.now();
    sessions = new Map(savedSessions.entries.filter(([, expires]) => expires > now));
  } else {
    // A changed password invalidates all previously issued session cookies.
    await persistSessions(sessions);
  }
}
const integrationSettings = await createIntegrationSettings(dataDir, await readIntegrationEnvironment(readSecret), RequestError);
const immich = await createImmich(dataDir, RequestError);
let record = await loadRecord();
let saveQueue = Promise.resolve();
let pendingSaves = 0;
const journalTimerLabels = new Map([
  ['kick-session', 'Kick session'],
  ['contraction-session', 'Contraction session'],
  ['baby-feed', 'Baby feeding'],
  ['baby-sleep', 'Baby sleep'],
]);
const timerService = await createSharedTimers(dataDir, RequestError, { getJournalTimers: journalTimers, publicOrigin });

function journalTimers() {
  const rows = record.data?.records;
  if (!Array.isArray(rows)) return [];
  return rows.filter(row => journalTimerLabels.has(row?.kind) && typeof row.id === 'string' &&
    !row.endedAt && typeof row.startedAt === 'string' && Number.isFinite(Date.parse(row.startedAt)))
    .map(row => ({
      id: row.id, label: journalTimerLabels.get(row.kind), mode: 'stopwatch',
      status: 'running', startedAt: Date.parse(row.startedAt), journal: true, remindAfterMinutes: 30,
    }));
}

function timerSnapshot(snapshot = timerService.snapshot()) {
  const active = journalTimers();
  return { ...snapshot, journalRevision: record.revision, timers: [
    ...snapshot.timers, ...active.map(timer => ({ ...timer, elapsedMs: Math.max(0, snapshot.serverNow - timer.startedAt) })),
  ] };
}

function isRecordObject(value) {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

async function loadRecord() {
  try {
    const saved = JSON.parse(await readFile(stateFile, 'utf8'));
    if (!isRecordObject(saved) || !Number.isSafeInteger(saved.revision) || saved.revision < 1 || !isRecordObject(saved.data)) {
      throw new Error('Stored data has an invalid structure.');
    }
    return saved;
  } catch (error) {
    if (error.code === 'ENOENT') return { revision: 0, data: null };
    throw new Error('Could not read state.json from BLOOM_DATA_DIR. Restore a valid copy before restarting.');
  }
}

async function writeDataFile(filename, data) {
  const temporary = path.join(dataDir, `.write-${randomBytes(8).toString('hex')}.tmp`);
  try {
    const file = await open(temporary, 'wx', 0o600);
    try {
      await file.writeFile(JSON.stringify(data));
      await file.sync();
    } finally {
      await file.close();
    }
    await rename(temporary, filename);
  } finally {
    await unlink(temporary).catch(() => {});
  }
}

async function persist(next) {
  await writeDataFile(stateFile, next);
  record = next;
}

async function withSaveLock(task) {
  if (pendingSaves >= 4) throw new RequestError(503, 'Several saves are in progress. Retry in a moment.');
  const previousSave = saveQueue;
  let finishSave;
  saveQueue = new Promise(resolve => { finishSave = resolve; });
  pendingSaves++;
  try {
    await previousSave;
    return await task();
  } finally {
    pendingSaves--;
    finishSave();
  }
}

async function endJournalTimer(id) {
  if (typeof id !== 'string' || id.length > 150) throw new RequestError(400, 'Invalid timer.');
  return withSaveLock(async () => {
    if (journalTimers().some(timer => timer.id === id)) {
      const now = new Date().toISOString();
      const records = record.data.records.map(row => {
        if (row?.id !== id || !journalTimerLabels.has(row.kind) || row.endedAt) return row;
        const endedAt = now < row.startedAt ? row.startedAt : now;
        const next = { ...row, endedAt };
        if (row.kind === 'contraction-session' && Array.isArray(row.events)) {
          next.events = row.events.map(event => !event || typeof event !== 'object' || event.endedAt
            ? event : { ...event, endedAt: endedAt < event.startedAt ? event.startedAt : endedAt });
        }
        return next;
      });
      await persist({ revision: record.revision + 1, data: { ...record.data, records } });
    }
    return timerSnapshot();
  });
}

function json(res, status, body, extraHeaders = {}) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    ...securityHeaders,
    'Cache-Control': 'no-store',
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(payload),
    ...extraHeaders,
  });
  res.end(payload);
}

async function readJson(req, limit) {
  if (!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] || '')) {
    throw new RequestError(415, 'Expected an application/json request.');
  }
  if (Number(req.headers['content-length']) > limit) {
    throw new RequestError(413, 'Request exceeds the allowed size.');
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    size += chunk.byteLength;
    if (size > limit) throw new RequestError(413, 'Request exceeds the allowed size.');
    chunks.push(chunk);
  }
  try {
    const body = JSON.parse(Buffer.concat(chunks, size).toString('utf8'));
    if (!isRecordObject(body)) throw new Error();
    return body;
  } catch {
    throw new RequestError(400, 'Expected a JSON object.');
  }
}

function sessionId(req) {
  const prefix = cookieName + '=';
  const cookie = (req.headers.cookie || '').split(';').map(part => part.trim()).find(part => part.startsWith(prefix));
  const id = cookie?.slice(prefix.length);
  return id && /^[\w-]{43}$/.test(id) ? id : null;
}

function sessionKey(id) {
  return id ? createHash('sha256').update(id).digest('hex') : null;
}

async function loadSessions() {
  try {
    const saved = JSON.parse(await readFile(sessionFile, 'utf8'));
    if (!isRecordObject(saved) || typeof saved.salt !== 'string' || !/^[a-f0-9]{32}$/.test(saved.salt) ||
        typeof saved.signature !== 'string' || !/^[a-f0-9]{64}$/.test(saved.signature) ||
        !Array.isArray(saved.entries) || saved.entries.length > maxSessions) return null;
    return saved;
  } catch (error) {
    if (error.code === 'ENOENT' || error instanceof SyntaxError) return null;
    throw error;
  }
}

function signSessions(entries) {
  return createHmac('sha256', passwordHash).update('bump-book sessions v1\0').update(JSON.stringify(entries)).digest();
}

async function persistSessions(next) {
  const entries = [...next];
  const signature = signSessions(entries).toString('hex');
  await writeDataFile(sessionFile, { salt, signature, entries });
  sessions = next;
}

function withSessionLock(update) {
  const operation = sessionQueue.then(update);
  sessionQueue = operation.catch(() => {});
  return operation;
}

function shouldRefreshSession(key) {
  const remaining = (sessions.get(key) ?? 0) - Date.now();
  return remaining > 0 && remaining <= sessionRefreshMs;
}

async function refreshSession(id, key, res) {
  if (!shouldRefreshSession(key)) return;
  await withSessionLock(async () => {
    if (!shouldRefreshSession(key)) return;
    await persistSessions(new Map(sessions).set(key, Date.now() + sessionSeconds * 1000));
    res.setHeader('Set-Cookie', sessionCookie(id, sessionSeconds));
  });
}

function sessionCookie(id, maxAge) {
  return `${cookieName}=${id}; Path=/; Max-Age=${maxAge}; HttpOnly; SameSite=Strict${cookieSecure ? '; Secure' : ''}`;
}

function verifyOrigin(req) {
  const site = req.headers['sec-fetch-site'];
  if (site && site !== 'same-origin' && site !== 'none') {
    throw new RequestError(403, 'Request must come from this site.');
  }
  if (!req.headers.origin) return;
  try {
    const origin = new URL(req.headers.origin);
    if (publicOrigin ? publicOrigin === origin.origin : ['https:', 'http:'].includes(origin.protocol) && origin.host === req.headers.host) return;
  } catch {
    // Invalid origins are handled below.
  }
  throw new RequestError(403, 'Request must come from this site.');
}

async function login(req, res, currentId) {
  const now = Date.now();
  const address = req.socket.remoteAddress;
  for (const [key, entry] of requestsByAddress) {
    if (entry.expires <= now) requestsByAddress.delete(key);
  }
  const attempt = requestsByAddress.get(address) || { count: 0, expires: now + loginPeriod };
  if (attempt.count >= maxLoginAttempts || (requestsByAddress.size >= 1024 && !requestsByAddress.has(address))) {
    return json(res, 429, { error: 'Too many sign-in attempts. Try again later.' }, { 'Retry-After': 900 });
  }
  attempt.count++;
  requestsByAddress.set(address, attempt);
  const body = await readJson(req, 4096);
  if (typeof body.password !== 'string' || Buffer.byteLength(body.password) > 1024) {
    throw new RequestError(400, 'A password is required.');
  }
  const suppliedHash = await scrypt(body.password, salt, 64);
  if (!timingSafeEqual(suppliedHash, passwordHash)) {
    return json(res, 401, { error: 'Incorrect password.' });
  }
  requestsByAddress.delete(address);
  const id = randomBytes(32).toString('base64url');
  await withSessionLock(async () => {
    const issuedAt = Date.now();
    const existingKey = sessionKey(currentId);
    const next = new Map([...sessions].filter(([key, expires]) => key !== existingKey && expires > issuedAt));
    if (next.size >= maxSessions) next.delete(next.keys().next().value);
    next.set(sessionKey(id), issuedAt + sessionSeconds * 1000);
    await persistSessions(next);
  });
  return json(res, 200, { ok: true }, { 'Set-Cookie': sessionCookie(id, sessionSeconds) });
}

async function serveStatic(req, res, url) {
  if (req.method !== 'GET' && req.method !== 'HEAD') throw new RequestError(405, 'Method not allowed.');
  let pathname;
  try {
    pathname = decodeURIComponent(url.pathname);
  } catch {
    throw new RequestError(400, 'Invalid request path.');
  }
  if (pathname === '/') pathname = '/index.html';
  if (pathname.includes('\\') || pathname.includes('\0') || pathname.split('/').some(part => part.startsWith('.'))) {
    throw new RequestError(404, 'Page not found.');
  }
  const type = mimeTypes[path.extname(pathname).toLowerCase()];
  if (!type) throw new RequestError(404, 'Page not found.');
  const file = await realpath(path.resolve(staticRoot, '.' + pathname)).catch(() => null);
  if (!file || !file.startsWith(staticRoot + path.sep) || file === stateFile) {
    throw new RequestError(404, 'Page not found.');
  }
  const info = await stat(file);
  if (!info.isFile()) throw new RequestError(404, 'Page not found.');
  const etag = '"' + createHash('sha256').update(`${pathname}:${info.size}:${info.mtimeMs}`).digest('hex') + '"';
  const headers = { ...securityHeaders, 'Content-Type': type, 'Cache-Control': 'no-cache', ETag: etag };
  if (req.headers['if-none-match'] === etag) {
    res.writeHead(304, headers).end();
    return;
  }
  res.writeHead(200, { ...headers, 'Content-Length': info.size });
  if (req.method === 'HEAD') res.end();
  else await pipeline(createReadStream(file), res);
}

async function route(req, res) {
  const url = new URL(req.url, 'http://localhost');
  const pathname = url.pathname;
  if (pathname === '/healthz' && ['GET', 'HEAD'].includes(req.method)) return json(res, 200, { ok: true });
  if (!pathname.startsWith('/api/')) return serveStatic(req, res, url);

  const id = sessionId(req);
  const key = sessionKey(id);
  const integrations = integrationSettings.integrations;
  if (pathname === '/api/status' && req.method === 'GET') {
    await refreshSession(id, key, res).catch(error => {
      console.error('Could not renew sign-in session:', error.code || error.name);
    });
    const authenticated = (sessions.get(key) ?? 0) > Date.now();
    return json(res, 200, { server: true, authenticated, integrations: integrations.status });
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') verifyOrigin(req);
  if (pathname === '/api/login' && req.method === 'POST') return login(req, res, id);
  if (pathname === '/api/logout' && req.method === 'POST') {
    if (sessions.has(key)) {
      await withSessionLock(async () => {
        const next = new Map(sessions);
        if (next.delete(key)) await persistSessions(next);
      });
    }
    return json(res, 200, { ok: true }, { 'Set-Cookie': sessionCookie('', 0) });
  }
  if ((sessions.get(key) ?? 0) <= Date.now()) throw new RequestError(401, 'Please sign in.');
  if (pathname === '/api/integrations/settings' && req.method === 'GET') {
    return json(res, 200, integrationSettings.describe());
  }
  if (pathname === '/api/integrations/settings' && req.method === 'PUT') {
    const body = await readJson(req, 32 * 1024);
    return json(res, 200, await integrationSettings.update(body));
  }
  if (pathname === '/api/immich/settings' && req.method === 'GET') return json(res, 200, immich.settings());
  if (pathname === '/api/immich/settings' && req.method === 'PUT') {
    return json(res, 200, await immich.configure(await readJson(req, 8192)));
  }
  if (pathname === '/api/immich/timeline' && req.method === 'GET') {
    return json(res, 200, await immich.timeline(url.searchParams));
  }
  if (pathname === '/api/immich/media' && ['GET', 'HEAD'].includes(req.method)) {
    return immich.media(req, res, url.searchParams, securityHeaders);
  }
  if (pathname === '/api/timers' && req.method === 'GET') return json(res, 200, timerSnapshot());
  if (pathname === '/api/timers' && req.method === 'POST') {
    return json(res, 200, timerSnapshot(await timerService.start(await readJson(req, 8192))));
  }
  if (pathname === '/api/timers/control' && req.method === 'POST') {
    const { id, action, journal } = await readJson(req, 8192) || {};
    if (journal === true) {
      if (action !== 'stop') throw new RequestError(400, 'Logged sessions can only be stopped here.');
      return json(res, 200, await endJournalTimer(id));
    }
    return json(res, 200, timerSnapshot(await timerService.control({ id, action })));
  }
  if (pathname === '/api/timers/push' && ['POST', 'DELETE'].includes(req.method)) {
    const subscription = await readJson(req, 8192);
    return json(res, 200, await (req.method === 'POST'
      ? timerService.subscribe(subscription) : timerService.unsubscribe(subscription)));
  }
  if (pathname === '/api/state' && req.method === 'GET') return json(res, 200, record);
  if (pathname === '/api/state' && req.method === 'PUT') {
    if (pendingSaves >= 4) return json(res, 503, { error: 'Several saves are in progress. Retry in a moment.' }, { 'Retry-After': 1, Connection: 'close' });
    return withSaveLock(async () => {
      const { revision, data } = await readJson(req, maxStateBytes);
      if (!Number.isSafeInteger(revision) || revision < 0 || !isRecordObject(data)) {
        throw new RequestError(400, 'Supply a revision number and a data object.');
      }
      if (revision !== record.revision) {
        return json(res, 409, { error: 'Another device has saved a newer version.', revision: record.revision });
      }
      const next = { revision: revision + 1, data };
      await persist(next);
      return json(res, 200, next);
    });
  }
  if (pathname === '/api/mealie/lists' && req.method === 'GET') {
    return json(res, 200, { lists: await integrations.mealieLists() });
  }
  if (pathname === '/api/mealie/items' && req.method === 'GET') {
    return json(res, 200, { items: await integrations.mealieItems(url.searchParams.get('list')) });
  }
  if (pathname === '/api/mealie/plan' && req.method === 'GET') {
    return json(res, 200, { entries: await integrations.mealiePlan(url.searchParams.get('date')) });
  }
  if (pathname === '/api/mealie/recipes' && req.method === 'GET') {
    if (url.searchParams.has('slug')) {
      return json(res, 200, { recipe: await integrations.mealieRecipe(url.searchParams.get('slug')) });
    }
    return json(res, 200, { recipes: await integrations.mealieRecipes(url.searchParams.get('q')) });
  }
  if (pathname === '/api/radicale/calendar' && req.method === 'GET') {
    return json(res, 200, { entries: await integrations.radicaleCalendar(url.searchParams.get('kind')) });
  }
  if (pathname === '/api/radicale/medicine-completions' && req.method === 'GET') {
    const rows = record.data?.records;
    const plans = Array.isArray(rows) ? rows.filter(row => row?.kind === 'supplement-plan') : [];
    const entries = await integrations.medicineCompletions(url.searchParams.get('date'), url.searchParams.get('timeZone'), plans);
    return json(res, 200, { entries });
  }
  if (pathname === '/api/radicale/events' && req.method === 'POST') {
    const { uid, ics, kind } = await readJson(req, 256 * 1024);
    await integrations.putCalendarEvent(uid, ics, kind);
    return json(res, 200, { ok: true });
  }
  if (pathname === '/api/radicale/medicine-reminder' && req.method === 'POST') {
    const { planId } = await readJson(req, 8192) || {};
    await integrations.syncMedicineReminders(planId, () => {
      const rows = record.data?.records;
      return Array.isArray(rows) ? rows.find(row => row?.kind === 'supplement-plan' && row.id === planId) : null;
    });
    return json(res, 200, { ok: true });
  }
  throw new RequestError(404, 'Endpoint not found.');
}

export const server = createServer({ requestTimeout: 60_000, headersTimeout: 15_000 }, (req, res) => {
  route(req, res).catch(error => {
    if (res.headersSent || res.destroyed) return;
    if (error instanceof RequestError) {
      const extraHeaders = error.status === 413 ? { Connection: 'close' } : undefined;
      json(res, error.status, { error: error.message }, extraHeaders);
      return;
    }
    console.error('Request failed:', error.code || error.name);
    json(res, 500, { error: 'The server could not complete the request.' });
  });
});
server.on('close', () => timerService.close());

if (import.meta.main) {
  server.listen(port, process.env.BLOOM_HOST || '0.0.0.0', () => {
    console.log(`Bloom listening on port ${server.address().port}`);
  });
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.on(signal, () => server.close());
  }
}
