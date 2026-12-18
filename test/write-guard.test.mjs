import assert from 'node:assert/strict';
import test from 'node:test';
import { Polarion } from '../dist/nodes/Polarion/Polarion.node.js';

/**
 * Context with a small Polarion double: `server.get(path)` answers a GET, `server.patch(path, body)` stores a
 * PATCH. `afterFirstRead` runs once after the first GET, as a change by someone else.
 */
function context(parameters, server, current = {}) {
	const requests = [];
	let reads = 0;
	return {
		requests,
		getInputData: () => [{ json: {} }],
		getNodeParameter: (name, a, b) => {
			const value = name in parameters ? parameters[name] : typeof a === 'number' ? b : a;
			return value && typeof value === 'object' && '__rl' in value ? value.value : value;
		},
		getCurrentNodeParameter: (name) => current[name],
		getCredentials: async () => ({ url: 'https://alm.example.com/polarion', accessToken: 't' }),
		getNode: () => ({ name: 'Polarion', type: 'polarion', typeVersion: 1, parameters }),
		continueOnFail: () => false,
		helpers: {
			httpRequestWithAuthentication: async (_name, options) => {
				requests.push(options);
				const path = new URL(options.url).pathname.replace('/polarion/rest/v1', '');
				if (options.method === 'GET') {
					if (server.failReadAfterWrite && requests.some((r) => r.method !== 'GET')) {
						return { statusCode: 403, body: { errors: [{ status: '403', title: 'Forbidden' }] } };
					}
					const body = { data: server.get(path) };
					if (++reads === 1) server.afterFirstRead?.();
					return { statusCode: 200, body: structuredClone(body) };
				}
				if (options.method === 'PATCH') {
					if (server.patchStatus) return { statusCode: server.patchStatus, body: '' };
					server.patch(path, structuredClone(options.body.data));
					return { statusCode: 204, body: '' };
				}
				if (options.method === 'POST')
					return { statusCode: 201, body: { data: [server.post?.()] } };
				throw new Error(`unexpected ${options.method} ${path}`);
			},
			returnJsonArray: (items) => items.map((json) => ({ json })),
		},
	};
}

const project = { __rl: true, mode: 'id', value: 'P' };

test('Hyperlink Add keeps a hyperlink that someone else added in between', async () => {
	const a = { role: 'ref_ext', uri: 'https://a.example' };
	const b = { role: 'ref_ext', uri: 'https://b.example' };
	let hyperlinks = [a];
	const server = {
		get: () => ({ type: 'workitems', id: 'P/WI-1', attributes: { hyperlinks } }),
		patch: (_path, data) => (hyperlinks = data.attributes.hyperlinks),
		afterFirstRead: () => (hyperlinks = [a, b]),
	};
	const parameters = {
		project,
		resource: 'hyperlink',
		operation: 'create',
		workItemId: 'WI-1',
		hyperlinkUri: 'https://c.example',
		hyperlinkRole: 'ref_ext',
	};
	const [output] = await new Polarion().execute.call(context(parameters, server));
	assert.deepEqual(
		hyperlinks.map((h) => h.uri),
		['https://a.example', 'https://b.example', 'https://c.example'],
	);
	// One output item for the added hyperlink, not one for each hyperlink of the work item
	assert.deepEqual(
		output.map((o) => o.json.uri),
		['https://c.example'],
	);
});

test('Test Step Add returns only the added steps', async () => {
	const step = (index, text) => ({
		type: 'teststeps',
		id: `P/WI-1/${index}`,
		attributes: { keys: ['step'], values: [{ type: 'text/html', value: text }] },
	});
	let steps = [step(1, 'Open'), step(2, 'Check')];
	const server = {
		get: () => steps,
		post: () => {
			steps = [...steps, step(3, 'Close')];
			return step(3, 'Close');
		},
	};
	const parameters = {
		project,
		resource: 'testStep',
		operation: 'create',
		workItemId: 'WI-1',
		stepsJson: '[{"step": "Close"}]',
	};
	const [output] = await new Polarion().execute.call(context(parameters, server));
	assert.deepEqual(
		output.map((o) => o.json),
		[{ id: 'P/WI-1/3', index: 3, step: 'Close' }],
	);
});

test('Hyperlink Remove keeps a hyperlink that someone else added in between', async () => {
	const a = { role: 'ref_ext', uri: 'https://a.example' };
	const b = { role: 'ref_ext', uri: 'https://b.example' };
	let hyperlinks = [a];
	const server = {
		get: () => ({ type: 'workitems', id: 'P/WI-1', attributes: { hyperlinks } }),
		patch: (_path, data) => (hyperlinks = data.attributes.hyperlinks),
		afterFirstRead: () => (hyperlinks = [a, b]),
	};
	const parameters = {
		project,
		resource: 'hyperlink',
		operation: 'delete',
		workItemId: 'WI-1',
		hyperlinkUri: 'https://a.example',
		hyperlinkRole: '',
	};
	const [[result]] = await new Polarion().execute.call(context(parameters, server));
	assert.deepEqual(hyperlinks, [b]);
	assert.equal(result.json.removed, 1);
});

