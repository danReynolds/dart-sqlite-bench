const REPO_URL = 'https://github.com/danReynolds/dart-sqlite-bench';

const LIB_META = {
  sqlite3: {
    colorVar: 'var(--c-sqlite3)',
    shortModel: 'sync FFI',
    reactive: false,
    encryption: false,
    web: 'Yes (WASM)',
    adapterFile: 'sqlite3_adapter.dart',
    pubUrl: 'https://pub.dev/packages/sqlite3',
    pipe: 'Main Isolate → FFI → C SQLite',
    archBlurb: 'Zero isolate hops or message serialization. Every call runs directly on the caller thread.',
    archTradeoff: 'Fastest micro-queries · Blocks UI on heavy scans',
  },
  sqflite_ffi: {
    colorVar: 'var(--c-sqflite_ffi)',
    shortModel: '1 isolate',
    reactive: false,
    encryption: false,
    web: 'Sibling pkg',
    adapterFile: 'sqflite_ffi_adapter.dart',
    pubUrl: 'https://pub.dev/packages/sqflite_common_ffi',
    pipe: 'Main ⇄ 1 Dart Isolate → Map rows',
    archBlurb: 'Classic sqflite API backed by a single worker isolate; every query returns List<Map> values.',
    archTradeoff: 'Familiar API · Single queue + map codec cost',
  },
  drift: {
    colorVar: 'var(--c-drift)',
    shortModel: 'bg isolate',
    reactive: true,
    encryption: false,
    web: 'Yes (WASM)',
    adapterFile: 'drift_adapter.dart',
    pubUrl: 'https://pub.dev/packages/drift',
    pipe: 'Main ⇄ Bg Isolate + Stream Engine',
    archBlurb: 'Typed Dart SQL/ORM with background isolate execution, migrations, and table-scoped watch streams.',
    archTradeoff: 'Best ORM + Web/WASM · Isolate serialization tax',
  },
  sqlite_async: {
    colorVar: 'var(--c-sqlite_async)',
    shortModel: 'isolate pool',
    reactive: true,
    encryption: false,
    web: 'Yes (WASM)',
    adapterFile: 'sqlite_async_adapter.dart',
    pubUrl: 'https://pub.dev/packages/sqlite_async',
    pipe: 'Main ⇄ Dart Pool (1W + N Readers)',
    archBlurb: 'Pure-Dart WAL isolate pool separating concurrent readers from a serialized writer, plus watch().',
    archTradeoff: 'Raw SQL + Web/WASM · Dart SendPort copies',
  },
  resqlite: {
    colorVar: 'var(--c-resqlite)',
    shortModel: 'native pool',
    reactive: true,
    encryption: true,
    web: 'Native only',
    adapterFile: 'resqlite_adapter.dart',
    pubUrl: 'https://pub.dev/packages/resqlite',
    pipe: 'Main ⇄ Native C Pool + Flat Buffer',
    archBlurb: 'Native C reader/writer thread pool returning packed zero-copy flat buffers with SQLite3MC built in.',
    archTradeoff: 'Fastest async + lowest jank · Native only (no Web)',
  },
};

const WORKLOAD_NOTES = {
  point_select_pk: {
    scenario: '1,000 sequential primary-key lookups — like hydrating individual detail cards or user profiles one by one.',
    physics: 'Sync sqlite3 calls C in nanoseconds with zero isolate hops. Dart isolate pools pay ~20–25 µs per SendPort round-trip; resqlite\'s native C worker cuts that async hop cost by ~3.4×.',
    takeaway: 'Never blame SQLite for N+1 loops: batching into a single IN (...) query matters more than library choice on tiny lookups.',
  },
  range_scan_100: {
    scenario: '200 indexed range scans returning 100 rows each (20,000 rows total) — like scrolling feeds, chat histories, or inbox lists.',
    physics: 'Once a query returns 100+ rows, stepping row-by-row across Dart FFI and allocating Dart Maps becomes the bottleneck. Stepping in C into a packed flat buffer beats even synchronous sqlite3.',
    takeaway: 'List screens benefit more from compact row marshaling than from avoiding async boundaries.',
  },
  batch_insert_10k: {
    scenario: 'Bulk inserting 10,000 rows inside a single transaction — like initial sync, onboarding seed data, or offline cache hydration.',
    physics: 'Prepared statement reuse inside one WAL transaction keeps C-side SQLite screaming fast (~5.8–7.8 ms). Libraries that serialize every individual row through Map/JSON codecs pay a steep penalty.',
    takeaway: 'Always wrap bulk writes in a single transaction with prepared/batched statements.',
  },
  tx_single_inserts: {
    scenario: '200 separate write transactions (1 insert + commit each) — like saving individual user actions, taps, or audit events.',
    physics: 'With WAL + synchronous=NORMAL, commits stay fast, so the gap directly reflects per-transaction round-trip coordination between the main isolate and the writer connection.',
    takeaway: 'Coalesce rapid user edits into debounced transactions when possible.',
  },
  concurrent_reads_4x: {
    scenario: '4 simultaneous readers each firing 250 lookups (1,000 total) — like dashboard widgets fetching independent slices on screen load.',
    physics: 'Sync sqlite3 finishes fast because 2.5 ms of sequential C calls beats parallel isolate scheduling overhead on micro-queries. Among async libraries, lower per-call dispatch overhead dominates.',
    takeaway: 'Reader pools shine when queries are medium-to-heavy or running alongside active writes.',
  },
  mixed_rw_80_20: {
    scenario: '500 interleaved operations (80% reads, 20% writes) under WAL mode — like background sync writing while the user browses.',
    physics: 'WAL allows concurrent readers without blocking writers, so throughput reflects lock handoff plus per-op dispatch latency across the async bridge.',
    takeaway: 'WAL mode is non-negotiable for responsive mobile apps with background sync.',
  },
  large_payload_scan: {
    scenario: 'Reading 10 rows containing 1 MB binary blobs (10 MB total) — like cached thumbnails, offline documents, or local embeddings.',
    physics: 'Plot twist: resqlite (2.40 ms) beats synchronous sqlite3 (9.86 ms) by 4.1× because copying blobs once into a flat native buffer avoids repeated FFI allocation and Dart isolate cloning.',
    takeaway: 'Large blobs punish isolate message copying hard; zero-copy buffers make async faster than sync.',
  },
  reactive_fanout: {
    scenario: '50 live watched queries listening on the database while 50 targeted row updates commit — like reactive Riverpod/BLoC screens.',
    physics: 'Table-level invalidation wakes and re-runs more watchers per write, while tighter invalidation and faster async re-execution cut total end-to-end fanout time nearly in half.',
    takeaway: 'Keep reactive queries scoped narrowly; sqlite3 and sqflite_ffi require building your own stream layer.',
  },
  ui_jank_heavy_scan: {
    scenario: '5 heavy 25,000-row scans timed with a 4 ms main-isolate event-loop ticker — measuring actual Flutter frame drops (16.6 ms = 60 fps, 8.3 ms = 120 fps).',
    physics: 'Background Dart isolates still stall the main isolate 8–13.5 ms and spike RSS past 100 MB because SendPort deserializes 25,000 Dart Maps on the UI thread. Flat native buffers hold 2.33 ms and 47.6 MB.',
    takeaway: 'Off-thread SQL execution alone is not enough for 120 fps — zero-copy result delivery is the missing half.',
  },
};

