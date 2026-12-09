import 'dart:convert';
import 'dart:io';

import 'package:path/path.dart' as p;

/// Copies benchmark JSON artifacts from `results/` into `docs/data/` and writes
/// `docs/data/manifest.json` for the static GitHub Pages dashboard.
void main() {
  final resultsDir = Directory('results');
  if (!resultsDir.existsSync()) {
    stderr.writeln('results/ directory does not exist.');
    exitCode = 66;
    return;
  }

  final dataDir = Directory(p.join('docs', 'data'))
    ..createSync(recursive: true);

  final jsonFiles = resultsDir
      .listSync()
      .whereType<File>()
      .where((f) => f.path.endsWith('.json'))
      .toList()
    ..sort((a, b) => p.basename(a.path).compareTo(p.basename(b.path)));

  final datasets = <Map<String, Object?>>[];
  for (final file in jsonFiles) {
    final name = p.basename(file.path);
    final raw = file.readAsStringSync();
    final decoded = jsonDecode(raw) as Map<String, Object?>;
    if (decoded['schema'] != 'dart_sqlite_bench.v1') continue;

    final env = decoded['environment']! as Map<String, Object?>;
    final cpu = (env['cpu'] as String? ?? 'Unknown CPU').trim();
    final os = (env['os'] as String? ?? 'unknown').trim();
    final cores = env['cores'];
    final repeats = decoded['repeats'];
    final generatedAt = env['generated_at'] as String? ?? '';

    file.copySync(p.join(dataDir.path, name));
    datasets.add({
      'id': p.basenameWithoutExtension(name),
      'file': 'data/$name',
      'label': '$cpu · ${_prettyOs(os)} ($cores cores, $repeats× AOT)',
      'cpu': cpu,
      'os': os,
      'cores': cores,
      'repeats': repeats,
      'generated_at': generatedAt,
    });
  }

  final manifest = {
    'generated_at': DateTime.now().toUtc().toIso8601String(),
    'default_dataset': datasets.isEmpty ? null : datasets.first['id'],
    'datasets': datasets,
  };

  File(p.join(dataDir.path, 'manifest.json')).writeAsStringSync(
    '${const JsonEncoder.withIndent('  ').convert(manifest)}\n',
  );
  stdout.writeln(
    'Synced ${datasets.length} dataset(s) to docs/data/manifest.json',
  );
}

String _prettyOs(String os) => switch (os) {
      'macos' => 'macOS',
      'linux' => 'Linux',
      'windows' => 'Windows',
      _ => os,
    };
