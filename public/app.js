import { el, button, field, input, select, card, empty, dateKey, uid, formatDate } from './ui.js';
import { blankState, dateOrdinal, importState, MAX_BACKUP_BYTES, validateState } from './model.js';
import { newbornToday, renderTrack, renderWeight } from './tracker.js';
import { renderCare, renderMemories, renderPlan, nextCalendarEntries } from './studio.js';
import { browserStorage } from './storage.js';
import { renderPregnancyDate } from './learn.js';
import { renderPrenatalExercise } from './prenatal.js';
import { renderArcade } from './arcade.js';
import { isWalk, renderWalking } from './walking.js';
import { renderImmichSettings } from './immich.js';
import { createTimerController, inlineTimerTools, phoneNotifications, renderTimers } from './timers.js';

const root = document.querySelector('#main');
const scrollPane = root.closest('.layout');
const sidebar = document.querySelector('#sidebar');
const mobile = document.querySelector('#mobile-nav');
const actions = document.querySelector('#topbar-actions');
const toast = document.querySelector('#toast');
const pathKey = new URL('.', location.href).pathname;
const storageKey = `ten-month-bloom-v2:${pathKey}`;
const localJournal = browserStorage(storageKey);
const linkRoot = new URL('.', location.href);
const navigation = [
  ['today', 'Today', '⌂'],
  ['track', 'Track', '◷'],
  ['memories', 'Memories', '♡'],
  ['care', 'Care', '▤'],
  ['arcade', 'Arcade', '♧'],
  ['baby', 'Baby', '✦'],
];

let state = blankState();
let revision = 0;
let mode = 'loading';
let integrations = { mealie: false, radicale: false };
let toastTimer;
let writeQueue = Promise.resolve();
let expirationMessage = '';
let activityElapsed = 0;
let activityStarted = 0;
let journalRefreshPending = false;
let editingActivityId;
let homeDate;
const cleanups = new Set();
const reminded = new Set();
const timers = createTimerController({ request, notify, onJournal: refreshTimedJournal, onExpired: expireSession, mode: () => mode });

function refreshTimedJournal(snapshot) {
  if (mode !== 'server' || !['baby', 'kicks'].includes(page()) || snapshot.journalRevision <= revision ||
      journalRefreshPending || document.activeElement?.closest('form')) return;
  const kinds = page() === 'baby' ? ['baby-feed', 'baby-sleep'] : ['kick-session', 'contraction-session'];
  const labels = page() === 'baby' ? ['Baby feeding', 'Baby sleep'] : ['Kick session', 'Contraction session'];
  const opened = state.records.filter(row => kinds.includes(row.kind) && row.startedAt && !row.endedAt);
  const remote = new Set(snapshot.timers.filter(timer => timer.journal && labels.includes(timer.label)).map(timer => timer.id));
  if (opened.length === remote.size && opened.every(row => remote.has(row.id))) return;
  journalRefreshPending = true;
  const refresh = writeQueue.then(async () => {
    if (mode !== 'server' || snapshot.journalRevision <= revision) return;
    await loadServerState();
    if (['baby', 'kicks'].includes(page())) render();
  }).catch(error => { if (error.status === 401) expireSession(); });
  writeQueue = refresh;
  refresh.finally(() => { journalRefreshPending = false; });
}

function notify(message) {
  window.clearTimeout(toastTimer);
  toast.textContent = typeof message === 'string' ? message : String(message || '');
  toast.hidden = false;
  toastTimer = window.setTimeout(() => { toast.hidden = true; }, 5500);
}

function expireSession() {
  expirationMessage = 'Your session ended. Sign in again to continue.';
  state = blankState();
  mode = 'locked';
  timers.reset();
  render();
}

function rememberedServer() {
  try { return localStorage.getItem(`${storageKey}:server`) === 'yes'; }
  catch { return false; }
}

function rememberServer() {
  try { localStorage.setItem(`${storageKey}:server`, 'yes'); }
  catch { /* The server remains authoritative. */ }
}