const state = {
  manifest: null,
  data: null,
  metric: 'median', // 'median' | 'rss' | 'cv'
  baseline: 'fastest', // 'fastest' | 'fastest_async' | 'sqlite3' | 'drift' | 'sqflite_ffi'
  selectedWorkload: 'ui_jank_heavy_scan',
  raceWorkload: 'point_select_pk',
  raceSpeed: 'slow', // 'slow' | 'med' | 'real'
  raceRaf: null,
  simLib: 'resqlite',
  simRaf: null,
  versusA: 'resqlite',
  versusB: 'sqlite3',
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
    renderAll({ replayRace: false });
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

  document.getElementById('raceSpeedSwitch').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-speed]');
    if (!btn) return;
    const val = btn.dataset.speed;
    state.raceSpeed = val === '1' ? 'real' : val === '0.12' ? 'med' : 'slow';
    for (const b of document.querySelectorAll('#raceSpeedSwitch button')) {
      b.classList.toggle('active', b === btn);
    }
    startRaceAnimation();
  });

  document.getElementById('raceBtn').addEventListener('click', () => {
    startRaceAnimation();
  });

  document.getElementById('versusPresets').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-a]');
    if (!btn) return;
    state.versusA = btn.dataset.a;
    state.versusB = btn.dataset.b;
    document.getElementById('versusSelectA').value = state.versusA;
    document.getElementById('versusSelectB').value = state.versusB;
    renderVersus();
  });

  document.getElementById('versusSelectA').addEventListener('change', (e) => {
    state.versusA = e.target.value;
    renderVersus();
  });
  document.getElementById('versusSelectB').addEventListener('change', (e) => {
    state.versusB = e.target.value;
    renderVersus();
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
  if (
    !state.data.workloads.some((w) => w.id === state.raceWorkload) &&
    state.data.workloads.length > 0
  ) {
    state.raceWorkload = state.data.workloads[0].id;
  }
  populateVersusSelects();
  renderAll({ replayRace: true });
}

function populateVersusSelects() {
  const ids = Object.keys(state.data.adapters);
  const selA = document.getElementById('versusSelectA');
  const selB = document.getElementById('versusSelectB');
  const opts = ids.map((id) => `<option value="${id}">${id}</option>`).join('');
  selA.innerHTML = opts;
  selB.innerHTML = opts;
  if (!ids.includes(state.versusA)) state.versusA = ids[0];
  if (!ids.includes(state.versusB)) state.versusB = ids[1] || ids[0];
  selA.value = state.versusA;
  selB.value = state.versusB;
}

function renderAll({ replayRace = false } = {}) {
  if (!state.data) return;
  renderHeaderMeta();
  renderKpis();
  renderArchitectures();
  renderRaceSection({ replay: replayRace });
  renderJankSimulator();
  renderPareto();
  renderPlotTwists();
  renderVersus();
  renderMatrix();
  renderDrilldown();
  renderPlatformTable();
}

function renderArchitectures() {
  const { adapters } = state.data;
  const el = document.getElementById('archGrid');
  if (!el) return;
  el.innerHTML = Object.entries(adapters)
    .map(([id, a]) => {
      const m = LIB_META[id] || {};
      return `
        <article class="arch-card" style="--arch-color:${libColor(id)}">
          <div class="arch-head">
            <span class="arch-name">
              <span class="swatch" style="background:${libColor(id)}"></span>
              ${id}
            </span>
            <span class="arch-ver">${a.package_version}</span>
          </div>
          <div class="arch-pipe">${m.pipe || a.execution_model}</div>
          <p class="arch-body">${m.archBlurb || ''}</p>
          <div class="arch-foot">${m.archTradeoff || ''}</div>
        </article>`;
    })
    .join('');
}

function renderNarratorHtml(workloadId) {
  const note = WORKLOAD_NOTES[workloadId];
  if (!note) return '';
  return `
    <div class="narrator-grid">
      <div>
        <div class="narrator-label">The Scenario</div>
        <p class="narrator-text">${note.scenario}</p>
      </div>
      <div>
        <div class="narrator-label">Why This Happens</div>
        <p class="narrator-text">${note.physics}</p>
      </div>
      <div>
        <div class="narrator-label">Production Takeaway</div>
        <p class="narrator-text">${note.takeaway}</p>
      </div>
    </div>`;
}

function renderPlotTwists() {
  const el = document.getElementById('twistGrid');
  if (!el) return;
  const { results } = state.data;

  const findMed = (wId, libId) => {
    const row = (results[wId] || []).find((r) => r.adapter_id === libId && r.status === 'ok');
    return row ? row.primary_stats_ms.median : null;
  };

  const scanResq = findMed('large_payload_scan', 'resqlite');
  const scanSync = findMed('large_payload_scan', 'sqlite3');
  const scanDrift = findMed('large_payload_scan', 'drift');
  const scanRatio = scanResq && scanSync ? fmtRatio(scanSync / scanResq) : '4.1×';

  const reactResq = findMed('reactive_fanout', 'resqlite');
  const reactDrift = findMed('reactive_fanout', 'drift');
  const reactAsync = findMed('reactive_fanout', 'sqlite_async');
  const reactRatio = reactResq && reactDrift ? fmtRatio(reactDrift / reactResq) : '1.8×';

  el.innerHTML = `
    <article class="twist-card">
      <div class="twist-kicker">Plot Twist #1 · Large Payloads &amp; Range Scans</div>
      <h3>When an async pool beats synchronous FFI by ${scanRatio}</h3>
      <div class="twist-stats">
        <span class="twist-pill"><span class="swatch" style="background:var(--c-resqlite)"></span>resqlite ${fmtMs(scanResq)}</span>
        <span class="twist-pill"><span class="swatch" style="background:var(--c-sqlite3)"></span>sqlite3 (sync) ${fmtMs(scanSync)}</span>
        <span class="twist-pill"><span class="swatch" style="background:var(--c-drift)"></span>drift ${fmtMs(scanDrift)}</span>
      </div>
      <p>
        Wait — how can an <em>async</em> library beat direct synchronous C calls on 10 × 1 MB reads
        (and 200 × 100-row range scans)? Because crossing the FFI boundary per-row/per-cell and
        allocating Dart wrapper objects adds up fast. Stepping in C and handing back a single packed
        buffer flips the script completely.
      </p>
      <button type="button" class="twist-action" data-play-race="large_payload_scan">
        Watch the 10 MB scan race →
      </button>
    </article>

    <article class="twist-card">
      <div class="twist-kicker">Plot Twist #2 · Reactive UI Streams</div>
      <h3>50 live watched queries don't all need to re-run on every write</h3>
      <div class="twist-stats">
        <span class="twist-pill"><span class="swatch" style="background:var(--c-resqlite)"></span>resqlite ${fmtMs(reactResq)}</span>
        <span class="twist-pill"><span class="swatch" style="background:var(--c-drift)"></span>drift ${fmtMs(reactDrift)}</span>
        <span class="twist-pill"><span class="swatch" style="background:var(--c-sqlite_async)"></span>sqlite_async ${fmtMs(reactAsync)}</span>
      </div>
      <p>
        Real Flutter apps don't just query once — they keep dozens of live streams open across tabs,
        badges, and lists. With 50 active watchers and 50 targeted updates, fanout coordination and
        re-query overhead create a <strong>${reactRatio}–2.0×</strong> gap — while <code>sqlite3</code>
        and <code>sqflite_ffi</code> sit out entirely without a built-in stream engine.
      </p>
      <button type="button" class="twist-action" data-play-race="reactive_fanout">
        Watch the reactive fanout race →
      </button>
    </article>`;

  for (const btn of el.querySelectorAll('[data-play-race]')) {
    btn.addEventListener('click', () => {
      state.raceWorkload = btn.dataset.playRace;
      state.selectedWorkload = btn.dataset.playRace;
      renderRaceSection({ replay: true });
      renderMatrix();
      renderDrilldown();
      document.getElementById('race').scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }
}

function renderHeaderMeta() {
  const { environment, repeats, adapters } = state.data;
  const allParity = Object.values(adapters).every(
    (a) => a.pragmas && a.pragmas.matches_standard === true,
  );
  const pill = document.getElementById('parityPill');
  const pillText = document.getElementById('parityPillText');
  pillText.textContent = allParity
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
  const fastestOf = (rows) =>
    (rows || [])
      .filter((r) => r.status === 'ok')
      .sort((a, b) => a.primary_stats_ms.median - b.primary_stats_ms.median)[0];

  const pkBest = fastestOf(results.point_select_pk);
  const scanBest = fastestOf(results.large_payload_scan);
  const jankBest = fastestOf(results.ui_jank_heavy_scan);
  const reactiveBest = fastestOf(results.reactive_fanout);

  const cards = [
    pkBest && {
      workloadId: 'point_select_pk',
      kicker: 'Fastest Single-Row Micro-Lookup',
      val: fmtMs(pkBest.primary_stats_ms.median),
      lib: pkBest.adapter_id,
      sub: '1,000 PK selects · sync FFI avoids isolate hop',
    },
    scanBest && {
      workloadId: 'large_payload_scan',
      kicker: 'Fastest 10 × 1 MB Payload Scan',
      val: fmtMs(scanBest.primary_stats_ms.median),
      lib: scanBest.adapter_id,
      sub: 'Zero-copy flat buffer beats sync & async peers',
    },
    jankBest && {
      workloadId: 'ui_jank_heavy_scan',
      kicker: 'Lowest Main-Isolate UI Stall',
      val: fmtMs(jankBest.primary_stats_ms.median),
      lib: jankBest.adapter_id,
      sub: `5 × 25k-row scan · ${fmtRss(jankBest.peak_rss_mb.median)} peak RSS`,
    },
    reactiveBest && {
      workloadId: 'reactive_fanout',
      kicker: 'Fastest Reactive Stream Fanout',
      val: fmtMs(reactiveBest.primary_stats_ms.median),
      lib: reactiveBest.adapter_id,
      sub: '50 live watched queries × 50 targeted updates',
    },
  ].filter(Boolean);

  const grid = document.getElementById('kpiGrid');
  grid.innerHTML = cards
    .map(
      (c) => `
      <button type="button" class="kpi" data-jump="${c.workloadId}" style="--kpi-accent:${libColor(c.lib)}">
        <div class="kpi-kicker">${c.kicker}</div>
        <div class="kpi-value">
          <span>${c.val}</span>
          <span class="kpi-badge" style="background:${libColor(c.lib)}">${c.lib}</span>
        </div>
        <div class="kpi-sub">${c.sub}</div>
      </button>`,
    )
    .join('');

  for (const card of grid.querySelectorAll('.kpi[data-jump]')) {
    card.addEventListener('click', () => {
      state.selectedWorkload = card.dataset.jump;
      state.raceWorkload = card.dataset.jump;
      renderRaceSection({ replay: true });
      renderMatrix();
      renderDrilldown();
      document.getElementById('drilldown').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
  }
}

/* ===========================
 * LIVE BENCHMARK RACE TRACK
 * =========================== */
function renderRaceSection({ replay = false } = {}) {
  const { workloads, results } = state.data;
  const pillsEl = document.getElementById('raceWorkloadPills');
  pillsEl.innerHTML = workloads
    .map(
      (w) => `
      <button type="button" class="workload-tab ${w.id === state.raceWorkload ? 'active' : ''}" data-race-w="${w.id}">
        ${w.title}
      </button>`,
    )
    .join('');

  for (const btn of pillsEl.querySelectorAll('button')) {
    btn.addEventListener('click', () => {
      state.raceWorkload = btn.dataset.raceW;
      renderRaceSection({ replay: true });
    });
  }

  const narratorEl = document.getElementById('raceNarrator');
  if (narratorEl) {
    narratorEl.innerHTML = renderNarratorHtml(state.raceWorkload);
  }

  const rows = results[state.raceWorkload] || [];
  const okRows = rows
    .filter((r) => r.status === 'ok')
    .sort((a, b) => a.primary_stats_ms.median - b.primary_stats_ms.median);
  const fastestMs = okRows.length ? okRows[0].primary_stats_ms.median : 1;
  const rankMap = new Map(okRows.map((r, i) => [r.adapter_id, i + 1]));

  const lanesEl = document.getElementById('raceLanes');
  lanesEl.innerHTML = rows
    .map((r) => {
      const meta = LIB_META[r.adapter_id] || {};
      const color = libColor(r.adapter_id);
      if (r.status !== 'ok') {
        return `
          <div class="race-lane is-na" style="--lane-color:${color}">
            <div class="race-lane-top">
              <span class="race-lib">
                <span class="swatch" style="background:${color}"></span>
                ${r.adapter_id}
                <span class="race-model">${meta.shortModel || ''}</span>
              </span>
              <span class="race-na-note">N/A (${r.unsupported_reason || 'unsupported'})</span>
            </div>
            <div class="race-track"></div>
          </div>`;
      }
      const ms = r.primary_stats_ms.median;
      const rank = rankMap.get(r.adapter_id) || 0;
      const ratio = ms / fastestMs;
      const medal = rank === 1 ? '🥇 1st' : rank === 2 ? '🥈 2nd' : rank === 3 ? '🥉 3rd' : `#${rank}`;
      const badgeLabel = rank === 1 ? `${medal}` : `${medal} · ${fmtRatio(ratio)}`;

      return `
        <div class="race-lane" data-race-id="${r.adapter_id}" data-ms="${ms}" data-rank="${rank}" style="--lane-color:${color}">
          <div class="race-lane-top">
            <span class="race-lib">
              <span class="swatch" style="background:${color}"></span>
              ${r.adapter_id}
              <span class="race-model">${meta.shortModel || ''}</span>
            </span>
            <span class="race-stats">
              <span class="race-badge ${rank === 1 ? 'medal-1' : ''}" data-role="badge">${badgeLabel}</span>
              <span class="race-clock" data-role="clock">${fmtMs(ms)}</span>
            </span>
          </div>
          <div class="race-track">
            <div class="race-bar" data-role="bar" style="width:${replay ? 0 : 100}%"></div>
          </div>
        </div>`;
    })
    .join('');

  if (replay) {
    startRaceAnimation();
  } else {
    // Show finished state immediately (e.g. on theme switch)
    for (const lane of lanesEl.querySelectorAll('.race-lane[data-race-id]')) {
      const rank = Number(lane.dataset.rank);
      lane.classList.toggle('is-winner', rank === 1);
      lane.querySelector('[data-role="bar"]').style.width = '100%';
      lane.querySelector('[data-role="badge"]').classList.add('visible');
    }
  }
}

function startRaceAnimation() {
  if (state.raceRaf) {
    cancelAnimationFrame(state.raceRaf);
    state.raceRaf = null;
  }
  const lanes = Array.from(document.querySelectorAll('#raceLanes .race-lane[data-race-id]'));
  if (!lanes.length) return;

  const maxMs = Math.max(...lanes.map((l) => Number(l.dataset.ms)), 1);
  // Compute total visual duration so the slowest library finishes cleanly
  let visualTotalMs;
  if (state.raceSpeed === 'real') {
    visualTotalMs = Math.max(maxMs, 16);
  } else if (state.raceSpeed === 'med') {
    visualTotalMs = 950;
  } else {
    visualTotalMs = 2100;
  }

  for (const lane of lanes) {
    lane.classList.remove('is-winner');
    lane.querySelector('[data-role="bar"]').style.width = '0%';
    lane.querySelector('[data-role="badge"]').classList.remove('visible');
    lane.querySelector('[data-role="clock"]').textContent = '0.00 ms';
  }

  const btnLabel = document.getElementById('raceBtnLabel');
  btnLabel.textContent = 'Racing…';
  const start = performance.now();

  function tick(now) {
    const elapsedWall = now - start;
    const simMs = (elapsedWall / visualTotalMs) * maxMs;
    let allDone = true;

    for (const lane of lanes) {
      const targetMs = Number(lane.dataset.ms);
      const rank = Number(lane.dataset.rank);
      const pct = Math.min(1, simMs / targetMs);
      const bar = lane.querySelector('[data-role="bar"]');
      const clock = lane.querySelector('[data-role="clock"]');
      const badge = lane.querySelector('[data-role="badge"]');

      bar.style.width = `${(pct * 100).toFixed(2)}%`;
      if (pct >= 1) {
        clock.textContent = fmtMs(targetMs);
        badge.classList.add('visible');
        if (rank === 1) lane.classList.add('is-winner');
      } else {
        allDone = false;
        clock.textContent = fmtMs(simMs);
      }
    }

    if (!allDone) {
      state.raceRaf = requestAnimationFrame(tick);
    } else {
      state.raceRaf = null;
      btnLabel.textContent = 'Replay Race';
    }
  }

  state.raceRaf = requestAnimationFrame(tick);
}

/* ===========================
 * 120 FPS UI-THREAD FEEL SIM
 * =========================== */
function renderJankSimulator() {
  const jankRows = (state.data.results.ui_jank_heavy_scan || []).filter((r) => r.status === 'ok');
  if (!jankRows.length) return;

  if (!jankRows.some((r) => r.adapter_id === state.simLib)) {
    state.simLib = jankRows[0].adapter_id;
  }

  const picker = document.getElementById('jankSimPicker');
  picker.innerHTML = jankRows
    .map(
      (r) => `
      <button type="button" class="sim-pill ${r.adapter_id === state.simLib ? 'active' : ''}" data-sim-lib="${r.adapter_id}">
        <span class="swatch" style="background:${libColor(r.adapter_id)};width:8px;height:8px"></span>
        ${r.adapter_id}
      </button>`,
    )
    .join('');

  for (const btn of picker.querySelectorAll('button')) {
    btn.addEventListener('click', () => {
      state.simLib = btn.dataset.simLib;
      renderJankSimulator();
    });
  }

  const row = jankRows.find((r) => r.adapter_id === state.simLib) || jankRows[0];
  const stallMs = row.primary_stats_ms.median;
  const elapsedMs = row.elapsed_stats_ms.median;
  const rssMb = row.peak_rss_mb.median;

  const badge = document.getElementById('jankSimBadge');
  badge.classList.remove('is-warn', 'is-jank');
  if (stallMs <= 8.3) {
    badge.textContent = `${fmtMs(stallMs)} · 120 fps safe`;
  } else if (stallMs <= 16.6) {
    badge.textContent = `${fmtMs(stallMs)} · Drops 120 fps`;
    badge.classList.add('is-warn');
  } else {
    badge.textContent = `${fmtMs(stallMs)} · Drops 60 fps`;
    badge.classList.add('is-jank');
  }

  document.getElementById('jankSim').style.setProperty('--sim-color', libColor(row.adapter_id));
  document.getElementById('jankSimDesc').innerHTML =
    `Simulating <strong>${row.adapter_id}</strong>'s real <code>${fmtMs(stallMs)}</code> max main-isolate stall during 5 × 25k-row scans.`;
  document.getElementById('jankSimReadout').innerHTML =
    `<span>Scan: <strong>${fmtMs(elapsedMs)}</strong></span><span>Peak RSS: <strong>${fmtRss(rssMb)}</strong></span>`;

  // Build 26 live frame-time bars if not present
  const barsEl = document.getElementById('jankFpsBars');
  if (!barsEl.children.length) {
    barsEl.innerHTML = Array.from({ length: 26 }, () => '<span class="jank-fps-bar" style="height:18%"></span>').join('');
  }

  startJankLoop(stallMs);
}

function startJankLoop(stallMs) {
  if (state.simRaf) {
    cancelAnimationFrame(state.simRaf);
    state.simRaf = null;
  }

  const ball = document.getElementById('jankBall');
  const track = ball ? ball.parentElement : null;
  const barsEl = document.getElementById('jankFpsBars');
  if (!ball || !track || !barsEl) return;

  const bars = Array.from(barsEl.children);
  const frameHeights = new Array(bars.length).fill(4);
  let phase = 0;
  let lastT = performance.now();
  let lastBarUpdate = lastT;
  let freezeUntil = 0;
  let nextSpikeAt = lastT + 550;

  // Exaggerate visual freeze gently ONLY when stall > 8.3ms so 60Hz browsers let you feel 120fps jank
  const visualFreezeMs = stallMs <= 4 ? 0 : stallMs <= 8.3 ? stallMs * 2.5 : stallMs * 9.5;

  function step(now) {
    const dt = Math.min(50, now - lastT);
    lastT = now;

    if (now >= nextSpikeAt && visualFreezeMs > 0) {
      freezeUntil = now + visualFreezeMs;
      nextSpikeAt = now + 1150;
    }

    const isFrozen = now < freezeUntil;
    if (!isFrozen) {
      phase += dt * 0.0024;
      const maxTravel = Math.max(20, track.clientWidth - 28 - 24);
      const x = ((Math.sin(phase) + 1) / 2) * maxTravel;
      ball.style.transform = `translate3d(${x.toFixed(1)}px, 0, 0)`;
    }

    if (now - lastBarUpdate >= 70) {
      lastBarUpdate = now;
      frameHeights.shift();
      const simulatedFrameMs = isFrozen ? stallMs : 2.1 + Math.random() * 1.4;
      frameHeights.push(simulatedFrameMs);

      for (let i = 0; i < bars.length; i++) {
        const v = frameHeights[i];
        const pct = Math.min(100, Math.max(14, (v / 18) * 100));
        bars[i].style.height = `${pct.toFixed(0)}%`;
        bars[i].classList.toggle('is-red', v >= 13.0);
        bars[i].classList.toggle('is-amber', v > 8.3 && v < 13.0);
      }
    }

    state.simRaf = requestAnimationFrame(step);
  }

  state.simRaf = requestAnimationFrame(step);
}

/* ===========================
 * HERO PARETO SCATTER PLOT
 * =========================== */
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
  const H = 368;
  const pad = { top: 28, right: 44, bottom: 54, left: 68 };
  const plotW = W - pad.left - pad.right;
  const plotH = H - pad.top - pad.bottom;

  const maxX = Math.max(...rows.map((r) => r.elapsed_stats_ms.median), 50) * 1.16;
  const maxY = Math.max(...rows.map((r) => r.primary_stats_ms.median), 18.5) * 1.15;

  const sx = (x) => pad.left + (x / maxX) * plotW;
  const sy = (y) => pad.top + plotH - (y / maxY) * plotH;
  const sr = (rss) => Math.max(9, Math.min(24, Math.sqrt(rss) * 1.9));

  const gridColor = isDark() ? '#1e293b' : '#e2e8f0';
  const axisColor = isDark() ? '#94a3b8' : '#64748b';
  const labelColor = isDark() ? '#f8fafc' : '#0b1120';
  const sweetFill = isDark() ? 'rgba(16,185,129,0.09)' : 'rgba(16,185,129,0.07)';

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
      if (hasCloseNeighborAbove) {
        labelY = Math.min(pad.top + plotH - 8, cy + rad + 15);
      } else if (hasCloseNeighborBelow) {
        labelX = cx - 4;
        labelY = Math.max(pad.top + 12, cy - rad - 9);
      }
      return `
        <g class="pareto-dot" data-id="${r.adapter_id}" style="cursor:pointer">
          <circle cx="${cx}" cy="${cy}" r="${rad + 5}" fill="${color}" fill-opacity="0.06" pointer-events="none"/>
          <circle cx="${cx}" cy="${cy}" r="${rad}" fill="${color}" fill-opacity="0.24" stroke="${color}" stroke-width="2.5"/>
          <circle cx="${cx}" cy="${cy}" r="3.5" fill="${color}" pointer-events="none"/>
          <text x="${labelX}" y="${labelY}" text-anchor="middle" fill="${labelColor}" font-size="12" font-weight="700" font-family="var(--font-mono)" pointer-events="none">${r.adapter_id}</text>
        </g>`;
    })
    .join('');

  const svg = `
    <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Throughput versus UI-thread jank scatter plot">
      <rect x="${pad.left}" y="${y120}" width="${plotW}" height="${pad.top + plotH - y120}" fill="${sweetFill}" rx="4"/>
      ${gridLines.join('')}
      <line x1="${pad.left}" y1="${y60}" x2="${pad.left + plotW}" y2="${y60}" stroke="#e11d48" stroke-width="1.5" stroke-dasharray="6 4"/>
      <text x="${pad.left + 10}" y="${y60 - 6}" text-anchor="start" fill="#e11d48" font-size="11" font-weight="700">16.6 ms — 60 fps frame drop threshold</text>
      <line x1="${pad.left}" y1="${y120}" x2="${pad.left + plotW}" y2="${y120}" stroke="#d97706" stroke-width="1.5" stroke-dasharray="4 4"/>
      <text x="${pad.left + 10}" y="${y120 - 6}" text-anchor="start" fill="#d97706" font-size="11" font-weight="700">8.3 ms — 120 fps ProMotion threshold</text>
      <text x="${pad.left + plotW - 10}" y="${pad.top + plotH - 12}" text-anchor="end" fill="#059669" font-size="11" font-weight="700">✦ 120 fps safe zone (low stall)</text>
      ${points}
      <text x="${pad.left + plotW / 2}" y="${H - 10}" text-anchor="middle" fill="${axisColor}" font-size="12" font-weight="600">← faster — Total Elapsed Scan Time (ms)</text>
      <text transform="rotate(-90)" x="${-(pad.top + plotH / 2)}" y="18" text-anchor="middle" fill="${axisColor}" font-size="12" font-weight="600">← smoother — Max Main-Isolate UI Stall (ms)</text>
    </svg>`;

  const wrap = document.getElementById('paretoChart');
  wrap.innerHTML = svg;

  const tooltip = document.getElementById('paretoTooltip');
  const stage = wrap.parentElement;
  const svgEl = wrap.querySelector('svg');
  const byId = Object.fromEntries(rows.map((r) => [r.adapter_id, r]));

  for (const g of wrap.querySelectorAll('.pareto-dot')) {
    g.addEventListener('mouseenter', (ev) => {
      svgEl.classList.add('pareto-dim');
      g.classList.add('is-active');
      const r = byId[g.dataset.id];
      tooltip.innerHTML = `
        <strong>${r.display_name}</strong> (${r.execution_model})<br/>
        Max UI stall: <strong>${fmtMs(r.primary_stats_ms.median)}</strong><br/>
        Scan elapsed: <strong>${fmtMs(r.elapsed_stats_ms.median)}</strong><br/>
        Peak RSS: <strong>${fmtRss(r.peak_rss_mb.median)}</strong><br/>
        <span style="opacity:0.72;font-size:11px">Click to drill down</span>`;
      tooltip.hidden = false;
      positionTooltip(ev, stage, tooltip);
    });
    g.addEventListener('mousemove', (ev) => positionTooltip(ev, stage, tooltip));
    g.addEventListener('mouseleave', () => {
      svgEl.classList.remove('pareto-dim');
      g.classList.remove('is-active');
      tooltip.hidden = true;
    });
    g.addEventListener('click', () => {
      state.selectedWorkload = 'ui_jank_heavy_scan';
      renderMatrix();
      renderDrilldown();
      document.getElementById('drilldown').scrollIntoView({ behavior: 'smooth' });
    });
  }
}

/* ===========================
 * HEAD-TO-HEAD VERSUS SHOWDOWN
 * =========================== */
function renderVersus() {
  const { workloads, results } = state.data;
  const idA = state.versusA;
  const idB = state.versusB;
  const colA = libColor(idA);
  const colB = libColor(idB);

  document.getElementById('versusDotA').style.background = colA;
  document.getElementById('versusDotB').style.background = colB;

  for (const btn of document.querySelectorAll('#versusPresets .preset-chip')) {
    const match = btn.dataset.a === idA && btn.dataset.b === idB;
    btn.classList.toggle('active', match);
  }

  const pairs = [];
  let winsA = 0;
  let winsB = 0;
  let ties = 0;
  let logSum = 0;
  const rssDiffs = [];

  for (const w of workloads) {
    const rows = results[w.id] || [];
    const rA = rows.find((r) => r.adapter_id === idA && r.status === 'ok');
    const rB = rows.find((r) => r.adapter_id === idB && r.status === 'ok');
    if (!rA || !rB) {
      pairs.push({ w, rA, rB, shared: false });
      continue;
    }
    const msA = rA.primary_stats_ms.median;
    const msB = rB.primary_stats_ms.median;
    // ratio > 1 means A is faster than B (B took more ms than A)
    const ratio = msB / msA;
    logSum += Math.log(ratio);
    rssDiffs.push(rB.peak_rss_mb.median - rA.peak_rss_mb.median);
    if (ratio > 1.03) winsA++;
    else if (ratio < 1 / 1.03) winsB++;
    else ties++;
    pairs.push({ w, rA, rB, msA, msB, ratio, shared: true });
  }

  const sharedPairs = pairs.filter((p) => p.shared);
  const geoMean = sharedPairs.length ? Math.exp(logSum / sharedPairs.length) : 1;
  const avgRssSaved = rssDiffs.length
    ? rssDiffs.reduce((a, b) => a + b, 0) / rssDiffs.length
    : 0;

  let geoHeadline;
  let geoColor = 'var(--text)';
  if (idA === idB) {
    geoHeadline = '1.00× (same library)';
  } else if (geoMean >= 1.02) {
    geoHeadline = `${fmtRatio(geoMean)} faster (${idA})`;
    geoColor = colA;
  } else if (geoMean <= 1 / 1.02) {
    geoHeadline = `${fmtRatio(1 / geoMean)} faster (${idB})`;
    geoColor = colB;
  } else {
    geoHeadline = 'Virtually tied';
  }

  let rssHeadline;
  if (Math.abs(avgRssSaved) < 1) {
    rssHeadline = 'Same avg RSS';
  } else if (avgRssSaved > 0) {
    rssHeadline = `${avgRssSaved.toFixed(1)} MB less (${idA})`;
  } else {
    rssHeadline = `${Math.abs(avgRssSaved).toFixed(1)} MB less (${idB})`;
  }

  const jankPair = pairs.find((p) => p.w.id === 'ui_jank_heavy_scan' && p.shared);
  const jankSub = jankPair
    ? `${idA}: ${fmtMs(jankPair.msA)} vs ${idB}: ${fmtMs(jankPair.msB)} max stall`
    : 'Shared workloads compared';

  document.getElementById('versusSummary').innerHTML = `
    <div class="versus-stat">
      <div class="versus-stat-label">Workload Scorecard (${sharedPairs.length} shared)</div>
      <div class="versus-stat-val">
        <span style="color:${colA}">${idA} ${winsA}</span>
        <span style="color:var(--text-soft)"> – </span>
        <span style="color:${colB}">${winsB} ${idB}</span>
      </div>
      <div class="versus-stat-sub">${ties ? `${ties} within 3% tie margin` : 'Lower median wins each workload'}</div>
    </div>
    <div class="versus-stat">
      <div class="versus-stat-label">Geometric Mean Speedup</div>
      <div class="versus-stat-val" style="color:${geoColor}">${geoHeadline}</div>
      <div class="versus-stat-sub">Equal weight across all ${sharedPairs.length} shared workloads</div>
    </div>
    <div class="versus-stat">
      <div class="versus-stat-label">Memory &amp; UI Jank Delta</div>
      <div class="versus-stat-val">${rssHeadline}</div>
      <div class="versus-stat-sub">${jankSub}</div>
    </div>`;

  const takeawayEl = document.getElementById('versusTakeaway');
  if (takeawayEl) {
    const metaA = LIB_META[idA] || {};
    const metaB = LIB_META[idB] || {};
    let verdictText;
    if (idA === idB) {
      verdictText = `Pick two different libraries above to compare their speed, UI-thread jank, and platform trade-offs.`;
    } else {
      const winner = winsA > winsB ? idA : winsB > winsA ? idB : null;
      const fasterText =
        geoMean >= 1.04
          ? `<strong>${idA}</strong> leads overall (${fmtRatio(geoMean)} geometric mean, ${winsA}–${winsB} wins)`
          : geoMean <= 1 / 1.04
            ? `<strong>${idB}</strong> leads overall (${fmtRatio(1 / geoMean)} geometric mean, ${winsB}–${winsA} wins)`
            : `<strong>${idA}</strong> and <strong>${idB}</strong> are virtually tied on geometric mean (${winsA}–${winsB} split across workloads)`;
      const jankNote = jankPair
        ? jankPair.msA < jankPair.msB
          ? `, with <strong>${idA}</strong> cutting peak UI-thread stall by ${fmtRatio(jankPair.msB / jankPair.msA)} (${fmtMs(jankPair.msA)} vs ${fmtMs(jankPair.msB)})`
          : `, with <strong>${idB}</strong> cutting peak UI-thread stall by ${fmtRatio(jankPair.msA / jankPair.msB)} (${fmtMs(jankPair.msB)} vs ${fmtMs(jankPair.msA)})`
        : '';
      const describeWeb = (w) =>
        w === 'Yes (WASM)'
          ? 'supports Web/WASM'
          : w === 'Sibling pkg'
            ? 'supports Web via a separate package'
            : 'targets native platforms only';
      const webDiff =
        metaA.web !== metaB.web
          ? `. Platform note: <code>${idA}</code> ${describeWeb(metaA.web)}, while <code>${idB}</code> ${describeWeb(metaB.web)}.`
          : '.';
      verdictText = `${fasterText}${jankNote}${webDiff}`;
    }
    takeawayEl.innerHTML = `
      <div class="narrator-single">
        <span class="narrator-label">The Trade-Off</span>
        <p class="narrator-text">${verdictText}</p>
      </div>`;
  }

  // Diverging butterfly SVG (log2 scale around 1.0x center line)
  const W = 1020;
  const rowH = 38;
  const pad = { top: 34, right: 32, bottom: 26, left: 296 };
  const H = pad.top + pairs.length * rowH + pad.bottom;
  const chartW = W - pad.left - pad.right;
  const midX = pad.left + chartW / 2;
  const halfW = chartW / 2 - 74; // leave clean space for value labels at tips

  const maxLog = Math.max(
    1.5,
    ...sharedPairs.map((p) => Math.abs(Math.log2(p.ratio))),
  );

  const textCol = isDark() ? '#f8fafc' : '#0b1120';
  const mutedCol = isDark() ? '#94a3b8' : '#64748b';
  const gridCol = isDark() ? '#1e293b' : '#e2e8f0';
  const surfaceBg = isDark() ? '#0f172a' : '#ffffff';

  const rowSvgs = pairs
    .map((p, idx) => {
      const y = pad.top + idx * rowH;
      const cy = y + rowH / 2;
      if (!p.shared) {
        const whoMissing = !p.rA && !p.rB ? 'Neither supports' : !p.rA ? `${idA} N/A` : `${idB} N/A`;
        const pillW = Math.max(92, whoMissing.length * 7.4 + 20);
        return `
          <line x1="${pad.left}" y1="${y + rowH}" x2="${W - pad.right}" y2="${y + rowH}" stroke="${gridCol}" stroke-opacity="0.5"/>
          <text x="${pad.left - 14}" y="${cy + 4}" text-anchor="end" fill="${mutedCol}" font-size="12" font-weight="600">${p.w.title}</text>
          <rect x="${midX - pillW / 2}" y="${cy - 11}" width="${pillW}" height="22" rx="11" fill="${surfaceBg}" stroke="${gridCol}" stroke-width="1"/>
          <text x="${midX}" y="${cy + 4}" text-anchor="middle" fill="${mutedCol}" font-size="11" font-family="var(--font-mono)">${whoMissing}</text>`;
      }

      const logVal = Math.log2(p.ratio); // >0 => A faster (left), <0 => B faster (right)
      const len = Math.max(4, (Math.abs(logVal) / maxLog) * halfW);
      const aFaster = logVal >= 0;
      const barX = aFaster ? midX - len : midX;
      const barCol = aFaster ? colA : colB;
      const mult = aFaster ? p.ratio : 1 / p.ratio;
      const label = `${fmtRatio(mult)}`;
      const labelX = aFaster ? barX - 8 : barX + len + 8;
      const anchor = aFaster ? 'end' : 'start';

      return `
        <g class="versus-row" data-w="${p.w.id}" style="cursor:pointer">
          <line x1="${pad.left}" y1="${y + rowH}" x2="${W - pad.right}" y2="${y + rowH}" stroke="${gridCol}" stroke-opacity="0.5"/>
          <text x="${pad.left - 14}" y="${cy + 4}" text-anchor="end" fill="${textCol}" font-size="12" font-weight="600">${p.w.title}</text>
          <rect x="${barX}" y="${cy - 10}" width="${len}" height="20" rx="5" fill="${barCol}" fill-opacity="0.28" stroke="${barCol}" stroke-width="1.5"/>
          <text x="${labelX}" y="${cy + 4}" text-anchor="${anchor}" fill="${barCol}" font-size="11.5" font-weight="700" font-family="var(--font-mono)">${label}</text>
        </g>`;
    })
    .join('');

  const svg = `
    <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Head-to-head speedup chart comparing ${idA} and ${idB}">
      <line x1="${midX}" y1="${pad.top - 4}" x2="${midX}" y2="${H - pad.bottom + 4}" stroke="${mutedCol}" stroke-width="1.5" stroke-dasharray="4 3"/>
      <text x="${midX - 54}" y="20" text-anchor="end" fill="${colA}" font-size="12" font-weight="700" font-family="var(--font-mono)">← ${idA} faster</text>
      <rect x="${midX - 38}" y="6" width="76" height="20" rx="10" fill="${surfaceBg}" stroke="${gridCol}" stroke-width="1"/>
      <text x="${midX}" y="19.5" text-anchor="middle" fill="${mutedCol}" font-size="10.5" font-weight="600" font-family="var(--font-mono)">1.0× tie</text>
      <text x="${midX + 54}" y="20" text-anchor="start" fill="${colB}" font-size="12" font-weight="700" font-family="var(--font-mono)">${idB} faster →</text>
      ${rowSvgs}
    </svg>`;

  const wrap = document.getElementById('versusChart');
  wrap.innerHTML = svg;

  for (const rowEl of wrap.querySelectorAll('.versus-row')) {
    rowEl.addEventListener('click', () => {
      state.selectedWorkload = rowEl.dataset.w;
      renderMatrix();
      renderDrilldown();
      document.getElementById('drilldown').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
  }
}

function positionTooltip(ev, container, tooltip) {
  const rect = container.getBoundingClientRect();
  let x = ev.clientX - rect.left + 14;
  let y = ev.clientY - rect.top - 12;
  if (x + 225 > rect.width) x = ev.clientX - rect.left - 225;
  if (y < 0) y = 8;
  tooltip.style.left = `${x}px`;
  tooltip.style.top = `${y}px`;
}

/* ===========================
 * INTERACTIVE MATRIX
 * =========================== */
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
      const minOverall = okVals.length ? Math.min(...okVals.map((x) => x.val)) : null;

      if (state.baseline === 'fastest') {
        baseVal = minOverall;
      } else if (state.baseline === 'fastest_async') {
        const asyncVals = okVals.filter((x) => x.id !== 'sqlite3');
        if (asyncVals.length) baseVal = Math.min(...asyncVals.map((x) => x.val));
      } else {
        const chosen = okVals.find((x) => x.id === state.baseline);
        baseVal = chosen ? chosen.val : minOverall;
      }

      const cells = adapterIds
        .map((id) => {
          const r = byId[id];
          const val = getMetricValue(r, state.metric);
          if (val == null) {
            return `<td><span class="cell-na">N/A</span></td>`;
          }
          const ratio = baseVal && baseVal > 0 ? val / baseVal : null;
          const isBest = minOverall != null && val <= minOverall * 1.001;
          return `
            <td>
              <span class="cell-box" style="${heatStyle(ratio)}">
                <span class="cell-val">${formatMetricCell(val, state.metric)}</span>
                <span class="cell-ratio">${isBest ? '★ ' : ''}${fmtRatio(ratio)}</span>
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

/* ===========================
 * PER-WORKLOAD DRILL-DOWN
 * =========================== */
function renderDrilldown() {
  const { workloads, results } = state.data;
  const spec = workloads.find((w) => w.id === state.selectedWorkload) || workloads[0];
  const rows = results[spec.id] || [];

  document.getElementById('drillTitle').textContent = spec.title;
  document.getElementById('drillDesc').textContent = spec.description;

  const drillNarrator = document.getElementById('drillNarrator');
  if (drillNarrator) {
    drillNarrator.innerHTML = renderNarratorHtml(spec.id);
  }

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

  const okRows = rows.filter((r) => r.status === 'ok');
  const maxVal = Math.max(
    ...okRows.flatMap((r) => r.samples_ms || [r.primary_stats_ms.max]),
    1,
  ) * 1.16;

  const W = 560;
  const rowH = 44;
  const pad = { top: 14, right: 78, bottom: 32, left: 108 };
  const H = pad.top + rows.length * rowH + pad.bottom;
  const barW = W - pad.left - pad.right;
  const sx = (v) => pad.left + (v / maxVal) * barW;

  const textCol = isDark() ? '#f8fafc' : '#0b1120';
  const mutedCol = isDark() ? '#94a3b8' : '#64748b';
  const gridCol = isDark() ? '#1e293b' : '#e2e8f0';

  const axisTicks = [0, 0.25, 0.5, 0.75, 1]
    .map((f) => {
      const val = maxVal * f;
      const x = sx(val);
      return `
        <line x1="${x}" y1="${pad.top}" x2="${x}" y2="${H - pad.bottom}" stroke="${gridCol}" stroke-width="${f === 0 ? 1.5 : 1}" stroke-dasharray="${f === 0 ? '' : '3 3'}"/>
        <text x="${x}" y="${H - pad.bottom + 16}" text-anchor="middle" fill="${mutedCol}" font-size="10.5" font-family="var(--font-mono)">${val >= 10 ? val.toFixed(0) : val.toFixed(1)} ms</text>`;
    })
    .join('');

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
      const samples = r.samples_ms || [];
      const dots = samples
        .map((s, i) => {
          const jitter =
            samples.length > 1
              ? ((i / (samples.length - 1)) - 0.5) * 9
              : 0;
          return `<circle class="repeat-dot" data-lib="${r.adapter_id}" data-repeat="${i + 1}" data-ms="${s}" cx="${sx(s)}" cy="${(cy + jitter).toFixed(1)}" r="3.6" fill="${textCol}" fill-opacity="0.78" stroke="${isDark() ? '#0f172a' : '#ffffff'}" stroke-width="1.2" style="cursor:pointer"/>`;
        })
        .join('');
      return `
        <text x="${pad.left - 10}" y="${cy + 4}" text-anchor="end" fill="${textCol}" font-size="12" font-weight="600" font-family="var(--font-mono)">${r.adapter_id}</text>
        <rect x="${pad.left}" y="${y + 7}" width="${wMed}" height="22" rx="6" fill="${color}" fill-opacity="0.28" stroke="${color}" stroke-width="1.5"/>
        <line x1="${sx(q1)}" y1="${cy}" x2="${sx(q3)}" y2="${cy}" stroke="${color}" stroke-width="3"/>
        ${dots}
        <text x="${sx(Math.max(med, r.primary_stats_ms.max)) + 9}" y="${cy + 4}" fill="${textCol}" font-size="11.5" font-weight="700" font-family="var(--font-mono)">${fmtMs(med)}</text>`;
    })
    .join('');

  const drillWrap = document.getElementById('drillChart');
  drillWrap.innerHTML = `
    <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Distribution chart for ${spec.title}">
      ${axisTicks}
      ${bars}
    </svg>`;

  const drillTooltip = document.getElementById('drillTooltip');
  const drillStage = drillWrap.parentElement;
  for (const dot of drillWrap.querySelectorAll('.repeat-dot')) {
    dot.addEventListener('mouseenter', (ev) => {
      drillTooltip.innerHTML =
        `<strong>${dot.dataset.lib}</strong> · Repeat #${dot.dataset.repeat}<br/>Measured: <strong>${fmtMs(Number(dot.dataset.ms))}</strong>`;
      drillTooltip.hidden = false;
      positionTooltip(ev, drillStage, drillTooltip);
    });
    dot.addEventListener('mousemove', (ev) => positionTooltip(ev, drillStage, drillTooltip));
    dot.addEventListener('mouseleave', () => (drillTooltip.hidden = true));
  }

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

/* ===========================
 * PLATFORMS & PRAGMA PARITY
 * =========================== */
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

function initScrollSpy() {
  const links = Array.from(document.querySelectorAll('#chapterRail .chapter-link'));
  const sections = links
    .map((a) => document.getElementById(a.dataset.chapter))
    .filter(Boolean);
  if (!sections.length || !('IntersectionObserver' in window)) return;

  const setActive = (id) => {
    for (const a of links) {
      a.classList.toggle('active', a.dataset.chapter === id);
    }
  };

  const observer = new IntersectionObserver(
    (entries) => {
      const visible = entries
        .filter((e) => e.isIntersecting)
        .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
      if (visible.length) {
        setActive(visible[0].target.id);
      }
    },
    { rootMargin: '-125px 0px -55% 0px', threshold: 0 },
  );

  for (const sec of sections) observer.observe(sec);
}

async function boot() {
  initTheme();
  initControls();
  initScrollSpy();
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
