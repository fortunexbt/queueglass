<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Review evidence

Share PR review evidence as a GitHub PR artifact with [`gh pr-artifact`](https://github.com/github/gh-pr-artifact). If `gh pr-artifact --help` fails, install it with `gh extension install github/gh-pr-artifact`.

- One agent publishes per PR. Each meaningful change gets one `review-evidence` artifact covering what changed, why it matters and proof a reviewer can reproduce: commands, output, and before/after media that match. `TESTED_SHA` must be the full 40-character SHA you tested:
  `gh pr-artifact publish "$PR_URL" --name review-evidence --commit "$TESTED_SHA" --body-file review.md` (add `--attach shot.png` for each screenshot or clip `review.md` references).
- Reuse evidence the diff did not invalidate, and redo only the parts it did. Never point old proof at a new SHA, and never put private data in an artifact.
- Give reviewers the artifact URL along with the diff. The reviewer opens that exact artifact version and checks that its commit SHA is non-empty and equals the live PR head (`gh pr view "$PR_URL" --json headRefOid`). The reviewer also confirms media renders and independently checks the riskiest claim. Missing or stale evidence is a review gap, not a pass.
- If PR artifacts are unavailable (preview access is per user), note the gap in the PR and use the repo's existing review channel.
