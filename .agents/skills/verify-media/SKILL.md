---
name: verify-media
description: Select and run the local media UI checks for a player or transcript change, explore a fixture, reproduce a regression or collect PR evidence.
---

# Verify media

Start at the repository root. Use the PR's actual target branch.

```sh
pnpm --silent verify:media plan --changed --base <PR-base>
pnpm --silent verify:media run --changed --base <PR-base>
```

Omit the base for local edits only. Inspect the selected IDs with `describe <id>`. Compare each claim with an independent observation in the [maps](../../../packages/verification/features). Check shared code across engines. A blocked or partial check leaves a gap.

Run `doctor` before exploring. Use `launch --fixture default`, then `snapshot --session "$id"`. Use a current revision for each `drive`. Read the new snapshot on `staleScreen`. Confirm the outcome separately with `observe`. Always `cleanup --session "$id"`. Use only the synthetic media. See the [guide](../../verification.md) for commands and limits.

Turn every new finding into a fixture, check and mutation with the maintenance skill. Preserve the failing observation before a fix. Run the same check afterward and use `challenge <id>` to verify detection. For reach changes also run `oracles --profile deep --challenge`.

Paste `evidence --run "$run" --markdown` in the PR. Report the exact revision, any dirty state, substitutions, failed assertions and remaining manual work.
