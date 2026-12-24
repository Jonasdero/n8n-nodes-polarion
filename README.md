# n8n-nodes-polarion

This is the n8n community node for [Siemens Polarion ALM](https://polarion.plm.automation.siemens.com/). It adds two nodes to [n8n](https://n8n.io/): the **Polarion** node reads, creates, updates and deletes work items, comments, links, documents, test runs, approvals, test steps and plans through the Polarion REST API, and the **Polarion Trigger** node starts a workflow when a work item or a test run changes. The Polarion node also works as a tool of the n8n AI Agent node.

Polarion is an application lifecycle management system for requirements, tests, defects and documents. n8n is a [fair-code licensed](https://docs.n8n.io/sustainable-use-license/) workflow automation platform.

**Demo video (2.5 minutes):** install from npm, a credential with a connection test, Work Item Create, Update and Get Many, and an AI Agent that uses the Polarion node as a tool. Select the image to play the video.

[![The AI Agent gets a work item with the Polarion tool](https://raw.githubusercontent.com/Jonasdero/n8n-nodes-polarion/main/docs/media/demo.jpg)](https://github.com/Jonasdero/n8n-nodes-polarion/blob/main/docs/media/demo.mp4)

[Installation](#installation) · [Credentials](#credentials) · [Quick start](#quick-start) · [Operations](#operations) · [Compatibility](#compatibility) · [Usage](#usage) · [Troubleshooting](#troubleshooting) · [Development](#development) · [Resources](#resources) · [Version history](#version-history)

## Installation

The npm package is `n8n-nodes-polarion`.

In a self-hosted n8n, install it in the editor:

1. Open **Settings → Community Nodes**.
2. Select **Install**.
3. Enter `n8n-nodes-polarion`.
4. Select the checkbox that accepts the risk of community nodes, then select **Install**.

The **Polarion** and **Polarion Trigger** nodes then show in the nodes panel. To install from a shell instead, run `npm install n8n-nodes-polarion` in the `~/.n8n/nodes` folder of your n8n and restart n8n. The [installation guide](https://docs.n8n.io/integrations/community-nodes/installation/) of n8n has the details, also for n8n Cloud, which installs only verified community nodes.

n8n must reach Polarion over the network. n8n Cloud cannot reach a Polarion in a company network. In that case, run n8n in the same network.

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
   - **Ignore SSL Issues (Insecure)**: leave it off. See [TLS certificates](#tls-certificates).
4. Save. n8n runs the credential test, which reads one project. In each **Polarion** or **Polarion Trigger** node, select this credential.

### TLS certificates

Polarion in a company network often has a certificate of an internal certificate authority. Add the certificate of the authority to n8n with the environment variable `NODE_EXTRA_CA_CERTS=/path/to/ca.pem`. **Ignore SSL Issues (Insecure)** in the credential also works, but then n8n does not check that it talks to your Polarion. Use it for tests only.

## Quick start

1. Add a **Polarion** node to a workflow and select the credential.
2. Set **Resource** to **Work Item** and **Operation** to **Get Many**.
3. Select your project in **Project**. The list loads the projects that the token can read.
4. Type a query, for example `type:defect AND status:open`, into **Query**.
5. Run the node. Each work item is one output item with `id`, `title`, `status` and the other fields of Polarion.

To start a workflow when a work item changes, use the **Polarion Trigger** node with the same project and query.

## Operations

**Polarion** (action node)

| Resource         | Operations                                                                                               |
| ---------------- | -------------------------------------------------------------------------------------------------------- |
| Project          | Get, Get Many                                                                                            |
| Work Item        | Get, Get Many (Polarion query), Create (also in a document), Update (fields and workflow action), Delete |
| Approval         | Add Approver, Get Many, Set Decision (approve or disapprove), Remove Approver                            |
| Attachment       | Get, Get Many, Download, Upload, Delete (of a work item or a test run)                                   |
| Comment          | Create (also as reply), Get Many, Update (resolve or reopen) (of a work item or a test run)              |
| Hyperlink        | Add, Get Many, Remove                                                                                    |
| Linked Work Item | Create (also as suspect), Get Many (from or to the work item), Delete                                    |
| Plan             | Get, Get Many, Create (also from a template), Update, Delete, Add Work Items, Remove Work Items          |
| User             | Get, Get Many                                                                                            |
| Document         | Get, Get Many, Create, Update, Import From Word                                                          |
| Document Part    | Get, Get Many, Create (heading, text, work item), Move, Delete                                           |
| Test Run         | Get, Get Many, Create (also from a template), Update, Delete, Import xUnit Results                       |
| Test Record      | Add Result, Get Many, Update                                                                             |
| Test Step        | Add, Get Many, Update, Delete                                                                            |

Delete removes the work item from Polarion for good. It returns `{"deleted": true, "id": "<project>/<work item>"}`.

The node is usable as a tool of the n8n AI Agent node. [docs/usage.md](docs/usage.md) lists every field of each operation with its name, type and default.

The editor loads choices from Polarion: projects, work items, users, spaces, documents, parts, test runs and plans as lists with search, and work item types, statuses, priorities, severities, assignees, link roles, workflow actions, comments, attachments, document types, document statuses, test run templates, test run statuses, test results, plan templates and hyperlink roles as dropdowns. **Custom Fields** of Work Item Create and Update lists the fields of the work item type with their type and choices. Each list also accepts an ID or an expression. The work item list finds work items whose ID or title starts with the words you type.

For an endpoint without an operation here, for example work records, use the **HTTP Request** node with the **Polarion API** credential. Give the full address, for example `GET https://polarion.example.com/polarion/rest/v1/projects/MyProject/workitems/WI-1/workrecords`. The [REST API reference](#resources) lists all endpoints.

**Polarion Trigger**

Starts the workflow when a work item, a test run or a document in a project is created or changed. Test runs need Polarion 2310 or later, documents 2512 or later. See [Trigger limits](#trigger-limits).

| Field                            | Description                                                                                                                                                                                            |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Project                          | The Polarion project to watch.                                                                                                                                                                         |
| Watch                            | **Work Items**, **Test Runs** or **Documents**.                                                                                                                                                        |
| Simplify                         | On by default: a flat object. Off: the JSON:API resource.                                                                                                                                              |
| Query (option)                   | Only items that match a Polarion query, for example `type:defect AND severity:critical` for work items or `status:failed` for test runs. Empty: all items.                                             |
| Only When Field Changes (option) | Only when one field changes, for example **Field ID** `status` and **Changed To** `done`. The field can be a standard or a custom field. The output has `change.field`, `change.from` and `change.to`. |
| Overlap (Minutes)                | Default 5. Each poll also reads this many minutes before the last poll.                                                                                                                                |

The poll interval is the **Poll Times** setting of the trigger node in n8n.

## Compatibility

Tested with n8n 2.50. The package is built against `n8n-workflow` 2.50.11 and uses n8n nodes API version 1. The tests used the first version of each Polarion release. The document operations and attachments were tested with Polarion 2304 and 2612. Test runs, test records, custom fields, approvals, test steps, plans, hyperlinks and the trigger for test runs were tested with Polarion 2612. Updates of a release, such as 2512.2610, were not tested separately.

| Polarion                                       | Status                                                                           |
| ---------------------------------------------- | -------------------------------------------------------------------------------- |
| 2304, 2310, 2404, 2410, 2506, 2512, 2606, 2612 | Tested                                                                           |
| 22 R2 and earlier                              | Not supported. The REST API of 22 R2 has no paging and cannot delete work items. |

## Usage

### Project and work item IDs

Select the project from the list, or give its ID. Work item IDs work with or without the project: `WI-123` or `MyProject/WI-123`. A work item ID with another project fails, so a node never changes a work item in a project you did not select. In the same way, a full part ID such as `MyProject/_default/Specification/workitem_WI-12` must belong to the selected document. Three fields also take work items of another project: the target of Linked Work Item Create, the test case of a test record, and the work items of a plan. IDs are case-sensitive.

### Polarion versions

Some operations need a newer Polarion. The node says so when Polarion does not know the operation.

| Operation                                              | Polarion      |
| ------------------------------------------------------ | ------------- |
| The list of workflow actions                           | 2310 or later |
| Work Item Get Many with the option Revision            | 2404 or later |
| Test Run and Test Record                               | 2310 or later |
| Approval, Test Step and Plan                           | 2310 or later |
| Attachment and Comment of a test run                   | 2310 or later |
| Linked Work Item Get Many, direction To This Work Item | 2512 or later |
| The list of Custom Fields                              | 2512 or later |

### Queries

Work Item Get Many, User Get Many and the trigger take a Polarion query in Lucene syntax, as in the search field of Polarion.

| Goal                                     | Query                                |
| ---------------------------------------- | ------------------------------------ |
| Work items of a type and status          | `type:requirement AND status:open`   |
| A word in the title (not case-sensitive) | `title:brake*`                       |
| IDs that start with a prefix             | `id:WI-12*` (IDs are case-sensitive) |
| Changed since a date                     | `updated:[20260101 TO *]`            |
| Not resolved                             | `NOT HAS_VALUE:resolution`           |
| Text in any field                        | `brake pedal`                        |

Sort Get Many with the option **Sort**, for example `-updated` for the latest change first or `id` for ascending IDs.

### Use with an AI agent

The node is usable as a tool of the AI Agent node. Set **Output** to **Simplified (Plain Text)**: the agent then reads all fields, and texts such as the description arrive without HTML. Put a query example from the table above into the tool description, and let the agent fill **Query** with `$fromAI()`.

### Custom fields

**Custom Fields** of Work Item Create and Update lists the fields of the work item type: Polarion's own fields such as Due Date and the custom fields of the project. Add the fields you want to set. Numbers, dates, yes/no fields and choice lists get their own input; the node converts each value to the form Polarion expects and stops at a value that does not fit, such as `yes` for a yes/no field or `4.5` for a whole number. Update reads the type from the work item. An empty value leaves the field as it is; to clear a field, set it to `null` in **Custom Attributes (JSON)**.

The list needs Polarion 2512 or later. It leaves out fields with several values, structures and relationships. Set those in **Custom Attributes (JSON)** or **Relationships (JSON)**. A field that is set in two places fails.

### Attachments

**Upload** attaches the file of an input binary field to a work item. The file name of the binary field is used unless you set **File Name**. **Download** puts the file of an attachment into an output binary field. Polarion 2512 and later on a server whose Java does not use UTF-8 for file names refuses names with characters such as ä (HTTP 500 "Malformed input" in the server log): set an ASCII **File Name**, or set the server locale to UTF-8. Attachment IDs look like `1-notes.txt`; the full ID `MyProject/WI-1/1-notes.txt` works too.

### Test runs

**Test Run → Create** makes a test run, optionally from a template of the project such as an xUnit template. **Import xUnit Results** reads a JUnit or xUnit XML file from an input binary field into a test run and waits until Polarion has finished (default up to 10 minutes). Polarion creates a test case for each test of the file that it does not know yet. Depending on the settings of the test run, it also creates a defect for each failed test.

**Test Record → Add Result** records the result of a test case work item in a test run: passed, failed or blocked, with comment and duration. **Update** changes a recorded result. A test case that ran more than once in the same test run has one record per run; **Iteration** 0 is the first. Test run IDs can contain spaces. A test run type can require an e-signature for each result; Polarion then refuses results through the REST API.

### Approvals, test steps, plans and hyperlinks

These operations need Polarion 2310 or later, except Hyperlink. The REST API of Polarion 2304 also has the hyperlinks of a work item, but Hyperlink was tested with Polarion 2612 only.

**Approval → Add Approver** asks a user to approve a work item; the decision starts as waiting. **Set Decision** sets the decision of an approver: approved, disapproved or waiting. Polarion lets a user change only their own decision, unless the user has the permission to change the decisions of others.

**Test Step** reads and writes the steps of a test case. Each step is one object; its keys are the column IDs of the test steps in the project, for example `{"step": "Open the page", "expectedResult": "The page shows"}`. **Get Many** returns one item per step with its **index**, starting at 1. **Add** appends steps at the end and returns the added steps. **Update** changes the columns that you name and keeps the other columns. **Delete** needs the step index; the steps after it move up by one. Polarion cannot lock a step, so Update reads the step again just before it writes. When the step changed in the meantime, for example because someone deleted a step above it, the item stops with a message and writes nothing. Only a change in the time of one request between that read and the write can still be lost.

**Plan** reads and writes releases and iterations. **Create** takes the type of the plan from a template of the project. **Add Work Items** and **Remove Work Items** change which work items the plan contains. In **Update**, a field that you add and leave empty clears the value. Name and status cannot be empty.

**Hyperlink** links a work item to a URL, for example an issue in another tool. **Add** returns the hyperlink, and does nothing when the work item already has the URL with this role. Polarion has no operation for one hyperlink: the node reads the list, changes it and writes it back. Polarion cannot lock this data, so the node reads it again just before it writes and starts over when someone else changed it in the meantime. Only a change in the time of one request between that read and the write can still be lost. When the data keeps changing, the item stops with a message after three tries.

### Documents

Some document operations need a newer Polarion. The node says so when Polarion does not know the operation.

| Operation                                       | Polarion      |
| ----------------------------------------------- | ------------- |
| Document Get, Create, Update                    | 2304 or later |
| Document Part Get, Get Many, Create (work item) | 2304 or later |
| Document Get Many, the document list, Part Move | 2512 or later |
| Part Create (heading, text), Part Delete        | 2606 or later |
| Document Import From Word                       | 2606 or later |

A document has a space (folder) and a name. The name is part of the address of the document. The title is what Polarion shows. Before 2512, give the document name instead of selecting it from the list.

**Work items in a document:** use **Work Item → Create** with the option **Document**. The node creates the work item in the document and adds it at the end of the document. **Document Part → Create** with the type **Work Item** adds a work item that already belongs to the document, but that the document does not show yet.

**Move** moves a work item part under a heading or another work item (**Parent Part**): as the last work item under it, or before or after a part under the same parent. Polarion moves work item parts only. A heading in Polarion is a work item too, so it can be the parent.

**Import From Word** creates a document from a `.docx` file in an input binary field. Word headings (styles Heading 1, Heading 2, …) become headings of the same level, other paragraphs become text. An **Import Configuration ID** of the project decides which paragraphs become work items, for example requirements. The node waits until Polarion has finished the import (default up to 10 minutes) and returns the new document.

**Delete** removes a part from the content of the document. For a work item part, the work item itself stays in Polarion.

The node does not delete documents and does not change the content of a document as HTML. Use the parts for content.

### Output

The read operations and Work Item Create and Update have the option **Output**:

- **Simplified** (default): a flat object with the basic fields of Polarion.
- **Simplified (Plain Text)**: a flat object with all fields. Each text, such as the description or the text of a comment, is a plain string without HTML.
- **Raw**: the JSON:API resource as Polarion sends it, with all fields.
- **Selected Fields**: only the fields you name, for example `title,status,assignee`.

The simplified object has these keys:

| Key                | Value                                                                                                                                                                                                |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`               | the full ID, for example `MyProject/WI-123`                                                                                                                                                          |
| each attribute     | as Polarion sends it, for example `title`, `status`, `updated`, `description`                                                                                                                        |
| `attribute_<name>` | an attribute named `id` or `relationships` whose value differs from the key above, for example `attribute_id: "WI-123"`. In the trigger with **Only When Field Changes** also a field named `change` |
| `relationships`    | for each relationship, the ID of the related resource, or a list of IDs                                                                                                                              |

Work Item Create reads the new work item and returns it in the selected output. Comment Create, Linked Work Item Create and Document Part Create return the resource that Polarion sends back: its type and full ID. Linked Work Item Delete returns `{"deleted": true, "id": "<project>/<work item>/<role>/<target project>/<target>"}`. Document Create, Update and Import From Word, and Document Part Move return the document or part, read again after the change.

For document parts, comments and links, **Simplified** contains all fields, also the text.

**Workflow actions:** Work Item Update has the field **Workflow Action**, for example Approve. The list shows the actions that the workflow allows for the work item now. An action whose description names fields ("Needs: resolution") fails unless the work item has a value for these fields; set them in the same update.

### Custom attributes and relationships (JSON)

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
- The trigger remembers each change inside the overlap, also in a bulk change. In a very large bulk change this makes the saved state of the workflow larger for the length of the overlap.
- Polarion sends the list in pages. When work items are deleted or stop matching your query while the trigger reads the pages, the other work items move up. The trigger sees this in the number of items that Polarion sends with each page (`meta.totalCount`) and reads the pages again from where the moved items are now. When the number grows, the trigger takes the new items as new changes on top of the list and skips forward. Items with the same Updated time keep their order between two page requests only if Polarion sorts them the same way each time.
- One poll reads up to 10,000 changes. After 30 seconds it starts no new page request. A larger backlog, for example after a bulk change or a long stop of the workflow, continues in the next polls. Each poll emits its part, the newest part first, oldest first inside the part. When you change the project, **Watch** or the query during a backlog, the trigger reads the backlog again from its start, and a change can start the workflow twice.
- The clocks of n8n and Polarion must be correct. A difference larger than the overlap can lose changes.
- **Fetch Test Event** in the editor returns up to five recently changed items that match the query. It is a sample: **Changed To** does not filter it, and `change.from` is null. When `change.to` is null for every item, check the **Field ID**.
- **Only When Field Changes:** the REST API of Polarion has no history of field values. The trigger compares with the value that it saw last.
  - An item that the trigger did not see since you published the workflow starts the workflow on its next change with `change.from` null, when the new value matches **Changed To**. Such an item can start the workflow once without a real change of the field.
  - The trigger sees only the value at the time of the poll. A field that changes and changes back between two polls does not start the workflow. A field that goes from open to done and then to closed between two polls does not match **Changed To** `done`.
  - The trigger does not see an item while it is outside the **Query**. So the query must not contain the watched field. The trigger stops with an error when it finds the field in the query, but it cannot check every SQL query. An SQL query must not contain the field name at all, also not in a text. Set the value in **Changed To**. When the field of an item changes and changes back while the item is outside the query for another reason, the trigger does not start the workflow.
  - In a field with several values, such as `assignee`, **Changed To** matches when the ID is added. `change.from` and `change.to` are then lists as JSON text, for example `["u1","u2"]`.
  - The trigger keeps the values of the 20,000 items that it read last. An item that dropped out counts as not seen. When you change **Field ID**, the trigger starts again without values.
  - n8n saves the values with the workflow when the trigger starts it. After a restart of n8n, the trigger continues with the values of the last start. A change that it compares with an older value can then be missed.
  - Use fields with short values. 20,000 long texts of 5 kB, for example of `description`, make the saved state about 100 MB large.

### Example workflows

[examples/ai-triage-failed-tests-to-github-and-slack.json](examples/ai-triage-failed-tests-to-github-and-slack.json) is a complete workflow. To use it, download the file, open **Workflows → Create workflow** in n8n, select the menu **⋯ → Import from File...**, choose the file, and then follow the setup steps in its sticky note. Sticky notes describe the setup. The workflow does this:

1. **Polarion Trigger** (Watch: Test Runs, query `status:failed`) starts it for a failed test run, and **Test Record → Get Many** reads the results. Only the latest result of each test case counts. **Remove Duplicates** drops failures that were handled before.
2. A test case that has an open **GitHub** issue gets a comment on this issue.
3. For the other failures, an **AI Agent** with the Polarion node as a tool reads the test case, its test steps, the linked work items and the open bugs. It selects product bug, test problem, environment or unclear.
4. A new product bug becomes a GitHub issue. When an open bug has the same cause, this issue gets a comment instead. **Hyperlink → Add** links the issue to the test case. The other results become a **Comment → Create** on the test run.
5. **Slack** gets one summary. It also names the failures where a step failed. Test runs that n8n cannot read get their own message. When there are more failures than the limit in **Settings**, Slack gets one message and no AI runs.

More ideas:

- **Ticket to requirement:** a trigger of a ticket system or a form → Polarion **Work Item → Create** with type, title and description, and the ticket number in **Custom Attributes (JSON)** → **Comment → Create** with the address of the ticket.
- **Weekly report:** **Schedule Trigger** → Polarion **Work Item → Get Many** with the query `type:defect AND NOT status:closed` and **Output → Selected Fields** `title,status,severity` → a spreadsheet or an email.
- **AI agent:** an **AI Agent** node with Polarion as a tool. The agent searches work items with Polarion queries and reads requirements. Give the agent only the operations it needs, and a token of a user that may only read.
- **Notification:** **Polarion Trigger** with the query `type:defect AND severity:blocker` → a chat message.
- **Word specification to document:** a form or a file trigger with a `.docx` → Polarion **Document → Import From Word**.
- **PDF to document:** Polarion cannot import PDF files. **Extract From File** (PDF) → an **AI Agent** that returns the chapters and requirements of the text as a list → **Document Part → Create** with type **Heading** for each chapter, and **Work Item → Create** with the option **Document** for each requirement. Check the result of the agent before it writes to Polarion.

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

[AGENTS.md](AGENTS.md#way-of-working) has the setup and the checks before each pull request. They apply to people and to AI coding agents. [Testing](docs/testing.md) explains the tests, the integration test on a Polarion test server, and the check in n8n.

The nodes are programmatic, with declarative parameters. The JSON:API request bodies, the composite work item IDs, the retry rules, paging with a stop condition for the trigger, and the failure messages need code.

[GitHub Actions](docs/github-actions.md) explains the checks of each pull request, how to release a version and how npm publishing is set up.

## Resources

- [Full documentation](https://roser.dev/docs/n8n-nodes-polarion)
- [Operation and field reference](docs/usage.md)
- [Report an issue](https://github.com/Jonasdero/n8n-nodes-polarion/issues)
- [n8n community nodes documentation](https://docs.n8n.io/integrations/#community-nodes)
- [Polarion REST API reference](https://developer.siemens.com/polarion/rest-api-spec.html)
- [Polarion developer portal](https://developer.siemens.com/polarion/overview.html)

## Author and license

Written by Jonas Roser, [roser.dev](https://roser.dev). Released under the [MIT license](LICENSE).

## Version history

See [CHANGELOG.md](CHANGELOG.md).
