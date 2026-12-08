import 'stats.dart';
import 'workloads.dart';

const String benchArtifactSchema = 'dart_sqlite_bench.v1';

final class AdapterRunSummary {
  const AdapterRunSummary({
    required this.adapterId,
    required this.displayName,
    required this.executionModel,
    required this.status,
    required this.primaryStats,
    required this.elapsedStats,
    required this.peakRssMbStats,
    required this.samplesMs,
    this.unsupportedReason,
  });

  final String adapterId;
  final String displayName;
  final String executionModel;
  final String status; // 'ok' | 'unsupported' | 'failed'
  final SampleStats primaryStats;
  final SampleStats elapsedStats;
  final SampleStats peakRssMbStats;
  final List<double> samplesMs;
  final String? unsupportedReason;

  Map<String, Object?> toJson() => {
        'adapter_id': adapterId,
        'display_name': displayName,
        'execution_model': executionModel,
        'status': status,
        'primary_stats_ms': primaryStats.toJson(),
        'elapsed_stats_ms': elapsedStats.toJson(),
        'peak_rss_mb': peakRssMbStats.toJson(),
        'samples_ms': samplesMs,
        if (unsupportedReason != null) 'unsupported_reason': unsupportedReason,
      };
}

String renderMarkdownReport({
  required Map<String, Object?> environment,
  required Map<String, Map<String, Object?>> adapterInfo,
  required List<WorkloadSpec> workloads,
  required Map<String, List<AdapterRunSummary>> resultsByWorkload,
  required int repeats,
  required bool smoke,
}) {
  final buf = StringBuffer()
    ..writeln('# dart-sqlite-bench Results')
    ..writeln()
    ..writeln(
      'Mode: **AOT (`dart compile exe`)**, fresh process per repeat, '
      'interleaved forward/reverse order, untraced. '
      'Repeats: **$repeats**${smoke ? ' (`--smoke` scale)' : ''}.',
    )
    ..writeln()
    ..writeln('## Environment')
    ..writeln()
    ..writeln(
        '- **OS:** `${environment['os']}` (`${environment['os_version']}`)')
    ..writeln(
        '- **CPU:** `${environment['cpu']}` (${environment['cores']} cores)')
    ..writeln('- **Dart SDK:** `${environment['dart_version']}`')
    ..writeln('- **Generated:** `${environment['generated_at']}`')
    ..writeln()
    ..writeln('## Libraries & Verified PRAGMA Parity')
    ..writeln()
    ..writeln(
      '| Library | Package Version | Execution Model | SQLite | Journal | '
      'Sync | Cache | Parity |',
    )
    ..writeln('|---|---|---|---|---|---:|---:|---|');

  for (final entry in adapterInfo.entries) {
    final info = entry.value;
    final pragmas = info['pragmas'] as Map<String, Object?>?;
    final parity = pragmas?['matches_standard'] == true ? 'OK' : 'DIFF';
    buf.writeln(
      '| `${entry.key}` | `${info['package_version'] ?? '-'}` | '
      '${info['execution_model']} | '
      '`${pragmas?['sqlite_version'] ?? '-'}` | '
      '`${pragmas?['journal_mode'] ?? '-'}` | '
      '${pragmas?['synchronous'] ?? '-'} | '
      '${pragmas?['cache_size'] ?? '-'} | '
      '**$parity** |',
    );
  }

  buf
    ..writeln()
    ..writeln('## Summary (Median ms — lower is better)')
    ..writeln();

  final adapterIds = adapterInfo.keys.toList();
  buf.write('| Workload |');
  for (final id in adapterIds) {
    buf.write(' `$id` |');
  }
  buf.writeln();
  buf.write('|---|');
  for (var i = 0; i < adapterIds.length; i++) {
    buf.write('---:|');
  }
  buf.writeln();

  for (final w in workloads) {
    final rows = resultsByWorkload[w.id] ?? const [];
    final byId = {for (final r in rows) r.adapterId: r};
    final okValues = [
      for (final r in rows)
        if (r.status == 'ok') r.primaryStats.median,
    ];
    final best =
        okValues.isEmpty ? null : okValues.reduce((a, b) => a < b ? a : b);

    buf.write('| **${w.title}** |');
    for (final id in adapterIds) {
      final r = byId[id];
      if (r == null) {
        buf.write(' - |');
      } else if (r.status == 'unsupported') {
        buf.write(' N/A |');
      } else if (r.status != 'ok') {
        buf.write(' ERR |');
      } else {
        final formatted = _fmtMs(r.primaryStats.median);
        final isBest =
            best != null && (r.primaryStats.median - best).abs() < 1e-6;
        buf.write(isBest ? ' **$formatted** |' : ' $formatted |');
      }
    }
    buf.writeln();
  }

  buf
    ..writeln()
    ..writeln('## Detailed Per-Workload Breakdown')
    ..writeln();

  for (final w in workloads) {
    final rows = resultsByWorkload[w.id] ?? const [];
    buf
      ..writeln('### ${w.title}')
      ..writeln()
      ..writeln(w.description)
      ..writeln();

    if (w.isJankMetric) {
      buf
        ..writeln(
          '| Library | Max Stall Median | IQR | CV% | Scan Elapsed | Peak RSS |',
        )
        ..writeln('|---|---:|---:|---:|---:|---:|');
      for (final r in rows) {
        if (r.status != 'ok') {
          buf.writeln(
            '| `${r.adapterId}` | ${r.status} | - | - | - | - |',
          );
          continue;
        }
        buf.writeln(
          '| `${r.adapterId}` | ${_fmtMs(r.primaryStats.median)} | '
          '${_fmtMs(r.primaryStats.iqr)} | '
          '${r.primaryStats.cvPercent.toStringAsFixed(1)}% | '
          '${_fmtMs(r.elapsedStats.median)} | '
          '${r.peakRssMbStats.median.toStringAsFixed(1)} MB |',
        );
      }
    } else {
      final baseline = rows
          .where((r) => r.adapterId == 'sqlite3' && r.status == 'ok')
          .firstOrNull;
      buf
        ..writeln(
          '| Library | Median | IQR | Min / Max | CV% | vs `sqlite3` | Peak RSS |',
        )
        ..writeln('|---|---:|---:|---:|---:|---:|---:|');
      for (final r in rows) {
        if (r.status == 'unsupported') {
          buf.writeln(
            '| `${r.adapterId}` | N/A | - | - | - | - | - |',
          );
          continue;
        }
        if (r.status != 'ok') {
          buf.writeln(
            '| `${r.adapterId}` | ERR | - | - | - | - | - |',
          );
          continue;
        }
        final ratio = (baseline != null && baseline.primaryStats.median > 0)
            ? '${(r.primaryStats.median / baseline.primaryStats.median).toStringAsFixed(2)}×'
            : '-';
        buf.writeln(
          '| `${r.adapterId}` | ${_fmtMs(r.primaryStats.median)} | '
          '${_fmtMs(r.primaryStats.iqr)} | '
          '${_fmtMs(r.primaryStats.min)} / ${_fmtMs(r.primaryStats.max)} | '
          '${r.primaryStats.cvPercent.toStringAsFixed(1)}% | '
          '$ratio | '
          '${r.peakRssMbStats.median.toStringAsFixed(1)} MB |',
        );
      }
    }
    buf.writeln();
  }

  return buf.toString();
}

