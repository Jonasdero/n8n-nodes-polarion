# n8n-nodes-polarion

This is an n8n community node. It lets you use [Siemens Polarion ALM](https://polarion.plm.automation.siemens.com/) in your n8n workflows.

Polarion is an application lifecycle management system for requirements, tests, defects and documents. The nodes use the Polarion REST API.

[n8n](https://n8n.io/) is a [fair-code licensed](https://docs.n8n.io/sustainable-use-license/) workflow automation platform.

[Installation](#installation) · [Operations](#operations) · [Credentials](#credentials) · [Compatibility](#compatibility) · [Usage](#usage) · [Troubleshooting](#troubleshooting) · [Development](#development) · [Resources](#resources) · [Version history](#version-history)

## Installation

Follow the [installation guide](https://docs.n8n.io/integrations/community-nodes/installation/) in the n8n community nodes documentation. The package name is `n8n-nodes-polarion`.

n8n must reach Polarion over the network. n8n Cloud cannot reach a Polarion in a company network. In that case, run n8n in the same network.

## Operations

**Polarion** (action node)

| Resource         | Operations                                             |
| ---------------- | ------------------------------------------------------ |
| Project          | Get, Get Many                                          |
| Work Item        | Get, Get Many (Polarion query), Create, Update, Delete |
| Comment          | Create (on a work item)                                |
| Linked Work Item | Create (a link from one work item to another)          |
| Document         | Get                                                    |

Delete removes the work item from Polarion for good. It returns `{"deleted": true, "id": "<project>/<work item>"}`.

The node is usable as a tool of the n8n AI Agent node.

For an endpoint without an operation here, for example test runs, plans or attachments, use the **HTTP Request** node with the **Polarion API** credential. Give the full address, for example `GET https://polarion.example.com/polarion/rest/v1/projects/MyProject/testruns`. The [REST API reference](#resources) lists all endpoints.

**Polarion Trigger**

Starts the workflow when a work item in a project is created or changed. Optional: only work items that match a Polarion query, for example `type:defect AND severity:critical`. See [Trigger limits](#trigger-limits).

## Credentials

1. Make sure that the REST API and personal access tokens are enabled in Polarion. In `polarion.properties`, the administrator sets:

   ```properties
   com.siemens.polarion.rest.enabled=true
   com.siemens.polarion.security.restApiToken.enabled=true
   ```

2. In Polarion, open **My Account → Personal Access Token** and create a token. The node can do what the Polarion user of the token can do. Use a user with only the permissions your workflow needs.
3. In n8n, create a **Polarion API** credential:
   - **Polarion URL**: for example `https://polarion.example.com/polarion`. The node also accepts the address without `/polarion` or with `/polarion/rest/v1`.
   - **Personal Access Token**: the token from step 2.

The credential test reads one project.

### TLS certificates

Polarion in a company network often has a certificate of an internal certificate authority. Add the certificate of the authority to n8n with the environment variable `NODE_EXTRA_CA_CERTS=/path/to/ca.pem`. **Ignore SSL Issues (Insecure)** in the credential also works, but then n8n does not check that it talks to your Polarion. Use it for tests only.

## Compatibility

Tested with n8n 2.50.

| Polarion          | Status                                                                           |
| ----------------- | -------------------------------------------------------------------------------- |
| 2304              | Tested                                                                           |
| 2310 to 2504      | Not tested. Probably compatible: between tested releases.                        |
| 2506              | Tested                                                                           |
| 2510 to 2606      | Not tested. Probably compatible: between tested releases.                        |
| 2612              | Tested                                                                           |
| 22 R2 and earlier | Not supported. The REST API of 22 R2 has no paging and cannot delete work items. |

## Usage

### Project and work item IDs

Select the project from the list, or give its ID. Work item IDs work with or without the project: `WI-123` or `MyProject/WI-123`. A work item ID with another project fails, so a node never changes a work item in a project you did not select. IDs are case-sensitive.

### Output

Get, Get Many, Update and Document Get have the option **Output**:

- **Simplified** (default): a flat object with the basic fields of Polarion.
- **Raw**: the JSON:API resource as Polarion sends it, with all fields.
- **Selected Fields**: only the fields you name, for example `title,status,assignee`.

The simplified object has these keys:

| Key                | Value                                                                                                                   |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------- |
| `id`               | the full ID, for example `MyProject/WI-123`                                                                             |
| each attribute     | as Polarion sends it, for example `title`, `status`, `updated`, `description`                                           |
| `attribute_<name>` | an attribute named `id` or `relationships` whose value differs from the key above, for example `attribute_id: "WI-123"` |
| `relationships`    | for each relationship, the ID of the related resource, or a list of IDs                                                 |

Create, Comment Create and Linked Work Item Create return the resource that Polarion sends back: its type and full ID.

### Custom fields

Create and Update have fields for type, title, description, status, priority, severity and assignees. Set any other attribute, also a custom field, in **Custom Attributes (JSON)**:

```json
{ "dueDate": "2026-12-31", "customerReference": "T-4711" }
```

Set any other relationship in **Relationships (JSON)**, in the form of the REST API:

```json
{ "categories": { "data": [{ "type": "categories", "id": "MyProject/safety" }] } }
```

A key in a field and in the JSON at the same time stops the node. Required fields and allowed values, such as the IDs of statuses, come from the configuration of the Polarion project.

### Trigger limits

The trigger polls. It is best effort:

- The first poll after you publish the workflow only sets the start time. Changes from before do not start the workflow.
- Each poll reads all work items with an **Updated** date since the last poll. **Options → Overlap (Minutes)** (default 5) also reads the minutes before, for changes that Polarion indexed late. The trigger remembers what it emitted and emits each change once.
- Polarion indexes changes with a short delay. A change can start the workflow one poll later.
- A work item changed several times between two polls starts the workflow once, with its latest state.
- Deleted work items do not start the workflow.
- The trigger remembers up to 10,000 changes. When more work items change within the overlap, for example in a bulk change, some of them can start the workflow more than once.
- Polarion sends the list in pages. When a work item stops matching your query while the trigger reads the pages, another matching work item can move to a page the trigger has already read. The trigger then misses that change.
- The clocks of n8n and Polarion must be correct. A difference larger than the overlap can lose changes.
- **Fetch Test Event** in the editor returns up to five recently changed work items.

### Example workflows

- **Ticket to requirement:** a trigger of a ticket system or a form → Polarion **Work Item → Create** with type, title and description, and the ticket number in **Custom Attributes (JSON)** → **Comment → Create** with the address of the ticket.
- **Weekly report:** **Schedule Trigger** → Polarion **Work Item → Get Many** with the query `type:defect AND NOT status:closed` and **Output → Selected Fields** `title,status,severity` → a spreadsheet or an email.
- **AI agent:** an **AI Agent** node with Polarion as a tool. The agent searches work items with Polarion queries and reads requirements. Give the agent only the operations it needs, and a token of a user that may only read.
- **Notification:** **Polarion Trigger** with the query `type:defect AND severity:blocker` → a chat message.

## Troubleshooting

| Message                                                   | Cause and fix                                                                                                                                                                                                                                                                            |
| --------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Polarion rejected the request without a reason (HTTP 400) | Polarion does not accept the host name in the Polarion URL. Use the address in `base.url` of `polarion.properties`, or ask the administrator to add the host name to `TomcatService.request.safeListedHosts`. This happens, for example, when n8n in Docker uses `host.docker.internal`. |
| Polarion did not accept the personal access token         | The token is expired, revoked or wrong, or the server does not allow tokens.                                                                                                                                                                                                             |
| The user of the token may not do this in Polarion         | The Polarion user of the token has no permission for this action in the project.                                                                                                                                                                                                         |
| Polarion found nothing at this address                    | A project, space, document or work item ID is wrong. IDs are case-sensitive. When every request fails like this, check the Polarion URL and that the REST API is enabled.                                                                                                                |
| Polarion sent a web page instead of an API response       | A proxy or a single sign-on page answers instead of Polarion, or the REST API is not enabled.                                                                                                                                                                                            |
| Polarion could not be reached                             | n8n cannot connect to Polarion: wrong address, firewall, or a TLS certificate that n8n does not trust (see [TLS certificates](#tls-certificates)).                                                                                                                                       |

Other messages come from Polarion, for example a missing required field or an unknown status.

Get Many reads the list page by page. Work items that change during the read can show twice or be missing. Use a query that does not depend on fields that change during the run.

The node retries reads and updates twice when Polarion is busy (HTTP 429, 502, 503, 504) or the connection fails. It never retries Create and Delete, because Polarion may already have done the work.

## Development

Needs Node.js 24.

```sh
npm ci --ignore-scripts
npm run lint
npm run build && npm test
npm run dev   # starts n8n on http://localhost:5678 with this node
```

The tests run without n8n and without Polarion. `test/contract.test.mjs` checks each request of the nodes against the API description of Polarion in `test/fixtures/openapi.json`.

The integration test creates, changes and deletes one work item on a real Polarion. Use a test server only:

```sh
POLARION_URL=http://localhost:8080 POLARION_TOKEN=... POLARION_PROJECT=MyProject \
  npm run build && npm run test:integration
```

The nodes are programmatic, with declarative parameters. The JSON:API request bodies, the composite work item IDs, the retry rules, paging with a stop condition for the trigger, and the failure messages need code.

[GitHub Actions](docs/github-actions.md) explains the checks of each pull request, how to release a version and how npm publishing is set up.

## Resources

- [n8n community nodes documentation](https://docs.n8n.io/integrations/#community-nodes)
- [Polarion REST API reference](https://developer.siemens.com/polarion/rest-api-spec.html)
- [Polarion developer portal](https://developer.siemens.com/polarion/overview.html)

## Version history

See [CHANGELOG.md](CHANGELOG.md).
