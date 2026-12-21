# GoogleScriptAutomation

Google Apps Script that keeps phone backups in Google Drive tidy. The
Android app SMS Backup & Restore uploads text messages and call logs to the
Drive root as large XML files. These scripts sort the records into one small
file per day, `sms-YYYYMMDD.xml` and `calls-YYYYMMDD.xml`, in a folder of
your choice, and keep doing so every evening.

This README assumes you have never used Apps Script. If you have, skip to
[First Setup](#first-setup).

## What Apps Script Is

Apps Script is JavaScript that runs on Google's servers under your Google
account. It can read and change your Drive, Gmail, Calendar and other
Google services without a server of your own, and it can run on a schedule
while your computer is off.

You write and run it in a browser editor at <https://script.google.com>.
This repository keeps the code in `src/` and copies it to the editor with
[clasp](https://github.com/google/clasp), Google's command line tool, so the
code can live in git. A file that is `src/list_root_xml.js` here shows up as
`list_root_xml.gs` in the editor.

## Before You Start

| You need | Check | Notes |
|----------|-------|-------|
| A Google account | Sign in at <https://script.google.com> | A personal Gmail account. A school or company account may block Apps Script or Drive access |
| Node.js 22 or newer | `node --version` | clasp 3.4.1 needs it |
| git | `git --version` | To clone this repository |

## Words Used Here

| Word | Meaning |
|------|---------|
| Project | One Apps Script program. It holds code files and a manifest, and has a script ID |
| Script ID | The project's ID. It is the part after `/d/` in the editor URL `https://script.google.com/d/<script ID>/edit` |
| Manifest | `src/appsscript.json`: time zone, runtime and the permissions the project asks for |
| Scope | One permission, written as a URL such as `https://www.googleapis.com/auth/drive` |
| Authorization | The Google screens where you allow the project to use its scopes. They appear the first time you run a function, and again after the scopes change |
| Function | A top-level `function name() {}` in a code file. The editor runs one function at a time |
| Execution log | The `Logger.log` output of a run. Click **Execution log** at the top of the editor to show it |
| Trigger | A rule that runs a function by itself, for example every day at 20:30 |
| Script properties | Small text values the project keeps between runs. This project stores how far it has read the backups |
| clasp | The command line tool that copies `src/` to and from the editor |

## Quick Start

```bash
git clone --recurse-submodules https://github.com/coport-uni/GoogleScriptAutomation
cd GoogleScriptAutomation
bash utils/scripts/sync_commonclaude.sh
```

The sync script moves `external/commonclaude` to the newest commit of its
`main` branch and regenerates `.claude/settings.json`. It concerns the
Claude Code rules of this repository, not Apps Script.

## First Setup

Do these steps once. Steps 3 and 4 are only for someone other than the
owner of this repository, because `.clasp.json` and the constants in `src/`
point at the owner's project and Drive.

1. Turn on the Google Apps Script API at
   <https://script.google.com/home/usersettings>. clasp needs it.

2. Install clasp and log in. A browser window opens; sign in with the
   Google account that owns the Drive. The login token is saved to
   `~/.clasprc.json`, outside the repository. Never commit it.

   ```bash
   npm install -g @google/clasp@3.4.1
   clasp login
   ```

3. Make a project of your own. At <https://script.google.com>, click
   **New Project**, then click **Untitled project** and give it a name.
   Copy the script ID from the address bar, the part after `/d/`, and put
   it in `.clasp.json` as `scriptId`. Keep `"rootDir": "src"`.

4. Change the values in [Values to Change for Another Drive](#values-to-change-for-another-drive).

5. Copy the code to your project. `.clasp.json` tells clasp which project
   and which folder to use.

   ```bash
   clasp push
   ```

   If clasp prints `Skipping push.`, run `clasp push -f`. clasp asks for
   confirmation when the manifest changed and skips when nobody answers.

6. Open the editor with `clasp open-script`. In the file list at the left,
   open `list_root_xml`. In the toolbar, pick `listRootXmlFiles` in the
   function list and click **Run**.

7. Allow the permissions. The first run shows Google's authorization
   screens. Because the project asks for full Drive access, Google first
   shows a warning that the app is not verified. That is expected for a
   script you wrote yourself, which has not gone through Google's
   verification. Open the warning's advanced details, continue to your
   project, and allow the permissions. Google explains the warning in
   [Unverified apps](https://support.google.com/cloud/answer/7454865).

8. Check the execution log. It opens when you click **Run**, or with
   **Execution log** at the top of the editor. It lists each XML file in your
   Drive root and ends with `XML files in the Drive root: <count>`. This
   function only reads, so it is safe to run any time.

Then follow [Organizing Phone Backups](#organizing-phone-backups) once, and
[Archive Backups, Every Day](#archive-backups-every-day) to keep going.

### Files

| File | What it does |
|------|--------------|
| `.clasp.json` | Script ID and `rootDir` for clasp |
| `src/appsscript.json` | Manifest: time zone, V8 runtime, advanced Drive service, OAuth scopes |
| `src/list_root_xml.js` | `listRootXmlFiles`: logs the XML files in the root |
| `src/organize_phone_backups.js` | `previewOrganize`, `runOrganize`: one-off sorting of timestamped backups |
| `src/archive_day_files.js` | `previewArchive`, `runArchive`, `installDailyTrigger`: daily sorting of the archive backups |

All files of a project share one global scope in Apps Script. A constant
defined in one file, such as `target_folder_id`, can be used in another.

### Permissions

The project asks for three scopes. You see them on the authorization
screens.

| Scope | Why |
|-------|-----|
| `https://www.googleapis.com/auth/drive` | Read and move files the backup app uploaded. The narrower `drive.file` only covers files the script created |
| `https://www.googleapis.com/auth/script.external_request` | Range requests to the Drive API with `UrlFetchApp` |
| `https://www.googleapis.com/auth/script.scriptapp` | Create and replace the daily trigger |

The advanced Drive service is enabled so that the Drive API is on for the
script's Google Cloud project.

## Values to Change for Another Drive

| Constant | File | Owner's value | What to set |
|----------|------|---------------|-------------|
| `target_folder_id` | `src/organize_phone_backups.js` | Folder `에이전트_휴대폰` | ID of the folder for the day files: the part after `/folders/` in `https://drive.google.com/drive/folders/<ID>` |
| `sms_baseline_count` | `src/archive_day_files.js` | `9863` | The `count` in the first lines of your `sms.xml` when you start using `runArchive` |
| `calls_baseline_time` | `src/archive_day_files.js` | 2026-12-21 02:46:41 | Calls after this time get day files on the first run. Milliseconds since 1970, for example from `new Date('2026-12-21T02:46:41+09:00').getTime()` |
| `trigger_hour`, `trigger_minute` | `src/archive_day_files.js` | `20`, `30` | About 30 minutes after the phone's daily backup |
| `time_zone` | `src/organize_phone_backups.js` | `Asia/Seoul` | Your time zone, also in `src/appsscript.json` |

The first `runArchive` treats everything already in `sms.xml` as done and
only stores where the file ends. If your old messages have no day files yet,
sort them first with `runOrganize` from timestamped backups, or accept that
day files start from the first run.

## Watching It Run

| What | Where in the editor |
|------|---------------------|
| Log of the run you started | **Execution log** at the top of the editor. It does not keep old logs for long |
| Past runs, including trigger runs, with their logs | **Executions** in the left navigation panel |
| The daily trigger | **Triggers** at the left |
| Saved run state | **Project Settings** at the left, section **Script Properties**, property `archive_state` |

To change the trigger time, edit `trigger_hour` and `trigger_minute`, push,
and run `installDailyTrigger` again. It replaces the old trigger. Do not
change the trigger in the **Triggers** page instead: its form only offers
hour ranges, and saving it may drop the minute set in the code.

When a trigger run fails, Google mails the account from
`noreply-apps-scripts-notifications@google.com` with the subject
`Summary of failures for Apps Script`. The trigger form has a setting for
how often these mails come.

To start `runArchive` over, remove `archive_state` under **Script
Properties** and click **Save script properties**. The next run is a first
run again, so check `sms_baseline_count` first.

## Limits

These are Google's limits for a personal Gmail account, from
[Quotas for Google Services](https://developers.google.com/apps-script/guides/services/quotas).
Google may change them.

| Limit | Value | What this project does about it |
|-------|-------|---------------------------------|
| Run time | 6 minutes per run | Stops creating files after 4.5 minutes and continues in the next run |
| Trigger run time | 90 minutes per day in total | A daily run takes seconds |
| `UrlFetchApp` response | 50 MB per request | Reads `sms.xml` in ranges of up to 40 MB |

## Troubleshooting

| What you see | What to do |
|--------------|------------|
| `Skipping push.` from clasp | Run `clasp push -f` |
| The run stops with a time limit error | Run the same function again. `runOrganize` keeps the day files already written. `runArchive` saved no state, so it does the same work again without duplicating records |
| `Authorization is required to perform that action.` | Run any function once from the editor and allow the permissions. A trigger cannot show the authorization screens, so this happens after the scopes change until you do |
| A line starting with `PROBLEM:` | A safety check stopped the run before Drive changed. See [Checks that stop a run](#checks-that-stop-a-run-before-drive-changes) |
| A failure mail from Google | Open **Executions**, find the failed run, and read its log. Run `previewArchive` to see the `PROBLEM:` line without changing anything |
| A function is missing from the editor's function list | Run `clasp push` again and reload the editor |

Running a function from the terminal with `clasp run-function` needs a
Google Cloud project and an OAuth client of your own. This repository does
not set that up. Run functions from the editor.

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

Run them once in this order: `previewArchive`, then `runArchive`, then
`installDailyTrigger`. After that the trigger runs `runArchive` every day.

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
| On the first run, `sms.xml` `count` is `sms_baseline_count` | The owner's value 9863 is the 9849 records of the 2026-12-17 full backup plus 14 incremental ones, all already in day files |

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
