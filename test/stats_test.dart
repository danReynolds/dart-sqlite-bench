import 'package:dart_sqlite_bench/src/stats.dart';
import 'package:test/test.dart';

void main() {
  test('SampleStats computes median, IQR, and CV% accurately', () {
    final stats = SampleStats.fromValues([10, 12, 14, 16, 18]);
    expect(stats.count, 5);
    expect(stats.median, 14.0);
    expect(stats.q1, 12.0);
    expect(stats.q3, 16.0);
    expect(stats.iqr, 4.0);
    expect(stats.min, 10.0);
    expect(stats.max, 18.0);
    expect(stats.cvPercent, greaterThan(0));
  });

  test('mannWhitneyTwoSided detects clear shifts and handles ties', () {
    final clear = mannWhitneyTwoSided(
      [100, 102, 104, 106, 108],
      [70, 72, 74, 76, 78],
    );
    expect(clear, isNotNull);
    expect(clear!.pValue, lessThan(0.02));
    expect(clear.rankDirection, lessThan(0));

    final tied = mannWhitneyTwoSided([5, 5, 5, 5], [5, 5, 5, 5]);
    expect(tied, isNotNull);
    expect(tied!.pValue, 1.0);
    expect(tied.rankDirection, 0.0);
  });
}
