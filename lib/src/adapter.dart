/// Canonical SQLite PRAGMAs applied by every adapter so every library runs
/// under identical durability, concurrency, and memory settings.
const List<String> standardSetupPragmas = [
  'PRAGMA journal_mode = WAL',
  'PRAGMA synchronous = NORMAL',
  'PRAGMA busy_timeout = 5000',
  'PRAGMA cache_size = -8192',
  'PRAGMA temp_store = MEMORY',
  'PRAGMA foreign_keys = ON',
];

/// Verified runtime PRAGMA state observed on a live connection.
final class PragmaSnapshot {
  const PragmaSnapshot({
    required this.sqliteVersion,
    required this.journalMode,
    required this.synchronous,
    required this.cacheSize,
    required this.pageSize,
    required this.tempStore,
    required this.tempStoreIsMemory,
    required this.foreignKeys,
  });

  final String sqliteVersion;
  final String journalMode;
  final int synchronous;
  final int cacheSize;
  final int pageSize;
  final int tempStore;
  final bool tempStoreIsMemory;
  final int foreignKeys;

  bool get matchesStandard =>
      journalMode.toLowerCase() == 'wal' &&
      synchronous == 1 &&
      cacheSize == -8192 &&
      tempStoreIsMemory &&
      foreignKeys == 1;

  Map<String, Object?> toJson() => {
        'sqlite_version': sqliteVersion,
        'journal_mode': journalMode,
        'synchronous': synchronous,
        'cache_size': cacheSize,
        'page_size': pageSize,
        'temp_store': tempStore,
        'temp_store_is_memory': tempStoreIsMemory,
        'foreign_keys': foreignKeys,
        'matches_standard': matchesStandard,
      };
}

/// Minimal adapter contract implemented by each SQLite package under test.
///
/// Each adapter is intentionally small (~60-110 lines) so library maintainers
/// can easily audit or improve their library's idiomatic setup via PR.
abstract class SqliteBenchAdapter {
  /// Short CLI identifier (e.g. `sqlite3`, `drift`, `resqlite`).
  String get id;

  /// Human-readable package name & version note.
  String get displayName;

  /// Concise description of the library's concurrency / threading model.
  String get executionModel;

  /// Whether the library supports native reactive query streams.
  bool get supportsReactiveStreams => this is ReactiveBenchAdapter;

  /// Open (or create) the database at [path] and apply [standardSetupPragmas].
  Future<void> open(String path);

  /// Close the database and release all native/isolate resources.
  Future<void> close();

  /// Execute a single statement (DDL or DML).
  Future<void> execute(String sql, [List<Object?> params = const []]);

  /// Execute a SELECT query and materialize rows as column-name maps.
  Future<List<Map<String, Object?>>> select(
    String sql, [
    List<Object?> params = const [],
  ]);

  /// Execute [sql] repeatedly for every parameter set inside a single
  /// transaction using the library's idiomatic batching API.
  Future<void> executeBatch(String sql, List<List<Object?>> paramSets);

  /// Query live SQLite version and PRAGMA settings to verify parity.
  Future<PragmaSnapshot> inspectPragmas() async {
    final versionRow = await select('SELECT sqlite_version() AS v');
    final journalRow = await select('PRAGMA journal_mode');
    final syncRow = await select('PRAGMA synchronous');
    final cacheRow = await select('PRAGMA cache_size');
    final pageRow = await select('PRAGMA page_size');
    final tempRow = await select('PRAGMA temp_store');
    final fkRow = await select('PRAGMA foreign_keys');

    final tempStore = (tempRow.single.values.first! as num).toInt();
    var tempStoreIsMemory = tempStore == 2;
    if (!tempStoreIsMemory && tempStore == 0) {
      final opts = await select('PRAGMA compile_options');
      tempStoreIsMemory = opts.any(
        (row) =>
            '${row.values.first}' == 'TEMP_STORE=2' ||
            '${row.values.first}' == 'TEMP_STORE=3',
      );
    }

    return PragmaSnapshot(
      sqliteVersion: '${versionRow.single.values.first}',
      journalMode: '${journalRow.single.values.first}',
      synchronous: (syncRow.single.values.first! as num).toInt(),
      cacheSize: (cacheRow.single.values.first! as num).toInt(),
      pageSize: (pageRow.single.values.first! as num).toInt(),
      tempStore: tempStore,
      tempStoreIsMemory: tempStoreIsMemory,
      foreignKeys: (fkRow.single.values.first! as num).toInt(),
    );
  }
}

/// Optional capability for libraries with built-in reactive SQL query streams.
abstract interface class ReactiveBenchAdapter {
  /// Watch [sql] and emit fresh result sets whenever any table in [readsFrom]
  /// is modified.
  Stream<List<Map<String, Object?>>> watch(
    String sql, {
    List<Object?> params = const [],
    Set<String> readsFrom = const {},
  });
}
