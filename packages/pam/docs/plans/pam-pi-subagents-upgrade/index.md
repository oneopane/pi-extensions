# PAM pi-subagents upgrade docs index

This directory contains the design and implementation plan for importing the useful `pi-subagents` ergonomics into PAM without replacing PAM's durable typed runtime.

> Line numbers below refer to the current versions of `design.md` and `plan.md`; regenerate/update this index after large edits.

## Documents

| File | Purpose | Start |
|---|---|---:|
| `design.md` | Conceptual design: goals, compact LLM-facing API, TypeScript workflow compiler, UX, doctor, integration architecture. | line 1 |
| `plan.md` | Step-by-step implementation plan with execution items, verification items, and explicit `/tmp/pi-subagents` reference lines. | line 1 |

## `design.md` outline

| Topic | Lines |
|---|---:|
| Executive summary and target architecture | 3-39 |
| Goals | 40-57 |
| Non-goals | 59-68 |
| Existing PAM capabilities being preserved | 70-111 |
| Why change the LLM-facing API | 113-161 |
| Proposed compact tool API overview | 163-423 |
| `pam_run` design | 165-219 |
| `pam_flow` design | 221-275 |
| `pam_flow preview` behavior | 246-258 |
| `pam_flow run` behavior | 260-267 |
| `pam_flow draft` behavior | 269-275 |
| `pam_jobs` design | 277-317 |
| `pam_registry` design | 319-356 |
| `pam_doctor` design | 358-390 |
| `pam_artifacts` design | 392-423 |
| Tool-surface modes: compact/full/both | 425-467 |
| Natural language → TypeScript workflows | 469-623 |
| Ephemeral TypeScript workflow path | 483-509 |
| Durable composite-agent draft path | 511-533 |
| Safety model for generated TypeScript | 535-585 |
| Compiler flow | 587-623 |
| Human `/pam` commands | 625-672 |
| Compact progress/result UX | 674-725 |
| PAM-native supervisor/attention behavior | 727-770 |
| Artifact/output ergonomics | 772-794 |
| PAM Doctor design | 796-850 |
| Integration architecture | 852-909 |
| Proposed new modules | 854-890 |
| Existing PAM modules to integrate with | 892-909 |

## `plan.md` outline

### Implementation steps

| Step | Topic | Lines | Has pi-subagents references? |
|---:|---|---:|---|
| 1 | Add compact API design docs | 7-49 | yes, lines 13-22 |
| 2 | Add facade tool schemas | 50-91 | yes, lines 56-62 |
| 3 | Implement `pam_jobs` facade service | 92-143 | yes, lines 98-106 |
| 4 | Register `pam_jobs` tool | 144-182 | yes, lines 150-158 |
| 5 | Implement `pam_run` facade service | 183-232 | yes, lines 189-196 |
| 6 | Register `pam_run` tool | 233-263 | yes, lines 239-242 |
| 7 | Implement initial `pam_registry` compact enhancement | 264-305 | yes, lines 270-274 |
| 8 | Define workflow TypeScript context types | 306-336 | no direct pi-subagents reference |
| 9 | Add TypeScript workflow static validator | 337-375 | no direct pi-subagents reference |
| 10 | Add TypeScript workflow preview builder | 376-415 | yes, lines 382-387 |
| 11 | Add ephemeral TypeScript workflow runner | 416-453 | no direct pi-subagents reference |
| 12 | Add natural-language workflow compiler prompt | 454-503 | yes, lines 460-467 |
| 13 | Implement `pam_flow` facade service | 504-547 | yes, lines 510-515 |
| 14 | Register `pam_flow` tool | 548-578 | yes, lines 554-558 |
| 15 | Add durable composite draft generation | 579-614 | no direct pi-subagents reference |
| 16 | Implement initial `pam_doctor` service framework | 615-651 | yes, lines 621-625 |
| 17 | Implement registry and agent doctor scopes | 652-694 | yes, lines 658-662 |
| 18 | Implement storage/runtime doctor scopes | 695-734 | yes, lines 701-705 |
| 19 | Register `pam_doctor` tool | 735-768 | yes, lines 741-745 |
| 20 | Implement `pam_artifacts` facade | 769-813 | yes, lines 775-781 |
| 21 | Add tool-surface mode configuration | 814-858 | yes, lines 820-825 |
| 22 | Update PAM skill instructions | 859-893 | yes, lines 865-870 |
| 23 | Add compact UI renderers | 894-931 | yes, lines 900-905 |
| 24 | Add `/pam` command aliases | 932-976 | yes, lines 938-943 |
| 25 | Add workflow compiler docs and examples | 977-1014 | yes, lines 983-990 |
| 26 | Add end-to-end compact API smoke test | 1015-1053 | yes, lines 1021-1031 |
| 27 | Deprecation/guidance pass for granular tools | 1054-1085 | yes, lines 1060-1064 |
| 28 | Final validation and audit | 1086-1127 | yes, lines 1092-1102 |

