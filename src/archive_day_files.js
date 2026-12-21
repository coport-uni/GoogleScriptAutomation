/**
 * Folds the SMS Backup & Restore archive files into the day files.
 *
 * In archive mode the app keeps one calls.xml and one sms.xml in the Drive
 * root and rewrites each one on every backup. Both stay where they are and
 * are only read. New records are merged into sms-YYYYMMDD.xml and
 * calls-YYYYMMDD.xml in the phone backup folder, the same files that
 * runOrganize wrote.
 *
 * calls.xml is small and is read whole. sms.xml is about 790 MB, so only
 * the bytes after the end seen by the previous run are fetched, with Drive
 * API range requests. This relies on the app adding new records at the end
 * of the file, which its documentation does not state. Every run checks it:
 * the root count must grow by exactly the number of records found after the
 * previous end. If it does not, the run stops before changing Drive.
 *
 * Run previewArchive to see what runArchive would do. installDailyTrigger
 * runs runArchive every day.
 *
 * Shared with organize_phone_backups.js: target_folder_id, to_delete_name,
 * time_zone, time_budget_ms, root_names, recordTime, formatDocument,
 * findSubfolder.
 */

const archive_names = {sms: 'sms.xml', calls: 'calls.xml'};

// Run state, kept in the script properties between runs.
const state_key = 'archive_state';

// sms.xml held 9863 records when archive mode was set up: the 9849 of the
// full backup of 2026-12-17 plus the 14 of the incremental backups that
// followed, all already in day files. The first run checks this before it
// stores the end of the file as the starting point.
const sms_baseline_count = 9863;

// The last incremental backup, 2026-12-21 02:46:41 Asia/Seoul. Calls after
// it are not in a day file yet.
const calls_baseline_time = 1797788801591;

// Calls up to this long before the newest call of the previous run are
// looked at again, in case the phone saved a call late.
const calls_overlap_ms = 2 * 24 * 60 * 60 * 1000;

// The phone backs up at 20:00 and the 790 MB sms.xml took about 5 minutes
// to upload, so the daily run is set near 20:30. A backup that is uploaded
// after the run is handled by the next day's run.
const trigger_hour = 20;
const trigger_minute = 30;

// Largest range fetched at once. UrlFetchApp allows 50 MB per response.
const range_chunk_bytes = 40 * 1024 * 1024;

// The attributes that identify one record. Two records with the same values
// are the same message or call, even if another attribute changed, such as
// a contact name.
const record_keys = {
  sms: ['date', 'address', 'type'],
  mms: ['date', 'address', 'msg_box', 'm_id'],
  call: ['date', 'number', 'type', 'duration'],
};

/** Logs what runArchive would do, without changing Drive or the state. */
function previewArchive() {
  processArchives(true);
}

/** Merges the new archive records into the day files. */
function runArchive() {
  processArchives(false);
}

/**
 * Runs runArchive every day near trigger_hour:trigger_minute Asia/Seoul.
 * Apps Script picks a time within 15 minutes of that minute.
 */
function installDailyTrigger() {
  ScriptApp.getProjectTriggers().forEach(function (trigger) {
    if (trigger.getHandlerFunction() === 'runArchive') {
      ScriptApp.deleteTrigger(trigger);
      Logger.log('Replaced the earlier runArchive trigger.');
    }
  });
  ScriptApp.newTrigger('runArchive')
    .timeBased()
    .atHour(trigger_hour)
    .nearMinute(trigger_minute)
    .everyDays(1)
    .inTimezone(time_zone)
    .create();
  const pad = (value) => String(value).padStart(2, '0');
  Logger.log(`runArchive will run every day near ${pad(trigger_hour)}:`
    + `${pad(trigger_minute)} ${time_zone}, within 15 minutes.`);
}

/**
 * Reads both archives, plans the day file changes, and applies them unless
 * dry_run is true. The state is saved only after every change succeeded,
 * so a run that stops is simply done again by the next one.
 */
