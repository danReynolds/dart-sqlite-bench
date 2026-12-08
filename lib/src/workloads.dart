import 'dart:async';
import 'dart:math' as math;

import 'adapter.dart';

/// Metadata describing a benchmark workload.
final class WorkloadSpec {
  const WorkloadSpec({
    required this.id,
    required this.title,
    required this.category,
    required this.description,
    required this.unit,
    this.requiresReactive = false,
    this.isJankMetric = false,
  });

  final String id;
  final String title;
  final String category;
  final String description;
  final String unit;
  final bool requiresReactive;
  final bool isJankMetric;

  Map<String, Object?> toJson() => {
        'id': id,
        'title': title,
        'category': category,
        'description': description,
        'unit': unit,
        'requires_reactive': requiresReactive,
        'is_jank_metric': isJankMetric,
      };
}

/// Output of a single workload execution inside an isolated worker process.
final class WorkloadOutcome {
  const WorkloadOutcome({
    required this.workloadId,
    required this.status,
    required this.primaryMetricMs,
    required this.elapsedMs,
    this.maxMainIsolateStallMs,
    this.operations = 0,
    this.unsupportedReason,
  });

  const WorkloadOutcome.unsupported({
    required this.workloadId,
    required String reason,
  })  : status = 'unsupported',
        primaryMetricMs = 0,
        elapsedMs = 0,
        maxMainIsolateStallMs = null,
        operations = 0,
        unsupportedReason = reason;

  final String workloadId;
  final String status; // 'ok' | 'unsupported'
  final double primaryMetricMs;
  final double elapsedMs;
  final double? maxMainIsolateStallMs;
  final int operations;
  final String? unsupportedReason;

  Map<String, Object?> toJson() => {
        'workload_id': workloadId,
        'status': status,
        'primary_metric_ms': primaryMetricMs,
        'elapsed_ms': elapsedMs,
        if (maxMainIsolateStallMs != null)
          'max_main_isolate_stall_ms': maxMainIsolateStallMs,
        'operations': operations,
        if (unsupportedReason != null) 'unsupported_reason': unsupportedReason,
      };
}

const List<WorkloadSpec> allWorkloads = [
  WorkloadSpec(
    id: 'point_select_pk',
    title: 'Point Select (1k PK lookups)',
    category: 'read',
    description: '1,000 random primary-key lookups against a 5,000-row table.',
    unit: 'ms',
  ),
  WorkloadSpec(
    id: 'range_scan_100',
    title: 'Indexed Range Scan (200 × 100 rows)',
    category: 'read',
    description: '200 indexed range scans returning 100 rows each.',
    unit: 'ms',
  ),
  WorkloadSpec(
    id: 'batch_insert_10k',
    title: 'Batch Insert (10k rows)',
    category: 'write',
    description: 'Insert 10,000 rows in a single batched transaction.',
    unit: 'ms',
  ),
  WorkloadSpec(
    id: 'tx_single_inserts',
    title: 'Individual Writes (200 commits)',
    category: 'write',
    description: '200 sequential autocommit INSERT statements (WAL + bridge).',
    unit: 'ms',
  ),
  WorkloadSpec(
    id: 'concurrent_reads_4x',
    title: 'Concurrent Reads (4 × 250 lookups)',
    category: 'concurrency',
    description:
        '4 concurrent Future.wait readers issuing 250 random PK lookups each.',
    unit: 'ms',
  ),
  WorkloadSpec(
    id: 'mixed_rw_80_20',
    title: 'Mixed Read/Write (80/20, 500 ops)',
    category: 'mixed',
    description: '500 interleaved ops: 80% indexed reads, 20% row updates.',
    unit: 'ms',
  ),
  WorkloadSpec(
    id: 'large_payload_scan',
    title: 'Large Payload Scan (10 × 1 MB)',
    category: 'payload',
    description: '10 scans of 1,000 rows × ~1 KB text payload (~10 MB total).',
    unit: 'ms',
  ),
  WorkloadSpec(
    id: 'reactive_fanout',
    title: 'Reactive Fanout (50 streams × 50 writes)',
    category: 'reactive',
    description:
        '50 live watched PK queries updated by 50 targeted writes (end-to-end).',
    unit: 'ms',
    requiresReactive: true,
  ),
  WorkloadSpec(
    id: 'ui_jank_heavy_scan',
    title: 'UI-Thread Max Stall (5 × 25k-row scan)',
    category: 'ui_jank',
    description:
        'Max main-isolate event-loop stall (ms) during 5 heavy 25k-row scans '
        '(>16.6 ms drops a 60 fps Flutter frame).',
    unit: 'ms',
    isJankMetric: true,
  ),
];

