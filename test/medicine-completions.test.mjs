import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { configuredIntegrations } from '../integrations.mjs';

class RequestError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const day = '2026-12-05';
const uid = (planId, time) => `bump-med-${planId}-${time}@bump-book`;
const plan = (id, times, fields = {}) => ({ id, name: 'Sample supplement', date: '2026-12-01', times, radicaleReminder: true, ...fields });
const task = (id, ...fields) => ['BEGIN:VTODO', `UID:${id}`, 'DTSTAMP:20261205T100000Z', ...fields, 'END:VTODO'];

async function useTaskCollection(t, ...tasks) {
  const data = ['BEGIN:VCALENDAR', 'VERSION:2.0', ...tasks.flat(), 'END:VCALENDAR', ''].join('\r\n');
  const server = createServer((req, res) => {
    assert.equal(req.method, 'GET');
    assert.equal(req.url, '/tasks/');
    res.writeHead(200, { 'Content-Type': 'text/calendar' }).end(data);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve())));
  return configuredIntegrations({
    mealie: {}, radicale: { tasksUrl: `http://127.0.0.1:${server.address().port}/tasks/`, username: 'test', password: 'test' },
  }, RequestError);
}

test('reads a completed recurrence by exact plan, scheduled date, and time', async t => {
  const morning = uid('first', '0830');
  const integration = await useTaskCollection(t,
    task(morning, 'DUE:20261206T083000', 'RRULE:FREQ=DAILY', 'STATUS:NEEDS-ACTION'),
    task(morning, 'RECURRENCE-ID:20261205T082959', 'DUE:20261206T083000', 'STATUS:COMPLETED', 'COMPLETED:20261206T020000Z'),
    task(uid('first', '2030'), 'DUE:20261205T203000', 'RRULE:FREQ=DAILY', 'STATUS:NEEDS-ACTION'),
    task(uid('second', '0830'), 'DUE:20261206T083000', 'RRULE:FREQ=DAILY', 'PERCENT-COMPLETE:0'),
    task(uid('unrelated', '0830'), 'DUE:20261205T083000', 'STATUS:COMPLETED'),
    task(uid('future', '0830'), 'DUE:20261205T083000', 'STATUS:COMPLETED'),
    task(uid('paused', '0830'), 'DUE:20261205T083000', 'STATUS:COMPLETED'),
  );
  const plans = [plan('first', ['08:30', '20:30']), plan('second', ['08:30']),
    plan('future', ['08:30'], { radicaleStartDate: '2026-12-06' }), plan('paused', ['08:30'], { active: false })];
  assert.deepEqual(await integration.medicineCompletions(day, 'Asia/Kolkata', plans), [
    { planId: 'first', scheduledTime: '08:30', completedAt: '2026-12-06T02:00:00.000Z' },
  ]);
  assert.deepEqual(await integration.medicineCompletions('2026-12-06', 'Asia/Kolkata', plans), []);
});

test('handles midnight start times, UTC dates, and completion without a timestamp', async t => {
  const integration = await useTaskCollection(t,
    task(uid('local', '0000'), 'RECURRENCE-ID;TZID=Asia/Kolkata:20261204T235959', 'STATUS:COMPLETED'),
    task(uid('utc', '0000'), 'DUE:20261204T183000Z', 'COMPLETED:20261204T190012Z'),
    task(uid('percentage', '0830'), 'DUE:20261205T083000', 'PERCENT-COMPLETE:100'),
  );
  const plans = [plan('local', ['00:00']), plan('utc', ['00:00']), plan('percentage', ['08:30'])];
  assert.deepEqual(await integration.medicineCompletions(day, 'Asia/Kolkata', plans), [
    { planId: 'local', scheduledTime: '00:00', completedAt: null },
    { planId: 'utc', scheduledTime: '00:00', completedAt: '2026-12-04T19:00:12.000Z' },
    { planId: 'percentage', scheduledTime: '08:30', completedAt: null },
  ]);
});

test('leaves cancelled, reopened, rescheduled, and undated tasks unconfirmed', async t => {
  const integration = await useTaskCollection(t,
    task(uid('cancelled', '0830'), 'DUE:20261205T083000', 'STATUS:CANCELLED', 'COMPLETED:20261205T030000Z'),
    task(uid('reopened', '0830'), 'DUE:20261205T083000', 'STATUS:COMPLETED'),
    task(uid('reopened', '0830'), 'RECURRENCE-ID:20261205T082959', 'STATUS:NEEDS-ACTION'),
    task(uid('rescheduled', '0830'), 'DUE:20261205T093000', 'STATUS:COMPLETED'),
    task(uid('undated', '0830'), 'STATUS:COMPLETED', 'COMPLETED:20261205T030000Z'),
  );
  const plans = ['cancelled', 'reopened', 'rescheduled', 'undated'].map(id => plan(id, ['08:30']));
  assert.deepEqual(await integration.medicineCompletions(day, 'UTC', plans), []);
  await assert.rejects(integration.medicineCompletions('2026-02-30', 'UTC', plans), { status: 400 });
  await assert.rejects(integration.medicineCompletions(day, 'unknown/time-zone', plans), { status: 400 });
});