function processArchives(dry_run) {
  const start_time = Date.now();
  const state = loadState();
  const problems = [];
  const new_state = {sms: state.sms, calls: state.calls};
  let records = [];

  const sms = readSmsArchive(state.sms, problems);
  if (sms) {
    records = records.concat(sms.records);
    new_state.sms = sms.state;
  }
  const calls = readCallsArchive(state.calls, problems);
  if (calls) {
    records = records.concat(calls.records);
    new_state.calls = calls.state;
  }

  const changes = planDayFiles(records, problems);
  logChanges(changes, dry_run);
  problems.forEach(function (problem) {
    Logger.log(`PROBLEM: ${problem}`);
  });
  if (problems.length > 0) {
    throw new Error('Stopped before changing Drive: ' + problems.join('; '));
  }
  if (dry_run) {
    Logger.log('Preview only: nothing was changed.');
    return;
  }

  applyDayFiles(changes, start_time);
  PropertiesService.getScriptProperties()
    .setProperty(state_key, JSON.stringify(new_state));
  Logger.log(`Saved state: ${JSON.stringify(new_state)}`);
}

/** Returns the saved state, or an empty one before the first run. */
function loadState() {
  const text = PropertiesService.getScriptProperties().getProperty(state_key);
  return text ? JSON.parse(text) : {sms: null, calls: null};
}

/** Returns the single archive file with this name in the Drive root. */
function findArchive(name, problems) {
  const files = DriveApp.getRootFolder().getFilesByName(name);
  if (!files.hasNext()) {
    problems.push(`${name} is not in the Drive root`);
    return null;
  }
  const file = files.next();
  if (files.hasNext()) {
    problems.push(`more than one ${name} in the Drive root`);
    return null;
  }
  return file;
}

/**
 * Returns the sms and mms records added since the previous run, and the
 * state to save. On the first run it only records where the file ends.
 */
function readSmsArchive(previous, problems) {
  const file = findArchive(archive_names.sms, problems);
  if (!file) {
    return null;
  }
  const size = file.getSize();
  const count = readRootCount(file, 'smses');
  const end_offset = findEndOffset(file, size, '</smses>');
  Logger.log(`${archive_names.sms}: ${size} bytes, count ${count}, `
    + `records end at byte ${end_offset}`);

  if (!previous) {
    if (count !== sms_baseline_count) {
      problems.push(`${archive_names.sms} count is ${count}, expected `
        + `${sms_baseline_count} on the first run`);
      return null;
    }
    Logger.log(`First run: ${archive_names.sms} starts at byte `
      + `${end_offset}. Records before it are already in day files.`);
    return {records: [], state: {end_offset: end_offset, count: count}};
  }

  if (count < previous.count) {
    problems.push(`${archive_names.sms} count fell from ${previous.count} `
      + `to ${count}`);
    return null;
  }
  const expected = count - previous.count;

  // The root count is written near the top of the file, so a longer
  // number moves everything after it.
  const shift = String(count).length - String(previous.count).length;
  const start = previous.end_offset + shift;
  const records = expected > 0
    ? readRecordsFrom(file, start, end_offset, problems)
    : [];
  if (records === null) {
    return null;
  }
  if (records.length !== expected) {
    problems.push(`${archive_names.sms} count grew by ${expected}, but `
      + `${records.length} records follow the previous end. New records `
      + 'may not be at the end of the file');
    return null;
  }
  Logger.log(`${archive_names.sms}: ${records.length} new records `
    + `after byte ${start}`);
  return {records: records, state: {end_offset: end_offset, count: count}};
}

/** Returns the calls newer than the previous run, and the state to save. */
function readCallsArchive(previous, problems) {
  const file = findArchive(archive_names.calls, problems);
  if (!file) {
    return null;
  }
  const root = XmlService.parse(file.getBlob().getDataAsString('UTF-8'))
    .getRootElement();
  if (root.getName() !== root_names.calls) {
    problems.push(`${archive_names.calls}: unexpected root `
      + `<${root.getName()}>`);
    return null;
  }

  const newest_seen = previous ? previous.newest_time : calls_baseline_time;
  const cutoff = previous ? newest_seen - calls_overlap_ms : newest_seen;
  let newest_time = newest_seen;
  const records = [];
  const children = root.getChildren();
  children.forEach(function (record) {
    const time = recordTime(record);
    if (time > newest_time) {
      newest_time = time;
    }
    if (time > cutoff) {
      records.push({kind: 'calls', element: record.detach()});
    }
  });
  const cutoff_text = Utilities.formatDate(
    new Date(cutoff), time_zone, 'yyyy-MM-dd HH:mm'
  );
  Logger.log(`${archive_names.calls}: ${children.length} records, `
    + `${records.length} after ${cutoff_text}`);
  return {records: records, state: {newest_time: newest_time}};
}

