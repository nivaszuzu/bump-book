import { el, button, field, input, textarea, select, card, empty, dateKey, uid, formatDate } from './ui.js';
import { dateOrdinal, gestation } from './model.js';
import { dailyTrend } from './trend.js';

const moodOptions = ['Okay', 'Happy', 'Calm', 'Tired', 'Anxious', 'Low', 'Mixed'];
const sleepQualityOptions = ['Restful', 'Interrupted', 'Poor'];
const nutrientFields = [
  ['calories', 'Energy (kcal)'], ['protein', 'Protein (g)'], ['carbs', 'Carbohydrate (g)'],
  ['fat', 'Fat (g)'], ['fiber', 'Fiber (g)'], ['folate', 'Folate (µg)'],
  ['iron', 'Iron (mg)'], ['calcium', 'Calcium (mg)'],
];

const number = (name, value, options = {}) => input(name, 'number', value ?? '', { min: 0, step: 'any', ...options });
const note = (name, value) => textarea(name, value ?? '', { maxlength: 5000, rows: 3 });
function choice(name, options, value, props = {}) {
  const previous = typeof value === 'string' && value ? value : '';
  const choices = previous && !options.includes(previous) ? [...options, previous] : options;
  return select(name, [['', 'Choose…'], ...choices], previous, props);
}
const dayField = (record) => field('Date', input('date', 'date', record.date || dateKey(), { required: true }));
const formData = (form) => Object.fromEntries([...new FormData(form)].map(([key, value]) => [key, value.trim()]));
const numeric = (data, names) => Object.fromEntries(names.map((name) => [name, data[name] === '' ? null : Number(data[name])]));
const valueWithUnit = (value, unit) => value == null || value === '' ? null : `${value}${unit ? ` ${unit}` : ''}`;
const list = (value) => Array.isArray(value) ? value : [];
const validTime = (time) => typeof time === 'string' && Number.isFinite(new Date(time).getTime());
const validClock = (time) => typeof time === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time);
const displayNumber = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });

function sessionEvents(record) {
  const events = list(record?.events);
  if (record?.kind === 'contraction-session') {
    return events.filter((event) => validTime(event?.startedAt) && (!event.endedAt || validTime(event.endedAt)));
  }
  return events.filter(validTime);
}

function recordsOf(ctx, kind) {
  return list(ctx.state.records).filter((record) => record?.kind === kind)
    .map((record) => ({
      ...Object.fromEntries(Object.entries(record).filter(([, value]) => value === null || ['string', 'number', 'boolean'].includes(typeof value))),
      events: sessionEvents(record),
      ...(kind === 'supplement-plan' ? { times: list(record.times).filter(validClock) } : {}),
    }))
    .sort((a, b) => String(b.date ?? '').localeCompare(String(a.date ?? '')) || String(b.createdAt ?? '').localeCompare(String(a.createdAt ?? '')));
}

function createRecord(draft, kind, data) {
  const now = new Date();
  const date = dateKey(validTime(data.startedAt) ? new Date(data.startedAt) : now);
  const record = { id: uid(), kind, date, createdAt: now.toISOString(), ...data };
  draft.records.push(record);
  return record;
}

function updateRecord(ctx, id, change) {
  return ctx.commit((draft) => {
    const record = draft.records.find((candidate) => candidate.id === id);
    if (record) change(record);
  });
}

async function removeRecord(ctx, id, description, afterRemove) {
  if (!window.confirm(`Delete ${description}?`)) return;
  await ctx.commit((draft) => {
    const index = draft.records.findIndex((record) => record.id === id);
    if (index === -1) return;
    const [removed] = draft.records.splice(index, 1);
    afterRemove?.(draft, removed);
  });
}

function formNode(controls, submitLabel, save) {
  const submit = el('button', { type: 'submit', className: 'primary' }, submitLabel);
  const feedback = el('p', { className: 'muted', role: 'status', hidden: true });
  const form = el('form', { className: 'stack' },
    el('div', { className: 'form-grid' }, ...controls),
    el('div', { className: 'actions' }, submit), feedback);
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    submit.disabled = true;
    feedback.hidden = true;
    try {
      const data = formData(form);
      const missing = [...form.querySelectorAll('[required][name]')].find((control) => !data[control.name]);
      const message = missing ? 'Complete the required fields.' : await save(data);
      if (typeof message === 'string' && message) {
        feedback.textContent = message;
        feedback.hidden = false;
      }
    } catch (error) {
      feedback.textContent = error.message || 'Could not save the entry.';
      feedback.hidden = false;
    } finally {
      submit.disabled = false;
    }
  });
  return form;
}

function recordRow(record, title, details, actions = []) {
  return el('div', { className: 'record' },
    el('div', { className: 'stack' },
      el('strong', {}, title),
      el('div', { className: 'muted' }, [record.date && formatDate(record.date), ...details].filter(Boolean).join(' · ')),
      ...(record.notes ? [el('p', {}, record.notes)] : [])),
    ...(actions.length ? [el('div', { className: 'actions' }, ...actions)] : []));
}

function recordPanel(ctx, definition) {
  const history = recordsOf(ctx, definition.kind).filter(definition.filter ?? (() => true));
  const editor = el('div', { className: 'stack' });
  const resetEditor = () => {
    if (definition.selectByDate) edit(history.find((entry) => entry.date === dateKey()) ?? {}, true);
    else edit();
  };
  function edit(record = {}, byDate = false) {
    const form = formNode(definition.fields(record), record.id ? 'Save changes' : definition.submit, async (values) => {
      const data = definition.parse ? definition.parse(values, record) : values;
      const invalid = definition.validate?.(data, record);
      if (invalid) return invalid;
      await ctx.commit((draft) => {
        const old = record.id ? draft.records.find((candidate) => candidate.id === record.id) : definition.find?.(draft, data);
        if (old) Object.assign(old, data);
        else if (!record.id) createRecord(draft, definition.kind, data);
      });
    });
    if (definition.selectByDate && (!record.id || byDate)) {
      form.elements.date.addEventListener('change', (event) => {
        if (!event.target.value) return;
        const entry = history.find((candidate) => candidate.date === event.target.value);
        edit(entry ?? { date: event.target.value }, true);
      });
    }
    definition.enhanceForm?.(form, record);
    editor.replaceChildren(form, ...(record.id && !byDate ? [button('Cancel editing', resetEditor)] : []));
    if (record.id && !byDate) {
      editor.scrollIntoView({ block: 'nearest' });
      editor.querySelector('input, select, textarea')?.focus({ preventScroll: true });
    }
  }
  resetEditor();
  return card(definition.title,
    ...(definition.hint ? [el('p', { className: 'muted' }, definition.hint)] : []),
    editor,
    ...history.map((record) => recordRow(record, definition.label(record), definition.details(record), [
      button('Edit', () => edit(record)),
      button('Delete', () => removeRecord(ctx, record.id, 'this entry', definition.afterRemove), { className: 'danger' }),
    ])),
    ...(history.length ? [] : [el('p', { className: 'muted' }, 'No entries yet.')]));
}

function checkinTrends(ctx) {
  const byDate = new Map();
  for (const record of recordsOf(ctx, 'checkin')) {
    if (!byDate.has(record.date)) byDate.set(record.date, record);
  }
  const measures = [
    { label: 'Mood', fields: [['mood']], categories: moodOptions },
    { label: 'Water', fields: [['water']], unit: 'L' },
    { label: 'Sleep', fields: [['sleep']], unit: 'hours' },
    { label: 'Sleep quality', fields: [['sleepQuality']], categories: sleepQualityOptions },
    { label: 'Weight', fields: [['weight']], unit: 'kg', fitted: true },
    { label: 'Blood pressure', fields: [['systolic', 'Systolic'], ['diastolic', 'Diastolic']], unit: 'mmHg', fitted: true },
    { label: 'Bowel movements', fields: [['bowelMovements']], unit: 'count' },
    { label: 'Device usage time', fields: [['deviceUsageMinutes']], unit: 'minutes' },
  ];
  const views = measures.map(({ fields, ...measure }) => ({
    ...measure,
    series: fields.map(([key, label = measure.label]) => ({
      label,
      values: Array.from(byDate, ([date, record]) => [date, record[key]]),
    })),
  }));
  return dailyTrend({ title: 'Daily check-in trends', views });
}