WorkloadSpec workloadById(String id) {
  return allWorkloads.firstWhere(
    (w) => w.id == id,
    orElse: () => throw ArgumentError.value(
      id,
      'id',
      'Unknown workload. Expected one of: '
          '${allWorkloads.map((w) => w.id).join(', ')}',
    ),
  );
}

Future<WorkloadOutcome> runWorkload(
  SqliteBenchAdapter adapter,
  String workloadId, {
  bool smoke = false,
}) {
  return switch (workloadId) {
    'point_select_pk' => _runPointSelectPk(adapter, smoke: smoke),
    'range_scan_100' => _runRangeScan100(adapter, smoke: smoke),
    'batch_insert_10k' => _runBatchInsert10k(adapter, smoke: smoke),
    'tx_single_inserts' => _runTxSingleInserts(adapter, smoke: smoke),
    'concurrent_reads_4x' => _runConcurrentReads4x(adapter, smoke: smoke),
    'mixed_rw_80_20' => _runMixedRw(adapter, smoke: smoke),
    'large_payload_scan' => _runLargePayloadScan(adapter, smoke: smoke),
    'reactive_fanout' => _runReactiveFanout(adapter, smoke: smoke),
    'ui_jank_heavy_scan' => _runUiJankHeavyScan(adapter, smoke: smoke),
    _ => throw ArgumentError.value(workloadId, 'workloadId', 'Unknown'),
  };
}

Future<void> _seedItems(SqliteBenchAdapter adapter, int rowCount) async {
  await adapter.execute('''
    CREATE TABLE items (
      id INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      category INTEGER NOT NULL,
      score REAL NOT NULL
    )
  ''');
  await adapter.execute('CREATE INDEX idx_items_score ON items(score)');
  final rng = math.Random(42);
  final batch = <List<Object?>>[
    for (var i = 1; i <= rowCount; i++)
      [i, 'item_$i', i % 20, rng.nextDouble() * 1000.0],
  ];
  await adapter.executeBatch(
    'INSERT INTO items(id, name, category, score) VALUES (?, ?, ?, ?)',
    batch,
  );
}

Future<WorkloadOutcome> _runPointSelectPk(
  SqliteBenchAdapter adapter, {
  required bool smoke,
}) async {
  final seedCount = smoke ? 500 : 5000;
  final lookups = smoke ? 100 : 1000;
  await _seedItems(adapter, seedCount);

  final rng = math.Random(101);
  final keys = [for (var i = 0; i < lookups; i++) rng.nextInt(seedCount) + 1];

  // Warmup
  for (var i = 0; i < math.min(50, lookups); i++) {
    await adapter.select(
      'SELECT id, name, score FROM items WHERE id = ?',
      [keys[i]],
    );
  }

  final sw = Stopwatch()..start();
  for (final id in keys) {
    final rows = await adapter.select(
      'SELECT id, name, score FROM items WHERE id = ?',
      [id],
    );
    if (rows.length != 1 || rows.first['id'] != id) {
      throw StateError('point_select_pk mismatch for id=$id');
    }
  }
  sw.stop();

  final ms = sw.elapsedMicroseconds / 1000.0;
  return WorkloadOutcome(
    workloadId: 'point_select_pk',
    status: 'ok',
    primaryMetricMs: ms,
    elapsedMs: ms,
    operations: lookups,
  );
}

