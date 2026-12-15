# GitHub Actions

This repository uses GitHub Actions to check each change and to publish the package to npm. This page tells what each workflow does, why it does it, and how to release a version.

| File                                                                | Runs on                                | Does                                                             |
| ------------------------------------------------------------------- | -------------------------------------- | ---------------------------------------------------------------- |
| [`.github/workflows/ci.yml`](../.github/workflows/ci.yml)           | each pull request, each push to `main` | lint, build and tests                                            |
| [`.github/workflows/publish.yml`](../.github/workflows/publish.yml) | a pushed version tag such as `0.2.0`   | checks the tag, runs the tests, publishes to npm                 |
| [`.github/dependabot.yml`](../.github/dependabot.yml)               | a schedule                             | opens pull requests for new versions of dependencies and actions |

## CI

| Step                           | Why                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm ci --ignore-scripts`      | Installs the exact versions from `package-lock.json`. Install scripts of dependencies do not run, so a compromised package cannot run code during the install.                                                                                                                                                                                                                                                                                                               |
| `npm run lint`                 | The rules of `@n8n/node-cli` for community nodes.                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Check for runtime dependencies | n8n verifies only community nodes without `dependencies` in `package.json`. The step fails when someone adds one.                                                                                                                                                                                                                                                                                                                                                            |
| `npm run build`                | Compiles TypeScript to `dist/`, which is the only folder in the package.                                                                                                                                                                                                                                                                                                                                                                                                     |
| `npm test`                     | Runs `test/*.test.mjs` with the test runner of Node.js against `dist/`, without n8n and without network. `contract` sends each operation of both nodes to a fake server and checks each path, method and query parameter against the API description of Polarion in `test/fixtures/`. `generic-functions` checks the API address, IDs, the simplified output, paging and the failure messages. `trigger` checks the poll window and that the trigger emits each change once. |
| Scan like n8n                  | Runs [`@n8n/scan-community-package`](https://www.npmjs.com/package/@n8n/scan-community-package), the check n8n runs on each submitted package, on the build. An `eslint-disable` comment in the code has no effect there. The provenance check of the scan needs a published version, so CI skips it.                                                                                                                                                                        |

A new push to the same pull request cancels the older run. The job has the permission `contents: read` only, and the checkout does not keep the token in the Git configuration. Pull requests from forks run with the `pull_request` event. They get no secrets and cannot write to the repository.

## Publish

Since May 2026, n8n accepts community nodes for verification only when GitHub Actions published them with an [npm provenance statement](https://docs.npmjs.com/generating-provenance-statements). The statement shows which workflow, repository and commit built the package. On npm, the package page shows it as a badge.

The workflow has these steps:

1. **Check tag, version and branch.** The tag must be the same as `version` in `package.json`, and the tagged commit must be on `main`. So a typing error in the tag, or a tag on an unreviewed branch, stops the run before anything goes to npm. The step also prints the npm version (trusted publishing needs npm 11.5.1 or later).
2. **Install dependencies**, as in CI.
3. **Run tests**: build and `npm test`.
4. **Publish**: `npm run release`. In GitHub Actions, `n8n-node release` runs lint and build again, then `npm publish` with provenance.

The job has `id-token: write`. GitHub then gives the job a short-lived OIDC token. npm uses it to sign the provenance statement and, with trusted publishing, to log in.

### Set up publishing once

npm sets up a trusted publisher in the settings of an existing package. So the first version needs a token:

1. On npmjs.com, create a granular access token that may publish `n8n-nodes-polarion`, with a short expiry.
2. In GitHub, open **Settings → Secrets and variables → Actions** and add it as `NPM_TOKEN`.
3. Release the first version (below).
4. On npmjs.com, open the package settings. Under **Trusted Publisher**, add GitHub Actions with the owner and name of this repository and the workflow file name `publish.yml`.
5. Delete the secret `NPM_TOKEN` in GitHub and the token on npmjs.com. Without the secret, the workflow uses trusted publishing.
6. Under **Settings → Publishing access** of the package, select **Require two-factor authentication and disallow tokens**. Then only this workflow can publish.

Details: [npm trusted publishers](https://docs.npmjs.com/trusted-publishers).

### Release a version

1. In a pull request, set the new `version` in `package.json` and `package-lock.json` (`npm version 0.2.0 --no-git-tag-version`) and add a section for it to `CHANGELOG.md`. Merge it when CI is green.
2. Tag the merge commit on `main` and push the tag:

   ```sh
   git switch main && git pull
   git tag 0.2.0
   git push origin 0.2.0
   ```

3. Watch the run under **Actions → Publish**. When it is green, the version is on npm.

Use versions without a `v` prefix. The workflow starts only for tags like `1.2.3` or `2.0.0-rc.1`.

Do not use `npm run release` on your computer. There, `n8n-node release` runs `release-it`, which rewrites `CHANGELOG.md` from the commit messages and runs `auto-changelog` through `npx` without a fixed version. A direct `npm publish` stops: the `prepublishOnly` script allows a publish only through the release command.

If the publish step fails after the check step, fix the cause in a pull request, then delete the tag and push it again on the new commit:

```sh
git push origin :refs/tags/0.2.0
git tag -f 0.2.0 <new-commit-on-main>
git push origin 0.2.0
```

npm does not accept a version twice. When the publish step itself succeeded, release the fix as the next version.

## Dependabot

| Ecosystem      | Schedule | Groups                                                                 |
| -------------- | -------- | ---------------------------------------------------------------------- |
| npm            | weekly   | minor and patch versions in one pull request; each major version alone |
| GitHub Actions | monthly  | one pull request for each action                                       |

Dependabot proposes no new major version of two packages:

- `n8n-workflow` has the types of the n8n release that the node supports. Raise it together with the tested n8n version in the README.
- `typescript`: the lint of `@n8n/node-cli` runs on typescript-eslint, which supports TypeScript below 6.1.

Each update is a normal pull request, and CI runs on it. Before you merge, read the release notes of the update. For a new major version of `n8n-workflow` or `@n8n/node-cli`, also test the nodes in n8n (`npm run dev`).

## Pinned versions

- `package.json` has exact versions without `^` or `~`. `npm ci` installs the versions from `package-lock.json`. Dependabot raises both together.
- Each action has the full commit SHA, with the version as a comment: `actions/checkout@3d3c42e… # v7.0.1`. The owner of an action can move a tag such as `v7` to other code; a SHA always points to the same code. Dependabot updates the SHA and the comment.

When you add an action, pin it the same way. You find the SHA of a release on the tags page of the action, or with `git ls-remote --tags https://github.com/<owner>/<action>`.

## When a check fails

| Message                                          | Cause and fix                                                                                                     |
| ------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------- |
| `Tag … does not match version … in package.json` | The tag and `version` differ. Delete the tag and tag the correct version.                                         |
| `Tag … points to a commit that is not on main`   | The tag is on a branch. Merge first, then tag the commit on `main`.                                               |
| `Run \`npm run release\` to publish the package` | Someone ran `npm publish` directly. Push a tag instead.                                                           |
| `ENEEDAUTH` or `E404` during the publish         | No `NPM_TOKEN` and no trusted publisher, or the publisher has a different repository or file name.                |
| Error only in "Scan like n8n"                    | An `eslint-disable` comment hides the error from `npm run lint`, or a rule of the scan is stricter. Fix the code. |
