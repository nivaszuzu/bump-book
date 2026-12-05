import { createHash } from 'node:crypto';

export function serviceUrl(value, name) {
  if (!value) return null;
  let url;
  try {
    url = new URL(value);
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) throw new Error();
  } catch {
    throw new Error(name + ' must be an HTTP or HTTPS URL without credentials, query parameters or a fragment.');
  }
  if (!url.pathname.endsWith('/')) url.pathname += '/';
  return url;
}

function itemText(item) {
  if (typeof item.display === 'string' && item.display.trim()) return item.display;
  const quantity = item.disableAmount || !item.quantity ? '' : String(item.quantity);
  return [quantity, item.unit?.name, item.food?.name, item.note]
    .filter(value => typeof value === 'string' && value.trim())
    .join(' ') || 'Shopping item';
}

const caloriesInKcal = { kcal: 1, calorie: 1, calories: 1, kj: 1 / 4.184 };
const massInGrams = { kg: 1000, g: 1, gram: 1, grams: 1, mg: 0.001, mcg: 0.000001, ug: 0.000001 };
const units = {
  calories: { keys: ['calories'], factors: caloriesInKcal, implicit: 'kcal', scale: 1 },
  protein: { keys: ['proteinContent', 'protein_content'], factors: massInGrams, implicit: 'g', scale: 1 },
  carbs: { keys: ['carbohydrateContent', 'carbohydrate_content'], factors: massInGrams, implicit: 'g', scale: 1 },
  fat: { keys: ['fatContent', 'fat_content'], factors: massInGrams, implicit: 'g', scale: 1 },
  fiber: { keys: ['fiberContent', 'fiber_content'], factors: massInGrams, implicit: 'g', scale: 1 },
  folate: { keys: ['folate', 'folateContent', 'folate_content'], factors: massInGrams, scale: 1_000_000 },
  iron: { keys: ['iron', 'ironContent', 'iron_content'], factors: massInGrams, scale: 1000 },
  calcium: { keys: ['calcium', 'calciumContent', 'calcium_content'], factors: massInGrams, scale: 1000 },
};
const calendarKind = { event: 'VEVENT', task: 'VTODO' };
const calendarComponents = new Set(Object.values(calendarKind));
const maxServiceBytes = 4 * 1024 * 1024;
const medicineUid = /^bump-med-([A-Za-z0-9_-]{1,100})-(?:[01]\d|2[0-3])[0-5]\d@bump-book$/;
const medicineMarker = 'X-BUMP-BOOK-MEDICINE';
const medicineSchedule = 'X-BUMP-BOOK-SCHEDULE';
const medicineSyncQueues = new Map();

function dateKey(value) {
  if (typeof value !== 'string' || !/^[1-9]\d{3}-\d{2}-\d{2}$/.test(value)) return null;
  const parsed = new Date(value + 'T00:00:00Z');
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value ? value : null;
}

function nutrientAmount(value, { factors, implicit, scale }) {
  if (typeof value !== 'number' && typeof value !== 'string') return null;
  const parts = String(value).trim().match(/^(\d+(?:\.\d+|,\d{1,2})?|\.\d+)\s*([a-zµμ]+)?$/i);
  if (!parts) return null;
  const unit = parts[2] === 'Cal' ? 'kcal' : parts[2]?.toLowerCase().replace(/[µμ]/g, 'u') || implicit;
  if (!Object.hasOwn(factors, unit)) return null;
  const amount = Number(parts[1].replace(',', '.')) * factors[unit] * scale;
  return Number.isFinite(amount) ? Number(amount.toPrecision(12)) : null;
}

function recipeNutrition(recipe) {
  return Object.fromEntries(Object.entries(units).map(([field, specification]) => {
    const candidates = specification.keys.map(key => recipe?.nutrition?.[key]);
    if (!specification.implicit) candidates.push(recipe?.extras?.[field]);
    const amount = candidates.map(value => nutrientAmount(value, specification)).find(value => value !== null);
    return [field, amount ?? null];
  }));
}

