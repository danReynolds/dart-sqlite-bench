import 'package:sqlite3/sqlite3.dart' as sqlite3;

import '../adapter.dart';

/// Direct synchronous FFI adapter for `package:sqlite3`.
///
/// Uses an idiomatic per-database [sqlite3.PreparedStatement] cache so hot
/// read/write loops do not unfairly re-prepare identical SQL strings on every
/// call.
final class Sqlite3Adapter extends SqliteBenchAdapter {
  sqlite3.Database? _db;
  final Map<String, sqlite3.PreparedStatement> _stmtCache = {};

  @override
  String get id => 'sqlite3';

  @override
  String get displayName => 'sqlite3';

  @override
  String get executionModel => 'sync (main isolate FFI)';

  @override
  Future<void> open(String path) async {
    final db = sqlite3.sqlite3.open(path);
    for (final pragma in standardSetupPragmas) {
      db.execute(pragma);
    }
    _db = db;
  }

  @override
  Future<void> close() async {
    for (final stmt in _stmtCache.values) {
      stmt.close();
    }
    _stmtCache.clear();
    _db?.close();
    _db = null;
  }

  sqlite3.PreparedStatement _prepareCached(String sql) {
    return _stmtCache.putIfAbsent(sql, () => _db!.prepare(sql));
  }

  bool _isCacheable(String sql) {
    final upper = sql.trimLeft().toUpperCase();
    return upper.startsWith('SELECT') ||
        upper.startsWith('INSERT') ||
        upper.startsWith('UPDATE') ||
        upper.startsWith('DELETE');
  }

  @override
  Future<void> execute(String sql, [List<Object?> params = const []]) async {
    if (params.isEmpty && !_isCacheable(sql)) {
      _db!.execute(sql);
      return;
    }
    if (_isCacheable(sql)) {
      _prepareCached(sql).execute(params);
    } else {
      _db!.execute(sql, params);
    }
  }

  @override
  Future<List<Map<String, Object?>>> select(
    String sql, [
    List<Object?> params = const [],
  ]) async {
    final result = _isCacheable(sql)
        ? _prepareCached(sql).select(params)
        : _db!.select(sql, params);
    return [
      for (final row in result) Map<String, Object?>.from(row),
    ];
  }

  @override
  Future<void> executeBatch(String sql, List<List<Object?>> paramSets) async {
    final db = _db!;
    final stmt = _prepareCached(sql);
    db.execute('BEGIN');
    try {
      for (final params in paramSets) {
        stmt.execute(params);
      }
      db.execute('COMMIT');
    } catch (_) {
      db.execute('ROLLBACK');
      rethrow;
    }
  }
}