Future<WorkloadOutcome> _runRangeScan100(
  SqliteBenchAdapter adapter, {
  required bool smoke,
}) async {
  final seedCount = smoke ? 1000 : 5000;
  final scans = smoke ? 30 : 200;
  await _seedItems(adapter, seedCount);

  final rng = math.Random(202);
  final thresholds = [
    for (var i = 0; i < scans; i++) rng.nextDouble() * 800.0,
  ];

  // Warmup
  for (var i = 0; i < math.min(10, scans); i++) {
    await adapter.select(
      'SELECT id, name, score FROM items WHERE score >= ? ORDER BY score LIMIT 100',
      [thresholds[i]],
    );
  }

  final sw = Stopwatch()..start();
  var totalRows = 0;
  for (final threshold in thresholds) {
    final rows = await adapter.select(
      'SELECT id, name, score FROM items WHERE score >= ? ORDER BY score LIMIT 100',
      [threshold],
    );
    if (rows.isEmpty) {
      throw StateError(
          'range_scan_100 returned 0 rows for score >= $threshold');
    }
    totalRows += rows.length;
  }
  sw.stop();

  if (totalRows < scans * 50) {
    throw StateError(
        'range_scan_100 returned unexpectedly few rows: $totalRows');
  }
  final ms = sw.elapsedMicroseconds / 1000.0;
  return WorkloadOutcome(
    workloadId: 'range_scan_100',
    status: 'ok',
    primaryMetricMs: ms,
    elapsedMs: ms,
    operations: scans,
  );
}

Future<WorkloadOutcome> _runBatchInsert10k(
  SqliteBenchAdapter adapter, {
  required bool smoke,
}) async {
  final rowCount = smoke ? 1000 : 10000;
  await adapter.execute('''
    CREATE TABLE warmup_items (
      id INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      score REAL NOT NULL
    )
  ''');
  await adapter.execute('''
    CREATE TABLE items (
      id INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      score REAL NOT NULL
    )
  ''');

  // Warmup
  final warmupCount = smoke ? 100 : 500;
  await adapter.executeBatch(
    'INSERT INTO warmup_items(id, name, score) VALUES (?, ?, ?)',
    [
      for (var i = 1; i <= warmupCount; i++) [i, 'warm_$i', i * 0.5]
    ],
  );

  final rows = [
    for (var i = 1; i <= rowCount; i++) [i, 'row_$i', (i % 997) * 1.25],
  ];

  final sw = Stopwatch()..start();
  await adapter.executeBatch(
    'INSERT INTO items(id, name, score) VALUES (?, ?, ?)',
    rows,
  );
  sw.stop();

  final check = await adapter.select('SELECT COUNT(*) AS c FROM items');
  final count = (check.single['c']! as num).toInt();
  if (count != rowCount) {
    throw StateError(
        'batch_insert_10k inserted $count rows, expected $rowCount');
  }

  final ms = sw.elapsedMicroseconds / 1000.0;
  return WorkloadOutcome(
    workloadId: 'batch_insert_10k',
    status: 'ok',
    primaryMetricMs: ms,
    elapsedMs: ms,
    operations: rowCount,
  );
}

