import { dateKey, uid } from './ui.js';

export const MAX_BACKUP_BYTES = 38 * 1024 * 1024;
const DAY_MS = 86_400_000;
const KINDS = new Set([
  'memory', 'milestone', 'ultrasound', 'bump-photo', 'baby-name', 'birth', 'loved-one',
  'appointment', 'reminder', 'question', 'plan-note', 'birth-plan', 'nursery', 'hospital-bag', 'baby-shower', 'budget',
  'checkin', 'maternal-medication', 'kick-session', 'contraction-session', 'food', 'nutrition-targets',
  'food-safety', 'freezer', 'shopping', 'activity', 'baby-feed', 'baby-sleep', 'baby-diaper',
  'baby-growth', 'baby-milestone', 'baby-immunization',
  'supplement-plan', 'supplement-dose', 'maternal-weight', 'food-plan-hidden', 'quality-idea', 'prenatal-exercise',
]);

export function blankState() {
  return {
    schema: 2,
    profile: {
      setup: false, name: '', babyName: '', stage: 'pregnancy', dateBasis: 'lmp',
      lmp: '', dueDate: '', birthDate: '', clinic: '',
    },
    records: [],
  };
}

function map(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function dateOrdinal(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000')) return null;
  const date = new Date(`${value}T00:00:00Z`);
  if (!Number.isFinite(date.valueOf()) || date.toISOString().slice(0, 10) !== value) return null;
  return date.valueOf() / DAY_MS;
}

export function gestation(profile, today = dateKey()) {
  const lmp = dateOrdinal(profile.lmp);
  const due = dateOrdinal(profile.dueDate);
  const now = dateOrdinal(today);
  const start = profile.dateBasis === 'due' && due !== null ? due - 280 : lmp ?? (due === null ? null : due - 280);
  if (start === null || now === null) return null;
  const days = now - start;
  const dueDate = new Date((start + 280) * DAY_MS).toISOString().slice(0, 10);
  return { days, week: Math.floor(days / 7), day: (days % 7 + 7) % 7, dueDate, remaining: start + 280 - now };
}

export function safeBytes(data) {
  return new TextEncoder().encode(JSON.stringify(data)).length;
}

function checkValue(value, depth = 0) {
  if (depth > 8) throw new Error('The backup contains data nested too deeply.');
  if (value === null || typeof value === 'boolean' || Number.isFinite(value)) return;
  if (typeof value === 'string') {
    if (/^data:/i.test(value)) {
      if (value.length > 1_100_000 || !/^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(value)) {
        throw new Error('The backup contains an unsupported or oversized attachment.');
      }
    } else if (value.length > 100_000) {
      throw new Error('A text field in this backup is too long.');
    }
    return;
  }
  if (Array.isArray(value)) {
    if (value.length > 20_000) throw new Error('The backup contains too many items.');
    for (const item of value) checkValue(item, depth + 1);
    return;
  }
  if (!map(value)) throw new Error('The backup contains an unsupported value.');
  const entries = Object.entries(value);
  if (entries.length > 100) throw new Error('One record has too many fields.');
  for (const [key, item] of entries) {
    if (!/^[a-zA-Z][a-zA-Z0-9_-]{0,79}$/.test(key) ||
        /(?:password|token|secret|^constructor$|^prototype$)/i.test(key)) {
      throw new Error('The backup contains an unsupported field.');
    }
    checkValue(item, depth + 1);
  }
}

function normalizedProfile(source) {
  const profile = { ...blankState().profile };
  if (!map(source)) throw new Error('The backup is missing a profile.');
  for (const key of ['name', 'babyName', 'clinic']) {
    if (source[key] !== undefined && (typeof source[key] !== 'string' || source[key].length > 160)) {
      throw new Error('The backup contains an invalid profile field.');
    }
    profile[key] = source[key] || '';
  }
  for (const key of ['lmp', 'dueDate', 'birthDate']) {
    if (source[key] !== undefined && source[key] !== '' && dateOrdinal(source[key]) === null) {
      throw new Error('The backup contains an invalid profile date.');
    }
    profile[key] = source[key] || '';
  }
  profile.setup = source.setup === true;
  if (['pregnancy', 'postpartum'].includes(source.stage)) profile.stage = source.stage;
  if (['lmp', 'due'].includes(source.dateBasis)) profile.dateBasis = source.dateBasis;
  return profile;
}

function validTime(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value) &&
    Number.isFinite(Date.parse(value));
}

function validImmichMedia(assets) {
  if (!Array.isArray(assets) || assets.length > 8) return false;
  const ids = new Set();
  return assets.every(asset => {
    if (!map(asset) || Object.keys(asset).length !== 4 || typeof asset.id !== 'string' ||
        !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(asset.id) ||
        !['IMAGE', 'VIDEO'].includes(asset.type) || typeof asset.name !== 'string' ||
        !asset.name.trim() || asset.name.length > 180 || (asset.date !== '' && dateOrdinal(asset.date) === null) ||
        ids.has(asset.id.toLowerCase())) return false;
    ids.add(asset.id.toLowerCase());
    return true;
  });
}