function renderCheckin(ctx) {
  const checkin = {
    kind: 'checkin', title: 'Daily check-in', submit: 'Save check-in',
    hint: 'One check-in per date. Choose a different date to enter or review a past day.',
    selectByDate: true,
    fields(record) {
      return [
        dayField(record),
        field('Mood', choice('mood', moodOptions, record.mood)),
        field('Water (L)', number('water', record.water, { step: 0.01 })),
        field('Sleep (hours)', number('sleep', record.sleep, { max: 24, step: 0.25 })),
        field('Sleep quality', choice('sleepQuality', sleepQualityOptions, record.sleepQuality)),
        field('Weight (kg)', number('weight', record.weight, { min: 0.01, step: 0.01 })),
        field('Blood pressure – systolic (mmHg)', number('systolic', record.systolic, { min: 1, step: 1 })),
        field('Blood pressure – diastolic (mmHg)', number('diastolic', record.diastolic, { min: 1, step: 1 })),
        field('Bowel movements (count)', number('bowelMovements', record.bowelMovements, { step: 1 })),
        field('Device usage time (minutes)', number('deviceUsageMinutes', record.deviceUsageMinutes, { max: 1440, step: 1 })),
        field('Symptoms', note('symptoms', record.symptoms)),
        field('Cravings', note('cravings', record.cravings)),
        field('Notes', note('notes', record.notes)),
      ];
    },
    parse: (values) => ({
      ...values,
      ...numeric(values, ['water', 'sleep', 'weight', 'systolic', 'diastolic', 'bowelMovements', 'deviceUsageMinutes']),
    }),
    find: (draft, data) => draft.records.find((record) => record.kind === 'checkin' && record.date === data.date),
    validate(record, editing) {
      if ((record.systolic == null) !== (record.diastolic == null)) return 'Enter both blood pressure readings or leave both blank.';
      if (editing.id && recordsOf(ctx, 'checkin').some((item) => item.date === record.date && item.id !== editing.id)) return 'A check-in already exists on that date.';
      return '';
    },
    label: (record) => record.mood || 'Check-in',
    details: (record) => [valueWithUnit(record.water, 'L water'), valueWithUnit(record.sleep, 'h sleep'), record.sleepQuality,
      valueWithUnit(record.weight, 'kg'), record.systolic && `${record.systolic}/${record.diastolic} mmHg`,
      valueWithUnit(record.bowelMovements, record.bowelMovements === 1 ? 'bowel movement' : 'bowel movements'),
      valueWithUnit(record.deviceUsageMinutes, 'min device use'),
      record.symptoms && `Symptoms: ${record.symptoms}`, record.cravings && `Cravings: ${record.cravings}`],
  };
  const medication = {
    kind: 'maternal-medication', title: 'One-time supplements and medications', submit: 'Add entry',
    fields: (record) => [dayField(record), field('Time', input('time', 'time', record.time || '')),
      field('Type', choice('type', ['Supplement', 'Medication'], record.type, { required: true })),
      field('Name', input('name', 'text', record.name ?? '', { required: true, maxlength: 160 })),
      field('Recorded dose', input('dose', 'text', record.dose ?? '', { maxlength: 120 })), field('Notes', note('notes', record.notes))],
    label: (record) => record.name,
    details: (record) => [record.time, record.type, record.dose],
  };
  return el('div', { className: 'cards' }, checkinTrends(ctx), recordPanel(ctx, checkin), recordPanel(ctx, medication),
    card('Scheduled supplements', el('a', { className: 'button', href: '#supplements' }, 'Open supplement schedule')));
}

function timeInputs(values) {
  const times = el('div', { className: 'stack tracker-wide' });
  const slots = el('div', { className: 'form-grid' });
  let next = 0;
  const add = () => addTime('');
  const addButton = button('Add another time', add);
  function addTime(value) {
    const control = input(`planTime_${++next}`, 'time', value);
    const row = el('div', { className: 'tracker-time-field' }, field('Daily time', control),
      button('Remove', () => {
        row.remove();
        if (!slots.children.length) add();
        addButton.disabled = slots.children.length >= 24;
      }, { 'aria-label': 'Remove scheduled time' }));
    slots.append(row);
    addButton.disabled = slots.children.length >= 24;
    return control;
  }
  addButton.addEventListener('click', () => slots.lastElementChild?.querySelector('input')?.focus());
  for (const time of values.length ? values : ['']) addTime(time);
  times.append(slots, addButton);
  return times;
}

const supplementName = (record) => field('Tablet or supplement', input('name', 'text', record.name ?? '', { required: true, maxlength: 160 }));
const supplementDose = (record) => field('Dose or strength', input('dose', 'text', record.dose ?? '', { maxlength: 120 }));
const taskDoseStatus = 'Completed in Tasks';
const doseSlot = ({ planId, scheduledTime }) => `${planId}:${scheduledTime}`;
let supplementDay = '';

function taskScheduleOn(plan, date) {
  return plan.radicaleReminder === true && plan.active !== false && plan.date <= date &&
    (!plan.radicaleStartDate || plan.radicaleStartDate <= date);
}

function newTaskDoses(records, date, completions) {
  const plans = new Map(), recordedSlots = new Set(), pending = [];
  for (const record of records) {
    if (record.kind === 'supplement-plan' && taskScheduleOn(record, date)) plans.set(record.id, record);
    if (record.kind === 'supplement-dose' && record.date === date) recordedSlots.add(doseSlot(record));
  }
  for (const completion of completions) {
    const plan = plans.get(completion?.planId);
    if (!plan || !validClock(completion.scheduledTime) || !plan.times.includes(completion.scheduledTime)) continue;
    const slot = doseSlot(completion);
    if (recordedSlots.has(slot)) continue;
    recordedSlots.add(slot);
    pending.push({ planId: plan.id, name: plan.name, dose: plan.dose ?? '', date, scheduledTime: completion.scheduledTime,
      status: taskDoseStatus, taskCompletedAt: validTime(completion.completedAt) ? completion.completedAt : null,
      takenDate: '', takenTime: '', notes: '' });
  }
  return pending;
}

