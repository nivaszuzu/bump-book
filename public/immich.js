import { button, card, el, field, formatDate, input, select } from './ui.js';

const maxAttachments = 8;
const settingsPath = '/api/immich/settings';
const mediaTypes = [['', 'All media'], ['IMAGE', 'Photos'], ['VIDEO', 'Videos']];

function mediaUrl(asset, mode) {
  const url = new URL('./api/immich/media', import.meta.url);
  url.search = new URLSearchParams({ id: asset.id, mode });
  return url.href;
}

function thumbnail(asset) {
  const placeholder = el('span', { class: 'immich-thumbnail-placeholder', hidden: true }, asset.type === 'VIDEO' ? 'Video' : 'Photo');
  const picture = el('img', { src: mediaUrl(asset, 'thumbnail'), alt: '', loading: 'lazy', decoding: 'async', onError: event => {
    event.currentTarget.hidden = true;
    placeholder.hidden = false;
  } });
  return el('span', { class: 'immich-thumbnail' }, picture, placeholder);
}

export function renderImmichSettings({ request }) {
  const status = el('p', { class: 'muted', role: 'status' }, 'Checking Immich connection…');
  const address = input('immichUrl', 'url', '', { required: true, placeholder: 'http://192.168.0.169:2283', maxlength: 2048 });
  const key = input('immichKey', 'password', '', { autocomplete: 'off', maxlength: 4096 });
  const save = el('button', { class: 'primary', type: 'submit', disabled: true }, 'Connect Immich');
  const disconnect = button('Disconnect', async () => {
    if (!window.confirm('Disconnect Immich? Attached photos and videos will be unavailable until you reconnect.')) return;
    await update({ action: 'disconnect' });
  }, { hidden: true });
  const form = el('form', { class: 'stack', onSubmit: event => {
    event.preventDefault();
    void update({ action: 'save', url: address.value.trim(), apiKey: key.value.trim() });
  } },
  el('div', { class: 'form-grid' }, field('Immich server URL', address), field('Immich API key', key, 'Create a key in Immich with asset.read and asset.view permissions.')),
  el('div', { class: 'actions' }, save, disconnect));

  function display(config) {
    address.value = config.url;
    key.value = '';
    key.required = !config.configured;
    key.placeholder = config.configured ? 'Enter a new key to replace it' : '';
    save.textContent = config.configured ? 'Save and test connection' : 'Connect Immich';
    disconnect.hidden = !config.configured;
    status.textContent = config.configured ? 'Immich is connected.' : 'Immich is disconnected.';
  }

  async function update(body) {
    save.disabled = true;
    disconnect.disabled = true;
    address.disabled = true;
    key.disabled = true;
    status.textContent = body.action === 'save' ? 'Checking the Immich connection…' : 'Disconnecting Immich…';
    try {
      display(await request(settingsPath, { method: 'PUT', body }));
    } catch (error) {
      status.textContent = error.message;
    } finally {
      save.disabled = false;
      disconnect.disabled = false;
      address.disabled = false;
      key.disabled = false;
    }
  }

  void request(settingsPath).then(config => {
    display(config);
    save.disabled = false;
  }).catch(error => { status.textContent = error.message; });
  return card('Immich photos and videos',
    el('p', { class: 'muted' }, 'Pick photos and videos for your journal from your Immich timeline. Attachments stay in Immich and load for anyone signed into your Bump Book journal.'),
    status, form);
}