function positiveNumber(value) {
  if (typeof value !== 'number' && (typeof value !== 'string' || !/^\d+(?:\.\d+)?$/.test(value.trim()))) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

function recipeServings(recipe) {
  const yieldText = recipe?.recipeYield ?? recipe?.recipe_yield;
  const servingsInYield = typeof yieldText === 'string' ? /^\s*(\d+(?:\.\d+)?)\s+servings?\s*$/i.exec(yieldText)?.[1] : null;
  return positiveNumber(recipe?.recipeServings ?? recipe?.recipe_servings) ?? positiveNumber(servingsInYield);
}

function plannedServings(entry, recipe) {
  const scale = positiveNumber(entry.recipeScale ?? entry.recipe_scale ?? 1);
  const planned = recipeServings(recipe) * scale;
  return Number.isFinite(planned) && planned > 0 ? Number(planned.toPrecision(12)) : null;
}

function recipeIdentifier(key) {
  return typeof key === 'string' && key.length >= 1 && key.length <= 200 &&
    !/[\/\\\u0000-\u001f]/.test(key) && !['.', '..'].includes(key);
}

function calendarContent(line) {
  let quoted = false;
  for (let index = 0; index < line.length; index++) {
    if (line[index] === '"') quoted = !quoted;
    if (line[index] === ':' && !quoted) {
      const property = line.slice(0, index);
      return {
        name: property.split(';', 1)[0].toUpperCase(),
        parameters: property,
        value: line.slice(index + 1),
      };
    }
  }
  return null;
}

function parseCalendar(ics) {
  const items = [];
  const types = [];
  const stack = [];
  let calendars = 0;
  let current;
  for (const line of ics.replace(/^\uFEFF/, '').replace(/\r?\n[ \t]/g, '').split(/\r?\n/)) {
    if (!line) continue;
    const property = calendarContent(line);
    if (!property) return null;
    if (property.name === 'BEGIN') {
      const component = property.value.toUpperCase();
      if (!stack.length) {
        if (component !== 'VCALENDAR' || calendars > 0) return null;
        calendars++;
      }
      if (stack.length === 1) {
        types.push(component);
        current = { component, fields: Object.create(null) };
      }
      stack.push(component);
    } else if (property.name === 'END') {
      if (stack.at(-1) !== property.value.toUpperCase()) return null;
      if (stack.length === 2 && calendarComponents.has(current.component)) items.push(current);
      stack.pop();
    } else if (stack.length === 2) {
      current.fields[property.name] ??= property;
    } else if (!stack.length) {
      return null;
    }
  }
  return !stack.length && calendars === 1 ? { items, types } : null;
}

function calendarText(text = '') {
  return text.replace(/\\([nN\\;,])/g, (_match, escaped) => escaped.toLowerCase() === 'n' ? '\n' : escaped);
}

function icalText(text) {
  return text.replaceAll('\\', '\\\\').replace(/[\r\n]+/g, '\\n').replace(/[,;]/g, '\\$&')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '');
}

function icalFold(line) {
  let output = '';
  let size = 0;
  for (const char of line) {
    const bytes = Buffer.byteLength(char);
    if (size + bytes > 75) {
      output += '\r\n ';
      size = 1;
    }
    output += char;
    size += bytes;
  }
  return output;
}

function medicineTask({ uid, title, dose, date, time, fingerprint }) {
  const timed = new Date(`${date}T${time}:00Z`);
  const icalDate = value => value.toISOString().replace(/[-:]|\.\d{3}/g, '');
  const due = icalDate(timed).slice(0, -1);
  const start = icalDate(new Date(+timed - 1000)).slice(0, -1);
  return [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Bump Book//Medicine reminders//EN', 'CALSCALE:GREGORIAN',
    'BEGIN:VTODO', `UID:${uid}`, `DTSTAMP:${icalDate(new Date())}`, `DTSTART:${start}`, `DUE:${due}`,
    `SUMMARY:${icalText(title)}`, ...(dose ? [`DESCRIPTION:${icalText(dose)}`] : []),
    'RRULE:FREQ=DAILY', 'STATUS:NEEDS-ACTION', `${medicineMarker}:TRUE`, `${medicineSchedule}:${fingerprint}`,
    'BEGIN:VALARM', 'ACTION:DISPLAY', 'TRIGGER;RELATED=END:PT0M', `DESCRIPTION:${icalText(title)}`,
    'END:VALARM', 'END:VTODO', 'END:VCALENDAR', '',
  ].map(icalFold).join('\r\n');
}

