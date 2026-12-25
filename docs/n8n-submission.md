# Submit to n8n

Two submissions: the package as a verified community node, and the example workflow as a template. Both go through the n8n Creator Portal and need a creator account. Only the maintainer submits.

## Verified community node

Rules: [Submit community nodes](https://docs.n8n.io/integrations/creating-nodes/deploy/submit-community-nodes/) and [verification guidelines](https://docs.n8n.io/connect/create-nodes/build-your-node/reference/verification-guidelines).

| Requirement                                                        | State in this repository                                        |
| ------------------------------------------------------------------ | --------------------------------------------------------------- |
| Package name starts with `n8n-nodes-`                              | `n8n-nodes-polarion`                                            |
| Keyword `n8n-community-node-package`                               | In `package.json`                                               |
| Nodes and credentials in the `n8n` attribute of `package.json`     | Yes                                                             |
| No run-time dependencies                                           | CI checks that `package.json` has no `dependencies`             |
| No access to environment variables or files                        | The nodes use only node parameters, credentials and binary data |
| Linter and package scan pass                                       | `pnpm run lint` in the gate; CI runs the n8n package scan       |
| Published from GitHub Actions with provenance                      | `.github/workflows/publish.yml` with npm trusted publishing     |
| `@n8n/node-cli` 0.23.0 or later                                    | 1.7.0                                                           |
| MIT licence, npm repository URL is the public GitHub repository    | Yes                                                             |
| README in English with usage, authentication and example workflows | README sections Credentials, Operations and Example workflows   |
| One service per package; a trigger for the same service is allowed | Polarion node and Polarion Trigger                              |

Steps:

1. Publish the version from a version tag (see [github-actions.md](github-actions.md#release-a-version)).
2. Check that npm shows the provenance statement of the version.
3. Sign in at <https://creators.n8n.io/nodes>, select **Submit node package**, enter the npm URL <https://www.npmjs.com/package/n8n-nodes-polarion> and confirm that you are the author.
4. Leave "I am an official representative of this integration" unchecked: the package is not from Siemens.
5. The portal sends a one-time token to the author email in `package.json` to confirm ownership. Enter the token in the portal.
6. After the automated review, the manual review waits for a demo video. Record one uncut video of 5 minutes or less on a test server and upload it in the portal. The video shows:
   - the install of the submitted version from npm in **Settings > Community nodes**,
   - a new workflow with the Polarion node,
   - a new Polarion credential with a passing connection test,
   - common operations, for example Work Item Create, Update and Get Many,
   - an AI Agent that uses the Polarion node as a tool for one example action.
7. The review can take up to four weeks. n8n sends the result by email.

## Workflow template

Rules: [Create templates](https://docs.n8n.io/contribute/create-templates) and [submission guidelines](https://docs.n8n.io/contribute/create-templates/submission-guidelines).

The template is [examples/ai-triage-failed-tests-to-github-and-slack.json](../examples/ai-triage-failed-tests-to-github-and-slack.json). It has:

- an overview sticky note with How it works, Setup and Customization,
- a section note for each group of nodes,
- the package name, the tested version and a link to the package,
- placeholders (`MyProject`, `my-org`, `my-repo`, `#qa`) and no credentials, IDs or pinned data.

Steps:

1. Publish the package version that the note names.
2. Import the JSON into a fresh n8n workflow. Follow the setup note with a test Polarion server, a test repository and a test Slack channel. Run the whole workflow once with a failed test run and check these cases:
   - A product bug opens an issue and links it to the test case.
   - A second test case with the same cause adds a comment to this issue.
   - A test problem opens no issue. Slack shows the analysis.
   - A test case with an open issue gets a comment there, also in a later test run, when the agent finds a product bug again.
   - A wrong GitHub credential shows as manual triage in Slack.

   Then run the workflow again and check that it reports nothing twice.

3. Take a screenshot of the workflow. The guidelines ask for an image of a workflow with community nodes; the form has no field for it, so keep it for the review.
4. Sign in at <https://creators.n8n.io/login>, select **Share new template**, upload the JSON, keep the pricing **Free** and agree to the terms. n8n runs an AI check, then a human review. The portal writes the title and description.
5. The node is verified. n8n Cloud can install it, but the template works there only when n8n Cloud can reach Polarion.
