import 'dart:convert';
import 'dart:io';

import 'package:args/args.dart';
import 'package:dart_sqlite_bench/src/adapters/registry.dart';
import 'package:dart_sqlite_bench/src/workloads.dart';

/// Isolated single-process benchmark worker.
///
/// Always invoked by `bin/bench.dart` as an AOT-compiled binary on a fresh
/// temporary database path so page caches, statement caches, and Dart heaps
/// cannot bleed across libraries or repeats.
Future<void> main(List<String> args) async {
  final parser = ArgParser()
    ..addOption('adapter', mandatory: true)
    ..addOption('workload')
    ..addOption('db', mandatory: true)
    ..addFlag('smoke', defaultsTo: false)
    ..addFlag('inspect-pragmas', defaultsTo: false);

  final parsed = parser.parse(args);
  final adapterId = parsed.option('adapter')!;
  final workloadId = parsed.option('workload');
  final dbPath = parsed.option('db')!;
  final smoke = parsed.flag('smoke');
  final inspectOnly = parsed.flag('inspect-pragmas');

  final adapter = createAdapter(adapterId);
  try {
    await adapter.open(dbPath);
    if (inspectOnly) {
      final pragmas = await adapter.inspectPragmas();
      stdout.writeln(
        jsonEncode({
          'adapter_id': adapter.id,
          'display_name': adapter.displayName,
          'execution_model': adapter.executionModel,
          'supports_reactive': adapter.supportsReactiveStreams,
          'pragmas': pragmas.toJson(),
        }),
      );
      return;
    }

    if (workloadId == null || workloadId.isEmpty) {
      stderr.writeln('worker requires --workload or --inspect-pragmas');
      exitCode = 64;
      return;
    }

    final outcome = await runWorkload(adapter, workloadId, smoke: smoke);
    final peakRssMb = ProcessInfo.maxRss / (1024 * 1024);

    stdout.writeln(
      jsonEncode({
        'adapter_id': adapter.id,
        'display_name': adapter.displayName,
        'execution_model': adapter.executionModel,
        'peak_rss_mb': peakRssMb,
        ...outcome.toJson(),
      }),
    );
  } finally {
    await adapter.close();
  }
}
