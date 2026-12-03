import { button, card, dateKey, el, field, formatDate, input, select, uid } from './ui.js';
import { dateOrdinal, gestation } from './model.js';
import { shiftDay, trimesterFor } from './learn.js';

const general = 'https://www.nhs.uk/pregnancy/keeping-well/exercise/';
const breathing = 'https://www.nhs.uk/mental-health/self-help/guides-tools-and-activities/breathing-exercises-for-stress/';
const pelvis = 'https://www.cuh.nhs.uk/patient-information/pelvic-girdle-pain-pgp-in-pregnancy/';
const physio = 'https://www.southtees.nhs.uk/resources/pelvic-tilt-in-sitting/';

const exercises = {
  walk: {
    name: 'Easy walk', icon: '🚶', minutes: 5, photo: 'exercise-walk.png',
    steps: ['Choose a flat route and comfortable shoes.', 'Walk at a pace where you can keep talking.', 'Slow down or stop when you need a break.'],
    href: general, link: 'NHS pregnancy walking guidance',
  },
  breathing: {
    name: 'Seated relaxed breathing', icon: '🌿', minutes: 2, photo: 'exercise-breathing.png',
    steps: ['Sit with your back supported and your feet on the floor.', 'Let the breath move gently in through your nose.', 'Breathe out comfortably and keep a natural rhythm.'],
    href: breathing, link: 'NHS breathing guide',
  },
  seated: {
    name: 'Seated pelvic tilt', icon: '🪑', minutes: 2, photo: 'exercise-seated.png',
    steps: ['Sit on a firm chair with both feet flat.', 'Gently roll your pelvis back to tuck your tailbone.', 'Return to your starting position. Use a comfortable range.'],
    href: physio, link: 'NHS step photos and video',
  },
  cat: {
    name: 'Hands-and-knees back movement', icon: '🌷', minutes: 2, photo: 'exercise-cat.png',
    steps: ['Start with hands under shoulders and knees under hips.', 'Gently round your back while keeping your breathing easy.', 'Return to a neutral position. Use a mat or cushion if comfortable.'],
    href: pelvis + '#cat-arch', link: 'NHS cat-arch illustration',
  },
};
const weeks = [
  ['walk', 'breathing', 'seated', 'walk', 'breathing', 'seated', 'breathing'],
  ['walk', 'seated', 'cat', 'walk', 'breathing', 'cat', 'seated'],
  ['seated', 'walk', 'breathing', 'seated', 'breathing', 'walk', 'seated'],
];

let exerciseDate;
let homeReference;
const timers = new Map();

function timerControls(ctx, key, exercise) {
  const timer = timers.get(key) || { left: exercise.minutes * 60_000, endsAt: null, minutes: exercise.minutes };
  timers.set(key, timer);
  const clock = el('output', { class: 'exercise-clock', 'aria-label': 'Time remaining' });
  const pace = select('timerLength', ['1', '2', '3', '5', '10'], String(timer.minutes), { 'aria-label': 'Timer length in minutes' });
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
  ctx.whileVisible(() => window.clearInterval(tick));
  return el('div', { class: 'exercise-controls' }, clock, field('Timer minutes', pace),
    el('div', { class: 'actions' }, toggle, button('Reset', reset)));
}

function exerciseCard(ctx, id, day) {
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
  return card(exercise.name,
    el('figure', { class: 'exercise-figure' },
      el('img', { src: `./${exercise.photo}`, alt: `${exercise.name} position guide`, width: 680, height: 300 }),
      el('figcaption', {}, el('a', { href: exercise.href, target: '_blank', rel: 'noopener noreferrer' }, exercise.link))),
    el('ol', { class: 'exercise-steps' }, exercise.steps.map(description => el('li', {}, description))),
    timerControls(ctx, `${day}:${id}`, exercise),
    el('div', { class: 'exercise-note' }, field('Exercise note', notes),
      el('div', { class: 'actions' }, button('Save note', () => save(!!record?.done)),
        button(record?.done ? '✓ Done' : 'Mark done', () => save(!record?.done), { 'aria-pressed': !!record?.done }))));
}

export function renderPrenatalExercise(ctx, referenceDate) {
  if (referenceDate !== homeReference) {
    exerciseDate = referenceDate;
    homeReference = referenceDate;
  }
  const selected = exerciseDate || dateKey();
  const pick = day => {
    if (dateOrdinal(day) === null) return;
    exerciseDate = day;
    ctx.rerender();
    document.querySelector('.exercise-days [aria-pressed=true]')?.focus();
  };
  const local = new Date(`${selected}T12:00:00`);
  const mondayIndex = (local.getDay() + 6) % 7;
  const monday = shiftDay(selected, -mondayIndex);
  const details = gestation(ctx.state.profile, selected);
  const pregnant = ctx.state.profile.stage === 'pregnancy';
  const trimester = details && details.days >= 0 && pregnant ? trimesterFor(details.week) : 1;
  const plan = weeks[trimester - 1][mondayIndex];
  const day = input('exerciseDate', 'date', selected);
  day.addEventListener('change', () => pick(day.value));
  ctx.root.append(
    card('Daily prenatal exercise',
      el('div', { class: 'toolbar date-controls' },
        button('‹', () => pick(shiftDay(selected, -7)), { 'aria-label': 'Previous exercise week' }),
        day,
        button('›', () => pick(shiftDay(selected, 7)), { 'aria-label': 'Next exercise week' }),
        button('Today', () => pick(dateKey()))),
      el('div', { class: 'segmented exercise-days', 'aria-label': 'Exercise days' },
        Array.from({ length: 7 }, (_, i) => {
          const current = shiftDay(monday, i);
          return button(formatDate(current, { weekday: 'short' }), () => pick(current), {
            class: current === selected ? 'active' : '', 'aria-pressed': current === selected, 'aria-label': formatDate(current),
          });
        })),
      el('p', { class: 'muted' }, pregnant && details && details.days >= 0 ? `For ${formatDate(selected)} · Week ${details.week} · Trimester ${trimester}` : `For ${formatDate(selected)}`),
      el('p', { class: 'muted' }, pregnant ? 'Choose movements your maternity team has cleared for you. Stop if you feel uncomfortable or unwell.' :
        'Ask your care team which activity fits your recovery. The optional seated breathing exercise is shown below.')),
    exerciseCard(ctx, pregnant ? plan : 'breathing', selected));
}
