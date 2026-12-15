// Smoke test against a real Polarion. It creates, changes and deletes one work item.
// Use a test server only:
//   POLARION_URL=http://localhost:8612 POLARION_TOKEN=... POLARION_PROJECT=drivepilot \
//   npm run build && npm run test:integration
// Optional: POLARION_TYPE (work item type to create, default task), POLARION_LINK_TARGET (work item ID to link to).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Polarion } from '../../dist/nodes/Polarion/Polarion.node.js';
import { PolarionTrigger } from '../../dist/nodes/PolarionTrigger/PolarionTrigger.node.js';

const { POLARION_URL, POLARION_TOKEN, POLARION_PROJECT } = process.env;
const skip =
	!(POLARION_URL && POLARION_TOKEN && POLARION_PROJECT) &&
	'set POLARION_URL, POLARION_TOKEN and POLARION_PROJECT';
const TYPE = process.env.POLARION_TYPE || 'task';

/** The part of n8n's request helper the nodes use, on fetch */
async function httpRequest(options) {
	const url = new URL(options.url);
	for (const [key, value] of Object.entries(options.qs ?? {}))
		url.searchParams.set(key, String(value));
	const response = await fetch(url, {
		method: options.method,
		headers: {
			...options.headers,
			Authorization: `Bearer ${POLARION_TOKEN}`,
			...(options.body ? { 'Content-Type': 'application/json' } : {}),
		},
		body: options.body ? JSON.stringify(options.body) : undefined,
	});
	const text = await response.text();
	let body = text;
	try {
		body = text ? JSON.parse(text) : '';
	} catch {}
	return { statusCode: response.status, body };
}

function context(parameters, { staticData = {}, mode = 'trigger' } = {}) {
	const get = (name, fallback) => {
		const value = name in parameters ? parameters[name] : fallback;
		return value && typeof value === 'object' && '__rl' in value ? value.value : value;
	};
	return {
		getInputData: () => [{ json: {} }],
		getNodeParameter: (name, a, b) => get(name, typeof a === 'number' ? b : a),
		getCredentials: async () => ({ url: POLARION_URL, accessToken: POLARION_TOKEN }),
		getNode: () => ({
			name: 'Polarion',
			type: 'n8n-nodes-polarion.polarion',
			typeVersion: 1,
			parameters,
		}),
		continueOnFail: () => false,
		getMode: () => mode,
		getWorkflowStaticData: () => staticData,
		helpers: {
			httpRequestWithAuthentication: (_name, options) => httpRequest(options),
			returnJsonArray: (items) => items.map((json) => ({ json })),
		},
	};
}

const project = { __rl: true, mode: 'id', value: POLARION_PROJECT };
const run = async (parameters) =>
	(await new Polarion().execute.call(context({ project, ...parameters })))[0].map((i) => i.json);

test('every action of the node works on the server', { skip }, async () => {
	const projects = await run({ resource: 'project', operation: 'getAll', returnAll: true });
	assert.ok(
		projects.some((p) => p.id === POLARION_PROJECT),
		'project in Get Many',
	);

	const [created] = await run({
		resource: 'workItem',
		operation: 'create',
		type: TYPE,
		title: 'n8n smoke test',
		additionalFields: { description: '<p>From the n8n smoke test</p>' },
	});
	assert.match(created.id, new RegExp(`^${POLARION_PROJECT}/`));
	try {
		const [updated] = await run({
			resource: 'workItem',
			operation: 'update',
			workItemId: created.id,
			updateFields: { title: 'n8n smoke test (updated)' },
		});
		assert.equal(updated.title, 'n8n smoke test (updated)');

		const [comment] = await run({
			resource: 'comment',
			operation: 'create',
			workItemId: created.id,
			text: '<p>Comment</p>',
			commentTitle: '',
		});
		assert.match(comment.id, /\/\d+$/);

		if (process.env.POLARION_LINK_TARGET) {
			const [link] = await run({
				resource: 'linkedWorkItem',
				operation: 'create',
				workItemId: created.id,
				role: 'relates_to',
				targetWorkItemId: process.env.POLARION_LINK_TARGET,
			});
			assert.match(link.id, /relates_to/);
		}

		const found = await run({
			resource: 'workItem',
			operation: 'getAll',
			query: `id:${created.id.split('/')[1]}`,
			returnAll: true,
			output: 'selected',
			fields: 'title',
		});
		assert.deepEqual(found, [{ id: created.id, title: 'n8n smoke test (updated)' }]);
	} finally {
		assert.deepEqual(
			await run({ resource: 'workItem', operation: 'delete', workItemId: created.id }),
			[{ deleted: true, id: created.id }],
		);
	}
	await assert.rejects(
		run({ resource: 'workItem', operation: 'get', workItemId: created.id }),
		/not found/i,
	);
});

test('the trigger emits a changed work item once', { skip }, async () => {
	const trigger = new PolarionTrigger();
	const staticData = {};
	const poll = () =>
		trigger.poll.call(context({ project, simplify: true, options: {} }, { staticData }));

	assert.equal(await poll(), null, 'first poll only sets the checkpoint');
	const [created] = await run({
		resource: 'workItem',
		operation: 'create',
		type: TYPE,
		title: 'n8n trigger test',
	});
	try {
		// Polarion indexes the change asynchronously
		let emitted = [];
		for (
			let attempt = 0;
			attempt < 10 && !emitted.some((i) => i.json.id === created.id);
			attempt++
		) {
			await new Promise((resolve) => setTimeout(resolve, 2000));
			emitted = emitted.concat((await poll())?.[0] ?? []);
		}
		assert.equal(
			emitted.filter((i) => i.json.id === created.id).length,
			1,
			'created item emitted once',
		);
		assert.equal(
			((await poll())?.[0] ?? []).filter((i) => i.json.id === created.id).length,
			0,
			'not again',
		);

		const sample = await trigger.poll.call(
			context({ project, simplify: true, options: {} }, { staticData: {}, mode: 'manual' }),
		);
		assert.ok(sample[0].length > 0 && sample[0].length <= 5, 'manual mode returns a sample');
	} finally {
		await run({ resource: 'workItem', operation: 'delete', workItemId: created.id });
	}
});
