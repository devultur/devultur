---
name: maintain-media-verification
description: Extend or repair the media feature maps, synthetic layouts, browser checks, mutation challenges and generated controls-reach oracle.
---

# Maintain media verification

1. Run `pnpm --silent verify:media plan --changed --base <PR-base>` and `pnpm --silent verify:media run --changed --base <PR-base>` first. For local changes omit the base. Review `audit`, `describe <id>` and `plan --file <path>`. Preserve broad selection for shared and unknown changes.
2. Reproduce a finding through the actual interaction. Keep the original measurements. Resolve a mismatch against the documented contract before revising an expectation.
3. Turn every new finding into a named [fixture](../../../packages/verification/fixtures.ts), a [check](../../../packages/verification/checks) and an in-memory mutation in its [feature map](../../../packages/verification/features). Register the check in the runner. Include the sources, engines, actions, observations, limitations and manual follow-ups. Keep a new layout in the fixture app and keep generated media synthetic.
4. Name the exact expected assertion in the mutation and make the check fail there. Measure an independent outcome and record its values. A crash, missing module or timeout cannot count as a caught mutation. Keep the reach model independent. Save a shrunk regression as a fixed history and replay its seed.
5. Rerun `audit`, the same journey and `challenge <id>`. Finish every review round with `pnpm --silent verify:media round --number <round> --base <PR-base> --head <reviewed-ref>` on the clean candidate. Publish the [round evidence](../../verification.md) with the exact revision, run ID and any blocked checks. Only pass completes verification.