### Milestones

| Milestone | Topic | Lines |
|---|---|---:|
| A | Compact execution/control API | 1131-1145 |
| B | TypeScript workflow compiler | 1147-1162 |
| C | Doctor | 1164-1175 |
| D | Supporting polish | 1177-1192 |

## Lookup by question

| If you need to find... | Read |
|---|---|
| Why PAM should not clone pi-subagents' runtime | `design.md` lines 3-39, 40-68 |
| What compact LLM-facing tools are proposed | `design.md` lines 163-423 |
| How `pam_run` should route typed/freeform/background execution | `design.md` lines 165-219; `plan.md` steps 5-6, lines 183-263 |
| How background jobs should be compressed into one API | `design.md` lines 277-317; `plan.md` steps 3-4, lines 92-182 |
| How natural language becomes TypeScript | `design.md` lines 469-623; `plan.md` steps 8-15, lines 306-614 |
| Generated TypeScript safety rules | `design.md` lines 535-585; `plan.md` step 9, lines 337-375 |
| Ephemeral vs durable workflow distinction | `design.md` lines 483-533; `plan.md` steps 11 and 15, lines 416-453 and 579-614 |
| Human `/pam` command proposal | `design.md` lines 625-672; `plan.md` step 24, lines 932-976 |
| Compact progress/result UX | `design.md` lines 674-725; `plan.md` step 23, lines 894-931 |
| Supervisor/attention behavior | `design.md` lines 727-770; `plan.md` steps 3 and 22, lines 92-143 and 859-893 |
| Artifact/output ergonomics | `design.md` lines 772-794; `plan.md` step 20, lines 769-813 |
| Doctor design | `design.md` lines 796-850; `plan.md` steps 16-19, lines 615-768 |
| New module layout | `design.md` lines 852-890 |
| Existing PAM files to integrate with | `design.md` lines 892-909 |
| Exact implementation order | `plan.md` lines 7-1127 |
| Milestone grouping | `plan.md` lines 1129-1192 |
| Which steps use pi-subagents as reference material | `plan.md` table above, plus each step's `pi-subagents references to inspect` section |

## Lookup by pi-subagents reference category

| pi-subagents topic | Relevant plan locations |
|---|---|
| Overall UX, commands, parameter compression | Step 1 lines 13-22; Step 24 lines 938-943; Step 27 lines 1060-1064 |
| Tool schema compression | Step 2 lines 56-62; Step 27 lines 1060-1064 |
| Background status/resume/interrupt | Step 3 lines 98-106; Step 26 lines 1027-1029 |
| Extension registration and events | Step 4 lines 150-158; Step 14 lines 554-558 |
| Single-run facade behavior | Step 5 lines 189-196; Step 26 lines 1021-1023 |
| Registry/discovery UX | Step 7 lines 270-274; Step 17 lines 658-662 |
| Chain and parallel workflow behavior | Step 10 lines 382-387; Step 13 lines 510-515; Step 26 lines 1024-1026 |
| Natural-language workflow recipes | Step 12 lines 460-467; Step 25 lines 983-990 |
| Doctor diagnostics | Step 16 lines 621-625; Step 17 lines 658-662; Step 18 lines 701-705; Step 19 lines 741-745 |
| Artifacts and file-only output | Step 20 lines 775-781; Step 26 lines 1023-1026 |
| Tool-surface/child-boundary behavior | Step 21 lines 820-825; Step 22 lines 865-870 |
| Compact rendering/live progress | Step 23 lines 900-905; Step 26 lines 1022-1029 |
| Test organization and coverage examples | Step 26 lines 1021-1031; Step 28 lines 1092-1102 |
