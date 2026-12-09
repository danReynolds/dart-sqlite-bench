# dart-sqlite-bench

A neutral, reproducible AOT benchmark suite comparing SQLite packages across
the Dart & Flutter ecosystem — inspired by [`go-sqlite-bench`](https://github.com/cvilsmeier/sqinn-go).

**Interactive Benchmark Explorer:** https://danreynolds.github.io/dart-sqlite-bench/

## Libraries Benchmarked

| Library | Execution Model | Reactive Streams | Adapter |
|---|---|---:|---|
| [`sqlite3`](https://pub.dev/packages/sqlite3) | Sync (main isolate FFI) | — | [sqlite3_adapter.dart](lib/src/adapters/sqlite3_adapter.dart) |
| [`sqflite_common_ffi`](https://pub.dev/packages/sqflite_common_ffi) | Async (single worker isolate) | — | [sqflite_ffi_adapter.dart](lib/src/adapters/sqflite_ffi_adapter.dart) |
| [`drift`](https://pub.dev/packages/drift) | Async (background isolate via `NativeDatabase.createInBackground`) | Yes | [drift_adapter.dart](lib/src/adapters/drift_adapter.dart) |
| [`sqlite_async`](https://pub.dev/packages/sqlite_async) | Async (Dart isolate pool: 1 writer + concurrent readers) | Yes | [sqlite_async_adapter.dart](lib/src/adapters/sqlite_async_adapter.dart) |
| [`resqlite`](https://pub.dev/packages/resqlite) | Async (native C reader/writer pool) | Yes | [resqlite_adapter.dart](lib/src/adapters/resqlite_adapter.dart) |

> **Fairness policy:** Every adapter is ~60–110 lines, uses documented public
> idiomatic APIs (prepared statement caching, batch transactions, background
> isolates), and is verified at runtime for identical SQLite PRAGMAs
> (`WAL`, `synchronous=NORMAL`, `busy_timeout=5000`, `cache_size=-8192`,
> `temp_store=MEMORY`, `foreign_keys=ON`). Library maintainers are encouraged
> to audit or improve their adapter via PR — see [CONTRIBUTING.md](CONTRIBUTING.md)
> and [METHODOLOGY.md](METHODOLOGY.md).

## Latest Results

![dart-sqlite-bench summary chart](results/summary.svg)

Full hardware details, PRAGMA verification table, IQR/CV%, and peak RSS per
workload are in [results/results.md](results/results.md),
[results/results.json](results/results.json), and the interactive
[GitHub Pages explorer](https://danreynolds.github.io/dart-sqlite-bench/).

## Quick Start

```bash
dart pub get

# Verify PRAGMA parity & workload correctness across all 5 libraries
dart test

# Fast smoke run (CI scale, 2 repeats)
dart run bin/bench.dart --smoke --repeats=2

# Full AOT benchmark (5 interleaved repeats per workload)
dart run bin/bench.dart --repeats=5 --out-dir=results

# Run a subset of libraries or workloads
dart run bin/bench.dart --adapters=sqlite3,drift,resqlite \
  --workloads=point_select_pk,concurrent_reads_4x,ui_jank_heavy_scan

# Compare against a previous JSON baseline (median delta + tie-corrected Mann-Whitney U)
dart run bin/bench.dart --repeats=5 --compare-to=results/results.json

# Sync results/*.json into the static GitHub Pages site (docs/data/)
dart run tool/build_site_data.dart
```

## Opt-In Profiling (`tracelite`)

Timed benchmark runs are always **100% untraced AOT binaries**. To inspect
SQLite C-API span breakdowns and SQL fingerprints in a separate diagnostic pass
using [`tracelite`](https://github.com/danReynolds/tracelite) with coarse shim
mode (`TRACELITE_SHIM_DETAIL=coarse`):

```bash
dart run bin/bench.dart --profile \
  --tracelite-root=/path/to/tracelite \
  --workloads=point_select_pk,batch_insert_10k \
  --out-dir=build/profiles
```

## Methodology Highlights

- **Untraced AOT binaries** (`dart build cli -t bin/worker.dart`)
- **Fresh OS process + fresh database file** per `(workload, library, repeat)`
- **Interleaved forward/reverse order** across repeats to cancel thermal/OS drift
- **Verified SQLite PRAGMA parity** printed verbatim in every report
- **Throughput AND UI-thread jank** (`ui_jank_heavy_scan` measures max main-isolate stall in ms; `>16.6 ms` drops a 60 fps Flutter frame)
- **Peak process RSS** (`ProcessInfo.maxRss`) recorded per cell

See [METHODOLOGY.md](METHODOLOGY.md) for full details.