function renderSupplements(ctx) {
  const today = dateKey();
  const day = input('supplementDay', 'date', supplementDay || today, { required: true });
  const timeline = el('div', { className: 'stack' });
  const editor = el('div', { className: 'stack' });
  const canSync = ctx.integrations?.radicaleTasks === true;
  const completionFeedback = el('p', { class: 'muted', role: 'status', hidden: true });
  const refreshButton = button('Refresh task completions', () => refreshTaskCompletions(true));
  const plans = recordsOf(ctx, 'supplement-plan');
  const recordedDoses = (state) => recordsOf({ state }, 'supplement-dose').filter((record) => validClock(record.scheduledTime));
  let displayedState = ctx.state;
  let doses = recordedDoses(displayedState);
  let pendingRefresh;
  let mounted = true;
  const recordDetails = (record) => [record.dose, `Scheduled ${record.scheduledTime}`, record.status,
    record.status === taskDoseStatus && validTime(record.taskCompletedAt) &&
      `Marked ${formatDate(record.taskCompletedAt)} ${timeLabel(record.taskCompletedAt)}`,
    record.takenTime && `Taken ${record.takenDate !== record.date ? `${formatDate(record.takenDate)} ` : ''}${record.takenTime}`];
  function editDose(plan, time, record = null) {
    const date = record?.date || day.value;
    const basis = record || plan;
    const takenTime = record?.status === taskDoseStatus ? '' : record?.takenTime || (date === today ? localTime() : '');
    const form = formNode([supplementName(basis), supplementDose(basis),
      field('Scheduled date', input('date', 'date', date, { required: true })),
      field('Scheduled time', input('scheduledTime', 'time', time, { required: true })),
      field('Status', select('status', ['Taken', 'Skipped'], record?.status === 'Skipped' ? 'Skipped' : 'Taken')),
      field('Date taken', input('takenDate', 'date', record?.takenDate || date)),
      field('Time taken', input('takenTime', 'time', takenTime)),
      field('Notes', note('notes', record?.notes))], record ? 'Save changes' : 'Save dose', async (values) => {
      if (values.status === 'Taken' && (!values.takenDate || !validClock(values.takenTime))) return 'Enter the date and time this dose was taken.';
      const data = { ...values, planId: record?.planId || plan.id };
      if (data.status === 'Skipped') Object.assign(data, { takenDate: '', takenTime: '' });
      const sameSlot = (item) => item.kind === 'supplement-dose' && item.id !== record?.id &&
        item.planId === data.planId && item.date === data.date && item.scheduledTime === data.scheduledTime;
      const conflict = (item) => sameSlot(item) && (Boolean(record) || item.status !== taskDoseStatus);
      if (doses.some(conflict)) return 'A dose is already recorded for this scheduled time and date.';
      const saved = await ctx.commit((draft) => {
        if (draft.records.some(conflict)) throw new Error('A dose was already recorded for this scheduled time.');
        const old = record ? draft.records.find((item) => item.id === record.id) : draft.records.find(sameSlot);
        if (old) {
          Object.assign(old, data);
          delete old.taskCompletedAt;
        } else if (!record) createRecord(draft, 'supplement-dose', data);
      });
      if (saved) ctx.notify?.('Dose saved.');
    });
    editor.replaceChildren(el('h3', {}, record ? 'Edit recorded dose' : 'Log scheduled dose'), form, button('Cancel', () => editor.replaceChildren()));
    editor.scrollIntoView({ block: 'nearest' });
    form.elements.status.focus({ preventScroll: true });
  }
  function showDay() {
    const date = day.value;
    const dayDoses = doses.filter((record) => record.date === date);
    const planned = plans.filter((plan) => plan.active !== false && plan.date <= date).flatMap((plan) => plan.times.map((time) => {
      const record = dayDoses.find((entry) => entry.planId === plan.id && entry.scheduledTime === time);
      return { plan, time, record };
    }));
    const matched = new Set(planned.map(({ record }) => record?.id));
    planned.push(...dayDoses.filter((record) => !matched.has(record.id)).map((record) => ({ record, time: record.scheduledTime })));
    planned.sort((a, b) => a.time.localeCompare(b.time));
    timeline.replaceChildren(...(planned.length ? planned.map(({ plan, time, record }) => record
      ? recordRow(record, record.name, recordDetails(record), [button('Edit dose', () => editDose(plan, time, record))])
      : recordRow({}, plan.name, [plan.dose, `Scheduled ${time}`], [button('Log dose', () => editDose(plan, time))]))
      : [el('p', { className: 'muted' }, 'No scheduled or recorded doses on this date.')]));
  }
  day.addEventListener('change', () => {
    if (!day.value) return;
    supplementDay = day.value;
    pendingRefresh = undefined;
    refreshButton.disabled = false;
    setCompletionFeedback('');
    editor.replaceChildren();
    showDay();
    if (canSync) void refreshTaskCompletions();
  });
  showDay();
  const scheduleEditor = el('div', { className: 'stack' });
  const busy = new Set();

  async function syncSchedule(plan) {
    if (busy.has(plan.id)) return false;
    if (!canSync) {
      ctx.notify?.('Connect Radicale Tasks in Settings → Server integrations to sync this schedule.');
      return false;
    }
    busy.add(plan.id);
    try {
      await ctx.request('/api/radicale/medicine-reminder', { method: 'POST', body: { planId: plan.id } });
      if (plan.radicaleSyncPending && !await ctx.commit((draft) => {
        const index = draft.records.findIndex((current) => current.id === plan.id);
        if (index === -1 || draft.records[index].radicaleSyncRevision !== plan.radicaleSyncRevision) return;
        if (plan.radicaleDeletePending) draft.records.splice(index, 1);
        else draft.records[index].radicaleSyncPending = false;
      })) return false;
      ctx.notify?.(plan.radicaleDeletePending ? 'Schedule and its task reminders deleted.'
        : plan.radicaleReminder && plan.active !== false ? 'Medicine reminders synced to Radicale Tasks.' : 'Medicine reminders removed from Radicale Tasks.');
      return true;
    } catch (error) {
      ctx.notify?.(error.message || 'Could not sync medicine reminders. Try again from the schedule.');
      return false;
    } finally {
      busy.delete(plan.id);
    }
  }

  function editSchedule(record = {}) {
    const form = formNode([supplementName(record), supplementDose(record),
      field('Schedule starts', input('date', 'date', record.date || dateKey(), { required: true })),
      field('Schedule status', select('active', [['active', 'Active'], ['paused', 'Paused']], record.active === false ? 'paused' : 'active')),
      ...(canSync || record.radicaleReminder ? [field('Daily task reminders',
        select('radicaleReminder', [['off', 'Off'], ['radicale', 'Send to Radicale Tasks']], record.radicaleReminder ? 'radicale' : 'off'),
        'Creates one daily task with the tablet name and dose for each scheduled time. Your task app controls alerts.')] : []),
      timeInputs(list(record.times)), field('Notes', note('notes', record.notes))], record.id ? 'Save changes' : 'Save schedule', async (values) => {
      const times = [...new Set(Object.entries(values).filter(([field, value]) => field.startsWith('planTime_') && validClock(value)).map(([, time]) => time))].sort();
      if (!times.length) return 'Choose at least one daily time.';
      const { date, name, dose, notes } = values;
      const active = values.active === 'active';
      const radicaleReminder = values.radicaleReminder === 'radicale';
      const radicaleSyncRevision = uid();
      let updated;
      const saved = await ctx.commit((draft) => {
        const previous = record.id ? draft.records.find((item) => item.id === record.id) : null;
        if (record.id && !previous) throw new Error('This medicine schedule was removed on another device.');
        const radicaleSyncPending = Boolean(radicaleReminder || previous?.radicaleReminder || previous?.radicaleSyncPending);
        const data = { date, name, dose, active, times, notes, radicaleReminder, radicaleSyncPending, radicaleSyncRevision, radicaleDeletePending: false,
          radicaleStartDate: radicaleReminder ? previous?.radicaleStartDate || today : '' };
        updated = previous ? Object.assign(previous, data) : createRecord(draft, 'supplement-plan', data);
      });
      if (saved && updated.radicaleSyncPending) await syncSchedule(updated);
    });
    scheduleEditor.replaceChildren(form, ...(record.id ? [button('Cancel editing', () => editSchedule())] : []));
    if (record.id) {
      scheduleEditor.scrollIntoView({ block: 'nearest' });
      form.elements.name.focus({ preventScroll: true });
    }
  }
  async function deleteSchedule(plan) {
    if (!window.confirm('Delete this schedule? Recorded doses stay in the journal.')) return;
    const radicaleSyncRevision = uid();
    let updated;
    const saved = await ctx.commit((draft) => {
      const index = draft.records.findIndex((item) => item.id === plan.id);
      if (index === -1) return;
      const current = draft.records[index];
      if (current.radicaleSyncRevision !== plan.radicaleSyncRevision) throw new Error('This schedule changed on another device. Try again.');
      if (!current.radicaleReminder && !current.radicaleSyncPending) draft.records.splice(index, 1);
      else updated = Object.assign(current, { active: false, radicaleReminder: false,
        radicaleSyncPending: true, radicaleSyncRevision, radicaleDeletePending: true });
    });
    if (saved && updated) await syncSchedule(updated);
  }
  editSchedule();
  const schedule = card('Supplement regimen',
    el('p', { className: 'muted' }, 'Add each tablet separately and enter the times you want on your daily checklist.'),
    ctx.server && !canSync ? el('p', { className: 'muted' }, 'To send medicine reminders to your task app, connect Radicale Tasks in ',
      el('a', { href: '#settings' }, 'Settings → Server integrations'), '.') : null,
    scheduleEditor,
    ...plans.map((plan) => recordRow(plan, plan.name, [plan.dose, plan.times.join(', '), plan.active === false ? 'Paused' : 'Active',
      plan.radicaleDeletePending ? 'Deletion pending task sync' : plan.radicaleSyncPending ? 'Task sync pending'
        : plan.radicaleReminder && plan.active !== false ? 'Task reminders on' : null], [
      button('Edit', () => editSchedule(plan)),
      canSync && (plan.radicaleReminder || plan.radicaleSyncPending) ? button(plan.radicaleSyncPending ? 'Retry task sync' : 'Sync tasks', () => syncSchedule(plan)) : null,
      button('Delete', () => deleteSchedule(plan), { className: 'danger' }),
    ])),
    plans.length ? null : el('p', { className: 'muted' }, 'No schedules yet.'));
  const history = el('div', { className: 'stack' });
  function showHistory() {
    const open = history.querySelector('details')?.open;
    history.replaceChildren(doses.length ? el('details', { open },
      el('summary', {}, `View ${doses.length} recorded ${doses.length === 1 ? 'dose' : 'doses'}`),
      ...doses.map((record) => recordRow(record, record.name, recordDetails(record), [
        button('Edit dose', () => editDose(null, record.scheduledTime, record)),
        record.status === taskDoseStatus ? null : button('Delete', () => removeRecord(ctx, record.id, 'this dose'), { className: 'danger' }),
      ]))) : el('p', { className: 'muted' }, 'No doses recorded yet.'));
  }
  showHistory();

  function setCompletionFeedback(message) {
    completionFeedback.textContent = message;
    completionFeedback.hidden = !message;
  }

  async function refreshTaskCompletions(manual = false) {
    const date = day.value;
    if (!mounted || dateOrdinal(date) === null || pendingRefresh?.date === date) return;
    if (!plans.some((plan) => taskScheduleOn(plan, date))) {
      if (manual) setCompletionFeedback('There are no linked task reminders for this date.');
      return;
    }
    const refresh = { date };
    pendingRefresh = refresh;
    const current = () => mounted && pendingRefresh === refresh && day.value === date;
    refreshButton.disabled = true;
    if (manual) setCompletionFeedback('Checking task completions…');
    try {
      const query = new URLSearchParams({ date, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC' });
      const { entries } = await ctx.request(`/api/radicale/medicine-completions?${query}`);
      if (!current()) return;
      if (!Array.isArray(entries)) throw new Error('The server returned invalid task completions.');
      if (!newTaskDoses(displayedState.records, date, entries).length) {
        setCompletionFeedback(manual ? 'No new task completions for this date.' : '');
        return;
      }
      const saved = await ctx.commit((draft) => {
        if (!current()) return false;
        const pending = newTaskDoses(draft.records, date, entries);
        if (!pending.length) return false;
        for (const data of pending) createRecord(draft, 'supplement-dose', data);
      }, { onSaved: (state) => {
        if (!mounted) return;
        displayedState = state;
        doses = recordedDoses(state);
        showDay();
        showHistory();
      } });
      if (current()) setCompletionFeedback(saved ? 'Task completions added to dose history.' : '');
    } catch (error) {
      if (current()) setCompletionFeedback(error.message || 'Could not refresh task completions.');
    } finally {
      if (pendingRefresh === refresh) {
        pendingRefresh = undefined;
        refreshButton.disabled = false;
      }
    }
  }

  if (canSync) {
    const refreshVisible = () => { if (document.visibilityState === 'visible') void refreshTaskCompletions(); };
    const timer = window.setInterval(refreshVisible, 60_000);
    document.addEventListener('visibilitychange', refreshVisible);
    window.addEventListener('focus', refreshVisible);
    ctx.whileVisible(() => {
      mounted = false;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refreshVisible);
      window.removeEventListener('focus', refreshVisible);
    });
    refreshVisible();
  }
  return el('div', { className: 'cards' },
    card('Daily supplement doses', field('Scheduled date', day), canSync ? refreshButton : null, completionFeedback, timeline, editor),
    schedule, card('Dose history', history));
}

function timeLabel(value, showSeconds = false) {
  if (!validTime(value)) return '';
  return new Date(value).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', ...(showSeconds ? { second: '2-digit' } : {}) });
}

function durationLabel(start, end = Date.now()) {
  const elapsed = Math.max(0, Math.floor((new Date(end) - new Date(start)) / 1000));
  if (!Number.isFinite(elapsed)) return '';
  const time = [Math.floor(elapsed / 3600), Math.floor(elapsed / 60) % 60, elapsed % 60];
  return time.map((segment) => String(segment).padStart(2, '0')).join(':');
}

function runningTime(start) {
  const clock = el('span', { className: 'pill' }, durationLabel(start));
  const tick = () => {
    if (!clock.isConnected) return;
    clock.textContent = durationLabel(start);
    setTimeout(tick, 1000);
  };
  setTimeout(tick, 1000);
  return clock;
}

function sessionHistory(ctx, sessions, noun, describeEvent) {
  const history = sessions.filter((session) => session.endedAt);
  if (!history.length) return el('p', { className: 'muted' }, 'No completed sessions yet.');
  return el('details', {}, el('summary', {}, `Session history (${history.length})`), ...history.map((session) => {
    const events = list(session.events);
    return el('div', { className: 'stack' }, recordRow(session, `${events.length} ${noun}`,
      [timeLabel(session.startedAt), `Duration ${durationLabel(session.startedAt, session.endedAt)}`],
      [button('Delete', () => removeRecord(ctx, session.id, 'this session'), { className: 'danger' })]),
    events.length ? el('details', {}, el('summary', {}, 'Session timestamps'),
      el('ul', {}, ...events.map((event, index) => el('li', {}, describeEvent(event, index, events))))) : null);
  }));
}

function kickEventsToday(ctx, date) {
  return recordsOf(ctx, 'kick-session').flatMap((session) => session.events.map((time) => ({ time, sessionId: session.id })))
    .filter(({ time }) => dateKey(new Date(time)) === date).sort((a, b) => b.time.localeCompare(a.time));
}

function kickPanel(ctx) {
  const today = dateKey();
  const sessions = recordsOf(ctx, 'kick-session').filter((session) => validTime(session.startedAt));
  const active = sessions.find((session) => !session.endedAt);
  const logs = kickEventsToday(ctx, today);
  const log = button('Log movement', async () => {
    const time = new Date().toISOString();
    const restoreFocus = document.activeElement === log;
    const saved = await ctx.commit((draft) => {
      const current = draft.records.find((session) => session.kind === 'kick-session' && validTime(session.startedAt) && !session.endedAt);
      if (current) current.events = [...sessionEvents(current), time];
      else createRecord(draft, 'kick-session', { startedAt: time, events: [time] });
    });
    if (saved && restoreFocus) ctx.root.querySelector('.tracker-kick-action')?.focus({ preventScroll: true });
  }, { className: 'primary tracker-kick-action' });
  const undo = button('Undo last movement', () => {
    const latest = logs[0];
    if (!latest) return;
    return updateRecord(ctx, latest.sessionId, (record) => {
      const events = sessionEvents(record);
      const index = events.lastIndexOf(latest.time);
      if (index !== -1) record.events = events.filter((_, position) => position !== index);
    });
  }, { disabled: !logs.length });
  return card('Baby movement log',
    el('div', { className: 'tracker-kick-total', role: 'status' }, el('strong', {}, logs.length),
      el('span', {}, ` ${logs.length === 1 ? 'movement' : 'movements'} today`)),
    log,
    el('div', { className: 'actions' }, undo, active ? button('End session', () => updateRecord(ctx, active.id, (session) => {
      if (!session.endedAt) session.endedAt = new Date().toISOString();
    })) : null, active ? runningTime(active.startedAt) : null),
    ctx.timerTools?.('Baby movement'),
    logs.length ? el('details', { open: logs.length <= 8 }, el('summary', {}, 'Today’s recorded times'),
      el('ul', { className: 'tracker-timestamp-list' }, ...logs.map(({ time }) => el('li', {}, timeLabel(time, true))))) : null,
    sessionHistory(ctx, sessions, 'movements', (event) => timeLabel(event, true)));
}

function contractionPanel(ctx) {
  const kind = 'contraction-session';
  const sessions = recordsOf(ctx, kind).filter((session) => validTime(session.startedAt) && (!session.endedAt || validTime(session.endedAt)));
  const active = sessions.find((session) => !session.endedAt);
  const clicks = list(active?.events);
  const current = clicks.findLast((event) => !event.endedAt);
  const ongoing = [];
  if (active) {
    ongoing.push(el('div', { className: 'toolbar' },
      el('strong', {}, `${clicks.length} contractions logged`),
      runningTime(active.startedAt)));
    const actions = [];
    if (current) {
      ongoing.push(el('div', { className: 'toolbar' }, el('span', {}, 'Current contraction'), runningTime(current.startedAt)));
      actions.push(button('End contraction', () => updateRecord(ctx, active.id, (record) => {
        const event = sessionEvents(record).findLast((entry) => !entry.endedAt);
        if (event && !record.endedAt) event.endedAt = new Date().toISOString();
      }), { className: 'primary' }));
    } else {
      actions.push(button('Start contraction', () => updateRecord(ctx, active.id, (record) => {
        const events = sessionEvents(record);
        if (!record.endedAt && !events.some((event) => !event.endedAt)) record.events = [...events, { startedAt: new Date().toISOString() }];
      }), { className: 'primary' }));
    }
    actions.push(button('Undo last', () => updateRecord(ctx, active.id, (record) => {
      if (!record.endedAt) record.events = sessionEvents(record).slice(0, -1);
    }), { disabled: !clicks.length }));
    actions.push(button('End session', () => updateRecord(ctx, active.id, (record) => {
      if (record.endedAt) return;
      const now = new Date().toISOString();
      const event = sessionEvents(record).findLast((entry) => !entry.endedAt);
      if (event) event.endedAt = now;
      record.endedAt = now;
    })));
    ongoing.push(el('div', { className: 'actions' }, ...actions));
  } else {
    ongoing.push(button('Start session', () => ctx.commit((draft) => {
      if (!draft.records.some((session) => session.kind === kind && validTime(session.startedAt) && !session.endedAt)) {
        createRecord(draft, kind, { startedAt: new Date().toISOString(), events: [] });
      }
    }), { className: 'primary' }));
  }
  return card('Contraction timer', ...ongoing, ctx.timerTools?.('Contractions'), sessionHistory(ctx, sessions, 'contractions', (event, index, events) => {
    const interval = index ? ` · Start-to-start ${durationLabel(events[index - 1].startedAt, event.startedAt)}` : '';
    return `${timeLabel(event.startedAt)} · Duration ${durationLabel(event.startedAt, event.endedAt)}${interval}`;
  }));
}

function incrementDay(values, date, amount = 1) {
  values.set(date, (values.get(date) ?? 0) + amount);
}

function loggedDay(timestamp, fallback) {
  return validTime(timestamp) ? dateKey(new Date(timestamp)) : fallback;
}

function meanValues(totals, counts) {
  return new Map([...totals].map(([date, sum]) => [date, sum / counts.get(date)]));
}

function elapsedMs(start, end) {
  if (!validTime(start) || !validTime(end)) return null;
  const duration = new Date(end).getTime() - new Date(start).getTime();
  return duration > 0 ? duration : null;
}

function movementTrend(ctx) {
  const values = new Map();
  for (const session of recordsOf(ctx, 'kick-session')) {
    incrementDay(values, loggedDay(session.startedAt, session.date), 0);
    for (const timestamp of session.events) incrementDay(values, loggedDay(timestamp));
  }
  return dailyTrend({ title: 'Baby movement trend', series: [{ label: 'Movements logged', values }],
    hint: 'Movements are grouped by day across sessions. Dates without a log are left blank.' });
}

function contractionTrend(ctx) {
  const counts = new Map(), durations = new Map(), timed = new Map(), spacing = new Map(), spaced = new Map();
  for (const session of recordsOf(ctx, 'contraction-session')) {
    incrementDay(counts, loggedDay(session.startedAt, session.date), 0);
    let previous;
    for (const event of [...session.events].sort((a, b) => a.startedAt.localeCompare(b.startedAt))) {
      const date = loggedDay(event.startedAt);
      incrementDay(counts, date);
      const duration = elapsedMs(event.startedAt, event.endedAt);
      if (duration !== null) {
        incrementDay(durations, date, duration / 1000);
        incrementDay(timed, date);
      }
      const interval = elapsedMs(previous, event.startedAt);
      if (interval !== null) {
        incrementDay(spacing, date, interval / 60_000);
        incrementDay(spaced, date);
      }
      previous = event.startedAt;
    }
  }
  return dailyTrend({ title: 'Contraction trend',
    hint: 'Duration uses completed contractions. Spacing is measured from one start to the next within a session.',
    views: [
      { label: 'Daily count', series: [{ label: 'Contractions logged', values: counts }] },
      { label: 'Average duration', unit: 'sec', series: [{ label: 'Average duration', values: meanValues(durations, timed) }] },
      { label: 'Average spacing', unit: 'min', series: [{ label: 'Average start-to-start spacing', values: meanValues(spacing, spaced) }] },
    ] });
}

function renderKicks(ctx) {
  return el('div', { className: 'cards' }, kickPanel(ctx), contractionPanel(ctx), movementTrend(ctx), contractionTrend(ctx));
}

const mealOptions = ['Breakfast', 'Lunch', 'Dinner', 'Snack', 'Other'];
const nutrientKeys = nutrientFields.map(([key]) => key);
let foodDay = '';
let lastCalendarDay = '';

function addMealieNutrition(ctx, form, record) {
  if (!ctx.integrations?.mealie || record.source === 'mealie') return;
  const query = input(undefined, 'search', record.name ?? '', { maxlength: 200, placeholder: 'e.g. lentil soup' });
  const source = input('nutritionRecipe', 'hidden', record.nutritionRecipe ?? '');
  const results = el('div', { className: 'stack' });
  const status = el('p', { className: 'muted', role: 'status' });
  const search = button('Search recipes', searchRecipes);

  async function copyNutrition(slug, use) {
    if (source.value && source.value !== slug) {
      status.textContent = 'This entry already has nutrition from a different recipe. Add a new food to use another recipe.';
      return;
    }
    use.disabled = true;
    search.disabled = true;
    status.textContent = 'Loading available nutrition…';
    try {
      const { recipe } = await ctx.request(`/api/mealie/recipes?slug=${encodeURIComponent(slug)}`);
      if (!form.isConnected) return;
      const portions = form.elements.servings;
      if (!portions.validity.valid) {
        status.textContent = 'Enter a valid number of servings, then try again.';
        portions.focus();
        return;
      }
      const amount = portions.value === '' ? 1 : portions.valueAsNumber;
      const values = nutrientKeys.flatMap((key) => {
        const perServing = recipe?.nutrition?.[key];
        if (!Number.isFinite(perServing) || perServing < 0 || !Number.isFinite(perServing * amount)) return [];
        return [[key, Number((perServing * amount).toPrecision(10))]];
      });
      if (!values.length) {
        status.textContent = 'This Mealie recipe has no tracked nutrition values.';
        return;
      }
      let filled = 0;
      for (const [key, value] of values) {
        const control = form.elements[key];
        if (control.value === '' && !control.validity.badInput) { control.value = value; filled++; }
      }
      if (filled) {
        if (!form.elements.name.value.trim()) form.elements.name.value = recipe.name;
        if (!portions.value) portions.value = amount;
        source.value = slug;
        status.textContent = `Filled ${filled} ${filled === 1 ? 'value' : 'values'} for ${displayNumber.format(amount)} ${amount === 1 ? 'serving' : 'servings'}. Review your amounts before saving.`;
      } else {
        status.textContent = 'The available values are already filled in. Your amounts were kept.';
      }
    } catch (error) {
      status.textContent = error.message || 'Mealie nutrition could not be loaded.';
    } finally {
      use.disabled = false;
      search.disabled = false;
    }
  }

  async function searchRecipes() {
    if (search.disabled) return;
    const term = query.value.trim() || form.elements.name.value.trim();
    if (!term) { status.textContent = 'Enter a food or recipe name to search.'; query.focus(); return; }
    search.disabled = true;
    results.replaceChildren();
    status.textContent = 'Searching Mealie…';
    try {
      const { recipes } = await ctx.request(`/api/mealie/recipes?q=${encodeURIComponent(term)}`);
      if (!form.isConnected) return;
      if (!recipes?.length) { status.textContent = 'No matching recipes in Mealie.'; return; }
      const choices = select(undefined, recipes.map(({ slug, name }) => [slug, name]), recipes[0].slug);
      const apply = button('Fill available nutrition', () => copyNutrition(choices.value, apply));
      results.append(field('Recipe', choices), apply);
      status.textContent = '';
    } catch (error) {
      status.textContent = error.message || 'Could not search Mealie.';
    } finally {
      search.disabled = false;
    }
  }

  query.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') { event.preventDefault(); void searchRecipes(); }
  });
  form.elements.name.closest('label').after(el('details', { className: 'stack tracker-wide' }, el('summary', {}, 'Get nutrition from Mealie'),
    el('div', { className: 'stack' }, field('Food or recipe name', query), search, results, status,
      el('small', { className: 'muted' }, 'Enter your servings or leave it blank for one serving. Mealie fills only empty amounts it has data for.')),
    source));
}

