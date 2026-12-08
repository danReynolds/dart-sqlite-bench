import 'package:sqflite_common_ffi/sqflite_ffi.dart';

import '../adapter.dart';

/// Idiomatic adapter for `package:sqflite_common_ffi`.
///
/// Runs SQLite operations on sqflite's single background worker isolate and
/// uses `batch.commit(noResult: true)` for bulk writes.
final class SqfliteFfiAdapter extends SqliteBenchAdapter {
  static bool _initialized = false;
  Database? _db;

  @override
  String get id => 'sqflite_ffi';

  @override
  String get displayName => 'sqflite_common_ffi';

  @override
  String get executionModel => 'async (single worker isolate)';

  @override
  Future<void> open(String path) async {
    if (!_initialized) {
      sqfliteFfiInit();
      _initialized = true;
    }
    _db = await databaseFactoryFfi.openDatabase(
      path,
      options: OpenDatabaseOptions(
        singleInstance: false,
        onConfigure: (db) async {
          for (final pragma in standardSetupPragmas) {
            await db.rawQuery(pragma);
          }
        },
      ),
    );
  }

  @override
  Future<void> close() async {
    await _db?.close();
    _db = null;
  }

  @override
  Future<void> execute(String sql, [List<Object?> params = const []]) async {
    await _db!.execute(sql, params.isEmpty ? null : params);
  }

  @override
  Future<List<Map<String, Object?>>> select(
    String sql, [
    List<Object?> params = const [],
  ]) async {
    final rows = await _db!.rawQuery(sql, params.isEmpty ? null : params);
    return [
      for (final row in rows) Map<String, Object?>.from(row),
    ];
  }

  @override
  Future<void> executeBatch(String sql, List<List<Object?>> paramSets) async {
    final batch = _db!.batch();
    for (final params in paramSets) {
      batch.execute(sql, params);
    }
    await batch.commit(noResult: true);
  }
}