/** Reads the count attribute of the root element from the file's start. */
function readRootCount(file, root_name) {
  const head = fetchRange(file.getId(), 0, 8191);
  const pattern = new RegExp(`<${root_name}\\b[^>]*\\bcount="(\\d+)"`);
  const match = head.match(pattern);
  if (!match) {
    throw new Error(
      `${file.getName()}: no <${root_name} count> near the start`
    );
  }
  return Number(match[1]);
}

/**
 * Returns the byte offset of the closing root tag. It is counted back from
 * the end of the file, because the text after the tag is plain ASCII.
 */
function findEndOffset(file, size, closing_tag) {
  const tail_start = Math.max(0, size - 65536);
  const tail = fetchRange(file.getId(), tail_start, size - 1);
  const index = tail.lastIndexOf(closing_tag);
  if (index < 0) {
    throw new Error(`${file.getName()}: no ${closing_tag} at the end`);
  }
  return size - utf8Length(tail.slice(index));
}

/**
 * Returns the sms and mms records between start and end_offset. start must
 * be where a record begins, apart from whitespace.
 *
 * A range larger than range_chunk_bytes is read in chunks. A chunk can end
 * inside a character, so each chunk keeps only its complete records, and
 * the next chunk starts again at the last record start. That start is an
 * ASCII '<' and everything before it is whole characters, so its UTF-8
 * length is the exact byte offset.
 */
function readRecordsFrom(file, start, end_offset, problems) {
  const record_start = /<(sms|mms)[\s>]/g;
  const records = [];
  let position = start;

  while (position < end_offset) {
    const last = Math.min(end_offset, position + range_chunk_bytes) - 1;
    const at_end = last === end_offset - 1;
    const text = fetchRange(file.getId(), position, last);
    if (!/^\s*<(sms|mms)[\s>]/.test(text)) {
      problems.push(`${file.getName()}: byte ${position} is not the start `
        + 'of a record');
      return null;
    }

    const starts = [];
    let match;
    record_start.lastIndex = 0;
    while ((match = record_start.exec(text)) !== null) {
      starts.push(match.index);
    }
    if (!at_end && starts.length < 2) {
      problems.push(`${file.getName()}: a record after byte ${position} `
        + `is larger than ${range_chunk_bytes} bytes`);
      return null;
    }

    // The last record in the text is complete only when the text reaches
    // the end of the records.
    const complete = at_end ? starts.length : starts.length - 1;
    for (let i = 0; i < complete; i += 1) {
      const slice = text.slice(starts[i], starts[i + 1] || text.length);
      const element = XmlService.parse(slice.trim()).detachRootElement();
      records.push({kind: 'sms', element: element});
    }
    if (at_end) {
      break;
    }
    position += utf8Length(text.slice(0, starts[starts.length - 1]));
  }
  return records;
}

/** Fetches bytes first..last (inclusive) of a Drive file as UTF-8 text. */
function fetchRange(file_id, first, last) {
  const response = UrlFetchApp.fetch(
    `https://www.googleapis.com/drive/v3/files/${file_id}?alt=media`,
    {
      headers: {
        Authorization: 'Bearer ' + ScriptApp.getOAuthToken(),
        Range: `bytes=${first}-${last}`,
      },
      muteHttpExceptions: true,
    }
  );
  const code = response.getResponseCode();
  if (code !== 206 && code !== 200) {
    throw new Error(`Range request for bytes ${first}-${last} failed with `
      + `HTTP ${code}`);
  }
  return response.getContentText('UTF-8');
}

