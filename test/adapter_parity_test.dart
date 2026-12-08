import 'dart:io';

import 'package:dart_sqlite_bench/src/adapters/registry.dart';
import 'package:dart_sqlite_bench/src/workloads.dart';
import 'package:path/path.dart' as p;
import 'package:test/test.dart';

void main() {
  for (final adapterId in allAdapterIds) {
    test('$adapterId matches standard SQLite PRAGMA parity', () async {
      final dir = Directory.systemTemp.createTempSync('dsb-pragma-$adapterId-');
      addTearDown(() {
        try {
          dir.deleteSync(recursive: true);
        } catch (_) {}
      });

      final adapter = createAdapter(adapterId);
      await adapter.open(p.join(dir.path, 'test.db'));
      try {
        final pragmas = await adapter.inspectPragmas();
        expect(
          pragmas.journalMode.toLowerCase(),
          'wal',
          reason: '$adapterId must enable WAL mode',
        );
        expect(
          pragmas.synchronous,
          1,
          reason: '$adapterId must set synchronous=NORMAL (1)',
        );
        expect(
          pragmas.cacheSize,
          -8192,
          reason: '$adapterId must set cache_size=-8192 (8 MiB)',
        );
        expect(
          pragmas.tempStoreIsMemory,
          isTrue,
          reason: '$adapterId must use in-memory temp_store',
        );
        expect(
          pragmas.foreignKeys,
          1,
          reason: '$adapterId must set foreign_keys=ON (1)',
        );
        expect(pragmas.matchesStandard, isTrue);
      } finally {
        await adapter.close();
      }
    });

    test('$adapterId passes smoke workloads', () async {
      final dir = Directory.systemTemp.createTempSync('dsb-smoke-$adapterId-');
      addTearDown(() {
        try {
          dir.deleteSync(recursive: true);
        } catch (_) {}
      });

      for (final workload in allWorkloads) {
        final adapter = createAdapter(adapterId);
        await adapter.open(p.join(dir.path, '${workload.id}.db'));
        try {
          final outcome = await runWorkload(adapter, workload.id, smoke: true);
          if (workload.requiresReactive && !adapter.supportsReactiveStreams) {
            expect(outcome.status, 'unsupported');
          } else {
            expect(
              outcome.status,
              'ok',
              reason: '$adapterId failed ${workload.id}',
            );
            expect(outcome.elapsedMs, greaterThanOrEqualTo(0));
          }
        } finally {
          await adapter.close();
        }
      }
    }, timeout: const Timeout(Duration(minutes: 2)));
  }
}