function mealPanel(ctx, date) {
  return recordPanel(ctx, {
    kind: 'food', title: 'Meal and nutrition log', submit: 'Log food',
    filter: (record) => record.date === date,
    hint: 'Log the food and portion you ate. You can also edit meals imported from your Mealie plan.',
    fields: (record) => [field('Meal', choice('meal', mealOptions, record.meal, { required: true })),
      field('Food or meal', input('name', 'text', record.name ?? '', { maxlength: 200, required: true })),
      record.source === 'mealie' ? field('Personal servings', number('personalServings', personalServings(record), { required: true, step: 0.01 }),
        'Nutrition below is per serving. Enter 0 to leave this item out of totals.') : field('Servings', number('servings', record.servings, { min: 0.01 })),
      ...nutrientFields.map(([key, label]) => field(record.source === 'mealie' ? `${label} per serving` : label, number(key, record[key]))),
      field('Diet notes', note('notes', record.notes))],
    parse: (values, record) => ({ ...values, date, ...numeric(values, [...nutrientKeys, record.source === 'mealie' ? 'personalServings' : 'servings']),
      ...(record.source === 'mealie' ? { sourceEdited: true } : {}) }),
    enhanceForm: (form, record) => addMealieNutrition(ctx, form, record),
    label: (record) => record.name,
    details: mealDetails,
    afterRemove(draft, record) {
      if (record.source === 'mealie' && record.sourceId && !draft.records.some((item) => item.kind === 'food-plan-hidden' && item.date === record.date && item.sourceId === record.sourceId)) {
        createRecord(draft, 'food-plan-hidden', { date: record.date, sourceId: record.sourceId });
      }
    },
  });
}