Future<WorkloadOutcome> _runTxSingleInserts(
  SqliteBenchAdapter adapter, {
  required bool smoke,
}) async {
  final writeCount = smoke ? 40 : 200;
  await adapter.execute('''
    CREATE TABLE items (
      id INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      score REAL NOT NULL
    )
  ''');

  // Warmup
  for (var i = 1; i <= 10; i++) {
    await adapter.execute(
      'INSERT INTO items(id, name, score) VALUES (?, ?, ?)',
      [i, 'warm_$i', i * 1.0],
    );
  }

  final sw = Stopwatch()..start();
  for (var i = 1; i <= writeCount; i++) {
    await adapter.execute(
      'INSERT INTO items(id, name, score) VALUES (?, ?, ?)',
      [100 + i, 'single_$i', i * 1.5],
    );
  }
  sw.stop();

  final check = await adapter.select('SELECT COUNT(*) AS c FROM items');
  final count = (check.single['c']! as num).toInt();
  if (count != writeCount + 10) {
    throw StateError(
        'tx_single_inserts count=$count, expected ${writeCount + 10}');
  }

  final ms = sw.elapsedMicroseconds / 1000.0;
  return WorkloadOutcome(
    workloadId: 'tx_single_inserts',
    status: 'ok',
    primaryMetricMs: ms,
    elapsedMs: ms,
    operations: writeCount,
  );
}

Future<WorkloadOutcome> _runConcurrentReads4x(
  SqliteBenchAdapter adapter, {
  required bool smoke,
}) async {
  final seedCount = smoke ? 500 : 5000;
  final perWorker = smoke ? 50 : 250;
  const workers = 4;
  await _seedItems(adapter, seedCount);

  final keySets = List.generate(workers, (w) {
    final rng = math.Random(300 + w);
    return [for (var i = 0; i < perWorker; i++) rng.nextInt(seedCount) + 1];
  });

  // Warmup all reader slots
  await Future.wait([
    for (var w = 0; w < workers; w++)
      adapter.select(
        'SELECT id, name, score FROM items WHERE id = ?',
        [keySets[w].first],
      ),
  ]);

  final sw = Stopwatch()..start();
  await Future.wait([
    for (var w = 0; w < workers; w++)
      () async {
        for (final id in keySets[w]) {
          final rows = await adapter.select(
            'SELECT id, name, score FROM items WHERE id = ?',
            [id],
          );
          if (rows.length != 1 || rows.first['id'] != id) {
            throw StateError('concurrent_reads_4x mismatch id=$id');
          }
        }
      }(),
  ]);
  sw.stop();

  final ms = sw.elapsedMicroseconds / 1000.0;
  return WorkloadOutcome(
    workloadId: 'concurrent_reads_4x',
    status: 'ok',
    primaryMetricMs: ms,
    elapsedMs: ms,
    operations: workers * perWorker,
  );
}

Future<WorkloadOutcome> _runMixedRw(
  SqliteBenchAdapter adapter, {
  required bool smoke,
}) async {
  final seedCount = smoke ? 500 : 5000;
  final opCount = smoke ? 100 : 500;
  await _seedItems(adapter, seedCount);

  final rng = math.Random(404);
  final ops = [
    for (var i = 0; i < opCount; i++)
      (isWrite: i % 5 == 0, id: rng.nextInt(seedCount) + 1, value: i * 0.25),
  ];

  // Warmup
  for (var i = 0; i < math.min(25, opCount); i++) {
    final op = ops[i];
    if (op.isWrite) {
      await adapter.execute(
        'UPDATE items SET score = ? WHERE id = ?',
        [op.value, op.id],
      );
    } else {
      await adapter.select(
        'SELECT id, name, score FROM items WHERE id = ?',
        [op.id],
      );
    }
  }

  final sw = Stopwatch()..start();
  for (final op in ops) {
    if (op.isWrite) {
      await adapter.execute(
        'UPDATE items SET score = ? WHERE id = ?',
        [op.value, op.id],
      );
    } else {
      final rows = await adapter.select(
        'SELECT id, name, score FROM items WHERE id = ?',
        [op.id],
      );
      if (rows.length != 1) {
        throw StateError('mixed_rw_80_20 missing row id=${op.id}');
      }
    }
  }
  sw.stop();

  final ms = sw.elapsedMicroseconds / 1000.0;
  return WorkloadOutcome(
    workloadId: 'mixed_rw_80_20',
    status: 'ok',
    primaryMetricMs: ms,
    elapsedMs: ms,
    operations: opCount,
  );
}

