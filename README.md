# Brazenapk

The Expo/React Native application lives on the [`App` branch](https://github.com/Mccannalan2021/Brazenapk/tree/App);
`main` currently contains this README and release/OTA workflows, not the app
source. Feature PRs target `App`. Review their scope and ancestry separately:
merging multiple draft feature branches into `main` is not a substitute for
fixing their individual checks.

## Local checks

In a disposable checkout of the intended app branch, use Node.js 22 and
Corepack with the branch's declared Yarn version. The current `App` quality
workflow prepares Draftbit dependencies before installation:

```sh
corepack enable
yarn --version
mkdir -p "$HOME/.yarn"
# Only if ~/.yarn/patches does not already exist:
ln -s "$PWD/.yarn/patches" "$HOME/.yarn/patches"
node .github/scripts/prepare-apk-build.mjs
yarn install --no-immutable
yarn typecheck
yarn lint
```

The preparation script modifies `package.json`, and the non-immutable install
can modify `yarn.lock`; inspect or discard those local changes before
committing. Do not overwrite an existing `~/.yarn/patches` directory or link.
Feature branches may have additional checks; for example, the GUI editor
workflow runs `node scripts/test-gui-copy.cjs` and
`node scripts/generate-gui-copy.cjs` before typechecking.

## Environments and releases

Use separate, verified development, preview and production backend projects
and configuration. Public Expo variables are embedded in the app; never put a
service-role key or private API key in them. Review the selected branch's
`eas.json`, workflows, and backend configuration before any authorized build
or publication. The `App` branch's OTA workflow currently selects **both
preview and production** on pushes to `App` (and the hardening branch), writes
the same configured Supabase values to both EAS environments, and publishes
updates. The main-branch workflow also permits manual production dispatch.
Treat pushes and workflow dispatches as release actions. Draft
[PR #12](https://github.com/Mccannalan2021/Brazenapk/pull/12) proposes
additional OTA environment separation and is not merged; its changes must be
reviewed against the current workflows before use.

Native builds, OTA updates, web publishing, database migrations, Edge Function
deployment, secrets, signing, and billing require an operator to verify the
target and authorize the action. Do not use production data for testing.

## Audit snapshot — 2026-12-05

This is a scoped snapshot, not a certification of all branches or a release
readiness assessment. Inspected `main` at `1881b63` (since advanced; later merges
are not covered), `App` at `3759b2d`,
the Voice Labs and GUI editor PRs, and the linked CI runs. No feature branch
was merged or modified by this documentation change.

| Area | Evidence and remaining work |
| --- | --- |
| Voice Labs, [PR #11](https://github.com/Mccannalan2021/Brazenapk/pull/11) | [CI](https://github.com/Mccannalan2021/Brazenapk/actions/runs/47489218704) failed typecheck for `Mic2` in `components/bm/settings.tsx` and three unsupported `Card.className` props in `components/bm/voice-labs.tsx`. Fix and validate on that feature branch; preserve the intended spacing. |
| GUI editor, [PR #6](https://github.com/Mccannalan2021/Brazenapk/pull/6) | [CI](https://github.com/Mccannalan2021/Brazenapk/actions/runs/47512684481) passed the static copy test but failed typecheck for a computed percentage width in `components/bm/home.tsx`. Apply a correctly typed percentage without changing the progress calculation on that branch, then rerun its checks and smoke tests. |
| `App` quality | [Run 47555335067](https://github.com/Mccannalan2021/Brazenapk/actions/runs/47555335067) passed typecheck and lint on `3759b2d`; this does not establish that the isolated feature branches pass. |
| Android release workflow on `main` | [Run 47548335564](https://github.com/Mccannalan2021/Brazenapk/actions/runs/47548335564) had no jobs and failed on older commit `ef1bee0`; `1881b63` removed the stray workflow line. A new release build was not run. |
| OTA adoption insights | [Run 47544564759](https://github.com/Mccannalan2021/Brazenapk/actions/runs/47544564759) failed an immutable install because the lockfile would change; a [later run](https://github.com/Mccannalan2021/Brazenapk/actions/runs/47553136942) succeeded. This does not verify every workflow or future install. |
| Android builds | [Release](https://github.com/Mccannalan2021/Brazenapk/actions/runs/47477020214) and [Dev APK](https://github.com/Mccannalan2021/Brazenapk/actions/runs/47540348142) logs report the account's free-plan Android build quota exhausted. An account operator must check quota/billing before an authorized retry. |
| iOS internal build | [Run 47537923348](https://github.com/Mccannalan2021/Brazenapk/actions/runs/47537923348) reports no suitable internal-distribution credentials in non-interactive mode. An account operator must provision and verify signing; the log also calls for encryption information to be reviewed in App Store Connect. |

The Voice Labs and Live Play PR descriptions list backend configuration and
deployment, two-account testing, and incomplete features as outstanding;
verify them in an authorized test environment before release. [PR #10](https://github.com/Mccannalan2021/Brazenapk/pull/10)
also lists archive completion and notification delivery work. Privacy material
in [PR #12](https://github.com/Mccannalan2021/Brazenapk/pull/12) is **draft, not ready to publish**: operator and
legal reviewers must verify identity/contact details, provider terms, data
inventory, retention, and deletion. No legal or privacy compliance is claimed.

Audit PRs [#13](https://github.com/Mccannalan2021/Brazenapk/pull/13) and
[#14](https://github.com/Mccannalan2021/Brazenapk/pull/14) were drafts with only
initial-plan commits and no changed files at inspection; no workflow runs were
returned for their branches, which does not establish agent-session status.
The owner should consolidate duplicate audit work after checking for active
sessions. Feature fixes need focused changes against their own branches or
owner-selected integration branches, followed by their own checks; this
main-based documentation PR does not fix those feature errors.

No local app tests were run for this README-only change: the main checkout has
no application package or test scripts. The CI results above are historical
run results, not tests of this change. Live Supabase state, secret values,
branch-protection rules, device behavior, and end-to-end flows were not
verified.