function checkRecord(record) {
  for (const [name, value] of Object.entries(record)) {
    if (!['events', 'immichMedia'].includes(name) && !(record.kind === 'supplement-plan' && name === 'times') && value !== null && typeof value === 'object') {
      throw new Error('A record contains an invalid field.');
    }
  }
  if (record.time && (typeof record.time !== 'string' || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(record.time))) {
    throw new Error('A record contains an invalid time.');
  }
  if (record.kind === 'supplement-plan' && (!Array.isArray(record.times) || !record.times.length ||
      record.times.length > 24 || record.times.some(time => typeof time !== 'string' || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time)))) {
    throw new Error('A supplement schedule contains invalid times.');
  }
  for (const key of ['startedAt', 'endedAt', 'createdAt']) {
    if (record[key] && !validTime(record[key])) throw new Error('A record contains an invalid timestamp.');
  }
  if (record.photo !== undefined &&
      (typeof record.photo !== 'string' || !/^data:image\/(?:jpeg|png|webp);base64,/.test(record.photo))) {
    throw new Error('A record contains an invalid photo.');
  }
  if (record.immichMedia !== undefined && !validImmichMedia(record.immichMedia)) {
    throw new Error('A record contains invalid Immich attachments.');
  }
  if (record.events !== undefined) {
    if (!Array.isArray(record.events)) throw new Error('A timing session contains invalid events.');
    const validEvents = record.kind === 'kick-session' ? record.events.every(validTime) :
      record.kind === 'contraction-session' && record.events.every(item =>
        map(item) && validTime(item.startedAt) && (!item.endedAt || validTime(item.endedAt)));
    if (!validEvents) throw new Error('A timing session contains invalid events.');
  }
}

export function validateState(source) {
  if (!map(source) || source.schema !== 2 || !Array.isArray(source.records) || source.records.length > 20_000) {
    throw new Error('Choose a valid Bump Book backup.');
  }
  const profile = normalizedProfile(source.profile);
  const seen = new Set();
  for (const item of source.records) {
    if (!map(item) || typeof item.id !== 'string' || !/^[a-zA-Z0-9_-]{1,100}$/.test(item.id) || seen.has(item.id) ||
        !KINDS.has(item.kind) || dateOrdinal(item.date) === null) {
      throw new Error('A record is missing a valid date, category, or unique ID.');
    }
    checkValue(item);
    checkRecord(item);
    seen.add(item.id);
  }
  const normalized = { schema: 2, profile, records: source.records };
  if (safeBytes(normalized) > MAX_BACKUP_BYTES) throw new Error('This journal is too large. Export a copy and reduce attached images.');
  return normalized;
}

export function importState(source, today = dateKey()) {
  if (source?.schema === 2) return validateState(source);
  if (!map(source) || !map(source.profile) || !Array.isArray(source.journalEntries) ||
      !Array.isArray(source.reminders) || !map(source.daily)) {
    throw new Error('Choose a backup from Bump Book or the original app.');
  }
  const next = blankState();
  const short = value => typeof value === 'string' ? value.slice(0, 160) : '';
  const text = value => typeof value === 'string' ? value.slice(0, 20_000) : '';
  const validDate = value => dateOrdinal(value) === null ? '' : value;
  const add = (kind, date, fields) => next.records.push({
    id: uid(), kind, date: validDate(date) || today, createdAt: new Date().toISOString(), ...fields,
  });
  Object.assign(next.profile, {
    setup: true, name: short(source.profile.momName), lmp: validDate(source.profile.lmpDate),
    dueDate: validDate(source.profile.eddDate), clinic: short(source.profile.customFields?.find?.(item =>
      /doctor|hospital/i.test(String(item?.label || '')))?.value),
  });
  if (next.profile.dueDate) next.profile.dateBasis = 'due';
  for (const entry of source.journalEntries) {
    if (map(entry)) add('memory', entry.date, { title: short(entry.title) || 'Imported journal entry', notes: text(entry.text), category: 'journal' });
  }
  for (const item of source.reminders) {
    if (map(item)) add('reminder', item.date, {
      title: short(item.title) || 'Imported reminder', time: /^\d{2}:\d{2}$/.test(item.time) ? item.time : '',
      done: item.done === true, repeat: 'none', leadMinutes: 30, notes: '',
    });
  }
  for (const [label, keepsakeKey, value] of [
    ['Announcement reactions', 'reactions', source.keepsakes?.reactions],
    ['Letter to Mom', 'letter-to-mom', source.keepsakes?.letterToMom],
    ['Letter to my future self', 'letter-to-future-self', source.keepsakes?.letterToFutureSelf],
  ]) {
    if (text(value)) add('memory', source.profile.confirmDate, { title: label, notes: text(value), category: 'keepsake', keepsakeKey });
  }
  const daily = [
    Number.isFinite(source.daily.water) ? `Hydration: ${source.daily.water} L` : '',
    Number.isFinite(source.daily.sleep) ? `Sleep: ${source.daily.sleep} hours` : '',
    text(source.daily.mood), (Array.isArray(source.daily.symptoms) ? source.daily.symptoms.map(text).join(', ') : ''),
    text(source.daily.note),
  ].filter(Boolean).join('\n');
  if (daily) add('memory', today, { title: 'Original app’s undated daily check-in', notes: daily, category: 'journal' });
  const extra = {
    confirmationDate: source.profile.confirmDate, customProfile: source.profile.customFields,
    weights: source.weights, kickLog: source.kicks, exerciseCompletion: source.completedExercises,
    customNotes: source.customPageItems, pantry: source.allTimeGoods, meals: source.meals,
  };
  const archive = Object.fromEntries(Object.entries(extra).filter(([, value]) => value !== undefined));
  if (Object.keys(archive).length) add('memory', today, {
    title: 'Original app’s additional records', notes: JSON.stringify(archive, null, 2).slice(0, 80_000), category: 'journal',
  });
  for (const item of Array.isArray(source.shoppingList) ? source.shoppingList : []) {
    if (map(item) && short(item.text)) add('shopping', today, { name: short(item.text), quantity: '', done: item.done === true });
  }
  return validateState(next);
}