/** Returns the number of bytes the text takes in UTF-8. */
function utf8Length(text) {
  let length = 0;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (code < 0x80) {
      length += 1;
    } else if (code < 0x800) {
      length += 2;
    } else if (code >= 0xd800 && code <= 0xdbff) {
      length += 4;
      i += 1;
    } else {
      length += 3;
    }
  }
  return length;
}

/** Returns the identity of a record, built from record_keys. */
function recordKey(element) {
  const names = record_keys[element.getName()] || ['date'];
  return element.getName() + '|' + names.map(function (name) {
    const attribute = element.getAttribute(name);
    return attribute ? attribute.getValue() : '';
  }).join('|');
}

/**
 * Groups the records by day and works out which day files to create and
 * which to replace with a merged version.
 */
function planDayFiles(records, problems) {
  const target_folder = DriveApp.getFolderById(target_folder_id);
  const groups = {};
  records.forEach(function (record) {
    const day = Utilities.formatDate(
      new Date(recordTime(record.element)), time_zone, 'yyyyMMdd'
    );
    const name = `${record.kind}-${day}.xml`;
    if (!groups[name]) {
      groups[name] = {name: name, kind: record.kind, records: []};
    }
    groups[name].records.push(record.element);
  });

  const changes = [];
  Object.keys(groups).sort().forEach(function (name) {
    const group = groups[name];
    const existing = target_folder.getFilesByName(name);
    const old_file = existing.hasNext() ? existing.next() : null;
    if (old_file && existing.hasNext()) {
      problems.push(`more than one ${name} in the target folder`);
      return;
    }

    const merged = [];
    const seen = {};
    if (old_file) {
      readDayRecords(old_file).forEach(function (element) {
        seen[recordKey(element)] = true;
        merged.push(element);
      });
    }
    const old_count = merged.length;
    group.records.forEach(function (element) {
      const key = recordKey(element);
      if (!seen[key]) {
        seen[key] = true;
        merged.push(element);
      }
    });
    if (merged.length === old_count) {
      return;
    }
    merged.sort(function (a, b) {
      return recordTime(a) - recordTime(b);
    });
    changes.push({
      name: name,
      kind: group.kind,
      old_file: old_file,
      old_count: old_count,
      records: merged,
    });
  });
  return changes;
}

/** Returns the detached records of a day file. */
function readDayRecords(file) {
  const root = XmlService.parse(file.getBlob().getDataAsString('UTF-8'))
    .getRootElement();
  return root.getChildren().map(function (element) {
    return element.detach();
  });
}

/**
 * Writes the new day files. A replaced day file is renamed with the time it
 * was replaced and moved to _to_delete, after its successor exists.
 */
function applyDayFiles(changes, start_time) {
  const target_folder = DriveApp.getFolderById(target_folder_id);
  const to_delete_folder = findSubfolder(target_folder, to_delete_name)
    || target_folder.createFolder(to_delete_name);
  const stamp = Utilities.formatDate(new Date(), time_zone, 'yyyyMMdd-HHmmss');

  changes.forEach(function (change) {
    if (Date.now() - start_time > time_budget_ms) {
      throw new Error('Time budget used up. The state was not saved, so the '
        + 'next run does this again.');
    }
    const content = formatDocument(change.kind, change.records);
    target_folder.createFile(change.name, content, 'text/xml');
    if (change.old_file) {
      change.old_file.setName(
        change.name.replace(/\.xml$/, `.replaced-${stamp}.xml`)
      );
      change.old_file.moveTo(to_delete_folder);
    }
  });
  Logger.log(`Wrote ${changes.length} day files.`);
}

/** Logs the planned day file changes: names and counts, never content. */
function logChanges(changes, dry_run) {
  const verb = dry_run ? 'would be' : 'will be';
  Logger.log(`Day files that ${verb} written: ${changes.length}`);
  changes.forEach(function (change) {
    const action = change.old_file
      ? `replace (${change.old_count} -> ${change.records.length} records), `
        + `old version to ${to_delete_name}`
      : `create (${change.records.length} records)`;
    Logger.log(`  ${change.name} | ${action}`);
  });
}
