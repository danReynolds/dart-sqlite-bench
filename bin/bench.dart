import 'dart:convert';
import 'dart:io';

import 'package:args/args.dart';
import 'package:dart_sqlite_bench/src/adapters/registry.dart';
import 'package:dart_sqlite_bench/src/report.dart';
import 'package:dart_sqlite_bench/src/stats.dart';
import 'package:dart_sqlite_bench/src/workloads.dart';
import 'package:path/path.dart' as p;

Future<void> main(List<String> args) async {
  final parser = ArgParser()
    ..addOption(
      'adapters',
      defaultsTo: allAdapterIds.join(','),
      help: 'Comma-separated adapters (${allAdapterIds.join(', ')})',
    )
    ..addOption(
      'workloads',
      defaultsTo: 'all',
      help: 'Comma-separated workload IDs or "all"',
    )
    ..addOption('repeats', defaultsTo: '5', help: 'Repetitions per cell')
    ..addFlag('smoke', defaultsTo: false, help: 'Run fast CI-scale workloads')
    ..addOption(
      'out-dir',
      defaultsTo: 'results',
      help: 'Directory for results.md, results.json, and summary.svg',
    )
    ..addOption(
      'compare-to',
      help:
          'Optional baseline results.json to compare medians + Mann-Whitney U',
    )
    ..addFlag(
      'profile',
      defaultsTo: false,
      help: 'Run a separate opt-in tracelite coarse profiling pass (never '
          'mixed with timed AOT runs)',
    )
    ..addOption(
      'tracelite-root',
      help: 'Path to a local tracelite checkout (used with --profile)',
    )
    ..addFlag('help', abbr: 'h', negatable: false, help: 'Show usage');

  final parsed = parser.parse(args);
  if (parsed.flag('help')) {
    stdout
      ..writeln('dart-sqlite-bench — Neutral AOT SQLite benchmark runner')
      ..writeln()
      ..writeln(parser.usage);
    return;
  }

  final adapterIds = _parseCsv(parsed.option('adapters')!);
  for (final id in adapterIds) {
    if (!allAdapterIds.contains(id)) {
      stderr.writeln('Unknown adapter: $id');
      exitCode = 64;
      return;
    }
  }

  final workloadsArg = parsed.option('workloads')!;
  final workloads = workloadsArg == 'all'
      ? allWorkloads
      : [for (final id in _parseCsv(workloadsArg)) workloadById(id)];

  final repeats = int.tryParse(parsed.option('repeats')!) ?? 5;
  if (repeats < 1) {
    stderr.writeln('--repeats must be >= 1');
    exitCode = 64;
    return;
  }
  final smoke = parsed.flag('smoke');
  final outDir = Directory(parsed.option('out-dir')!);
  final compareToPath = parsed.option('compare-to');
  final profileMode = parsed.flag('profile');
  final traceliteRoot = parsed.option('tracelite-root');

  if (profileMode) {
    await _runTraceliteProfilePass(
      adapterIds: adapterIds,
      workloads: workloads,
      smoke: smoke,
      traceliteRoot: traceliteRoot,
      outDir: outDir,
    );
    return;
  }

  stdout.writeln('==> Compiling AOT worker bundle (`dart build cli`)...');
  final workerExe = await _buildAotWorker();
  stdout.writeln('    Worker binary: $workerExe');

  final lockVersions = _readLockVersions();
  final tempRoot = Directory.systemTemp.createTempSync('dart-sqlite-bench-');

  try {
    stdout.writeln(
        '==> Verifying PRAGMA parity across ${adapterIds.length} libraries...');
    final adapterInfo = <String, Map<String, Object?>>{};
    for (final id in adapterIds) {
      final dbPath = p.join(tempRoot.path, 'pragma_$id.db');
      final res = await _invokeWorker(
        workerExe,
        ['--adapter=$id', '--db=$dbPath', '--inspect-pragmas'],
      );
      _deleteDbFiles(dbPath);
      final json = jsonDecode(res) as Map<String, Object?>;
      json['package_version'] = lockVersions[_packageNameForAdapter(id)] ?? '-';
      adapterInfo[id] = json;

      final pragmas = json['pragmas']! as Map<String, Object?>;
      final ok = pragmas['matches_standard'] == true;
      stdout.writeln(
        '    $id (${json['package_version']}): '
        'SQLite ${pragmas['sqlite_version']}, '
        'journal=${pragmas['journal_mode']}, '
        'sync=${pragmas['synchronous']}, '
        'cache=${pragmas['cache_size']} '
        '${ok ? "[PARITY OK]" : "[PARITY DIFF]"}',
      );
    }

    final resultsByWorkload = <String, List<AdapterRunSummary>>{};
    for (final w in workloads) {
      stdout.writeln('\n==> Workload: ${w.title} (${w.id})');
      final samplesPrimary = {for (final id in adapterIds) id: <double>[]};
      final samplesElapsed = {for (final id in adapterIds) id: <double>[]};
      final samplesRss = {for (final id in adapterIds) id: <double>[]};
      final statuses = <String, String>{};
      final unsupportedReasons = <String, String>{};

      // Interleaved forward/reverse order per repeat cancels thermal/OS drift.
      for (var rep = 1; rep <= repeats; rep++) {
        final order = rep.isOdd ? adapterIds : adapterIds.reversed.toList();
        for (final id in order) {
          if (statuses[id] == 'unsupported') continue;
          final dbPath = p.join(tempRoot.path, '${w.id}_${id}_r$rep.db');
          try {
            final raw = await _invokeWorker(workerExe, [
              '--adapter=$id',
              '--workload=${w.id}',
              '--db=$dbPath',
              if (smoke) '--smoke',
            ]);
            final payload = jsonDecode(raw) as Map<String, Object?>;
            final status = payload['status']! as String;
            if (status == 'unsupported') {
              statuses[id] = 'unsupported';
              unsupportedReasons[id] =
                  payload['unsupported_reason'] as String? ?? 'unsupported';
              continue;
            }
            statuses[id] = 'ok';
            samplesPrimary[id]!.add(
              (payload['primary_metric_ms']! as num).toDouble(),
            );
            samplesElapsed[id]!.add(
              (payload['elapsed_ms']! as num).toDouble(),
            );
            samplesRss[id]!.add(
              (payload['peak_rss_mb']! as num).toDouble(),
            );
          } catch (error) {
            stderr.writeln('    [ERR] ${w.id} / $id (rep $rep): $error');
            statuses[id] = 'failed';
          } finally {
            _deleteDbFiles(dbPath);
          }
        }
      }

      final summaries = <AdapterRunSummary>[];
      for (final id in adapterIds) {
        final info = adapterInfo[id]!;
        final st = statuses[id] ?? 'failed';
        final pStats = SampleStats.fromValues(samplesPrimary[id]!);
        final eStats = SampleStats.fromValues(samplesElapsed[id]!);
        final rStats = SampleStats.fromValues(samplesRss[id]!);
        summaries.add(
          AdapterRunSummary(
            adapterId: id,
            displayName: info['display_name']! as String,
            executionModel: info['execution_model']! as String,
            status: st,
            primaryStats: pStats,
            elapsedStats: eStats,
            peakRssMbStats: rStats,
            samplesMs: samplesPrimary[id]!,
            unsupportedReason: unsupportedReasons[id],
          ),
        );
        if (st == 'ok') {
          stdout.writeln(
            '    ${id.padRight(14)} median=${pStats.median.toStringAsFixed(2).padLeft(8)} ms  '
            'iqr=${pStats.iqr.toStringAsFixed(2).padLeft(6)} ms  '
            'cv=${pStats.cvPercent.toStringAsFixed(1).padLeft(5)}%  '
            'rss=${rStats.median.toStringAsFixed(1)} MB',
          );
        } else {
          stdout.writeln('    ${id.padRight(14)} $st');
        }
      }
      resultsByWorkload[w.id] = summaries;
    }

    final environment = await _collectEnvironment();
    final artifact = <String, Object?>{
      'schema': benchArtifactSchema,
      'environment': environment,
      'repeats': repeats,
      'smoke': smoke,
      'adapters': adapterInfo,
      'workloads': [for (final w in workloads) w.toJson()],
      'results': {
        for (final entry in resultsByWorkload.entries)
          entry.key: [for (final r in entry.value) r.toJson()],
      },
    };

    outDir.createSync(recursive: true);
    final jsonPath = p.join(outDir.path, 'results.json');
    final mdPath = p.join(outDir.path, 'results.md');
    final svgPath = p.join(outDir.path, 'summary.svg');

    File(jsonPath).writeAsStringSync(
      '${const JsonEncoder.withIndent('  ').convert(artifact)}\n',
    );
    final markdown = renderMarkdownReport(
      environment: environment,
      adapterInfo: adapterInfo,
      workloads: workloads,
      resultsByWorkload: resultsByWorkload,
      repeats: repeats,
      smoke: smoke,
    );
    File(mdPath).writeAsStringSync(markdown);
    File(svgPath).writeAsStringSync(
      renderSummarySvg(
        workloads: workloads,
        resultsByWorkload: resultsByWorkload,
        adapterIds: adapterIds,
      ),
    );

    stdout
      ..writeln('\n==> Wrote benchmark artifacts:')
      ..writeln('    - $mdPath')
      ..writeln('    - $jsonPath')
      ..writeln('    - $svgPath');

    if (compareToPath != null && compareToPath.isNotEmpty) {
      _printComparison(compareToPath, artifact);
    }
  } finally {
    try {
      tempRoot.deleteSync(recursive: true);
    } catch (_) {}
  }
}