Future<WorkloadOutcome> _runLargePayloadScan(
  SqliteBenchAdapter adapter, {
  required bool smoke,
}) async {
  final rowCount = smoke ? 250 : 1000;
  final scans = smoke ? 3 : 10;
  await adapter.execute('''
    CREATE TABLE payloads (
      id INTEGER PRIMARY KEY,
      payload TEXT NOT NULL
    )
  ''');

  final baseChunk = 'abcdefghijklmnopqrstuvwxyz0123456789_' * 27; // ~1000 B
  await adapter.executeBatch(
    'INSERT INTO payloads(id, payload) VALUES (?, ?)',
    [
      for (var i = 1; i <= rowCount; i++) [i, '$i:$baseChunk']
    ],
  );

  // Warmup
  final warm = await adapter.select('SELECT id, payload FROM payloads');
  if (warm.length != rowCount) {
    throw StateError('large_payload_scan warmup count=${warm.length}');
  }

  final sw = Stopwatch()..start();
  var checksum = 0;
  for (var s = 0; s < scans; s++) {
    final rows = await adapter.select('SELECT id, payload FROM payloads');
    if (rows.length != rowCount) {
      throw StateError('large_payload_scan returned ${rows.length} rows');
    }
    checksum += (rows.first['payload']! as String).length;
  }
  sw.stop();

  if (checksum == 0) {
    throw StateError('large_payload_scan zero checksum');
  }
  final ms = sw.elapsedMicroseconds / 1000.0;
  return WorkloadOutcome(
    workloadId: 'large_payload_scan',
    status: 'ok',
    primaryMetricMs: ms,
    elapsedMs: ms,
    operations: scans,
  );
}

Future<WorkloadOutcome> _runReactiveFanout(
  SqliteBenchAdapter adapter, {
  required bool smoke,
}) async {
  if (adapter is! ReactiveBenchAdapter) {
    return WorkloadOutcome.unsupported(
      workloadId: 'reactive_fanout',
      reason: '${adapter.displayName} does not provide native reactive streams',
    );
  }
  final reactive = adapter as ReactiveBenchAdapter;
  final seedCount = smoke ? 200 : 1000;
  final streamCount = smoke ? 15 : 50;
  final writeCount = smoke ? 15 : 50;

  await adapter.execute('''
    CREATE TABLE reactive_items (
      id INTEGER PRIMARY KEY,
      version INTEGER NOT NULL,
      body TEXT NOT NULL
    )
  ''');
  await adapter.executeBatch(
    'INSERT INTO reactive_items(id, version, body) VALUES (?, ?, ?)',
    [
      for (var i = 1; i <= seedCount; i++) [i, 0, 'init_$i']
    ],
  );

  final subs = <StreamSubscription<List<Map<String, Object?>>>>[];
  final initialReady = <Completer<void>>[];
  final pendingUpdates = <int, Completer<void>>{};
  final expectedVersion = <int, int>{};

  try {
    for (var i = 1; i <= streamCount; i++) {
      final initCompleter = Completer<void>();
      initialReady.add(initCompleter);
      final id = i;
      final sub = reactive.watch(
        'SELECT id, version, body FROM reactive_items WHERE id = ?',
        params: [id],
        readsFrom: const {'reactive_items'},
      ).listen((rows) {
        if (rows.isEmpty) return;
        final version = (rows.first['version']! as num).toInt();
        if (!initCompleter.isCompleted) {
          initCompleter.complete();
          return;
        }
        final target = expectedVersion[id];
        final waiter = pendingUpdates[id];
        if (target != null &&
            version >= target &&
            waiter != null &&
            !waiter.isCompleted) {
          waiter.complete();
        }
      });
      subs.add(sub);
    }

    await Future.wait(initialReady.map((c) => c.future));

    // Warmup 3 writes
    for (var w = 1; w <= 3; w++) {
      final id = w;
      final waiter = Completer<void>();
      expectedVersion[id] = 1;
      pendingUpdates[id] = waiter;
      await adapter.execute(
        'UPDATE reactive_items SET version = ?, body = ? WHERE id = ?',
        [1, 'warm_$w', id],
      );
      await waiter.future;
    }

    final sw = Stopwatch()..start();
    for (var w = 1; w <= writeCount; w++) {
      final id = ((w - 1) % streamCount) + 1;
      final nextVersion = (expectedVersion[id] ?? 0) + 1;
      final waiter = Completer<void>();
      expectedVersion[id] = nextVersion;
      pendingUpdates[id] = waiter;
      await adapter.execute(
        'UPDATE reactive_items SET version = ?, body = ? WHERE id = ?',
        [nextVersion, 'upd_$w', id],
      );
      await waiter.future;
    }
    sw.stop();

    final ms = sw.elapsedMicroseconds / 1000.0;
    return WorkloadOutcome(
      workloadId: 'reactive_fanout',
      status: 'ok',
      primaryMetricMs: ms,
      elapsedMs: ms,
      operations: writeCount,
    );
  } finally {
    for (final sub in subs) {
      await sub.cancel();
    }
  }
}