test('Hyperlink Remove counts nothing when someone else removed the URL in between', async () => {
	const a = { role: 'ref_ext', uri: 'https://a.example' };
	let hyperlinks = [a];
	const server = {
		get: () => ({ type: 'workitems', id: 'P/WI-1', attributes: { hyperlinks } }),
		patch: (_path, data) => (hyperlinks = data.attributes.hyperlinks),
		afterFirstRead: () => (hyperlinks = []),
	};
	const parameters = {
		project,
		resource: 'hyperlink',
		operation: 'delete',
		workItemId: 'WI-1',
		hyperlinkUri: 'https://a.example',
		hyperlinkRole: '',
	};
	const [[result]] = await new Polarion().execute.call(context(parameters, server));
	assert.equal(result.json.removed, 0);
});

test('Test Step Update stops when the step changed in between, such as after a delete above it', async () => {
	const html = (value) => ({ type: 'text/html', value });
	let step = { keys: ['step', 'expectedResult'], values: [html('Log in'), html('Logged in')] };
	const server = {
		get: () => ({ type: 'teststeps', id: 'P/WI-1/2', attributes: step }),
		patch: (_path, data) => (step = data.attributes),
		// Someone deletes step 1: index 2 is now the next step
		afterFirstRead: () => (step = { ...step, values: [html('Log out'), html('Logged out')] }),
	};
	const parameters = {
		project,
		resource: 'testStep',
		operation: 'update',
		workItemId: 'WI-1',
		stepIndex: 2,
		stepJson: '{"expectedResult": "The start page shows"}',
	};
	const ctx = context(parameters, server);
	await assert.rejects(
		new Polarion().execute.call(ctx),
		/Step 2 changed before the update.*check the step index/,
	);
	assert.deepEqual(
		ctx.requests.filter((r) => r.method === 'PATCH'),
		[],
	);
	assert.deepEqual(
		step.values.map((v) => v.value),
		['Log out', 'Logged out'],
	);
});

test('a guarded write is not sent again after a failed PATCH', async () => {
	let hyperlinks = [];
	const server = {
		get: () => ({ type: 'workitems', id: 'P/WI-1', attributes: { hyperlinks } }),
		patch: (_path, data) => (hyperlinks = data.attributes.hyperlinks),
		patchStatus: 503,
	};
	const parameters = {
		project,
		resource: 'hyperlink',
		operation: 'create',
		workItemId: 'WI-1',
		hyperlinkUri: 'https://c.example',
		hyperlinkRole: 'ref_ext',
	};
	const ctx = context(parameters, server);
	await assert.rejects(new Polarion().execute.call(ctx));
	assert.equal(ctx.requests.filter((r) => r.method === 'PATCH').length, 1);
});

test('a write that worked does not fail the item when the read after it fails', async () => {
	let hyperlinks = [];
	const server = {
		get: () => ({ type: 'workitems', id: 'P/WI-1', attributes: { hyperlinks } }),
		patch: (_path, data) => (hyperlinks = data.attributes.hyperlinks),
		post: () => ({ type: 'workitem_approvals', id: 'P/WI-1/jdoe' }),
		failReadAfterWrite: true,
	};
	const link = {
		project,
		resource: 'hyperlink',
		operation: 'create',
		workItemId: 'WI-1',
		hyperlinkUri: 'https://c.example',
		hyperlinkRole: 'ref_ext',
	};
	const [[added]] = await new Polarion().execute.call(context(link, server));
	assert.equal(added.json.uri, 'https://c.example');
	const approver = {
		project,
		resource: 'approval',
		operation: 'create',
		workItemId: 'WI-1',
		approverId: 'jdoe',
	};
	const [[approval]] = await new Polarion().execute.call(context(approver, server));
	assert.equal(approval.json.id, 'P/WI-1/jdoe');
});

test('Test Step Delete needs a step index', async () => {
	const server = { get: () => ({}), patch: () => {} };
	const parameters = {
		project,
		resource: 'testStep',
		operation: 'delete',
		workItemId: 'WI-1',
		deleteStepIndex: '',
	};
	const ctx = context(parameters, server);
	await assert.rejects(new Polarion().execute.call(ctx), /Enter the number of the step/);
	assert.deepEqual(ctx.requests, []);
});

test('the comment list does not load a test run of another project', async () => {
	const server = { get: () => [], patch: () => {} };
	const ctx = context({}, server, { project: 'P', parent: 'testRun', testRunId: 'Other/Run' });
	assert.deepEqual(await new Polarion().methods.loadOptions.getComments.call(ctx), []);
	assert.deepEqual(ctx.requests, []);
});

test('Hyperlink Add stops with a message when the hyperlinks keep changing', async () => {
	let n = 0;
	const server = {
		// Someone else adds a hyperlink before every read
		get: () => ({
			type: 'workitems',
			id: 'P/WI-1',
			attributes: { hyperlinks: [{ role: 'ref_ext', uri: `https://x.example/${n++}` }] },
		}),
		patch: () => {},
	};
	const parameters = {
		project,
		resource: 'hyperlink',
		operation: 'create',
		workItemId: 'WI-1',
		hyperlinkUri: 'https://c.example',
		hyperlinkRole: 'ref_ext',
	};
	const ctx = context(parameters, server);
	await assert.rejects(new Polarion().execute.call(ctx), /changed while the node wrote it/);
	assert.deepEqual(
		ctx.requests.filter((r) => r.method === 'PATCH'),
		[],
	);
});
