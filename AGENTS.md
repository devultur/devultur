# Media UI review rounds

For every media UI review round, use the [verification guide](.agents/verification.md) and [verification skill](.agents/skills/verify-media/SKILL.md). Run the following on the clean candidate after fixes, alongside the bug review, UI SDK review and normal CI.

```sh
pnpm --silent verify:media round --number <round> --base <PR-base> --head <reviewed-ref>
```

Record the exact reviewed commit, run ID and Markdown evidence in the PR. A new candidate needs a new run. Only `pass` completes verification. Report every failure, surviving mutation or blocked check. Keep a partial result open until the missing checks run on a supported host.

Add regression coverage for new findings with the [maintenance skill](.agents/skills/maintain-media-verification/SKILL.md). Focused replays and exploratory sessions supplement the full round.
