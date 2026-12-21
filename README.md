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
| `src/appsscript.json`   | Manifest: time zone, V8 runtime, `drive` OAuth scope |
| `src/list_root_xml.js`  | `listRootXmlFiles`: logs the XML files in the root   |
| `src/organize_phone_backups.js` | `previewOrganize`, `runOrganize`: see below |

The script asks for the full `https://www.googleapis.com/auth/drive` scope.
The narrower `drive.file` scope only covers files the script created, so it
cannot see XML files that are already in the Drive root.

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

## Layout

| Folder         | What goes there                                  |
|----------------|--------------------------------------------------|
| `src/`         | Apps Script code, pushed with clasp              |
| `external/`    | CommonClaude and other repositories, submodules  |
| `utils/`       | Executables and helper scripts                   |
| `docs/`        | Hardware and development reference documents     |
| `tests/`       | Tests                                            |
| `claude_test/` | One-off experiment and debug scripts             |
