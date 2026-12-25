# n8n community node

## Way of working

This section applies to people and to AI coding agents. It has priority over
the general n8n text below. The commands in this section and in `docs/` are
exact: run them as written, and replace each value in angle brackets, such
as `<merge-commit-sha>`.

### Setup and gate

- Use Node.js 24 and the pnpm version from `packageManager` in
  `package.json` (`corepack enable`).
- Run these commands before you open or update a pull request. All must pass:
  ```sh
  pnpm install --frozen-lockfile --ignore-scripts
  pnpm run lint
  pnpm run build && pnpm test
  pnpm exec prettier --check .
  ```
- Your checkout has local files that git excludes but Prettier checks? Run
  `git ls-files -co --exclude-standard -z | xargs -0 pnpm exec prettier --check --ignore-unknown`
  instead of `pnpm exec prettier --check .`.
- CI also runs `npm audit signatures`, checks that `package.json` has no
  runtime `dependencies`, and runs the n8n package scan. See [docs/github-actions.md](docs/github-actions.md).
- Change the TypeScript sources. Never edit `dist/`.
- Do not discard changes that you did not make. Do not rewrite pushed
  history or force-push without a request of the maintainer.
- Keep the existing structure of the nodes. Change only what the task needs.
  Do not guess API behaviour that the Polarion REST API description does not
  show.

### Rules

- **Dependencies:** do not add a package unless the maintainer agrees. Use
  exact versions in `devDependencies`. Install with the lockfile and
  `--ignore-scripts`. Pin each GitHub Action to a full commit SHA.
- **Secrets:** never put a token, password or credential into the repository,
  a log, a test, a message of the node, an issue or a prompt. Environment
  variables give the integration test its token.
- **Test data:** use test servers, test projects and invented data only.
  Never run a test against production data.
- **Sources:** for the behaviour of Polarion and n8n, use only the public
  Polarion documentation of Siemens, the public Polarion REST API
  description, the public n8n documentation and tests on a test server.
  Name no employer, customer or private system in the repository, a commit,
  a pull request, a screenshot or an exported workflow.
- **Personal data:** put no personal data into the repository, a commit, a
  pull request or a text on npm. Examples: email addresses, home paths such
  as `/Users/<name>`, real names of other people. Commit with your GitHub
  no-reply email address (`git config user.email`). One exception: the
  author email in `package.json`. The n8n Creator Portal sends its ownership
  token to that address, so it must receive mail. Change it only on request
  of the maintainer.
- **Tests:** a change of behaviour or a bug fix comes with a test. Details:
  [docs/testing.md](docs/testing.md).
- **Node rules:** see the sections "In this repository" in
  `.agents/nodes-programmatic.md`, `.agents/properties.md` and
  `.agents/versioning.md`.
