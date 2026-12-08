# dart-sqlite-bench Results

Mode: **AOT (`dart compile exe`)**, fresh process per repeat, interleaved forward/reverse order, untraced. Repeats: **5**.

## Environment

- **OS:** `macos` (`Version 27.2.1 (Build 26B131)`)
- **CPU:** `Apple M1 Pro` (10 cores)
- **Dart SDK:** `3.14.0 (stable) (Wed Nov 4 16:28:39 2026 -0800) on "macos_arm64"`
- **Generated:** `2026-12-08T21:54:38.382977Z`

## Libraries & Verified PRAGMA Parity

| Library | Package Version | Execution Model | SQLite | Journal | Sync | Cache | Parity |
|---|---|---|---|---|---:|---:|---|
| `sqlite3` | `3.9.3` | sync (main isolate FFI) | `3.54.1` | `wal` | 1 | -8192 | **OK** |
| `sqflite_ffi` | `2.4.7` | async (single worker isolate) | `3.54.1` | `wal` | 1 | -8192 | **OK** |
| `drift` | `2.35.4` | async (background isolate) | `3.54.1` | `wal` | 1 | -8192 | **OK** |
| `sqlite_async` | `0.14.8` | async (Dart isolate pool) | `3.54.1` | `wal` | 1 | -8192 | **OK** |
| `resqlite` | `1.1.0` | async (native worker pool) | `3.53.2` | `wal` | 1 | -8192 | **OK** |

## Summary (Median ms — lower is better)

| Workload | `sqlite3` | `sqflite_ffi` | `drift` | `sqlite_async` | `resqlite` |
|---|---:|---:|---:|---:|---:|
| **Point Select (1k PK lookups)** | **2.46 ms** | 28.99 ms | 29.11 ms | 28.56 ms | 8.43 ms |
| **Indexed Range Scan (200 × 100 rows)** | 12.56 ms | 20.81 ms | 22.21 ms | 19.13 ms | **7.49 ms** |
| **Batch Insert (10k rows)** | **5.76 ms** | 30.25 ms | 7.65 ms | 7.84 ms | 6.70 ms |
| **Individual Writes (200 commits)** | **3.28 ms** | 8.35 ms | 7.96 ms | 8.43 ms | 4.91 ms |
| **Concurrent Reads (4 × 250 lookups)** | **2.49 ms** | 21.48 ms | 13.91 ms | 17.70 ms | 9.17 ms |
| **Mixed Read/Write (80/20, 500 ops)** | **4.61 ms** | 16.72 ms | 16.00 ms | 18.61 ms | 9.41 ms |
| **Large Payload Scan (10 × 1 MB)** | 9.86 ms | 11.23 ms | 12.15 ms | 11.72 ms | **2.40 ms** |
| **Reactive Fanout (50 streams × 50 writes)** | N/A | N/A | 34.63 ms | 38.90 ms | **19.38 ms** |
| **UI-Thread Max Stall (5 × 25k-row scan)** | 15.18 ms | 7.99 ms | 13.47 ms | 9.24 ms | **2.33 ms** |

## Detailed Per-Workload Breakdown

### Point Select (1k PK lookups)

1,000 random primary-key lookups against a 5,000-row table.

| Library | Median | IQR | Min / Max | CV% | vs `sqlite3` | Peak RSS |
|---|---:|---:|---:|---:|---:|---:|
| `sqlite3` | 2.46 ms | 0.08 ms | 2.37 ms / 2.54 ms | 2.6% | 1.00× | 21.0 MB |
| `sqflite_ffi` | 28.99 ms | 2.58 ms | 25.87 ms / 32.30 ms | 8.4% | 11.77× | 51.4 MB |
| `drift` | 29.11 ms | 6.14 ms | 21.42 ms / 29.75 ms | 14.9% | 11.82× | 31.1 MB |
| `sqlite_async` | 28.56 ms | 1.87 ms | 26.57 ms / 45.21 ms | 24.6% | 11.60× | 39.6 MB |
| `resqlite` | 8.43 ms | 0.82 ms | 7.90 ms / 9.16 ms | 6.3% | 3.42× | 23.6 MB |

