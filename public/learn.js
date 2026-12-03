import { button, card, dateKey, el, formatDate, input } from './ui.js';
import { gestation } from './model.js';

export const WEEK_GUIDE = 'https://www.nhs.uk/best-start-in-life/pregnancy/week-by-week-guide-to-pregnancy/';
const dietGuide = 'https://www.nhs.uk/pregnancy/keeping-well/have-a-healthy-diet/';
const vitaminGuide = 'https://www.nhs.uk/pregnancy/keeping-well/pregnancy-vitamins-and-supplements/';
const indiaGuide = 'https://nhm.gov.in/images/pdf/programmes/maternal-health/guidelines/my_safe_motherhood_booklet_english.pdf#page=9';
const movementGuide = 'https://www.nhs.uk/pregnancy/keeping-well/your-babys-movements/';

const stages = [
  ['Poppy seed', '🌱', 'The embryo has just begun developing. The tissues that will grow into the placenta are starting to form.'],
  ['Sesame seed', '🌱', 'The early structures that will become the brain, spinal cord, and heart are taking shape.'],
  ['Pea', '🫛', 'The head is taking shape, and early buds mark where the arms and legs will develop.'],
  ['Grape', '🍇', 'The brain is growing quickly and the arm and leg buds are lengthening. Head-to-bottom length is typically around 10 mm.'],
  ['Raspberry', '🫐', 'The face is becoming more defined. Parts of the arms and legs, including early fingers and toes, continue to take shape.'],
  ['Strawberry', '🍓', 'Features of the face are easier to distinguish, and the arms and legs continue to develop.'],
  ['Apricot', '🍑', 'Fingers and toes are becoming clearer, and the small joints can begin to move.'],
  ['Fig', '🟣', 'The face is looking more distinct and tiny movements can happen before you can feel them.'],
  ['Plum', '🟣', 'The main organs have formed and will continue growing and maturing. A dating scan may happen around this part of pregnancy.'],
  ['Peach', '🍑', 'The baby’s body is catching up with the head in size, and the ovaries or testes are developing.'],
  ['Kiwi', '🥝', 'The neck is more defined, and the baby is starting to make small swallowing movements.'],
  ['Apple', '🍎', 'The limbs are lengthening and the skeleton is continuing to harden.'],
  ['Avocado', '🥑', 'Facial muscles can make small movements, and the ears are moving toward their final position.'],
  ['Pomegranate', '🔴', 'The baby is moving in the womb. You may still have several weeks to go before you can feel those movements.'],
  ['Bell pepper', '🫑', 'The ears and hearing are developing. Some people start feeling movements around this time.'],
  ['Mango', '🥭', 'Fine hair and a protective coating begin to cover the baby’s skin.'],
  ['Banana', '🍌', 'The baby is moving and growing. The mid-pregnancy scan checks development during this stage.'],
  ['Carrot', '🥕', 'Movements are becoming more coordinated, while the organs and nervous system continue to develop.'],
  ['Papaya', '🟠', 'The baby’s features are becoming more defined, and fine hair still covers much of the skin.'],
  ['Grapefruit', '🍊', 'The lungs are developing. The baby may respond to some sounds.'],
  ['Corn cob', '🌽', 'The lungs and brain continue developing. Movements may become more familiar as your pregnancy progresses.'],
  ['Cauliflower', '🥦', 'The baby is becoming more active, and short periods of activity and rest may feel more recognizable.'],
  ['Courgette', '🥒', 'The brain and senses are developing. The baby may respond to louder sounds.'],
  ['Lettuce', '🥬', 'The lungs and brain are still maturing, and the baby continues to put on weight.'],
  ['Aubergine', '🍆', 'The eyes are developing, and the baby continues to gain weight as the third trimester begins.'],
  ['Butternut squash', '🟠', 'Muscles, lungs, and the nervous system continue developing, and fat begins to build up beneath the skin.'],
  ['Cabbage', '🥬', 'The baby is filling out as fat increases. The brain and lungs still have growing to do.'],
  ['Coconut', '🥥', 'The senses and nervous system continue to mature while the baby grows.'],
  ['Jicama', '🟤', 'The baby is continuing to put on weight. The position can still change.'],
  ['Pineapple', '🍍', 'The baby’s bones are becoming firmer. The skull remains flexible for birth.'],
  ['Melon', '🍈', 'The lungs and nervous system continue maturing, and the baby keeps gaining weight.'],
  ['Honeydew melon', '🍈', 'The baby is filling out. Space is tighter, but their familiar movement pattern still matters.'],
  ['Romaine lettuce', '🥬', 'The baby may have turned head down. Your care team can check the position at an appointment.'],
  ['Swiss chard', '🥬', 'The baby keeps growing and may start moving lower into the pelvis.'],
  ['Leek', '🌱', 'The baby is close to birth and continues to develop and put on weight.'],
  ['Watermelon', '🍉', 'The baby is near the end of pregnancy. Regular movement remains important right up to birth.'],
  ['Small pumpkin', '🎃', 'You have reached the estimated due week. Your care team can explain your follow-up plan if the pregnancy continues.'],
  ['Pumpkin', '🎃', 'Your care team can explain the options for checks and timing of birth after the due date. Keep noticing your baby’s normal movements.'],
];

export function shiftDay(key, days) {
  const local = new Date(`${key}T12:00:00`);
  local.setDate(local.getDate() + days);
  return dateKey(local);
}

export function trimesterFor(week) {
  return week < 13 ? 1 : week < 28 ? 2 : 3;
}

export function weeklyGuide(week) {
  if (week < 4 || week > 41) return WEEK_GUIDE;
  const part = ['1st', '2nd', '3rd'][trimesterFor(week) - 1];
  return `${WEEK_GUIDE}${part}-trimester/week-${week}/`;
}

