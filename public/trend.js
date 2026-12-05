import { dateOrdinal } from './model.js';
import { card, dateKey, el, formatDate, select } from './ui.js';

const dayMs = 86_400_000;
const shortDate = { month: 'short', day: 'numeric' };
const formats = new Intl.NumberFormat(undefined, { maximumFractionDigits: 3 });
const axisFormat = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2, notation: 'compact' });
const rangeOptions = [['7', 'Last 7 days'], ['30', 'Last 30 days'], ['90', 'Last 90 days'], ['all', 'All dates']];
const selections = new Map();
const toDate = ordinal => new Date(ordinal * dayMs).toISOString().slice(0, 10);

function svg(tag, attrs, value) {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [key, property] of Object.entries(attrs)) node.setAttribute(key, property);
  if (value !== undefined) node.textContent = value;
  return node;
}

function collect(series, categorical) {
  const days = new Map();
  series.forEach(({ values }, index) => {
    for (const [date, value] of values) {
      const day = dateOrdinal(date);
      const valid = categorical ? typeof value === 'string' && value.trim() : Number.isFinite(value) && value >= 0;
      if (day === null || !valid) continue;
      if (!days.has(day)) days.set(day, Array(series.length).fill(null));
      days.get(day)[index] = value;
    }
  });
  return [...days].sort((a, b) => a[0] - b[0]);
}

function scaleOf(values, fitted) {
  const high = values.reduce((max, value) => Math.max(max, value), 0);
  if (!high) return { low: 0, high: 1, steps: 1 };
  const low = fitted ? values.reduce((min, value) => Math.min(min, value), high) : 0;
  const padding = fitted ? Math.max((high - low) * 0.12, high * 0.012, 0.005) : 0;
  const bottom = Math.max(0, low - padding);
  const top = high + padding;
  if (fitted) return { low: bottom, high: Number.isFinite(top) ? top : high, steps: 4 };
  const perStep = high / 4;
  const power = 10 ** (Math.floor(Math.log10(perStep)) || 0);
  if (!power || !Number.isFinite(power)) return { low: 0, high, steps: 4 };
  const multiples = [1, 2, 2.5, 5, 10];
  const factor = multiples.find(value => perStep / power <= value) || 10;
  const step = Math.max(values.every(Number.isInteger) ? 1 : 0, factor * power);
  const steps = Math.ceil(high / step);
  const ceiling = steps * step;
  if (!steps || !Number.isFinite(ceiling)) return { low: 0, high, steps: 4 };
  return { low: 0, high: ceiling, steps };
}

function chart(rows, options, first, last) {
  const { title, label, unit, series, connectRecorded, fitted, categories } = options;
  const allValues = rows.flatMap(([, values]) => values.filter(value => value !== null));
  const recorded = categories ? new Set(allValues) : null;
  const levels = categories ? [...new Set([...categories, ...recorded])].filter(value => recorded.has(value)) : null;
  const positions = levels ? new Map(levels.map((value, index) => [value, levels.length - index - 1])) : null;
  const { low, high, steps } = levels ? { low: -0.5, high: levels.length - 0.5 } : scaleOf(allValues, fitted);
  const left = levels ? 100 : 44, right = 343, top = 14, bottom = Math.max(141, top + (levels?.length ?? 0) * 17);
  const x = day => first === last ? (left + right) / 2 : left + (day - first) / (last - first) * (right - left);
  const y = value => bottom - ((positions ? positions.get(value) : value) - low) / (high - low) * (bottom - top);
  const drawing = svg('svg', { viewBox: `0 0 360 ${bottom + 31}`, class: 'tracker-trend-plot', role: 'img',
    'aria-label': `${title}${label ? `, ${label}` : ''}${unit ? ` in ${unit}` : ''}. Recorded values are listed below.` });
  const ticks = levels ?? Array.from({ length: steps + 1 }, (_, index) => low + (high - low) * (index / steps));
  for (const tick of ticks) {
    const height = y(tick);
    const label = levels ? tick : axisFormat.format(tick);
    const shortLabel = levels && label.length > 13 ? `${label.slice(0, 12)}…` : label;
    const text = svg('text', { x: left - 7, y: height + 4, 'text-anchor': 'end' }, shortLabel);
    if (shortLabel !== label) text.append(svg('title', {}, label));
    drawing.append(svg('line', { x1: left, x2: right, y1: height, y2: height, class: 'tracker-trend-grid' }), text);
  }
  const span = last - first;
  const labels = first === last ? [first] : span < 5 ? [first, last] : [first, first + Math.round(span / 3), first + Math.round(span * 2 / 3), last];
  labels.forEach(day => drawing.append(svg('text', { x: x(day), y: bottom + 21,
    'text-anchor': first === last ? 'middle' : day === first ? 'start' : day === last ? 'end' : 'middle' }, formatDate(toDate(day), shortDate))));

  series.forEach((_, index) => {
    const className = `tracker-trend-series tracker-trend-series-${index % 4}`;
    let previousDay = null;
    const segments = [];
    const dots = [];
    const drawDots = Boolean(levels) || rows.length < 150;
    for (const [day, values] of rows) {
      const value = values[index];
      if (value === null) continue;
      const start = previousDay === null || (!connectRecorded && day !== previousDay + 1);
      const point = [x(day).toFixed(2), y(value).toFixed(2)];
      if (!levels) segments.push(`${start ? 'M' : 'L'}${point.join(',')}`);
      if (drawDots || start) dots.push(point);
      previousDay = day;
    }
    if (segments.length) drawing.append(svg('path', { d: segments.join(' '), class: `${className} tracker-trend-line`, fill: 'none' }));
    for (const [cx, cy] of dots) drawing.append(svg('circle', { cx, cy, r: drawDots ? 3.25 : 1.5, class: `${className} tracker-trend-dot` }));
  });
  return drawing;
}

