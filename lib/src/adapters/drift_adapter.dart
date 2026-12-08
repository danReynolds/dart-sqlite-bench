import 'dart:io';
import 'dart:typed_data';

import 'package:drift/backends.dart' as drift_backend;
import 'package:drift/drift.dart' as drift;
import 'package:drift/native.dart' as drift_native;

import '../adapter.dart';

/// Idiomatic production adapter for `package:drift` using
/// `NativeDatabase.createInBackground` so SQLite runs off the main isolate.
final class DriftAdapter extends SqliteBenchAdapter
    implements ReactiveBenchAdapter {
  _BenchDriftDatabase? _db;

  @override
  String get id => 'drift';

  @override
  String get displayName => 'drift';

  @override
  String get executionModel => 'async (background isolate)';

  @override
  Future<void> open(String path) async {
    final executor = drift_native.NativeDatabase.createInBackground(
      File(path),
      setup: (rawDb) {
        for (final pragma in standardSetupPragmas) {
          rawDb.execute(pragma);
        }
      },
    );
    _db = _BenchDriftDatabase(executor);
    await _db!.executor.ensureOpen(_db!);
  }

  @override
  Future<void> close() async {
    await _db?.close();
    _db = null;
  }

  @override
  Future<void> execute(String sql, [List<Object?> params = const []]) async {
    await _db!.customStatement(sql, params);
    _db!.notifyWrite(sql);
  }

  @override
  Future<List<Map<String, Object?>>> select(
    String sql, [
    List<Object?> params = const [],
  ]) async {
    final rows =
        await _db!.customSelect(sql, variables: _variables(params)).get();
    return [
      for (final row in rows) Map<String, Object?>.from(row.data),
    ];
  }

  @override
  Future<void> executeBatch(String sql, List<List<Object?>> paramSets) async {
    final tx = _db!.executor.beginTransaction();
    await tx.ensureOpen(_db!);
    try {
      await tx.runBatched(
        drift_backend.BatchedStatements(
          [sql],
          [
            for (final params in paramSets)
              drift_backend.ArgumentsForBatchedStatement(0, params),
          ],
        ),
      );
      await tx.send();
    } catch (_) {
      await tx.rollback();
      rethrow;
    }
    _db!.notifyWrite(sql);
  }

  @override
  Stream<List<Map<String, Object?>>> watch(
    String sql, {
    List<Object?> params = const [],
    Set<String> readsFrom = const {},
  }) {
    final tables = _db!.tablesFor(readsFrom);
    return _db!
        .customSelect(sql, variables: _variables(params), readsFrom: tables)
        .watch()
        .map(
          (rows) => [
            for (final row in rows) Map<String, Object?>.from(row.data),
          ],
        );
  }
}

final class _BenchDriftDatabase extends drift.GeneratedDatabase {
  _BenchDriftDatabase(super.executor);

  late final Map<String, _BenchDriftTable> _tables = {
    for (final name in _trackedTableNames) name: _BenchDriftTable(name, this),
  };

  @override
  int get schemaVersion => 1;

  @override
  drift.MigrationStrategy get migration =>
      drift.MigrationStrategy(onCreate: (_) async {});

  @override
  Iterable<drift.TableInfo<drift.Table, dynamic>> get allTables =>
      _tables.values;

  Set<drift.ResultSetImplementation<dynamic, dynamic>> tablesFor(
    Set<String> names,
  ) {
    return {
      for (final name in names)
        if (_tables[name] case final table?) table,
    };
  }

  void notifyWrite(String sql) {
    final match = _writeTablePattern.firstMatch(sql);
    if (match == null) return;
    final tableName = match.group(1)?.toLowerCase();
    final table = _tables[tableName];
    if (table != null) {
      markTablesUpdated([table]);
    }
  }
}

final class _BenchDriftTable extends drift.Table
    with drift.TableInfo<_BenchDriftTable, Map<String, Object?>> {
  _BenchDriftTable(this._name, this.attachedDatabase, [this._alias]);

  final String _name;
  final String? _alias;

  @override
  final drift.DatabaseConnectionUser attachedDatabase;

  @override
  String get actualTableName => _name;

  @override
  String get aliasedName => _alias ?? _name;

  @override
  List<drift.GeneratedColumn<Object>> get $columns => const [];

  @override
  Set<drift.GeneratedColumn<Object>> get $primaryKey => const {};

  @override
  Map<String, Object?> map(
    Map<String, dynamic> data, {
    String? tablePrefix,
  }) =>
      Map<String, Object?>.from(data);

  @override
  _BenchDriftTable createAlias(String alias) =>
      _BenchDriftTable(_name, attachedDatabase, alias);
}

const List<String> _trackedTableNames = [
  'items',
  'reactive_items',
  'payloads',
  'jank_items',
];

final RegExp _writeTablePattern = RegExp(
  r'^\s*(?:INSERT\s+(?:OR\s+\w+\s+)?INTO|UPDATE(?:\s+OR\s+\w+)?|DELETE\s+FROM|REPLACE\s+INTO)\s+["`\[]?([A-Za-z_][A-Za-z0-9_]*)',
  caseSensitive: false,
);

List<drift.Variable<Object>> _variables(List<Object?> params) {
  return [
    for (final value in params)
      switch (value) {
        null => const drift.Variable<Object>(null),
        int v => drift.Variable<int>(v),
        double v => drift.Variable<double>(v),
        String v => drift.Variable<String>(v),
        bool v => drift.Variable<bool>(v),
        Uint8List v => drift.Variable<Uint8List>(v),
        _ => drift.Variable<String>(value.toString()),
      },
  ];
}
