const REPO_URL = 'https://github.com/danReynolds/dart-sqlite-bench';

const LIB_META = {
  sqlite3: {
    colorVar: 'var(--c-sqlite3)',
    hex: '#475569',
    shortModel: 'sync FFI',
    reactive: false,
    encryption: false,
    web: 'Yes (WASM)',
    adapterFile: 'sqlite3_adapter.dart',
    pubUrl: 'https://pub.dev/packages/sqlite3',
  },
  sqflite_ffi: {
    colorVar: 'var(--c-sqflite_ffi)',
    hex: '#d97706',
    shortModel: '1 isolate',
    reactive: false,
    encryption: false,
    web: 'Sibling pkg',
    adapterFile: 'sqflite_ffi_adapter.dart',
    pubUrl: 'https://pub.dev/packages/sqflite_common_ffi',
  },
  drift: {
    colorVar: 'var(--c-drift)',
    hex: '#2563eb',
    shortModel: 'bg isolate',
    reactive: true,
    encryption: false,
    web: 'Yes (WASM)',
    adapterFile: 'drift_adapter.dart',
    pubUrl: 'https://pub.dev/packages/drift',
  },
  sqlite_async: {
    colorVar: 'var(--c-sqlite_async)',
    hex: '#7c3aed',
    shortModel: 'isolate pool',
    reactive: true,
    encryption: false,
    web: 'Yes (WASM)',
    adapterFile: 'sqlite_async_adapter.dart',
    pubUrl: 'https://pub.dev/packages/sqlite_async',
  },
  resqlite: {
    colorVar: 'var(--c-resqlite)',
    hex: '#059669',
    shortModel: 'native pool',
    reactive: true,
    encryption: true,
    web: 'Native only',
    adapterFile: 'resqlite_adapter.dart',
    pubUrl: 'https://pub.dev/packages/resqlite',
  },
};

const state = {
  manifest: null,
  data: null,
  metric: 'median', // 'median' | 'rss' | 'cv'
  baseline: 'fastest', // 'fastest' | 'fastest_async' | 'sqlite3' | 'drift' | 'sqflite_ffi'
  selectedWorkload: 'ui_jank_heavy_scan',
};

function fmtMs(v) {
  if (v == null || !Number.isFinite(v)) return '-';
  return `${v >= 100 ? v.toFixed(1) : v.toFixed(2)} ms`;
}

function fmtRss(v) {
  if (v == null || !Number.isFinite(v)) return '-';
  return `${v.toFixed(1)} MB`;
}

function fmtRatio(ratio) {
  if (ratio == null || !Number.isFinite(ratio)) return '-';
  if (ratio < 10) return `${ratio.toFixed(2)}×`;
  return `${ratio.toFixed(1)}×`;
}

function libColor(id) {
  return (LIB_META[id] && LIB_META[id].colorVar) || '#64748b';
}

function isDark() {
  return document.documentElement.getAttribute('data-theme') === 'dark';
}

function heatStyle(ratio) {
  if (ratio == null || !Number.isFinite(ratio)) return '';
  const dark = isDark();
  if (ratio <= 1.05) {
    return dark
      ? 'background:rgba(16,185,129,0.22);color:#6ee7b7;'
      : 'background:#dcfce7;color:#166534;';
  }
  if (ratio <= 1.6) {
    return dark
      ? 'background:rgba(52,211,153,0.12);color:#a7f3d0;'
      : 'background:#ecfdf5;color:#065f46;';
  }
  if (ratio <= 2.6) {
    return dark
      ? 'background:rgba(251,191,36,0.16);color:#fde68a;'
      : 'background:#fef9c3;color:#854d0e;';
  }
  if (ratio <= 4.5) {
    return dark
      ? 'background:rgba(249,115,22,0.20);color:#fdba74;'
      : 'background:#ffedd5;color:#9a3412;';
  }
  return dark
    ? 'background:rgba(244,63,94,0.22);color:#fda4af;'
    : 'background:#fee2e2;color:#991b1b;';
}

function getMetricValue(row, metric) {
  if (!row || row.status !== 'ok') return null;
  if (metric === 'median') return row.primary_stats_ms.median;
  if (metric === 'rss') return row.peak_rss_mb.median;
  if (metric === 'cv') return row.primary_stats_ms.cv_percent;
  return null;
}