Future<String> _buildAotWorker() async {
  final bundleDir = Directory(p.join('build', 'worker_aot'));
  if (bundleDir.existsSync()) {
    bundleDir.deleteSync(recursive: true);
  }
  final result = await Process.run(
    Platform.resolvedExecutable,
    ['build', 'cli', '-t', 'bin/worker.dart', '-o', bundleDir.path],
  );
  if (result.exitCode != 0) {
    throw StateError(
      'dart build cli failed (exit ${result.exitCode}):\n'
      '${result.stdout}\n${result.stderr}',
    );
  }
  final exeName = Platform.isWindows ? 'worker.exe' : 'worker';
  final exePath = p.join(bundleDir.path, 'bundle', 'bin', exeName);
  if (!File(exePath).existsSync()) {
    throw StateError('Expected AOT worker binary at $exePath');
  }
  return File(exePath).absolute.path;
}

Future<String> _invokeWorker(String exePath, List<String> args) async {
  final result = await Process.run(exePath, args);
  if (result.exitCode != 0) {
    throw StateError(
      'worker exited ${result.exitCode}\nstdout: ${result.stdout}\n'
      'stderr: ${result.stderr}',
    );
  }
  final lines = (result.stdout as String)
      .split('\n')
      .map((l) => l.trim())
      .where((l) => l.isNotEmpty)
      .toList();
  if (lines.isEmpty) {
    throw StateError('worker produced empty output');
  }
  return lines.last;
}