function managedMedicineTask(item, uid) {
  return item.component === calendarKind.task && !item.fields['RECURRENCE-ID'] &&
    item.fields.UID?.value === uid && item.fields[medicineMarker]?.value === 'TRUE';
}

function medicineReminders(planId, plan, RequestError) {
  const desired = new Map();
  if (plan?.radicaleReminder !== true || plan.active === false) return desired;
  const { name, dose, times } = plan;
  if (plan.id !== planId || !dateKey(plan.date) || typeof name !== 'string' || !name.trim() || !Array.isArray(times) ||
      !times.length || times.length > 24 || times.some(time => typeof time !== 'string' || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time))) {
    throw new RequestError(400, 'Save the medicine schedule with a name, start date and valid times.');
  }
  const first = dateKey(plan.radicaleStartDate);
  const date = first && first > plan.date ? first : plan.date;
  const title = name.trim().slice(0, 160);
  const strength = typeof dose === 'string' ? dose.trim().slice(0, 120) : '';
  for (const time of times) {
    const uid = `bump-med-${planId}-${time.replace(':', '')}@bump-book`;
    const fingerprint = createHash('sha256').update(JSON.stringify([date, time, title, strength])).digest('hex');
    desired.set(uid, { uid, date, time, title, dose: strength, fingerprint });
  }
  return desired;
}

function calendarDate(property) {
  const parts = /^(\d{4})(\d{2})(\d{2})(?:T([01]\d|2[0-3])([0-5]\d)([0-5]\d|60)(Z)?)?$/i.exec(property?.value ?? '');
  const date = parts && dateKey(parts.slice(1, 4).join('-'));
  if (!date) return {};
  const timezoneParameter = /;TZID=(?:"([^"]+)"|([^;]+))/i.exec(property.parameters);
  const timezone = parts[7] ? 'UTC' : timezoneParameter?.[1] ?? timezoneParameter?.[2] ?? null;
  return { date, time: parts[4] ? parts[4] + ':' + parts[5] : null, timezone };
}

function calendarInstant(property) {
  const { date, time, timezone } = calendarDate(property);
  if (!time) return null;
  const seconds = property.value.slice(13, 15);
  const instant = new Date(`${date}T${time}:${seconds}Z`);
  return Number.isFinite(instant.getTime()) ? { instant, timezone } : null;
}

