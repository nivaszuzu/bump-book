import { el, button, field, input, textarea, select, card, empty, dateKey, uid, formatDate, imageData } from './ui.js';
import { dateOrdinal } from './model.js';
import { immichAttachments, immichPicker } from './immich.js';

const memoryKinds = [
  ['memory', 'Memory or letter'], ['milestone', 'Milestone'], ['ultrasound', 'Ultrasound'],
  ['bump-photo', 'Bump photo'], ['baby-name', 'Baby name'], ['birth', 'Birth and welcome'],
  ['loved-one', 'Note from a loved one'],
];

const planKinds = [
  ['appointment', 'Doctor visit'], ['reminder', 'Reminder'], ['question', 'Doctor question'],
  ['plan-note', 'Planning note'], ['birth-plan', 'Birth plan'], ['nursery', 'Nursery'],
  ['hospital-bag', 'Hospital bag'], ['baby-shower', 'Baby shower'], ['budget', 'Budget'],
];

const memoryCategories = [
  ['journal', 'Journal entry'], ['positive-test', 'Positive test'], ['announcement', 'Pregnancy announcement'],
  ['first-kicks', 'First kicks'], ['feelings', 'Feelings'], ['cravings', 'Cravings'],
  ['celebration', 'Celebration'], ['keepsake', 'Keepsake'], ['letter', 'Letter to baby or family'],
];

const keepsakes = [
  { key: 'reactions', title: 'How Everyone Reacted', legacyTitle: 'Announcement reactions', hint: 'Remember the first reactions and who was there.' },
  { key: 'letter-to-mom', title: 'Last Letter to Mom', legacyTitle: 'Letter to Mom', hint: 'Write a letter in your own words.' },
  { key: 'letter-to-future-self', title: 'Letter to My Future Self', legacyTitle: 'Letter to my future self', hint: 'Save something you would like to read later.' },
];

const prompts = [
  'What surprised you this week?',
  'What do you want to remember about today?',
  'What would you tell your baby about this week?',
  'Who supported you this week, and how?',
];

const nameStatuses = [['considering', 'Considering'], ['favorite', 'Favorite'], ['rejected', 'Rejected'], ['chosen', 'Chosen']];

const bagItems = [
  'Medical records and scan reports', 'ID and insurance information', 'Comfortable clothes and toiletries',
  'Phone charger', 'Baby clothes and blanket', 'Going-home outfits',
];

const schedulerKinds = new Set(['appointment', 'reminder']);
const checklistKinds = new Set(['question', 'nursery', 'hospital-bag', 'baby-shower']);
const recurrence = { daily: 'DAILY', weekly: 'WEEKLY', monthly: 'MONTHLY' };
const dayMs = 86_400_000;
let careSection = 'reminders';

function sortRecords(records, direction = 'desc') {
  return [...records].sort((a, b) => {
    const dateOrder = String(a.date || '').localeCompare(String(b.date || '')) || String(a.time || '').localeCompare(String(b.time || ''));
    return direction === 'desc' ? -dateOrder : dateOrder;
  });
}

function recordFilter(ctx, kinds) {
  const allowed = new Set(kinds.map(([kind]) => kind));
  return ctx.state.records.filter(({ kind }) => allowed.has(kind));
}

function recordLabel(list, value) {
  return list.find(([key]) => key === value)?.[1] || '';
}

function labeledInput(label, name, value, type = 'text', props = {}) {
  return field(label, input(name, type, value ?? '', props));
}

function attachmentFields(ctx, controls, original) {
  const picker = immichPicker(ctx.server ? ctx.request : null, original.immichMedia);
  controls.push(field(original.photo ? 'Replace device photo' : 'Photo from this device', input('photo', 'file', '', { accept: 'image/*' })));
  if (original.photo) controls.push(field('Remove device photo', input('removePhoto', 'checkbox', 'yes')));
  if (ctx.server || original.immichMedia?.length) controls.push(picker.control);
  return picker;
}

async function saveAttachments(data, next, original, picker) {
  const file = data.get('photo');
  if (file?.size) next.photo = await imageData(file);
  else if (original.photo && !data.has('removePhoto')) next.photo = original.photo;
  const assets = picker ? picker.assets : original.immichMedia;
  if (assets?.length) next.immichMedia = assets;
}

function putRecord(ctx, record) {
  return ctx.commit(state => {
    const index = state.records.findIndex(({ id }) => id === record.id);
    if (index === -1) state.records.unshift(record);
    else state.records[index] = record;
  });
}

function removeRecord(ctx, record) {
  if (!window.confirm(`Delete “${record.title}”?`)) return;
  return ctx.commit(state => {
    state.records = state.records.filter(({ id }) => id !== record.id);
  });
}

