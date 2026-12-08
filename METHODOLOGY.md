# Benchmark Methodology

`dart-sqlite-bench` aims to be a neutral, reproducible, maintainer-auditable
benchmark suite for SQLite libraries in the Dart and Flutter ecosystem —
inspired by [`go-sqlite-bench`](https://github.com/cvilsmeier/sqinn-go).

## Core Principles

1. **Untraced AOT binaries (`dart build cli`):**
   Every timed measurement runs a compiled AOT executable with **zero**
   tracing shims, debugger hooks, or JIT compilation overhead.
2. **Fresh process & fresh database per repetition:**
   Each `(workload, library, repeat)` executes in its own OS process on a
   freshly created temporary SQLite database (`*.db`, `-wal`, `-shm` deleted
   immediately afterward). SQLite page caches, statement caches, OS file
   buffers, and Dart heaps cannot cross-contaminate between libraries.
3. **Interleaved forward/reverse execution order:**
   Odd repetitions run `[A, B, C, D, E]` and even repetitions run
   `[E, D, C, B, A]`. Alternating order cancels thermal throttling and
   time-correlated OS background drift.
4. **Verified SQLite PRAGMA parity:**
   Every library opens with the exact same configuration, and `bin/bench.dart`
   verifies every connection live via `PRAGMA` queries before running:
   - `PRAGMA journal_mode = WAL`
   - `PRAGMA synchronous = NORMAL` (`1`)
   - `PRAGMA busy_timeout = 5000`
   - `PRAGMA cache_size = -8192` (8 MiB)
   - `PRAGMA temp_store = MEMORY` (`2`)
   - `PRAGMA foreign_keys = ON` (`1`)
   Each library's live `sqlite_version()` is also printed verbatim in the
   report so bundling differences are transparent.
5. **Idiomatic best practices for every library:**
   - `sqlite3`: per-database prepared statement cache (`db.prepare()` reuse)
     and explicit `BEGIN`/`COMMIT` for batch writes.
   - `sqflite_common_ffi`: `onConfigure` PRAGMAs + `batch.commit(noResult: true)`.
   - `drift`: `NativeDatabase.createInBackground` with `setup:` PRAGMAs and
     `executor.runBatched` inside `transaction()`.
   - `sqlite_async`: real `SqliteDatabase.withFactory` multi-isolate pool
     (writer + concurrent readers) with PRAGMAs applied to every connection.
   - `resqlite`: native C reader/writer pool (`Database.open`, `select().get()`,
     `executeBatch()`, `select().stream()`).
6. **Two dimensions — throughput AND main-isolate UI jank:**
   Synchronous FFI (`package:sqlite3`) naturally avoids isolate-hop overhead on
   small calls, while async libraries protect Flutter's UI thread from dropped
   frames. Reporting **both** throughput/latency and `ui_jank_heavy_scan`
   (max main-isolate event-loop stall in ms, where `> 16.6 ms` drops a 60 fps
   frame) gives Flutter developers the full picture.
7. **Warmup & correctness assertions:**
   Every workload warms up before starting its `Stopwatch` and verifies row
   counts / data integrity after the timed window.
8. **Robust summary statistics:**
   Reports **median**, **IQR**, **min/max**, **CV%**, and **peak process RSS**
   (`ProcessInfo.maxRss`). `--compare-to` runs a tie-corrected two-sided
   Mann-Whitney U test.
9. **Opt-in profiling is strictly separate:**
   `--profile` invokes [`tracelite`](https://github.com/danReynolds/tracelite)
   in a separate pass with `TRACELITE_SHIM_DETAIL=coarse` (`DYLD_INSERT_LIBRARIES`
   / `LD_PRELOAD`) purely to inspect SQLite C-API span breakdowns and SQL
   fingerprints. Profiled runs are never used for published latency numbers.