function formatMetricCell(val, metric) {
  if (val == null) return 'N/A';
  if (metric === 'median') return fmtMs(val);
  if (metric === 'rss') return fmtRss(val);
  return `${val.toFixed(1)}%`;
}

function initTheme() {
  const saved = localStorage.getItem('dsb-theme');
  if (saved) {
    document.documentElement.setAttribute('data-theme', saved);
  }
  document.getElementById('themeToggle').addEventListener('click', () => {
    const next = isDark() ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', next);
    localStorage.setItem('dsb-theme', next);
    renderAll();
  });
}

function initControls() {
  document.getElementById('metricSwitch').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-metric]');
    if (!btn) return;
    state.metric = btn.dataset.metric;
    for (const b of document.querySelectorAll('#metricSwitch button')) {
      b.classList.toggle('active', b === btn);
    }
    renderMatrix();
  });

  document.getElementById('baselineSwitch').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-baseline]');
    if (!btn) return;
    state.baseline = btn.dataset.baseline;
    for (const b of document.querySelectorAll('#baselineSwitch button')) {
      b.classList.toggle('active', b === btn);
    }
    renderMatrix();
  });

  document.getElementById('copyCmdBtn').addEventListener('click', async () => {
    const text = document.getElementById('reproCmd').textContent;
    try {
      await navigator.clipboard.writeText(text);
      const btn = document.getElementById('copyCmdBtn');
      btn.textContent = 'Copied!';
      setTimeout(() => (btn.textContent = 'Copy commands'), 1400);
    } catch (_) {}
  });
}

async function loadDataset(file) {
  const res = await fetch(file);
  if (!res.ok) throw new Error(`Failed to fetch ${file}: ${res.status}`);
  state.data = await res.json();
  if (
    !state.data.workloads.some((w) => w.id === state.selectedWorkload) &&
    state.data.workloads.length > 0
  ) {
    state.selectedWorkload = state.data.workloads[0].id;
  }
  renderAll();
}

function renderAll() {
  if (!state.data) return;
  renderHeaderMeta();
  renderKpis();
  renderPareto();
  renderMatrix();
  renderDrilldown();
  renderPlatformTable();
}

function renderHeaderMeta() {
  const { environment, repeats, adapters } = state.data;
  const allParity = Object.values(adapters).every(
    (a) => a.pragmas && a.pragmas.matches_standard === true,
  );
  const pill = document.getElementById('parityPill');
  pill.textContent = allParity
    ? '100% PRAGMA Parity Verified'
    : 'PRAGMA Parity Diff Detected';
  pill.className = allParity ? 'pill pill-ok' : 'pill';

  document.getElementById('modePill').textContent =
    `Untraced AOT · ${repeats} Interleaved Repeats · Fresh Process`;

  const date = (environment.generated_at || '').slice(0, 10);
  const dartShort = (environment.dart_version || '').split(' ')[0];
  document.getElementById('envMeta').textContent =
    `Dart ${dartShort} · ${environment.cpu} (${environment.cores} cores) · ${date}`;
}