function editor(host, title, controls, onSave, onCancel) {
  const submit = el('button', { type: 'submit', class: 'primary' }, 'Save');
  const cancel = button('Cancel', () => { host.replaceChildren(); onCancel?.(); });
  const message = el('p', { class: 'muted', role: 'status', hidden: true });
  const form = el('form', { class: 'stack' }, el('div', { class: 'form-grid' }, ...controls), message,
    el('div', { class: 'actions' }, submit, cancel));
  form.addEventListener('submit', async event => {
    event.preventDefault();
    submit.disabled = true;
    cancel.disabled = true;
    message.hidden = true;
    try {
      if (await onSave(new FormData(form)) === false) {
        message.textContent = 'The entry could not be saved. Your changes are still here.';
        message.hidden = false;
      } else {
        host.replaceChildren();
      }
    } catch (error) {
      message.textContent = error.message || 'The entry could not be saved.';
      message.hidden = false;
    } finally {
      submit.disabled = false;
      cancel.disabled = false;
    }
  });
  host.replaceChildren(card(title, form));
  host.scrollIntoView({ block: 'nearest' });
  form.querySelector('input,textarea,select')?.focus();
}

function memoryEditor(ctx, host, original = {}) {
  const kind = original.kind || 'memory';
  const controls = [
    labeledInput('Title', 'title', original.title, 'text', { required: true, maxlength: 150 }),
    labeledInput('Date', 'date', original.date || dateKey(), 'date', { required: true }),
  ];
  if (kind === 'memory') {
    const category = recordLabel(memoryCategories, original.category) ? original.category : 'journal';
    controls.push(field('Category', select('category', memoryCategories, category)));
  }
  if (['milestone', 'ultrasound', 'bump-photo'].includes(kind)) {
    controls.push(labeledInput('Pregnancy week', 'week', original.week, 'number', { min: 0, max: 45 }));
  }
  if (kind === 'ultrasound' || kind === 'bump-photo') controls.push(labeledInput('Size or measurement', 'size', original.size));
  if (kind === 'baby-name') {
    controls.push(field('Status', select('status', nameStatuses, original.status || 'considering')));
    controls.push(labeledInput('Meaning or origin', 'meaning', original.meaning));
  }
  if (kind === 'loved-one') controls.push(labeledInput('From', 'author', original.author));
  if (kind === 'birth') {
    controls.push(labeledInput('Baby’s name', 'babyName', original.babyName || ctx.state.profile?.babyName));
    controls.push(labeledInput('Time', 'time', original.time, 'time'));
    controls.push(labeledInput('Hospital or birth location', 'location', original.location));
    controls.push(labeledInput('Birth weight (kg)', 'weight', original.weight, 'number', { min: 0.01, step: 0.01 }));
    controls.push(labeledInput('Length (cm)', 'length', original.length, 'number', { min: 0.1, step: 0.1 }));
  }
  const picker = kind !== 'baby-name' ? attachmentFields(ctx, controls, original) : null;
  controls.push(checkbox('Keep out of the gift book by default', 'privateEntry', original.privateEntry === true));
  controls.push(field(kind === 'birth' ? 'Birth story or welcome message' : 'Notes', textarea('notes', original.notes || '', { rows: 5, maxlength: 10000 })));
  editor(host, original.id ? `Edit ${recordLabel(memoryKinds, kind).toLowerCase()}` : recordLabel(memoryKinds, kind), controls, async data => {
    const title = String(data.get('title')).trim();
    if (!title) throw new Error('Enter a title.');
    const next = { id: original.id || uid(), kind, title, date: data.get('date'), notes: String(data.get('notes') || '').trim() };
    if (original.keepsakeKey) next.keepsakeKey = original.keepsakeKey;
    if (data.has('privateEntry')) next.privateEntry = true;
    for (const key of ['category', 'week', 'size', 'status', 'meaning', 'author', 'babyName', 'time', 'location', 'weight', 'length']) {
      const value = data.get(key);
      if (typeof value === 'string' && value.trim()) next[key] = value.trim();
    }
    await saveAttachments(data, next, original, picker);
    return putRecord(ctx, next);
  });
}

function memoryDetails(record, { includePhoto = true, printing = false } = {}) {
  const detail = [
    record.week && `Week ${record.week}`, record.size, record.author && `From ${record.author}`, record.babyName, record.time,
    record.location, record.weight && `${record.weight} kg`, record.length && `${record.length} cm`,
    recordLabel(nameStatuses, record.status), record.meaning,
  ].filter(Boolean).join(' · ');
  return [
    detail && el('p', { class: 'muted' }, detail),
    ...(includePhoto ? mediaDetails(record, printing) : []),
    record.notes && el('p', { class: 'memory-notes' }, record.notes),
  ].filter(Boolean);
}

function hasPhoto(record) {
  return typeof record.photo === 'string' && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(record.photo);
}

