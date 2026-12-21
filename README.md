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

The script asks for the full `https://www.googleapis.com/auth/drive` scope.
The narrower `drive.file` scope only covers files the script created, so it
cannot see XML files that are already in the Drive root.

## Layout

| Folder         | What goes there                                  |
|----------------|--------------------------------------------------|
| `src/`         | Apps Script code, pushed with clasp              |
| `external/`    | CommonClaude and other repositories, submodules  |
| `utils/`       | Executables and helper scripts                   |
| `docs/`        | Hardware and development reference documents     |
| `tests/`       | Tests                                            |
| `claude_test/` | One-off experiment and debug scripts             |
