# Local MongoDB backup format v1

Backups are stored as unique timestamped directories under `%LOCALAPPDATA%\MyLifeOS\Backups` by default. `MY_LIFE_OS_BACKUP_DIR` may select another location, but it must remain outside the project directory.

Each completed directory contains:

- `database.backup`: ASCII magic `MYLIFEBSON1\n`, followed by big-endian 32-bit length-prefixed BSON frames. The first frame is a header containing the format version, database name, timestamp, and full collection inventory with document counts. Remaining frames contain one collection name and one BSON document each. Empty collections remain listed in the header. BSON framing preserves MongoDB value types.
- `manifest.json`: format version, database name, backup timestamp, inventory and counts, backup file size, and SHA-256 checksum. It contains no MongoDB URI or credentials.

Creation writes to a `.incomplete` directory, flushes the backup file, reads and deserializes the saved bytes, writes the manifest, verifies the saved files against that manifest, then renames the directory to its final unique name. Failed attempts leave `.incomplete` artifacts for inspection. Existing completed backups are never intentionally replaced.

Verification checks the manifest schema and supported version, non-empty file and size, checksum, BSON frame structure, collection inventory, per-collection counts, and total document count. This format does not implement restore or promise a transactionally consistent point-in-time snapshot while the source database is changing.
