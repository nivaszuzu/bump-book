export function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props || {})) {
    if (value === undefined || value === null || key === 'value') continue;
    if (typeof value === 'function' && /^on/i.test(key)) {
      node.addEventListener(key.slice(2).toLowerCase(), value);
    } else if (key === 'class' || key === 'className') {
      node.className = value;
    } else if (key === 'style' && typeof value === 'object') {
      Object.assign(node.style, value);
    } else if (key === 'dataset') {
      Object.assign(node.dataset, value);
    } else if (key === 'htmlFor') {
      node.htmlFor = value;
    } else if (typeof value === 'boolean' && !key.startsWith('aria-')) {
      if (value) node.setAttribute(key, '');
    } else {
      node.setAttribute(key, String(value));
    }
  }
  for (const child of children.flat(Infinity)) {
    if (child !== undefined && child !== null && child !== false) {
      node.append(child instanceof Node ? child : String(child));
    }
  }
  if (props && 'value' in props && props.value !== undefined && props.value !== null) {
    node.value = props.value;
  }
  return node;
}

export function button(label, handler, props = {}) {
  return el('button', { type: 'button', onClick: handler, ...props }, label);
}

export function field(label, control, hint) {
  return el('label', { class: 'field' },
    el('span', { class: 'field-label' }, label),
    control,
    hint ? el('small', { class: 'muted' }, hint) : null);
}

export function input(name, type = 'text', value = '', props = {}) {
  return el('input', { name, type, value: type === 'file' ? '' : value, ...props });
}

export function textarea(name, value = '', props = {}) {
  return el('textarea', { name, value, rows: 3, ...props });
}

export function select(name, options, value = '', props = {}) {
  const choices = options.map(option => {
    const [id, label] = Array.isArray(option) ? option : [option, option];
    return el('option', { value: id }, label);
  });
  return el('select', { name, value, ...props }, choices);
}

export function card(title, ...children) {
  return el('section', { class: 'card stack' }, title ? el('h2', {}, title) : null, children);
}

export function empty(title, text) {
  return el('div', { class: 'empty stack' },
    el('strong', {}, title), text ? el('p', { class: 'muted' }, text) : null);
}

export function dateKey(date = new Date()) {
  const year = String(date.getFullYear()).padStart(4, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function uid() {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, value => value.toString(16).padStart(2, '0')).join('');
}

export function formatDate(date, options = { day: 'numeric', month: 'short', year: 'numeric' }) {
  if (!date) return '';
  const localDate = date instanceof Date ? date : new Date(date.length === 10 ? `${date}T12:00:00` : date);
  return Number.isNaN(localDate.getTime()) ? '' : localDate.toLocaleDateString(undefined, options);
}

export async function imageData(file) {
  if (!file || file.size > 20 * 1024 * 1024) throw new Error('Choose an image under 20 MB.');
  if (file.type && !/^image\/(jpeg|png|webp|heic|heif)$/i.test(file.type)) {
    throw new Error('Choose a JPEG, PNG, WebP, or supported HEIC photo.');
  }
  const url = URL.createObjectURL(file);
  const image = new Image();
  try {
    image.src = url;
    await image.decode();
    const scale = Math.min(1, 1400 / Math.max(image.naturalHeight, image.naturalWidth));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext('2d');
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    let encoded = canvas.toDataURL('image/jpeg', 0.78);
    if (encoded.length > 700_000) encoded = canvas.toDataURL('image/jpeg', 0.58);
    return encoded;
  } catch {
    throw new Error('This browser could not open the photo. Try a JPEG, PNG, or WebP file.');
  } finally {
    URL.revokeObjectURL(url);
  }
}
