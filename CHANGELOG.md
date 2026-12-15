# Changelog

## 0.4.0

- Attachment: list, get, upload, download and delete the attachments of a work item.
- Test Run: get, list, create (also from a template), update and delete test runs. Import xUnit Results reads a JUnit or xUnit XML file into a test run and waits for the import. Needs Polarion 2310 or later.
- Test Record: add the result of a test case to a test run, list and update results.
- Work Item Create and Update: Custom Fields lists the fields of the work item type with their type and choices, and converts the values for Polarion. Needs Polarion 2512 or later; Custom Attributes (JSON) stays for older versions.

## 0.3.0

- Work items: the editor finds work items by ID or title. Old workflows with a typed work item ID keep working.
- Work Item Update: run a workflow action such as Approve, alone or with field changes.
- Work Item Get and Get Many: the options Revision and Sort.
- Work Item Create returns the new work item with its fields, in the selected output. Before, it returned only the JSON:API type and ID: `type` was `workitems`, now it is the work item type.
- Assignees: select users from a list. Old comma-separated user IDs keep working; the editor shows them only after you select the users again.
- Linked Work Item: list the links from or to a work item, delete a link, mark a new link as suspect.
- Comment: list the comments of a work item, reply to a comment, resolve or reopen a comment.
- User: get and list users.
- Output Simplified (Plain Text): all fields, with texts as plain strings without HTML, for AI agents.
- README: a query cheat sheet and notes for AI agents.

## 0.2.0

- Document: list, create and update documents. Import From Word creates a document from a .docx file and waits for the import.
- Document Part: get and list the parts of a document, add headings, text and work items, move work items, delete parts.
- Work Item Create: the option Document creates the work item in a document and shows it at the end of the document.
- The editor lists spaces, documents and parts, and loads work item types, statuses, priorities, severities, link roles, document types and document statuses from the project.
- When Polarion does not know a document operation, the message names the Polarion version that it needs.

## 0.1.0

- Polarion API credential: Polarion URL in any common form, personal access token, option to ignore TLS certificate issues. The HTTP Request node can use the credential for every other endpoint of the REST API.
- Polarion node: get and list projects; get, search, create, update and delete work items, with custom attributes and relationships as JSON; add comments; link work items; get documents. Output as simplified object, raw JSON:API resource or selected fields. Usable as a tool of the AI Agent node.
- Polarion Trigger: polls a project for created and updated work items, optionally filtered by a Polarion query, and emits each change once.
- Tested with Polarion 2304, 2310, 2404, 2410, 2506, 2512, 2606 and 2612. Polarion 22 R2 is not supported.
