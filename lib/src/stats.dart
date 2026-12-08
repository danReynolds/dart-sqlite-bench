import 'dart:math' as math;

final class SampleStats {
  const SampleStats({
    required this.count,
    required this.min,
    required this.max,
    required this.mean,
    required this.median,
    required this.q1,
    required this.q3,
    required this.iqr,
    required this.stddev,
    required this.cvPercent,
  });

  factory SampleStats.fromValues(List<double> values) {
    if (values.isEmpty) {
      return const SampleStats(
        count: 0,
        min: 0,
        max: 0,
        mean: 0,
        median: 0,
        q1: 0,
        q3: 0,
        iqr: 0,
        stddev: 0,
        cvPercent: 0,
      );
    }
    final sorted = List<double>.of(values)..sort();
    final n = sorted.length;
    final mean = sorted.fold<double>(0, (a, b) => a + b) / n;
    final variance = n < 2
        ? 0.0
        : sorted.fold<double>(0, (s, v) => s + (v - mean) * (v - mean)) /
            (n - 1);
    final stddev = math.sqrt(variance);
    final q1 = _percentile(sorted, 0.25);
    final median = _percentile(sorted, 0.50);
    final q3 = _percentile(sorted, 0.75);
    return SampleStats(
      count: n,
      min: sorted.first,
      max: sorted.last,
      mean: mean,
      median: median,
      q1: q1,
      q3: q3,
      iqr: q3 - q1,
      stddev: stddev,
      cvPercent: mean == 0 ? 0 : (stddev / mean) * 100.0,
    );
  }

  final int count;
  final double min;
  final double max;
  final double mean;
  final double median;
  final double q1;
  final double q3;
  final double iqr;
  final double stddev;
  final double cvPercent;

  Map<String, Object?> toJson() => {
        'count': count,
        'min': min,
        'max': max,
        'mean': mean,
        'median': median,
        'q1': q1,
        'q3': q3,
        'iqr': iqr,
        'stddev': stddev,
        'cv_percent': cvPercent,
      };
}

/// Tie-corrected two-sided Mann-Whitney U test for comparing two sample sets.
final class MannWhitneySummary {
  const MannWhitneySummary({
    required this.pValue,
    required this.rankDirection,
  });

  final double pValue;

  /// Negative when candidate ranks lower (faster) than baseline.
  final double rankDirection;
}

MannWhitneySummary? mannWhitneyTwoSided(
  List<double> baseline,
  List<double> candidate,
) {
  if (baseline.length < 3 || candidate.length < 3) return null;
  final ranked = <_Ranked>[
    for (final v in baseline) _Ranked(v, true),
    for (final v in candidate) _Ranked(v, false),
  ]..sort((a, b) => a.value.compareTo(b.value));

  var tieCubeSum = 0.0;
  var i = 0;
  while (i < ranked.length) {
    var end = i + 1;
    while (end < ranked.length && ranked[end].value == ranked[i].value) {
      end++;
    }
    final t = (end - i).toDouble();
    if (t > 1) tieCubeSum += t * t * t - t;
    final avgRank = (i + 1 + end) / 2.0;
    for (var j = i; j < end; j++) {
      ranked[j].rank = avgRank;
    }
    i = end;
  }

  final n1 = baseline.length;
  final n2 = candidate.length;
  final n = n1 + n2;
  final r1 = ranked
      .where((e) => e.isBaseline)
      .fold<double>(0, (sum, e) => sum + e.rank);
  final u1 = r1 - n1 * (n1 + 1) / 2.0;
  final meanU = n1 * n2 / 2.0;
  final tieCorr = n > 1 ? tieCubeSum / (n * (n - 1)) : 0.0;
  final variance = (n1 * n2 / 12.0) * ((n + 1) - tieCorr);
  if (variance <= 0) {
    return const MannWhitneySummary(pValue: 1.0, rankDirection: 0);
  }
  final continuity = u1 > meanU
      ? -0.5
      : u1 < meanU
          ? 0.5
          : 0.0;
  final z = (u1 - meanU + continuity) / math.sqrt(variance);
  final oneTail = math.min(_normalCdf(z), 1.0 - _normalCdf(z));
  return MannWhitneySummary(
    pValue: math.min(1.0, oneTail * 2.0),
    rankDirection: meanU - u1,
  );
}

double _percentile(List<double> sorted, double p) {
  final pos = (sorted.length - 1) * p;
  final lo = pos.floor();
  final hi = pos.ceil();
  if (lo == hi) return sorted[lo];
  final w = pos - lo;
  return sorted[lo] * (1 - w) + sorted[hi] * w;
}

double _normalCdf(double z) {
  final sign = z < 0 ? -1.0 : 1.0;
  final x = z.abs();
  final t = 1.0 / (1.0 + 0.2316419 * x);
  final y = 1.0 -
      0.3989422804014327 *
          math.exp(-x * x / 2.0) *
          t *
          (0.319381530 +
              t *
                  (-0.356563782 +
                      t *
                          (1.781477937 +
                              t * (-1.821255978 + 1.330274429 * t))));
  return sign == 1.0 ? y : 1.0 - y;
}

final class _Ranked {
  _Ranked(this.value, this.isBaseline);
  final double value;
  final bool isBaseline;
  double rank = 0;
}
