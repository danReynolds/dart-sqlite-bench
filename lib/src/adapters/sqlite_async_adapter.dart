import 'package:sqlite_async/native.dart';
import 'package:sqlite_async/sqlite_async.dart';

import '../adapter.dart';

/// Idiomatic adapter for `package:sqlite_async` using its real background
/// isolate connection pool (1 writer + concurrent readers).
final class SqliteAsyncAdapter extends SqliteBenchAdapter
    implements ReactiveBenchAdapter {
  SqliteDatabase? _db;

  @override
  String get id => 'sqlite_async';

  @override
  String get displayName => 'sqlite_async';

  @override
  String get executionModel => 'async (Dart isolate pool)';

  @override
  Future<void> open(String path) async {
    _db = SqliteDatabase.withFactory(
      _BenchOpenFactory(
        path: path,
        sqliteOptions: const SqliteOptions(
          journalMode: SqliteJournalMode.wal,
          synchronous: SqliteSynchronous.normal,
          lockTimeout: Duration(milliseconds: 5000),
        ),
      ),
    );
    await _db!.initialize();
  }

  @override
  Future<void> close() async {
    await _db?.close();
    _db = null;
  }

  @override
  Future<void> execute(String sql, [List<Object?> params = const []]) async {
    await _db!.execute(sql, params);
  }

  @override
  Future<List<Map<String, Object?>>> select(
    String sql, [
    List<Object?> params = const [],
  ]) async {
    final rows = await _db!.getAll(sql, params);
    return [
      for (final row in rows) Map<String, Object?>.from(row),
    ];
  }

  @override
  Future<void> executeBatch(String sql, List<List<Object?>> paramSets) async {
    await _db!.executeBatch(sql, paramSets);
  }

  @override
  Stream<List<Map<String, Object?>>> watch(
    String sql, {
    List<Object?> params = const [],
    Set<String> readsFrom = const {},
  }) {
    return _db!
        .watchUnthrottled(
          sql,
          parameters: params,
          triggerOnTables: readsFrom.isEmpty ? null : readsFrom,
        )
        .map(
          (rows) => [
            for (final row in rows) Map<String, Object?>.from(row),
          ],
        );
  }
}

base class _BenchOpenFactory extends NativeSqliteOpenFactory {
  _BenchOpenFactory({required super.path, super.sqliteOptions});

  @override
  List<String> pragmaStatements(SqliteOpenOptions options) {
    return [
      ...super.pragmaStatements(options),
      'PRAGMA cache_size = -8192',
      'PRAGMA temp_store = MEMORY',
      'PRAGMA foreign_keys = ON',
    ];
  }
}
