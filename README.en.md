# dsh-session-batch-entry

English | [中文](README.md)

Adds a **Session Batch Manager** button to the left sidebar of DeepSeek Harness. Click it to open a local management page in the DSH built-in browser: search, filter, select (Shift-click supported), then batch archive, restore, delete sessions, or export CSV.

## Features

- **Left sidebar entry** — a "会话批量管理" button appears in the global panel list after install.
- **Session-list refresh button** — a refresh button sits beside the view-options and add-workspace controls in the Sessions header and reloads the DSH page and session list.
- **Session batch manager is the source of truth** — the sidebar session tree is kept synced from the manager's list, including sessions without a `session-` prefix.
- **Session overview** — all / visible / archived / duplicate titles / older than 7 days / smaller than 10 KB / untitled.
- **Search & sort** — search by title, folder or ID; sort by updated time, created time, size or title.
- **Multi-select** — checkboxes, Shift range select, select all current, invert, clear.
- **Batch actions** — archive, restore, delete to trash (recoverable), permanently delete (with confirmation), export CSV.
- **Automatic backup** — copies `workspace.json` to `workspace-backups/` before every change.

## Install

In DSH: **Plugins → Add plugin**, enter:

```
https://github.com/yhx-first/dsh-session-batch-entry
```

Or from the command line:

```sh
dsh plugin --profile desktop add github:yhx-first/dsh-session-batch-entry
```

## Usage

Click the **会话批量管理** button in the left sidebar. DSH returns to the current conversation and opens `http://127.0.0.1:18765/` in a right-sidebar browser tab. Search/filter, check sessions, then use the archive or delete buttons.

## Data & safety

- The manager is a local-only HTTP server bound to `127.0.0.1:18765`, started by the plugin host and stopped when it unloads.
- Default backup directory: `~/.dsh/session-batch-manager-backups/` (`workspace-backups/`, `回收站/`, `operations.jsonl`, `restore-map.json`).
- "彻底删除" permanently removes the session folders; double-check your selection first.

## Compatibility

Tested on Windows with DeepSeek Harness 0.3.0-rc.5 Desktop and the built-in sidebar browser.

## License

[MIT](./LICENSE)
