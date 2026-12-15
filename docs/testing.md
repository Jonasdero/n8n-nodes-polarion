# Testing

This page tells which tests exist, what they prove, and how to run them. The commands are also in the [README](../README.md#development).

## Test layers

| Layer       | Files                                                      | Needs                      | Proves                                                                                             |
| ----------- | ---------------------------------------------------------- | -------------------------- | -------------------------------------------------------------------------------------------------- |
| Unit        | `test/generic-functions.test.mjs`, `test/trigger.test.mjs` | the build                  | API address, IDs, simplified output, paging, messages, poll window, each change emitted once       |
| Contract    | `test/contract.test.mjs`                                   | the build                  | each request of both nodes has a path, method and query parameters that the Polarion API describes |
| Integration | `test/integration/polarion.test.mjs`                       | the build, a test Polarion | the operations, the trigger and the lists that the editor loads work on a real server              |
| Manual      | none                                                       | n8n                        | the editor shows and runs the node as expected                                                     |

The unit and contract tests import the nodes from `dist/`. Build first:

```sh
npm run build && npm test
```

What the tests do not prove:

- The contract test checks paths, methods and query parameter names against `test/fixtures/openapi.json`. It does not check request bodies or responses.
- The fixture comes from Polarion 2612. The nodes also support older releases. A passing contract test does not prove that an older release has an endpoint. The README lists which release needs which operation.
- The unit and contract tests run without n8n. They do not prove what the editor shows.

## When a change needs a test

- A new operation or a new request: add it to `test/contract.test.mjs`. If the fixture does not have the endpoint, update the fixture first ([test/fixtures/README.md](../test/fixtures/README.md)).
- A bug fix: add a test that fails without the fix.
- A parameter that changes its type: test the old and the new value shape ([.agents/versioning.md](../.agents/versioning.md#in-this-repository)).
- A change of the trigger: extend `test/trigger.test.mjs`.
- An operation that needs a newer Polarion release: name the release in the section "Polarion versions" of the README.

## Integration test

The integration test changes data on the server. Use a test server and a test project only. Never use a server with production data. An agent runs it only on request of the maintainer.

The test does these things on the server:

- It creates, changes, links and deletes work items, adds comments, and runs workflow actions on them. When a test fails in the middle, a work item can stay. Delete it by hand.
- It creates documents named `n8n-test-<time>`. The REST API cannot delete documents, so they stay. Delete them in Polarion.

Create a personal access token for a test user. The user needs read and write access to the test project only.

| Variable                 | Required | Value                                                                                                                                                                      |
| ------------------------ | -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POLARION_URL`           | yes      | address of the test server, for example `http://localhost:8080`                                                                                                            |
| `POLARION_TOKEN`         | yes      | personal access token of the test user                                                                                                                                     |
| `POLARION_PROJECT`       | yes      | ID of the test project                                                                                                                                                     |
| `POLARION_VERSION`       | no       | release of the test server, for example `2304`. Default `2612`. Set it when the server has another release: it decides which document operations the test expects to work. |
| `POLARION_TYPE`          | no       | work item type to create. Default `task`.                                                                                                                                  |
| `POLARION_LINK_TARGET`   | no       | ID of an existing work item to link to. Without it, the first test links only work items that it creates.                                                                  |
| `POLARION_DOCUMENT_TYPE` | no       | document type. Default: the first type of the project.                                                                                                                     |

Without the three required variables, the test skips.

Give the token through the environment of your shell or a secret store. Do not write it into a file in the repository, a script or a log. Use HTTPS for a test server that is not on your computer. The first command reads the token at a prompt, so that it stays out of the shell history:

```sh
read -rs POLARION_TOKEN && export POLARION_TOKEN
npm run build
POLARION_URL=http://localhost:8080 POLARION_PROJECT=MyProject \
  POLARION_VERSION=2612 npm run test:integration
```

## Check in n8n

Check a change in a real n8n when it changes what the editor shows or how a user runs the node. Examples: a new field, a changed field type, a list that loads from Polarion, a new message.

```sh
npm run dev
```

This starts n8n on `http://localhost:5678` with the node. It needs Docker or Podman. Use a credential for a test server. Then:

1. Open a workflow that you saved before the change, if the change touches existing fields. Check that it still runs.
2. Add the node, fill in the changed fields, and run it.
3. Check the output and the messages.

In the pull request, say what you checked in n8n, or say that you did not check it.
