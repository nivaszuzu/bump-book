import { randomBytes } from 'node:crypto';
import { constants } from 'node:fs';
import { lstat, mkdir, open, rename, unlink } from 'node:fs/promises';
import path from 'node:path';
import { configuredIntegrations, serviceUrl } from './integrations.mjs';

const maxSettingsBytes = 64 * 1024;
const emptySettings = {
  mealie: { url: '', token: '' },
  radicale: { eventsUrl: '', tasksUrl: '', username: '', password: '' },
};
const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);

function readField(input, key, label, max, RequestError) {
  const value = input[key] === undefined ? '' : input[key];
  if (typeof value !== 'string' || Buffer.byteLength(value) > max || /[\u0000-\u001f\u007f]/.test(value)) {
    throw new RequestError(400, `${label} has an invalid format or is too long.`);
  }
  return value;
}

function readUrl(input, key, label, RequestError) {
  const value = readField(input, key, label, 2048, RequestError).trim();
  try {
    if (/[?#]/.test(value)) throw new Error();
    return serviceUrl(value, label)?.href || '';
  } catch {
    throw new RequestError(400, `${label} must be an HTTP or HTTPS URL without embedded credentials, a query, or a fragment.`);
  }
}

function validatedSettings(input, service, RequestError) {
  if (!isObject(input)) throw new RequestError(400, 'Supply valid connection settings.');
  if (service === 'mealie') {
    const url = readUrl(input, 'url', 'Mealie URL', RequestError);
    const token = readField(input, 'token', 'Mealie API token', 4096, RequestError).trim();
    if (!url) throw new RequestError(400, 'Enter your Mealie URL.');
    if (token && !/^[\x21-\x7e]+$/.test(token)) throw new RequestError(400, 'Enter a valid Mealie API token.');
    return { url, token };
  }
  const eventsUrl = readUrl(input, 'eventsUrl', 'Radicale event calendar URL', RequestError);
  const tasksUrl = readUrl(input, 'tasksUrl', 'Radicale task list URL', RequestError);
  const username = readField(input, 'username', 'Radicale username', 512, RequestError).trim();
  const password = readField(input, 'password', 'Radicale password', 4096, RequestError);
  if (!eventsUrl && !tasksUrl) throw new RequestError(400, 'Enter at least one Radicale collection URL.');
  if (!username || username.includes(':')) throw new RequestError(400, 'Enter a valid Radicale username.');
  return { eventsUrl, tasksUrl, username, password };
}

function sameOrigin(first, second) {
  return Boolean(first && second && new URL(first).origin === new URL(second).origin);
}

function canUseRadicalePassword(next, previous) {
  const previousUrls = [previous.eventsUrl, previous.tasksUrl];
  return next.username === previous.username && [next.eventsUrl, next.tasksUrl].filter(Boolean)
    .every(url => previousUrls.some(existing => sameOrigin(url, existing)));
}

function effectiveSettings(overrides, environment) {
  const { mealie, radicale } = overrides;
  return {
    mealie: mealie ? {
      ...mealie,
      token: mealie.token || (sameOrigin(mealie.url, environment.mealie.url) ? environment.mealie.token : ''),
    } : environment.mealie,
    radicale: radicale ? {
      ...radicale,
      password: radicale.password || (canUseRadicalePassword(radicale, environment.radicale) ? environment.radicale.password : ''),
    } : environment.radicale,
  };
}

function assertPrivate(info, isDirectory) {
  const validType = isDirectory ? info.isDirectory() : info.isFile() && info.nlink === 1;
  const processUser = process.getuid?.();
  if (!validType || (processUser !== undefined && (info.uid !== processUser || (info.mode & 0o077) !== 0))) {
    throw new Error('Insecure integration settings storage.');
  }
}

export async function createIntegrationSettings(dataDir, environment, RequestError) {
  const directory = path.join(dataDir, '.integrations');

  async function withDirectory(create, operation) {
    if (create) await mkdir(directory, { mode: 0o700 }).catch(error => { if (error.code !== 'EEXIST') throw error; });
    if (process.platform !== 'linux') {
      assertPrivate(await lstat(directory), true);
      return operation(directory);
    }
    // Anchor reads and writes to the checked directory even when the dataset permits renaming it.
    const handle = await open(directory, constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW);
    try {
      assertPrivate(await handle.stat(), true);
      return await operation(`/proc/self/fd/${handle.fd}`);
    } finally {
      await handle.close();
    }
  }

  async function load() {
    try {
      return await withDirectory(false, async folder => {
        const filename = path.join(folder, 'settings.json');
        if (!constants.O_NOFOLLOW) assertPrivate(await lstat(filename), false);
        const handle = await open(filename, constants.O_RDONLY | (constants.O_NOFOLLOW || 0) | (constants.O_NONBLOCK || 0));
        try {
          const info = await handle.stat();
          assertPrivate(info, false);
          if (info.size > maxSettingsBytes) throw new Error();
          const raw = JSON.parse(await handle.readFile('utf8'));
          if (!isObject(raw) || Object.keys(raw).some(key => !Object.hasOwn(emptySettings, key))) throw new Error();
          return Object.fromEntries(Object.entries(raw).map(([service, input]) => [service, validatedSettings(input, service, RequestError)]));
        } finally {
          await handle.close();
        }
      });
    } catch (error) {
      if (error.code === 'ENOENT') return {};
      throw error;
    }
  }

  async function persist(next) {
    await withDirectory(true, async folder => {
      const temporary = path.join(folder, `.settings-${randomBytes(8).toString('hex')}.tmp`);
      try {
        const handle = await open(temporary, 'wx', 0o600);
        try {
          await handle.writeFile(JSON.stringify(next));
          await handle.sync();
        } finally {
          await handle.close();
        }
        await rename(temporary, path.join(folder, 'settings.json'));
      } finally {
        await unlink(temporary).catch(() => {});
      }
    });
  }

  let saved;
  try {
    saved = await load();
  } catch {
    console.error('Could not load the integration settings directory. Check the Bump Book data folder.');
  }
  let effective = saved ? effectiveSettings(saved, environment) : emptySettings;
  let integrations = configuredIntegrations(effective, RequestError);
  let queue = Promise.resolve();
  let pending = 0;

  function describe() {
    if (!saved) throw new RequestError(503, 'Could not read saved connections. Check the permissions and contents of the .integrations folder in the server data directory.');
    const { mealie, radicale } = effective;
    return {
      settings: {
        mealie: { url: mealie.url, hasToken: Boolean(mealie.token), saved: Boolean(saved.mealie) },
        radicale: {
          eventsUrl: radicale.eventsUrl, tasksUrl: radicale.tasksUrl,
          username: radicale.username, hasPassword: Boolean(radicale.password), saved: Boolean(saved.radicale),
        },
      },
      integrations: integrations.status,
    };
  }

  return {
    get integrations() { return integrations; },
    describe,
    async update(input) {
      const { service, action } = input;
      if (!['mealie', 'radicale'].includes(service) || !['save', 'reset'].includes(action)) {
        throw new RequestError(400, 'Choose a connection and an action.');
      }
      if (pending >= 4) throw new RequestError(503, 'Several connection updates are in progress. Try again in a moment.');
      pending++;
      const operation = queue.then(async () => {
        if (!saved) return describe();
        const next = { ...saved };
        if (action === 'reset') {
          if (!Object.hasOwn(next, service)) return describe();
          delete next[service];
        } else {
          const candidate = validatedSettings(input, service, RequestError);
          if (service === 'mealie' && !candidate.token) {
            if (!effective.mealie.token || !sameOrigin(candidate.url, effective.mealie.url)) {
              throw new RequestError(400, 'Enter the Mealie API token for this server.');
            }
            candidate.token = saved.mealie?.token || '';
          }
          if (service === 'radicale' && !candidate.password) {
            if (!effective.radicale.password || !canUseRadicalePassword(candidate, effective.radicale)) {
              throw new RequestError(400, 'Enter the Radicale password for this server and username.');
            }
            candidate.password = saved.radicale?.password || '';
          }
          next[service] = candidate;
        }
        try {
          await persist(next);
        } catch {
          throw new RequestError(503, 'Could not save the connection. Check write access to the .integrations folder in the server data directory.');
        }
        saved = next;
        effective = effectiveSettings(saved, environment);
        integrations = configuredIntegrations(effective, RequestError);
        return describe();
      });
      queue = operation.catch(() => {});
      try { return await operation; }
      finally { pending--; }
    },
  };
}
