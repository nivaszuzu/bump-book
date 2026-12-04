import * as prenatal from './prenatal.js';
import { dateOrdinal } from './model.js';
import { dailyTrend } from './trend.js';
import { button, card, dateKey, el, empty, field, formatDate, input, uid } from './ui.js';

const maxSeconds = 24 * 60 * 60;
const maxFixAge = 15_000;
const maxFixGap = 30_000;
const maxAccuracy = 35;
const maxWalkingSpeed = 5;
const kilometres = new Intl.NumberFormat(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 3 });

let session;
let review;
let editingId;
let keepScreenOn = true;

export function isWalk(item) {
  return item.activityType === 'walk' || (!item.activityType && typeof item.name === 'string' &&
    /^(?:easy |daily |prenatal )?(?:walk|walking)$/i.test(item.name.trim()));
}

function clockTime(seconds) {
  const minutes = Math.floor(seconds / 60);
  const clock = `${String(minutes % 60).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
  return minutes >= 60 ? `${Math.floor(minutes / 60)}:${clock}` : clock;
}

function durationOf(record) {
  if (Number.isInteger(record.durationSeconds) && record.durationSeconds >= 0) return record.durationSeconds;
  return Number.isFinite(record.minutes) && record.minutes >= 0 ? Math.round(record.minutes * 60) : null;
}

function distanceOf(record) {
  return Number.isFinite(record.distanceKm) && record.distanceKm >= 0 ? record.distanceKm : null;
}

function metersBetween(first, next) {
  const radians = Math.PI / 180;
  const latDistance = (next.latitude - first.latitude) * radians;
  const lngDistance = (next.longitude - first.longitude) * radians;
  const part = Math.sin(latDistance / 2) ** 2 + Math.sin(lngDistance / 2) ** 2 *
    Math.cos(first.latitude * radians) * Math.cos(next.latitude * radians);
  return 2 * 6_371_000 * Math.asin(Math.sqrt(Math.min(1, Math.max(0, part))));
}

function sessionDistance(walk) {
  return walk?.hasDistance ? Math.round(walk.meters) / 1000 : null;
}

function charts(records) {
  const minutes = new Map();
  const distance = new Map();
  for (const item of records) {
    const seconds = durationOf(item);
    const km = distanceOf(item);
    if (seconds !== null) minutes.set(item.date, (minutes.get(item.date) || 0) + seconds / 60);
    if (km !== null) distance.set(item.date, (distance.get(item.date) || 0) + km);
  }
  return [
    dailyTrend({ title: 'Walking time by day', unit: 'min', series: [{ label: 'Minutes walked', values: minutes }],
      hint: 'Active walking time, added together for each day.' }),
    dailyTrend({ title: 'Walking distance by day', unit: 'km', series: [{ label: 'Distance walked', values: distance }],
      hint: 'GPS estimates and manual distances are added together. Walks without a distance are left out.' }),
  ];
}

export function renderWalking(ctx) {
  const records = ctx.state.records.filter(item => item.kind === 'activity' && isWalk(item))
    .sort((a, b) => b.date.localeCompare(a.date) || (b.createdAt || '').localeCompare(a.createdAt || ''));
  const editing = records.find(item => item.id === editingId);
  if (!editing) editingId = undefined;

  const geolocation = globalThis.isSecureContext ? navigator.geolocation : null;
  const gpsAvailable = typeof geolocation?.watchPosition === 'function';
  const wakeLock = globalThis.isSecureContext ? navigator.wakeLock : null;
  const screenSwitch = typeof wakeLock?.request === 'function' ? input('keepScreenOn', 'checkbox', '', { checked: keepScreenOn }) : null;
  const clock = el('output', { class: 'exercise-clock', 'aria-label': 'Walk elapsed time' }, '00:00');
  const meter = el('output', { class: 'pill', 'aria-label': 'Estimated walking distance' }, '—');
  const status = el('p', { class: 'muted', role: 'status' });
  const startGps = button('Start with GPS', () => start(true), { class: 'primary', disabled: !gpsAvailable });
  const startTimer = button('Start stopwatch', () => start(false));
  const pauseButton = button('Pause', () => { pause('Walk paused.'); resumeButton.focus({ preventScroll: true }); });
  const resumeButton = button('Resume', resume, { class: 'primary' });
  const finishButton = button('Finish walk', finish);
  const discardButton = button('Discard walk', () => {
    if (!session || !confirm('Discard this unfinished walk?')) return;
    shared?.control('stop');
    stopWatch();
    releaseScreen();
    session = undefined;
    draw();
    startTimer.focus({ preventScroll: true });
  });

  const duration = editing ? durationOf(editing) : review?.durationSeconds;
  const distance = editing ? distanceOf(editing) : review?.distanceKm;
  const day = input('walkDate', 'date', editing?.date || review?.date || dateKey(), { required: true });
  const minutes = input('walkMinutes', 'number', duration == null ? '' : Math.floor(duration / 60),
    { min: 0, max: 1440, step: 1, inputmode: 'numeric' });
  const seconds = input('walkSeconds', 'number', duration == null ? '' : duration % 60,
    { min: 0, max: 59, step: 1, inputmode: 'numeric' });
  const km = input('walkDistanceKm', 'number', distance == null ? '' : Number(distance.toFixed(3)),
    { min: 0, max: 500, step: 0.001, inputmode: 'decimal' });
  const save = el('button', { type: 'submit', class: 'primary' }, editing ? 'Save changes' : 'Save walk');
  const feedback = el('p', { role: 'status', class: 'muted' });
  const form = el('form', { class: 'stack', onSubmit: saveWalk },
    el('div', { class: 'form-grid' }, field('Date', day), field('Minutes', minutes), field('Seconds', seconds),
      field('Distance (km, optional)', km, 'Enter a manual distance or review the GPS estimate.')),
    el('div', { class: 'actions' }, save, editing ? button('Cancel edit', () => { editingId = undefined; ctx.rerender(); }) : null), feedback);

  let watchId = null;
  let generation = 0;
  let anchor = null;
  let recentFix = null;
  let lastFixTime = null;
  let watchingSince = null;
  let saving = false;
  let screenLock = null;
  let screenRequest = 0;
  const shared = ctx.linkTimer?.('walking', 'Walking stopwatch', timer => finish(timer), ctx.whileVisible);

  function releaseScreen() {
    screenRequest++;
    const previous = screenLock;
    screenLock = null;
    previous?.release().catch(() => {});
  }

  async function requestScreen() {
    if (!screenSwitch?.checked || !session || session.started === null || document.hidden) return;
    const request = ++screenRequest;
    try {
      const lock = await wakeLock.request('screen');
      if (request === screenRequest && !document.hidden) screenLock = lock;
      else await lock.release();
    } catch { /* The walk can continue if this device cannot keep the screen awake. */ }
  }

  screenSwitch?.addEventListener('change', () => {
    keepScreenOn = screenSwitch.checked;
    if (keepScreenOn) requestScreen();
    else releaseScreen();
  });

  function elapsedMs() {
    if (!session) return 0;
    return Math.min(maxSeconds * 1000, session.elapsedMs + (session.started === null ? 0 : performance.now() - session.started));
  }

  function drawClock() {
    const seconds = Math.floor(elapsedMs() / 1000);
    clock.textContent = clockTime(seconds);
    const estimate = session ? sessionDistance(session) : review?.distanceKm;
    meter.textContent = estimate == null ? 'Distance —' : `Est. ${kilometres.format(estimate)} km`;
    if (session && session.started !== null && seconds === maxSeconds) pause('The walk reached 24 hours. Finish and save it.');
    if (!session && review) clock.textContent = clockTime(review.durationSeconds);
  }

  function draw() {
    const running = session && session.started !== null;
    startGps.hidden = Boolean(session) || Boolean(editing);
    startTimer.hidden = startGps.hidden;
    pauseButton.hidden = !running;
    resumeButton.hidden = !session || running;
    resumeButton.textContent = session?.gps ? 'Resume with GPS' : 'Resume stopwatch';
    resumeButton.disabled = Boolean(session && session.elapsedMs >= maxSeconds * 1000);
    finishButton.hidden = !session;
    discardButton.hidden = !session;
    save.disabled = Boolean(session) || saving;
    status.textContent = session?.notice || (editing ? 'Editing a saved walk.' : review ? 'Review your walk below, then save it.' :
      gpsAvailable ? 'Choose GPS for an estimated distance, or use the stopwatch and enter a distance yourself.' :
        'GPS needs the HTTPS version of Bump Book and a device that shares location. You can still use the stopwatch or enter a walk manually.');
    drawClock();
  }

  function stopWatch() {
    generation++;
    const previous = watchId;
    watchId = null;
    anchor = null;
    recentFix = null;
    lastFixTime = null;
    watchingSince = null;
    if (previous !== null) geolocation?.clearWatch(previous);
  }

  function startWatch() {
    stopWatch();
    const check = generation;
    watchingSince = Date.now();
    const stillTracking = () => check === generation && session?.started != null && !document.hidden;
    const success = ({ coords, timestamp }) => {
      if (!stillTracking() || !Number.isFinite(timestamp) || timestamp < watchingSince - 1000 ||
          Date.now() - timestamp > maxFixAge || timestamp > Date.now() + 1000 || (lastFixTime !== null && timestamp <= lastFixTime)) return;
      const { latitude, longitude, accuracy } = coords;
      if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || !Number.isFinite(accuracy) ||
          Math.abs(latitude) > 90 || Math.abs(longitude) > 180 || accuracy < 0 || accuracy > maxAccuracy) {
        anchor = null;
        recentFix = null;
        lastFixTime = timestamp;
        session.notice = 'GPS signal is weak. The stopwatch is still running.';
        draw();
        return;
      }
      const fix = { latitude, longitude, accuracy, timestamp };
      const gap = lastFixTime === null ? Infinity : timestamp - lastFixTime;
      lastFixTime = timestamp;
      if (!anchor || gap > maxFixGap) {
        anchor = fix;
        recentFix = fix;
        session.notice = 'GPS found. Keep walking for a distance estimate.';
      } else {
        const deltaMeters = metersBetween(anchor, fix);
        const secondsBetween = (timestamp - anchor.timestamp) / 1000;
        // The distance anchor can be old when standing still. Also check the most recent fix.
        const hopAllowance = maxWalkingSpeed * gap / 1000 + recentFix.accuracy + fix.accuracy;
        if (deltaMeters / secondsBetween > maxWalkingSpeed || metersBetween(recentFix, fix) > hopAllowance) {
          anchor = null;
          recentFix = null;
          session.notice = 'One GPS reading was skipped. The stopwatch is still running.';
        } else {
          recentFix = fix;
          session.hasDistance = true;
          const driftLimit = Math.max(5, Math.hypot(anchor.accuracy, fix.accuracy) / 2);
          if (deltaMeters >= driftLimit) {
            session.meters += deltaMeters;
            anchor = fix;
          }
          session.notice = 'Measuring distance. Stay on this screen while walking.';
        }
      }
      draw();
    };
    const error = ({ code }) => {
      if (!stillTracking()) return;
      if (code === 1) {
        stopWatch();
        session.gps = false;
        session.notice = 'Location access is off. The stopwatch is still running. Enter a distance after your walk.';
      } else {
        anchor = null;
        recentFix = null;
        lastFixTime = null;
        session.notice = 'GPS is waiting for a usable location. The stopwatch is still running.';
      }
      draw();
    };
    try {
      const id = geolocation.watchPosition(success, error, { enableHighAccuracy: true, maximumAge: 0, timeout: 15_000 });
      if (check === generation) watchId = id;
      else geolocation.clearWatch(id);
    } catch {
      error({ code: 1 });
    }
  }

  function start(gps) {
    if (session || editing || saving || document.hidden || (gps && !gpsAvailable)) return;
    if (review) {
      if (!confirm('Start a new walk and discard the walk you have not saved yet?')) return;
      review = undefined;
      day.value = dateKey();
      minutes.value = '';
      seconds.value = '';
      km.value = '';
      feedback.textContent = '';
    }
    session = { date: dateKey(), elapsedMs: 0, started: null, meters: 0, hasDistance: false, gps };
    shared?.start();
    resume();
  }

  function pause(message) {
    if (!session || session.started === null) return;
    session.elapsedMs = elapsedMs();
    session.started = null;
    session.notice = message;
    shared?.control('pause');
    stopWatch();
    releaseScreen();
    draw();
  }

  function resume() {
    if (!session || session.started !== null || session.elapsedMs >= maxSeconds * 1000 || document.hidden) return;
    session.started = performance.now();
    session.notice = session.gps ? 'Waiting for GPS. Keep this screen open.' : 'Stopwatch running.';
    shared?.control('resume');
    if (session.gps) startWatch();
    requestScreen();
    draw();
    pauseButton.focus({ preventScroll: true });
  }

  function finish(remoteTimer) {
    if (!session) return;
    const elapsed = elapsedMs();
    const remotelyStopped = remoteTimer?.status === 'stopped';
    const durationSeconds = Math.floor((remotelyStopped ? Math.min(elapsed, remoteTimer.elapsedMs) : elapsed) / 1000);
    if (!durationSeconds && !remotelyStopped) {
      ctx.notify('Track at least one second before finishing the walk.');
      return;
    }
    if (!remotelyStopped) shared?.control('stop');
    review = { date: session.date, durationSeconds, distanceKm: sessionDistance(session) };
    stopWatch();
    releaseScreen();
    session = undefined;
    day.value = review.date;
    minutes.value = Math.floor(review.durationSeconds / 60);
    seconds.value = review.durationSeconds % 60;
    km.value = review.distanceKm ?? '';
    feedback.textContent = remotelyStopped ? 'Walk stopped from another device. Check the time and distance before saving.'
      : 'Walk finished. Check the time and distance before saving.';
    draw();
    if (!remotelyStopped) save.focus();
  }

  async function saveWalk(event) {
    event.preventDefault();
    if (saving || session) return;
    const durationSeconds = Number(minutes.value) * 60 + Number(seconds.value);
    if (dateOrdinal(day.value) === null || !Number.isInteger(durationSeconds) || durationSeconds <= 0 || durationSeconds > maxSeconds) {
      feedback.textContent = 'Enter a date and a duration between one second and 24 hours.';
      return;
    }
    const distanceKm = km.value === '' ? null : Number(km.value);
    if (distanceKm !== null && (!Number.isFinite(distanceKm) || distanceKm < 0 || distanceKm > 500)) {
      feedback.textContent = 'Enter a distance between 0 and 500 km.';
      return;
    }
    const record = { kind: 'activity', activityType: 'walk', id: editing?.id || uid(), date: day.value,
      name: editing?.name || 'Walking', durationSeconds, minutes: durationSeconds / 60,
      createdAt: editing?.createdAt || new Date().toISOString() };
    if (distanceKm !== null) record.distanceKm = distanceKm;
    const previousReview = review;
    if (!editing) review = undefined;
    editingId = undefined;
    saving = true;
    draw();
    const saved = await ctx.commit(draft => {
      if (editing) draft.records = draft.records.map(item => item.id === editing.id ? record : item);
      else draft.records.push(record);
    });
    saving = false;
    if (saved) ctx.notify(editing ? 'Walk updated.' : 'Walk saved.');
    else {
      review = previousReview;
      editingId = editing?.id;
      draw();
    }
  }

  const onHidden = () => { if (document.hidden) pause('Walk paused while Bump Book was in the background.'); };
  const onPageHide = () => pause('Walk paused when you left Bump Book.');
  document.addEventListener('visibilitychange', onHidden);
  window.addEventListener('pagehide', onPageHide);
  const timer = window.setInterval(drawClock, 250);
  ctx.whileVisible(() => {
    pause('Walk paused when you left this screen.');
    stopWatch();
    releaseScreen();
    document.removeEventListener('visibilitychange', onHidden);
    window.removeEventListener('pagehide', onPageHide);
    window.clearInterval(timer);
  });

  const log = card(editing ? 'Edit walk' : 'Log a walk', form);
  log.id = 'walking-log';
  const history = records.length ? records.map(item => {
    const duration = durationOf(item);
    const distance = distanceOf(item);
    return el('div', { class: 'record toolbar' }, el('div', { class: 'stack compact' },
      el('strong', {}, item.name || 'Walking'), el('span', { class: 'muted' }, [formatDate(item.date),
        duration === null ? null : `${clockTime(duration)} elapsed`, distance === null ? null : `${kilometres.format(distance)} km`].filter(Boolean).join(' · '))),
    button('Edit', () => {
      if (session) { ctx.notify('Finish the current walk before editing a saved entry.'); return; }
      editingId = item.id;
      ctx.rerender();
      document.querySelector('#walking-log')?.scrollIntoView({ block: 'start' });
    }), button('Delete', () => {
      if (confirm('Delete this walking entry?')) ctx.commit(draft => { draft.records = draft.records.filter(entry => entry.id !== item.id); });
    }, { class: 'danger' }));
  }) : empty('No walks logged yet');

  ctx.root.append(card('Walking stopwatch', el('div', { class: 'actions' }, clock, meter), status,
    el('div', { class: 'actions' }, startGps, startTimer, pauseButton, resumeButton, finishButton, discardButton),
    ctx.timerTools?.('Walk'),
    screenSwitch ? el('label', { class: 'actions' }, screenSwitch, 'Keep screen awake during a walk') : null,
    el('p', { class: 'muted' }, 'GPS estimates distance while this screen is open and the phone is unlocked. Only time and distance enter the journal.')),
  log, ...charts(records), card('Walking history', history));
  if (prenatal.walkingDemonstration) ctx.root.append(card('Easy walk demonstration', prenatal.walkingDemonstration()));
  draw();
}