Future<WorkloadOutcome> _runUiJankHeavyScan(
  SqliteBenchAdapter adapter, {
  required bool smoke,
}) async {
  final rowCount = smoke ? 5000 : 25000;
  final scans = smoke ? 2 : 5;
  await adapter.execute('''
    CREATE TABLE jank_items (
      id INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      score REAL NOT NULL
    )
  ''');
  await adapter.executeBatch(
    'INSERT INTO jank_items(id, name, score) VALUES (?, ?, ?)',
    [
      for (var i = 1; i <= rowCount; i++) [i, 'jank_item_$i', i * 0.75]
    ],
  );

  // Warmup
  await adapter.select('SELECT id, name, score FROM jank_items LIMIT 100');

  // Measure main-isolate event-loop stalls using a 4 ms periodic ticker.
  // A stall above 16.6 ms corresponds to a dropped 60 fps Flutter frame.
  const tickIntervalMs = 4.0;
  var maxStallMs = 0.0;
  final tickSw = Stopwatch()..start();
  var lastTickUs = 0;

  final timer = Timer.periodic(const Duration(milliseconds: 4), (_) {
    final nowUs = tickSw.elapsedMicroseconds;
    final gapMs = (nowUs - lastTickUs) / 1000.0;
    final stallMs = math.max(0.0, gapMs - tickIntervalMs);
    if (stallMs > maxStallMs) {
      maxStallMs = stallMs;
    }
    lastTickUs = nowUs;
  });

  final sw = Stopwatch()..start();
  try {
    for (var i = 0; i < scans; i++) {
      final rows = await adapter.select(
        'SELECT id, name, score FROM jank_items',
      );
      if (rows.length != rowCount) {
        throw StateError('ui_jank_heavy_scan returned ${rows.length} rows');
      }
      // Capture synchronous stalls that prevented even a single timer tick.
      final nowUs = tickSw.elapsedMicroseconds;
      final gapMs = (nowUs - lastTickUs) / 1000.0;
      final stallMs = math.max(0.0, gapMs - tickIntervalMs);
      if (stallMs > maxStallMs) {
        maxStallMs = stallMs;
      }
      lastTickUs = nowUs;
      // Yield briefly to allow queued timer ticks to observe recovery.
      await Future<void>.delayed(Duration.zero);
    }
  } finally {
    sw.stop();
    timer.cancel();
    tickSw.stop();
  }

  final elapsedMs = sw.elapsedMicroseconds / 1000.0;
  return WorkloadOutcome(
    workloadId: 'ui_jank_heavy_scan',
    status: 'ok',
    primaryMetricMs: maxStallMs,
    elapsedMs: elapsedMs,
    maxMainIsolateStallMs: maxStallMs,
    operations: scans,
  );
}
