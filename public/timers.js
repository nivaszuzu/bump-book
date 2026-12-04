import { button, card, dateKey, el, empty, field, input, select } from './ui.js';

const terminal = new Set(['finished', 'stopped']);
const minute = 60_000;

function clock(milliseconds, down = false) {
  const seconds = Math.max(0, Math[down ? 'ceil' : 'floor'](milliseconds / 1000));
  return [seconds >= 3600 ? Math.floor(seconds / 3600) : null, Math.floor(seconds / 60) % 60, seconds % 60]
    .filter(value => value !== null).map(value => String(value).padStart(2, '0')).join(':');
}

function localDateTime(milliseconds) {
  const date = new Date(milliseconds);
  return `${dateKey(date)}T${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

function active(timer) { return !terminal.has(timer.status); }

export function createTimerController({ request, notify, onJournal, onExpired, mode }) {
  let snapshot = null;
  let received = 0;
  let failure = '';
  let polling;
  const viewers = new Set();
  const sources = new Map();

  function changed() {
    for (const view of viewers) view(snapshot, failure);
  }

  function accept(data) {
    if (!data || !Array.isArray(data.timers) || !Number.isFinite(data.serverNow)) return;
    if (snapshot && data.serverNow < snapshot.serverNow) return;
    snapshot = data;
    received = performance.now();
    failure = '';
    changed();
    onJournal?.(data);
    for (const link of sources.values()) {
      if (!link.id) continue;
      const item = data.timers.find(timer => timer.id === link.id);
      if (item?.status === 'stopped') {
        link.id = null;
        if (link.listener) link.listener(item);
        else link.remoteStop = item;
      }
    }
  }

  async function poll() {
    if (mode() !== 'server' || polling) return polling;
    polling = (async () => {
      try {
        const data = await request('/api/timers');
        if (mode() === 'server') accept(data);
      } catch (error) {
        if (mode() !== 'server') return;
        if (error.status === 401) return onExpired();
        failure = error.message;
        changed();
      }
    })();
    try { await polling; } finally { polling = null; }
  }

  function now() { return (snapshot?.serverNow ?? Date.now()) + (snapshot ? performance.now() - received : 0); }

  async function modify(path, body) {
    try {
      const data = await request(path, { method: 'POST', body });
      if (mode() === 'server') accept(data);
      return data;
    } catch (error) {
      if (error.status === 401 && mode() === 'server') onExpired();
      if (error.status === 404 || error.status === 409) poll();
      throw error;
    }
  }

  function listen(listener, cleanup) {
    viewers.add(listener);
    listener(snapshot, failure);
    cleanup(() => viewers.delete(listener));
  }

  function reset() {
    snapshot = null;
    failure = '';
    sources.clear();
  }

  function link(source, label, listener, cleanup) {
    const link = sources.get(source) || { id: null, queue: Promise.resolve(), listener: null };
    sources.set(source, link);
    link.listener = listener;
    if (link.remoteStop) {
      const item = link.remoteStop;
      link.remoteStop = null;
      queueMicrotask(() => { if (link.listener === listener) listener(item); });
    }
    cleanup(() => { if (link.listener === listener) link.listener = null; });
    function queue(task) {
      link.queue = link.queue.then(async () => {
        if (mode() === 'server') await task();
      }).catch(error => notify(`Could not sync ${label.toLowerCase()}. ${error.message}`));
    }
    return {
      start: (remindAfterMinutes = 30) => queue(async () => {
        if (link.id) return;
        const data = await modify('/api/timers', { mode: 'stopwatch', label, source, remindAfterMinutes });
        link.id = data.timer?.id || null;
      }),
      control: action => queue(async () => {
        const id = link.id;
        if (!id) return;
        if (action === 'stop') link.id = null;
        try {
          await modify('/api/timers/control', { id, action });
        } catch (error) {
          if (action === 'stop' && error.status !== 404) link.id = id;
          throw error;
        }
      }),
    };
  }

  window.setInterval(() => { if (!document.hidden) poll(); }, 4000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) poll(); });
  window.addEventListener('focus', poll);
  return { now, poll, listen, modify, link, reset };
}

function keyBytes(value) {
  const base64 = (value + '='.repeat((4 - value.length % 4) % 4)).replaceAll('-', '+').replaceAll('_', '/');
  return Uint8Array.from(atob(base64), character => character.charCodeAt(0));
}

function sameKey(left, right) {
  return !!left && left.byteLength === right.length && new Uint8Array(left).every((value, index) => value === right[index]);
}

function standalone() {
  return window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
}

export function phoneNotifications(ctx) {
  const supports = isSecureContext && 'Notification' in window && 'serviceWorker' in navigator && 'PushManager' in window;
  const canEnable = ctx.server && supports;
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const status = el('p', { class: 'muted', role: 'status' });
  let registration;
  let currentSubscription;
  let key;
  let ready = false;
  let subscribed = false;
  let loading = false;
  const toggle = button('Enable notifications on this phone', act, { class: 'primary', disabled: true });
  const description = card('Phone notifications',
    el('p', { class: 'muted' }, 'Turn on alerts on each phone. Tap an alert to open the shared Timers screen.'),
    ctx.server ? el('p', { class: 'muted' }, 'Timer names and times can appear on your lock screen.') : null,
    !ctx.server ? el('p', { class: 'muted' }, 'Sign in to your private Bump Book server to use shared alerts.') :
      !supports || (ios && !standalone()) ? el('p', { class: 'muted' }, ios
        ? 'In Safari, tap Share → Add to Home Screen, then open Bump Book from its icon to enable alerts.'
        : 'Open Bump Book over HTTPS in a browser that supports push notifications.') : toggle,
    status);
  async function getRegistration() {
    if (registration?.active) return registration;
    const existing = await navigator.serviceWorker.getRegistration();
    if (existing?.active) return existing;
    let timeout;
    try {
      return await Promise.race([
        navigator.serviceWorker.ready,
        new Promise((_, reject) => {
          timeout = setTimeout(() => reject(new Error('The app is still updating. Reopen Bump Book and try again.')), 4500);
        }),
      ]);
    } finally { clearTimeout(timeout); }
  }
  async function inspect() {
    if (!canEnable || (ios && !standalone())) return;
    status.textContent = 'Checking phone notification support…';
    toggle.disabled = true;
    try {
      const results = await Promise.all([getRegistration(), ctx.request('/api/timers')]);
      registration = results[0];
      if (!results[1].publicKey) throw new Error('The server could not initialize phone notifications.');
      key = keyBytes(results[1].publicKey);
      currentSubscription = await registration.pushManager.getSubscription();
      if (currentSubscription && !sameKey(currentSubscription.options.applicationServerKey, key)) {
        await currentSubscription.unsubscribe();
        currentSubscription = null;
      }
      subscribed = !!currentSubscription && Notification.permission === 'granted';
      ready = true;
      status.textContent = '';
    } catch (error) { status.textContent = error.message; }
    finally {
      toggle.disabled = false;
      toggle.textContent = !ready ? 'Retry setup' : subscribed
        ? 'Turn off notifications on this phone' : 'Enable notifications on this phone';
    }
  }
  async function act() {
    if (loading) return;
    if (!ready) return inspect();
    loading = true;
    toggle.disabled = true;
    try {
      if (subscribed) {
        await ctx.request('/api/timers/push', { method: 'DELETE', body: { endpoint: currentSubscription.endpoint } });
        await currentSubscription.unsubscribe();
        currentSubscription = null;
        subscribed = false;
        status.textContent = 'Notifications are off on this phone.';
        return;
      }
      if (Notification.permission === 'denied') throw new Error('Allow Bump Book notifications in your browser or phone settings and try again.');
      currentSubscription ||= await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
      try { await ctx.request('/api/timers/push', { method: 'POST', body: currentSubscription.toJSON() }); }
      catch (error) {
        await currentSubscription.unsubscribe().catch(() => {});
        currentSubscription = null;
        throw error;
      }
      subscribed = true;
      status.textContent = 'Notifications are enabled on this phone.';
    } catch (error) {
      status.textContent = error.message;
    } finally {
      loading = false;
      toggle.disabled = false;
      toggle.textContent = subscribed ? 'Turn off notifications on this phone' : 'Enable notifications on this phone';
    }
  }
  inspect();
  return description;
}

function timerForm(timers, suggestedName) {
  const label = input('timerLabel', 'text', suggestedName, { required: true, maxlength: 100, placeholder: 'e.g. Evening walk' });
  const type = select('timerMode', [['stopwatch', 'Stopwatch'], ['countdown', 'Countdown'], ['reminder', 'Scheduled reminder']], 'stopwatch');
  const alert = input('checkMinutes', 'number', 30, { min: 1, max: 1440, step: 1, inputmode: 'numeric' });
  const duration = input('durationMinutes', 'number', 5, { min: 0, max: 1440, step: 1, inputmode: 'numeric' });
  const seconds = input('durationSeconds', 'number', 0, { min: 0, max: 59, step: 1, inputmode: 'numeric' });
  const schedule = input('reminderAt', 'datetime-local', localDateTime(Date.now() + 15 * minute));
  const stopwatchFields = field('Remind me after (minutes)', alert, 'Clear this field to skip the check-in alert.');
  const countdownFields = el('div', { class: 'form-grid' }, field('Minutes', duration), field('Seconds', seconds));
  const scheduleFields = field('Schedule for', schedule, 'Uses this device’s local time.');
  const submit = el('button', { type: 'submit', class: 'primary' }, 'Start stopwatch');
  const status = el('p', { class: 'muted', role: 'status' });
  function updateFields() {
    stopwatchFields.hidden = alert.disabled = type.value !== 'stopwatch';
    countdownFields.hidden = duration.disabled = seconds.disabled = type.value !== 'countdown';
    scheduleFields.hidden = schedule.disabled = type.value !== 'reminder';
    submit.textContent = { stopwatch: 'Start stopwatch', countdown: 'Start countdown', reminder: 'Schedule reminder' }[type.value];
  }
  type.addEventListener('change', updateFields);
  updateFields();
  return el('form', { class: 'stack', onSubmit: async event => {
    event.preventDefault();
    const body = { label: label.value.trim(), mode: type.value };
    if (!body.label) return label.focus();
    if (body.mode === 'stopwatch') body.remindAfterMinutes = alert.value === '' ? null : Number(alert.value);
    if (body.mode === 'countdown') body.durationSeconds = Number(duration.value) * 60 + Number(seconds.value);
    if (body.mode === 'reminder') body.dueAt = new Date(schedule.value).getTime();
    if (body.mode === 'reminder' && !(body.dueAt > Date.now())) {
      status.textContent = 'Pick a reminder time in the future.';
      return;
    }
    if (body.mode === 'countdown' && !(body.durationSeconds > 0)) {
      status.textContent = 'Enter a countdown longer than zero.';
      return;
    }
    submit.disabled = true;
    try {
      await timers.modify('/api/timers', body);
      status.textContent = body.mode === 'reminder' ? 'Reminder scheduled.' : 'Shared timer started.';
    } catch (error) { status.textContent = error.message; }
    finally { submit.disabled = false; }
  } }, field('Name', label), field('Mode', type), stopwatchFields, countdownFields, scheduleFields, submit, status);
}

export function inlineTimerTools(timers, name) {
  return el('details', { class: 'record stack' },
    el('summary', {}, 'Stopwatch, countdown & reminders'),
    el('div', { class: 'stack' },
      el('p', { class: 'muted' }, 'Use these shared timers alongside this log.'),
      timerForm(timers, name),
      el('a', { class: 'button', href: '#timers' }, 'View shared timers')));
}

export function renderTimers(ctx, timers, suggestedName = '') {
  if (!ctx.server) {
    ctx.root.append(card('Shared timers', el('p', { class: 'muted' }, 'Open your self-hosted Bump Book to start timers or reminders that both phones can control.')));
    return;
  }
  const list = el('div', { class: 'stack' });
  const errorLine = el('p', { class: 'error-message', role: 'status' });
  let clocks = [];
  let latest;
  let signature;
  function paintClocks() {
    for (const { node, id, journal } of clocks) {
      const timer = latest?.timers.find(entry => entry.id === id && !!entry.journal === journal);
      if (!timer) continue;
      const now = timers.now();
      const delta = timer.status === 'running' ? Math.max(0, now - latest.serverNow) : 0;
      node.textContent = timer.mode === 'countdown' ? clock(timer.durationMs - timer.elapsedMs - delta, true)
        : timer.mode === 'reminder' ? timer.dueAt ? new Date(timer.dueAt).toLocaleString() : '—'
        : clock(timer.elapsedMs + delta);
    }
  }
  function action(timer, name, label) {
    const control = button(label, async () => {
      control.disabled = true;
      try {
        await timers.modify('/api/timers/control', { id: timer.id, action: name, journal: timer.journal === true });
      } catch (error) { ctx.notify(error.message); }
      finally { control.disabled = false; }
    });
    control.setAttribute('aria-label', `${label} ${timer.label}`);
    return control;
  }
  function row(timer) {
    const time = el('output', { class: 'exercise-clock', 'aria-label': `Time for ${timer.label}`, 'aria-live': 'off' });
    clocks.push({ node: time, id: timer.id, journal: timer.journal === true });
    const stopLabel = timer.mode === 'reminder' ? 'Cancel' : timer.journal ? 'End session' : 'Stop';
    return el('div', { class: 'record stack compact' },
      el('div', { class: 'toolbar' }, el('strong', {}, timer.label), el('span', { class: 'pill' },
        { running: 'Running', paused: 'Paused', scheduled: 'Scheduled', finished: 'Finished', stopped: 'Stopped' }[timer.status])),
      time,
      active(timer) ? el('div', { class: 'actions' },
        !timer.journal && !timer.source && timer.status === 'running' ? action(timer, 'pause', 'Pause') : null,
        !timer.journal && !timer.source && timer.status === 'paused' ? action(timer, 'resume', 'Resume') : null,
        action(timer, 'stop', stopLabel)) : null);
  }
  timers.listen((data, failure) => {
    errorLine.textContent = failure;
    latest = data;
    const entries = data?.timers || [];
    const key = JSON.stringify(entries.map(timer => [timer.id, timer.status, timer.label, timer.journal, timer.updatedAt]));
    if (signature !== key || !data) {
      signature = key;
      clocks = [];
      const running = entries.filter(active);
      const recent = entries.filter(timer => !active(timer)).slice(0, 5);
      const rows = !data ? [empty('Loading timers…')] : running.length ? running.map(row) : [empty('No active timers')];
      if (recent.length) rows.push(el('details', {}, el('summary', {}, 'Recently ended'), recent.map(row)));
      list.replaceChildren(...rows);
    }
    paintClocks();
  }, ctx.whileVisible);
  const ticker = setInterval(paintClocks, 250);
  ctx.whileVisible(() => clearInterval(ticker));
  ctx.root.append(card('Shared timers and reminders', errorLine, list),
    card('New timer or reminder', timerForm(timers, suggestedName)), phoneNotifications(ctx));
}