/// Renders a clean, self-contained dark/light-neutral SVG horizontal bar chart
/// summarizing median latencies across workloads for embedding in READMEs.
String renderSummarySvg({
  required List<WorkloadSpec> workloads,
  required Map<String, List<AdapterRunSummary>> resultsByWorkload,
  required List<String> adapterIds,
}) {
  const palette = <String, String>{
    'sqlite3': '#64748b',
    'sqflite_ffi': '#f59e0b',
    'drift': '#3b82f6',
    'sqlite_async': '#a855f7',
    'resqlite': '#10b981',
  };

  const width = 880;
  const leftMargin = 220;
  const rightMargin = 110;
  const barArea = width - leftMargin - rightMargin;
  const barHeight = 16;
  const barGap = 4;
  const groupPad = 26;
  const topHeader = 74;

  final groupHeight = adapterIds.length * (barHeight + barGap) + groupPad;
  final totalHeight = topHeader + workloads.length * groupHeight + 30;

  final sb = StringBuffer()
    ..writeln(
      '<svg xmlns="http://www.w3.org/2000/svg" width="$width" '
      'height="$totalHeight" viewBox="0 0 $width $totalHeight">',
    )
    ..writeln(
      '<style>'
      'text { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", '
      'Roboto, sans-serif; fill: #0f172a; }'
      '.title { font-size: 18px; font-weight: 700; }'
      '.subtitle { font-size: 12px; fill: #475569; }'
      '.wlabel { font-size: 12px; font-weight: 600; }'
      '.vlabel { font-size: 11px; fill: #334155; }'
      '.legend { font-size: 11px; font-weight: 600; }'
      '</style>',
    )
    ..writeln('<rect width="100%" height="100%" fill="#ffffff" rx="8"/>')
    ..writeln(
      '<text x="24" y="30" class="title">dart-sqlite-bench — Median Latency '
      '&amp; UI Stall (ms, lower is better)</text>',
    )
    ..writeln(
      '<text x="24" y="48" class="subtitle">AOT compiled, fresh process per '
      'repeat, interleaved order, identical WAL PRAGMAs</text>',
    );

  // Legend
  var lx = 24;
  for (final id in adapterIds) {
    final color = palette[id] ?? '#475569';
    sb
      ..writeln(
          '<rect x="$lx" y="56" width="10" height="10" rx="2" fill="$color"/>')
      ..writeln('<text x="${lx + 15}" y="65" class="legend">$id</text>');
    lx += 120;
  }

  var y = topHeader;
  for (final w in workloads) {
    final rows = resultsByWorkload[w.id] ?? const [];
    final byId = {for (final r in rows) r.adapterId: r};
    var maxVal = 0.0;
    for (final r in rows) {
      if (r.status == 'ok' && r.primaryStats.median > maxVal) {
        maxVal = r.primaryStats.median;
      }
    }
    if (maxVal <= 0) maxVal = 1.0;

    sb.writeln(
      '<text x="24" y="${y + 14}" class="wlabel">${_xmlEscape(w.title)}</text>',
    );
    var by = y;
    for (final id in adapterIds) {
      final r = byId[id];
      final color = palette[id] ?? '#475569';
      if (r != null && r.status == 'ok') {
        final bw = (r.primaryStats.median / maxVal * barArea)
            .clamp(2.0, barArea.toDouble());
        sb
          ..writeln(
            '<rect x="$leftMargin" y="$by" width="${bw.toStringAsFixed(1)}" '
            'height="$barHeight" rx="3" fill="$color"/>',
          )
          ..writeln(
            '<text x="${(leftMargin + bw + 6).toStringAsFixed(1)}" '
            'y="${by + 12}" class="vlabel">$id: ${_fmtMs(r.primaryStats.median)}</text>',
          );
      } else {
        sb.writeln(
          '<text x="$leftMargin" y="${by + 12}" class="vlabel">$id: N/A</text>',
        );
      }
      by += barHeight + barGap;
    }
    y += groupHeight;
  }

  sb.writeln('</svg>');
  return sb.toString();
}

String _fmtMs(double ms) {
  if (ms >= 100) return '${ms.toStringAsFixed(1)} ms';
  if (ms >= 10) return '${ms.toStringAsFixed(2)} ms';
  return '${ms.toStringAsFixed(2)} ms';
}

String _xmlEscape(String s) =>
    s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
