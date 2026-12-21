/**
 * Moves the SMS Backup & Restore XML files out of the Drive root into
 * the phone backup folder, and regroups the records of the small backups
 * into one file per day.
 *
 * Run previewOrganize first. It changes nothing and logs the plan. Run
 * runOrganize only after the plan has been checked.
 *
 * Nothing here deletes or trashes a file. Originals that were regrouped
 * are moved to the _to_delete subfolder, and the owner deletes them.
 */

// Folder "에이전트_휴대폰" in the Drive root.
const target_folder_id = '1-4H0xdhhll3Q8kLNgzEpfpxqx0-xJzmv';
const to_delete_name = '_to_delete';
const time_zone = 'Asia/Seoul';

// Backups larger than this are moved without being regrouped. Apps Script
// stops a run after 6 minutes, and the full backup is about 790 MB.
const regroup_size_limit = 20 * 1024 * 1024;

// runOrganize stops creating files after this long, leaving time to log
// before Apps Script ends the run at 6 minutes.
const time_budget_ms = 4.5 * 60 * 1000;

// Names the backup app gives its files, e.g. sms-20261221024641.xml.
const backup_name_pattern = /^(sms|calls)-\d{14}\.xml$/;

// Root element name for each kind of backup.
const root_names = {sms: 'smses', calls: 'calls'};

/** Logs what runOrganize would do, without changing Drive. */
function previewOrganize() {
  const plan = buildPlan();
  logPlan(plan);
}

/**
 * Creates the day files, then moves the originals. When the time budget
 * runs out it stops before moving anything, and the next run continues
 * with the day files that are still missing.
 */
function runOrganize() {
  const start_time = Date.now();
  const plan = buildPlan();
  logPlan(plan);
  if (plan.problems.length > 0) {
    throw new Error(
      'Stopped before changing Drive: ' + plan.problems.join('; ')
    );
  }

  const target_folder = DriveApp.getFolderById(target_folder_id);
  let written_count = 0;
  let created_count = 0;
  let missing_count = 0;
  plan.outputs.forEach(function (output) {
    if (output.exists) {
      written_count += output.records.length;
      return;
    }
    if (Date.now() - start_time > time_budget_ms) {
      missing_count += 1;
      return;
    }
    target_folder.createFile(output.name, output.content, 'text/xml');
    written_count += countRecords(output.content);
    created_count += 1;
  });
  Logger.log(`Created ${created_count} day files, kept `
    + `${plan.outputs.length - created_count - missing_count} from an `
    + `earlier run, in ${Math.round((Date.now() - start_time) / 1000)} s`);
  if (missing_count > 0) {
    Logger.log(`Time budget used up with ${missing_count} day files still `
      + 'missing. Originals were not moved. Run runOrganize again.');
    return;
  }

  const expected_count = plan.record_count - plan.duplicate_count;
  if (written_count !== expected_count) {
    throw new Error(
      `Day files hold ${written_count} records, expected `
      + `${expected_count}. Originals were not moved.`
    );
  }
  Logger.log(`Day files written: ${plan.outputs.length}, `
    + `records: ${written_count}`);

  const to_delete_folder = plan.to_delete_folder
    || target_folder.createFolder(to_delete_name);
  plan.sources.forEach(function (source) {
    const destination = source.regroup ? to_delete_folder : target_folder;
    source.file.moveTo(destination);
  });
  Logger.log(`Moved ${plan.sources.length} original files.`);
}

/**
 * Reads the backups in the Drive root and works out the day files and
 * the moves. Records whose whole element text is identical are kept once.
 */
