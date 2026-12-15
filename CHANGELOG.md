# Changelog

## 0.1.0

- Polarion API credential: Polarion URL in any common form, personal access token, option to ignore TLS certificate issues. The HTTP Request node can use the credential for every other endpoint of the REST API.
- Polarion node: get and list projects; get, search, create, update and delete work items, with custom attributes and relationships as JSON; add comments; link work items; get documents. Output as simplified object, raw JSON:API resource or selected fields. Usable as a tool of the AI Agent node.
- Polarion Trigger: polls a project for created and updated work items, optionally filtered by a Polarion query, and emits each change once.
- Tested with Polarion 2304, 2310, 2404, 2410, 2506, 2512, 2606 and 2612. Polarion 22 R2 is not supported.