function personalServings(record) {
  return record.source === 'mealie' && Number.isFinite(record.personalServings) ? Math.max(0, record.personalServings) : 1;
}

function mealDetails(record) {
  const fromMealie = record.source === 'mealie';
  return [record.meal, fromMealie ? `Mealie · ${personalServings(record)} personal servings` : record.nutritionRecipe ? 'Nutrition from Mealie' : null,
    valueWithUnit(record.servings, fromMealie ? 'planned servings' : 'servings'),
    fromMealie && nutrientKeys.some((key) => Number.isFinite(record[key])) ? 'Nutrition per serving' : null,
    ...nutrientFields.filter(([key]) => Number.isFinite(record[key])).map(([key, label]) => `${label}: ${displayNumber.format(record[key])}`)];
}

function nutritionPanel(ctx, date) {
  const targets = recordsOf(ctx, 'nutrition-targets')[0] ?? {};
  const entries = recordsOf(ctx, 'food').filter((record) => record.date === date && personalServings(record) > 0);
  const rows = nutrientFields.map(([name, label]) => {
    const values = entries.filter((record) => Number.isFinite(record[name])).map((record) => record[name] * personalServings(record)).filter(Number.isFinite);
    const logged = values.length ? displayNumber.format(values.reduce((sum, value) => sum + value, 0)) : '—';
    const goal = Number.isFinite(targets[name]) ? ` / ${displayNumber.format(targets[name])}` : '';
    const coverage = values.length > 0 && values.length < entries.length ? `From ${values.length} of ${entries.length} foods` : '';
    return el('div', { className: 'tracker-nutrient' }, el('span', {}, label),
      el('div', { className: 'tracker-nutrient-value' }, el('strong', {}, `${logged}${goal}`), coverage ? el('small', { className: 'muted' }, coverage) : null));
  });
  const edit = el('details', {}, el('summary', {}, 'Set personal daily targets'),
    el('p', { className: 'muted' }, 'These targets apply to every date and stay independent of imported meals.'),
    formNode(nutrientFields.map(([key, label]) => field(label, number(key, targets[key]))), 'Save targets', (values) => ctx.commit((draft) => {
      const data = numeric(values, nutrientKeys);
      const record = draft.records.find((entry) => entry.kind === 'nutrition-targets');
      if (record) Object.assign(record, data);
      else createRecord(draft, 'nutrition-targets', data);
    })));
  return card('Daily nutrition totals',
    el('p', { className: 'muted' }, 'Totals use known values for manual foods and personal portions of Mealie plans. A dash means no amount is available.'),
    el('div', { className: 'tracker-nutrients', 'aria-live': 'polite' }, ...rows), edit);
}

function mealFromPlan(entry, date) {
  if (entry?.date !== date || typeof entry.id !== 'string' || !entry.id.trim() || typeof entry.name !== 'string' || !entry.name.trim()) return null;
  const meal = typeof entry.meal === 'string' && entry.meal ? entry.meal[0].toUpperCase() + entry.meal.slice(1).toLowerCase() : '';
  const nutrientValues = Object.fromEntries(nutrientKeys.map((key) => {
    const value = entry.nutrition?.[key];
    return [key, Number.isFinite(value) && value >= 0 ? value : null];
  }));
  return { date, source: 'mealie', sourceId: entry.id.slice(0, 200), name: entry.name.trim().slice(0, 200),
    meal: mealOptions.includes(meal) ? meal : 'Other', servings: Number.isFinite(entry.servings) && entry.servings > 0 ? entry.servings : null, personalServings: 1,
    notes: '', ...nutrientValues };
}

