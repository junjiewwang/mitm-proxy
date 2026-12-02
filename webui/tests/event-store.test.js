import test from 'node:test';
import assert from 'node:assert/strict';
import { createEventStore } from '../static/event-store.js';

function evt(overrides = {}) {
  return {
    time: '2026-12-02T10:00:00Z',
    type: 'match',
    method: 'GET',
    url: 'http://example.com/api',
    status: 200,
    ...overrides,
  };
}

test('append retains the newest events up to the configured limit', () => {
  const store = createEventStore({ limit: 2 });
  store.append(evt({ url: 'http://example.com/1' }));
  store.append(evt({ url: 'http://example.com/2' }));
  store.append(evt({ url: 'http://example.com/3' }));

  assert.deepEqual(store.snapshot().map((item) => item.url), [
    'http://example.com/2',
    'http://example.com/3',
  ]);
  assert.equal(store.size, 2);
});

test('snapshot cannot mutate internal event storage', () => {
  const store = createEventStore();
  store.append(evt());
  store.snapshot().length = 0;
  assert.equal(store.size, 1);
});

test('synchronize removes replayed history using occurrence counts', () => {
  const store = createEventStore();
  const duplicate = evt();
  const pendingLive = evt({ url: 'http://example.com/live', status: 201 });

  store.synchronize([duplicate, duplicate], [duplicate, duplicate, pendingLive]);

  assert.equal(store.size, 3);
  assert.equal(store.snapshot().filter((item) => item.url === duplicate.url).length, 2);
  assert.equal(store.snapshot().at(-1), pendingLive);
});

test('synchronize retains pending events absent from the API snapshot', () => {
  const store = createEventStore({ limit: 3 });
  store.synchronize(
    [evt({ url: 'http://example.com/1' }), evt({ url: 'http://example.com/2' })],
    [evt({ url: 'http://example.com/2' }), evt({ url: 'http://example.com/3' })],
  );
  assert.deepEqual(store.snapshot().map((item) => item.url), [
    'http://example.com/1',
    'http://example.com/2',
    'http://example.com/3',
  ]);
});

test('subscribers receive sync and append changes until unsubscribed', () => {
  const store = createEventStore();
  const changes = [];
  const unsubscribe = store.subscribe((events, change) => changes.push([events.length, change.type]));

  store.synchronize([], []);
  store.append(evt());
  unsubscribe();
  store.append(evt());

  assert.deepEqual(changes, [[0, 'sync'], [1, 'append']]);
});

test('invalid events and listeners are ignored', () => {
  const store = createEventStore();
  assert.doesNotThrow(() => store.subscribe(null));
  store.append(null);
  store.synchronize([null], [undefined]);
  assert.equal(store.size, 0);
});