Future<void> _runTraceliteProfilePass({
  required List<String> adapterIds,
  required List<WorkloadSpec> workloads,
  required bool smoke,
  required String? traceliteRoot,
  required Directory outDir,
}) async {
  final root = traceliteRoot ??
      Platform.environment['TRACELITE_ROOT'] ??
      p.normalize(p.join(Directory.current.path, '..', 'tracelite'));
  final shimName = Platform.isMacOS
      ? 'libsqlite_traced.dylib'
      : Platform.isLinux
          ? 'libsqlite_traced.so'
          : 'sqlite_traced.dll';
  final shimPath = p.join(root, 'build', shimName);
  if (!File(shimPath).existsSync()) {
    stderr.writeln(
      'Tracelite SQLite shim not found at $shimPath.\n'
      'Pass --tracelite-root=/path/to/tracelite and build the shim first:\n'
      '  (cd $root && dart run bin/tracelite.dart doctor)',
    );
    exitCode = 66;
    return;
  }

  stdout
    ..writeln('==> Running SEPARATE opt-in tracelite coarse profiling pass')
    ..writeln(
        '    (TRACELITE_SHIM_DETAIL=coarse; never used for timed numbers)')
    ..writeln('    Shim: $shimPath');

  outDir.createSync(recursive: true);
  final tempRoot = Directory.systemTemp.createTempSync('dart-sqlite-profile-');
  try {
    final workerExe = await _buildAotWorker();
    // Copy the AOT bundle into tempRoot and swap its bundled libsqlite3 with
    // tracelite's shim so timed builds remain 100% untouched.
    final origBundle = Directory(p.dirname(p.dirname(workerExe)));
    final profileBundle = Directory(p.join(tempRoot.path, 'profile_bundle'));
    _copyDirectorySync(origBundle, profileBundle);
    final bundledSqliteName = Platform.isMacOS
        ? 'libsqlite3.dylib'
        : Platform.isLinux
            ? 'libsqlite3.so'
            : 'sqlite3.dll';
    final bundledSqlite = File(
      p.join(profileBundle.path, 'lib', bundledSqliteName),
    );
    if (bundledSqlite.existsSync()) {
      File(shimPath).copySync(bundledSqlite.path);
    }
    final profileExe = p.join(
      profileBundle.path,
      'bin',
      p.basename(workerExe),
    );

    for (final w in workloads) {
      for (final id in adapterIds) {
        final regionPath = p.join(tempRoot.path, '${w.id}_$id.tlt-region');
        final dbPath = p.join(tempRoot.path, '${w.id}_$id.db');
        final create = await Process.run(
          Platform.resolvedExecutable,
          [
            'bin/tracelite.dart',
            'create-region',
            '--out=$regionPath',
            '--ring-data-words=131072',
          ],
          workingDirectory: root,
        );
        if (create.exitCode != 0) {
          stderr.writeln('create-region failed: ${create.stderr}');
          continue;
        }
        final env = <String, String>{
          'TRACELITE_REGION': regionPath,
          'TRACELITE_SHIM_DETAIL': 'coarse',
        };
        await Process.run(
          profileExe,
          [
            '--adapter=$id',
            '--workload=${w.id}',
            '--db=$dbPath',
            if (smoke) '--smoke',
          ],
          environment: env,
        );
        final report = await Process.run(
          Platform.resolvedExecutable,
          ['bin/tracelite.dart', 'report', regionPath],
          workingDirectory: root,
        );
        final outFile = File(p.join(outDir.path, 'profile_${w.id}_$id.md'));
        outFile.writeAsStringSync(report.stdout as String);
        stdout.writeln('    Wrote ${outFile.path}');
        _deleteDbFiles(dbPath);
      }
    }
  } finally {
    try {
      tempRoot.deleteSync(recursive: true);
    } catch (_) {}
  }
}

