// Every request of the nodes must exist in the Polarion REST API description (test/fixtures/openapi.json).
// Runs against the build: npm run build && npm test
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { Polarion } from '../dist/nodes/Polarion/Polarion.node.js';
import { PolarionTrigger } from '../dist/nodes/PolarionTrigger/PolarionTrigger.node.js';

const spec = JSON.parse(readFileSync(new URL('./fixtures/openapi.json', import.meta.url)));
const BASE = 'https://alm.example.com/polarion/rest/v1';

/** The operation of the API description for a request, or undefined */
function operationFor(method, url) {
	const path = decodeURIComponent(url.slice(BASE.length));
	for (const [template, methods] of Object.entries(spec.paths)) {
		const pattern = new RegExp(`^${template.replace(/\{[^}]+\}/g, '[^/]+')}$`);
		if (pattern.test(path) && methods[method.toLowerCase()]) return methods[method.toLowerCase()];
	}
}

function context(parameters, requests, { staticData = {}, mode = 'trigger' } = {}) {
	return {
		getInputData: () => [{ json: {} }],
		getNodeParameter: (name, a, b) => {
			const value = name in parameters ? parameters[name] : typeof a === 'number' ? b : a;
			return value && typeof value === 'object' && '__rl' in value ? value.value : value;
		},
		getCredentials: async () => ({ url: 'https://alm.example.com/polarion', accessToken: 't' }),
		getNode: () => ({ name: 'Polarion', type: 'polarion', typeVersion: 1, parameters }),
		continueOnFail: () => false,
		getMode: () => mode,
		getWorkflowStaticData: () => staticData,
		getCurrentNodeParameter: (name) =>
			({ project: 'P', space: 'S', documentName: 'D', type: 'task', workItemId: 'WI-1' })[name],
		helpers: {
			httpRequestWithAuthentication: async (_name, options) => {
				requests.push(options);
				const item = {
					type: 'workitems',
					id: 'P/WI-1',
					attributes: { updated: new Date().toISOString() },
				};
				if (/\/actions\/importWordDocument$/.test(options.url)) {
					return { statusCode: 202, body: JSON.stringify({ data: { type: 'jobs', id: 'J1' } }) };
				}
				if (/\/jobs\/J1$/.test(options.url)) {
					const attributes = { state: 'FINISHED', status: { type: 'OK' } };
					return { statusCode: 200, body: { data: { type: 'jobs', id: 'J1', attributes } } };
				}
				const list =
					(options.method === 'POST' && !/\/actions\//.test(options.url)) ||
					(options.method === 'GET' &&
						/\/(projects|workitems|documents|spaces|parts|comments|linkedworkitems|backlinkedworkitems|users|getWorkflowActions)$/.test(
							options.url,
						));
				return { statusCode: 200, body: { data: list ? [item] : item } };
			},
			returnJsonArray: (items) => items.map((json) => ({ json })),
			assertBinaryData: () => ({ fileName: 'spec.docx', mimeType: 'application/octet-stream' }),
			getBinaryDataBuffer: async () => Buffer.from('PK'),
		},
	};
}

const project = { __rl: true, mode: 'id', value: 'P' };
const runs = [
	{ resource: 'project', operation: 'getAll', returnAll: false, limit: 5 },
	{ resource: 'project', operation: 'get', output: 'raw' },
	{ resource: 'workItem', operation: 'getAll', returnAll: false, limit: 5, query: 'type:task' },
	{
		resource: 'workItem',
		operation: 'get',
		workItemId: 'WI-1',
		output: 'selected',
		fields: 'title',
	},
	{
		resource: 'workItem',
		operation: 'create',
		type: 'task',
		title: 'T',
		additionalFields: { assignees: 'a' },
	},
	{
		resource: 'workItem',
		operation: 'update',
		workItemId: 'P/WI-1',
		updateFields: { status: 'open' },
	},
	{ resource: 'workItem', operation: 'delete', workItemId: 'WI-1' },
	{
		resource: 'workItem',
		operation: 'getAll',
		returnAll: true,
		query: '',
		output: 'text',
		readOptions: { revision: '12', sort: '-updated' },
	},
	{
		resource: 'workItem',
		operation: 'get',
		workItemId: { __rl: true, mode: 'list', value: 'WI-1' },
		readOptions: { revision: '12' },
	},
	{
		resource: 'workItem',
		operation: 'update',
		workItemId: 'WI-1',
		updateFields: { workflowAction: 'approve' },
	},
	{
		resource: 'comment',
		operation: 'create',
		workItemId: 'WI-1',
		text: 'x',
		commentTitle: 'T',
		replyTo: '1',
	},
	{ resource: 'comment', operation: 'getAll', workItemId: 'WI-1', returnAll: true },
	{ resource: 'comment', operation: 'update', workItemId: 'WI-1', commentId: '1', resolved: true },
	{
		resource: 'linkedWorkItem',
		operation: 'getAll',
		workItemId: 'WI-1',
		direction: 'outgoing',
		returnAll: true,
	},
	{
		resource: 'linkedWorkItem',
		operation: 'getAll',
		workItemId: 'WI-1',
		direction: 'incoming',
		returnAll: true,
	},
	{
		resource: 'linkedWorkItem',
		operation: 'delete',
		workItemId: 'WI-1',
		role: 'relates_to',
		targetWorkItemId: 'Other/WI-2',
	},
	{ resource: 'user', operation: 'getAll', returnAll: false, limit: 5, userQuery: 'name:a*' },
	{ resource: 'user', operation: 'get', userId: { __rl: true, mode: 'id', value: 'jdoe' } },
	{ resource: 'comment', operation: 'create', workItemId: 'WI-1', text: 'x', commentTitle: '' },
	{
		resource: 'linkedWorkItem',
		operation: 'create',
		workItemId: 'WI-1',
		role: 'relates_to',
		targetWorkItemId: { __rl: true, mode: 'list', value: 'WI-2' },
		suspect: true,
	},
	{
		resource: 'workItem',
		operation: 'create',
		type: 'task',
		title: 'T',
		additionalFields: { document: { __rl: true, mode: 'list', value: 'S/D' } },
	},
	{ resource: 'document', operation: 'get', space: '_default', documentName: 'DOC' },
	{ resource: 'document', operation: 'getAll', returnAll: true, documentQuery: 'type:x' },
	{
		resource: 'document',
		operation: 'create',
		space: 'S',
		newDocumentName: 'D',
		documentTitle: '',
		documentType: 'x',
		documentFields: { status: 'draft' },
	},
	{
		resource: 'document',
		operation: 'update',
		space: 'S',
		documentName: 'D',
		documentUpdateFields: { title: 'T' },
	},
	{
		resource: 'document',
		operation: 'importWord',
		space: 'S',
		newDocumentName: 'D',
		documentTitle: 'T',
		documentType: 'x',
		binaryPropertyName: 'data',
		importOptions: { configurationId: 'c' },
	},
	{ resource: 'documentPart', operation: 'getAll', space: 'S', documentName: 'D', returnAll: true },
	{
		resource: 'documentPart',
		operation: 'get',
		space: 'S',
		documentName: 'D',
		partId: 'heading_WI-1',
	},
	{
		resource: 'documentPart',
		operation: 'delete',
		space: 'S',
		documentName: 'D',
		partId: 'heading_WI-1',
	},
	{
		resource: 'documentPart',
		operation: 'move',
		space: 'S',
		documentName: 'D',
		partId: 'workitem_WI-2',
		parentPart: 'heading_WI-1',
		position: 'before',
		referencePart: 'workitem_WI-3',
	},
	{
		resource: 'documentPart',
		operation: 'create',
		space: 'S',
		documentName: 'D',
		partType: 'heading',
		headingText: 'H',
		level: 1,
		position: 'after',
		referencePart: 'polarion_1',
	},
	{
		resource: 'documentPart',
		operation: 'create',
		space: 'S',
		documentName: 'D',
		partType: 'normal',
		content: '<p>x</p>',
		position: 'end',
	},
	{
		resource: 'documentPart',
		operation: 'create',
		space: 'S',
		documentName: 'D',
		partType: 'workitem',
		workItemId: 'WI-1',
		position: 'end',
	},
];

test('every request of the nodes is in the Polarion REST API description', async () => {
	const requests = [];
	for (const parameters of runs) {
		await new Polarion().execute.call(context({ project, ...parameters }, requests));
	}
	const trigger = new PolarionTrigger();
	const parameters = { project, simplify: true, options: { query: 'type:task' } };
	const staticData = { checkpoint: new Date(Date.now() - 60_000).toISOString(), seen: [] };
	await trigger.poll.call(context(parameters, requests, { staticData }));
	await trigger.poll.call(context(parameters, requests, { mode: 'manual' }));
	const { listSearch, loadOptions } = new Polarion().methods;
	for (const method of [...Object.values(listSearch), ...Object.values(loadOptions)]) {
		await method.call(context({}, requests));
	}

	assert.ok(requests.length >= runs.length + 3 + 12);
	for (const { method, url, qs = {} } of requests) {
		const operation = operationFor(method, url);
		assert.ok(operation, `${method} ${url} is not in the API description`);
		const names = operation.parameters.filter((p) => p.in === 'query').map((p) => p.name);
		for (const key of Object.keys(qs)) {
			// `fields[workitems]` is the deep-object parameter `fields`
			assert.ok(
				names.includes(key) || names.includes(key.replace(/\[.*$/, '')),
				`${method} ${url}: query parameter ${key}`,
			);
		}
	}
});
