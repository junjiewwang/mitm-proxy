const DEFAULT_LIMIT = 2000;

function isEvent(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function eventKey(evt) {
  return JSON.stringify([
    evt.time || '',
    evt.type || '',
    evt.method || '',
    evt.url || '',
    evt.status || 0,
    evt.latency_ms || 0,
    evt.script || '',
    evt.rule_type || '',
    evt.target || '',
    evt.error || '',
    evt.content_length || 0,
    evt.backend_url || '',
  ]);
}

export function createEventStore({ limit = DEFAULT_LIMIT } = {}) {
  const capacity = Number.isInteger(limit) && limit > 0 ? limit : DEFAULT_LIMIT;
  let events = [];
  const listeners = new Set();

  function snapshot() {
    return events.slice();
  }

  function publish(change) {
    const current = snapshot();
    listeners.forEach((listener) => listener(current, change));
  }

  function synchronize(buffered, pending = []) {
    const base = (Array.isArray(buffered) ? buffered : []).filter(isEvent).slice(-capacity);
    const remaining = new Map();
    base.forEach((evt) => {
      const key = eventKey(evt);
      remaining.set(key, (remaining.get(key) || 0) + 1);
    });

    const additions = [];
    (Array.isArray(pending) ? pending : []).forEach((evt) => {
      if (!isEvent(evt)) return;
      const key = eventKey(evt);
      const count = remaining.get(key) || 0;
      if (count > 0) {
        remaining.set(key, count - 1);
      } else {
        additions.push(evt);
      }
    });

    events = base.concat(additions).slice(-capacity);
    publish({ type: 'sync' });
  }

  function append(evt) {
    if (!isEvent(evt)) return;
    events = events.concat(evt).slice(-capacity);
    publish({ type: 'append', event: evt });
  }

  function subscribe(listener) {
    if (typeof listener !== 'function') return function () {};
    listeners.add(listener);
    return function unsubscribe() {
      listeners.delete(listener);
    };
  }

  return {
    append,
    snapshot,
    subscribe,
    synchronize,
    get size() {
      return events.length;
    },
  };
}