function renderKpis() {
  const { results } = state.data;
  const pk = results.point_select_pk || [];
  const scan = results.large_payload_scan || [];
  const jank = results.ui_jank_heavy_scan || [];
  const reactive = results.reactive_fanout || [];

  const fastestOf = (rows) =>
    rows
      .filter((r) => r.status === 'ok')
      .sort((a, b) => a.primary_stats_ms.median - b.primary_stats_ms.median)[0];

  const pkBest = fastestOf(pk);
  const scanBest = fastestOf(scan);
  const jankBest = fastestOf(jank);
  const reactiveBest = fastestOf(reactive);

  const cards = [
    pkBest && {
      kicker: 'Fastest Single-Row Micro-Lookup',
      val: fmtMs(pkBest.primary_stats_ms.median),
      lib: pkBest.adapter_id,
      sub: '1,000 PK selects · sync FFI avoids isolate hop',
    },
    scanBest && {
      kicker: 'Fastest 10 × 1 MB Payload Scan',
      val: fmtMs(scanBest.primary_stats_ms.median),
      lib: scanBest.adapter_id,
      sub: 'Zero-copy flat buffer beats sync & async peers',
    },
    jankBest && {
      kicker: 'Lowest Main-Isolate UI Stall',
      val: fmtMs(jankBest.primary_stats_ms.median),
      lib: jankBest.adapter_id,
      sub: `5 × 25k-row scan · ${fmtRss(jankBest.peak_rss_mb.median)} peak RSS`,
    },
    reactiveBest && {
      kicker: 'Fastest Reactive Stream Fanout',
      val: fmtMs(reactiveBest.primary_stats_ms.median),
      lib: reactiveBest.adapter_id,
      sub: '50 live watched queries × 50 targeted updates',
    },
  ].filter(Boolean);

  document.getElementById('kpiGrid').innerHTML = cards
    .map(
      (c) => `
      <div class="kpi">
        <div class="kpi-kicker">${c.kicker}</div>
        <div class="kpi-value">
          <span>${c.val}</span>
          <span class="kpi-badge" style="background:${libColor(c.lib)}">${c.lib}</span>
        </div>
        <div class="kpi-sub">${c.sub}</div>
      </div>`,
    )
    .join('');
}

