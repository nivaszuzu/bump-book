import { button, card, dateKey, el, field, formatDate, input, select, uid } from './ui.js';
import { dateOrdinal, gestation } from './model.js';
import { shiftDay, trimesterFor } from './learn.js';

const guidance = 'https://www.nhs.uk/pregnancy/keeping-well/exercise/';
const warningSigns = 'https://www.whittington.nhs.uk/mini-apps/leaflet/?id=73';
const breathingGuide = 'https://www.nhs.uk/mental-health/self-help/guides-tools-and-activities/breathing-exercises-for-stress/';
const pelvis = 'https://www.cuh.nhs.uk/patient-information/pelvic-girdle-pain-pgp-in-pregnancy/';
const physio = 'https://www.southtees.nhs.uk/resources/pelvic-tilt-in-sitting/';
const maternityPhysio = 'https://www.youtube.com/watch?v=Ftj6r2l3ppE';
const chairGuide = 'https://www.uclh.nhs.uk/patients-and-visitors/patient-information-pages/home-exercises-improve-strength-and-balance-following-hospital-admission';
const chairStrength = 'https://www.ruh.nhs.uk/patients/patient_information/PHY086_Pregnancy_Strengthening_Exercises.pdf#page=2';

const exercises = {
  walk: {
    name: 'Easy walk', photo: 'exercise-walk.png', minutes: 4,
    animation: 'exercise-walk-demo.gif',
    animationSource: 'https://www.pexels.com/video/a-pregnant-woman-walking-on-the-sidewalk-8027610/',
    steps: ['Choose a flat, comfortable route and supportive shoes.', 'Begin slowly and keep a pace where you can still chat.'],
    benefits: ['Builds a habit of gentle activity.', 'Regular walking can help maintain fitness and support mood.'],
    guide: guidance,
  },
  seated: {
    name: 'Seated pelvic tilt', photo: 'exercise-seated.png', minutes: 3,
    video: maternityPhysio + '&t=183s', videoSource: 'Lewisham and Greenwich NHS Trust · 3:03',
    steps: ['Sit on a firm chair with your feet flat.', 'Slowly tuck your tailbone and then return to neutral. Keep the movement small and comfortable.'],
    benefits: ['Practises moving your lower back in a gentle range.', 'Helps you notice a comfortable sitting position.'],
    guide: physio,
  },
  march: {
    name: 'Seated marching', minutes: 3,
    video: maternityPhysio + '&t=209s', videoSource: 'Lewisham and Greenwich NHS Trust · 3:29',
    steps: ['Sit upright on a stable chair with your feet supported.', 'Lift one bent knee a little and lower it slowly. Switch sides if both sides feel comfortable.'],
    benefits: ['Moves the hips and legs while you are seated.', 'Practises lifting your feet with control.'],
    guide: chairGuide,
  },
  extension: {
    name: 'Seated knee extension', minutes: 3,
    video: maternityPhysio + '&t=259s', videoSource: 'Lewisham and Greenwich NHS Trust · 4:19',
    steps: ['Sit firmly supported and straighten one knee gradually.', 'Lower the foot slowly and switch legs. Take breaks whenever you want.'],
    benefits: ['Works the muscles at the front of the thigh.', 'Practises controlled knee movement while seated.'],
    guide: chairGuide,
  },
  stand: {
    name: 'Chair sit-to-stand', minutes: 3,
    video: maternityPhysio + '&t=354s', videoSource: 'Lewisham and Greenwich NHS Trust · 5:54',
    steps: ['Use a sturdy chair with space around it and both feet on the floor.', 'Lean slightly forward, stand at your own pace, then sit back down slowly. Use the armrests for support if helpful.'],
    benefits: ['Works the leg and hip muscles.', 'Practises getting up from a chair with control.'],
    guide: chairStrength,
  },
  cat: {
    name: 'Hands-and-knees back movement', photo: 'exercise-cat.png', minutes: 3,
    video: maternityPhysio + '&t=526s', videoSource: 'Lewisham and Greenwich NHS Trust · 8:46',
    steps: ['If comfortable on hands and knees, set hands under shoulders and knees under hips.', 'Gently round your back, then return to neutral. Breathe as you move.'],
    benefits: ['Moves the spine through a small, comfortable range.', 'Practises breathing while moving your back.'],
    guide: pelvis + '#cat-arch',
  },
  breathing: {
    name: 'Seated relaxed breathing', photo: 'exercise-breathing.png', minutes: 2,
    video: 'https://www.youtube.com/watch?v=IYTZwBzjNC0', videoSource: 'NHS inform',
    steps: ['Sit with your back supported and your feet comfortably on the floor.', 'Let your breath move in and out gently without forcing it or holding it.'],
    benefits: ['Gives you time to cool down after moving.', 'Slow, comfortable breathing can help you relax.'],
    guide: breathingGuide,
  },
};