function buildPlan() {
  const target_folder = DriveApp.getFolderById(target_folder_id);
  const plan = {
    sources: [],
    outputs: [],
    record_count: 0,
    duplicate_count: 0,
    problems: [],
    to_delete_folder: findSubfolder(target_folder, to_delete_name),
  };
  const groups = {};
  const seen_records = {};

  const files = DriveApp.getRootFolder().getFiles();
  while (files.hasNext()) {
    const file = files.next();
    const match = file.getName().match(backup_name_pattern);
    if (!match) {
      continue;
    }
    const source = {
      file: file,
      kind: match[1],
      size: file.getSize(),
      regroup: file.getSize() <= regroup_size_limit,
      record_count: 0,
    };
    plan.sources.push(source);
    if (!source.regroup) {
      continue;
    }

    const records = readRecords(file, source.kind);
    source.record_count = records.length;
    plan.record_count += records.length;
    records.forEach(function (record) {
      const key = source.kind + '|'
        + XmlService.getCompactFormat().format(record);
      if (seen_records[key]) {
        plan.duplicate_count += 1;
        return;
      }
      seen_records[key] = true;
      const day = Utilities.formatDate(
        new Date(recordTime(record)), time_zone, 'yyyyMMdd'
      );
      const name = `${source.kind}-${day}.xml`;
      if (!groups[name]) {
        groups[name] = {name: name, kind: source.kind, records: []};
      }
      groups[name].records.push(record);
    });
  }

  // The folder is listed once. Searching it by name for every day file
  // took most of the planning time.
  const existing_sizes = {};
  const existing_files = target_folder.getFiles();
  while (existing_files.hasNext()) {
    const file = existing_files.next();
    if (!existing_sizes[file.getName()]) {
      existing_sizes[file.getName()] = [];
    }
    existing_sizes[file.getName()].push(file.getSize());
  }

  Object.keys(groups).sort().forEach(function (name) {
    const output = groups[name];
    output.records.sort(function (a, b) {
      return recordTime(a) - recordTime(b);
    });
    output.content = formatDocument(output.kind, output.records);
    output.byte_size = Utilities.newBlob(output.content).getBytes().length;
    plan.outputs.push(output);

    // A day file left by an earlier run that stopped at the time limit is
    // kept when it is the only file with that name and has the planned
    // byte size. The text is built the same way every run, so an equal
    // size means the same records without downloading the file.
    const sizes = existing_sizes[name] || [];
    output.exists = false;
    if (sizes.length === 1 && sizes[0] === output.byte_size) {
      output.exists = true;
    } else if (sizes.length > 0) {
      plan.problems.push(`${name} already exists in the target folder `
        + 'with different content');
    }
  });
  if (plan.sources.length === 0) {
    plan.problems.push('no backup files in the Drive root');
  }
  return plan;
}

/** Returns the record elements of one backup file. */
function readRecords(file, kind) {
  const text = file.getBlob().getDataAsString('UTF-8');
  const root = XmlService.parse(text).getRootElement();
  if (root.getName() !== root_names[kind]) {
    throw new Error(`${file.getName()}: unexpected root <${root.getName()}>`);
  }
  return root.getChildren().map(function (record) {
    if (!record.getAttribute('date')) {
      throw new Error(`${file.getName()}: a <${record.getName()}> record `
        + 'has no date attribute');
    }
    return record.detach();
  });
}

/**
 * Returns a record's time in milliseconds. The app writes milliseconds,
 * but a value in seconds is converted so it lands on the right day.
 */
function recordTime(record) {
  const value = Number(record.getAttribute('date').getValue());
  return value < 1e12 ? value * 1000 : value;
}

/** Builds the XML text of one day file. */
function formatDocument(kind, records) {
  const root = XmlService.createElement(root_names[kind]);
  root.setAttribute('count', String(records.length));
  // XmlService elements have no clone(). The records were detached from
  // their source document in readRecords, and each one goes to exactly one
  // day file, so they are attached as they are.
  records.forEach(function (record) {
    root.addContent(record);
  });
  const document = XmlService.createDocument(root);
  return XmlService.getPrettyFormat().setEncoding('UTF-8').format(document);
}

/** Counts the records in XML text written by formatDocument. */
function countRecords(content) {
  return XmlService.parse(content).getRootElement().getChildren().length;
}

/** Returns the subfolder with this name, or null. */
function findSubfolder(folder, name) {
  const folders = folder.getFoldersByName(name);
  return folders.hasNext() ? folders.next() : null;
}

/** Logs the plan: names, sizes, counts and paths, never message text. */
function logPlan(plan) {
  const target_path = '내 드라이브/에이전트_휴대폰';
  const to_delete_path = `${target_path}/${to_delete_name}`;

  Logger.log(`Backup files in the Drive root: ${plan.sources.length}`);
  plan.sources.forEach(function (source) {
    const destination = source.regroup ? to_delete_path : target_path;
    const action = source.regroup
      ? `regroup ${source.record_count} records, then move`
      : 'move only, too large to regroup';
    Logger.log(`  ${source.file.getName()} | ${source.size} bytes | `
      + `${action} -> ${destination}/${source.file.getName()}`);
  });

  Logger.log(`Day files to create in ${target_path}: `
    + `${plan.outputs.length}`);
  plan.outputs.forEach(function (output) {
    const note = output.exists ? ' | already created, kept' : '';
    Logger.log(`  ${output.name} | ${output.records.length} records${note}`);
  });

  Logger.log(`Records read: ${plan.record_count}, identical duplicates `
    + `kept once: ${plan.duplicate_count}`);
  Logger.log(plan.to_delete_folder
    ? `${to_delete_path} exists`
    : `${to_delete_path} will be created`);
  plan.problems.forEach(function (problem) {
    Logger.log(`PROBLEM: ${problem}`);
  });
}