function planPanel(ctx, date) {
  const day = input('mealPlanDate', 'date', date, { required: true });
  day.addEventListener('change', () => {
    if (dateOrdinal(day.value) === null) return;
    foodDay = day.value;
    ctx.rerender();
  });
  const status = el('p', { className: 'muted', role: 'status' });
  const imported = recordsOf(ctx, 'food').filter((record) => record.source === 'mealie' && record.date === date)
    .sort((a, b) => mealOptions.indexOf(a.meal) - mealOptions.indexOf(b.meal));
  const refresh = button('Refresh from Mealie', () => syncPlan());
  const settingsAvailable = ctx.integrations?.mealie === true;
  function planChanges(records, ideas) {
    const saved = new Map(records.filter((record) => record.date === date && record.kind === 'food' && record.source === 'mealie')
      .map((record) => [record.sourceId, record]));
    const ignored = new Set(records.filter((record) => record.date === date && record.kind === 'food-plan-hidden').map((record) => record.sourceId));
    const changes = [];
    for (const idea of ideas) {
      if (ignored.has(idea.sourceId)) continue;
      ignored.add(idea.sourceId);
      const prior = saved.get(idea.sourceId);
      if (!prior || (!prior.sourceEdited && Object.entries(idea).some(([key, value]) => prior[key] !== value))) changes.push({ prior, idea });
    }
    return changes;
  }
  async function syncPlan() {
    if (!status.isConnected || refresh.disabled) return;
    refresh.disabled = true;
    status.textContent = 'Checking the Mealie plan…';
    try {
      const { entries } = await ctx.request(`/api/mealie/plan?date=${encodeURIComponent(date)}`);
      if (!status.isConnected) return;
      const ideas = list(entries).map((entry) => mealFromPlan(entry, date)).filter(Boolean);
      if (planChanges(ctx.state.records, ideas).length) {
        const saved = await ctx.commit((draft) => {
          for (const { prior, idea } of planChanges(draft.records, ideas)) {
            if (prior) Object.assign(prior, idea);
            else createRecord(draft, 'food', idea);
          }
        });
        if (!saved) { status.textContent = 'Could not save the Mealie plan.'; return; }
      }
      status.textContent = ideas.length ? 'Mealie checked. Your saved edits stay in place.' : 'No Mealie items are scheduled for this date.';
    } catch (error) {
      status.textContent = error.message || 'Could not load the Mealie plan.';
    } finally { refresh.disabled = false; }
  }
  if (settingsAvailable) queueMicrotask(syncPlan);
  else if (ctx.server) status.append('Connect Mealie in ', el('a', { href: '#settings' }, 'Settings → Server integrations'), ' to import its meal plan.');
  else status.textContent = 'Mealie imports are available in the self-hosted Bump Book app.';
  return card('Daily meal plan', field('Date', day), settingsAvailable ? refresh : null, status,
    ...imported.map((record) => recordRow(record, record.name, mealDetails(record))),
    imported.length ? el('p', { className: 'muted' }, 'Totals start with one personal serving per planned meal. Edit servings or fill in nutrition in the meal log below.') : null);
}

function shoppingPanel(ctx) {
  const items = recordsOf(ctx, 'shopping').sort((a, b) => Number(Boolean(a.done)) - Number(Boolean(b.done)));
  const editor = el('div', { className: 'stack' });
  const edit = (record = {}) => {
    const controls = [field('Item', input('name', 'text', record.name ?? '', { maxlength: 200, required: true })),
      field('Quantity or size', input('quantity', 'text', record.quantity ?? '', { maxlength: 100 }))];
    const form = formNode(controls, record.id ? 'Save changes' : 'Add to list', (data) => ctx.commit((draft) => {
      const existing = draft.records.find((entry) => entry.id === record.id);
      if (existing) Object.assign(existing, data);
      else if (!record.id) createRecord(draft, 'shopping', { ...data, done: false });
    }));
    editor.replaceChildren(form, ...(record.id ? [button('Cancel editing', () => edit())] : []));
    if (record.id) {
      editor.scrollIntoView({ block: 'nearest' });
      form.elements.name.focus({ preventScroll: true });
    }
  };
  edit();
  return card('Shopping list', editor, ...items.map((item) => {
    const checkbox = el('input', { type: 'checkbox', checked: Boolean(item.done) });
    checkbox.addEventListener('change', async () => {
      const checked = checkbox.checked;
      try {
        if (await updateRecord(ctx, item.id, (record) => { record.done = checked; }) === false) checkbox.checked = !checked;
      } catch (error) { checkbox.checked = !checked; ctx.notify?.(error.message); }
    });
    return el('div', { className: 'record' },
      el('label', { className: 'toolbar' }, checkbox, el('span', {}, [item.name, item.quantity].filter(Boolean).join(' · '))),
      el('div', { className: 'actions' }, button('Edit', () => edit(item)), button('Delete', () => removeRecord(ctx, item.id, 'this item'), { className: 'danger' })));
  }), ...(items.length ? [] : [el('p', { className: 'muted' }, 'The shopping list is empty.')]), mealieImport(ctx));
}

function mealieImport(ctx) {
  if (!ctx.integrations?.mealie) {
    return el('p', { className: 'muted' }, ctx.server
      ? ['Connect Mealie in ', el('a', { href: '#settings' }, 'Settings → Server integrations'), ' to import shopping lists.']
      : 'Mealie shopping list imports are available in the self-hosted Bump Book app.');
  }
  const results = el('div', { className: 'stack', 'aria-live': 'polite' });
  const status = (text) => results.replaceChildren(el('p', { className: 'muted' }, text));
  async function loadItems(listId) {
    status('Loading shopping items…');
    try {
      const { items } = await ctx.request(`/api/mealie/items?list=${encodeURIComponent(listId)}`);
      if (!items?.length) { status('This Mealie list is empty.'); return; }
      const choices = items.map((item) => {
        const checkbox = el('input', { type: 'checkbox', checked: !item.done });
        return { checkbox, node: el('label', { className: 'toolbar' }, checkbox, el('span', {}, item.text)), item };
      });
      results.replaceChildren(...choices.map((choice) => choice.node), button('Import selected items', async () => {
        const selected = choices.filter((choice) => choice.checkbox.checked);
        if (!selected.length) { ctx.notify?.('Select at least one item to import.'); return; }
        try {
          await ctx.commit((draft) => {
            for (const { item } of selected) {
              const sourceId = `${listId}:${item.id}`;
              const existing = draft.records.find((record) => record.kind === 'shopping' && record.sourceId === sourceId);
              if (existing) Object.assign(existing, { name: item.text, done: Boolean(item.done) });
              else createRecord(draft, 'shopping', { sourceId, name: item.text, quantity: '', done: Boolean(item.done) });
            }
          });
        } catch (error) { status(error.message); }
      }, { className: 'primary' }));
    } catch (error) { status(error.message); }
  }
  return el('div', { className: 'stack' }, button('Load Mealie shopping lists', async () => {
    status('Loading shopping lists…');
    try {
      const { lists } = await ctx.request('/api/mealie/lists');
      if (!lists?.length) { status('No Mealie shopping lists were found.'); return; }
      const picker = select('mealieList', lists.map((list) => [String(list.id), list.name]), String(lists[0].id));
      results.replaceChildren(field('Mealie shopping list', picker), button('Show items', () => loadItems(picker.value)));
    } catch (error) { status(error.message); }
  }), results);
}

function renderFood(ctx) {
  const calendarDay = dateOrdinal(ctx.selectedDate) === null ? '' : ctx.selectedDate;
  if (calendarDay !== lastCalendarDay) {
    foodDay = calendarDay || dateKey();
    lastCalendarDay = calendarDay;
  }
  const date = foodDay || dateKey();
  const freezer = recordPanel(ctx, {
    kind: 'freezer', title: 'Freezer meals', submit: 'Add freezer meal',
    fields: (record) => [field('Date frozen', input('date', 'date', record.date || dateKey(), { required: true })),
      field('Meal', input('name', 'text', record.name ?? '', { required: true, maxlength: 200 })),
      field('Portions left', number('portions', record.portions ?? 1, { required: true, step: 1 })),
      field('Use-by date', input('useBy', 'date', record.useBy ?? '')), field('Notes', note('notes', record.notes))],
    parse: (values) => ({ ...values, ...numeric(values, ['portions']) }),
    validate: (record) => record.useBy && record.useBy < record.date ? 'The use-by date must be on or after the frozen date.' : '',
    label: (record) => record.name,
    details: (record) => [valueWithUnit(record.portions, 'portions left'), record.useBy && `Use by ${formatDate(record.useBy)}`],
  });
  const foodNotes = recordPanel(ctx, {
    kind: 'food-safety', title: 'Food safety notes', submit: 'Save note',
    hint: 'Keep personal notes, questions for your care team, and links to the guidance you use.',
    fields: (record) => [dayField(record), field('Topic', input('name', 'text', record.name ?? '', { maxlength: 160, required: true })),
      field('Follow-up', select('status', ['To check', 'Reviewed'], record.status || 'To check')),
      field('Notes or source', note('notes', record.notes))],
    label: (record) => record.name,
    details: (record) => [record.status],
  });
  return el('div', { className: 'cards' }, planPanel(ctx, date), nutritionPanel(ctx, date), mealPanel(ctx, date), shoppingPanel(ctx), freezer, foodNotes);
}

function maternalWeightWeeks(ctx) {
  const profile = ctx.state.profile;
  const readings = new Map();
  for (const record of [...recordsOf(ctx, 'maternal-weight'), ...recordsOf(ctx, 'checkin')]) {
    if (Number.isFinite(record.weight) && record.weight > 0 && !readings.has(record.date)) readings.set(record.date, record);
  }
  const weekly = new Map();
  for (const record of [...readings.values()].sort((a, b) => a.date.localeCompare(b.date))) {
    const hasOverride = Number.isInteger(record.week) && record.week >= 0 && record.week <= 45;
    if (!hasOverride && profile.birthDate && record.date > profile.birthDate) continue;
    const week = hasOverride ? record.week : gestation(profile, record.date)?.week;
    if (Number.isInteger(week) && week >= 0 && week <= 45) weekly.set(week, { ...record, week });
  }
  return [...weekly.values()].sort((a, b) => a.week - b.week);
}