function hasMedia(record) {
  return hasPhoto(record) || Boolean(record.immichMedia?.length);
}

function mediaDetails(record, printing = false) {
  const attachments = immichAttachments(record.immichMedia, { printing });
  if (!hasPhoto(record)) return attachments;
  const localPhoto = el('img', { class: 'memory-photo', src: record.photo, alt: record.title || record.name || 'Keepsake photo', loading: 'lazy' });
  return [localPhoto, ...attachments];
}

async function printSheet(sheet, ctx) {
  document.getElementById('bloom-print-memories')?.remove();
  document.body.append(sheet);
  const originalTitle = document.title;
  try {
    await Promise.all(Array.from(sheet.querySelectorAll('img'), async image => {
      image.loading = 'eager';
      try { await image.decode(); }
      catch {
        if (image.hasAttribute('data-immich-photo')) {
          image.hidden = true;
          image.nextElementSibling.hidden = false;
        } else throw new Error(`Could not open the photo for “${image.alt}”. Exclude that entry or turn off photos and try again.`);
      }
    }));
    document.title = sheet.querySelector('h1').textContent;
    window.addEventListener('afterprint', () => {
      document.title = originalTitle;
      sheet.remove();
    }, { once: true });
    window.print();
  } catch (error) {
    sheet.remove();
    document.title = originalTitle;
    ctx.notify(error.message || 'The book could not be printed.');
  }
}

function bookEntry(record, includePhotos) {
  return el('article', { class: 'book-entry' }, el('h3', {}, record.title || record.name || 'Memory'),
    el('p', { class: 'book-date' }, formatDate(record.date)), ...memoryDetails(record, { includePhoto: includePhotos, printing: true }));
}

function printMemories(records, ctx) {
  const sheet = el('section', { id: 'bloom-print-memories', class: 'print-sheet' },
    el('h1', {}, 'Birth Keepsake'), ...sortRecords(records, 'asc').map(record => bookEntry(record, true)));
  return printSheet(sheet, ctx);
}

function checkbox(label, name, checked = false, value = 'yes') {
  return el('label', { class: 'studio-check' }, input(name, 'checkbox', value, { checked }), el('span', {}, label));
}

function bookGroup(record) {
  if (record.kind === 'birth') return 'birth';
  if (record.kind === 'baby-milestone') return 'baby';
  if (record.keepsakeKey || record.kind === 'loved-one' || ['letter', 'keepsake'].includes(record.category) ||
      (record.kind === 'memory' && keepsakes.some(spec => matchesKeepsake(record, spec)))) return 'letters';
  if (schedulerKinds.has(record.kind) || recordLabel(planKinds, record.kind)) return 'events';
  return 'memories';
}

