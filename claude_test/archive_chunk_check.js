// Checks readRecordsFrom and findEndOffset of src/archive_day_files.js
// against a fake sms.xml held in memory, with chunks small enough that
// multibyte characters fall on chunk boundaries.
//
// Run: node claude_test/archive_chunk_check.js

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const source = fs.readFileSync(
  path.join(__dirname, '..', 'src', 'archive_day_files.js'), 'utf8'
);

function makeFile(text) {
  const bytes = Buffer.from(text, 'utf8');
  return {bytes: bytes, getId: () => 'fake', getName: () => 'sms.xml'};
}

function runCase(label, record_texts, chunk_bytes) {
  const head = '<?xml version="1.0"?>\n<smses count="'
    + record_texts.length + '">\n';
  const body = record_texts.map((r) => '  ' + r + '\n').join('');
  const file = makeFile(head + body + '</smses>\n');

  const context = {
    UrlFetchApp: {
      fetch: function (url, options) {
        const range = options.headers.Range.match(/bytes=(\d+)-(\d+)/);
        const slice = file.bytes.subarray(Number(range[1]),
          Number(range[2]) + 1);
        // Node decodes a cut character as U+FFFD, as Apps Script does.
        return {
          getResponseCode: () => 206,
          getContentText: () => slice.toString('utf8'),
        };
      },
    },
    ScriptApp: {getOAuthToken: () => 'token'},
    XmlService: {
      parse: (text) => ({detachRootElement: () => text}),
    },
  };
  // range_chunk_bytes is a const, so the source is loaded with a smaller
  // value written in.
  const pattern = /const range_chunk_bytes = [^;]+;/;
  if (!pattern.test(source)) {
    throw new Error('range_chunk_bytes not found in the source');
  }
  vm.createContext(context);
  vm.runInContext(
    source.replace(pattern, `const range_chunk_bytes = ${chunk_bytes};`)
      + '\nthis.findEndOffset = findEndOffset;'
      + '\nthis.readRecordsFrom = readRecordsFrom;',
    context
  );

  const size = file.bytes.length;
  const end_offset = context.findEndOffset(file, size, '</smses>');
  const expected_end = file.bytes.lastIndexOf(Buffer.from('</smses>'));
  const start = Buffer.from(head, 'utf8').length;
  const problems = [];
  const records = context.readRecordsFrom(file, start, end_offset, problems);

  const got = records ? records.map((r) => r.element) : [];
  const ok = end_offset === expected_end
    && problems.length === 0
    && got.length === record_texts.length
    && got.every((text, i) => text === record_texts[i]);
  console.log(`${ok ? 'PASS' : 'FAIL'} ${label}: end ${end_offset}/`
    + `${expected_end}, records ${got.length}/${record_texts.length}`
    + (problems.length ? `, problems: ${problems.join('; ')}` : ''));
  return ok;
}

const records = [];
for (let i = 0; i < 30; i += 1) {
  const body = i % 3 === 0 ? '한글 본문 ' + '가'.repeat(i) : 'plain ' + i;
  records.push(i % 4 === 0
    ? `<mms date="${1000 + i}"><parts><part text="${body}"/></parts></mms>`
    : `<sms date="${1000 + i}" body="${body} 😀"/>`);
}

// A chunk must hold at least one whole record plus the start of the next,
// so the chunk sizes start just above the largest record.
const largest = Math.max(...records.map((r) => Buffer.byteLength(r) + 3));
console.log(`largest record with indent: ${largest} bytes`);

let all_ok = true;
all_ok = runCase('one range', records, 1 << 20) && all_ok;
for (let chunk = largest * 2; chunk < largest * 2 + 40; chunk += 1) {
  all_ok = runCase(`chunk ${chunk} bytes`, records, chunk) && all_ok;
}
all_ok = runCase('one record', [records[1]], 64) && all_ok;

// A record larger than a chunk must be reported, not cut.
const too_big = runCase('record larger than chunk', records, largest - 10);
console.log(too_big
  ? 'FAIL record larger than chunk was not reported'
  : 'PASS record larger than chunk was reported (FAIL line above expected)');
all_ok = !too_big && all_ok;
process.exit(all_ok ? 0 : 1);