function weightChart(ctx, readings) {
  const canvas = el('canvas', { className: 'tracker-weight-chart', height: 226, role: 'img',
    'aria-label': 'Line chart of maternal weight by gestational week. The measurements and changes are listed below.' });
  function paint() {
    const width = Math.floor(canvas.clientWidth);
    if (width < 90) return;
    const height = 226;
    const density = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = width * density;
    canvas.height = height * density;
    const plot = canvas.getContext('2d');
    if (!plot) return;
    plot.scale(density, density);
    plot.font = '12px system-ui';
    const weights = readings.map((reading) => reading.weight);
    const low = Math.floor(Math.min(...weights) - 0.5);
    const high = Math.ceil(Math.max(...weights) + 0.5);
    const minWeek = readings[0].week;
    const maxWeek = readings.at(-1).week;
    const [left, right, top, bottom] = [47, width - 15, 20, 193];
    const x = (week) => maxWeek === minWeek ? (left + right) / 2 : left + (right - left) * (week - minWeek) / (maxWeek - minWeek);
    const y = (weight) => bottom - (bottom - top) * (weight - low) / (high - low);
    plot.strokeStyle = '#e1d6e5';
    plot.fillStyle = '#635971';
    for (let step = 0; step <= 4; step += 1) {
      const value = low + (high - low) * step / 4;
      const row = y(value);
      plot.beginPath();
      plot.moveTo(left, row);
      plot.lineTo(right, row);
      plot.stroke();
      plot.fillText(displayNumber.format(value), 3, row + 4, left - 7);
    }
    let lastX = -100;
    for (const reading of readings) {
      const position = x(reading.week);
      if (position - lastX < 47) continue;
      plot.textAlign = 'center';
      plot.fillText(`W${reading.week}`, position, bottom + 21);
      lastX = position;
    }
    plot.lineWidth = 2;
    plot.strokeStyle = '#6a3c78';
    for (let index = 1; index < readings.length; index += 1) {
      const before = readings[index - 1];
      const after = readings[index];
      plot.setLineDash(after.week - before.week > 1 ? [5, 4] : []);
      plot.beginPath();
      plot.moveTo(x(before.week), y(before.weight));
      plot.lineTo(x(after.week), y(after.weight));
      plot.stroke();
    }
    plot.fillStyle = '#6a3c78';
    for (const reading of readings) {
      plot.beginPath();
      plot.arc(x(reading.week), y(reading.weight), 4, 0, Math.PI * 2);
      plot.fill();
    }
  }
  const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(paint) : null;
  if (observer && ctx.whileVisible) {
    observer.observe(canvas);
    ctx.whileVisible(() => observer.disconnect());
  } else requestAnimationFrame(paint);
  return canvas;
}

function weeklyWeightPanel(ctx) {
  const readings = maternalWeightWeeks(ctx);
  if (!readings.length) return card('Weight by gestational week', el('p', { className: 'muted' },
    'Add a measurement and set your pregnancy dates in Settings, or enter the week directly.'));
  const change = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2, signDisplay: 'exceptZero' });
  const delta = (amount) => `${change.format(Math.round(amount * 100) / 100)} kg`;
  return card('Weight by gestational week',
    weightChart(ctx, readings),
    el('p', { className: 'muted' }, 'Each week shows its latest measurement. Changes are from the previous logged week.'),
    readings.length > 1 ? el('p', {}, el('strong', {}, delta(readings.at(-1).weight - readings[0].weight)), ' since the first logged week') : null,
    el('table', { className: 'tracker-weight-table' },
      el('thead', {}, el('tr', {}, el('th', { scope: 'col' }, 'Week'), el('th', { scope: 'col' }, 'Weight'), el('th', { scope: 'col' }, 'Change'))),
      el('tbody', {}, ...readings.map((reading, index) => el('tr', {},
        el('th', { scope: 'row' }, `Week ${reading.week}`, el('small', { className: 'muted' }, formatDate(reading.date))),
        el('td', {}, `${displayNumber.format(reading.weight)} kg`),
        el('td', {}, index ? delta(reading.weight - readings[index - 1].weight) : '—'))))));
}

export function renderWeight(ctx) {
  const measures = recordPanel(ctx, {
    kind: 'maternal-weight', title: 'Weight log', submit: 'Save measurement',
    hint: 'Check-in measurements also appear in the chart. A weight logged here takes precedence for the same date.',
    fields: (record) => [dayField(record), field('Weight (kg)', number('weight', record.weight, { required: true, min: 0.01, step: 0.01 })),
      field('Gestational week override', number('week', record.week, { max: 45, step: 1 }), 'Leave blank to calculate the week from your pregnancy dates.'),
      field('Notes', note('notes', record.notes))],
    parse: (values) => ({ ...values, ...numeric(values, ['weight', 'week']) }),
    label: (record) => valueWithUnit(record.weight, 'kg') || 'Measurement',
    details: (record) => [record.week != null && `Week ${record.week}`],
    find: (draft, data) => draft.records.find((record) => record.kind === 'maternal-weight' && record.date === data.date),
    validate: (data, editing) => editing.id && recordsOf(ctx, 'maternal-weight').some((record) => record.date === data.date && record.id !== editing.id)
      ? 'A weight is already recorded on that date.' : '',
  });
  ctx.root.append(el('div', { className: 'cards' }, weeklyWeightPanel(ctx), measures));
}

const feedingTypes = ['Breast', 'Pumped milk', 'Formula', 'Mixed', 'Other'];
const feedingSides = ['Left', 'Right', 'Both'];

function padTime(value) {
  return String(value).padStart(2, '0');
}

function localTime(value = new Date()) {
  const date = new Date(value);
  return `${padTime(date.getHours())}:${padTime(date.getMinutes())}`;
}

function localDateTime(value = new Date()) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return `${dateKey(date)}T${localTime(date)}`;
}

function feedingDetails(record) {
  return [timeLabel(record.startedAt), record.side && `${record.side} side`, valueWithUnit(record.amountMl, 'mL'),
    record.startedAt && record.endedAt && record.startedAt !== record.endedAt && durationLabel(record.startedAt, record.endedAt)];
}

function feedTypeField(record) {
  return field('Feeding type', choice('type', feedingTypes, record.type, { required: true }));
}

function feedSideField(record) {
  return field('Side, if relevant', choice('side', feedingSides, record.side));
}

function babyTimerPanel(ctx) {
  const items = [];
  for (const [kind, label] of [['baby-feed', 'Feed'], ['baby-sleep', 'Sleep']]) {
    const active = recordsOf(ctx, kind).find((record) => validTime(record.startedAt) && !record.endedAt);
    const feeding = kind === 'baby-feed';
    const start = (data = {}) => ctx.commit((draft) => {
      if (!draft.records.some((record) => record.kind === kind && validTime(record.startedAt) && !record.endedAt)) {
        createRecord(draft, kind, { ...data, startedAt: new Date().toISOString() });
      }
    });
    const timerOptions = ctx.timerTools?.(feeding ? 'Baby feeding' : 'Baby sleep');
    if (!active) {
      if (feeding) {
        items.push(el('div', { className: 'stack' }, el('strong', {}, 'Feed timer'),
          formNode([feedTypeField({}), feedSideField({})], 'Start feed', start), timerOptions));
      } else {
        items.push(el('div', { className: 'stack' }, el('strong', {}, 'Sleep timer'),
          button('Start sleep', () => start(), { className: 'primary' }), timerOptions));
      }
      continue;
    }
    const finish = (data = {}) => updateRecord(ctx, active.id, (record) => {
      if (record.endedAt) return;
      Object.assign(record, data, { endedAt: new Date().toISOString() });
    });
    const complete = feeding ? formNode([field('Amount (mL)', number('amountMl', active.amountMl, { min: 0.01 })), field('Notes', note('notes', active.notes))],
      'End feed', (data) => finish({ ...data, ...numeric(data, ['amountMl']) })) : button('End sleep', () => finish(), { className: 'primary' });
    items.push(el('div', { className: 'stack' },
      el('div', { className: 'toolbar' }, el('strong', {}, `${label} started at ${timeLabel(active.startedAt)}`), runningTime(active.startedAt)),
      complete, button('Discard timer', () => removeRecord(ctx, active.id, `this ${label.toLowerCase()} timer`), { className: 'danger' }), timerOptions));
  }
  return card('Newborn timers', ...items);
}

export function newbornToday(records, now = new Date()) {
  const ctx = { state: { records } };
  const today = dateKey(now);
  const feeds = recordsOf(ctx, 'baby-feed').filter((record) => record.date === today && record.endedAt);
  const diapers = recordsOf(ctx, 'baby-diaper').filter((record) => record.date === today);
  const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const endOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime();
  const sleepMs = recordsOf(ctx, 'baby-sleep').reduce((total, entry) => {
    const start = Math.max(startOfDay, new Date(entry.startedAt).getTime());
    const end = Math.min(endOfDay, entry.endedAt ? new Date(entry.endedAt).getTime() : now.getTime());
    return Number.isFinite(start) && Number.isFinite(end) ? total + Math.max(0, end - start) : total;
  }, 0);
  const amount = feeds.reduce((total, feed) => total + (Number(feed.amountMl) || 0), 0);
  const wet = diapers.filter((entry) => entry.type === 'Wet' || entry.type === 'Both').length;
  const dirty = diapers.filter((entry) => entry.type === 'Dirty' || entry.type === 'Both').length;
  return { feeds: feeds.length, diapers: diapers.length, wet, dirty, amount, sleepMs };
}

function newbornSummary(ctx) {
  const { feeds, wet, dirty, amount, sleepMs } = newbornToday(ctx.state.records);
  const format = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 });
  return card('Newborn today',
    el('div', { className: 'grid' },
      el('span', { className: 'pill' }, `${feeds} ${feeds === 1 ? 'feed' : 'feeds'}`),
      el('span', { className: 'pill' }, `${format.format(amount)} mL logged`),
      el('span', { className: 'pill' }, `${wet} wet · ${dirty} dirty`),
      el('span', { className: 'pill' }, `${format.format(sleepMs / 3600000)} hours of sleep`)));
}