function renderPareto() {
  const rows = (state.data.results.ui_jank_heavy_scan || []).filter(
    (r) => r.status === 'ok',
  );
  const legendEl = document.getElementById('paretoLegend');
  legendEl.innerHTML = rows
    .map(
      (r) => `
      <span class="legend-item">
        <span class="swatch" style="background:${libColor(r.adapter_id)}"></span>
        ${r.adapter_id}
      </span>`,
    )
    .join('');

  const W = 980;
  const H = 360;
  const pad = { top: 26, right: 44, bottom: 52, left: 66 };
  const plotW = W - pad.left - pad.right;
  const plotH = H - pad.top - pad.bottom;

  const maxX = Math.max(...rows.map((r) => r.elapsed_stats_ms.median), 50) * 1.16;
  const maxY = Math.max(...rows.map((r) => r.primary_stats_ms.median), 18.5) * 1.15;

  const sx = (x) => pad.left + (x / maxX) * plotW;
  const sy = (y) => pad.top + plotH - (y / maxY) * plotH;
  const sr = (rss) => Math.max(9, Math.min(24, Math.sqrt(rss) * 1.9));

  const gridColor = isDark() ? '#1f2937' : '#e2e8f0';
  const axisColor = isDark() ? '#94a3b8' : '#64748b';
  const labelColor = isDark() ? '#f8fafc' : '#0f172a';
  const sweetFill = isDark() ? 'rgba(16,185,129,0.08)' : 'rgba(16,185,129,0.07)';

  const xTicks = 5;
  const yTicks = 5;
  const gridLines = [];

  for (let i = 0; i <= xTicks; i++) {
    const val = (maxX / xTicks) * i;
    const x = sx(val);
    gridLines.push(
      `<line x1="${x}" y1="${pad.top}" x2="${x}" y2="${pad.top + plotH}" stroke="${gridColor}" stroke-width="1"/>`,
      `<text x="${x}" y="${pad.top + plotH + 20}" text-anchor="middle" fill="${axisColor}" font-size="11" font-family="var(--font-mono)">${val.toFixed(0)} ms</text>`,
    );
  }
  for (let i = 0; i <= yTicks; i++) {
    const val = (maxY / yTicks) * i;
    const y = sy(val);
    gridLines.push(
      `<line x1="${pad.left}" y1="${y}" x2="${pad.left + plotW}" y2="${y}" stroke="${gridColor}" stroke-width="1"/>`,
      `<text x="${pad.left - 10}" y="${y + 4}" text-anchor="end" fill="${axisColor}" font-size="11" font-family="var(--font-mono)">${val.toFixed(1)}</text>`,
    );
  }

  const y60 = sy(16.6);
  const y120 = sy(8.3);

  const coords = rows.map((r) => ({
    r,
    cx: sx(r.elapsed_stats_ms.median),
    cy: sy(r.primary_stats_ms.median),
    rad: sr(r.peak_rss_mb.median),
  }));

  const points = coords
    .map((pt) => {
      const { r, cx, cy, rad } = pt;
      const color = libColor(r.adapter_id);
      const hasCloseNeighborAbove = coords.some(
        (other) =>
          other !== pt &&
          Math.abs(other.cx - cx) < 72 &&
          other.cy < cy &&
          cy - other.cy < 48,
      );
      const hasCloseNeighborBelow = coords.some(
        (other) =>
          other !== pt &&
          Math.abs(other.cx - cx) < 72 &&
          other.cy > cy &&
          other.cy - cy < 48,
      );
      let labelX = cx;
      let labelY = Math.max(pad.top + 12, cy - rad - 8);
      let anchor = 'middle';
      if (hasCloseNeighborAbove) {
        labelY = Math.min(pad.top + plotH - 8, cy + rad + 15);
      } else if (hasCloseNeighborBelow) {
        labelX = cx - 4;
        labelY = Math.max(pad.top + 12, cy - rad - 9);
      }
      return `
        <g class="pareto-dot" data-id="${r.adapter_id}" style="cursor:pointer">
          <circle cx="${cx}" cy="${cy}" r="${rad}" fill="${color}" fill-opacity="0.22" stroke="${color}" stroke-width="2.5"/>
          <circle cx="${cx}" cy="${cy}" r="3.5" fill="${color}" pointer-events="none"/>
          <text x="${labelX}" y="${labelY}" text-anchor="${anchor}" fill="${labelColor}" font-size="12" font-weight="700" font-family="var(--font-mono)" pointer-events="none">${r.adapter_id}</text>
        </g>`;
    })
    .join('');

  const svg = `
    <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Throughput versus UI-thread jank scatter plot">
      <rect x="${pad.left}" y="${y120}" width="${plotW}" height="${pad.top + plotH - y120}" fill="${sweetFill}"/>
      ${gridLines.join('')}
      <line x1="${pad.left}" y1="${y60}" x2="${pad.left + plotW}" y2="${y60}" stroke="#e11d48" stroke-width="1.5" stroke-dasharray="6 4"/>
      <text x="${pad.left + 10}" y="${y60 - 6}" text-anchor="start" fill="#e11d48" font-size="11" font-weight="700">16.6 ms — 60 fps frame drop threshold</text>
      <line x1="${pad.left}" y1="${y120}" x2="${pad.left + plotW}" y2="${y120}" stroke="#d97706" stroke-width="1.5" stroke-dasharray="4 4"/>
      <text x="${pad.left + 10}" y="${y120 - 6}" text-anchor="start" fill="#d97706" font-size="11" font-weight="700">8.3 ms — 120 fps ProMotion threshold</text>
      <text x="${pad.left + plotW - 10}" y="${pad.top + plotH - 12}" text-anchor="end" fill="#059669" font-size="11" font-weight="700">120 fps safe zone (low stall)</text>
      ${points}
      <text x="${pad.left + plotW / 2}" y="${H - 10}" text-anchor="middle" fill="${axisColor}" font-size="12" font-weight="600">← faster — Total Elapsed Scan Time (ms)</text>
      <text transform="rotate(-90)" x="${-(pad.top + plotH / 2)}" y="18" text-anchor="middle" fill="${axisColor}" font-size="12" font-weight="600">← smoother — Max Main-Isolate UI Stall (ms)</text>
    </svg>`;

  const wrap = document.getElementById('paretoChart');
  wrap.innerHTML = svg;

  const tooltip = document.getElementById('paretoTooltip');
  const stage = wrap.parentElement;
  const byId = Object.fromEntries(rows.map((r) => [r.adapter_id, r]));

  for (const g of wrap.querySelectorAll('.pareto-dot')) {
    g.addEventListener('mouseenter', (ev) => {
      const r = byId[g.dataset.id];
      tooltip.innerHTML = `
        <strong>${r.display_name}</strong> (${r.execution_model})<br/>
        Max UI stall: <strong>${fmtMs(r.primary_stats_ms.median)}</strong><br/>
        Scan elapsed: <strong>${fmtMs(r.elapsed_stats_ms.median)}</strong><br/>
        Peak RSS: <strong>${fmtRss(r.peak_rss_mb.median)}</strong>`;
      tooltip.hidden = false;
      positionTooltip(ev, stage, tooltip);
    });
    g.addEventListener('mousemove', (ev) => positionTooltip(ev, stage, tooltip));
    g.addEventListener('mouseleave', () => (tooltip.hidden = true));
    g.addEventListener('click', () => {
      state.selectedWorkload = 'ui_jank_heavy_scan';
      renderDrilldown();
      document.getElementById('drilldown').scrollIntoView({ behavior: 'smooth' });
    });
  }
}