function bookDefault(record) {
  if (record.privateEntry === true || /^Original app[’']s /i.test(record.title || '')) return false;
  if (bookGroup(record) === 'events') return record.kind === 'baby-shower';
  if (record.kind === 'baby-name') return record.status === 'chosen';
  return true;
}

function bookSection(records, title, includePhotos) {
  return records.length ? el('section', { class: 'book-section' }, el('h2', {}, title),
    ...records.map(record => bookEntry(record, includePhotos))) : null;
}

function bookSectionRecords(records, group) {
  const matching = records.filter(record => bookGroup(record) === group);
  if (group !== 'letters') return matching;
  const position = record => {
    const slot = keepsakes.findIndex(spec => record.keepsakeKey === spec.key || matchesKeepsake(record, spec));
    return slot === -1 ? keepsakes.length : slot;
  };
  return matching.sort((a, b) => position(a) - position(b));
}

function giftBook(ctx, records, values) {
  const { profile } = ctx.state;
  const included = new Set(values.getAll('bookRecord'));
  const selected = sortRecords(records.filter(record => included.has(record.id)), 'asc');
  const title = String(values.get('bookTitle') || '').trim() || 'Our Baby’s Story';
  const sections = [
    ['memories', 'The months before you arrived'], ['events', 'Dates to remember'], ['letters', 'Letters and family reactions'],
    ['birth', 'Your birth and welcome'], ['baby', 'Your first milestones'],
  ];
  const cover = el('section', { class: 'book-cover' }, el('p', { class: 'book-kicker' }, 'A family keepsake'),
    el('h1', {}, title), profile.babyName ? el('p', {}, profile.babyName) : null,
    profile.birthDate ? el('p', { class: 'book-date' }, formatDate(profile.birthDate)) : null,
    values.has('bookProfile') ? el('p', { class: 'book-date' }, [profile.name, profile.dueDate && `Estimated due date ${formatDate(profile.dueDate)}`, profile.clinic].filter(Boolean).join(' · ')) : null);
  const sheet = el('section', { id: 'bloom-print-memories', class: 'print-sheet bloom-gift-book' }, cover,
    ...sections.map(([group, heading]) => bookSection(bookSectionRecords(selected, group), heading, values.has('bookPhotos'))));
  return printSheet(sheet, ctx);
}

function bookPanel(ctx) {
  const records = sortRecords(ctx.state.records.filter(record => recordLabel(memoryKinds, record.kind) ||
    recordLabel(planKinds, record.kind) || record.kind === 'baby-milestone' || hasMedia(record)), 'asc');
  const title = input('bookTitle', 'text', 'Our Baby’s Story', { maxlength: 150 });
  const submit = el('button', { class: 'primary', type: 'submit' }, 'Print / Save A4 PDF');
  const choices = el('div', { class: 'studio-book-entries' }, ...records.map(record => checkbox(
    `${record.title || record.name || 'Memory'} · ${formatDate(record.date)}`, 'bookRecord', bookDefault(record), record.id)));
  const selection = records.length ? el('details', { class: 'studio-book-options' }, el('summary', {}, 'Choose entries for the book'),
    el('div', { class: 'actions' }, button('Select all', () => choices.querySelectorAll('input').forEach(control => { control.checked = true; })),
      button('Clear selection', () => choices.querySelectorAll('input').forEach(control => { control.checked = false; })),
      button('Restore suggested selection', () => Array.from(choices.querySelectorAll('input')).forEach((control, index) => { control.checked = bookDefault(records[index]); }))), choices) : null;
  const form = el('form', { class: 'stack', onSubmit: async event => {
    event.preventDefault();
    submit.disabled = true;
    try { await giftBook(ctx, records, new FormData(event.currentTarget)); }
    finally { submit.disabled = false; }
  } }, field('Book title', title), checkbox('Include photos and video titles', 'bookPhotos', true),
  checkbox('Include parent name, estimated due date and care team on cover', 'bookProfile'), selection,
  el('div', { class: 'actions' }, submit));
  return card('A4 baby gift book', el('p', { class: 'muted' }, 'Review the selected entries before sharing. Print or choose Save as PDF in the print dialog.'), form);
}

export function renderMemories(ctx) {
  const records = sortRecords(recordFilter(ctx, memoryKinds));
  const formHost = el('div', { class: 'stack' });
  const lists = el('div', { class: 'stack' });
  const kind = select('memoryKind', memoryKinds, 'memory', { 'aria-label': 'Entry type' });
  const history = select('historyFilter', [['all', 'All entries'], ['media', 'Photos and videos'], ...memoryKinds], 'all', { 'aria-label': 'Filter history' });
  const book = bookPanel(ctx);
  const today = dateKey();
  const prompt = prompts[Math.floor(Date.parse(today) / (7 * 24 * 60 * 60 * 1000)) % prompts.length];
  const newMemory = (category, title, notes = '') => memoryEditor(ctx, formHost, { kind: 'memory', category, title, notes });
  const refreshHistory = () => {
    const visible = records.filter(record => history.value === 'all' || (history.value === 'media' ? hasMedia(record) : record.kind === history.value));
    if (!visible.length) {
      lists.replaceChildren(empty('No entries yet', 'Journal entries, photos and milestones will appear here by date.'));
      return;
    }
    lists.replaceChildren(...visible.map(record => card(record.title,
      el('p', { class: 'muted' }, `${formatDate(record.date)} · ${recordLabel(memoryCategories, record.category) || recordLabel(memoryKinds, record.kind)}`),
      ...memoryDetails(record), el('div', { class: 'actions' }, button('Edit', () => memoryEditor(ctx, formHost, record)),
        button('Delete', () => removeRecord(ctx, record), { class: 'danger' }),
        record.kind === 'birth' ? button('Print birth keepsake', () => printMemories([record], ctx)) : null))));
  };
  history.addEventListener('change', refreshHistory);
  refreshHistory();
  ctx.root.replaceChildren(
    el('div', { class: 'stack' },
      el('div', { class: 'toolbar' }, kind, button('New entry', () => memoryEditor(ctx, formHost, { kind: kind.value }), { class: 'primary' }),
        button('A4 baby gift book', () => book.scrollIntoView({ block: 'start' }))),
      el('div', { class: 'actions' }, button('Positive test', () => newMemory('positive-test', 'Positive test')),
        button('Announcement', () => newMemory('announcement', 'Pregnancy announcement')),
        button('First kicks', () => newMemory('first-kicks', 'First kicks'))),
      formHost,
      card('Weekly journal prompt', el('p', {}, prompt), button('Write an entry', () => newMemory('journal', 'Weekly reflection', `${prompt}\n\n`))),
      el('div', { class: 'toolbar' }, el('h2', {}, 'Keepsake timeline'), history), lists, book));
}

function planEditor(ctx, host, original = {}) {
  const kind = original.kind || 'appointment';
  const fields = [
    labeledInput('Title', 'title', original.title, 'text', { required: true, maxlength: 150 }),
    labeledInput(schedulerKinds.has(kind) ? 'Scheduled date' : 'Date', 'date', original.date || dateKey(), 'date', { required: true }),
  ];
  if (schedulerKinds.has(kind)) {
    fields.push(labeledInput('Time', 'time', original.time, 'time'));
    fields.push(field('Calendar notification', select('leadMinutes', [['', 'No notification'], ['0', 'At the start'], ['15', '15 minutes before'], ['30', '30 minutes before'], ['60', '1 hour before'], ['1440', '1 day before']], original.leadMinutes == null ? '' : String(original.leadMinutes))));
    fields.push(field('Repeat', select('repeat', [['none', 'Does not repeat'], ['daily', 'Daily'], ['weekly', 'Weekly'], ['monthly', 'Monthly']], original.repeat || 'none')));
  }
  if (kind === 'appointment' || kind === 'baby-shower') fields.push(labeledInput('Location', 'location', original.location));
  const picker = kind === 'baby-shower' ? attachmentFields(ctx, fields, original) : null;
  if (kind === 'budget') {
    fields.push(labeledInput('Estimated amount', 'estimate', original.estimate, 'number', { min: 0, step: 0.01 }));
    fields.push(labeledInput('Actual amount', 'actual', original.actual, 'number', { min: 0, step: 0.01 }));
  }
  const noteLabel = kind === 'question' ? 'Answer or follow-up' : kind === 'birth-plan' ? 'Preferences and people to contact' : 'Notes';
  fields.push(field(noteLabel, textarea('notes', original.notes || '', { rows: 4, maxlength: 10000 })));
  editor(host, original.id ? `Edit ${recordLabel(planKinds, kind).toLowerCase()}` : recordLabel(planKinds, kind), fields, async data => {
    const title = String(data.get('title')).trim();
    if (!title) throw new Error('Enter a title.');
    const next = { id: original.id || uid(), kind, title, date: data.get('date'), notes: String(data.get('notes') || '').trim(), done: Boolean(original.done) };
    for (const key of ['time', 'location', 'repeat', 'estimate', 'actual']) {
      const value = data.get(key);
      if (typeof value === 'string' && value.trim()) next[key] = value.trim();
    }
    const lead = data.get('leadMinutes');
    if (typeof lead === 'string' && lead !== '') next.leadMinutes = Number(lead);
    if (original.completedAt && next.done) next.completedAt = original.completedAt;
    if (next.date === original.date && next.repeat === original.repeat && next.time === original.time && original.completedOn) {
      next.completedOn = original.completedOn;
      if (original.completedDates) next.completedDates = original.completedDates;
    }
    if (picker || hasMedia(original)) await saveAttachments(data, next, original, picker);
    return putRecord(ctx, next);
  });
}

function occurrenceDate(record, today) {
  if (record.done) return null;
  const base = dateOrdinal(record.date);
  const now = dateOrdinal(today);
  if (base === null || now === null) return null;
  if (!Object.hasOwn(recurrence, record.repeat)) return base >= now ? record.date : null;
  const completed = dateOrdinal(record.completedOn);
  const threshold = Math.max(base, now, completed === null ? base : completed + 1);
  if (record.repeat !== 'monthly') {
    const interval = record.repeat === 'weekly' ? 7 : 1;
    const result = base + Math.ceil((threshold - base) / interval) * interval;
    const serialized = new Date(result * dayMs).toISOString().slice(0, 10);
    return dateOrdinal(serialized) === null ? null : serialized;
  }
  const start = new Date(base * dayMs);
  const targetDay = start.getUTCDate();
  const month = new Date(threshold * dayMs);
  month.setUTCDate(1);
  // A monthly event on the 31st skips months without a 31st, matching RRULE.
  while (month.getUTCFullYear() <= 9999) {
    const candidate = new Date(month);
    candidate.setUTCDate(targetDay);
    if (candidate.getUTCMonth() === month.getUTCMonth() && candidate.valueOf() / dayMs >= threshold) return candidate.toISOString().slice(0, 10);
    month.setUTCMonth(month.getUTCMonth() + 1);
  }
  return null;
}

export function nextCalendarEntries(records, date = new Date()) {
  const today = typeof date === 'string' ? date : dateKey(date);
  return sortRecords(records.flatMap(record => {
    if (!schedulerKinds.has(record.kind)) return [];
    const nextDate = occurrenceDate(record, today);
    return nextDate ? [{ ...record, date: nextDate }] : [];
  }), 'asc');
}

function calendarText(value) {
  return String(value || '').replaceAll('\\', '\\\\').replace(/\r\n|\n|\r/g, '\\n').replaceAll(';', '\\;').replaceAll(',', '\\,');
}

function calendarFold(line) {
  const encoder = new TextEncoder();
  let size = 0;
  let folded = '';
  for (const character of line) {
    const bytes = encoder.encode(character).length;
    if (size + bytes > 75) {
      folded += '\r\n ';
      size = 1;
    }
    folded += character;
    size += bytes;
  }
  return folded;
}

function eventUid(record) {
  return `${record.id}@10-month-bloom`;
}

function calendarKind(record) {
  return record.kind === 'reminder' ? 'task' : 'event';
}

function calendarStamp(date) {
  return date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
}

function completedDates(record) {
  const earlier = typeof record.completedDates === 'string' ? record.completedDates.split(',') : [];
  return [...new Set([...earlier, record.completedOn].filter(value => dateOrdinal(value) !== null))];
}

function calendarComponent(record) {
  const date = record.date.replaceAll('-', '');
  const time = typeof record.time === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(record.time) ? record.time.replace(':', '') + '00' : '';
  const task = calendarKind(record) === 'task';
  const type = task ? 'VTODO' : 'VEVENT';
  const repeat = Object.hasOwn(recurrence, record.repeat) ? recurrence[record.repeat] : '';
  const property = task && !repeat ? 'DUE' : 'DTSTART';
  const value = time ? `${date}T${time}` : date;
  const dateParameter = time ? '' : ';VALUE=DATE';
  const stamp = calendarStamp(new Date());
  const complete = record.completedAt && Number.isFinite(Date.parse(record.completedAt)) ? calendarStamp(new Date(record.completedAt)) : stamp;
  const hasAlarm = !record.done && Number.isInteger(record.leadMinutes) && record.leadMinutes >= 0;
  const trigger = `TRIGGER${property === 'DUE' ? ';RELATED=END' : ''}:${record.leadMinutes ? '-' : ''}PT${record.leadMinutes}M`;
  const exceptions = repeat ? completedDates(record).map(entry => entry.replaceAll('-', '') + (time ? `T${time}` : '')) : [];
  return [
    `BEGIN:${type}`, `UID:${eventUid(record)}`, `DTSTAMP:${stamp}`, `${property}${dateParameter}:${value}`, `SUMMARY:${calendarText(record.title)}`,
    ...(record.notes ? [`DESCRIPTION:${calendarText(record.notes)}`] : []),
    ...(record.location ? [`LOCATION:${calendarText(record.location)}`] : []),
    ...(repeat ? [`RRULE:FREQ=${repeat}`] : []),
    ...(exceptions.length ? [`EXDATE${dateParameter}:${exceptions.join(',')}`] : []),
    ...(task ? record.done ? ['STATUS:COMPLETED', 'PERCENT-COMPLETE:100', `COMPLETED:${complete}`] : ['STATUS:NEEDS-ACTION'] : []),
    ...(hasAlarm ? ['BEGIN:VALARM', 'ACTION:DISPLAY', trigger, `DESCRIPTION:${calendarText(record.title)}`, 'END:VALARM'] : []),
    `END:${type}`,
  ];
}

function calendarFile(records) {
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//10-Month Bloom//Planner//EN', 'CALSCALE:GREGORIAN',
    ...records.flatMap(calendarComponent), 'END:VCALENDAR', ''].map(calendarFold).join('\r\n');
}

function downloadCalendar(records) {
  const url = URL.createObjectURL(new Blob([calendarFile(records)], { type: 'text/calendar;charset=utf-8' }));
  const link = el('a', { href: url, download: '10-month-bloom.ics' });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function pushRadicale(ctx, record) {
  const kind = calendarKind(record);
  try {
    await ctx.request('/api/radicale/events', { method: 'POST', body: { ics: calendarFile([record]), uid: eventUid(record), kind } });
    ctx.notify(kind === 'task' ? 'Task saved to Radicale.' : 'Appointment saved to Radicale.');
  } catch (error) {
    ctx.notify(error.message || 'Radicale could not save the calendar entry.');
  }
}

function radicaleAvailable(ctx, kind) {
  const integrations = ctx.integrations || {};
  return kind === 'task' ? integrations.radicaleTasks === true : integrations.radicaleEvents === true;
}

function planDetails(record) {
  const details = [record.time, record.location, record.repeat && record.repeat !== 'none' && `Repeats ${record.repeat}`,
    record.leadMinutes === 0 ? 'Alert at the start' : record.leadMinutes > 0 && `Alert ${record.leadMinutes} min before`,
    record.estimate !== undefined && `Estimated ${record.estimate}`, record.actual !== undefined && `Actual ${record.actual}`];
  return details.filter(Boolean).join(' · ');
}

function planRecord(ctx, record, formHost) {
  const event = schedulerKinds.has(record.kind);
  const recurringEvent = event && Object.hasOwn(recurrence, record.repeat);
  const nextDate = event ? occurrenceDate(record, dateKey()) : null;
  const doneControl = event || checklistKinds.has(record.kind) ? button(recurringEvent && !record.done ? 'Mark next occurrence done' : record.done ? 'Reopen' : 'Mark done', () => {
    return ctx.commit(state => {
      const existing = state.records.find(({ id }) => id === record.id);
      if (!existing) return;
      if (recurringEvent && !existing.done) {
        const date = occurrenceDate(existing, dateKey());
        if (date) {
          existing.completedDates = [...new Set([...completedDates(existing), date])].join(',');
          existing.completedOn = date;
        }
      } else {
        existing.done = !existing.done;
        if (existing.done) existing.completedAt = new Date().toISOString();
        else delete existing.completedAt;
      }
    });
  }, { disabled: recurringEvent && !record.done && !nextDate }) : null;
  const details = planDetails(record);
  return card(record.title,
    el('p', { class: 'muted' }, `${formatDate(record.date)} · ${recordLabel(planKinds, record.kind)}${record.done ? ' · Done' : ''}`),
    details ? el('p', {}, details) : null,
    recurringEvent && nextDate && nextDate !== record.date ? el('p', { class: 'muted' }, `Next occurrence ${formatDate(nextDate)}`) : null,
    record.notes ? el('p', { class: 'memory-notes' }, record.notes) : null,
    ...mediaDetails(record),
    el('div', { class: 'actions' }, doneControl, button('Edit', () => planEditor(ctx, formHost, record)),
      button('Delete', () => removeRecord(ctx, record), { class: 'danger' }),
      event ? button(record.kind === 'reminder' ? 'Download calendar task' : 'Download calendar event', () => downloadCalendar([record])) : null,
      event && radicaleAvailable(ctx, calendarKind(record)) ? button('Send to Radicale', () => pushRadicale(ctx, record)) : null));
}

function addBagItems(ctx) {
  return ctx.commit(state => {
    const existing = new Set(state.records.filter(record => record.kind === 'hospital-bag').map(record => record.title));
    const today = dateKey();
    for (const title of bagItems) {
      if (!existing.has(title)) state.records.push({ id: uid(), kind: 'hospital-bag', title, date: today, done: false });
    }
  });
}

function radicalePanel(ctx) {
  if (!radicaleAvailable(ctx, 'event') && !radicaleAvailable(ctx, 'task')) {
    return ctx.server ? card('Radicale calendar',
      el('p', { class: 'muted' }, 'Connect a calendar or task list from Bump Book to sync reminders.'),
      el('a', { class: 'button', href: '#settings' }, 'Connect Radicale in Settings')) : null;
  }
  const results = el('div', { class: 'stack', role: 'status' });
  const load = button('Read Radicale calendar', async () => {
    load.disabled = true;
    results.replaceChildren(el('p', { class: 'muted' }, 'Reading your Radicale calendar…'));
    try {
      const { entries } = await ctx.request('/api/radicale/calendar');
      const rows = sortRecords(Array.isArray(entries) ? entries : [], 'asc');
      results.replaceChildren(...(rows.length ? rows.map(entry => el('article', { class: 'record stack compact' },
        el('strong', {}, entry.title || (entry.kind === 'task' ? 'Calendar task' : 'Calendar event')),
        el('p', { class: 'muted' }, [entry.kind === 'task' ? 'Task' : 'Event', formatDate(entry.date), entry.time,
          entry.location, entry.done ? 'Done' : ''].filter(Boolean).join(' · ')),
        entry.notes ? el('p', { class: 'memory-notes' }, entry.notes) : null)) : [empty('No Radicale entries')]));
    } catch (error) {
      results.replaceChildren(el('p', { class: 'muted' }, error.message || 'Radicale could not load the calendar.'));
    } finally { load.disabled = false; }
  });
  return card('Radicale calendar', el('p', { class: 'muted' }, 'Read your connected calendar here. Use Send to Radicale on an appointment or reminder to update its calendar copy.'),
    el('div', { class: 'actions' }, load, el('a', { class: 'button', href: '#settings' }, 'Radicale settings')), results);
}

function planPanel(ctx, { remindersOnly = false } = {}) {
  const kinds = remindersOnly ? planKinds.filter(([kind]) => schedulerKinds.has(kind)) : planKinds;
  const records = sortRecords(recordFilter(ctx, kinds), 'asc');
  const schedule = records.filter(record => record.kind === 'appointment' && !record.done);
  const tasks = records.filter(record => record.kind === 'reminder');
  const formHost = el('div', { class: 'stack' });
  const lists = el('div', { class: 'stack' });
  const picker = select('planKind', kinds, remindersOnly ? 'reminder' : 'appointment', { 'aria-label': 'Plan item type' });
  const filter = select('planFilter', [['all', 'All items'], ['open', 'Open items'], ...kinds], 'all', { 'aria-label': 'Filter plan items' });
  const refresh = () => {
    const visible = records.filter(record => filter.value === 'all' || (filter.value === 'open' ? !record.done : record.kind === filter.value));
    lists.replaceChildren(...(visible.length ? visible.map(record => planRecord(ctx, record, formHost)) :
      [empty(remindersOnly ? 'No visits or reminders' : 'No plan items here', remindersOnly ? 'Add an appointment or a reminder.' : 'Add a visit, reminder, question or checklist item.')]));
  };
  filter.addEventListener('change', refresh);
  refresh();
  return el('div', { class: 'stack' },
    el('div', { class: 'toolbar' }, picker, button('Add item', () => planEditor(ctx, formHost, { kind: picker.value }), { class: 'primary' }),
      button('Download appointments', () => downloadCalendar(schedule), { disabled: !schedule.length }),
      button('Download reminder tasks', () => downloadCalendar(tasks), { disabled: !tasks.length })),
    el('div', { class: 'actions' }, remindersOnly ? el('a', { class: 'button', href: '#plan' }, 'Open full planner') :
      button('Add hospital bag starter list', () => addBagItems(ctx))),
    el('p', { class: 'muted' }, 'Import appointments and tasks into a calendar app that supports the corresponding reminders.'),
    formHost, el('div', { class: 'toolbar' }, el('h2', {}, remindersOnly ? 'Appointments & reminders' : 'Appointments & preparations'), filter), lists,
    radicalePanel(ctx));
}

export function renderPlan(ctx) {
  ctx.root.replaceChildren(planPanel(ctx));
}

function matchesKeepsake(record, spec) {
  return [spec.title, spec.legacyTitle].some(title => title.toLowerCase() === String(record.title || '').toLowerCase());
}

function findKeepsake(records, spec) {
  const memories = records.filter(record => record.kind === 'memory');
  return memories.find(record => record.keepsakeKey === spec.key) || memories.find(record =>
    !record.keepsakeKey && matchesKeepsake(record, spec));
}

function keepsakePanel(ctx) {
  const inputs = keepsakes.map(spec => {
    const record = findKeepsake(ctx.state.records, spec);
    const notes = textarea(spec.key, record?.notes || '', { maxlength: 30000, rows: 4, placeholder: spec.hint });
    return { spec, notes, originalNotes: record?.notes || '' };
  });
  const submit = el('button', { class: 'primary', type: 'submit' }, 'Save keepsakes');
  const form = el('form', { class: 'stack', onSubmit: async event => {
    event.preventDefault();
    const changes = inputs.filter(({ notes, originalNotes }) => notes.value !== originalNotes);
    if (!changes.length) return;
    submit.disabled = true;
    try {
      const saved = await ctx.commit(state => {
        for (const entry of changes) {
          const existing = findKeepsake(state.records, entry.spec);
          const notes = entry.notes.value.trim();
          if (existing) Object.assign(existing, { keepsakeKey: entry.spec.key, category: 'keepsake', notes });
          else if (notes) state.records.unshift({ id: uid(), kind: 'memory', date: dateKey(), title: entry.spec.title,
            category: 'keepsake', keepsakeKey: entry.spec.key, notes });
        }
      });
      if (saved) ctx.notify('Keepsakes saved.');
    } finally { submit.disabled = false; }
  } }, ...inputs.map(({ spec, notes }) => field(spec.title, notes)), el('div', { class: 'actions' }, submit));
  return el('div', { class: 'stack' }, card('Letters and family reactions', form), bookPanel(ctx));
}

export function renderCare(ctx) {
  const body = el('div', { class: 'stack', id: 'care-section' });
  const tabs = [
    ['reminders', 'Reminders', () => planPanel(ctx, { remindersOnly: true })],
    ['keepsakes', 'Keepsakes', () => keepsakePanel(ctx)],
  ];
  const nav = el('nav', { class: 'care-segments', 'aria-label': 'Care sections' });
  const show = section => {
    careSection = section;
    const selected = tabs.find(([name]) => name === section);
    for (const control of nav.querySelectorAll('button')) {
      control.setAttribute('aria-pressed', String(control.dataset.section === section));
    }
    body.replaceChildren(selected[2]());
  };
  nav.append(...tabs.map(([name, label]) => button(label, () => show(name), { dataset: { section: name }, 'aria-controls': 'care-section' })),
    el('a', { class: 'button', href: '#weight' }, '10 months & Weight'));
  show(careSection);
  ctx.root.replaceChildren(el('div', { class: 'stack' }, nav, body));
}
