import 'package:resqlite/resqlite.dart' as resqlite;

import '../adapter.dart';

/// Idiomatic adapter for `package:resqlite` using its native C reader/writer
/// connection pool and column-level reactive query streams.
final class ResqliteAdapter extends SqliteBenchAdapter
    implements ReactiveBenchAdapter {
  resqlite.Database? _db;

  @override
  String get id => 'resqlite';

  @override
  String get displayName => 'resqlite';

  @override
  String get executionModel => 'async (native worker pool)';

  @override
  Future<void> open(String path) async {
    final db = await resqlite.Database.open(path);
    // resqlite defaults to WAL + synchronous=NORMAL + busy_timeout=5000 +
    // temp_store=MEMORY + foreign_keys=ON + cache_size=-8000 on writer/readers.
    _db = db;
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
  ]) {
    return _db!.select(sql, params).get();
  }

  @override
  Future<void> executeBatch(String sql, List<List<Object?>> paramSets) {
    return _db!.executeBatch(sql, paramSets);
  }

  @override
  Stream<List<Map<String, Object?>>> watch(
    String sql, {
    List<Object?> params = const [],
    Set<String> readsFrom = const {},
  }) {
    return _db!.select(sql, params).stream();
  }
}
