# Open Questions

## Blocking questions

None currently block drafting or starting an extension-first prototype.

## Non-blocking questions

1. **Rule fixture format**
   - Recommendation: JSON first, TypeScript adapter later.
   - Open: should YAML be supported if users prefer hand-authored fixtures?

2. **Rule source configuration**
   - Recommendation: `PI_DUMMY_RULES` first.
   - Open: should the extension also support `--dummy-rules`, `.pi/dummy-model/rules.json`, or package conventions?

3. **Strict no-match behavior**
   - Recommendation: default to deterministic provider error.
   - Open: should fallback text be built in for exploratory use?

4. **Streaming controls**
   - Recommendation: full-block chunks by default, explicit chunks/delays only when tests need them.
   - Open: should token-like streaming be simulated, or is content-chunk streaming enough?

5. **Scripted failures**
   - Recommendation: support provider errors in v1; add rate limit, context overflow, malformed tool calls later.
   - Open: which failure modes are most valuable for extension authors?

6. **Clock/timestamp determinism**
   - Open: can/should the extension inject stable timestamps into assistant messages, or should tests normalize timestamps?

7. **Tool-call id determinism**
   - Recommendation: stable ids derived from response/action index.
   - Open: any Pi internal assumptions about uniqueness across sessions that require a broader id strategy?

8. **TUI/pilotty integration**
   - Resolved for initial implementation: local Pilotty patterns were verified via `scripts/dummy-model-pilotty-smoke.sh`, using `pilotty spawn`, `type`, `key Enter`, `snapshot`, and `kill`. The script requires `PI_SKIP_VERSION_CHECK=1` and a short post-startup wait before typing to avoid startup/update UI races.

9. **Root package auto-loading**
   - Recommendation: do not add the dummy extension to root `pi.extensions` by default.
   - Open: should local development convenience outweigh accidental provider registration?

10. **Core PR scope**
   - Recommendation: defer.
   - Open: after prototype, is the pain point CLI ergonomics, SDK setup, provider-test contracts, docs, or something else?

11. **Assertions/test-result tools**
   - Open: should `pi-dummy-model` include assertion tools, or should it only provide model behavior and let test harnesses assert events?

12. **Session strategy**
   - Recommendation: `--no-session` or temporary session dirs for automated tests.
   - Open: are fixture sessions useful for testing resume/tree/fork behavior with dummy model?
