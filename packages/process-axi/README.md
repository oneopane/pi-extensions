# process-axi

AXI-style Pi extension for safe local process workflows.

Tools:

- `process_query`: managed job, listening port, and health summaries.
- `process_job`: start/stop/restart/cleanup managed detached jobs only. Mutations require `dryRun:true` or `confirm:true`.
- `process_wait`: bounded readiness waits for managed jobs, loopback TCP, loopback HTTP, or managed log patterns.
- `process_logs`: bounded tails of managed job logs.
- `process_check`: loopback TCP and local `http://` GET/HEAD checks only.

Registry and logs are stored outside repositories under `~/.pi/process-axi` by default. Set `PI_PROCESS_AXI_HOME` to override.
