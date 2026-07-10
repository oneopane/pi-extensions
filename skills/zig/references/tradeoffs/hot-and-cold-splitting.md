# Hot and cold splitting

This section is for cases where a data structure or code path has a small hot core and larger rare or diagnostic state around it.

## Data splitting

Keep the hot record small and contiguous.

Move cold or rare fields out of line when:
- most instances do not need them
- they are large compared with the hot fields
- they are not touched in the inner loops

Good candidates for cold data:
- names and debug strings
- optional metadata
- rare state payloads
- infrequently-used configuration
- bulky diagnostic data

Common techniques:
- store a handle or index in the hot record
- keep cold payloads in a side table or separate array
- split frequently-processed and infrequently-processed items into separate collections

## Code-path splitting

Cold error and panic paths should stay out of the way of the common case.

Current stdlib uses `@branchHint(.cold)` in truly cold paths such as `std.debug.no_panic` trap helpers. Use the same idea sparingly for:
- impossible or exceptional slow paths
- panic/reporting helpers
- expensive validation paths that should not dominate the common branch

Do not scatter branch hints casually. The first tool is still clearer structure and smaller hot data.

## Rule of thumb

If you can describe one part of the state as "needed every iteration" and another as "rarely touched", they probably do not belong in the same hot record.
