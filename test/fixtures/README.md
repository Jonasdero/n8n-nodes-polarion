# Test fixtures

`openapi.json` is an extract of the OpenAPI description of the Polarion REST API, as Polarion 2612 serves it at
`/polarion/rest/v1/definition`. It keeps only the paths the nodes use, their methods and their parameter names.

The OpenAPI description is published by Siemens under the
[Apache License 2.0](http://www.apache.org/licenses/LICENSE-2.0.html). This extract is a modified version: bodies,
schemas and descriptions are removed.

`sample.docx` is a small Word file written for the tests of this project. It has headings on two levels and text.

## Update `openapi.json`

Update the extract when a node uses an endpoint, a method or a query parameter that the extract does not have.

1. Get the full OpenAPI description of the Polarion REST API, which Siemens publishes under the Apache License 2.0. A Polarion test server serves it at `/polarion/rest/v1/definition`; the public [Polarion REST API reference](https://developer.siemens.com/polarion/rest-api-spec.html) has it too. Take only this file from a test server. Nothing else from a test server goes into the repository.
2. Copy only the new paths, methods and parameter names into `openapi.json`. Remove bodies, schemas and descriptions, as in the existing entries.
3. Copy only what the public reference also has. A server can add its own extensions.
4. If the source is a newer Polarion release, check that the existing entries are also in that release. Then change the release in the first paragraph of this file.
5. Run `pnpm run build && pnpm test`.

Do not add data from a real project to a fixture. Write test files such as `sample.docx` for this project only.