function medicineOccurrence(fields, formatter) {
  const start = fields['RECURRENCE-ID'] ?? (fields.DUE ? null : fields.DTSTART);
  const parsed = calendarInstant(start ?? fields.DUE);
  if (!parsed) return null;
  // Generated reminder starts are one second before the scheduled dose.
  const time = new Date(parsed.instant.getTime() + (start ? 1000 : 0));
  if (parsed.timezone !== 'UTC') {
    const local = time.toISOString();
    return { date: local.slice(0, 10), time: local.slice(11, 16) };
  }
  const parts = Object.fromEntries(formatter.formatToParts(time).map(part => [part.type, part.value]));
  return { date: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour}:${parts.minute}` };
}

function completedMedicineOccurrences(calendar, schedules, date, formatter) {
  const matches = new Map();
  for (const item of calendar) {
    const { fields } = item;
    const uid = fields.UID?.value;
    const schedule = schedules.get(uid);
    if (item.component !== calendarKind.task || !schedule) continue;
    const slot = medicineOccurrence(fields, formatter);
    if (slot?.date !== date || slot.time !== schedule.time) continue;

    const override = Boolean(fields['RECURRENCE-ID']);
    const stamp = calendarInstant(fields.COMPLETED);
    const completedAt = stamp?.timezone === 'UTC' ? stamp.instant.toISOString() : null;
    const status = fields.STATUS?.value.trim().toUpperCase();
    const completed = status === 'COMPLETED' || (!status && (completedAt !== null || fields['PERCENT-COMPLETE']?.value.trim() === '100'));
    const existing = matches.get(uid);
    // An explicit occurrence takes precedence over the series. In a conflict at the same level, leave the dose open.
    if (!existing || (override && !existing.override) || (override === existing.override && !completed)) {
      matches.set(uid, { override, entry: completed ? { planId: schedule.planId, scheduledTime: schedule.time, completedAt } : null });
    }
  }
  return [...matches.values()].flatMap(({ entry }) => entry ? [entry] : []);
}

function calendarEntry({ component, fields }) {
  const kind = component === calendarKind.event ? 'event' : 'task';
  const start = calendarDate((kind === 'task' && fields.DUE) || fields.DTSTART);
  const end = calendarDate(fields.DTEND);
  const status = fields.STATUS?.value.toUpperCase() || null;
  return {
    uid: calendarText(fields.UID?.value),
    kind,
    title: calendarText(fields.SUMMARY?.value) || (kind === 'task' ? 'Untitled task' : 'Untitled event'),
    notes: calendarText(fields.DESCRIPTION?.value),
    location: calendarText(fields.LOCATION?.value),
    date: start.date ?? null,
    time: start.time ?? null,
    endDate: end.date ?? null,
    endTime: end.time ?? null,
    timezone: start.timezone ?? null,
    done: kind === 'task' && (status === 'COMPLETED' || Boolean(fields.COMPLETED)),
    status,
    recurrence: fields.RRULE?.value ?? null,
  };
}

export async function readIntegrationEnvironment(readSecret) {
  const environmentUrl = name => serviceUrl(process.env[name], name)?.href || '';
  return {
    mealie: { url: environmentUrl('MEALIE_URL'), token: await readSecret('MEALIE_TOKEN') },
    radicale: {
      eventsUrl: environmentUrl('RADICALE_EVENTS_URL') || environmentUrl('RADICALE_URL'),
      tasksUrl: environmentUrl('RADICALE_TASKS_URL'),
      username: process.env.RADICALE_USERNAME || '',
      password: await readSecret('RADICALE_PASSWORD'),
    },
  };
}

export async function createIntegrations(readSecret, RequestError) {
  return configuredIntegrations(await readIntegrationEnvironment(readSecret), RequestError);
}

export function configuredIntegrations(settings, RequestError) {
  const url = value => value ? new URL(value) : null;
  const mealieUrl = url(settings.mealie.url);
  const mealieToken = settings.mealie.token;
  const radicaleCollections = {
    event: url(settings.radicale.eventsUrl),
    task: url(settings.radicale.tasksUrl),
  };
  const { username: radicaleUser, password: radicalePassword } = settings.radicale;
  const radicaleAuthorization = radicaleUser && radicalePassword
    ? 'Basic ' + Buffer.from(radicaleUser + ':' + radicalePassword, 'utf8').toString('base64')
    : null;
  const status = {
    mealie: Boolean(mealieUrl && mealieToken),
    radicale: Boolean(radicaleAuthorization && (radicaleCollections.event || radicaleCollections.task)),
    radicaleEvents: Boolean(radicaleAuthorization && radicaleCollections.event),
    radicaleTasks: Boolean(radicaleAuthorization && radicaleCollections.task),
  };

  async function serviceFetch(url, options, service, allowedErrors = []) {
    try {
      const response = await fetch(url, {
        ...options,
        redirect: 'error',
        signal: AbortSignal.timeout(12_000),
      });
      if (!response.ok && !allowedErrors.includes(response.status)) {
        await response.body?.cancel().catch(() => {});
        throw new RequestError(502, `${service} returned HTTP ${response.status}.`);
      }
      return response;
    } catch (error) {
      if (error instanceof RequestError) throw error;
      throw new RequestError(502, `Could not reach ${service}. Check its server settings.`);
    }
  }

  async function serviceText(response, service) {
    try {
      if (Number(response.headers.get('content-length')) > maxServiceBytes) {
        await response.body?.cancel().catch(() => {});
        throw new Error();
      }
      const chunks = [];
      let size = 0;
      for await (const chunk of response.body ?? []) {
        size += chunk.byteLength;
        if (size > maxServiceBytes) throw new Error();
        chunks.push(chunk);
      }
      return Buffer.concat(chunks, size).toString('utf8');
    } catch {
      throw new RequestError(502, `${service} returned an unreadable response or exceeded the size limit.`);
    }
  }

  async function mealieRequest(resource, query = {}, allowedErrors = []) {
    if (!status.mealie) throw new RequestError(503, 'Mealie is not configured.');
    const url = new URL('api/' + resource, mealieUrl);
    url.search = new URLSearchParams(query);
    const response = await serviceFetch(
      url,
      { headers: { Authorization: 'Bearer ' + mealieToken, Accept: 'application/json' } },
      'Mealie',
      allowedErrors,
    );
    if (!response.ok) {
      await response.body?.cancel().catch(() => {});
      return null;
    }
    const payload = await serviceText(response, 'Mealie');
    try {
      return JSON.parse(payload);
    } catch {
      throw new RequestError(502, 'Mealie returned an unexpected response.');
    }
  }

  async function mealieEntries(resource, query) {
    const payload = await mealieRequest('households/' + resource, { page: 1, perPage: -1, ...query });
    if (!Array.isArray(payload?.items)) throw new RequestError(502, 'Mealie returned an unexpected list response.');
    return payload.items;
  }

  function radicaleCollection(kind) {
    if (!Object.hasOwn(calendarKind, kind)) throw new RequestError(400, 'Choose an event or task.');
    const collection = radicaleCollections[kind];
    if (!radicaleAuthorization || !collection) {
      throw new RequestError(503, kind === 'task' ? 'A Radicale task list is not configured.' : 'A Radicale event calendar is not configured.');
    }
    return collection;
  }

  async function readRadicaleCalendar(url) {
    const response = await serviceFetch(new URL(url), {
      headers: { Authorization: radicaleAuthorization, Accept: 'text/calendar' },
    }, 'Radicale');
    const parsed = parseCalendar(await serviceText(response, 'Radicale'));
    if (!parsed) throw new RequestError(502, 'Radicale did not return an iCalendar collection. Check its collection URL.');
    return parsed.items;
  }

  async function writeMedicineTask(url, uid, task = null) {
    const previous = await serviceFetch(url, {
      headers: { Authorization: radicaleAuthorization, Accept: 'text/calendar' },
    }, 'Radicale', [404]);
    let preconditions;
    if (previous.status === 404) {
      await previous.body?.cancel().catch(() => {});
      if (!task) return;
      preconditions = { 'If-None-Match': '*' };
    } else {
      const parsed = parseCalendar(await serviceText(previous, 'Radicale'));
      const original = parsed?.items.find(item => managedMedicineTask(item, uid));
      const etag = previous.headers.get('etag');
      if (!original || !etag || parsed.types.some(type => type !== calendarKind.task && type !== 'VTIMEZONE') ||
          parsed.items.some(item => item.fields.UID?.value !== uid)) {
        throw new RequestError(409, 'Radicale has a conflicting task. Bump Book left it untouched.');
      }
      if (task && original.fields[medicineSchedule]?.value === task.fingerprint) return;
      preconditions = { 'If-Match': etag };
    }
    const response = await serviceFetch(url, {
      method: task ? 'PUT' : 'DELETE',
      headers: { Authorization: radicaleAuthorization, ...preconditions, ...(task ? { 'Content-Type': 'text/calendar; charset=utf-8' } : {}) },
      ...(task ? { body: medicineTask(task) } : {}),
    }, 'Radicale', [404, 409, 412]);
    await response.body?.cancel().catch(() => {});
    if (!response.ok && (task || response.status !== 404)) {
      throw new RequestError(409, 'A Radicale medicine reminder changed during sync. Try syncing again.');
    }
  }

  async function reconcileMedicineReminders(collection, planId, desired) {
    const calendar = await readRadicaleCalendar(collection);
    const existing = new Set(calendar.flatMap(item => {
      const uid = item.fields.UID?.value;
      return medicineUid.exec(uid)?.[1] === planId && managedMedicineTask(item, uid) ? [uid] : [];
    }));
    const apply = async (items) => {
      for (let index = 0; index < items.length; index += 4) {
        const results = await Promise.allSettled(items.slice(index, index + 4).map(([uid, task]) =>
          writeMedicineTask(new URL(encodeURIComponent(uid) + '.ics', collection), uid, task)));
        const failed = results.find(result => result.status === 'rejected');
        if (failed) throw failed.reason;
      }
    };
    await apply([...desired]);
    await apply([...existing].filter(uid => !desired.has(uid)).map(uid => [uid, null]));
  }

  return {
    status,

    async mealieLists() {
      const lists = await mealieEntries('shopping/lists');
      return lists
        .filter(list => typeof list?.id === 'string' && typeof list.name === 'string')
        .map(list => ({ id: list.id, name: list.name }));
    },

    async mealieItems(list) {
      if (typeof list !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(list)) {
        throw new RequestError(400, 'Select a valid shopping list.');
      }
      const items = await mealieEntries('shopping/items', { queryFilter: 'shoppingListId=' + list });
      return items
        .filter(item => typeof item?.id === 'string' && (!item.shoppingListId || item.shoppingListId === list))
        .map(item => ({ id: item.id, text: itemText(item), done: item.checked === true }));
    },

    async mealieRecipes(query) {
      const search = typeof query === 'string' ? query.trim() : '';
      if (!search || search.length > 200) throw new RequestError(400, 'Enter a recipe name or food to search for.');
      const payload = await mealieRequest('recipes', { search, page: 1, perPage: 8 });
      if (!Array.isArray(payload?.items)) throw new RequestError(502, 'Mealie returned an unexpected recipe list.');
      return payload.items.filter(recipe => recipeIdentifier(recipe?.slug) && typeof recipe.name === 'string' && recipe.name.trim())
        .slice(0, 8).map(recipe => ({ slug: recipe.slug, name: recipe.name.trim().slice(0, 200) }));
    },

    async mealieRecipe(slug) {
      if (!recipeIdentifier(slug)) throw new RequestError(400, 'Choose a valid Mealie recipe.');
      const recipe = await mealieRequest('recipes/' + encodeURIComponent(slug), {}, [403, 404]);
      if (!recipe || typeof recipe.name !== 'string' || !recipe.name.trim()) {
        throw new RequestError(404, 'Mealie no longer has access to that recipe.');
      }
      return { slug, name: recipe.name.trim().slice(0, 200), nutrition: recipeNutrition(recipe) };
    },

    async mealiePlan(date) {
      if (!dateKey(date)) throw new RequestError(400, 'Choose a valid meal plan date.');
      const plan = await mealieEntries('mealplans', { start_date: date, end_date: date });
      const entries = plan.filter(entry => entry?.date === date && (typeof entry.id === 'string' || Number.isSafeInteger(entry.id)));
      function recipeKey(entry) {
        const key = entry.recipe?.id || entry.recipeId || entry.recipe_id || entry.recipe?.slug;
        return recipeIdentifier(key) ? key : null;
      }
      const keys = [...new Set(entries.map(recipeKey).filter(Boolean))];
      const recipes = new Map();
      for (let index = 0; index < keys.length; index += 5) {
        await Promise.all(keys.slice(index, index + 5).map(async key => {
          const recipe = await mealieRequest('recipes/' + encodeURIComponent(key), {}, [403, 404]);
          if (recipe) recipes.set(key, recipe);
        }));
      }
      return entries.map(entry => {
        const recipe = { ...entry.recipe, ...recipes.get(recipeKey(entry)) };
        const name = [entry.title, recipe.name, entry.text].find(value => typeof value === 'string' && value.trim());
        return {
          id: String(entry.id),
          date,
          meal: entry.entryType ?? entry.entry_type ?? 'other',
          name: name?.trim() ?? 'Untitled meal',
          servings: plannedServings(entry, recipe),
          nutrition: recipeNutrition(recipe),
        };
      });
    },

    async radicaleCalendar(kind) {
      const collections = new Map();
      const kinds = kind ? [kind] : Object.keys(radicaleCollections).filter(key => radicaleCollections[key]);
      if (!kinds.length || !status.radicale) throw new RequestError(503, 'Radicale is not configured.');
      for (const key of kinds) {
        const url = radicaleCollection(key);
        const members = collections.get(url.href) ?? [];
        collections.set(url.href, [...members, key]);
      }
      const entries = (await Promise.all([...collections].map(async ([url, members]) => {
        return (await readRadicaleCalendar(url))
          .filter(item => !item.fields['RECURRENCE-ID'])
          .map(calendarEntry)
          .filter(entry => entry.uid && members.includes(entry.kind));
      }))).flat();
      const dateOrder = entry => (entry.date ?? '9999-99-99') + (entry.time ?? '');
      return entries.sort((first, second) => dateOrder(first).localeCompare(dateOrder(second)) || first.title.localeCompare(second.title));
    },

    async medicineCompletions(date, timeZone, plans) {
      if (!dateKey(date)) throw new RequestError(400, 'Choose a valid scheduled date.');
      let formatter;
      try {
        formatter = new Intl.DateTimeFormat('en', { timeZone: timeZone || 'UTC', year: 'numeric', month: '2-digit',
          day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
      } catch (error) {
        if (!(error instanceof RangeError)) throw error;
        throw new RequestError(400, 'Choose a valid time zone.');
      }
      const collection = radicaleCollection('task');
      const schedules = new Map();
      for (const plan of plans) {
        for (const [uid, task] of medicineReminders(plan.id, plan, RequestError)) {
          if (task.date <= date) schedules.set(uid, { planId: plan.id, time: task.time });
        }
      }
      if (!schedules.size) return [];
      return completedMedicineOccurrences(await readRadicaleCalendar(collection), schedules, date, formatter);
    },

    async putCalendarEvent(uid, ics, kind = 'event') {
      const collection = radicaleCollection(kind);
      if (typeof uid !== 'string' || !/^[A-Za-z0-9._@-]{1,160}$/.test(uid) || medicineUid.test(uid)) {
        throw new RequestError(400, 'The calendar event identifier is invalid.');
      }
      const parsed = typeof ics === 'string' ? parseCalendar(ics) : null;
      const component = calendarKind[kind];
      if (!parsed || parsed.types.some(type => ![component, 'VTIMEZONE'].includes(type)) ||
          parsed.items.length !== 1 || parsed.items[0].fields.UID?.value !== uid) {
        throw new RequestError(400, `An iCalendar ${kind} with the same identifier is required.`);
      }
      const url = new URL(encodeURIComponent(uid) + '.ics', collection);
      const previous = await serviceFetch(url, {
        method: 'HEAD',
        headers: { Authorization: radicaleAuthorization },
      }, 'Radicale', [404]);
      const etag = previous.headers.get('etag');
      const preconditions = previous.status === 404 ? { 'If-None-Match': '*' } : etag ? { 'If-Match': etag } : {};
      const response = await serviceFetch(url, {
        method: 'PUT',
        headers: { Authorization: radicaleAuthorization, 'Content-Type': 'text/calendar; charset=utf-8', ...preconditions },
        body: ics,
      }, 'Radicale', [409, 412]);
      await response.body?.cancel().catch(() => {});
      if (!response.ok) throw new RequestError(409, 'Radicale rejected a conflicting calendar change. Refresh and try again.');
    },

    async syncMedicineReminders(planId, readPlan) {
      if (typeof planId !== 'string' || !/^[A-Za-z0-9_-]{1,100}$/.test(planId)) {
        throw new RequestError(400, 'Choose a valid medicine schedule.');
      }
      const collection = radicaleCollection('task');
      const key = JSON.stringify([collection.href, planId]);
      const previous = medicineSyncQueues.get(key) ?? Promise.resolve();
      const operation = previous.catch(() => {}).then(async () => {
        const plan = await readPlan();
        await reconcileMedicineReminders(collection, planId, medicineReminders(planId, plan, RequestError));
      });
      medicineSyncQueues.set(key, operation);
      try { await operation; }
      finally { if (medicineSyncQueues.get(key) === operation) medicineSyncQueues.delete(key); }
    },
  };
}