const middleMovements = [
  ['seated', 'extension', 'stand'],
  ['seated', 'march', 'cat'],
  ['seated', 'extension', 'cat'],
  ['seated', 'march', 'stand'],
  ['seated', 'extension', 'stand'],
  ['seated', 'march', 'cat'],
  ['seated', 'extension', 'cat'],
];
const startId = 'routine-plan-start';
const paceId = 'routine-plan-pace';
const chairOptionId = 'routine-chair-option';
const standardMinutes = 15;
const extendedMinutes = 18;
let exerciseDate;
let homeReference;
let activeMovement;
const timers = new Map();

function nextMonth(day) {
  const point = new Date(dateOrdinal(day) * 86400000);
  const original = point.getUTCDate();
  point.setUTCDate(1);
  point.setUTCMonth(point.getUTCMonth() + 1);
  const last = new Date(point);
  last.setUTCMonth(last.getUTCMonth() + 1, 0);
  point.setUTCDate(Math.min(original, last.getUTCDate()));
  return point.toISOString().slice(0, 10);
}

function paceFor(records, day) {
  const changes = records.filter(item => item.kind === 'prenatal-exercise' && item.routineId === paceId &&
    item.date <= day && [standardMinutes, extendedMinutes].includes(item.minutes));
  changes.sort((a, b) => b.date.localeCompare(a.date));
  return changes[0]?.minutes ?? standardMinutes;
}

function paceControls(ctx, today) {
  const start = ctx.state.records.find(item => item.kind === 'prenatal-exercise' && item.routineId === startId);
  const current = paceFor(ctx.state.records, today);
  const readyOn = start && nextMonth(start.date);
  const changePace = minutes => ctx.commit(draft => {
    const existing = draft.records.find(item => item.kind === 'prenatal-exercise' && item.routineId === paceId && item.date === today);
    if (existing) existing.minutes = minutes;
    else draft.records.push({ id: uid(), kind: 'prenatal-exercise', routineId: paceId, date: today, minutes });
  });
  if (!start) {
    return el('div', { class: 'stack compact' },
      button('Start my first month', () => ctx.commit(draft => {
        if (!draft.records.some(item => item.kind === 'prenatal-exercise' && item.routineId === startId)) {
          draft.records.push({ id: uid(), kind: 'prenatal-exercise', routineId: startId, date: today });
        }
      })),
      el('p', { class: 'muted' }, 'Record your start date to unlock an optional longer walk after one month.'));
  }
  if (today < readyOn) {
    return el('p', { class: 'muted' }, `An optional longer plan becomes available on ${formatDate(readyOn)}.`);
  }
  return current === extendedMinutes
    ? button('Return to 15 minutes', () => changePace(standardMinutes))
    : el('div', { class: 'stack compact' }, button('Try the 18-minute plan', () => changePace(extendedMinutes)),
      el('p', { class: 'muted' }, 'Stay at 15 minutes if that suits you. Try the longer walk only if it feels comfortable.'));
}