function positionTooltip(ev, container, tooltip) {
  const rect = container.getBoundingClientRect();
  let x = ev.clientX - rect.left + 14;
  let y = ev.clientY - rect.top - 12;
  if (x + 220 > rect.width) x = ev.clientX - rect.left - 220;
  if (y < 0) y = 8;
  tooltip.style.left = `${x}px`;
  tooltip.style.top = `${y}px`;
}

function renderMatrix() {
  const { adapters, workloads, results } = state.data;
  const adapterIds = Object.keys(adapters);

  const headerCells = adapterIds
    .map((id) => {
      const a = adapters[id];
      const meta = LIB_META[id] || {};
      return `
        <th>
          <span class="lib-col-head">
            <span class="lib-col-name">
              <span class="swatch" style="background:${libColor(id)}"></span>
              ${id}
            </span>
            <span class="lib-col-sub">${a.package_version} · ${meta.shortModel || ''}</span>
          </span>
        </th>`;
    })
    .join('');

  const bodyRows = workloads
    .map((w) => {
      const rows = results[w.id] || [];
      const byId = Object.fromEntries(rows.map((r) => [r.adapter_id, r]));

      let baseVal = null;
      const okVals = rows
        .map((r) => ({ id: r.adapter_id, val: getMetricValue(r, state.metric) }))
        .filter((x) => x.val != null && x.val > 0);

      if (state.baseline === 'fastest') {
        if (okVals.length) baseVal = Math.min(...okVals.map((x) => x.val));
      } else if (state.baseline === 'fastest_async') {
        const asyncVals = okVals.filter((x) => x.id !== 'sqlite3');
        if (asyncVals.length) baseVal = Math.min(...asyncVals.map((x) => x.val));
      } else {
        const chosen = okVals.find((x) => x.id === state.baseline);
        baseVal = chosen ? chosen.val : (okVals.length ? Math.min(...okVals.map((x) => x.val)) : null);
      }

      const cells = adapterIds
        .map((id) => {
          const r = byId[id];
          const val = getMetricValue(r, state.metric);
          if (val == null) {
            return `<td><span class="cell-na">N/A</span></td>`;
          }
          const ratio = baseVal && baseVal > 0 ? val / baseVal : null;
          return `
            <td>
              <span class="cell-box" style="${heatStyle(ratio)}">
                <span class="cell-val">${formatMetricCell(val, state.metric)}</span>
                <span class="cell-ratio">${fmtRatio(ratio)}</span>
              </span>
            </td>`;
        })
        .join('');

      const selectedClass = w.id === state.selectedWorkload ? 'selected-row' : '';
      return `
        <tr data-workload="${w.id}" class="${selectedClass}">
          <td>
            <span class="w-title">${w.title}</span>
            <span class="w-cat">${w.category}</span>
          </td>
          ${cells}
        </tr>`;
    })
    .join('');

  const table = document.getElementById('matrixTable');
  table.innerHTML = `
    <thead>
      <tr>
        <th>Workload</th>
        ${headerCells}
      </tr>
    </thead>
    <tbody>${bodyRows}</tbody>`;

  for (const tr of table.querySelectorAll('tbody tr')) {
    tr.addEventListener('click', () => {
      state.selectedWorkload = tr.dataset.workload;
      renderMatrix();
      renderDrilldown();
      document.getElementById('drilldown').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
  }
}

function renderDrilldown() {
  const { workloads, results } = state.data;
  const spec = workloads.find((w) => w.id === state.selectedWorkload) || workloads[0];
  const rows = results[spec.id] || [];

  document.getElementById('drillTitle').textContent = spec.title;
  document.getElementById('drillDesc').textContent = spec.description;

  const tabsEl = document.getElementById('workloadTabs');
  tabsEl.innerHTML = workloads
    .map(
      (w) => `
      <button type="button" class="workload-tab ${w.id === spec.id ? 'active' : ''}" data-w="${w.id}">
        ${w.title}
      </button>`,
    )
    .join('');
  for (const btn of tabsEl.querySelectorAll('button')) {
    btn.addEventListener('click', () => {
      state.selectedWorkload = btn.dataset.w;
      renderMatrix();
      renderDrilldown();
    });
  }

  // Horizontal bar + IQR whisker + raw repeat dots SVG
  const okRows = rows.filter((r) => r.status === 'ok');
  const maxVal = Math.max(
    ...okRows.flatMap((r) => r.samples_ms || [r.primary_stats_ms.max]),
    1,
  ) * 1.15;

  const W = 560;
  const rowH = 44;
  const pad = { top: 14, right: 76, bottom: 26, left: 108 };
  const H = pad.top + rows.length * rowH + pad.bottom;
  const barW = W - pad.left - pad.right;
  const sx = (v) => pad.left + (v / maxVal) * barW;

  const textCol = isDark() ? '#f8fafc' : '#0f172a';
  const mutedCol = isDark() ? '#94a3b8' : '#64748b';
  const gridCol = isDark() ? '#1f2937' : '#e2e8f0';

  const bars = rows
    .map((r, idx) => {
      const y = pad.top + idx * rowH;
      const cy = y + 18;
      const color = libColor(r.adapter_id);
      if (r.status !== 'ok') {
        return `
          <text x="${pad.left - 10}" y="${cy + 4}" text-anchor="end" fill="${mutedCol}" font-size="12" font-family="var(--font-mono)">${r.adapter_id}</text>
          <text x="${pad.left + 8}" y="${cy + 4}" fill="${mutedCol}" font-size="11.5" font-family="var(--font-mono)">N/A (${r.unsupported_reason || 'unsupported'})</text>`;
      }
      const med = r.primary_stats_ms.median;
      const q1 = r.primary_stats_ms.q1;
      const q3 = r.primary_stats_ms.q3;
      const wMed = Math.max(2, sx(med) - pad.left);
      const dots = (r.samples_ms || [])
        .map(
          (s) =>
            `<circle cx="${sx(s)}" cy="${cy}" r="3.4" fill="${textCol}" fill-opacity="0.72" stroke="${isDark() ? '#0b1120' : '#ffffff'}" stroke-width="1"/>`,
        )
        .join('');
      return `
        <text x="${pad.left - 10}" y="${cy + 4}" text-anchor="end" fill="${textCol}" font-size="12" font-weight="600" font-family="var(--font-mono)">${r.adapter_id}</text>
        <rect x="${pad.left}" y="${y + 7}" width="${wMed}" height="22" rx="5" fill="${color}" fill-opacity="0.28" stroke="${color}" stroke-width="1.5"/>
        <line x1="${sx(q1)}" y1="${cy}" x2="${sx(q3)}" y2="${cy}" stroke="${color}" stroke-width="3"/>
        ${dots}
        <text x="${sx(Math.max(med, r.primary_stats_ms.max)) + 8}" y="${cy + 4}" fill="${textCol}" font-size="11.5" font-weight="700" font-family="var(--font-mono)">${fmtMs(med)}</text>`;
    })
    .join('');

  document.getElementById('drillChart').innerHTML = `
    <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Distribution chart for ${spec.title}">
      <line x1="${pad.left}" y1="${pad.top}" x2="${pad.left}" y2="${H - pad.bottom}" stroke="${gridCol}" stroke-width="1.5"/>
      ${bars}
    </svg>`;

  const baseSqlite3 = okRows.find((r) => r.adapter_id === 'sqlite3');
  const detailBody = rows
    .map((r) => {
      const meta = LIB_META[r.adapter_id] || {};
      const link = meta.adapterFile
        ? `<a class="adapter-link" href="${REPO_URL}/blob/main/lib/src/adapters/${meta.adapterFile}" target="_blank" rel="noopener">source ↗</a>`
        : '-';
      if (r.status !== 'ok') {
        return `
          <tr>
            <td class="mono"><span class="lib-inline"><span class="swatch" style="background:${libColor(r.adapter_id)}"></span><strong>${r.adapter_id}</strong></span></td>
            <td colspan="5" style="text-align:center;color:var(--text-soft)">N/A</td>
            <td>${link}</td>
          </tr>`;
      }
      const s = r.primary_stats_ms;
      const ratio =
        baseSqlite3 && baseSqlite3.primary_stats_ms.median > 0
          ? fmtRatio(s.median / baseSqlite3.primary_stats_ms.median)
          : '-';
      return `
        <tr>
          <td class="mono">
            <span class="lib-inline">
              <span class="swatch" style="background:${libColor(r.adapter_id)}"></span>
              <strong>${r.adapter_id}</strong>
            </span>
          </td>
          <td class="mono"><strong>${fmtMs(s.median)}</strong></td>
          <td class="mono">${fmtMs(s.iqr)}</td>
          <td class="mono">${s.cv_percent.toFixed(1)}%</td>
          <td class="mono">${fmtRss(r.peak_rss_mb.median)}</td>
          <td class="mono">${spec.is_jank_metric ? fmtMs(r.elapsed_stats_ms.median) : ratio}</td>
          <td>${link}</td>
        </tr>`;
    })
    .join('');

  document.getElementById('drillTable').innerHTML = `
    <thead>
      <tr>
        <th>Library</th>
        <th>Median</th>
        <th>IQR</th>
        <th>CV%</th>
        <th>Peak RSS</th>
        <th>${spec.is_jank_metric ? 'Scan Time' : 'vs sqlite3'}</th>
        <th>Adapter</th>
      </tr>
    </thead>
    <tbody>${detailBody}</tbody>`;
}

function renderPlatformTable() {
  const { adapters } = state.data;
  const rows = Object.entries(adapters)
    .map(([id, a]) => {
      const m = LIB_META[id] || {};
      const p = a.pragmas || {};
      const parityTag = p.matches_standard
        ? '<span class="tag tag-yes">PARITY OK</span>'
        : '<span class="tag tag-no">DIFF</span>';
      return `
        <tr>
          <td class="mono">
            <span class="lib-inline">
              <span class="swatch" style="background:${libColor(id)}"></span>
              <a href="${m.pubUrl || '#'}" target="_blank" rel="noopener"><strong>${a.display_name}</strong></a>
              <span style="color:var(--text-soft)">${a.package_version}</span>
            </span>
          </td>
          <td style="text-align:left">${a.execution_model}</td>
          <td class="mono">${p.sqlite_version || '-'}</td>
          <td>${parityTag}</td>
          <td><span class="tag ${m.reactive ? 'tag-yes' : 'tag-no'}">${m.reactive ? 'Built-in' : 'No'}</span></td>
          <td><span class="tag ${m.encryption ? 'tag-yes' : 'tag-no'}">${m.encryption ? 'Built-in' : 'Separate'}</span></td>
          <td><span class="tag ${m.web && m.web.startsWith('Yes') ? 'tag-yes' : 'tag-no'}">${m.web || '-'}</span></td>
          <td><a class="adapter-link" href="${REPO_URL}/blob/main/lib/src/adapters/${m.adapterFile}" target="_blank" rel="noopener">Audit ↗</a></td>
        </tr>`;
    })
    .join('');

  document.getElementById('platformTable').innerHTML = `
    <thead>
      <tr>
        <th>Library</th>
        <th style="text-align:left">Execution Model</th>
        <th>SQLite</th>
        <th>PRAGMAs</th>
        <th>Reactive</th>
        <th>Encryption</th>
        <th>Web / WASM</th>
        <th>Adapter</th>
      </tr>
    </thead>
    <tbody>${rows}</tbody>`;
}

async function boot() {
  initTheme();
  initControls();
  const res = await fetch('data/manifest.json');
  state.manifest = await res.json();
  const select = document.getElementById('datasetSelect');
  select.innerHTML = state.manifest.datasets
    .map((d) => `<option value="${d.file}">${d.label}</option>`)
    .join('');
  select.addEventListener('change', () => loadDataset(select.value));

  if (state.manifest.datasets.length > 0) {
    await loadDataset(state.manifest.datasets[0].file);
  }
}

boot().catch((err) => {
  document.querySelector('main').innerHTML =
    `<div class="card"><h2>Failed to load benchmark data</h2><pre>${err}</pre></div>`;
});
