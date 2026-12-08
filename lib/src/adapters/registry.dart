import '../adapter.dart';
import 'drift_adapter.dart';
import 'resqlite_adapter.dart';
import 'sqflite_ffi_adapter.dart';
import 'sqlite3_adapter.dart';
import 'sqlite_async_adapter.dart';

const List<String> allAdapterIds = [
  'sqlite3',
  'sqflite_ffi',
  'drift',
  'sqlite_async',
  'resqlite',
];

SqliteBenchAdapter createAdapter(String id) {
  return switch (id) {
    'sqlite3' => Sqlite3Adapter(),
    'sqflite_ffi' => SqfliteFfiAdapter(),
    'drift' => DriftAdapter(),
    'sqlite_async' => SqliteAsyncAdapter(),
    'resqlite' => ResqliteAdapter(),
    _ => throw ArgumentError.value(
        id,
        'id',
        'Unknown adapter. Expected one of: ${allAdapterIds.join(', ')}',
      ),
  };
}
