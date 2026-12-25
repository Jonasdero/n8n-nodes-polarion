# GitHub Actions

This repository uses GitHub Actions to check each change and to publish the package to npm. This page tells what each workflow does, why it does it, and how to release a version.

| File                                                                | Runs on                                | Does                                                                           |
| ------------------------------------------------------------------- | -------------------------------------- | ------------------------------------------------------------------------------ |
| [`.github/workflows/ci.yml`](../.github/workflows/ci.yml)           | each pull request, each push to `main` | signatures, format, lint, build and tests                                      |
| [`.github/workflows/publish.yml`](../.github/workflows/publish.yml) | a pushed version tag such as `0.2.0`   | checks the tag and the dependency signatures, runs the tests, publishes to npm |
| [`.github/dependabot.yml`](../.github/dependabot.yml)               | a schedule                             | opens pull requests for new versions of dependencies and actions               |

## CI

| Step                                              | Why                                                                                                                                                                                                                                                                                                   |
| ------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm install --frozen-lockfile --ignore-scripts` | Installs the exact versions from `pnpm-lock.yaml`. Install scripts of dependencies do not run, so a compromised package cannot run code during the install.                                                                                                                                           |
| `npm audit signatures`                            | Checks that each installed package has a valid registry signature, and checks the provenance attestations that packages have. The publish workflow runs it again. This step uses npm, because `pnpm audit signatures` does not check the attestations.                                                |
| `pnpm exec prettier --check .`                    | Checks the format of all files. `.prettierignore` excludes `package.json` and `pnpm-lock.yaml`, which npm and pnpm write, and `.agents/`, which follows the n8n template.                                                                                                                             |
| `pnpm run lint`                                   | The rules of `@n8n/node-cli` for community nodes.                                                                                                                                                                                                                                                     |
| Check for runtime dependencies                    | n8n verifies only community nodes without `dependencies` in `package.json`. The step fails when someone adds one.                                                                                                                                                                                     |
| `pnpm run build`                                  | Compiles TypeScript to `dist/`, which is the only folder in the package.                                                                                                                                                                                                                              |
| `pnpm test`                                       | Runs `test/*.test.mjs` with the test runner of Node.js against `dist/`, without n8n and without network. [Testing](testing.md) tells what each test proves.                                                                                                                                           |
| Scan like n8n                                     | Runs [`@n8n/scan-community-package`](https://www.npmjs.com/package/@n8n/scan-community-package), the check n8n runs on each submitted package, on the build. An `eslint-disable` comment in the code has no effect there. The provenance check of the scan needs a published version, so CI skips it. |

A new push to the same pull request cancels the older run. The job has the permission `contents: read` only, and the checkout does not keep the token in the Git configuration. Pull requests from forks run with the `pull_request` event. They get no secrets and cannot write to the repository.

## Publish

Since May 2026, n8n accepts community nodes for verification only when GitHub Actions published them with an [npm provenance statement](https://docs.npmjs.com/generating-provenance-statements). The statement shows which workflow, repository and commit built the package. On npm, the package page shows it as a badge.

The workflow has these steps:

1. **Check tag, version and branch.** The tag must be the same as `version` in `package.json`, and the tagged commit must be on `main`. So a typing error in the tag, or a tag on a commit that is not on `main`, stops the run before anything goes to npm. The step also prints the npm version (trusted publishing needs npm 11.5.1 or later).
2. **Install dependencies**, as in CI.
3. **Verify dependency signatures**: `npm audit signatures` checks that each installed package has a valid registry signature, and checks the provenance attestations that packages have. A package with an invalid signature stops the run before the build.
4. **Run tests**: build and `pnpm test`.
5. **Publish**: `pnpm run release`. In GitHub Actions, `n8n-node release` runs lint and build again, then `npm publish` with provenance.

The job has `id-token: write`. GitHub then gives the job a short-lived OIDC token. npm uses it to sign the provenance statement and, with trusted publishing, to log in.

### Set up publishing once

npm sets up a trusted publisher in the settings of an existing package. So the first version needs a token:

1. On npmjs.com, create a granular access token that may publish `n8n-nodes-polarion`, with a short expiry.
2. In GitHub, open **Settings → Secrets and variables → Actions** and add it as `NPM_TOKEN`.
3. Release the first version (below).
4. On npmjs.com, open the package settings. Under **Trusted Publisher**, add GitHub Actions with the owner and name of this repository and the workflow file name `publish.yml`. Allow "npm publish". A publisher that allows only "stage publish" fails with `E403`.
5. Delete the secret `NPM_TOKEN` in GitHub and the token on npmjs.com. Without the secret, the workflow uses trusted publishing.
6. Under **Settings → Publishing access** of the package, select **Require two-factor authentication and disallow tokens**. Then only this workflow can publish.

Details: [npm trusted publishers](https://docs.npmjs.com/trusted-publishers).

### Release a version

The repository is trunk-based. Each change goes in a pull request to `main`. There is no `dev` branch. Only a version tag makes a new version on npm. Tag a release when several changes on `main` are ready together, not after each pull request.

An agent can prepare the pull request of step 1 when the maintainer asks for it. The maintainer merges it, and only the maintainer tags and publishes.

1. In a pull request, set the new `version` in `package.json` (`npm version 0.2.0 --no-git-tag-version`) and add a section for it to `CHANGELOG.md`. Merge it when CI is green.
2. Find the SHA of the merge commit on `main`. Check that its CI run is green (**Actions → CI**). The publish workflow checks only that the tag is on `main`, not that CI passed.
3. Tag this SHA and push the tag. Use the SHA, not the current `HEAD`, because `main` can move after your check:

   ```sh
   git fetch origin
   git tag 0.2.0 <merge-commit-sha>
   git push origin 0.2.0
   ```

4. Watch the run under **Actions → Publish**. When it is green, the version is on npm.

Use versions without a `v` prefix, such as `1.2.3` or `2.0.0-rc.1`. The workflow also starts for a tag such as `v1.2.3`, but the check step stops it, because the tag is not the same as `version`.

Do not use `pnpm run release` on your computer. There, `n8n-node release` runs `release-it`, which rewrites `CHANGELOG.md` from the commit messages and runs `auto-changelog` through `npx` without a fixed version. A direct `npm publish` stops: the `prepublishOnly` script allows a publish only through the release command.

If the publish step fails after the check step, first check whether the version is on npm: `npm view n8n-nodes-polarion@0.2.0 version`. A failed step can still have published. The command prints the version, or fails with `E404` when npm does not have it. When it fails with another message, do not move the tag.

- The version is on npm: keep the tag. Release the fix as the next version.
- The version is not on npm: fix the cause in a pull request. Check CI on the new merge commit, then delete the tag and push it again on that commit:

```sh
git push origin :refs/tags/0.2.0
git tag -f 0.2.0 <new-merge-commit-sha>
git push origin 0.2.0
```

npm does not accept a version twice.

## Dependabot

| Ecosystem      | Schedule | Groups                                                                 |
| -------------- | -------- | ---------------------------------------------------------------------- |
| npm            | weekly   | minor and patch versions in one pull request; each major version alone |
| GitHub Actions | monthly  | one pull request for each action                                       |

Dependabot proposes no new major version of two packages:

- `n8n-workflow` has the types of the n8n release that the node supports. Raise it together with the tested n8n version in the README.
- `typescript`: the lint of `@n8n/node-cli` runs on typescript-eslint, which supports TypeScript below 6.1.

Each update is a normal pull request, and CI runs on it. Before you merge, read the release notes of the update. For a new major version of `n8n-workflow` or `@n8n/node-cli`, also test the nodes in n8n (`pnpm run dev`).

## Socket.dev

The [Socket.dev GitHub app](https://socket.dev) checks each pull request that changes dependencies, also the pull requests of Dependabot. It reports risky changes, such as new install scripts or known malware. The app is free for public repositories. Read its report before you merge a dependency update.

## Pinned versions

- `devDependencies` in `package.json` have exact versions without `^` or `~`. The peer dependency `n8n-workflow` is `*`, because the n8n instance gives its own copy. `pnpm install --frozen-lockfile` installs the versions from `pnpm-lock.yaml`. Dependabot raises both together.
- Each action has the full commit SHA, with the version as a comment: `actions/checkout@3d3c42e… # v7.0.1`. The owner of an action can move a tag such as `v7` to other code; a SHA always points to the same code. Dependabot updates the SHA and the comment.

When you add an action, pin it the same way. You find the SHA of a release on the tags page of the action, or with `git ls-remote --tags https://github.com/<owner>/<action>`.

## When a check fails

| Message                                           | Cause and fix                                                                                                      |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `Tag … does not match version … in package.json`  | The tag and `version` differ. Delete the tag and tag the correct version.                                          |
| `Tag … points to a commit that is not on main`    | The tag is on a branch. Merge first, then tag the commit on `main`.                                                |
| `Run \`pnpm run release\` to publish the package` | Someone ran `npm publish` directly. Push a tag instead.                                                            |
| `ENEEDAUTH` or `E404` during the publish          | No `NPM_TOKEN` and no trusted publisher, or the publisher has a different repository or file name.                 |
| `E403` during the publish                         | The trusted publisher on npmjs.com allows only "stage publish". Allow "npm publish" in the publisher settings.     |
| Error only in "Scan like n8n"                     | An `eslint-disable` comment hides the error from `pnpm run lint`, or a rule of the scan is stricter. Fix the code. |
