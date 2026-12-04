import { randomBytes } from 'node:crypto';
import { constants } from 'node:fs';
import { lstat, mkdir, open, rename, unlink } from 'node:fs/promises';
import path from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';

const assetId = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const imageType = /^image\/(?:jpeg|png|webp|avif|gif)$/;
const videoType = /^video\/(?:mp4|webm|quicktime|x-m4v|mpeg|ogg|3gpp|x-matroska|x-msvideo|mp2t)$/;
const rangeSyntax = /^bytes=(?:\d{1,16}-\d{0,16}|-\d{1,16})$/;
const mediaPaths = { thumbnail: 'thumbnail?size=thumbnail', preview: 'thumbnail?size=preview', video: 'video/playback' };
const settingsBytes = 8192;
const pageSize = 36;
const metadataBytes = 2 * 1024 * 1024;
const imageBytes = 20 * 1024 * 1024;
const videoBytes = 1024 * 1024 * 1024;

function normalizeUrl(value, RequestError) {
  try {
    if (typeof value !== 'string' || value.length > 2048 || /[?#\s\\]/.test(value.trim())) throw new Error();
    const url = new URL(value.trim());
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new Error();
    url.pathname = url.pathname.replace(/\/+$/, '').replace(/\/api$/, '');
    return url.href.replace(/\/$/, '');
  } catch {
    throw new RequestError(400, 'Enter your Immich server URL, including http:// or https://.');
  }
}

function validateKey(value, RequestError) {
  const key = typeof value === 'string' ? value.trim() : '';
  if (!/^[\x21-\x7e]{1,4096}$/.test(key)) throw new RequestError(400, 'Enter a valid Immich API key.');
  return key;
}

function validDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000')) return false;
  const time = Date.parse(value);
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value;
}

function setPrivateDirectory(dataDir) {
  const directory = path.join(dataDir, '.immich');
  const assertPrivate = (info, folder) => {
    const uid = process.getuid?.();
    const validType = folder ? info.isDirectory() : info.isFile() && info.nlink === 1;
    if (!validType || (uid !== undefined && (info.uid !== uid || (info.mode & 0o077) !== 0))) {
      throw new Error('Insecure Immich settings storage.');
    }
  };
  async function withDirectory(create, operation) {
    if (create) await mkdir(directory, { mode: 0o700 }).catch(error => { if (error.code !== 'EEXIST') throw error; });
    if (process.platform !== 'linux') {
      assertPrivate(await lstat(directory), true);
      return operation(directory);
    }
    const handle = await open(directory, constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW);
    try {
      assertPrivate(await handle.stat(), true);
      return await operation(`/proc/self/fd/${handle.fd}`);
    } finally {
      await handle.close();
    }
  }
  return {
    async load() {
      try {
        return await withDirectory(false, async folder => {
          const file = path.join(folder, 'settings.json');
          if (!constants.O_NOFOLLOW) assertPrivate(await lstat(file), false);
          const handle = await open(file, constants.O_RDONLY | (constants.O_NOFOLLOW || 0) | (constants.O_NONBLOCK || 0));
          try {
            const info = await handle.stat();
            assertPrivate(info, false);
            if (info.size > settingsBytes) throw new Error('Invalid Immich settings file.');
            return JSON.parse(await handle.readFile('utf8'));
          } finally {
            await handle.close();
          }
        });
      } catch (error) {
        if (error.code === 'ENOENT') return {};
        throw error;
      }
    },
    async save(data) {
      await withDirectory(true, async folder => {
        const temporary = path.join(folder, `.settings-${randomBytes(8).toString('hex')}.tmp`);
        try {
          const handle = await open(temporary, 'wx', 0o600);
          try {
            await handle.writeFile(JSON.stringify(data));
            await handle.sync();
          } finally {
            await handle.close();
          }
          await rename(temporary, path.join(folder, 'settings.json'));
        } finally {
          await unlink(temporary).catch(() => {});
        }
      });
    },
  };
}

async function smallJson(response) {
  if (!response.body || Number(response.headers.get('content-length')) > metadataBytes) throw new Error();
  const chunks = [];
  let bytes = 0;
  for await (const chunk of response.body) {
    bytes += chunk.byteLength;
    if (bytes > metadataBytes) throw new Error();
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

function normalizeAsset(item) {
  if (!item || typeof item.id !== 'string' || !assetId.test(item.id) || !['IMAGE', 'VIDEO'].includes(item.type)) return null;
  const date = [item.localDateTime, item.fileCreatedAt].find(value => validDate(value?.slice?.(0, 10)))?.slice(0, 10) || '';
  const name = typeof item.originalFileName === 'string' ? item.originalFileName.replace(/[\u0000-\u001f\u007f]/g, '').trim().replace(/^data:/i, '').trim().slice(0, 180) : '';
  return { id: item.id.toLowerCase(), type: item.type, name: name || (item.type === 'VIDEO' ? 'Video' : 'Photo'), date };
}

async function discard(response) {
  await response.body?.cancel().catch(() => {});
}

export async function createImmich(dataDir, RequestError) {
  const store = setPrivateDirectory(dataDir);
  let current;
  try {
    const raw = await store.load();
    current = raw.url ? { url: normalizeUrl(raw.url, RequestError), apiKey: validateKey(raw.apiKey, RequestError) } : {};
  } catch {
    console.error('Could not read the Immich settings directory. Check the Bump Book data folder.');
  }
  let write = Promise.resolve();

  function readable() {
    if (!current) throw new RequestError(503, 'Could not read saved Immich settings. Check the .immich folder in Bump Book’s data directory.');
    return current;
  }

  function connection() {
    const config = readable();
    if (!config.apiKey) throw new RequestError(409, 'Connect your Immich server in Settings first.');
    return config;
  }

  function settings() {
    const config = readable();
    return { url: config.url || '', configured: Boolean(config.apiKey) };
  }

  async function upstream(config, resource, options = {}) {
    const { signal, headers, ...rest } = options;
    try {
      return await fetch(`${config.url}/api/${resource}`, {
        ...rest, redirect: 'manual', signal: signal || AbortSignal.timeout(12000),
        headers: { 'x-api-key': config.apiKey, 'accept-encoding': 'identity', ...headers },
      });
    } catch {
      throw new RequestError(502, 'Bump Book could not reach Immich. Check the server URL and confirm the Immich app is running.');
    }
  }

  async function checkStatus(response, isMedia) {
    if (response.ok) return;
    const { status } = response;
    await discard(response);
    if (status === 401 || status === 403) {
      throw new RequestError(502, 'Immich denied access. Check that the API key has asset.read and asset.view permissions.');
    }
    if (status === 404 && isMedia) throw new RequestError(404, 'This photo or video is unavailable in Immich.');
    if (status >= 300 && status < 400) throw new RequestError(502, 'Immich redirected the request. Use its final server URL in Settings.');
    throw new RequestError(502, 'Immich did not return the expected response. Check the server URL and API key.');
  }

  async function search(config, body) {
    const response = await upstream(config, 'search/metadata', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(body),
    });
    await checkStatus(response, false);
    try {
      const data = (await smallJson(response))?.assets;
      if (!Array.isArray(data?.items)) throw new Error();
      return data;
    } catch {
      throw new RequestError(502, 'Immich returned an invalid timeline response.');
    }
  }

  function configure(input) {
    const result = write.then(async () => {
      const previous = readable();
      let next;
      if (input.action === 'disconnect') next = {};
      else if (input.action === 'save') {
        const url = normalizeUrl(input.url, RequestError);
        const sameServer = previous.url === url;
        const apiKey = validateKey(input.apiKey || (sameServer ? previous.apiKey : ''), RequestError);
        next = { url, apiKey };
        await search(next, { size: 1, page: 1, visibility: 'timeline' });
      } else throw new RequestError(400, 'Choose to save or disconnect the Immich connection.');
      try {
        await store.save(next);
      } catch {
        throw new RequestError(503, 'Could not save the Immich connection. Check the server data folder permissions.');
      }
      current = next;
      return settings();
    });
    write = result.catch(() => {});
    return result;
  }

  async function timeline(params) {
    const config = connection();
    const page = Number(params.get('page') ?? 1);
    const from = params.get('from') || '';
    const to = params.get('to') || '';
    const type = params.get('type') || '';
    if (!Number.isSafeInteger(page) || page < 1 || page > 10000 || (type && !['IMAGE', 'VIDEO'].includes(type)) ||
        (from && !validDate(from)) || (to && !validDate(to)) || (from && to && from > to)) {
      throw new RequestError(400, 'Choose a valid date range and media type.');
    }
    const body = { page, size: pageSize, visibility: 'timeline' };
    if (type) body.type = type;
    const day = 86400000;
    // First use a wider instant range to cover the timezone where an asset was taken.
    if (from && from > '0001-01-01') body.takenAfter = new Date(Date.parse(from) - day).toISOString();
    if (to && to < '9999-12-30') body.takenBefore = new Date(Date.parse(to) + 2 * day).toISOString();
    const data = await search(config, body);
    const assets = data.items.slice(0, pageSize).map(normalizeAsset).filter(asset => asset &&
      (!from || asset.date >= from) && (!to || (asset.date && asset.date <= to)));
    return { assets, nextPage: page < 10000 && Number(data.nextPage) === page + 1 ? page + 1 : null };
  }

  async function media(req, res, params, securityHeaders) {
    const config = connection();
    const id = params.get('id') || '';
    const mode = params.get('mode') || '';
    if (!assetId.test(id) || !Object.hasOwn(mediaPaths, mode)) throw new RequestError(400, 'Choose a valid Immich photo or video.');
    const video = mode === 'video';
    const range = video ? req.headers.range : undefined;
    if (range && !rangeSyntax.test(range)) throw new RequestError(416, 'Choose one valid video byte range.');
    const controller = new AbortController();
    const cancel = () => controller.abort();
    res.on('close', cancel);
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(video ? 180000 : 20000)]);
    try {
      const upstreamHeaders = range ? { Range: range } : {};
      const response = await upstream(config, `assets/${id}/${mediaPaths[mode]}`, {
        method: req.method, signal, headers: upstreamHeaders,
      });
      const headers = { ...securityHeaders, 'Cache-Control': 'private, no-store' };
      const contentRange = response.headers.get('content-range');
      if (video && response.status === 416 && /^bytes \*\/\d+$/.test(contentRange || '')) {
        await discard(response);
        res.writeHead(416, { ...headers, 'Content-Range': contentRange, 'Accept-Ranges': 'bytes' }).end();
        return;
      }
      await checkStatus(response, true);
      const limit = video ? videoBytes : imageBytes;
      const type = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase() || '';
      const length = response.headers.get('content-length');
      const contentEncoding = response.headers.get('content-encoding');
      if (!(video ? videoType : imageType).test(type) || (contentEncoding && contentEncoding !== 'identity') ||
          (length !== null && (!/^\d+$/.test(length) || Number(length) > limit)) ||
          (response.status === 206 && !/^bytes \d+-\d+\/\d+$/.test(contentRange || '')) ||
          (req.method !== 'HEAD' && !response.body)) {
        await discard(response);
        throw new RequestError(502, 'Immich returned unsupported media or the file is too large to preview.');
      }
      headers['Content-Type'] = type;
      if (length !== null) headers['Content-Length'] = length;
      if (video && response.headers.get('accept-ranges') === 'bytes') headers['Accept-Ranges'] = 'bytes';
      if (response.status === 206) headers['Content-Range'] = contentRange;
      res.writeHead(response.status, headers);
      if (req.method === 'HEAD') return res.end();
      let bytes = 0;
      const limited = new Transform({ transform(chunk, encoding, callback) {
        bytes += chunk.byteLength;
        if (bytes > limit) return callback(new Error('Immich response exceeded the media limit.'));
        callback(null, chunk);
      } });
      await pipeline(Readable.fromWeb(response.body), limited, res, { signal }).catch(error => {
        if (!res.destroyed) res.destroy(error);
      });
    } finally {
      res.off('close', cancel);
    }
  }

  return { settings, configure, timeline, media };
}
