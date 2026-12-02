# Changelog

## [1.1.0] - 2026-12-02

### Added

- `todo` agent tool: one tool with `action` = list / add / update / remove, backed by the same storage as the sidebar panel. Items created through the tool are marked `source: "agent"`, and removal is permanent (there is no undo).
- System-prompt section `dsh-todo-panel:todos` on top-level agents summarizing the active todos: bounded lines, absolute due times, and silent while nothing is active.
- Plugin `Config` toggles for the tool, the section, and the section's size, order and language (`tools`, `prompt`, `promptMaxItems`, `promptMaxChars`, `promptIncludeDone`, `promptInSubagents`, `promptOrder`, `promptLanguage`).
- `docs/AGENT-INTEGRATION-SPEC.md`: working spec for the integration (may be dropped from the final pull request).

### Changed

- Host storage access is now a single `TodoStore` (`lib/store.js`) shared by the panel routes, the `todo` tool and the prompt section; reads are cached by the file's mtime and size, so external edits still show up.
- The panel's client half preserves the new `source`, `createdBySession` and `updatedAt` fields when it saves the list.
- `engines.dsh` narrowed to `^0.2.3-alpha.3`, the version the integration was verified against (the shipped `tools` and `systemPrompt` services); widen only after testing older releases.
- README now distinguishes the `todo` tool from the built-in session-scoped `todo_write` tool.
- README: local-directory installs need `npm install` inside the package so Host imports resolve.

### Fixed

- A corrupt `items.json` no longer throws inside the read path; it is reported as unreadable, matching what the code comments always claimed.
