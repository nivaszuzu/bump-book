import { createHash, ECDH, randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { lstat, mkdir, open, rename, unlink } from 'node:fs/promises';
import path from 'node:path';
import webPush from 'web-push';

const second = 1000;
const minute = 60 * second;
const day = 24 * 60 * minute;
const minReminder = 1;
const maxReminder = 24 * 60;
const maxTimers = 80;
const maxActiveTimers = 20;
const maxSubscriptions = 16;
const maxJournalNotices = 2000;
const maxStateBytes = 512 * 1024;
const modes = ['stopwatch', 'countdown', 'reminder'];
const sources = ['walking', 'workout', 'activity'];
const activeStatuses = ['running', 'paused', 'scheduled'];
const statuses = [...activeStatuses, 'finished', 'stopped'];
const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const isActive = timer => activeStatuses.includes(timer.status);
const isMoving = timer => timer.status === 'running' || timer.status === 'scheduled';
const elapsedAt = (timer, now) => timer.elapsedMs + (isMoving(timer) ? Math.max(0, now - timer.startedAt) : 0);
const isNumber = value => Number.isSafeInteger(value) && value >= 0;
const numberOrNull = value => value === null || isNumber(value);

function validKey(value, length) {
  if (typeof value !== 'string' || value.length > 100 || !/^[A-Za-z0-9_-]+$/.test(value)) return false;
  const decoded = Buffer.from(value, 'base64url');
  return decoded.length === length && decoded.toString('base64url') === value;
}

function validPushPublicKey(value) {
  if (!validKey(value, 65)) return false;
  try {
    const key = Buffer.from(value, 'base64url');
    return ECDH.convertKey(key, 'prime256v1', undefined, undefined, 'uncompressed').equals(key);
  } catch {
    return false;
  }
}

function pushEndpoint(value, RequestError) {
  // The original authority is checked because URL parsing silently normalizes an explicit :443.
  const authority = typeof value === 'string' && /^https:\/\/([a-z0-9.-]+)\//i.exec(value)?.[1]?.toLowerCase();
  if (!authority || value.length > 2048 || /[\s\\#\x00-\x1f\x7f]/.test(value)) {
    throw new RequestError(400, 'The phone returned an invalid notification address.');
  }
  const allowed = ['fcm.googleapis.com', 'updates.push.services.mozilla.com'].includes(authority)
    || /^(?:[a-z0-9-]+\.)+push\.apple\.com$/.test(authority);
  let url;
  try { url = new URL(value); } catch { /* handled below */ }
  if (!allowed || !url || url.hostname !== authority || url.pathname === '/' || url.href !== value) {
    throw new RequestError(400, 'This browser’s notification service is unsupported.');
  }
  return url.href;
}

function pushSubscription(input, RequestError) {
  if (!isObject(input) || !validPushPublicKey(input.keys?.p256dh) || !validKey(input.keys?.auth, 16)
    || !numberOrNull(input.expirationTime ?? null)) {
    throw new RequestError(400, 'The phone returned invalid notification keys.');
  }
  return {
    endpoint: pushEndpoint(input.endpoint, RequestError),
    keys: { p256dh: input.keys.p256dh, auth: input.keys.auth },
    expirationTime: input.expirationTime ?? null,
  };
}

function vapidSubject(publicOrigin) {
  for (const value of [process.env.BLOOM_VAPID_SUBJECT, publicOrigin]) {
    if (typeof value !== 'string') continue;
    if (/^mailto:[^\s@]+@[^\s@]+\.[^\s@]+$/i.test(value)) return value;
    try {
      const url = new URL(value);
      if (url.protocol === 'https:' && !url.username && !url.password && url.hostname.includes('.')
        && url.hostname !== '127.0.0.1') return url.origin;
    } catch { /* try the next contact */ }
  }
  return 'https://github.com/nivaszuzu/bump-book';
}

function assertPrivate(info, directory) {
  const uid = process.getuid?.();
  const correctType = directory ? info.isDirectory() : info.isFile() && info.nlink === 1;
  if (!correctType || (uid !== undefined && (info.uid !== uid || (info.mode & 0o077) !== 0))) {
    throw new Error('Insecure shared timer storage.');
  }
}

function validateState(state, RequestError) {
  if (state?.version !== 1 || !validPushPublicKey(state.keys?.publicKey) || !validKey(state.keys?.privateKey, 32)
    || !Array.isArray(state.timers) || state.timers.length > maxTimers
    || !Array.isArray(state.subscriptions) || state.subscriptions.length > maxSubscriptions
    || !Array.isArray(state.journalNotices) || state.journalNotices.length > maxJournalNotices) throw new Error('Invalid shared timer storage.');
  for (const timer of state.timers) {
    if (!isObject(timer) || typeof timer.id !== 'string' || typeof timer.label !== 'string' || timer.label.length > 100
      || !modes.includes(timer.mode) || !statuses.includes(timer.status) || (timer.source !== null && !sources.includes(timer.source))
      || !isNumber(timer.elapsedMs) || !numberOrNull(timer.startedAt) || (isMoving(timer) && timer.startedAt === null)
      || (timer.firstStartedAt !== undefined && !isNumber(timer.firstStartedAt))
      || !numberOrNull(timer.durationMs) || !numberOrNull(timer.dueAt) || !numberOrNull(timer.remindAfterMinutes)
      || !isNumber(timer.updatedAt) || typeof timer.sent !== 'boolean') throw new Error('Invalid shared timer entry.');
    // Older timers tracked only the current interval and accumulated running time.
    timer.firstStartedAt ??= Math.max(0, (timer.startedAt ?? timer.updatedAt) - timer.elapsedMs);
  }
  for (const row of state.journalNotices) {
    if (!isObject(row) || typeof row.key !== 'string' || !/^[a-f0-9]{64}$/.test(row.key) || !isNumber(row.at)) {
      throw new Error('Invalid shared timer notice.');
    }
  }
  state.subscriptions = state.subscriptions.map(subscription => pushSubscription(subscription, RequestError));
  return state;
}

function createStorage(dataDir, RequestError) {
  const directory = path.join(dataDir, '.timers');
  async function withDirectory(make, operation) {
    if (make) await mkdir(directory, { mode: 0o700 }).catch(error => { if (error.code !== 'EEXIST') throw error; });
    if (process.platform !== 'linux') {
      assertPrivate(await lstat(directory), true);
      return operation(directory);
    }
    // Anchor the file operations to the checked directory even on a world-writable dataset.
    const handle = await open(directory, constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW);
    try {
      assertPrivate(await handle.stat(), true);
      return await operation(`/proc/self/fd/${handle.fd}`, handle);
    } finally {
      await handle.close();
    }
  }

  async function read() {
    try {
      return await withDirectory(false, async folder => {
        const filename = path.join(folder, 'state.json');
        if (!constants.O_NOFOLLOW) assertPrivate(await lstat(filename), false);
        const file = await open(filename, constants.O_RDONLY | (constants.O_NOFOLLOW || 0) | (constants.O_NONBLOCK || 0));
        try {
          const stat = await file.stat();
          assertPrivate(stat, false);
          if (stat.size > maxStateBytes) throw new Error('Shared timer storage is too large.');
          return validateState(JSON.parse(await file.readFile('utf8')), RequestError);
        } finally {
          await file.close();
        }
      });
    } catch (error) {
      if (error.code === 'ENOENT') return null;
      throw error;
    }
  }

  async function write(next) {
    await withDirectory(true, async (folder, directoryFile) => {
      const temporary = path.join(folder, `.state-${randomUUID()}.tmp`);
      try {
        const file = await open(temporary, 'wx', 0o600);
        try {
          await file.writeFile(JSON.stringify(next));
          await file.sync();
        } finally {
          await file.close();
        }
        await rename(temporary, path.join(folder, 'state.json'));
        await directoryFile?.sync();
      } finally {
        await unlink(temporary).catch(() => {});
      }
    });
  }

  return { read, write };
}

function publicTimer({ sent, firstStartedAt, ...timer }, now) {
  return { ...timer, elapsedMs: elapsedAt(timer, now) };
}

function newTimer(input, now, RequestError) {
  if (!isObject(input) || !modes.includes(input.mode)) throw new RequestError(400, 'Choose a timer type.');
  const mode = input.mode;
  const source = input.source ?? null;
  if (source !== null && !sources.includes(source)) throw new RequestError(400, 'Choose a supported activity.');
  const label = input.label ?? '';
  if (typeof label !== 'string' || label.length > 100 || /[\x00-\x1f\x7f]/.test(label)) {
    throw new RequestError(400, 'Enter a name up to 100 characters.');
  }
  let durationMs = null;
  let remindAfterMinutes = null;
  if (mode === 'countdown') {
    if (!isNumber(input.durationSeconds) || input.durationSeconds < 1 || input.durationSeconds > day / second) {
      throw new RequestError(400, 'Enter a countdown between one second and 24 hours.');
    }
    durationMs = input.durationSeconds * second;
  } else if (mode === 'reminder') {
    if (!isNumber(input.dueAt) || input.dueAt <= now || input.dueAt > now + 366 * day) {
      throw new RequestError(400, 'Pick a reminder time within the next year.');
    }
    durationMs = input.dueAt - now;
  } else {
    remindAfterMinutes = input.remindAfterMinutes === undefined ? 30 : input.remindAfterMinutes;
    if (remindAfterMinutes !== null && (!isNumber(remindAfterMinutes) || remindAfterMinutes < minReminder || remindAfterMinutes > maxReminder)) {
      throw new RequestError(400, 'Enter a stopwatch alert between one minute and 24 hours.');
    }
  }
  const names = { stopwatch: 'Stopwatch', countdown: 'Countdown', reminder: 'Reminder' };
  return {
    id: randomUUID(), label: label.trim() || names[mode], mode, source, status: mode === 'reminder' ? 'scheduled' : 'running',
    elapsedMs: 0, startedAt: now, firstStartedAt: now, durationMs, dueAt: durationMs === null ? null : now + durationMs,
    remindAfterMinutes, updatedAt: now, sent: false,
  };
}

function noticeKey(id, startedAt) {
  return createHash('sha256').update(JSON.stringify([id, startedAt])).digest('hex');
}

function clockLabel(milliseconds) {
  const seconds = Math.floor(Math.max(0, milliseconds) / second);
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor(seconds / 60) % 60;
  const remainder = String(seconds % 60).padStart(2, '0');
  return hours ? `${hours}:${String(minutes).padStart(2, '0')}:${remainder}` : `${minutes}:${remainder}`;
}

function timerNotice(timer, now) {
  if (timer.mode === 'reminder') {
    return { tag: timer.id, title: 'Bump Book · Reminder due', body: timer.label };
  }
  if (timer.mode === 'countdown') {
    return { tag: timer.id, title: 'Bump Book · Countdown finished', body: `${timer.label} · ${clockLabel(timer.durationMs)} complete.` };
  }
  const status = timer.status === 'paused' ? 'Paused' : 'Running';
  return {
    tag: timer.id, title: 'Bump Book · Stopwatch still open',
    body: `${timer.label} · ${clockLabel(elapsedAt(timer, now))} elapsed · ${status}. Tap to open Timers.`,
  };
}

export async function createSharedTimers(dataDir, RequestError, options = {}) {
  const { getJournalTimers = () => [], publicOrigin, clock = Date.now, intervalMs = 2000, push = webPush } = options;
  const storage = createStorage(dataDir, RequestError);
  let state;
  try {
    state = await storage.read();
    if (!state) {
      const next = { version: 1, keys: webPush.generateVAPIDKeys(), timers: [], subscriptions: [], journalNotices: [] };
      await storage.write(next);
      state = next;
    }
  } catch {
    console.error('Could not set up shared timers. Check the Bump Book data folder.');
  }
  const subject = vapidSubject(publicOrigin);
  let queue = Promise.resolve();
  let pending = 0;
  let worker;

  function snapshot() {
    const now = clock();
    return {
      serverNow: now,
      timers: state?.timers.filter(timer => isActive(timer) || timer.updatedAt > now - day).map(timer => publicTimer(timer, now)) ?? [],
      publicKey: state?.keys.publicKey ?? null,
    };
  }

  function update(operation, background = false) {
    if (pending >= 10 && !background) throw new RequestError(503, 'Several timer changes are in progress. Try again in a moment.');
    pending++;
    const work = queue.then(async () => {
      if (!state) throw new RequestError(503, 'Shared timers could not access their storage on the server.');
      const next = structuredClone(state);
      const { result, changed } = operation(next, clock());
      if (changed) {
        await storage.write(next);
        state = next;
      }
      return result;
    });
    queue = work.catch(() => {}).finally(() => { pending--; });
    return work;
  }

  function collectNotices(next, now) {
    const jobs = [];
    for (const timer of next.timers) {
      if (!isActive(timer) || timer.sent) continue;
      if (timer.mode === 'stopwatch') {
        const checkInMs = timer.remindAfterMinutes === null ? null : timer.remindAfterMinutes * minute;
        if (checkInMs === null || (!timer.source && !isMoving(timer))) continue;
        const openMs = timer.source ? now - timer.firstStartedAt : elapsedAt(timer, now);
        if (openMs < checkInMs) continue;
      } else {
        if (!isMoving(timer) || timer.dueAt > now) continue;
        timer.status = 'finished';
        timer.elapsedMs = timer.durationMs;
        timer.startedAt = null;
        timer.updatedAt = now;
      }
      timer.sent = true;
      jobs.push(timer.dueAt === null || timer.dueAt > now - day ? timerNotice(timer, now) : null);
    }
    const known = new Set(next.journalNotices.map(row => row.key));
    let journal = [];
    try {
      const rows = getJournalTimers();
      if (Array.isArray(rows)) journal = rows;
    } catch { /* the next check can retry the journal */ }
    const overdueJournal = [];
    for (const row of journal) {
      if (!isObject(row) || typeof row.id !== 'string' || row.id.length > 200) continue;
      const started = typeof row.startedAt === 'number' ? row.startedAt : Date.parse(row.startedAt);
      if (!isNumber(started) || started > now) continue;
      const minutes = row.remindAfterMinutes ?? 30;
      if (!isNumber(minutes) || minutes < minReminder || minutes > maxReminder || now - started < minutes * minute) continue;
      const key = noticeKey(row.id, started);
      if (known.has(key)) continue;
      known.add(key);
      if (next.journalNotices.length >= maxJournalNotices) break;
      next.journalNotices.push({ key, at: now });
      const label = typeof row.label === 'string' && row.label.trim() ? row.label.trim().slice(0, 100) : 'Tracking session';
      overdueJournal.push({ key, text: `${label} · ${clockLabel(now - started)} elapsed` });
    }
    if (overdueJournal.length) {
      const [first] = overdueJournal;
      const more = overdueJournal.length - 1;
      const note = more ? ` and ${more} more ${more === 1 ? 'session' : 'sessions'}` : '';
      jobs.push({
        tag: first.key.slice(0, 32), title: 'Bump Book · Tracking session still open',
        body: `${first.text}${note}. Tap to open Timers.`,
      });
    }
    // Keep notice records for active journal entries, even for a timer left running for weeks.
    if (next.journalNotices.length > 500) {
      const active = new Set(journal.filter(isObject).map(row => noticeKey(row.id, typeof row.startedAt === 'number' ? row.startedAt : Date.parse(row.startedAt))));
      next.journalNotices = next.journalNotices.filter(row => row.at > now - 7 * day || active.has(row.key));
    }
    return jobs;
  }

  async function check() {
    const result = await update((next, now) => {
      const noticesBefore = next.journalNotices.length;
      const jobs = collectNotices(next, now);
      const previousTimers = next.timers.length;
      const previousSubscriptions = next.subscriptions.length;
      next.timers = next.timers.filter(timer => isActive(timer) || timer.updatedAt > now - day);
      next.subscriptions = next.subscriptions.filter(subscription => subscription.expirationTime === null || subscription.expirationTime > now);
      const changed = jobs.length > 0 || next.timers.length !== previousTimers || next.subscriptions.length !== previousSubscriptions
        || next.journalNotices.length !== noticesBefore;
      return { changed, result: jobs.filter(Boolean) };
    }, true);
    for (const notice of result) {
      const { tag } = notice;
      const payload = JSON.stringify({ ...notice, route: '#timers' });
      const removed = new Set();
      await Promise.all(state.subscriptions.map(async subscription => {
        try {
          await push.sendNotification(subscription, payload, {
            vapidDetails: { subject, ...state.keys }, TTL: 3600, urgency: 'high', timeout: 8000, topic: tag.replaceAll('-', '').slice(0, 32),
          });
        } catch (error) {
          if (error.statusCode === 404 || error.statusCode === 410) removed.add(subscription.endpoint);
          else console.warn('Bump Book could not deliver a timer notification.');
        }
      }));
      if (removed.size) await update(next => {
        next.subscriptions = next.subscriptions.filter(subscription => !removed.has(subscription.endpoint));
        return { changed: true };
      }, true);
    }
  }

  function tick() {
    if (!worker && state) worker = check().finally(() => { worker = undefined; });
    return worker || Promise.resolve();
  }

  const run = () => tick().catch(() => console.error('Bump Book could not check shared timer reminders.'));
  const interval = intervalMs > 0 && state ? setInterval(run, intervalMs) : null;
  interval?.unref();
  if (interval) void run();

  return {
    snapshot,
    tick,
    close: () => clearInterval(interval),
    async start(input) {
      const timer = await update((next, now) => {
        const candidate = newTimer(input, now, RequestError);
        const active = next.timers.filter(isActive);
        if (candidate.source && active.some(timer => timer.source === candidate.source)) {
          throw new RequestError(409, 'This activity already has a shared timer. Open Timers to view or stop it.');
        }
        if (active.length >= maxActiveTimers) throw new RequestError(400, 'Stop a shared timer before starting another.');
        next.timers = [candidate, ...active, ...next.timers.filter(timer => !isActive(timer)).slice(0, maxTimers - active.length - 1)];
        return { changed: true, result: candidate };
      });
      return { ...snapshot(), timer: publicTimer(timer, clock()) };
    },
    async control(input) {
      if (!isObject(input) || typeof input.id !== 'string' || !['pause', 'resume', 'stop'].includes(input.action)) {
        throw new RequestError(400, 'Choose a timer and a valid action.');
      }
      const timer = await update((next, now) => {
        const item = next.timers.find(timer => timer.id === input.id);
        if (!item) throw new RequestError(404, 'This shared timer could not be found.');
        if (!isActive(item)) return { result: item };
        if (input.action === 'resume') {
          if (item.status !== 'paused') return { result: item };
          item.status = item.mode === 'reminder' ? 'scheduled' : 'running';
          item.startedAt = now;
          item.dueAt = item.durationMs === null ? null : now + Math.max(0, item.durationMs - item.elapsedMs);
        } else {
          if (input.action === 'pause' && item.status === 'paused') return { result: item };
          item.elapsedMs = elapsedAt(item, now);
          if (item.durationMs !== null) item.elapsedMs = Math.min(item.elapsedMs, item.durationMs);
          item.startedAt = null;
          item.dueAt = null;
          item.status = input.action === 'stop' ? 'stopped' : 'paused';
        }
        item.updatedAt = now;
        return { changed: true, result: item };
      });
      return { ...snapshot(), timer: publicTimer(timer, clock()) };
    },
    async subscribe(input) {
      const subscription = pushSubscription(input, RequestError);
      await update((next, now) => {
        if (subscription.expirationTime !== null && subscription.expirationTime <= now) {
          throw new RequestError(400, 'This phone’s notification subscription has expired.');
        }
        const existing = next.subscriptions.filter(row => row.endpoint !== subscription.endpoint && (row.expirationTime === null || row.expirationTime > now));
        if (existing.length >= maxSubscriptions) throw new RequestError(400, 'Disable notifications on a device before registering another.');
        next.subscriptions = [...existing, subscription];
        return { changed: true };
      });
      return { ok: true };
    },
    async unsubscribe(input) {
      const endpoint = pushEndpoint(input?.endpoint, RequestError);
      await update(next => {
        const length = next.subscriptions.length;
        next.subscriptions = next.subscriptions.filter(row => row.endpoint !== endpoint);
        return { changed: next.subscriptions.length !== length };
      });
      return { ok: true };
    },
  };
}