- **Commits and pull requests:** use
  [Conventional Commits](https://www.conventionalcommits.org/). Each change
  goes through a pull request to `main`. Never push to `main`. Do not add
  lines that name an AI tool, a model or a reviewer to commits or pull
  requests.
- **Branches and releases:** trunk-based. Each change goes in a pull request
  to `main`; there is no `dev` branch. Only a version tag makes a new npm
  version. A release collects several changes: a version bump with a
  `CHANGELOG.md` section in a pull request, then a tag on the merge commit.
  Never publish from a computer.
  Details: [docs/github-actions.md](docs/github-actions.md#release-a-version).

### Actions only on request of the maintainer

You can commit to a branch, push the branch and open a pull request. These
actions need a request of the maintainer:

- Merge a pull request.
- Push, move or delete a version tag. A pushed version tag starts the
  publish workflow.
- Run the integration test. It changes data on the Polarion server.
- Publish to npm.
- Change repository settings, npm settings or secrets.

### Report

- Name each check that ran, its result, and each check that did not run.
- The automated tests run without n8n. They do not prove the behaviour in
  the n8n editor. Say whether you checked the change in a real n8n, and
  which n8n version ([docs/testing.md](docs/testing.md#check-in-n8n)).

## Overview

This is a project containing code for an n8n community node. n8n is a workflow
automation platform where users build workflows with nodes, which are the
building block of a workflow. Nodes can perform a range of actions, such as
starting a workflow (called a "trigger node"), fetching and sending data, or
processing and manipulating it. Besides that there are credentials - entities
that store sensitive information on how to connect to external services and
APIs. A node can require some credentials to be used. Community nodes are a way
for anyone to create such nodes and add them to be used in n8n. All community
nodes are named in a format: `n8n-nodes-<n>` or `@org/n8n-nodes-<n>`.
Community nodes can also be submitted for approval to be used on n8n Cloud
version. In that case there are rules that the node needs to follow in order to
be approved

## Important notes

- Follow the **rules and guidelines in this document and the linked docs
  below** over any code examples.
- All code blocks in these docs are **illustrative and incomplete**.
  They **MUST NOT** be copied verbatim or assumed to be the final desired code.
- Replace example names like `Example`, `Wordpress`, `wordpressApi`, etc.
  with names that match the **actual service / node** you are building.
- When in doubt, **generalize from the patterns**, don't replicate the exact
  structure, fields, or values from the examples.
- Produce the **full implementation** needed for the current project
  (nodes, credentials, tests, etc.), not just fragments similar to examples.
- If an example omits parts (e.g. types, operations, properties), **infer and
  implement the missing parts** based on the real requirements / API docs.
- Never output `Wordpress`-specific code unless the project is actually about
  WordPress.
- For action and trigger node categories in a codex file or inline codex,
  follow `.agents/nodes.md` and check the supported community categories.

## Project structure

There are two main folders in this project:

- `nodes` contains all of the nodes in a package (there can be more than 1).
  The code for each node usually lives in its own folder
- `credentials` contains all of the credentials in a package. Usually it's just
  a single file for every credential

So it looks something like this:

```text
.
├── nodes/
│   └── Example/
│       ├── Example.node.ts
│       └── ...
├── credentials/
│   └── Example.credentials.ts
├── package.json
└── ...
```

It's important to note that `package.json` has a special field `n8n` that have
information about nodes and credentials in a package:

```json
{
	"name": "n8n-nodes-example",
	"version": "1.0.0",
	"n8n": {
		"n8nNodesApiVersion": 1,
		"strict": true,
		"credentials": ["dist/credentials/Example.credentials.js"],
		"nodes": ["dist/nodes/Example/Example.node.js"]
	}
}
```

`nodes` and `credentials` keys contain paths to transpiled JS files in a `dist`
folder for the nodes and credentials respectively. If you add/remove/rename
nodes and/or credentials, you need to make sure to update `n8n.nodes` and
`n8n.credentials` keys in `package.json` accordingly. Initial files in the
project _may_ contain example nodes and/or credentials that need to be
**removed or renamed** once you start making an actual node.

## Key guidelines

- Use the `n8n-node` CLI tool **whenever possible** for building, dev mode,
  linting, etc.
- **Always** address any lint/typecheck errors/warnings, unless there is a
  **very specific reason** to ignore/disable it
- Make sure to use **proper types whenever possible**
- If you are updating the npm package version, make sure to **update
  CHANGELOG.md** in the root of the repository
- Read `.agents/workflow.md` for more info

## Context-specific docs

Load these before working on the relevant area:

| Working on...                                       | Read first                                     |
| --------------------------------------------------- | ---------------------------------------------- |
| Any node file in `nodes/`                           | `.agents/nodes.md` and `.agents/properties.md` |
| A declarative-style node                            | above + `.agents/nodes-declarative.md`         |
| A programmatic-style node                           | above + `.agents/nodes-programmatic.md`        |
| Files in `credentials/`                             | `.agents/credentials.md`                       |
| Adding a new version to a node                      | `.agents/versioning.md`                        |
| Changing an existing parameter, operation or output | `.agents/versioning.md`                        |
| Starting a new task or planning                     | `.agents/workflow.md`                          |
| Tests and test setup                                | `docs/testing.md`                              |
| CI, release and npm publishing                      | `docs/github-actions.md`                       |

## Additional resources

If you need any extra information, here are links to n8n's official docs
regarding building community nodes:

- https://docs.n8n.io/integrations/community-nodes/build-community-nodes/
- https://docs.n8n.io/integrations/creating-nodes/overview/
- https://docs.n8n.io/integrations/creating-nodes/build/reference/
- https://docs.n8n.io/integrations/creating-nodes/build/reference/ux-guidelines/
