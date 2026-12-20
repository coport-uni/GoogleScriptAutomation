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

## Layout

| Folder         | What goes there                                  |
|----------------|--------------------------------------------------|
| `external/`    | CommonClaude and other repositories, submodules  |
| `utils/`       | Executables and helper scripts                   |
| `docs/`        | Hardware and development reference documents     |
| `tests/`       | Tests                                            |
| `claude_test/` | One-off experiment and debug scripts             |