function openTimeline(request, current, onChoose, onClose) {
  const selection = new Map(current.map(asset => [asset.id, asset]));
  const sections = new Map();
  const rendered = new Set();
  let filters = new URLSearchParams();
  let nextPage = 1;
  let busy = false;
  let available = false;
  const results = el('div', { class: 'immich-results stack' });
  const status = el('p', { class: 'muted', role: 'status' }, 'Opening Immich…');
  const from = input('immichFrom', 'date');
  const to = input('immichTo', 'date');
  const type = select('immichType', mediaTypes);
  const apply = button('Filter', () => load(true), { disabled: true });
  const more = button('Load older items', () => load(false), { hidden: true });
  const count = el('span', { class: 'muted', 'aria-live': 'polite' });
  const done = button('Use selected', () => { onChoose([...selection.values()]); dialog.close(); }, { class: 'primary' });
  const dialog = el('dialog', { class: 'immich-dialog', 'aria-label': 'Immich timeline' },
    el('div', { class: 'immich-dialog-content stack' },
      el('div', { class: 'immich-dialog-header' }, el('h2', {}, 'Immich timeline'), button('Cancel', () => dialog.close())),
      el('div', { class: 'immich-filters' }, field('From', from), field('Through', to), field('Media type', type), apply),
      status, results, more),
    el('div', { class: 'immich-dialog-actions' }, count, done));
  const refreshCount = () => { count.textContent = `${selection.size} of ${maxAttachments} selected`; };

  function renderAsset(asset) {
    if (rendered.has(asset.id)) return;
    rendered.add(asset.id);
    if (!sections.has(asset.date)) {
      const heading = asset.date ? formatDate(asset.date) : 'Date unavailable';
      const grid = el('div', { class: 'immich-grid' });
      const group = el('section', { class: 'immich-date-group stack' }, el('h3', {}, heading), grid);
      const next = [...sections.keys()].filter(date => date < asset.date).sort().at(-1);
      results.insertBefore(group, sections.get(next)?.group || null);
      sections.set(asset.date, { group, grid });
    }
    const category = asset.type === 'VIDEO' ? 'Video' : 'Photo';
    const tile = button(null, () => {
      if (selection.has(asset.id)) selection.delete(asset.id);
      else if (selection.size < maxAttachments) selection.set(asset.id, asset);
      else {
        status.textContent = `Select up to ${maxAttachments} items. Tap one again to remove it from your selection.`;
        return;
      }
      tile.setAttribute('aria-pressed', String(selection.has(asset.id)));
      refreshCount();
    }, { class: 'immich-tile', 'aria-pressed': String(selection.has(asset.id)), 'aria-label': `${category}, ${asset.name}` });
    tile.append(thumbnail(asset), el('span', { class: 'immich-tile-label' },
      el('strong', {}, category), el('span', { class: 'immich-file-title' }, asset.name)));
    sections.get(asset.date).grid.append(tile);
  }

  async function load(reset) {
    if (busy || !available || (!reset && nextPage === null)) return;
    if (reset) {
      if (from.value && to.value && from.value > to.value) {
        status.textContent = 'Choose an end date on or after the start date.';
        return;
      }
      nextPage = 1;
      filters = new URLSearchParams({ from: from.value, to: to.value, type: type.value });
      sections.clear();
      rendered.clear();
      results.replaceChildren();
    }
    busy = true;
    apply.disabled = true;
    more.disabled = true;
    [from, to, type].forEach(control => { control.disabled = true; });
    status.textContent = 'Loading photos and videos…';
    try {
      filters.set('page', nextPage);
      const page = await request(`/api/immich/timeline?${filters}`);
      if (!dialog.open) return;
      page.assets.forEach(renderAsset);
      nextPage = page.nextPage;
      status.textContent = rendered.size ? '' : (nextPage ? 'No items on this page. Load older items to keep looking.' : 'No media found in this date range.');
      more.hidden = nextPage === null;
      more.textContent = 'Load older items';
    } catch (error) {
      status.textContent = error.message;
      more.hidden = nextPage === null;
      more.textContent = 'Retry loading items';
    } finally {
      busy = false;
      apply.disabled = false;
      more.disabled = false;
      [from, to, type].forEach(control => { control.disabled = false; });
    }
  }

  [from, to].forEach(control => control.addEventListener('keydown', event => {
    if (event.key === 'Enter') { event.preventDefault(); void load(true); }
  }));
  dialog.addEventListener('close', () => { dialog.remove(); onClose(); }, { once: true });
  document.body.append(dialog);
  dialog.showModal();
  refreshCount();
  void request(settingsPath).then(config => {
    if (!dialog.open) return;
    available = config.configured;
    if (available) return load(true);
    status.textContent = 'Connect Immich in Settings to browse your timeline.';
  }).catch(error => { status.textContent = error.message; });
}

export function immichPicker(request, initial = []) {
  let assets = [...initial];
  const list = el('div', { class: 'immich-selected stack' });
  const open = request ? button('Choose from Immich', () => {
    open.disabled = true;
    openTimeline(request, assets, picks => { assets = picks; render(); }, () => { open.disabled = false; open.focus(); });
  }) : null;
  const control = el('div', { class: 'immich-picker stack' }, open && el('div', { class: 'actions' }, open), list);

  function render() {
    list.replaceChildren(...assets.map(asset => el('div', { class: 'immich-selected-item' },
      thumbnail(asset), el('span', {}, asset.name), button('Remove', () => {
        assets = assets.filter(item => item.id !== asset.id);
        render();
      }, { 'aria-label': `Remove ${asset.name}` }))));
  }

  render();
  return { control, get assets() { return assets; } };
}

export function immichAttachments(assets = [], { printing = false } = {}) {
  return assets.map(asset => {
    const video = asset.type === 'VIDEO';
    if (printing && video) return el('p', { class: 'book-date' }, `Video in Bump Book · ${asset.name}`);
    const fallback = el('p', { class: 'muted', hidden: true }, `Immich ${video ? 'video' : 'photo'} unavailable · ${asset.name}`);
    const props = {
      class: 'memory-photo', src: mediaUrl(asset, video ? 'video' : 'preview'),
      onError: event => { event.currentTarget.hidden = true; fallback.hidden = false; },
    };
    const attachment = video ? el('video', { ...props, controls: true, playsinline: true, preload: 'none',
      'aria-label': asset.name, poster: mediaUrl(asset, 'thumbnail') }) :
      el('img', { ...props, alt: asset.name, loading: printing ? 'eager' : 'lazy', 'data-immich-photo': '' });
    return el('figure', { class: 'immich-attachment' }, attachment, fallback);
  });
}