void _copyDirectorySync(Directory source, Directory destination) {
  destination.createSync(recursive: true);
  for (final entity in source.listSync(recursive: false)) {
    final targetPath = p.join(destination.path, p.basename(entity.path));
    if (entity is Directory) {
      _copyDirectorySync(entity, Directory(targetPath));
    } else if (entity is File) {
      entity.copySync(targetPath);
    }
  }
}

void _printComparison(
  String baselinePath,
  Map<String, Object?> candidateArtifact,
) {
  final baseline =
      jsonDecode(File(baselinePath).readAsStringSync()) as Map<String, Object?>;
  final baseResults = baseline['results']! as Map<String, Object?>;
  final candResults = candidateArtifact['results']! as Map<String, Object?>;

  stdout
    ..writeln('\n## A/B Comparison vs `$baselinePath`')
    ..writeln()
    ..writeln('| Workload | Library | Baseline | Candidate | Delta | MW p |')
    ..writeln('|---|---|---:|---:|---:|---:|');

  for (final entry in candResults.entries) {
    final baseList = (baseResults[entry.key] as List<Object?>?)
        ?.cast<Map<String, Object?>>();
    if (baseList == null) continue;
    final baseById = {for (final r in baseList) r['adapter_id']! as String: r};
    for (final candObj in (entry.value! as List<Object?>)) {
      final cand = candObj! as Map<String, Object?>;
      final id = cand['adapter_id']! as String;
      final base = baseById[id];
      if (base == null || base['status'] != 'ok' || cand['status'] != 'ok') {
        continue;
      }
      final baseMed = ((base['primary_stats_ms']!
              as Map<String, Object?>)['median']! as num)
          .toDouble();
      final candMed = ((cand['primary_stats_ms']!
              as Map<String, Object?>)['median']! as num)
          .toDouble();
      final deltaPct =
          baseMed == 0 ? 0.0 : (candMed - baseMed) / baseMed * 100.0;
      final baseSamples = [
        for (final v in (base['samples_ms']! as List<Object?>))
          (v! as num).toDouble(),
      ];
      final candSamples = [
        for (final v in (cand['samples_ms']! as List<Object?>))
          (v! as num).toDouble(),
      ];
      final mw = mannWhitneyTwoSided(baseSamples, candSamples);
      final pStr = mw == null
          ? '-'
          : mw.pValue < 0.001
              ? '<0.001'
              : mw.pValue.toStringAsFixed(3);
      final sign = deltaPct >= 0 ? '+' : '';
      stdout.writeln(
        '| `${entry.key}` | `$id` | ${baseMed.toStringAsFixed(2)} ms | '
        '${candMed.toStringAsFixed(2)} ms | $sign${deltaPct.toStringAsFixed(1)}% | $pStr |',
      );
    }
  }
}

