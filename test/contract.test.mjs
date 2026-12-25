// Every request of the nodes must exist in the Polarion REST API description (test/fixtures/openapi.json).
// Runs against the build: pnpm run build && pnpm test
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
			({
				project: 'P',
				space: 'S',
				documentName: 'D',
				type: 'task',
				workItemId: 'WI-1',
				operation: 'create',
			})[name],
		helpers: {
			httpRequestWithAuthentication: async (_name, options) => {
				requests.push(options);
				const item = {
					type: 'workitems',
					id: 'P/WI-1',
					attributes: { updated: new Date().toISOString() },
				};
				if (/\/content$/.test(options.url)) {
					const headers = { 'content-type': 'text/plain', 'content-disposition': 'filename=a.txt' };
					return { statusCode: 200, body: new ArrayBuffer(2), headers };
				}
				if (/\/actions\/getFieldsMetadata$/.test(options.url)) {
					const attributes = {
						dueDate: { label: 'Due Date', type: { kind: 'date' } },
						resolution: { label: 'Resolution', type: { kind: 'enumeration' } },
						title: { label: 'Title', type: { kind: 'string' } },
					};
					return { statusCode: 200, body: { data: { attributes } } };
				}
				if (options.method === 'POST' && /\/testrecords$/.test(options.url)) {
					const record = { type: 'testrecords', id: 'P/R1/P/WI-1/0' };
					return { statusCode: 201, body: { data: [record] } };
				}
				if (/\/actions\/(importWordDocument|importXUnitTestResults)$/.test(options.url)) {
					return { statusCode: 202, body: JSON.stringify({ data: { type: 'jobs', id: 'J1' } }) };
				}
				if (/\/jobs\/J1$/.test(options.url)) {
					const attributes = { state: 'FINISHED', status: { type: 'OK' } };
					return { statusCode: 200, body: { data: { type: 'jobs', id: 'J1', attributes } } };
				}
				const list =
					(options.method === 'POST' && !/\/actions\//.test(options.url)) ||
					(options.method === 'GET' &&
						/\/(projects|workitems|documents|spaces|parts|comments|linkedworkitems|backlinkedworkitems|users|getWorkflowActions|attachments|testruns|testrecords|getAvailableOptions|approvals|teststeps|plans)$/.test(
							options.url,
						));
				return { statusCode: 200, body: { data: list ? [item] : item } };
			},
			returnJsonArray: (items) => items.map((json) => ({ json })),
			assertBinaryData: () => ({ fileName: 'spec.docx', mimeType: 'application/octet-stream' }),
			getBinaryDataBuffer: async () => Buffer.from('PK'),
			prepareBinaryData: async (data, fileName, mimeType) => ({
				data: data.toString('base64'),
				fileName,
				mimeType,
			}),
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
	{ resource: 'attachment', operation: 'getAll', workItemId: 'WI-1', returnAll: true },
	{ resource: 'attachment', operation: 'get', workItemId: 'WI-1', attachmentId: '1-a.txt' },
	{
		resource: 'attachment',
		operation: 'create',
		workItemId: 'WI-1',
		binaryPropertyName: 'data',
		attachmentOptions: { title: 'T' },
	},
	{
		resource: 'attachment',
		operation: 'download',
		workItemId: 'WI-1',
		attachmentId: 'P/WI-1/1-a.txt',
		binaryPropertyName: 'data',
	},
	{ resource: 'attachment', operation: 'delete', workItemId: 'WI-1', attachmentId: '1-a.txt' },
	{
		resource: 'testRun',
		operation: 'getAll',
		returnAll: false,
		limit: 5,
		testRunQuery: 'status:failed',
	},
	{ resource: 'testRun', operation: 'get', testRunId: { __rl: true, mode: 'id', value: 'R 1' } },
	{
		resource: 'testRun',
		operation: 'create',
		newTestRunId: 'R1',
		template: 'Empty',
		testRunFields: { title: 'T', status: 'open' },
	},
	{
		resource: 'testRun',
		operation: 'update',
		testRunId: 'P/R1',
		testRunUpdateFields: { title: 'T' },
	},
	{ resource: 'testRun', operation: 'delete', testRunId: 'R1' },
	{ resource: 'testRun', operation: 'importXUnit', testRunId: 'R1', binaryPropertyName: 'data' },
	{ resource: 'testRecord', operation: 'getAll', testRunId: 'R1', returnAll: true },
	{
		resource: 'testRecord',
		operation: 'create',
		testRunId: 'R1',
		testCaseId: 'WI-1',
		testResult: 'passed',
		testRecordFields: { comment: 'ok', duration: 1.5 },
	},
	{
		resource: 'testRecord',
		operation: 'update',
		testRunId: 'R1',
		testCaseId: 'Library/TC-1',
		testResult: 'failed',
		iteration: 0,
	},
	{
		resource: 'workItem',
		operation: 'create',
		type: 'task',
		title: 'T',
		customFields: { mappingMode: 'defineBelow', value: { dueDate: '2026-12-31T00:00:00' } },
	},
	{
		resource: 'workItem',
		operation: 'update',
		workItemId: 'WI-1',
		updateFields: {},
		customFields: { mappingMode: 'defineBelow', value: { resolution: 'done' } },
	},
	...['getAll', 'create', 'update', 'delete'].map((operation) => ({
		resource: 'approval',
		operation,
		workItemId: 'WI-1',
		approverId: 'jdoe',
		approvalStatus: 'approved',
		returnAll: true,
	})),
	{ resource: 'testStep', operation: 'getAll', workItemId: 'WI-1' },
	{
		resource: 'testStep',
		operation: 'create',
		workItemId: 'WI-1',
		stepsJson: '[{"step": "a", "expectedResult": "b"}]',
	},
	{
		resource: 'testStep',
		operation: 'update',
		workItemId: 'WI-1',
		stepIndex: 1,
		stepJson: '{"expectedResult": "c"}',
	},
	{ resource: 'testStep', operation: 'delete', workItemId: 'WI-1', deleteStepIndex: '1' },
	{ resource: 'plan', operation: 'getAll', planQuery: 'name:x', returnAll: true },
	{
		resource: 'plan',
		operation: 'create',
		planName: 'Sprint 1',
		newPlanId: 'S1',
		planTemplate: 'P/iteration',
		planFields: { parent: 'R1', startDate: '2026-12-01T00:00:00', dueDate: '2026-12-14' },
	},
	{ resource: 'plan', operation: 'get', planId: 'P/S1' },
	{ resource: 'plan', operation: 'update', planId: 'S1', planUpdateFields: { name: 'Sprint 2' } },
	{ resource: 'plan', operation: 'delete', planId: 'S1' },
	{ resource: 'plan', operation: 'addWorkItems', planId: 'S1', planWorkItems: 'WI-1, Q/WI-2' },
	{ resource: 'plan', operation: 'removeWorkItems', planId: 'S1', planWorkItems: ['WI-1'] },
	{ resource: 'hyperlink', operation: 'getAll', workItemId: 'WI-1' },
	{
		resource: 'hyperlink',
		operation: 'create',
		workItemId: 'WI-1',
		hyperlinkUri: 'https://issues.example.com/1',
		hyperlinkRole: 'ref_ext',
	},
	{
		resource: 'hyperlink',
		operation: 'delete',
		workItemId: 'WI-1',
		hyperlinkUri: 'https://issues.example.com/1',
	},
	...['getAll', 'get', 'create', 'download', 'delete'].map((operation) => ({
		resource: 'attachment',
		operation,
		parent: 'testRun',
		testRunId: 'R1',
		attachmentId: 'P/R1/1-a.txt',
		binaryPropertyName: 'data',
		returnAll: true,
	})),
	...['getAll', 'create', 'update'].map((operation) => ({
		resource: 'comment',
		operation,
		parent: 'testRun',
		testRunId: 'R1',
		commentId: '1',
		text: 'x',
		resolved: true,
		returnAll: true,
	})),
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
	await trigger.poll.call(context({ ...parameters, watch: 'testRun' }, requests, { staticData }));
	await trigger.poll.call(context({ ...parameters, watch: 'document' }, requests, { staticData }));
	const { listSearch, loadOptions, resourceMapping } = new Polarion().methods;
	for (const method of [
		...Object.values(listSearch),
		...Object.values(loadOptions),
		...Object.values(resourceMapping),
	]) {
		await method.call(context({}, requests));
	}

	assert.ok(requests.length >= runs.length + 4 + 12);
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

test('inputs of another parent or a stale field stop before any change in Polarion', async () => {
	const cases = [
		[{ resource: 'testRun', operation: 'delete', testRunId: 'Q/R1' }, /not in project P/],
		[
			{ resource: 'testRun', operation: 'create', template: 'Q/xUnit' },
			/template "Q\/xUnit" is not in project P/,
		],
		[
			{
				resource: 'testRun',
				operation: 'create',
				newTestRunId: 'R1',
				testRunFields: { attributesJson: '{"id":"R2"}' },
			},
			/set twice/,
		],
		[
			{
				resource: 'attachment',
				operation: 'delete',
				workItemId: 'WI-1',
				attachmentId: 'P/WI-2/1-a.txt',
			},
			/not an attachment of work item P\/WI-1/,
		],
		[
			{
				resource: 'workItem',
				operation: 'create',
				type: 'task',
				title: 'T',
				customFields: { mappingMode: 'defineBelow', value: { gone: 'x' } },
			},
			/Custom field gone is not a field of work item type task/,
		],
		[
			{
				resource: 'plan',
				operation: 'create',
				newPlanId: 'S1',
				planName: 'Sprint 1',
				planFields: { attributesJson: '{"name": "Sprint 2"}' },
			},
			/Set name either in Custom Attributes \(JSON\) or in a field/,
		],
		[
			{ resource: 'plan', operation: 'update', planId: 'S1', planUpdateFields: { name: ' ' } },
			/A plan needs a name/,
		],
		[
			{ resource: 'plan', operation: 'create', planName: ' ', planTemplate: 'release' },
			/A plan needs a name/,
		],
		[
			{
				resource: 'plan',
				operation: 'update',
				planId: 'S1',
				planUpdateFields: { attributesJson: '{"status": null}' },
			},
			/A plan needs a status/,
		],
	];
	for (const [parameters, message] of cases) {
		const requests = [];
		await assert.rejects(
			new Polarion().execute.call(context({ project, ...parameters }, requests)),
			message,
			JSON.stringify(parameters),
		);
		assert.deepEqual(
			requests.filter((r) => r.method !== 'GET').map((r) => `${r.method} ${r.url}`),
			[],
		);
	}
});

test('Plan Update clears a field that is empty', async () => {
	const requests = [];
	const parameters = {
		project,
		resource: 'plan',
		operation: 'update',
		planId: 'S1',
		planUpdateFields: { description: null, dueDate: '', startDate: '2026-12-01' },
	};
	await new Polarion().execute.call(context(parameters, requests));
	const patch = requests.find((r) => r.method === 'PATCH');
	assert.deepEqual(patch.body.data.attributes, {
		description: null,
		dueDate: null,
		startDate: '2026-12-01',
	});
});
