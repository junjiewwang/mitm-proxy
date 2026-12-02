const MINUTE_MS = 60 * 1000;

export const TRAFFIC_TYPES = [
  { id: 'match', name: 'Match', color: '#4D9FFF' },
  { id: 'replay', name: 'Replay', color: '#8A7CF0' },
  { id: 'forward', name: 'Forward', color: '#3FB96B' },
  { id: 'tunnel', name: 'Tunnel', color: '#E0A72E' },
  { id: 'error', name: 'Error', color: '#F0564A' },
  { id: 'other', name: 'Other', color: '#5C6874' },
];

const RULE_TYPE_COLORS = {
  proxy: '#4D9FFF',
  exact: '#3FB96B',
  script: '#8A7CF0',
  pipeline: '#E0A72E',
};

const OUTCOMES = [
  { id: '2xx', name: '2xx', color: '#3FB96B' },
  { id: '3xx', name: '3xx', color: '#4D9FFF' },
  { id: '4xx', name: '4xx', color: '#E0A72E' },
  { id: '5xx', name: '5xx', color: '#F0564A' },
  { id: '0', name: 'No status', color: '#5C6874' },
];

function isRuleMatch(evt) {
  return evt.type === 'match' || evt.type === 'replay';
}

function formatMinute(timestamp) {
  return new Date(timestamp).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

export function buildTrafficTrend(events, { minutes = 30, now = Date.now() } = {}) {
  const bucketCount = Number.isInteger(minutes) && minutes > 0 ? minutes : 30;
  const end = Math.floor(now / MINUTE_MS) * MINUTE_MS;
  const start = end - (bucketCount - 1) * MINUTE_MS;
  const buckets = Array.from({ length: bucketCount }, (_, index) => ({
    start: start + index * MINUTE_MS,
    end: start + (index + 1) * MINUTE_MS,
    label: formatMinute(start + index * MINUTE_MS),
    counts: Object.fromEntries(TRAFFIC_TYPES.map((type) => [type.id, 0])),
    total: 0,
  }));

  (Array.isArray(events) ? events : []).forEach((evt) => {
    const timestamp = Date.parse(evt.time);
    if (!Number.isFinite(timestamp)) return;
    const bucketStart = Math.floor(timestamp / MINUTE_MS) * MINUTE_MS;
    const index = Math.floor((bucketStart - start) / MINUTE_MS);
    if (index < 0 || index >= buckets.length) return;
    const type = TRAFFIC_TYPES.some((item) => item.id === evt.type) ? evt.type : 'other';
    buckets[index].counts[type] += 1;
    buckets[index].total += 1;
  });

  return { buckets, start, end: end + MINUTE_MS };
}

export function countRuleTypes(events) {
  const counts = new Map();
  (Array.isArray(events) ? events : []).filter(isRuleMatch).forEach((evt) => {
    if (!evt.rule_type) return;
    counts.set(evt.rule_type, (counts.get(evt.rule_type) || 0) + 1);
  });
  return Array.from(counts, ([name, value]) => ({
    id: name,
    name,
    value,
    color: RULE_TYPE_COLORS[name] || '#5C6874',
  })).sort((a, b) => b.value - a.value || a.name.localeCompare(b.name));
}

export function countMatchOutcomes(events) {
  const counts = new Map(OUTCOMES.map((outcome) => [outcome.id, 0]));
  (Array.isArray(events) ? events : []).filter(isRuleMatch).forEach((evt) => {
    const status = Number(evt.status) || 0;
    let id = '0';
    if (status >= 200 && status < 300) id = '2xx';
    else if (status >= 300 && status < 400) id = '3xx';
    else if (status >= 400 && status < 500) id = '4xx';
    else if (status >= 500 && status < 600) id = '5xx';
    counts.set(id, counts.get(id) + 1);
  });
  return OUTCOMES.map((outcome) => ({ ...outcome, value: counts.get(outcome.id) }))
    .filter((outcome) => outcome.value > 0);
}

export function rankScripts(scripts) {
  return (Array.isArray(scripts) ? scripts : []).map((script) => ({
    id: script.id || '',
    name: script.name || script.id || '(unnamed)',
    enabled: Boolean(script.enabled),
    hits: Number(script.hits) || 0,
    rules: Number(script.rules) || 0,
  })).sort((a, b) => b.hits - a.hits || a.name.localeCompare(b.name));
}

function appendEmpty(container, message) {
  const empty = document.createElement('div');
  empty.className = 'insight-empty';
  empty.textContent = message;
  container.appendChild(empty);
}

function renderBarList(container, items, { emptyMessage, onSelect, meta }) {
  container.replaceChildren();
  if (!items.length) {
    appendEmpty(container, emptyMessage);
    return;
  }
  const max = Math.max(...items.map((item) => item.value), 1);
  items.forEach((item) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'insight-bar-row';
    button.style.setProperty('--bar-color', item.color || '#4D9FFF');
    button.style.setProperty('--bar-size', `${Math.max((item.value / max) * 100, item.value > 0 ? 2 : 0)}%`);
    button.setAttribute('aria-label', `${item.name}: ${item.value}. View matching requests`);
    button.addEventListener('click', () => onSelect(item));

    const track = document.createElement('span');
    track.className = 'insight-bar-track';
    track.setAttribute('aria-hidden', 'true');
    const fill = document.createElement('span');
    fill.className = 'insight-bar-fill';
    track.appendChild(fill);

    const label = document.createElement('span');
    label.className = 'insight-bar-label';
    label.textContent = item.name;
    label.title = item.name;

    const value = document.createElement('span');
    value.className = 'insight-bar-value';
    value.textContent = String(item.value);

    button.append(track, label, value);
    if (meta) {
      const detail = document.createElement('span');
      detail.className = 'insight-bar-meta';
      detail.textContent = meta(item);
      button.appendChild(detail);
    }
    container.appendChild(button);
  });
}

