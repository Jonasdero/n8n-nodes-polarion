# Polarion node reference

This page lists every resource, operation and field of the n8n Polarion nodes (`n8n-nodes-polarion`). It follows the node source, so each name here is the name in the editor, in expressions and in the AI Agent tool. For install and setup, read the [README](../README.md).

- [How the nodes work](#how-the-nodes-work)
- [Work Item](#work-item)
- [Linked Work Item](#linked-work-item)
- [Comment](#comment)
- [Attachment](#attachment)
- [Hyperlink](#hyperlink)
- [Approval](#approval)
- [Project and User](#project-and-user)
- [Document](#document)
- [Document Part](#document-part)
- [Test Run](#test-run)
- [Test Record](#test-record)
- [Test Step](#test-step)
- [Plan](#plan)
- [Polarion Trigger](#polarion-trigger)

## How the nodes work

The **Polarion** node has two selectors: **Resource** and **Operation**. It runs once for each input item and calls the Polarion REST API. The node also works as a tool of the n8n AI Agent node.

### Common fields

| Field               | Applies to                                                    | Description                                                                                                                                                                                            |
| ------------------- | ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Project (`project`) | all resources                                                 | Required. Select it from the list or give its ID.                                                                                                                                                      |
| Return All, Limit   | every Get Many except Hyperlink and Test Step                 | Return All is off by default. Limit has the default 50.                                                                                                                                                |
| Query               | Get Many of work items, users, documents, test runs and plans | A Polarion query in Lucene syntax, as in the search field of Polarion. Empty: everything in the project. Field names: `query` (work items), `userQuery`, `documentQuery`, `testRunQuery`, `planQuery`. |
| Output (`output`)   | read operations, Work Item Create and Update                  | See [Output](#output).                                                                                                                                                                                 |
| Fields (`fields`)   | Output **Selected Fields**                                    | Required then. Comma-separated field names, for example `title,status,assignee`. Relationships count as fields.                                                                                        |

Every list in the editor also accepts an ID or an expression.

### IDs

Work item IDs work with or without the project: `WI-123` or `MyProject/WI-123`. A work item ID with another project fails. IDs are case-sensitive. Three fields also take work items of another project: the target of Linked Work Item Create, the test case of a test record, and the work items of a plan. Enter `OtherProject/WI-456`.

The selection fields have these names: Work Item `workItemId`, Test Run `testRunId`, Plan `planId`, User `userId` (in Approval `approverId`), Space `space`, Document `documentName`. In Test Step, the Test Case is `workItemId`.

### Output

| Value                   | Result                                                                                         |
| ----------------------- | ---------------------------------------------------------------------------------------------- |
| Simplified (default)    | A flat object with the basic fields of Polarion.                                               |
| Simplified (Plain Text) | A flat object with all fields. Texts, such as the description, are plain strings without HTML. |
| Raw                     | The JSON:API resource as Polarion sends it.                                                    |
| Selected Fields         | Only the fields that you name in **Fields**.                                                   |

The simplified object has `id` (the full ID, for example `MyProject/WI-123`), each attribute under its own name, and `relationships` with the ID of each related resource. An attribute named `id` or `relationships` with a different value shows as `attribute_id` or `attribute_relationships`.

### Operations that need a newer Polarion

| Operation                                                                     | Polarion      |
| ----------------------------------------------------------------------------- | ------------- |
| The list of workflow actions                                                  | 2310 or later |
| Work Item Get Many with the option Revision                                   | 2404 or later |
| Test Run, Test Record, Approval, Test Step, Plan                              | 2310 or later |
| Attachment and Comment of a test run                                          | 2310 or later |
| Linked Work Item Get Many, direction To This Work Item                        | 2512 or later |
| The list of Custom Fields; the list of documents                              | 2512 or later |
| Document Get, Create, Update; Document Part Get, Get Many, Create (work item) | 2304 or later |
| Document Get Many; Document Part Move                                         | 2512 or later |
| Document Part Create (heading, text) and Delete; Document Import From Word    | 2606 or later |

## Work Item

| Operation | Fields                                                                 |
| --------- | ---------------------------------------------------------------------- |
| Get       | Project, **Work Item**, Options, Output                                |
| Get Many  | Project, **Query**, Return All, Limit, Options, Output                 |
| Create    | Project, **Type**, **Title**, Additional Fields, Custom Fields, Output |
| Update    | Project, **Work Item**, Update Fields, Custom Fields, Output           |
| Delete    | Project, **Work Item**                                                 |

Delete removes the work item from Polarion for good. It returns `{"deleted": true, "id": "<project>/<work item>"}`.

**Options** of Get and Get Many:

| Option   | Name       | Description                                                                           |
| -------- | ---------- | ------------------------------------------------------------------------------------- |
| Revision | `revision` | Read the work item as it was in this revision. Get Many needs Polarion 2404 or later. |
| Sort     | `sort`     | Comma-separated field names. A minus sign sorts descending, for example `-updated`.   |

**Additional Fields** (Create) and **Update Fields** (Update, which also has **Title**):

| Field                    | Name                | Type         | Description                                                                                                                                                                                                                |
| ------------------------ | ------------------- | ------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Title                    | `title`             | string       | Update only. Create has it as a required field.                                                                                                                                                                            |
| Assignees                | `assignees`         | multi-select | Replaces the current assignees. The list shows the first 1000 users.                                                                                                                                                       |
| Description              | `description`       | string       | HTML is allowed.                                                                                                                                                                                                           |
| Description Format       | `descriptionFormat` | options      | `HTML` (default) or `Plain Text`.                                                                                                                                                                                          |
| Priority                 | `priority`          | options      | From the project configuration.                                                                                                                                                                                            |
| Severity                 | `severity`          | options      | From the project configuration.                                                                                                                                                                                            |
| Status                   | `status`            | options      | The project workflow can refuse a status change.                                                                                                                                                                           |
| Custom Attributes (JSON) | `attributesJson`    | JSON         | More attributes, for example `{"dueDate": "2026-12-31", "customerReference": "T-4711"}`. A key that another field also sets fails.                                                                                         |
| Relationships (JSON)     | `relationshipsJson` | JSON         | More relationships in the JSON:API form, for example `{"categories": {"data": [{"type": "categories", "id": "MyProject/safety"}]}}`.                                                                                       |
| Document                 | `document`          | list         | Create only. Creates the work item in this document, at its end. The list needs Polarion 2512 or later.                                                                                                                    |
| Workflow Action          | `workflowAction`    | options      | Update only. Runs an action of the workflow, for example Approve. The list shows the actions that the workflow allows now. An action that needs fields ("Needs: resolution") fails unless you set them in the same update. |

**Custom Fields** (`customFields`) lists the fields of the work item type with their type and choices. Numbers, dates, yes/no fields and choice lists get their own input. The node converts each value to the form Polarion expects and stops at a value that does not fit. An empty value leaves the field as it is. To clear a field, set it to `null` in **Custom Attributes (JSON)**. The list needs Polarion 2512 or later and leaves out fields with several values, structures and relationships.

## Linked Work Item

| Operation | Fields                                                          |
| --------- | --------------------------------------------------------------- |
| Create    | Project, **Work Item**, **Role**, **Target Work Item**, Suspect |
| Get Many  | Project, **Work Item**, Direction, Return All, Limit, Output    |
| Delete    | Project, **Work Item**, **Role**, **Target Work Item**          |

| Field            | Name               | Description                                                                                     |
| ---------------- | ------------------ | ----------------------------------------------------------------------------------------------- |
| Role             | `role`             | The link role, from the project configuration.                                                  |
| Target Work Item | `targetWorkItemId` | The work item at the other end. For another project, enter `OtherProject/WI-456`.               |
| Suspect          | `suspect`          | Create only. Marks the link as suspect, so that people review it. Default off.                  |
| Direction        | `direction`        | Get Many only. `From This Work Item` (default) or `To This Work Item` (Polarion 2512 or later). |

Delete returns `{"deleted": true, "id": "<project>/<work item>/<role>/<target project>/<target>"}`.

## Comment

| Operation | Fields                                                                        |
| --------- | ----------------------------------------------------------------------------- |
| Create    | Parent, Project, **Work Item** or **Test Run**, **Text**, Title, Reply To     |
| Get Many  | Parent, Project, **Work Item** or **Test Run**, Return All, Limit, Output     |
| Update    | Parent, Project, **Work Item** or **Test Run**, **Comment**, Resolved, Output |

**Parent** (`parent`) is **Work Item** (default) or **Test Run**. A test run needs Polarion 2310 or later.

| Field    | Name           | Description                                                      |
| -------- | -------------- | ---------------------------------------------------------------- |
| Text     | `text`         | Text of the comment. HTML is allowed.                            |
| Title    | `commentTitle` | Optional.                                                        |
| Reply To | `replyTo`      | Makes the comment a reply to this comment. Empty: a new comment. |
| Comment  | `commentId`    | Update only. The comment to change.                              |
| Resolved | `resolved`     | Update only. On (default) resolves the comment, off reopens it.  |

## Attachment

| Operation | Fields                                                                                       |
| --------- | -------------------------------------------------------------------------------------------- |
| Get       | Parent, Project, **Work Item** or **Test Run**, **Attachment**, Output                       |
| Get Many  | Parent, Project, **Work Item** or **Test Run**, Return All, Limit, Output                    |
| Download  | Parent, Project, **Work Item** or **Test Run**, **Attachment**, **Put Output File in Field** |
| Upload    | Parent, Project, **Work Item** or **Test Run**, **Input Binary Field**, Options, Output      |
| Delete    | Parent, Project, **Work Item** or **Test Run**, **Attachment**                               |

**Parent** is **Work Item** (default) or **Test Run**.

| Field                    | Name                 | Description                                                                          |
| ------------------------ | -------------------- | ------------------------------------------------------------------------------------ |
| Attachment               | `attachmentId`       | The attachment. IDs look like `1-notes.txt`; `MyProject/WI-1/1-notes.txt` works too. |
| Input Binary Field       | `binaryPropertyName` | Upload. The binary field of the input item that holds the file. Default `data`.      |
| Put Output File in Field | `binaryPropertyName` | Download. The binary field of the output item for the file. Default `data`.          |
| File Name (option)       | `fileName`           | Upload. Empty: the file name of the binary field.                                    |
| Title (option)           | `title`              | Upload. Optional.                                                                    |

Polarion 2512 and later on a server whose Java does not use UTF-8 for file names refuses names with characters such as ä (HTTP 500 "Malformed input" in the server log). Set an ASCII **File Name**, or set the server locale to UTF-8.

## Hyperlink

Hyperlinks connect a work item to a URL, for example an issue in another tool.

| Operation | Fields                                    |
| --------- | ----------------------------------------- |
| Add       | Project, **Work Item**, **URL**, **Role** |
| Get Many  | Project, **Work Item**                    |
| Remove    | Project, **Work Item**, **URL**, Role     |

**URL** is `hyperlinkUri` and **Role** is `hyperlinkRole`. Add returns the hyperlink and does nothing when the work item already has the URL with this role. In Remove, an empty **Role** removes the URL with every role. Polarion has no operation for one hyperlink, so the node reads the list, changes it and writes it back. It reads again just before the write and starts over when someone else changed the data, up to three tries.

## Approval

| Operation       | Fields                                                 |
| --------------- | ------------------------------------------------------ |
| Add Approver    | Project, **Work Item**, **User**, Output               |
| Get Many        | Project, **Work Item**, Return All, Limit, Output      |
| Set Decision    | Project, **Work Item**, **User**, **Decision**, Output |
| Remove Approver | Project, **Work Item**, **User**                       |

**Decision** (`approvalStatus`) is `Approved` (default), `Disapproved` or `Waiting`. A new approver starts with `Waiting`. Polarion lets a user change only their own decision, unless the user may change the decisions of others. All approval operations need Polarion 2310 or later.

## Project and User

| Resource | Operation | Fields                                         |
| -------- | --------- | ---------------------------------------------- |
| Project  | Get       | **Project**, Output                            |
| Project  | Get Many  | Return All, Limit, Output                      |
| User     | Get       | **User**, Output                               |
| User     | Get Many  | Query (`userQuery`), Return All, Limit, Output |

## Document

A document has a space (folder) and a name. The name is part of its address. The title is what Polarion shows. Before Polarion 2512, give the document name instead of selecting it from the list.

| Operation        | Fields                                                                                                   |
| ---------------- | -------------------------------------------------------------------------------------------------------- |
| Get              | Project, **Space**, **Document**, Output                                                                 |
| Get Many         | Project, Query (`documentQuery`), Return All, Limit, Output                                              |
| Create           | Project, **Space**, **Document Name**, Title, Document Type, Additional Fields, Output                   |
| Update           | Project, **Space**, **Document**, Update Fields, Output                                                  |
| Import From Word | Project, **Space**, **Document Name**, Title, **Document Type**, **Input Binary Field**, Options, Output |

| Field                            | Name                   | Description                                                                                                                                              |
| -------------------------------- | ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Document Name                    | `newDocumentName`      | The name of the new document in its space.                                                                                                               |
| Title                            | `documentTitle`        | Empty: the document name.                                                                                                                                |
| Document Type                    | `documentType`         | From the project configuration. Required for Import From Word.                                                                                           |
| Additional Fields                | `documentFields`       | Create: **Status**.                                                                                                                                      |
| Update Fields                    | `documentUpdateFields` | Update: **Status**, **Title**, **Type**.                                                                                                                 |
| Input Binary Field               | `binaryPropertyName`   | Import From Word. The binary field with the `.docx` file. Default `data`.                                                                                |
| Import Configuration ID (option) | `configurationId`      | An import configuration of the project. It decides which paragraphs become work items. Empty: headings become heading work items, the rest becomes text. |
| Timeout (Minutes) (option)       | `timeout`              | How long the node waits for Polarion to finish the import. Default 10.                                                                                   |

Import From Word turns the Word styles Heading 1, Heading 2 and so on into headings of the same level. The node waits until Polarion has finished and returns the new document. The node does not delete documents and does not change the content of a document as HTML. Use document parts for content.

## Document Part

| Operation | Fields                                                                                 |
| --------- | -------------------------------------------------------------------------------------- |
| Get       | Project, **Space**, **Document**, **Part**, Output                                     |
| Get Many  | Project, **Space**, **Document**, Return All, Limit, Output                            |
| Create    | Project, **Space**, **Document**, **Part Type**, type fields, Position, Reference Part |
| Move      | Project, **Space**, **Document**, **Part**, **Parent Part**, Position, Reference Part  |
| Delete    | Project, **Space**, **Document**, **Part**                                             |

| Field          | Name            | Description                                                                                                                                 |
| -------------- | --------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Part Type      | `partType`      | Create. `Heading` (default), `Text` or `Work Item`.                                                                                         |
| Heading        | `headingText`   | Part Type Heading. The heading text.                                                                                                        |
| Level          | `level`         | Part Type Heading. Outline level, default 1.                                                                                                |
| Text           | `content`       | Part Type Text. HTML is allowed.                                                                                                            |
| Work Item      | `workItemId`    | Part Type Work Item. A work item of this document that the document does not show yet.                                                      |
| Position       | `position`      | Create: `At the End` (default), `After a Part`, `Before a Part`. Move: `Last Under the Parent` (default), `After a Part`, `Before a Part`.  |
| Reference Part | `referencePart` | The part before or after which the part goes. Shown for the positions After and Before.                                                     |
| Part           | `partId`        | The part to read, move or delete. A full ID such as `MyProject/_default/Specification/workitem_WI-12` must belong to the selected document. |
| Parent Part    | `parentPart`    | Move. The heading or work item under which the part goes. A heading is a work item in Polarion, so it can be the parent.                    |

Move moves work item parts only. Delete removes a part from the content of the document. For a work item part, the work item stays in Polarion. To create a work item inside a document, use **Work Item → Create** with the option **Document**.

## Test Run

| Operation            | Fields                                                         |
| -------------------- | -------------------------------------------------------------- |
| Get                  | Project, **Test Run**, Output                                  |
| Get Many             | Project, Query (`testRunQuery`), Return All, Limit, Output     |
| Create               | Project, Test Run ID, Template, Additional Fields, Output      |
| Update               | Project, **Test Run**, Update Fields, Output                   |
| Delete               | Project, **Test Run**                                          |
| Import xUnit Results | Project, **Test Run**, **Input Binary Field**, Options, Output |

| Field                            | Name                                   | Description                                                                                                 |
| -------------------------------- | -------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| Test Run ID                      | `newTestRunId`                         | Create. The ID of the new test run. Empty: Polarion makes one. Test run IDs can contain spaces.             |
| Template                         | `template`                             | Create. The test run takes type, test cases and settings from this template, for example an xUnit template. |
| Additional Fields, Update Fields | `testRunFields`, `testRunUpdateFields` | **Title**, **Status**, **Custom Attributes (JSON)** (for example `{"keepInHistory": true}`).                |
| Input Binary Field               | `binaryPropertyName`                   | Import xUnit Results. The binary field with the JUnit or xUnit XML file. Default `data`.                    |
| Timeout (Minutes) (option)       | `timeout`                              | How long the node waits for Polarion to finish the import. Default 10.                                      |

Import xUnit Results waits until Polarion has finished. Polarion creates a test case for each test of the file that it does not know yet. Depending on the settings of the test run, it also creates a defect for each failed test. All test run operations need Polarion 2310 or later.

## Test Record

A test record is the result of one test case in one test run.

| Operation  | Fields                                                                             |
| ---------- | ---------------------------------------------------------------------------------- |
| Add Result | Project, **Test Run**, **Test Case**, **Result**, Additional Fields, Output        |
| Get Many   | Project, **Test Run**, Return All, Limit, Output                                   |
| Update     | Project, **Test Run**, **Test Case**, Result, Iteration, Additional Fields, Output |

| Field              | Name         | Description                                                                                |
| ------------------ | ------------ | ------------------------------------------------------------------------------------------ |
| Test Case          | `testCaseId` | The test case work item. For another project, enter `OtherProject/WI-456`.                 |
| Result             | `testResult` | Passed, failed or blocked, from the project configuration. Update: empty keeps the result. |
| Iteration          | `iteration`  | Update. Which run of the test case in this test run. 0 (default) is the first.             |
| Comment            | `comment`    | Additional Fields. HTML is allowed.                                                        |
| Duration (Seconds) | `duration`   | Additional Fields. Default 0.                                                              |
| Executed           | `executed`   | Additional Fields. When the test ran. Empty on Add Result: now.                            |

A test run type can require an e-signature for each result. Polarion then refuses results through the REST API.

## Test Step

Test steps belong to a test case work item.

| Operation | Fields                                              |
| --------- | --------------------------------------------------- |
| Add       | Project, **Test Case**, **Steps (JSON)**            |
| Get Many  | Project, **Test Case**                              |
| Update    | Project, **Test Case**, Step Index, **Step (JSON)** |
| Delete    | Project, **Test Case**, **Step Index**              |

| Field        | Name              | Description                                                                                                                                                                                                          |
| ------------ | ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Steps (JSON) | `stepsJson`       | Add. A list with one object for each step. The keys are the column IDs of the test steps in the project, for example `[{"step": "Open the login page", "expectedResult": "The login form shows"}]`. HTML is allowed. |
| Step Index   | `stepIndex`       | Update. The number of the step, as Get Many shows it in `index`. Counting starts at 1.                                                                                                                               |
| Step (JSON)  | `stepJson`        | Update. The columns to set, for example `{"expectedResult": "Saved"}`. Other columns stay.                                                                                                                           |
| Step Index   | `deleteStepIndex` | Delete. The step to delete. The steps after it move up by one. There is no default.                                                                                                                                  |

Get Many returns one item for each step with its `index`. Add appends the steps at the end and returns them. Update reads the step again just before it writes. When the step changed in the meantime, the item stops with a message and writes nothing. These operations need Polarion 2310 or later.

## Plan

Plans are releases and iterations.

| Operation         | Fields                                                          |
| ----------------- | --------------------------------------------------------------- |
| Get               | Project, **Plan**, Output                                       |
| Get Many          | Project, Query (`planQuery`), Return All, Limit, Output         |
| Create            | Project, Plan ID, **Name**, Template, Additional Fields, Output |
| Update            | Project, **Plan**, Update Fields, Output                        |
| Delete            | Project, **Plan**                                               |
| Add Work Items    | Project, **Plan**, **Work Item IDs**                            |
| Remove Work Items | Project, **Plan**, **Work Item IDs**                            |

| Field         | Name            | Description                                                                                    |
| ------------- | --------------- | ---------------------------------------------------------------------------------------------- |
| Plan ID       | `newPlanId`     | Create. The ID of the new plan. Empty: Polarion makes one.                                     |
| Name          | `planName`      | Create. Required.                                                                              |
| Template      | `planTemplate`  | Create. The plan takes its type and settings from this template, such as Release or Iteration. |
| Work Item IDs | `planWorkItems` | Comma-separated work item IDs, or an array from an expression.                                 |

**Additional Fields** (Create, `planFields`) and **Update Fields** (Update, `planUpdateFields`) hold **Description**, **Due Date**, **Start Date**, **Status** (the plan status ID, such as `open`, `inprogress` or `done`) and **Custom Attributes (JSON)** (for example `{"color": "#00aa00"}`). Create also has **Parent Plan** (the ID of the containing plan, such as a release). Update also has **Name**. In Update, a field that you add and leave empty clears the value. Name and status cannot be empty. All plan operations need Polarion 2310 or later.

## Polarion Trigger

The trigger polls Polarion on the **Poll Times** schedule of the node and starts the workflow for each created or changed item since the last poll.

| Field                      | Name             | Description                                                                                                                                                   |
| -------------------------- | ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Project                    | `project`        | Required. The Polarion project.                                                                                                                               |
| Watch                      | `watch`          | Required. `Work Items` (default), `Test Runs` or `Documents`. Test runs need Polarion 2310 or later, documents 2512 or later.                                 |
| Trigger On                 | `triggerOn`      | `Created or Updated` (`updated`, default) or `Field Changed` (`fieldChanged`).                                                                                |
| Field ID                   | `field`          | Required for **Field Changed**. ID of a standard or custom field, for example `status`. IDs are case-sensitive. The query must not contain this field.        |
| Simplify                   | `simplify`       | On by default: a flat object. Off: the JSON:API resource.                                                                                                     |
| Query (option)             | `query`          | Only items that match this Polarion query, for example `type:defect AND severity:critical` or `status:failed`. Empty: all.                                    |
| Changed To (option)        | `changedTo`      | For **Field Changed**: only when the field gets this value, for example `done`. Empty: any change.                                                            |
| Overlap (Minutes) (option) | `overlapMinutes` | Default 5. Each poll also reads this many minutes before the last poll, for changes that Polarion indexed late. The trigger drops changes it already emitted. |

The first poll after you publish the workflow only sets the start time. **Fetch Test Event** in the editor returns up to five recently changed items. The README lists the [limits of the trigger](../README.md#trigger-limits).

### Field Changed

The output has the object `change`:

| Key         | Value                                                                                                       |
| ----------- | ----------------------------------------------------------------------------------------------------------- |
| `field`     | The Field ID.                                                                                               |
| `from`      | The value before the change. Null: the field was empty, or `firstSeen` is true.                             |
| `to`        | The new value. Null: the field is empty now.                                                                |
| `firstSeen` | True when the trigger did not see this item before. It has no earlier value, so the field may be unchanged. |

- Values keep their type. A field with several values, such as `assignee`, gives a list, for example `["u1", "u2"]`. Another order of the list is no change.
- In a field with several values, **Changed To** matches when the value is added.
- An item that the trigger did not see before does not start the workflow when the field is empty.
- The trigger stops with an error when it finds the field in the query. It does not check SQL queries: keep the field out of them.
- The trigger keeps the values of the 20,000 items that it read last. An item that dropped out counts as not seen. When you change **Field ID**, the trigger starts again without values.
- n8n saves the values when the trigger starts the workflow. After a restart of n8n, the trigger compares with the last saved values.
- Use fields with short values. 20,000 long texts of 5 kB, for example of `description`, make the saved state about 100 MB large.