async function request(path, options = {}) {
  const url = new URL(path.replace(/^\//, ''), linkRoot);
  const config = { method: options.method || 'GET', cache: 'no-store', credentials: 'same-origin' };
  if (options.body !== undefined) {
    config.headers = { 'Content-Type': 'application/json' };
    config.body = JSON.stringify(options.body);
  }
  const response = await fetch(url, config);
  const contentType = response.headers.get('Content-Type') || '';
  const body = contentType.includes('application/json') ? await response.json() : null;
  if (!response.ok || !body) {
    const error = new Error(body?.error || 'The server is unavailable. Check the connection and try again.');
    error.status = response.status;
    throw error;
  }
  return body;
}

async function loadServerState() {
  const data = await request('/api/state');
  const next = data.data === null ? blankState() : validateState(data.data);
  revision = data.revision;
  state = next;
}

async function boot() {
  mode = 'loading';
  render();
  try {
    const status = await request('/api/status');
    if (status.server) {
      rememberServer();
      integrations = status.integrations || integrations;
      mode = status.authenticated ? 'server' : 'locked';
      if (status.authenticated) await loadServerState();
    } else {
      throw new Error('No server API here.');
    }
  } catch (error) {
    if (rememberedServer() || mode === 'server') {
      mode = error.status === 401 ? 'locked' : 'offline';
    } else {
      mode = 'local';
      try {
        const saved = await localJournal.read();
        if (saved) state = validateState(JSON.parse(saved));
      } catch {
        mode = 'storage-error';
      }
    }
  }
  render();
}

function commit(mutator, { retry = true, onSaved = render } = {}) {
  const save = async () => {
    if (!['server', 'local'].includes(mode)) return false;
    try {
      for (let attempt = 0; attempt < 2; attempt++) {
        const draft = structuredClone(state);
        const replaced = mutator(draft);
        if (replaced === false) {
          if (attempt > 0) onSaved(state);
          return false;
        }
        const payload = replaced && replaced.schema === 2 ? replaced : draft;
        const next = validateState(JSON.parse(JSON.stringify(payload)));
        if (mode === 'local') {
          await localJournal.write(next);
        } else {
          try {
            const result = await request('/api/state', { method: 'PUT', body: { revision, data: next } });
            revision = result.revision;
          } catch (error) {
            if (error.status === 409) {
              await loadServerState();
              if (retry && attempt === 0) continue;
              render();
              throw new Error('The records changed on another device. Please try again.');
            }
            throw error;
          }
        }
        state = next;
        onSaved(next);
        return true;
      }
    } catch (error) {
      if (error.status === 401) expireSession();
      notify(error.name === 'QuotaExceededError' ? 'This browser is out of storage. Export a backup and remove unused attachments, or use a private server.' : error.message);
    }
    return false;
  };
  const operation = writeQueue.then(save);
  writeQueue = operation.catch(() => {});
  return operation;
}

function page() {
  if (location.hash === '#movement?activity') return 'walking';
  const value = location.hash.slice(1).split('?')[0];
  return ['today', 'track', 'checkin', 'kicks', 'food', 'supplements', 'movement', 'walking', 'memories', 'plan', 'care', 'weight', 'arcade', 'baby', 'settings', 'timers'].includes(value) ? value : 'today';
}

function go(route) {
  if (page() === route) return;
  location.hash = route;
}

function menu(current) {
  const active = ['checkin', 'kicks', 'food', 'supplements', 'movement', 'walking'].includes(current) ? 'track' :
    ['plan', 'weight'].includes(current) ? 'care' : current;
  const nav = (label, isMobile) => el('nav', { class: 'nav-stack', 'aria-label': label },
    navigation.map(([path, title, icon]) => el('a', {
      href: `#${path}`, class: `nav-link${active === path ? ' active' : ''}`,
      'aria-current': active === path ? 'page' : undefined,
    }, el('span', { class: 'nav-icon', 'aria-hidden': 'true' }, icon), el('span', {}, title))),
    isMobile ? null : el('a', {
      href: '#settings', class: `nav-link settings-nav${current === 'settings' ? ' active' : ''}`,
      'aria-current': current === 'settings' ? 'page' : undefined,
    }, el('span', { class: 'nav-icon', 'aria-hidden': 'true' }, '⚙'), 'Settings'));
  sidebar.replaceChildren(nav('Main navigation', false), el('div', { class: 'mode-label' },
    el('span', { class: 'mode-dot', 'aria-hidden': 'true' }), mode === 'server' ? 'Private server' : 'On this device'));
  mobile.replaceChildren(...nav('Main navigation', true).children);
  const timerLink = el('a', { class: 'button', href: '#timers', 'aria-current': current === 'timers' ? 'page' : undefined }, 'Timers');
  if (mode === 'server') timers.listen(snapshot => {
    const active = snapshot?.timers.filter(timer => !['stopped', 'finished'].includes(timer.status)).length || 0;
    timerLink.textContent = active ? `Timers (${active})` : 'Timers';
  }, cleanup => cleanups.add(cleanup));
  actions.replaceChildren(el('span', { class: 'mode-label top-mode' }, mode === 'server' ? 'Private server' : 'On this device'),
    timerLink,
    el('a', { class: 'button icon-button', href: '#settings', 'aria-label': 'Settings' }, '⚙'));
}

function heading(title, subtitle, trailing) {
  return el('div', { class: 'page-heading' }, el('div', { class: 'stack compact' },
    el('h1', {}, title), subtitle ? el('p', { class: 'muted' }, subtitle) : null), trailing);
}

function profileForm(isSetup = false) {
  const profile = state.profile;
  const stage = select('stage', [['pregnancy', 'Pregnancy'], ['postpartum', 'Postpartum and newborn']], profile.stage);
  const name = input('name', 'text', profile.name, { maxlength: 160, autocomplete: 'given-name' });
  const babyName = input('babyName', 'text', profile.babyName, { maxlength: 160 });
  const lmp = input('lmp', 'date', profile.lmp);
  const dueDate = input('dueDate', 'date', profile.dueDate);
  const birthDate = input('birthDate', 'date', profile.birthDate, { max: dateKey() });
  const clinic = input('clinic', 'text', profile.clinic, { maxlength: 160 });
  const dateBasis = select('dateBasis', [['lmp', 'Last menstrual period'], ['due', 'Estimated due date']], profile.dateBasis);
  const form = el('form', { class: 'stack', onSubmit: async event => {
    event.preventDefault();
    const updated = {
      setup: true, name: name.value.trim(), babyName: babyName.value.trim(), stage: stage.value,
      dateBasis: dateBasis.value, lmp: lmp.value, dueDate: dueDate.value, birthDate: birthDate.value, clinic: clinic.value.trim(),
    };
    const saved = await commit(draft => { draft.profile = updated; });
    if (saved && !isSetup) notify('Profile saved.');
  } },
  el('div', { class: 'form-grid' },
    field('Your name', name), field('Journey stage', stage), field('Last menstrual period', lmp),
    field('Estimated due date', dueDate), field('Use this date to calculate weeks', dateBasis),
    field('Baby’s birth date', birthDate), field('Baby’s name or nickname', babyName), field('Clinic or care team', clinic)),
  el('p', { class: 'muted' }, 'Fill in the details you want to track. You can change them in Settings.'),
  el('div', { class: 'actions' }, el('button', { type: 'submit', class: 'primary' }, isSetup ? 'Start my journal' : 'Save profile'),
    isSetup ? button('Skip for now', () => commit(draft => { draft.profile.setup = true; })) : null));
  return form;
}

function newbornMilestone() {
  const { profile } = state;
  const birth = dateOrdinal(profile.birthDate);
  const age = birth === null ? null : dateOrdinal(dateKey()) - birth;
  return {
    title: profile.babyName ? `Life with ${profile.babyName}` : 'Your newborn days',
    subtitle: age === null ? 'Set a birth date to follow your baby’s age.' :
      age === 0 ? 'Born today' : age > 0 ? `${age} ${age === 1 ? 'day' : 'days'} since birth` : 'Check the saved birth date',
    circle: age === null || age < 0 ? '✦' : age,
    label: age !== null && age >= 0 ? 'Days old' : '',
  };
}

function routeButton(label, route, props = {}) {
  return el('a', { class: 'button', href: `#${route}`, ...props }, label);
}

function timerShortcut(label) {
  return el('a', { class: 'button', href: `#timers?name=${encodeURIComponent(label)}` }, 'Timers & reminders');
}

function home() {
  const { profile, records } = state;
  root.append(heading(profile.name ? `Hello, ${profile.name}` : 'Today', formatDate(new Date(), {
    weekday: 'long', month: 'long', day: 'numeric',
  })));
  if (!profile.setup) {
    root.append(card('Make it yours', profileForm(true)));
    return;
  }
  if (profile.stage === 'postpartum') {
    const info = newbornMilestone();
    root.append(el('section', { class: 'hero today-hero' },
      el('div', { class: 'stack hero-copy' }, el('p', { class: 'eyebrow' }, 'Newborn'),
        el('h2', {}, info.title), el('p', {}, info.subtitle), routeButton('Open baby tracker', 'baby', { class: 'button primary' })),
      el('div', { class: 'hero-medallion', 'aria-hidden': 'true' }, el('strong', {}, info.circle), el('span', {}, info.label))));
  } else {
    root.append(renderPregnancyDate(profile, homeDate || dateKey(), (value, control) => {
      if (dateOrdinal(value) === null) return;
      homeDate = value === dateKey() ? undefined : value;
      render();
      root.querySelector(`[data-growth-control="${control}"]`)?.focus({ preventScroll: true });
    }, go));
  }

  const today = dateKey();
  const check = records.find(item => item.kind === 'checkin' && item.date === today);
  const upcoming = nextCalendarEntries(records, new Date()).slice(0, 3);
  const baby = profile.stage === 'postpartum' ? newbornToday(records) : null;
  const tracking = baby ? [
    ['Feeds', baby.feeds],
    ['Diapers', baby.diapers],
    ['Sleep', baby.sleepMs ? `${(baby.sleepMs / 3_600_000).toFixed(1)} h` : '—'],
  ] : [
    ['Water', check?.water == null || check.water === '' ? '—' : `${check.water} L`],
    ['Sleep', check?.sleep == null || check.sleep === '' ? '—' : `${check.sleep} h`],
    ['Mood', check?.mood || '—'],
  ];
  const quick = profile.stage === 'postpartum'
    ? [['✦', 'Log newborn care', 'Feeds, sleep, diapers', 'baby'], ['♡', 'Save a memory', 'Photos, milestones, letters', 'memories'],
        ['◷', 'My check-in', 'Rest, mood, and recovery', 'checkin']]
    : [['◷', 'Daily check-in', 'Water, sleep, mood', 'checkin'], ['◉', 'Log a kick', 'One tap to record a movement', 'kicks'],
        ['✧', 'Prenatal exercise', 'Daily ideas and timers', 'movement']];
  root.append(el('section', { class: 'stack' }, el('h2', { class: 'section-title' }, 'Quick actions'),
    el('div', { class: 'quick-grid' }, quick.map(([icon, title, detail, route]) => el('a', { href: `#${route}`, class: 'quick-card' },
      el('span', { class: 'tile-icon', 'aria-hidden': 'true' }, icon),
      el('span', { class: 'stack compact' }, el('strong', {}, title), el('span', { class: 'muted' }, detail)))))),
    el('div', { class: 'dashboard-columns' },
      card('Today’s log', el('div', { class: 'metric-grid' }, tracking.map(([label, value]) =>
        el('div', { class: 'metric' }, el('span', { class: 'muted' }, label), el('strong', {}, value)))),
      routeButton('Open log', profile.stage === 'postpartum' ? 'baby' : 'checkin')),
      card('Upcoming', upcoming.length ? el('div', { class: 'stack compact' }, upcoming.map(item => el('div', { class: 'record stack compact' },
        el('strong', {}, item.title), el('span', { class: 'muted' }, [formatDate(item.date), item.time].filter(Boolean).join(' · ')))))
        : empty('No upcoming reminders', 'Appointments and plans you add will show here.'), routeButton('Open Care', 'care'))));
}

function trackMenu() {
  const tracks = [
    ['◷', 'Daily check-in', 'Sleep, mood, hydration, and symptoms', 'checkin'],
    ['◉', 'Movement and contractions', 'Time sessions and review earlier logs', 'kicks'],
    ['⊕', 'Meals and nutrition', 'Meal plans, nutrients, groceries, and freezer meals', 'food'],
    ['⊞', 'Supplements and medication', 'Daily tablets, scheduled times, and dose history', 'supplements'],
    ['✧', 'Prenatal exercise', 'Daily movements, demonstrations, and timers', 'movement'],
    ['↗', 'Daily walking', 'Walk stopwatch, GPS distance, and graphs', 'walking'],
    ['▥', 'Weekly weight', 'Log measurements and see changes by pregnancy week', 'weight'],
  ];
  root.append(heading('Track', 'Choose a log to update or review.'),
    el('div', { class: 'track-grid' }, tracks.map(([icon, name, detail, route]) =>
      el('a', { href: `#${route}`, class: 'quick-card' }, el('span', { class: 'tile-icon', 'aria-hidden': 'true' }, icon),
        el('span', { class: 'stack compact' }, el('strong', {}, name), el('span', { class: 'muted' }, detail))))));
}

function showActivityLog() {
  document.querySelector('#activity-log')?.scrollIntoView({ block: 'start' });
}

function movement(ctx) {
  const records = state.records.filter(item => item.kind === 'activity' && !isWalk(item)).sort((a, b) =>
    b.date.localeCompare(a.date) || (b.createdAt || '').localeCompare(a.createdAt || ''));
  const edited = records.find(item => item.id === editingActivityId);
  const activity = input('activity', 'text', edited?.name || '', { required: true, maxlength: 160, placeholder: 'For example, stretching' });
  const date = input('date', 'date', edited?.date || dateKey(), { required: true });
  const minutes = input('minutes', 'number', edited?.minutes ?? '', { min: 1, max: 1440, required: true });
  const clock = el('output', { class: 'pill', 'aria-label': 'Elapsed time' });
  const elapsed = () => activityElapsed + (activityStarted ? Date.now() - activityStarted : 0);
  const shared = timers.link('activity', 'Activity stopwatch', timer => {
    activityElapsed = Math.min(elapsed(), timer.elapsedMs);
    activityStarted = 0;
    toggle.textContent = 'Start timer';
    updateClock();
    if (activityElapsed > 0 && !minutes.value) {
      minutes.value = Math.min(1440, Math.max(1, Math.round(activityElapsed / 60_000)));
    }
    notify('Activity stopwatch stopped on another device.');
  }, cleanup => cleanups.add(cleanup));
  const updateClock = () => {
    const seconds = Math.floor(elapsed() / 1000);
    clock.textContent = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
  };
  const toggle = button(activityStarted ? 'Pause' : 'Start timer', () => {
    if (activityStarted) {
      activityElapsed = elapsed();
      activityStarted = 0;
      shared.control('pause');
    } else {
      activityStarted = Date.now();
      shared.start();
      shared.control('resume');
    }
    toggle.textContent = activityStarted ? 'Pause' : 'Resume';
    updateClock();
  });
  updateClock();
  const tick = window.setInterval(updateClock, 1000);
  cleanups.add(() => window.clearInterval(tick));
  const submit = el('button', { type: 'submit', class: 'primary' }, edited ? 'Save changes' : 'Save activity');
  const form = el('form', { class: 'stack', onSubmit: async event => {
    event.preventDefault();
    const name = activity.value.trim();
    if (!name) { activity.focus(); return; }
    const record = { kind: 'activity', id: edited?.id || uid(), date: date.value, name, activityType: 'other',
      minutes: Number(minutes.value), createdAt: edited?.createdAt || new Date().toISOString() };
    submit.disabled = true;
    editingActivityId = undefined;
    if (await commit(draft => {
      if (edited) draft.records = draft.records.map(item => item.id === edited.id ? record : item);
      else draft.records.push(record);
    })) {
      shared.control('stop');
      activityElapsed = 0;
      activityStarted = 0;
      if (page() === 'movement') render();
      notify(edited ? 'Activity updated.' : 'Activity saved.');
    } else {
      editingActivityId = edited?.id;
      submit.disabled = false;
    }
  } }, el('div', { class: 'form-grid' }, field('Activity name', activity), field('Date', date), field('Minutes', minutes)),
  el('div', { class: 'actions' }, submit, edited ? button('Cancel edit', () => { editingActivityId = undefined; render(); showActivityLog(); }) : null));
  const activityLog = card('Log an activity',
    el('div', { class: 'actions' }, clock, toggle,
      button('Use elapsed time', () => {
        if (elapsed() > 0) minutes.value = Math.min(1440, Math.max(1, Math.round(elapsed() / 60_000)));
        else notify('Start the timer before using elapsed time.');
      }),
      button('Reset timer', () => {
        shared.control('stop');
        activityElapsed = 0;
        activityStarted = 0;
        toggle.textContent = 'Start timer';
        updateClock();
      })), ctx.timerTools?.('Activity'), form);
  activityLog.id = 'activity-log';
  root.append(activityLog,
    card('Activity history', records.length ? records.map(item =>
      el('div', { class: 'record toolbar' }, el('div', { class: 'stack compact' }, el('strong', {}, item.name),
        el('span', { class: 'muted' }, `${formatDate(item.date)} · ${item.minutes} min`)),
      button('Edit', () => { editingActivityId = item.id; render(); showActivityLog(); }),
      button('Delete', () => {
        if (window.confirm('Delete this activity?')) commit(draft => { draft.records = draft.records.filter(record => record.id !== item.id); });
      }, { class: 'danger' }))) : empty('No activity logged yet')));
}

function downloadBackup(data = state, prefix = 'bump-book-backup') {
  const blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = el('a', { href: url, download: `${prefix}-${dateKey()}.json` });
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 2000);
}

async function restore(source) {
  try {
    const candidate = importState(source);
    if (!window.confirm(`Restore ${candidate.records.length} records and replace the current journal? Export a backup first if you want to keep the current records.`)) return;
    if (await commit(() => candidate, { retry: false })) notify('Backup restored.');
  } catch (error) {
    notify(error.message || 'Could not read the backup.');
  }
}

let installation;
window.addEventListener('beforeinstallprompt', event => { event.preventDefault(); installation = event; });

function integrationForm(service, initial) {
  const mealie = service === 'mealie';
  const title = mealie ? 'Mealie' : 'Radicale';
  const fields = mealie ? [
    ['url', 'Mealie base URL', 'url', 'The address of your Mealie server, without /api.'],
    ['token', 'API token', 'password'],
  ] : [
    ['eventsUrl', 'Calendar collection URL', 'url', 'The full URL of the collection used for events.'],
    ['tasksUrl', 'Task collection URL', 'url', 'The full URL of the collection used for tasks.'],
    ['username', 'Radicale username', 'text'],
    ['password', 'Radicale password', 'password'],
  ];
  const secretName = mealie ? 'token' : 'password';
  const hasSecretKey = mealie ? 'hasToken' : 'hasPassword';
  const controls = Object.fromEntries(fields.map(([name, , type]) => [name, input(name, type, '', {
    autocomplete: type === 'password' ? 'new-password' : 'off',
    autocapitalize: 'off', spellcheck: 'false', required: ['url', 'username'].includes(name),
  })]));
  const summary = el('div', { class: 'actions' });
  const secretHint = el('span');
  const status = el('p', { class: 'muted', role: 'status' });
  const submit = el('button', { class: 'primary', type: 'submit' }, `Save ${title} settings`);
  const test = button(`Test ${title} connection`, testConnection);
  const reset = button(`Reset ${title} settings`, () => {
    if (window.confirm(`Remove ${title} settings saved in Bump Book and restore any server defaults?`)) {
      save({ service, action: 'reset' });
    }
  });
  let current = initial;
  let busy = false;

  function refreshButtons() {
    for (const control of Object.values(controls)) control.disabled = busy;
    submit.disabled = busy;
    const configured = mealie ? integrations.mealie : integrations.radicaleEvents || integrations.radicaleTasks;
    test.disabled = busy || !configured;
    reset.disabled = busy;
    reset.hidden = !current.saved;
  }

  function applySettings(next) {
    current = next;
    for (const [name] of fields) controls[name].value = name === secretName ? '' : next[name] || '';
    controls[secretName].required = !next[hasSecretKey];
    secretHint.textContent = next[hasSecretKey]
      ? 'Leave blank to keep the current credential. Enter it again when changing the server.'
      : mealie ? 'Create a token in Mealie under Profile → API Tokens.' : 'Use the password you sign in to Radicale with.';
    const labels = mealie ? [['Mealie', integrations.mealie]] :
      [['Radicale events', integrations.radicaleEvents], ['Radicale tasks', integrations.radicaleTasks]];
    summary.replaceChildren(...labels.map(([name, ready]) => el('span', { class: 'pill' }, `${name} ${ready ? 'configured' : 'unconfigured'}`)));
    refreshButtons();
  }

  async function save(body) {
    if (busy) return;
    busy = true;
    refreshButtons();
    status.textContent = 'Saving…';
    try {
      const response = await request('/api/integrations/settings', { method: 'PUT', body });
      if (mode === 'server') {
        if (mealie) integrations = { ...integrations, mealie: response.integrations.mealie };
        else integrations = { ...integrations, radicale: response.integrations.radicale,
          radicaleEvents: response.integrations.radicaleEvents, radicaleTasks: response.integrations.radicaleTasks };
      }
      applySettings(response.settings[service]);
      status.textContent = body.action === 'save' ? `${title} settings saved.` : `${title} settings reset.`;
    } catch (error) {
      if (error.status === 401 && mode === 'server') expireSession();
      else status.textContent = error.message;
    } finally {
      busy = false;
      refreshButtons();
    }
  }

  async function testConnection() {
    if (busy) return;
    busy = true;
    refreshButtons();
    status.textContent = 'Testing the saved connection…';
    const checks = mealie ? [['Mealie', '/api/mealie/lists']] : [
      integrations.radicaleEvents ? ['Radicale events', '/api/radicale/calendar?kind=event'] : null,
      integrations.radicaleTasks ? ['Radicale tasks', '/api/radicale/calendar?kind=task'] : null,
    ].filter(Boolean);
    const results = await Promise.allSettled(checks.map(([, path]) => request(path)));
    if (mode === 'server' && results.some(result => result.status === 'rejected' && result.reason.status === 401)) {
      expireSession();
      return;
    }
    status.textContent = results.map((result, i) => result.status === 'fulfilled'
      ? `${checks[i][0]} connection works.` : `${checks[i][0]} could not connect. ${result.reason.message}`).join(' ');
    busy = false;
    refreshButtons();
  }

  const form = el('form', { class: 'stack', autocomplete: 'off', onSubmit: event => {
    event.preventDefault();
    const values = Object.fromEntries(fields.map(([name]) => [name, name === secretName ? controls[name].value : controls[name].value.trim()]));
    if (!mealie && !values.eventsUrl && !values.tasksUrl) {
      status.textContent = 'Enter a calendar collection URL, a task collection URL, or both.';
      controls.eventsUrl.focus();
      return;
    }
    save({ service, action: 'save', ...values });
  } }, el('div', { class: 'form-grid' }, fields.map(([name, label, , hint]) =>
    field(label, controls[name], name === secretName ? secretHint : hint))),
  el('div', { class: 'actions' }, submit, test, reset), status);
  applySettings(initial);
  return el('div', { class: 'record stack' }, el('h3', {}, title), summary, form);
}

function serverIntegrationSettings() {
  const content = el('div', { class: 'stack' });
  async function load() {
    content.replaceChildren(el('p', { class: 'muted', role: 'status' }, 'Loading connection settings…'));
    try {
      const response = await request('/api/integrations/settings');
      if (!content.isConnected || mode !== 'server') return;
      integrations = response.integrations;
      content.replaceChildren(integrationForm('mealie', response.settings.mealie), integrationForm('radicale', response.settings.radicale));
    } catch (error) {
      if (!content.isConnected) return;
      if (error.status === 401) return expireSession();
      const message = error.status === 404 ? 'Update the Bump Book server to manage connections here.' : error.message;
      content.replaceChildren(el('p', { class: 'error-message', role: 'alert' }, message), button('Try again', load));
    }
  }
  load();
  return card('Server integrations', el('p', { class: 'muted' }, 'Save and test your Mealie and Radicale connections here. Credentials stay on your Bump Book server, separate from journal backups.'), content);
}

function settings() {
  const file = input('backup', 'file', '', { accept: '.json,application/json' });
  file.addEventListener('change', async () => {
    const selected = file.files[0];
    file.value = '';
    if (!selected) return;
    if (selected.size > MAX_BACKUP_BYTES + 2 * 1024 * 1024) return notify('This backup exceeds the size limit.');
    try { await restore(JSON.parse(await selected.text())); }
    catch { notify('This file does not contain valid JSON.'); }
  });
  let legacy = null;
  try { legacy = localStorage.getItem('ten_month_bloom_v3'); } catch { /* Storage can be disabled. */ }
  const access = mode === 'server' ? 'Records are stored on the private server and shared across signed-in devices.' :
    'Records are stored in this browser. Export backups if you use this journal on another device or change its address.';
  root.append(heading('Settings', 'Manage your profile, backups, and device access.'),
    mode === 'server' ? serverIntegrationSettings() : card('Server integrations',
      el('p', { class: 'muted' }, 'Open your self-hosted Bump Book address and sign in to connect Mealie, Radicale, or Immich.')),
    mode === 'server' ? renderImmichSettings({ request }) : null,
    card('Profile and dates', profileForm()),
    card('Backups', el('p', { class: 'muted' }, access),
      el('p', { class: 'muted' }, 'Exports contain your journal and photos. Keep the file somewhere private.'),
      el('div', { class: 'actions' }, button('Export backup', () => downloadBackup(), { class: 'primary' })),
      field('Restore from a journal backup', file, 'Accepts backups from Bump Book and the original app.'),
      legacy ? button('Import from original app on this browser', () => {
        try { restore(JSON.parse(legacy)); } catch { notify('The original app’s saved data could not be read.'); }
      }) : null),
    card('Mobile and calendar',
      el('p', { class: 'muted' }, 'Add Bump Book to your home screen from your browser. Calendar and task alerts are available in compatible apps after sync.'),
      installation ? button('Install Bump Book', async () => { await installation.prompt(); installation = null; render(); }) : null,
      mode !== 'server' && 'Notification' in window ? button('Enable reminders while Bump Book is open', async () => {
        const permission = await Notification.requestPermission();
        notify(permission === 'granted' ? 'Open-app reminders are enabled.' : 'Browser notifications are unavailable. You can still add reminders to your calendar.');
      }) : null),
    mode === 'server' ? phoneNotifications({ server: true, request }) : null,
    mode === 'server' ? card('Server access', button('Sign out', async () => {
      try {
        await writeQueue;
        await request('/api/logout', { method: 'POST', body: {} });
        state = blankState();
        mode = 'locked';
        timers.reset();
        render();
      } catch (error) { notify(error.message); }
    })) : null);
}

function login() {
  const password = input('password', 'password', '', { required: true, autocomplete: 'current-password' });
  const errorLine = el('p', { class: 'error-message', role: 'alert' }, expirationMessage);
  const submit = el('button', { class: 'primary', type: 'submit' }, 'Sign in');
  const form = el('form', { class: 'stack', onSubmit: async event => {
    event.preventDefault();
    submit.disabled = true;
    errorLine.textContent = '';
    try {
      await request('/api/login', { method: 'POST', body: { password: password.value } });
      await loadServerState();
      mode = 'server';
      expirationMessage = '';
      render();
    } catch (error) {
      errorLine.textContent = error.message;
      submit.disabled = false;
      password.focus();
    }
  } }, field('Journal password', password), errorLine, submit);
  root.append(el('section', { class: 'card login-card stack' },
    el('img', { src: './bloom-192.png', alt: '', width: 66, height: 66 }),
    el('h1', {}, 'Open your journal'), el('p', { class: 'muted' }, 'Enter the password set on your Bump Book server.'), form));
}

function render() {
  for (const cleanup of cleanups) cleanup();
  cleanups.clear();
  root.replaceChildren();
  const available = ['server', 'local'].includes(mode);
  document.body.classList.toggle('is-gated', !available);
  if (!available) {
    actions.replaceChildren();
    sidebar.replaceChildren();
    mobile.replaceChildren();
    if (mode === 'loading') root.append(el('p', { class: 'loading', role: 'status' }, 'Opening your journal…'));
    if (mode === 'locked') login();
    if (mode === 'offline') root.append(card('Your server is offline', el('p', { class: 'muted' }, 'Reconnect to reach the shared journal.'), button('Try again', boot)));
    if (mode === 'storage-error') root.append(card('Could not read browser storage',
      el('p', { class: 'muted' }, 'Enable site storage or save the existing data before resetting this browser’s journal.'),
      button('Download raw saved file', async () => {
        try { downloadBackup(JSON.parse(await localJournal.read()), 'bloom-recovery'); }
        catch { notify('This browser could not read the saved file.'); }
      }), button('Reset browser journal', async () => {
        if (!window.confirm('Reset the saved journal on this browser?')) return;
        try { await localJournal.clear(); state = blankState(); boot(); }
        catch { notify('This browser has blocked storage.'); }
      }, { class: 'danger' })));
    return;
  }
  const current = page();
  menu(current);
  const ctx = { root, state, commit, rerender: render, notify, request, server: mode === 'server', integrations,
    whileVisible: cleanup => cleanups.add(cleanup), go, selectedDate: homeDate, linkTimer: timers.link,
    timerTools: mode === 'server' ? name => inlineTimerTools(timers, name) : undefined };
  if (ctx.server) timers.poll();
  try {
    if (current === 'today') home();
    else if (current === 'settings') settings();
    else if (current === 'timers') {
      const name = new URLSearchParams(location.hash.split('?')[1]).get('name')?.slice(0, 100);
      root.append(heading('Timers', 'See and stop shared timers from either phone.'));
      renderTimers(ctx, timers, name);
    }
    else if (current === 'track') trackMenu();
    else if (current === 'movement') {
      root.append(heading('Exercise and rest', '', el('div', { class: 'actions' },
        routeButton('Daily walking', 'walking'), routeButton('All logs', 'track'))));
      renderPrenatalExercise(ctx, homeDate);
      movement(ctx);
    } else if (current === 'walking') {
      root.append(heading('Daily walking', 'Time your walk and review your distance.', el('div', { class: 'actions' },
        routeButton('Prenatal exercise', 'movement'), routeButton('All logs', 'track'))));
      renderWalking(ctx);
    } else {
      const titles = {
        memories: ['Memories', 'Keep photos, milestones, stories, and letters together.'],
        plan: ['Plan', 'Appointments, reminders, and preparations for birth.'],
        care: ['Care', 'Reminders, keepsakes, and pregnancy progress.'],
        weight: ['Weekly weight', 'Review your measurements and the change between logged weeks.'],
        arcade: ['Mini-Arcade', 'Play together or pick a quality-time idea.'],
        checkin: ['Daily check-in', 'Record how you feel, what you notice, and how you rest.'],
        kicks: ['Movement and contractions', 'Log events in a timed session and review your history.'],
        food: ['Meals and nutrition', 'Plan meals, track nutrients, and prepare your shopping list.'],
        supplements: ['Supplements and medication', 'Set the times you were given and record each dose.'],
        baby: ['Baby tracker', 'Record feeds, sleep, diapers, measurements, and milestones.'],
      };
      const logPage = ['checkin', 'kicks', 'food', 'supplements'].includes(current);
      const timerName = { supplements: 'Medication reminder', care: 'Care reminder', plan: 'Planning reminder' }[current];
      const panel = el('div', { class: 'stack' });
      root.append(heading(...titles[current], el('div', { class: 'actions' },
        logPage ? routeButton('All logs', 'track') : null,
        ctx.server && timerName ? timerShortcut(timerName) : null)), panel);
      ctx.root = panel;
      if (current === 'memories') renderMemories(ctx);
      else if (current === 'plan') renderPlan(ctx);
      else if (current === 'care') renderCare(ctx);
      else if (current === 'weight') renderWeight(ctx);
      else if (current === 'arcade') renderArcade(ctx);
      else renderTrack(ctx, current);
    }
  } catch (error) {
    root.append(card('This page could not open', el('p', { class: 'muted' }, 'Your records are still available under Settings → Backups.'),
      routeButton('Open Settings', 'settings')));
    console.error(error);
  }
}

function checkReminders() {
  if (!['server', 'local'].includes(mode)) return;
  const now = new Date();
  for (const item of nextCalendarEntries(state.records, now)) {
    if (!item.time || !Number.isInteger(item.leadMinutes) || item.leadMinutes < 0) continue;
    const eventTime = new Date(`${item.date}T${item.time}`).valueOf();
    const lead = item.leadMinutes * 60_000;
    const mark = `${item.id}:${item.date}:${item.time}`;
    if (now < eventTime - lead || now > eventTime + 60_000 || reminded.has(mark)) continue;
    reminded.add(mark);
    if ('Notification' in window && Notification.permission === 'granted') {
      navigator.serviceWorker?.getRegistration().then(registration => registration
        ? registration.showNotification('Bump Book reminder', { body: 'Open Care for details.', tag: 'bloom-calendar' })
        : notify(`Calendar reminder at ${item.time}`)).catch(() => notify(`Calendar reminder at ${item.time}`));
    } else if (document.visibilityState === 'visible') {
      notify(`Calendar reminder at ${item.time}`);
    }
  }
}

window.addEventListener('hashchange', () => {
  if (location.hash === '#main') return;
  if (page() !== 'movement') editingActivityId = undefined;
  render();
  root.focus({ preventScroll: true });
  scrollPane.scrollTop = 0;
  window.scrollTo(0, 0);
});
if ('serviceWorker' in navigator) navigator.serviceWorker.addEventListener('message', event => {
  if (event.data?.type === 'open-bloom-page' && ['care', 'timers'].includes(event.data.page)) go(event.data.page);
});
document.querySelector('.skip-link').addEventListener('click', event => {
  event.preventDefault();
  scrollPane.scrollTop = 0;
  root.focus();
});
window.setInterval(checkReminders, 30_000);
if ('serviceWorker' in navigator && window.isSecureContext) navigator.serviceWorker.register('./sw.js').catch(() => {});
boot();