function timerControls(ctx, key, minutes) {
  const timer = timers.get(key) || { left: minutes * 60_000, endsAt: null, minutes };
  timers.set(key, timer);
  const clock = el('output', { class: 'exercise-clock', 'aria-label': 'Time remaining' });
  const pace = select('timerLength', ['1', '2', '3', '4', '5', '6', '7', '10'], String(timer.minutes), { 'aria-label': 'Timer length in minutes' });
  const timeLeft = () => timer.endsAt === null ? timer.left : Math.max(0, timer.endsAt - Date.now());
  const draw = () => {
    const left = timeLeft();
    if (left === 0) { timer.left = 0; timer.endsAt = null; }
    const seconds = Math.ceil(left / 1000);
    clock.textContent = `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
    toggle.textContent = timer.endsAt === null ? left === timer.minutes * 60_000 || left === 0 ? 'Start' : 'Resume' : 'Pause';
  };
  const toggle = button('Start', () => {
    if (timer.endsAt !== null) { timer.left = timeLeft(); timer.endsAt = null; }
    else timer.endsAt = Date.now() + (timer.left || timer.minutes * 60_000);
    draw();
  }, { class: 'primary' });
  function reset() {
    timer.minutes = Number(pace.value);
    timer.left = timer.minutes * 60_000;
    timer.endsAt = null;
    draw();
  }
  pace.addEventListener('change', reset);
  draw();
  const tick = window.setInterval(draw, 250);
  ctx.whileVisible(() => {
    window.clearInterval(tick);
    if (timer.endsAt !== null) { timer.left = timeLeft(); timer.endsAt = null; }
  });
  return el('div', { class: 'exercise-controls' }, clock, field('Timer minutes', pace),
    el('div', { class: 'actions' }, toggle, button('Reset', reset)));
}

function demonstration(exercise) {
  const action = exercise.video
    ? el('a', { class: 'button', href: exercise.video, target: '_blank', rel: 'noopener noreferrer' }, 'Watch real-person demonstration')
    : null;
  const illustration = exercise.photo
    ? el('img', { src: `./${exercise.photo}`, alt: `${exercise.name} illustration`, width: 680, height: 300 })
    : null;
  let playing = false;
  const playback = exercise.animation ? button('Play walking GIF', () => {
    playing = !playing;
    illustration.src = `./${playing ? exercise.animation : exercise.photo}`;
    illustration.alt = playing ? 'An adult pregnant woman walking at an easy pace on a sidewalk' : 'Easy walk illustration';
    illustration.width = playing ? 148 : 680;
    illustration.height = playing ? 264 : 300;
    playback.textContent = playing ? 'Stop walking GIF' : 'Play walking GIF';
    playback.setAttribute('aria-pressed', String(playing));
  }, { 'aria-pressed': false }) : null;
  return el('figure', { class: 'exercise-figure' },
    illustration,
    el('figcaption', { class: 'stack compact' },
      playback,
      playback ? el('small', { class: 'muted' },
        el('a', { href: exercise.animationSource, target: '_blank', rel: 'noopener noreferrer' }, 'Walking footage by Ivan S'),
        ' · ', el('a', { href: 'https://www.pexels.com/license/', target: '_blank', rel: 'noopener noreferrer' }, 'Pexels license')) : null,
      action, action ? el('small', { class: 'muted' }, exercise.videoSource) : null,
      el('a', { href: exercise.guide, target: '_blank', rel: 'noopener noreferrer' }, 'Read the movement guide')));
}

function isDone(records, id, day) {
  return records.some(item => item.kind === 'prenatal-exercise' && item.routineId === id && item.date === day && item.done);
}

function exerciseCard(ctx, id, day, minutes, next) {
  const exercise = exercises[id];
  const record = ctx.state.records.find(item => item.kind === 'prenatal-exercise' && item.routineId === id && item.date === day);
  const notes = input('exerciseNote', 'text', record?.notes || '', { placeholder: 'How did it feel?', maxlength: 1200 });
  function save(done) {
    const text = notes.value.trim();
    return ctx.commit(draft => {
      const previous = draft.records.find(item => item.kind === 'prenatal-exercise' && item.routineId === id && item.date === day);
      if (previous) Object.assign(previous, { done, notes: text });
      else draft.records.push({ id: uid(), kind: 'prenatal-exercise', date: day, routineId: id, title: exercise.name, done, notes: text });
    });
  }
  const panel = card(exercise.name,
    el('span', { class: 'pill' }, `${minutes} min including rests`), demonstration(exercise),
    el('div', { class: 'stack compact' }, el('strong', {}, 'Why do it?'),
      exercise.benefits.map(benefit => el('p', { class: 'muted' }, benefit))),
    el('ol', { class: 'exercise-steps' }, exercise.steps.map(description => el('li', {}, description))),
    timerControls(ctx, `${day}:${id}:${minutes}`, minutes),
    el('div', { class: 'exercise-note' }, field('Exercise note', notes),
      el('div', { class: 'actions' }, button('Save note', () => save(!!record?.done)),
        button(record?.done ? '✓ Done' : 'Mark done', () => save(!record?.done), { 'aria-pressed': !!record?.done }),
        next ? button('Next movement', next) : null)));
  panel.dataset.exerciseDetail = 'true';
  panel.querySelector('h2').tabIndex = -1;
  return panel;
}

export function renderPrenatalExercise(ctx, referenceDate, target = ctx.root) {
  if (referenceDate !== homeReference) {
    exerciseDate = referenceDate;
    homeReference = referenceDate;
    activeMovement = undefined;
  }
  const today = dateKey();
  const selected = exerciseDate || today;
  const pick = day => {
    if (dateOrdinal(day) === null) return;
    exerciseDate = day;
    activeMovement = undefined;
    ctx.rerender();
    document.querySelector('.exercise-days [aria-pressed=true]')?.focus();
  };
  const pickMovement = id => {
    activeMovement = id;
    ctx.rerender();
    document.querySelector('[data-exercise-detail] h2')?.focus();
  };
  const local = new Date(`${selected}T12:00:00`);
  const mondayIndex = (local.getDay() + 6) % 7;
  const monday = shiftDay(selected, -mondayIndex);
  const details = gestation(ctx.state.profile, selected);
  const pregnant = ctx.state.profile.stage === 'pregnancy';
  const trimester = details && details.days >= 0 && pregnant ? trimesterFor(details.week) : 1;
  const middle = middleMovements[mondayIndex];
  const choice = ctx.state.records.find(item => item.kind === 'prenatal-exercise' && item.routineId === chairOptionId && item.date === selected);
  const useChair = choice ? choice.seatedOnly === true : trimester === 3;
  const chairMove = middle.includes('march') ? 'extension' : 'march';
  const plan = pregnant ? ['walk', ...middle.map((id, index) => useChair && index === 2 ? chairMove : id), 'breathing'] : ['breathing'];
  const toggleChair = () => ctx.commit(draft => {
    const saved = draft.records.find(item => item.kind === 'prenatal-exercise' && item.routineId === chairOptionId && item.date === selected);
    if (saved) saved.seatedOnly = !useChair;
    else draft.records.push({ id: uid(), kind: 'prenatal-exercise', routineId: chairOptionId, date: selected, seatedOnly: !useChair });
  });
  const active = plan.includes(activeMovement) ? activeMovement : plan[0];
  const total = pregnant ? paceFor(ctx.state.records, selected) : exercises.breathing.minutes;
  const duration = id => exercises[id].minutes + (id === 'walk' ? total - standardMinutes : 0);
  const next = plan[plan.indexOf(active) + 1];
  const done = plan.filter(id => isDone(ctx.state.records, id, selected)).length;
  const day = input('exerciseDate', 'date', selected, { 'aria-label': 'Exercise date' });
  day.addEventListener('change', () => pick(day.value));
  target.append(
    card('Daily prenatal exercise',
      el('div', { class: 'toolbar date-controls' },
        button('‹', () => pick(shiftDay(selected, -7)), { 'aria-label': 'Previous exercise week' }),
        day,
        button('›', () => pick(shiftDay(selected, 7)), { 'aria-label': 'Next exercise week' }),
        button('Today', () => pick(today))),
      el('div', { class: 'segmented exercise-days', 'aria-label': 'Exercise days' },
        Array.from({ length: 7 }, (_, i) => {
          const current = shiftDay(monday, i);
          return button(formatDate(current, { weekday: 'short' }), () => pick(current), {
            class: current === selected ? 'active' : '', 'aria-pressed': current === selected, 'aria-label': formatDate(current),
          });
        })),
      el('p', { class: 'muted' }, pregnant && details && details.days >= 0 ? `For ${formatDate(selected)} · Week ${details.week} · Trimester ${trimester}` : `For ${formatDate(selected)}`),
      pregnant
        ? el('div', { class: 'stack' },
          el('div', { class: 'actions' }, el('span', { class: 'pill' }, `5 movements · ${total} min including rests`),
            el('span', { class: 'pill' }, `${done} of 5 done`)),
          el('p', { class: 'muted' }, 'Choose only movements your maternity team has cleared. Time blocks are optional and include rests. Stop if you feel uncomfortable or unwell.'),
          el('p', { class: 'muted' }, 'Stop and contact your maternity team if you have bleeding, leaking fluid, dizziness, chest pain, or painful contractions. ',
            el('a', { href: warningSigns, target: '_blank', rel: 'noopener noreferrer' }, 'More safety guidance')),
          paceControls(ctx, today),
          button(useChair ? 'Show original movement' : 'Use a chair alternative', toggleChair),
          el('div', { class: 'actions', role: 'group', 'aria-label': 'Choose a movement' },
            plan.map((id, i) => button(`${i + 1}. ${exercises[id].name}${isDone(ctx.state.records, id, selected) ? ' ✓' : ''}`,
              () => pickMovement(id), { class: id === active ? 'primary' : '', 'aria-pressed': id === active }))))
        : el('p', { class: 'muted' }, 'Ask your care team which activities fit your recovery. The optional seated breathing exercise is shown below.')),
    exerciseCard(ctx, active, selected, duration(active), next ? () => pickMovement(next) : null));
}