function valuesTable(rows, series, unit) {
  const data = el('details', { class: 'tracker-trend-data' }, el('summary', {}, `Recorded values (${rows.length} ${rows.length === 1 ? 'day' : 'days'})`));
  data.addEventListener('toggle', () => {
    if (!data.open || data.children.length > 1) return;
    const visible = rows.slice(-120).reverse();
    data.append(el('p', { class: 'muted' }, `${rows.length > 120 ? 'Showing the latest 120 dates in this range. ' : ''}A dash means no value was recorded.`),
      el('table', { class: 'tracker-weight-table tracker-trend-table' },
        el('thead', {}, el('tr', {}, el('th', { scope: 'col' }, 'Date'),
          series.map(({ label }) => el('th', { scope: 'col' }, label, unit ? el('small', {}, unit) : null)))),
        el('tbody', {}, visible.map(([day, values]) => el('tr', {},
          el('th', { scope: 'row' }, el('time', { datetime: toDate(day) }, formatDate(toDate(day)))),
          values.map(value => el('td', {}, typeof value === 'number' ? formats.format(value) : value ?? '—')))))));
  });
  return data;
}

export function dailyTrend({ title, series, unit = '', hint, through = dateKey(), range, connectRecorded = false, fitted = false, views }) {
  const modes = (views || [{ series, unit, connectRecorded, fitted }])
    .map(view => ({ ...view, rows: collect(view.series, Boolean(view.categories)) }));
  const latest = dateOrdinal(through) ?? dateOrdinal(dateKey());
  const rendered = el('div', { class: 'stack compact', 'aria-live': 'polite' });
  if (modes.every(mode => !mode.rows.length)) {
    return card(title, hint ? el('p', { class: 'muted' }, hint) : null, el('p', { class: 'muted' }, 'Log an entry to see this graph.'));
  }
  const remembered = selections.get(title);
  const recentMeasure = modes.findIndex(mode => mode.rows.some(([day]) => day >= latest - 29 && day <= latest));
  const defaultRange = range || (recentMeasure >= 0 ? '30' : 'all');
  const firstMeasure = String(defaultRange === '30' && recentMeasure >= 0 ? recentMeasure : modes.findIndex(mode => mode.rows.length));
  const viewPicker = modes.length > 1 ? select('chartMeasure', modes.map((view, index) => [String(index), view.label]), remembered?.view || firstMeasure) : null;
  const rangePicker = select('chartRange', rangeOptions, remembered?.range || defaultRange);
  function draw() {
    const view = modes[Number(viewPicker?.value || 0)];
    const selectedRange = rangePicker.value;
    selections.set(title, { view: viewPicker?.value, range: selectedRange });
    const first = selectedRange === 'all' ? view.rows[0]?.[0] : latest - Number(selectedRange) + 1;
    const last = selectedRange === 'all' ? view.rows.at(-1)?.[0] : latest;
    const rows = view.rows.filter(([day]) => day >= first && day <= last);
    if (!rows.length) {
      rendered.replaceChildren(el('p', { class: 'muted' }, 'No logged values in this range.'));
      return;
    }
    rendered.replaceChildren(chart(rows, { title, ...view }, first, last),
      el('ul', { class: 'tracker-trend-legend' }, view.series.map(({ label }, index) =>
        el('li', {}, el('span', { class: `tracker-trend-series tracker-trend-series-${index % 4}`, 'aria-hidden': 'true' }), label, view.unit ? ` (${view.unit})` : ''))),
      valuesTable(rows, view.series, view.unit));
  }
  rangePicker.addEventListener('change', draw);
  viewPicker?.addEventListener('change', draw);
  draw();
  return card(title, hint ? el('p', { class: 'muted' }, hint) : null,
    el('div', { class: 'tracker-trend-controls' },
      viewPicker ? el('label', { class: 'field' }, el('span', { class: 'field-label' }, 'Measure'), viewPicker) : null,
      el('label', { class: 'field' }, el('span', { class: 'field-label' }, 'Date range'), rangePicker)), rendered);
}
