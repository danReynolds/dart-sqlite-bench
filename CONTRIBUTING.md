# Contributing to `dart-sqlite-bench`

Library maintainers and community contributors are very welcome! If you think
your library's adapter can be written more idiomatically or configured more
fairly without violating PRAGMA parity, please open a PR.

## Adapter Rules

Every adapter lives in a single small file under `lib/src/adapters/` (~60–110
lines) implementing `SqliteBenchAdapter` (and optionally `ReactiveBenchAdapter`):

1. **Preserve PRAGMA parity:** `dart test test/adapter_parity_test.dart` must
   pass (`journal_mode=WAL`, `synchronous=NORMAL`, `cache_size=-8192`,
   `temp_store=MEMORY`, `foreign_keys=ON`).
2. **Use public, documented APIs only:** No private hooks, unsafe shortcuts, or
   durability downgrades (`synchronous=OFF`, in-memory DBs, etc.).
3. **Preserve workload semantics:** Every query must return actual Dart
   `List<Map<String, Object?>>` rows and satisfy every correctness assertion in
   `lib/src/workloads.dart`.
4. **Stay clean:** `dart analyze --fatal-infos`, `dart format --output=none --set-exit-if-changed .`,
   and `dart test` must all pass.

## Adding a New Library

1. Add the package to `pubspec.yaml`.
2. Add `lib/src/adapters/<name>_adapter.dart`.
3. Register it in `lib/src/adapters/registry.dart`.
4. Run `dart test` and `dart run bin/bench.dart --smoke --repeats=1`.