Future<Map<String, Object?>> _collectEnvironment() async {
  var cpu = 'unknown';
  if (Platform.isMacOS) {
    final r = await Process.run('sysctl', ['-n', 'machdep.cpu.brand_string']);
    if (r.exitCode == 0) cpu = (r.stdout as String).trim();
  } else if (Platform.isLinux) {
    final f = File('/proc/cpuinfo');
    if (f.existsSync()) {
      for (final line in f.readAsLinesSync()) {
        if (line.startsWith('model name')) {
          cpu = line.split(':').last.trim();
          break;
        }
      }
    }
  }
  return {
    'os': Platform.operatingSystem,
    'os_version': Platform.operatingSystemVersion,
    'cpu': cpu,
    'cores': Platform.numberOfProcessors,
    'dart_version': Platform.version.split('\n').first,
    'generated_at': DateTime.now().toUtc().toIso8601String(),
  };
}

Map<String, String> _readLockVersions() {
  final lock = File('pubspec.lock');
  if (!lock.existsSync()) return const {};
  final text = lock.readAsStringSync();
  final result = <String, String>{};
  for (final pkg in const [
    'sqlite3',
    'sqflite_common_ffi',
    'drift',
    'sqlite_async',
    'resqlite',
  ]) {
    final match = RegExp(
      '^  $pkg:\\n(?:[ ]{4}.*\\n)*?    version: "([^"]+)"',
      multiLine: true,
    ).firstMatch(text);
    if (match != null) result[pkg] = match.group(1)!;
  }
  return result;
}

String _packageNameForAdapter(String adapterId) =>
    adapterId == 'sqflite_ffi' ? 'sqflite_common_ffi' : adapterId;

List<String> _parseCsv(String raw) =>
    raw.split(',').map((s) => s.trim()).where((s) => s.isNotEmpty).toList();

void _deleteDbFiles(String dbPath) {
  for (final suffix in const ['', '-wal', '-shm', '-journal']) {
    final f = File('$dbPath$suffix');
    if (f.existsSync()) {
      try {
        f.deleteSync();
      } catch (_) {}
    }
  }
}
