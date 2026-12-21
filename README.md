# GoogleScriptAutomation

Automation with Google Apps Script.

## Quick Start

```bash
git clone --recurse-submodules https://github.com/coport-uni/GoogleScriptAutomation
cd GoogleScriptAutomation
bash utils/scripts/sync_commonclaude.sh
```

The sync script moves `external/commonclaude` to the newest commit of its
`main` branch and regenerates `.claude/settings.json`.

## Apps Script Setup

The Apps Script code lives in `src/` and is synced with
[clasp](https://github.com/google/clasp) 3.4.1, which needs Node.js 22 or
newer.

1. Turn on the Google Apps Script API at
   <https://script.google.com/home/usersettings>.
2. Install clasp and log in. The login token is saved to `~/.clasprc.json`,
   outside the repository.

   ```bash
   npm install -g @google/clasp@3.4.1
   clasp login
   ```

3. Push the code. `.clasp.json` points clasp at the script project and at
   `src/`.

   ```bash
   clasp push
   ```

   If clasp prints `Skipping push.` after a change to
   `src/appsscript.json`, run `clasp push -f`. The plain command asks for
   confirmation and skips when it gets no answer.

4. Open the editor with `clasp open-script`, select `listRootXmlFiles`, and
   press Run. The first run asks for the Drive permission. The execution log
   lists each XML file in the Drive root, then the count.

| File                    | What it does                                         |
|-------------------------|------------------------------------------------------|
| `src/appsscript.json`   | Manifest: time zone, V8 runtime, advanced Drive service, OAuth scopes |
| `src/list_root_xml.js`  | `listRootXmlFiles`: logs the XML files in the root   |
| `src/organize_phone_backups.js` | `previewOrganize`, `runOrganize`: see below |
| `src/archive_day_files.js` | `previewArchive`, `runArchive`, `installDailyTrigger`: see below |

The script asks for three OAuth scopes:

| Scope | Why |
|-------|-----|
| `https://www.googleapis.com/auth/drive` | Read and move files the app uploaded. The narrower `drive.file` only covers files the script created |
| `https://www.googleapis.com/auth/script.external_request` | Range requests to the Drive API with `UrlFetchApp` |
| `https://www.googleapis.com/auth/script.scriptapp` | Create and replace the daily trigger |

The advanced Drive service is enabled so that the Drive API is on for the
script's Google Cloud project.

## Organizing Phone Backups

`src/organize_phone_backups.js` handles the XML files that the SMS Backup &
Restore app uploads to the Drive root, named like `sms-20261221024641.xml`
and `calls-20261221024641.xml`. Other files in the root are not touched.

1. Run `previewOrganize`. It changes nothing and logs, for every backup, what
   will happen to it and where it will go, then every day file with its
   record count. Message text and phone numbers are never logged.
2. Run `runOrganize`. It does three things in order:
   - Writes the records of each backup up to 20 MB into one file per day in
     the `에이전트_휴대폰` folder, `sms-YYYYMMDD.xml` and
     `calls-YYYYMMDD.xml`, by record date in Asia/Seoul. Identical records
     are kept once and the `count` attribute is updated.
   - Checks that the day files hold as many records as were read, minus the
     duplicates.
   - Moves the originals: the regrouped ones to `에이전트_휴대폰/_to_delete`,
     the larger ones to `에이전트_휴대폰` unchanged.
3. If the log ends with `Run runOrganize again.`, run it again. A run stops
   creating files after 4.5 minutes, before Apps Script's 6 minute limit.
   The next run keeps the day files that already have the planned byte size
   and creates the rest. Originals move only in the run that finishes all
   day files.

Nothing is deleted or trashed. The owner empties `_to_delete`.

| Limit                         | Why                                              |
|-------------------------------|--------------------------------------------------|
| Backups over 20 MB are only moved | One run lasts at most 6 minutes, and a full SMS backup is about 790 MB |
| A day file that exists with another size stops the run | So a file is never overwritten |

The day files keep every attribute value of the original records. XmlService
writes the attributes in a different order and writes a newline as `&#xA;`
instead of `&#10;`. Both mean the same to an XML reader. The app's comment
header and the `backup_set`, `backup_date` and `type` attributes of the root
element are not copied.

## Archive Backups, Every Day

Since 2026-12-21 the backup app runs in archive mode. It keeps one
`calls.xml` and one `sms.xml` in the Drive root and rewrites each one on
every backup. `src/archive_day_files.js` folds their new records into the
same day files that `runOrganize` wrote. The archive files stay in the root
and are only read.

| Function              | What it does                                         |
|-----------------------|------------------------------------------------------|
| `previewArchive`      | Logs the day files that would be written. Changes nothing |
| `runArchive`          | Writes them and saves how far the archives were read |
| `installDailyTrigger` | Runs `runArchive` every day near 20:30 Asia/Seoul. Run it again after changing the time |

The phone backs up at 20:00. Apps Script runs the trigger within 15 minutes
of 20:30, so between 20:15 and 20:45. The 790 MB `sms.xml` took about
5 minutes to upload. If a backup is still uploading when the run starts, its
records are read by the next day's run, because each run starts where the
previous one stopped. The time is set by `trigger_hour` and `trigger_minute`
in `src/archive_day_files.js`. `installDailyTrigger` replaces any earlier
`runArchive` trigger, so there is only ever one.

How each archive is read:

- `calls.xml`, about 600 KB, is read whole. Calls newer than the newest one
  of the previous run are used, looking back 2 more days for calls the
  phone saved late.
- `sms.xml`, about 790 MB, is too large to read in one run. Only the bytes
  after the end seen by the previous run are fetched, with Drive API range
  requests of up to 40 MB.

How the day files change:

- A day file that does not exist yet is created.
- A day file that gains records is written again with the old and new
  records merged. The old version is renamed
  `<name>.replaced-<yyyyMMdd-HHmmss>.xml` and moved to `_to_delete`.
- A record counts as already present when these attributes match:
  `date`, `address` and `type` for `sms`; `date`, `address`, `msg_box` and
  `m_id` for `mms`; `date`, `number`, `type` and `duration` for `call`.

The run state is a script property named `archive_state`. Each run saves it
only after every day file was written. A run that stops leaves the old state,
and the next run does the same work again without duplicating records.

### Checks that stop a run before Drive changes

| Check | Why |
|-------|-----|
| Exactly one `calls.xml` and one `sms.xml` in the root | The app's docs do not say whether a backup replaces the Drive file or adds a new one |
| `sms.xml` `count` grew by the number of records after the previous end | The docs do not say that new records go at the end of the file |
| The byte where reading starts is the start of a record | The same assumption, checked at the byte level |
| On the first run, `sms.xml` `count` is 9863 | 9849 records of the 2026-12-17 full backup plus 14 incremental ones, all already in day files |

When a check fails, `runArchive` throws, and Google mails the owner about the
failed trigger run. Run `previewArchive` to see the `PROBLEM:` line.

`claude_test/archive_chunk_check.js` tests the range reading on a fake file,
with chunks cut inside multibyte characters: `node
claude_test/archive_chunk_check.js`.

## Layout

| Folder         | What goes there                                  |
|----------------|--------------------------------------------------|
| `src/`         | Apps Script code, pushed with clasp              |
| `external/`    | CommonClaude and other repositories, submodules  |
| `utils/`       | Executables and helper scripts                   |
| `docs/`        | Hardware and development reference documents     |
| `tests/`       | Tests                                            |
| `claude_test/` | One-off experiment and debug scripts             |
