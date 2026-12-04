import { button, card, el, field, input, select } from './ui.js';

const maxSteps = 16;
const maxSeconds = 3600;
const defaultRest = 15;
const scopes = [['daily', 'Daily routine'], ['single', 'Single exercise'], ['custom', 'Custom schedule']];
const clamp = (value, min, max, fallback) => Number.isFinite(Number(value)) && value !== ''
  ? Math.max(min, Math.min(max, Math.round(Number(value)))) : fallback;

function clockLabel(seconds) {
  return `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
}

export function newWorkout() {
  return { open: false, mode: 'daily', single: {}, custom: null, rest: defaultRest, customRest: false, autoNext: false, sound: true, run: null };
}

function soundPlayer() {
  let context;
  let working = true;
  const signals = { tick: [520], start: [680, 880], ready: [790, 630], finish: [590, 760, 960] };

  function play(signal) {
    if (!working || context?.state !== 'running') return;
    const moment = context.currentTime;
    signals[signal].forEach((frequency, index) => {
      const at = moment + index * 0.11;
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      oscillator.frequency.value = frequency;
      gain.gain.setValueAtTime(0.001, at);
      gain.gain.exponentialRampToValueAtTime(0.09, at + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, at + 0.095);
      oscillator.connect(gain);
      gain.connect(context.destination);
      oscillator.start(at);
      oscillator.stop(at + 0.10);
      oscillator.onended = () => { oscillator.disconnect(); gain.disconnect(); };
    });
  }

  return {
    play,
    async enable() {
      try {
        const Audio = window.AudioContext || window.webkitAudioContext;
        if (!Audio) return false;
        context ||= new Audio();
        if (context.state !== 'running') await context.resume();
        return working && context.state === 'running';
      } catch { return false; }
    },
    close() { working = false; context?.close().catch(() => {}); },
  };
}

export function renderWorkout(ctx, model, { routine, options, saveCompleted }) {
  const library = new Map(options.map(entry => [entry.id, entry]));
  const first = options[0];
  const audio = soundPlayer();
  const summary = el('summary', {}, 'Workout timer');
  const content = el('div', { class: 'stack' });
  const details = el('details', { class: 'stack', open: model.open }, summary, content);
  const panel = card('', details, ctx.timerTools?.('Workout'));
  const announce = el('p', { class: 'muted', role: 'status' });
  let redraw = () => {};
  let lastSecond;
  let alive = true;
  const shared = ctx.linkTimer?.('workout', 'Workout session', () => {
    if (!model.run || model.run.phase === 'done') return;
    setPhase('done', 0);
    announce.textContent = 'Workout stopped from another device.';
    render();
  }, ctx.whileVisible);

  function setPhase(phase, left, running = false) {
    const run = model.run;
    run.phase = phase;
    run.left = left;
    run.deadline = running ? performance.now() + left : null;
    lastSecond = Math.ceil(left / 1000);
  }

  function cue(signal, unlock = false) {
    if (!model.sound || document.hidden) return;
    if (!unlock) return audio.play(signal);
    audio.enable().then(ready => {
      if (!alive || document.hidden || !model.sound || !ready) return;
      audio.play(signal);
    });
  }

  function beginMovement(unlock = false) {
    const appointment = model.run.steps[model.run.index];
    setPhase('exercise', appointment.seconds * 1000, true);
    shared?.control('resume');
    announce.textContent = `Start ${appointment.label}.`;
    cue('start', unlock);
    redraw();
  }

  function ready() {
    setPhase('ready', 0);
    shared?.control('pause');
    announce.textContent = 'Ready for the next movement. Start when you feel ready.';
    cue('ready');
    redraw();
  }

  function next(completed) {
    const run = model.run;
    const movement = run.steps[run.index];
    if (completed) run.completed.push(movement);
    if (++run.index >= run.steps.length) {
      setPhase('done', 0);
      shared?.control('stop');
      announce.textContent = 'Workout finished.';
      cue('finish');
      render();
    } else if (run.rest) {
      setPhase('rest', run.rest * 1000, true);
      announce.textContent = `Rest. Next is ${run.steps[run.index].label}.`;
      cue('ready');
      redraw();
    } else if (run.autoNext) beginMovement();
    else ready();
  }

  function pause(hidden = false) {
    const run = model.run;
    if (!run || run.deadline === null) return;
    run.left = Math.max(0, run.deadline - performance.now());
    run.deadline = null;
    shared?.control('pause');
    announce.textContent = hidden ? 'Workout paused when you left the timer. Tap Resume when ready.' : 'Workout paused.';
    redraw();
  }

  function tick() {
    const run = model.run;
    if (!run || run.deadline === null) return;
    if (document.hidden) { pause(true); return; }
    const milliseconds = Math.max(0, run.deadline - performance.now());
    const seconds = Math.ceil(milliseconds / 1000);
    if (!seconds) {
      if (run.phase === 'exercise') next(true);
      else if (run.autoNext) beginMovement();
      else ready();
      return;
    }
    if (seconds === lastSecond) return;
    lastSecond = seconds;
    if (seconds <= 3) cue('tick');
    redraw();
  }

  function setSound(enabled) {
    model.sound = enabled;
    if (!enabled) return;
    audio.enable().then(ready => {
      if (!alive || !model.sound) return;
      if (ready) audio.play('start');
      else announce.textContent = 'Sound is unavailable in this browser. The on-screen countdown will still work.';
    });
  }

  function soundControls() {
    const control = input('workoutSound', 'checkbox', '', { checked: model.sound });
    control.addEventListener('change', () => setSound(control.checked));
    return el('div', { class: 'actions' }, el('label', {}, control, ' Sound cues'), button('Test sound', () => {
      control.checked = true;
      setSound(true);
    }));
  }

  function secondsInput(label, value, update) {
    const control = input(label, 'number', value, { min: 1, max: maxSeconds, required: true, inputmode: 'numeric' });
    control.addEventListener('input', () => update(control.value));
    return control;
  }

  function movementPicker(value, change) {
    const picker = select('workoutMovement', [...options.map(option => [option.id, option.label]), ['', 'My own exercise']], value);
    picker.addEventListener('change', () => change(picker.value));
    return picker;
  }

  function movementName(value, update) {
    const name = input('workoutName', 'text', value, { required: true, maxlength: 80, placeholder: 'Exercise name' });
    name.addEventListener('input', () => update(name.value));
    return name;
  }

  function normalize(step) {
    const known = library.get(step.id);
    const label = known?.label || (step.label || '').trim();
    const seconds = clamp(step.seconds, 1, maxSeconds, known?.seconds || 30);
    return { id: known?.id || '', label, seconds };
  }

  function plannedSteps(mode) {
    if (mode === 'daily') return routine.map((step, index) => ({ ...step,
      seconds: Math.max(1, step.seconds - (index === routine.length - 1 ? 0 : model.rest)) }));
    if (mode === 'single') return [normalize(model.single)];
    return model.custom.map(normalize);
  }

  function setup() {
    if (model.single.id === undefined || (model.single.id && !library.has(model.single.id))) {
      model.single = { id: first.id, seconds: first.seconds };
    }
    model.custom ??= plannedSteps('daily');
    const setupForm = el('form', { class: 'stack' });
    const mode = select('workoutMode', scopes, model.mode);
    const settings = el('div', { class: 'stack' });
    const rest = select('workoutRest', [['0', 'No timed rest'], ['15', '15 seconds'], ['30', '30 seconds'], ['60', '60 seconds']], String(model.rest));
    const auto = input('workoutAuto', 'checkbox', '', { checked: model.autoNext });
    const total = el('p', { class: 'muted' });
    const submission = el('button', { type: 'submit', class: 'primary' }, 'Start workout');
    const preview = () => {
      const steps = plannedSteps(model.mode);
      const seconds = steps.reduce((sum, step) => sum + step.seconds, 0) + Math.max(steps.length - 1, 0) * model.rest;
      submission.disabled = !steps.length;
      total.textContent = steps.length ? `${steps.length} ${steps.length === 1 ? 'movement' : 'movements'} · ${clockLabel(seconds)} including timed rests.` : 'Add an exercise to start the timer.';
    };
    const draw = () => {
      settings.replaceChildren();
      rest.disabled = model.mode === 'single' || (model.mode === 'daily' && routine.length < 2);
      auto.disabled = rest.disabled;
      if (model.mode === 'daily') {
        settings.append(el('ol', { class: 'exercise-steps' }, plannedSteps('daily').map(step => el('li', {}, `${step.label} · ${clockLabel(step.seconds)}`))));
      } else if (model.mode === 'single') {
        const step = model.single;
        settings.append(el('div', { class: 'form-grid' },
          field('Exercise', movementPicker(step.id, id => {
            model.single = { id, seconds: library.get(id)?.seconds || 30 };
            draw();
            settings.querySelector('select')?.focus();
          })),
          !step.id ? field('Custom exercise name', movementName(step.label, label => { step.label = label; })) : null,
          field('Seconds', secondsInput('singleSeconds', step.seconds, value => { step.seconds = value; preview(); }))));
      } else {
        const rows = model.custom.map((step, index) => {
          const changePosition = delta => {
            const [moved] = model.custom.splice(index, 1);
            model.custom.splice(index + delta, 0, moved);
            draw();
            settings.querySelectorAll('fieldset select')[index + delta]?.focus();
          };
          return el('fieldset', { class: 'record stack' }, el('legend', {}, `Movement ${index + 1}`),
            el('div', { class: 'form-grid' }, field('Exercise', movementPicker(step.id, id => {
              Object.assign(step, { id, seconds: library.get(id)?.seconds || 30, label: '' });
              draw();
              settings.querySelectorAll('fieldset select')[index]?.focus();
            })),
            !step.id ? field('Custom exercise name', movementName(step.label, label => { step.label = label; })) : null,
            field('Seconds', secondsInput(`seconds${index}`, step.seconds, value => { step.seconds = value; preview(); }))),
            el('div', { class: 'actions' },
              button('Move up', () => changePosition(-1), { disabled: index === 0, 'aria-label': `Move movement ${index + 1} up` }),
              button('Move down', () => changePosition(1), { disabled: index === model.custom.length - 1, 'aria-label': `Move movement ${index + 1} down` }),
              button('Remove', () => { model.custom.splice(index, 1); draw(); settings.querySelector('.workout-add')?.focus(); }, { 'aria-label': `Remove movement ${index + 1}` })));
        });
        settings.append(...rows, el('div', { class: 'actions' },
          button('Add exercise', () => {
            model.custom.push({ id: first.id, seconds: first.seconds });
            draw();
            settings.querySelectorAll('fieldset select')[model.custom.length - 1]?.focus();
          }, { class: 'workout-add', disabled: model.custom.length >= maxSteps }),
          button('Use today’s exercises', () => { model.custom = null; render(); })));
      }
      preview();
    };
    mode.addEventListener('change', () => { model.mode = mode.value; draw(); });
    rest.addEventListener('change', () => { model.rest = Number(rest.value); model.customRest = true; draw(); });
    auto.addEventListener('change', () => { model.autoNext = auto.checked; });
    setupForm.addEventListener('submit', event => {
      event.preventDefault();
      const steps = plannedSteps(model.mode);
      if (!steps.length || steps.some(step => !step.label)) return;
      model.run = { steps, rest: model.rest, autoNext: model.autoNext, index: 0, completed: [], saved: false };
      shared?.start();
      render();
      beginMovement(true);
      content.querySelector('h3')?.focus();
    });
    draw();
    setupForm.append(field('Workout type', mode), settings,
      el('div', { class: 'form-grid' }, field('Rest between movements', rest),
        el('label', {}, auto, ' Start the next movement automatically')),
      total, soundControls(), el('div', { class: 'actions' }, submission));
    return setupForm;
  }

  function runner() {
    const run = model.run;
    const title = el('h3', { tabindex: '-1' });
    const timer = el('output', { class: 'exercise-clock', 'aria-label': 'Workout time remaining', 'aria-live': 'off' });
    const stepLabel = el('p', { class: 'muted' });
    const resume = button('Pause', () => {
      if (run.phase === 'ready') return beginMovement(true);
      if (run.deadline !== null) return pause();
      run.deadline = performance.now() + run.left;
      shared?.control('resume');
      announce.textContent = 'Workout resumed.';
      cue('start', true);
      redraw();
    }, { class: 'primary' });
    const skip = button('Skip movement', () => {
      if (run.phase === 'rest') ready();
      else if (run.phase === 'ready' || run.phase === 'exercise') next(false);
    });
    const reset = button('Stop and reset', () => {
      shared?.control('stop');
      model.run = null;
      announce.textContent = 'Workout reset.';
      render();
      content.querySelector('select')?.focus();
    });
    const upNext = el('p', { class: 'muted' });
    redraw = () => {
      const step = run.steps[run.index];
      const active = run.phase === 'exercise';
      title.textContent = active && step ? step.label : run.phase === 'rest' ? 'Rest' : 'Get ready';
      stepLabel.textContent = `Movement ${Math.min(run.index + 1, run.steps.length)} of ${run.steps.length}`;
      timer.textContent = clockLabel(Math.ceil(Math.max(0, run.deadline == null ? run.left || 0 : run.deadline - performance.now()) / 1000));
      upNext.textContent = active ? (run.steps[run.index + 1] ? `Next: ${run.steps[run.index + 1].label}` : 'Last movement') : (step ? `Next: ${step.label}` : '');
      resume.textContent = run.phase === 'ready' ? 'Start next exercise' : run.deadline != null ? 'Pause' : 'Resume';
      skip.textContent = run.phase === 'rest' ? 'Skip rest' : 'Skip movement';
    };
    redraw();
    return el('div', { class: 'record stack' }, stepLabel, title, timer, upNext,
      el('div', { class: 'actions' }, resume, skip, reset), soundControls());
  }

  function completedPanel() {
    const run = model.run;
    const done = [...new Set(run.completed.map(step => step.id).filter(Boolean))];
    const save = button(run.saved ? 'Movements logged' : 'Log completed movements', async () => {
      save.disabled = true;
      run.saved = true;
      if (!await saveCompleted(done)) { run.saved = false; save.disabled = false; }
    }, { disabled: run.saved });
    return el('div', { class: 'record stack' }, el('h3', {}, 'Workout complete'),
      el('p', {}, `${run.completed.length} of ${run.steps.length} movements timed to completion.`),
      el('div', { class: 'actions' }, done.length ? save : null,
        button('New workout', () => { model.run = null; announce.textContent = ''; render(); })));
  }

  function render() {
    redraw = () => {};
    content.replaceChildren(
      el('p', { class: 'muted' }, 'Choose movements you and your care team are comfortable with. Use the clock as a guide and rest whenever you need to.'),
      model.run ? model.run.phase === 'done' ? completedPanel() : runner() : setup(), announce,
      el('p', { class: 'muted' }, 'Keep Bump Book open and your screen awake for sound cues. The workout pauses when you leave this timer.'));
  }

  function checkVisibility() { if (document.hidden) pause(true); }
  document.addEventListener('visibilitychange', checkVisibility);
  details.addEventListener('toggle', () => {
    model.open = details.open;
    if (!details.open) pause(true);
  });
  const ticker = window.setInterval(tick, 125);
  ctx.whileVisible(() => {
    pause(true);
    window.clearInterval(ticker);
    document.removeEventListener('visibilitychange', checkVisibility);
    alive = false;
    audio.close();
  });

  render();
  return { panel, open(id) {
    if (id && !model.run) {
      model.mode = 'single';
      model.single = { id, seconds: library.get(id)?.seconds || 30 };
      render();
    }
    model.open = true;
    details.open = true;
    summary.focus();
  } };
}