function babyFeedingTrend(ctx) {
  const counts = new Map(), amounts = new Map(), minutes = new Map();
  for (const feed of recordsOf(ctx, 'baby-feed')) {
    if (!validTime(feed.endedAt)) continue;
    const date = loggedDay(feed.startedAt, feed.date);
    incrementDay(counts, date);
    if (Number.isFinite(feed.amountMl) && feed.amountMl >= 0) incrementDay(amounts, date, feed.amountMl);
    const duration = elapsedMs(feed.startedAt, feed.endedAt);
    if (duration !== null) incrementDay(minutes, date, duration / 60_000);
  }
  return dailyTrend({ title: 'Feeding trend',
    hint: 'Completed feeds are grouped by start date. Milk volume and duration use the values you logged.',
    views: [
      { label: 'Daily feeds', series: [{ label: 'Feeds logged', values: counts }] },
      { label: 'Milk volume', unit: 'mL', series: [{ label: 'Milk volume logged', values: amounts }] },
      { label: 'Feeding time', unit: 'min', series: [{ label: 'Feeding time logged', values: minutes }] },
    ] });
}

function babyDiaperTrend(ctx) {
  const totals = new Map(), wet = new Map(), dirty = new Map();
  for (const entry of recordsOf(ctx, 'baby-diaper')) {
    incrementDay(totals, entry.date);
    incrementDay(wet, entry.date, Number(entry.type === 'Wet' || entry.type === 'Both'));
    incrementDay(dirty, entry.date, Number(entry.type === 'Dirty' || entry.type === 'Both'));
  }
  return dailyTrend({ title: 'Diaper trend', hint: 'A diaper marked Both counts once in Total and once in each of Wet and Dirty.',
    series: [{ label: 'Total', values: totals }, { label: 'Wet', values: wet }, { label: 'Dirty', values: dirty }] });
}

function babySleepTrend(ctx) {
  const intervals = recordsOf(ctx, 'baby-sleep').flatMap(record => {
    const elapsed = elapsedMs(record.startedAt, record.endedAt);
    if (elapsed === null || elapsed > 7 * 86_400_000) return [];
    return [[new Date(record.startedAt).getTime(), new Date(record.endedAt).getTime()]];
  }).sort((a, b) => a[0] - b[0]);
  const merged = [];
  for (const [start, end] of intervals) {
    const previous = merged.at(-1);
    if (previous && start <= previous[1]) previous[1] = Math.max(previous[1], end);
    else merged.push([start, end]);
  }
  const values = new Map();
  for (const [start, end] of merged) {
    let cursor = start;
    while (cursor < end) {
      const time = new Date(cursor);
      const date = dateKey(time);
      const sliceEnd = Math.min(end, time.setHours(24, 0, 0, 0));
      if (!(sliceEnd > cursor)) break;
      incrementDay(values, date, (sliceEnd - cursor) / 3_600_000);
      cursor = sliceEnd;
    }
  }
  return dailyTrend({ title: 'Sleep trend', unit: 'hr', series: [{ label: 'Sleep logged', values }],
    hint: 'Completed sleep is split at midnight. Overlaps count once. Entries longer than seven days stay in the log.' });
}

function babyGrowthTrend(ctx) {
  const readings = recordsOf(ctx, 'baby-growth');
  const views = [['weight', 'Weight', 'kg'], ['length', 'Length', 'cm'], ['head', 'Head circumference', 'cm']]
    .map(([key, label, unit]) => {
      const values = new Map();
      for (const record of readings) {
        if (Number.isFinite(record[key]) && record[key] > 0 && !values.has(record.date)) values.set(record.date, record[key]);
      }
      return { label, unit, series: [{ label, values }], connectRecorded: true, fitted: true };
    });
  return dailyTrend({ title: 'Growth trend', range: 'all', views,
    hint: 'The latest reading per day is shown. Lines connect measurements across the dates you entered.' });
}

function babyMilestoneTrend(ctx) {
  const values = new Map();
  for (const record of recordsOf(ctx, 'baby-milestone')) incrementDay(values, record.date);
  return dailyTrend({ title: 'Milestone trend', range: 'all', series: [{ label: 'Milestones logged', values }] });
}

function babyImmunizationTrend(ctx) {
  const given = new Map(), upcoming = new Map();
  for (const entry of recordsOf(ctx, 'baby-immunization')) {
    if (entry.status !== 'Given' && entry.status !== 'Upcoming') continue;
    incrementDay(given, entry.date, Number(entry.status === 'Given'));
    incrementDay(upcoming, entry.date, Number(entry.status === 'Upcoming'));
  }
  return dailyTrend({ title: 'Immunization trend', range: 'all',
    series: [{ label: 'Given', values: given }, { label: 'Upcoming', values: upcoming }],
    hint: 'Choose All dates to include upcoming entries.' });
}

function renderBaby(ctx) {
  const feed = recordPanel(ctx, {
    kind: 'baby-feed', title: 'Feeding history', submit: 'Log feed', filter: (record) => record.endedAt,
    fields: (record) => [
      field('Start time', input('startedAt', 'datetime-local', localDateTime(record.startedAt), { required: true })),
      feedTypeField(record), feedSideField(record),
      field('Amount (mL)', number('amountMl', record.amountMl, { min: 0.01 })),
      field('Duration (minutes)', number('duration', record.endedAt && record.startedAt && record.endedAt !== record.startedAt ? Math.round((new Date(record.endedAt) - new Date(record.startedAt)) / 6000) / 10 : null, { max: 1440, step: 0.1 })),
      field('Notes', note('notes', record.notes)),
    ],
    parse(values) {
      const start = new Date(values.startedAt);
      const end = new Date(start.getTime() + Number(values.duration) * 60000);
      return { date: dateKey(start), startedAt: start.toISOString(), endedAt: end.toISOString(), type: values.type,
        side: values.side, amountMl: numeric(values, ['amountMl']).amountMl, notes: values.notes };
    },
    label: (record) => record.type ? `${record.type} feed` : 'Feed', details: feedingDetails,
  });
  const diaper = recordPanel(ctx, {
    kind: 'baby-diaper', title: 'Diaper log', submit: 'Log diaper',
    fields: (record) => [dayField(record), field('Time', input('time', 'time', record.time || localTime(), { required: true })),
      field('Type', choice('type', ['Wet', 'Dirty', 'Both'], record.type, { required: true })), field('Notes', note('notes', record.notes))],
    label: (record) => `${record.type} diaper`, details: (record) => [record.time],
  });
  const sleep = recordPanel(ctx, {
    kind: 'baby-sleep', title: 'Sleep history', submit: 'Log sleep', filter: (record) => record.endedAt,
    fields: (record) => [field('Start time', input('startedAt', 'datetime-local', localDateTime(record.startedAt), { required: true })),
      field('End time', input('endedAt', 'datetime-local', record.endedAt ? localDateTime(record.endedAt) : '', { required: true })), field('Notes', note('notes', record.notes))],
    parse(values) {
      const start = new Date(values.startedAt);
      return { date: dateKey(start), startedAt: start.toISOString(), endedAt: new Date(values.endedAt).toISOString(), notes: values.notes };
    },
    validate: (record) => record.endedAt <= record.startedAt ? 'End time must be after start time.' : '',
    label: () => 'Sleep', details: (record) => [timeLabel(record.startedAt), timeLabel(record.endedAt), durationLabel(record.startedAt, record.endedAt)],
  });
  const growth = recordPanel(ctx, {
    kind: 'baby-growth', title: 'Growth measurements', submit: 'Save measurement',
    fields: (record) => [dayField(record), field('Weight (kg)', number('weight', record.weight, { min: 0.001 })),
      field('Length (cm)', number('length', record.length, { min: 0.01 })),
      field('Head circumference (cm)', number('head', record.head, { min: 0.01 })), field('Notes', note('notes', record.notes))],
    parse: (data) => ({ ...data, ...numeric(data, ['weight', 'length', 'head']) }),
    validate: (record) => record.weight == null && record.length == null && record.head == null ? 'Enter at least one measurement.' : '',
    label: () => 'Growth measurement', details: (record) => [valueWithUnit(record.weight, 'kg'), valueWithUnit(record.length, 'cm long'), valueWithUnit(record.head, 'cm head circumference')],
  });
  const milestone = recordPanel(ctx, {
    kind: 'baby-milestone', title: 'Baby milestones', submit: 'Save milestone',
    fields: (record) => [dayField(record), field('Milestone', input('name', 'text', record.name ?? '', { maxlength: 160, required: true })), field('Notes', note('notes', record.notes))],
    label: (record) => record.name, details: () => [],
  });
  const immunizations = recordPanel(ctx, {
    kind: 'baby-immunization', title: 'Immunization record', submit: 'Save immunization',
    fields: (record) => [dayField(record), field('Vaccine', input('name', 'text', record.name ?? '', { maxlength: 160, required: true })),
      field('Dose or series entry', input('dose', 'text', record.dose ?? '', { maxlength: 120 })),
      field('Status', choice('status', ['Given', 'Upcoming'], record.status, { required: true })), field('Notes', note('notes', record.notes))],
    label: (record) => record.name, details: (record) => [record.dose, record.status],
  });
  return el('div', { className: 'cards' }, newbornSummary(ctx), babyTimerPanel(ctx), feed, babyFeedingTrend(ctx),
    diaper, babyDiaperTrend(ctx), sleep, babySleepTrend(ctx), growth, babyGrowthTrend(ctx),
    milestone, babyMilestoneTrend(ctx), immunizations, babyImmunizationTrend(ctx));
}

const pages = { checkin: renderCheckin, supplements: renderSupplements, kicks: renderKicks, food: renderFood, baby: renderBaby };
export function renderTrack(ctx, subpage) {
  if (!Object.hasOwn(pages, subpage)) {
    ctx.root.append(empty('Tracking page unavailable', 'Choose a tracking section from the navigation.'));
    return;
  }
  ctx.root.append(pages[subpage](ctx));
}