### Indexed Range Scan (200 × 100 rows)

200 indexed range scans returning 100 rows each.

| Library | Median | IQR | Min / Max | CV% | vs `sqlite3` | Peak RSS |
|---|---:|---:|---:|---:|---:|---:|
| `sqlite3` | 12.56 ms | 0.24 ms | 12.09 ms / 12.77 ms | 2.1% | 1.00× | 26.5 MB |
| `sqflite_ffi` | 20.81 ms | 0.21 ms | 20.57 ms / 22.65 ms | 4.1% | 1.66× | 49.5 MB |
| `drift` | 22.21 ms | 0.60 ms | 21.63 ms / 24.54 ms | 5.3% | 1.77× | 36.8 MB |
| `sqlite_async` | 19.13 ms | 0.38 ms | 18.70 ms / 19.52 ms | 1.7% | 1.52× | 35.5 MB |
| `resqlite` | 7.49 ms | 0.25 ms | 7.43 ms / 8.39 ms | 5.3% | 0.60× | 23.8 MB |

### Batch Insert (10k rows)

Insert 10,000 rows in a single batched transaction.

| Library | Median | IQR | Min / Max | CV% | vs `sqlite3` | Peak RSS |
|---|---:|---:|---:|---:|---:|---:|
| `sqlite3` | 5.76 ms | 0.17 ms | 5.59 ms / 6.25 ms | 4.6% | 1.00× | 21.9 MB |
| `sqflite_ffi` | 30.25 ms | 2.08 ms | 28.70 ms / 34.87 ms | 7.9% | 5.25× | 48.1 MB |
| `drift` | 7.65 ms | 0.30 ms | 7.33 ms / 7.72 ms | 2.4% | 1.33× | 24.6 MB |
| `sqlite_async` | 7.84 ms | 0.51 ms | 7.41 ms / 8.14 ms | 4.1% | 1.36× | 25.6 MB |
| `resqlite` | 6.70 ms | 0.53 ms | 6.67 ms / 7.66 ms | 6.3% | 1.16× | 26.3 MB |

### Individual Writes (200 commits)

200 sequential autocommit INSERT statements (WAL + bridge).

| Library | Median | IQR | Min / Max | CV% | vs `sqlite3` | Peak RSS |
|---|---:|---:|---:|---:|---:|---:|
| `sqlite3` | 3.28 ms | 1.12 ms | 2.64 ms / 5.21 ms | 29.9% | 1.00× | 18.0 MB |
| `sqflite_ffi` | 8.35 ms | 1.92 ms | 7.60 ms / 10.22 ms | 13.4% | 2.55× | 21.2 MB |
| `drift` | 7.96 ms | 0.69 ms | 7.61 ms / 8.60 ms | 5.4% | 2.43× | 20.5 MB |
| `sqlite_async` | 8.43 ms | 0.13 ms | 8.06 ms / 8.81 ms | 3.2% | 2.57× | 21.4 MB |
| `resqlite` | 4.91 ms | 0.48 ms | 4.53 ms / 5.40 ms | 7.1% | 1.50× | 20.7 MB |

### Concurrent Reads (4 × 250 lookups)

4 concurrent Future.wait readers issuing 250 random PK lookups each.

| Library | Median | IQR | Min / Max | CV% | vs `sqlite3` | Peak RSS |
|---|---:|---:|---:|---:|---:|---:|
| `sqlite3` | 2.49 ms | 0.13 ms | 2.45 ms / 2.64 ms | 3.4% | 1.00× | 21.1 MB |
| `sqflite_ffi` | 21.48 ms | 1.97 ms | 20.24 ms / 24.63 ms | 7.9% | 8.64× | 50.8 MB |
| `drift` | 13.91 ms | 0.79 ms | 12.22 ms / 18.76 ms | 17.5% | 5.59× | 30.9 MB |
| `sqlite_async` | 17.70 ms | 3.14 ms | 14.81 ms / 18.99 ms | 11.3% | 7.12× | 39.6 MB |
| `resqlite` | 9.17 ms | 0.71 ms | 8.31 ms / 9.61 ms | 5.9% | 3.69× | 26.3 MB |