const nutrition = [
  ['Folate and meals you can manage', 'Folate helps early neural development. Include foods such as dal, chana, and leafy vegetables, and follow your care team’s supplement instructions. If nausea makes meals difficult, try smaller portions more often.'],
  ['Iron, protein, and calcium', 'Dal, beans, eggs, and other foods you normally eat can provide protein. Leafy greens or legumes with a vitamin C source can support iron intake, and pasteurised curd or calcium-fortified foods can help you get calcium.'],
  ['Regular meals, fibre, and fluids', 'Vary meals across whole grains, pulses, vegetables, fruit, and suitable protein sources. Include calcium-rich foods and drink water regularly. Choose portions and nutrient targets with your care team if you have specific dietary needs.'],
];

const health = [
  ['Early pregnancy care', 'Book or keep your antenatal visits. Your care team can confirm pregnancy dating and discuss your first checks, supplements, and any medicines you take.'],
  ['Mid-pregnancy care', 'Your care team can explain what is checked during the mid-pregnancy scan. As your baby’s movements become familiar, learn what is normal for your baby.'],
  ['Later pregnancy care', 'Keep regular antenatal appointments. Contact your maternity team promptly if movements slow down, stop, or change from the usual pattern.'],
];

const link = (title, href) => el('a', { href, target: '_blank', rel: 'noopener noreferrer' }, title);

export function renderPregnancyDate(profile, selected, change, go) {
  const today = dateKey();
  const details = gestation(profile, selected);
  const picker = input('growthDate', 'date', selected, { 'aria-label': 'Choose a growth date', 'data-growth-control': 'date' });
  picker.addEventListener('change', () => { if (picker.value) change(picker.value, 'date'); });
  const days = Array.from({ length: 7 }, (_, index) => shiftDay(selected, index - 3));
  const dateBar = card(null,
    el('div', { class: 'toolbar date-controls' },
      el('h2', {}, 'Growth by date'),
      button('‹', () => change(shiftDay(selected, -7), 'previous'), { 'aria-label': 'Previous week', 'data-growth-control': 'previous' }),
      picker,
      button('›', () => change(shiftDay(selected, 7), 'next'), { 'aria-label': 'Next week', 'data-growth-control': 'next' }),
      button('Today', () => change(today, 'today'), { 'data-growth-control': 'today' })),
    el('div', { class: 'growth-strip', 'aria-label': 'Dates around the selected day' }, days.map(day => button(
      el('span', {}, el('small', {}, day === today ? 'Today' : formatDate(day, { weekday: 'short' })), el('strong', {}, Number(day.slice(8)))),
      () => change(day, 'selected'), { class: `growth-day${day === selected ? ' active' : ''}`,
        'aria-pressed': day === selected, 'aria-label': formatDate(day), 'data-growth-control': day === selected ? 'selected' : undefined }))));

  if (!details) return el('div', { class: 'stack' }, dateBar,
    card('Set pregnancy dates', el('p', { class: 'muted' }, 'Add your estimated due date or last menstrual period to see development for each day.'),
      button('Set dates', () => go('settings'), { class: 'primary' })));
  if (details.days < 0) return el('div', { class: 'stack' }, dateBar,
    card('Before your pregnancy timeline', el('p', { class: 'muted' }, 'Choose a date on or after the start of your pregnancy timeline.'), button('Return to today', () => change(today, 'today'))));

  const { week, day, dueDate, remaining, days: elapsed } = details;
  const trimester = trimesterFor(week);
  const stage = stages[week - 4];
  const descriptor = stage?.[2] || (week < 4 ? 'Pregnancy is counted from the start of your last menstrual period. In these early weeks, conception and implantation may be taking place.' :
    'Your care team can advise on checks and next steps when your pregnancy continues beyond the estimated due date.');
  const [foodTitle, food] = nutrition[trimester - 1];
  const [healthTitle, healthText] = health[trimester - 1];
  const marker = el('div', { class: 'hero-medallion produce-medallion', 'aria-hidden': 'true' }, el('strong', {}, stage?.[1] || '♡'));
  const hero = el('section', { class: 'hero today-hero' },
    el('div', { class: 'stack hero-copy' },
      el('p', { class: 'eyebrow' }, `Trimester ${trimester} · 4-week month ${Math.min(10, Math.floor(week / 4) + 1)}`),
      el('h2', {}, `Week ${week}, day ${day}`),
      stage ? el('p', { class: 'produce-label' }, `About the size of a ${stage[0].toLowerCase()}`) : null,
      el('p', {}, `Estimated due ${formatDate(dueDate)}`),
      el('div', { class: 'progress-wrap' },
        el('progress', { max: 280, value: Math.min(280, elapsed), 'aria-label': 'Pregnancy progress' }),
        el('span', {}, remaining > 0 ? `${remaining} days to estimated due date` : remaining === 0 ? 'Estimated due date' : `${Math.abs(remaining)} days past estimated due date`))),
    marker);
  return el('div', { class: 'stack' }, dateBar, hero,
    el('div', { class: 'pregnancy-guide-grid' },
      card('Baby development', el('p', {}, descriptor), el('p', { class: 'muted' }, 'Growth and size comparisons are approximate.'), link('Read the NHS week guide', weeklyGuide(week))),
      card(foodTitle, el('p', {}, food), el('div', { class: 'actions source-links' }, link('Pregnancy diet', dietGuide), link('Supplements', vitaminGuide), link('India NHM guidance', indiaGuide))),
      card(healthTitle, el('p', {}, healthText), link(trimester >= 2 ? 'Baby movement guidance' : 'Antenatal care and week-by-week guidance', trimester >= 2 ? movementGuide : WEEK_GUIDE))));
}