export function createInsights({ onDrillDown }) {
  let events = [];
  let latestTrend = buildTrafficTrend([]);
  let updateTimer = null;
  const trendElement = document.getElementById('trafficTrendChart');
  const trendChart = trendElement && window.echarts
    ? window.echarts.init(trendElement, null, { renderer: 'canvas', useDirtyRect: true })
    : null;
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function drillToBucket(index, type) {
    const bucket = latestTrend.buckets[index];
    if (!bucket || bucket.total === 0) return;
    onDrillDown({
      type: type || '',
      timeRange: { start: bucket.start, end: bucket.end },
    });
  }

  if (trendChart) {
    trendChart.on('click', (params) => {
      drillToBucket(params.dataIndex, params.seriesId);
    });
  } else if (trendElement) {
    trendElement.textContent = 'Trend chart unavailable. Use the controls below to inspect cached events.';
    trendElement.classList.add('insight-chart-unavailable');
  }

  document.getElementById('btnTrendDrillDown').addEventListener('click', () => {
    const index = Number(document.getElementById('trendBucketFilter').value);
    const type = document.getElementById('trendTypeFilter').value;
    drillToBucket(index, type);
  });

  function renderTrend() {
    latestTrend = buildTrafficTrend(events);
    const total = latestTrend.buckets.reduce((sum, bucket) => sum + bucket.total, 0);
    document.getElementById('insightsEventCount').textContent = String(events.length);
    document.getElementById('trendTotal').textContent = `${total} in view`;

    const bucketSelect = document.getElementById('trendBucketFilter');
    const selected = bucketSelect.value;
    bucketSelect.replaceChildren();
    latestTrend.buckets.forEach((bucket, index) => {
      const option = new Option(`${bucket.label} · ${bucket.total} events`, String(index));
      bucketSelect.appendChild(option);
    });
    if (selected !== '' && Number(selected) < latestTrend.buckets.length) {
      bucketSelect.value = selected;
    } else {
      bucketSelect.value = String(latestTrend.buckets.length - 1);
    }

    if (!trendChart) return;
    const labels = latestTrend.buckets.map((bucket) => bucket.label);
    trendChart.setOption({
      animation: !reduceMotion,
      animationDuration: 180,
      aria: { enabled: true, description: 'Stacked request counts by minute and event type for the recent event buffer.' },
      backgroundColor: 'transparent',
      color: TRAFFIC_TYPES.map((type) => type.color),
      grid: { left: 42, right: 16, top: 34, bottom: 44 },
      legend: {
        top: 0,
        left: 0,
        itemWidth: 8,
        itemHeight: 8,
        icon: 'roundRect',
        textStyle: { color: '#98A6B4', fontSize: 10 },
      },
      textStyle: { fontFamily: 'JetBrains Mono, SFMono-Regular, Menlo, monospace' },
      tooltip: {
        trigger: 'axis',
        axisPointer: { type: 'shadow', shadowStyle: { color: 'rgba(77,159,255,0.06)' } },
        backgroundColor: '#161C26',
        borderColor: 'rgba(255,255,255,0.12)',
        textStyle: { color: '#E7EDF5', fontSize: 11 },
      },
      xAxis: {
        type: 'category',
        data: labels,
        axisLine: { lineStyle: { color: 'rgba(255,255,255,0.12)' } },
        axisTick: { show: false },
        axisLabel: { color: '#5C6874', fontSize: 10, interval: 4 },
      },
      yAxis: {
        type: 'value',
        minInterval: 1,
        splitLine: { lineStyle: { color: 'rgba(255,255,255,0.06)' } },
        axisLabel: { color: '#5C6874', fontSize: 10 },
      },
      series: TRAFFIC_TYPES.map((type) => ({
        id: type.id,
        name: type.name,
        type: 'bar',
        stack: 'traffic',
        barMaxWidth: 20,
        emphasis: { focus: 'series' },
        itemStyle: { color: type.color, borderRadius: type.id === 'other' ? [2, 2, 0, 0] : 0 },
        data: latestTrend.buckets.map((bucket) => bucket.counts[type.id]),
      })),
    }, true);
  }

  function renderDistributions() {
    renderBarList(
      document.getElementById('ruleTypeDistribution'),
      countRuleTypes(events),
      {
        emptyMessage: 'No rule matches in the cached event window.',
        onSelect: (item) => onDrillDown({ type: 'rules', rule_type: item.id }),
      },
    );
    renderBarList(
      document.getElementById('outcomeDistribution'),
      countMatchOutcomes(events),
      {
        emptyMessage: 'No matched-request outcomes in the cached event window.',
        onSelect: (item) => onDrillDown({ type: 'rules', status: item.id }),
      },
    );
  }

  function renderEvents() {
    renderTrend();
    renderDistributions();
  }

  return {
    updateEvents(nextEvents) {
      events = Array.isArray(nextEvents) ? nextEvents : [];
      if (updateTimer) return;
      updateTimer = window.setTimeout(() => {
        updateTimer = null;
        renderEvents();
      }, 100);
    },
    updateDiagnostics(diag) {
      const scripts = rankScripts(diag && diag.scripts).slice(0, 8);
      renderBarList(
        document.getElementById('scriptHitRanking'),
        scripts.map((script) => ({ ...script, value: script.hits, color: script.enabled ? '#4D9FFF' : '#5C6874' })),
        {
          emptyMessage: 'No rule scripts configured.',
          onSelect: (script) => onDrillDown({ type: 'rules', script: script.name }),
          meta: (script) => `${script.enabled ? 'enabled' : 'disabled'} · ${script.rules} rules`,
        },
      );
    },
    refresh() {
      if (updateTimer) {
        window.clearTimeout(updateTimer);
        updateTimer = null;
      }
      renderEvents();
    },
    resize() {
      if (trendChart) trendChart.resize();
    },
  };
}
