# claude_test

One-off experiment and debug scripts. Add a row for each file.

| File | Purpose | Added |
|------|---------|-------|
| `archive_chunk_check.js` | Runs `readRecordsFrom` and `findEndOffset` of `src/archive_day_files.js` on a fake `sms.xml` with chunks small enough that multibyte characters fall on chunk boundaries. `node claude_test/archive_chunk_check.js` | 2026-12-21 |