### Mixed Read/Write (80/20, 500 ops)

500 interleaved ops: 80% indexed reads, 20% row updates.

| Library | Median | IQR | Min / Max | CV% | vs `sqlite3` | Peak RSS |
|---|---:|---:|---:|---:|---:|---:|
| `sqlite3` | 4.61 ms | 0.46 ms | 4.08 ms / 4.78 ms | 6.8% | 1.00× | 21.0 MB |
| `sqflite_ffi` | 16.72 ms | 0.16 ms | 15.78 ms / 18.29 ms | 5.4% | 3.63× | 40.0 MB |
| `drift` | 16.00 ms | 2.14 ms | 15.51 ms / 18.94 ms | 9.0% | 3.47× | 30.6 MB |
| `sqlite_async` | 18.61 ms | 1.75 ms | 17.87 ms / 21.08 ms | 7.0% | 4.04× | 29.0 MB |
| `resqlite` | 9.41 ms | 3.37 ms | 8.31 ms / 30.87 ms | 70.1% | 2.04× | 23.3 MB |

### Large Payload Scan (10 × 1 MB)

10 scans of 1,000 rows × ~1 KB text payload (~10 MB total).

| Library | Median | IQR | Min / Max | CV% | vs `sqlite3` | Peak RSS |
|---|---:|---:|---:|---:|---:|---:|
| `sqlite3` | 9.86 ms | 0.39 ms | 9.56 ms / 10.24 ms | 2.9% | 1.00× | 34.1 MB |
| `sqflite_ffi` | 11.23 ms | 0.13 ms | 11.02 ms / 11.83 ms | 2.7% | 1.14× | 39.8 MB |
| `drift` | 12.15 ms | 0.11 ms | 11.71 ms / 13.21 ms | 4.6% | 1.23× | 37.0 MB |
| `sqlite_async` | 11.72 ms | 0.30 ms | 11.30 ms / 11.89 ms | 2.0% | 1.19× | 40.8 MB |
| `resqlite` | 2.40 ms | 0.06 ms | 2.39 ms / 2.47 ms | 1.5% | 0.24× | 32.5 MB |

### Reactive Fanout (50 streams × 50 writes)

50 live watched PK queries updated by 50 targeted writes (end-to-end).

| Library | Median | IQR | Min / Max | CV% | vs `sqlite3` | Peak RSS |
|---|---:|---:|---:|---:|---:|---:|
| `sqlite3` | N/A | - | - | - | - | - |
| `sqflite_ffi` | N/A | - | - | - | - | - |
| `drift` | 34.63 ms | 4.23 ms | 30.95 ms / 37.64 ms | 8.3% | - | 27.7 MB |
| `sqlite_async` | 38.90 ms | 0.62 ms | 33.64 ms / 44.53 ms | 9.9% | - | 29.6 MB |
| `resqlite` | 19.38 ms | 2.92 ms | 15.96 ms / 20.33 ms | 10.5% | - | 31.3 MB |

### UI-Thread Max Stall (5 × 25k-row scan)

Max main-isolate event-loop stall (ms) during 5 heavy 25k-row scans (>16.6 ms drops a 60 fps Flutter frame).

| Library | Max Stall Median | IQR | CV% | Scan Elapsed | Peak RSS |
|---|---:|---:|---:|---:|---:|
| `sqlite3` | 15.18 ms | 0.62 ms | 3.6% | 76.07 ms | 93.8 MB |
| `sqflite_ffi` | 7.99 ms | 0.87 ms | 10.3% | 107.2 ms | 104.9 MB |
| `drift` | 13.47 ms | 0.37 ms | 23.1% | 119.7 ms | 101.0 MB |
| `sqlite_async` | 9.24 ms | 2.51 ms | 21.9% | 102.2 ms | 100.7 MB |
| `resqlite` | 2.33 ms | 0.13 ms | 4.3% | 19.88 ms | 47.6 MB |

