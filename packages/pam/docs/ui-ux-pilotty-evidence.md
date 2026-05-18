# PAM UI/UX pilotty evidence — 2026-05-16

Seeded runtime store: `/tmp/pam-pilotty-store` via `MeshStore` with `pilot-run`, `pilot-task`, `pilot-inv-a`, `pilot-inv-b`, and `pilot-graph`.
Quiet runtime store: `/tmp/pam-pilotty-quiet`.

All sessions were run from `/Users/oneopane/.pi` with explicit size `120x40` and the PAM extension loaded with:

```bash
pi -e /Users/oneopane/.pi/agent/extensions/pam/index.ts
```

## Attention and inspector shortcuts

Commands:

```bash
pilotty spawn --cwd /Users/oneopane/.pi --name pam-ui-evidence env PAM_STORE_DIR=/tmp/pam-pilotty-store pi -e /Users/oneopane/.pi/agent/extensions/pam/index.ts
pilotty resize -s pam-ui-evidence 120 40
pilotty type -s pam-ui-evidence "/pam attention"
pilotty key -s pam-ui-evidence enter
pilotty key -s pam-ui-evidence enter
pilotty snapshot -s pam-ui-evidence --format text
pilotty key -s pam-ui-evidence t
pilotty snapshot -s pam-ui-evidence --format text
```

Observed:

```text
PAM Attention
→ error/open attentionItem:attn-run-failed:pilot-run · Run pilot-run failed
...
PAM Inspect · attentionItem:attn-run-failed:pilot-run
[t] Open timeline — open-timeline
[l] Open lineage — open-lineage
...
PAM Timeline · attentionItem:attn-run-failed:pilot-run
! ... attention created (attentionItem:attn-run-failed:pilot-run, run:pilot-run)
```

Follow-up shortcut evidence from the same seeded store opened a real lineage view:

```text
PAM Lineage · run:pilot-run
8 node(s), 15 edge(s)
run:pilot-run -contains-> task:pilot-task
invocation:pilot-inv-a -produced-> manifest:pilot-inv-a
manifest:pilot-inv-a -rendered-from-> revision:pilot-rev-a
```

## `/pam topology <run>`

Commands:

```bash
pilotty spawn --cwd /Users/oneopane/.pi --name pam-topology-evidence env PAM_STORE_DIR=/tmp/pam-pilotty-store pi -e /Users/oneopane/.pi/agent/extensions/pam/index.ts
pilotty resize -s pam-topology-evidence 120 40
pilotty type -s pam-topology-evidence "/pam topology run:pilot-run"
pilotty key -s pam-topology-evidence enter
pilotty key -s pam-topology-evidence enter
pilotty snapshot -s pam-topology-evidence --format text
pilotty kill -s pam-topology-evidence
```

Observed:

```text
PAM Topology · run:pilot-run
Topology · Run pilot-run
Topology tree:
  run pilot-run [failed]
  ! task:pilot-task pilot-agent [failed]
    ! invocation:pilot-inv-a pilot-agent [failed]
› Inspect task:pilot-task
  Inspect invocation:pilot-inv-a
  Inspect manifest:pilot-inv-a
  Inspect flowGraph:pilot-graph
```

## `/pam diff <manifestA> <manifestB>`

Commands:

```bash
pilotty spawn --cwd /Users/oneopane/.pi --name pam-diff-evidence env PAM_STORE_DIR=/tmp/pam-pilotty-store pi -e /Users/oneopane/.pi/agent/extensions/pam/index.ts
pilotty resize -s pam-diff-evidence 120 40
pilotty type -s pam-diff-evidence "/pam diff manifest:pilot-inv-a manifest:pilot-inv-b"
pilotty key -s pam-diff-evidence escape
pilotty key -s pam-diff-evidence enter
pilotty snapshot -s pam-diff-evidence --format text
pilotty kill -s pam-diff-evidence
```

Observed:

```text
Manifest diff pilot-inv-a ↔ pilot-inv-b
policy: read-only → legacy-default
model: model-a → model-b
revision: pilot-rev-a → pilot-rev-b
inputHash: input-a → input-b
tools: read → read,write
```

## `/pam run --run <id>`

Commands:

```bash
pilotty spawn --cwd /Users/oneopane/.pi --name pam-run-evidence env PAM_STORE_DIR=/tmp/pam-pilotty-store pi -e /Users/oneopane/.pi/agent/extensions/pam/index.ts
pilotty resize -s pam-run-evidence 120 40
pilotty type -s pam-run-evidence "/pam run --run pilot-run"
pilotty key -s pam-run-evidence escape
pilotty key -s pam-run-evidence enter
pilotty snapshot -s pam-run-evidence --format text
pilotty kill -s pam-run-evidence
```

Observed:

```text
PAM Inspect · run:pilot-run
Run pilot-run
failed · 1 root task(s) · failed · error
Relations:
  contains → task:pilot-task
  contains → invocation:pilot-inv-a
  contains → manifest:pilot-inv-a
  contains → flowGraph:pilot-graph
Actions:
  ✓ Open topology
  × Rerun from replay input (No replayable manifest exists in this run)
```

## Quiet startup and `/pam dashboard`

Commands:

```bash
pilotty spawn --cwd /Users/oneopane/.pi --name pam-quiet-evidence env PAM_STORE_DIR=/tmp/pam-pilotty-quiet pi -e /Users/oneopane/.pi/agent/extensions/pam/index.ts
pilotty resize -s pam-quiet-evidence 120 40
pilotty snapshot -s pam-quiet-evidence --format text
pilotty type -s pam-quiet-evidence "/pam dashboard"
pilotty key -s pam-quiet-evidence escape
pilotty key -s pam-quiet-evidence enter
pilotty snapshot -s pam-quiet-evidence --format text
pilotty kill -s pam-quiet-evidence
```

Observed quiet startup had no persistent widget body and footer status only:

```text
PAM: attention clear
```

Observed dashboard explicitly restored telemetry:

```text
PAM attention is clear.
PAM Dashboard
backend: unknown  gate: none
runs: 0 ({})
queue: in=0 out=0 next=none
active: none
failures: none recent
annotations: none recent
```
