# pi-resource-control

Pi extension that registers `/pi-resources`, an interactive command for toggling Pi resource entries either for the current process or in persisted settings.

MVP behavior:

- chooses one of three apply modes:
  - current session only (in-memory until this Pi process exits);
  - global (`~/.pi/agent/settings.json`);
  - project (`.pi/settings.json`);
- toggles entries in `packages`, `extensions`, `skills`, `prompts`, and `themes` by adding/removing exact strings;
- toggles `enableSkillCommands`;
- for persisted modes, writes a `.bak-<timestamp>` backup before saving;
- for session-only mode, stores overrides in extension memory so separate Pi processes see no settings changes;
- optionally runs Pi's reload flow after saving.

Session-only mode contributes resources during Pi's reload/resource-discovery flow. It is best for testing temporary additions without changing config files. Persisted modes are for durable global/project configuration.

Usage:

```text
/pi-resources
/pi-resources session
/pi-resources project
/pi-resources global
/pi-resources clear-session
/pi-resources --help
```

Argument autocomplete suggests these modes while typing the command.
