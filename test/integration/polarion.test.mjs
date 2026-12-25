// Smoke test against a real Polarion. It creates, changes and deletes one work item.
// Use a test server only:
//   POLARION_URL=http://localhost:8612 POLARION_TOKEN=... POLARION_PROJECT=drivepilot \
//   pnpm run build && pnpm run test:integration
// Optional: POLARION_TYPE (work item type to create, default task), POLARION_LINK_TARGET (work item ID to link to),
// POLARION_DOCUMENT_TYPE (document type, default the first of the project), POLARION_TEST_CASE_TYPE (default
// testcase), POLARION_VERSION (for example 2304; default 2612): the version decides which operations the test
// expects to work.
// The document test creates documents named n8n-test-<time>; the REST API cannot delete documents.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { Polarion } from '../../dist/nodes/Polarion/Polarion.node.js';
import { PolarionTrigger } from '../../dist/nodes/PolarionTrigger/PolarionTrigger.node.js';

const { POLARION_URL, POLARION_TOKEN, POLARION_PROJECT } = process.env;
const skip =
	!(POLARION_URL && POLARION_TOKEN && POLARION_PROJECT) &&
	'set POLARION_URL, POLARION_TOKEN and POLARION_PROJECT';
const TYPE = process.env.POLARION_TYPE || 'task';
const VERSION = Number(process.env.POLARION_VERSION || 2612);

/** The part of n8n's request helper the nodes use, on fetch */
async function httpRequest(options) {
	const url = new URL(options.url);
	for (const [key, value] of Object.entries(options.qs ?? {}))
		url.searchParams.set(key, String(value));
	const json = options.json !== false;
	const response = await fetch(url, {
		method: options.method,
		headers: {
			...(options.body && json ? { 'Content-Type': 'application/json' } : {}),
			...options.headers,
			Authorization: `Bearer ${POLARION_TOKEN}`,
		},
		body: options.body ? (json ? JSON.stringify(options.body) : options.body) : undefined,
	});
	const headers = Object.fromEntries(response.headers);
	if (options.encoding === 'arraybuffer') {
		return { statusCode: response.status, body: await response.arrayBuffer(), headers };
	}
	const text = await response.text();
	let body = text;
	try {
		// Like n8n: without `json` the body stays text
		body = text && json ? JSON.parse(text) : text;
	} catch {}
	return { statusCode: response.status, body, headers };
}

const SAMPLE = {
	fileName: 'sample.docx',
	mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
	data: readFileSync(new URL('../fixtures/sample.docx', import.meta.url)),
};

function context(parameters, { staticData = {}, mode = 'trigger', file = SAMPLE } = {}) {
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
		getCurrentNodeParameter: (name) => get(name),
		helpers: {
			httpRequestWithAuthentication: (_name, options) => httpRequest(options),
			returnJsonArray: (items) => items.map((json) => ({ json })),
			assertBinaryData: () => ({ fileName: file.fileName, mimeType: file.mimeType }),
			getBinaryDataBuffer: async () => file.data,
			prepareBinaryData: async (data, fileName, mimeType) => ({ data, fileName, mimeType }),
		},
	};
}

const project = { __rl: true, mode: 'id', value: POLARION_PROJECT };
const node = new Polarion();
const load = (method, parameters = {}, filter) =>
	(
		node.methods.loadOptions[method] ??
		node.methods.listSearch[method] ??
		node.methods.resourceMapping[method]
	).call(context({ project, ...parameters }), filter);
const runItems = async (parameters, options) =>
	(await new Polarion().execute.call(context({ project, ...parameters }, options)))[0];
const run = async (parameters, options) => (await runItems(parameters, options)).map((i) => i.json);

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

test(
	'links, comments, users, workflow actions and the work item picker work',
	{ skip },
	async () => {
		const title = `n8n related ${Date.now()}`;
		const create = async (suffix) =>
			(
				await run({
					resource: 'workItem',
					operation: 'create',
					type: TYPE,
					title: `${title} ${suffix}`,
					additionalFields: { description: '<p>Line &amp; one</p><p>two</p>' },
				})
			)[0];
		const source = await create('source');
		const target = await create('target');
		const short = (item) => item.id.split('/')[1];
		try {
			// Create returns the whole work item
			assert.equal(source.title, `${title} source`);
			const [plain] = await run({
				resource: 'workItem',
				operation: 'get',
				workItemId: { __rl: true, mode: 'list', value: short(source) },
				output: 'text',
			});
			assert.equal(plain.description, 'Line & one\ntwo');

			// Polarion indexes new work items asynchronously
			let picked = [];
			for (let attempt = 0; attempt < 10 && picked.length < 2; attempt++) {
				picked = (await node.methods.listSearch.searchWorkItems.call(context({ project }), title))
					.results;
				if (picked.length < 2) await new Promise((resolve) => setTimeout(resolve, 2000));
			}
			assert.deepEqual(picked.map((p) => p.value).sort(), [source.id, target.id].sort());
			// An exact ID comes first
			const [top] = (
				await node.methods.listSearch.searchWorkItems.call(context({ project }), short(source))
			).results;
			assert.equal(top.value, source.id);
			const sorted = await run({
				resource: 'workItem',
				operation: 'getAll',
				query: `title:"${title}"`,
				returnAll: true,
				output: 'selected',
				fields: 'title',
				readOptions: { sort: '-id' },
			});
			assert.deepEqual(
				sorted.map((w) => w.id),
				[source.id, target.id].sort().reverse(),
			);

			const link = {
				resource: 'linkedWorkItem',
				workItemId: short(source),
				role: 'relates_to',
				targetWorkItemId: { __rl: true, mode: 'list', value: short(target) },
			};
			await run({ ...link, operation: 'create', suspect: true });
			const outgoing = await run({
				...link,
				operation: 'getAll',
				direction: 'outgoing',
				returnAll: true,
			});
			assert.equal(outgoing.length, 1);
			assert.equal(outgoing[0].suspect, true);
			assert.equal(outgoing[0].relationships.workItem, target.id);
			if (VERSION >= 2512) {
				const incoming = await run({
					...link,
					workItemId: short(target),
					operation: 'getAll',
					direction: 'incoming',
					returnAll: true,
				});
				assert.equal(incoming.length, 1);
			}
			await run({ ...link, operation: 'delete' });
			assert.deepEqual(
				await run({ ...link, operation: 'getAll', direction: 'outgoing', returnAll: true }),
				[],
			);

			const comment = { resource: 'comment', workItemId: short(source) };
			const [first] = await run({
				...comment,
				operation: 'create',
				text: '<p>Question</p>',
				commentTitle: '',
			});
			const firstId = first.id.split('/').pop();
			const options = await load('getComments', { workItemId: short(source) });
			assert.deepEqual(options, [{ name: 'Question', value: firstId }]);
			await run({
				...comment,
				operation: 'create',
				text: '<p>Answer</p>',
				commentTitle: '',
				replyTo: firstId,
			});
			const [resolved] = await run({
				...comment,
				operation: 'update',
				commentId: firstId,
				resolved: true,
			});
			assert.equal(resolved.resolved, true);
			const [reopened] = await run({
				...comment,
				operation: 'update',
				commentId: firstId,
				resolved: false,
			});
			// Polarion 2304 leaves out `resolved` when it is false
			assert.notEqual(reopened.resolved, true);
			await assert.rejects(
				run({
					...comment,
					operation: 'update',
					commentId: `${target.id}/${firstId}`,
					resolved: true,
				}),
				/is not a comment of work item/,
			);
			const comments = await run({
				...comment,
				operation: 'getAll',
				returnAll: true,
				output: 'text',
			});
			assert.deepEqual(
				comments.map((c) => c.text),
				['Question', 'Answer'],
			);
			assert.equal(comments[1].relationships.parentComment, first.id);

			const users = await run({
				resource: 'user',
				operation: 'getAll',
				returnAll: true,
				userQuery: '',
			});
			assert.ok(users.length > 0);
			const [user] = await run({
				resource: 'user',
				operation: 'get',
				userId: { __rl: true, mode: 'list', value: users[0].id },
			});
			assert.equal(user.id, users[0].id);
			assert.ok((await load('getUsers')).some((u) => u.value === users[0].id));
			// A full name finds the user, also in the middle of the name
			const named = users.find((u) => String(u.name ?? '').includes(' '));
			if (named) {
				const search = (text) =>
					node.methods.listSearch.searchUsers.call(context({ project }), text);
				assert.ok((await search(named.name)).results.some((u) => u.value === named.id));
				const tail = named.name.split(' ').pop().slice(1);
				assert.ok((await search(tail)).results.some((u) => u.value === named.id));
			}

			if (VERSION >= 2310) {
				const actions = await load('getWorkflowActions', { workItemId: short(source) });
				const free = actions.filter((a) => !a.description.includes('Needs:'));
				assert.ok(free.length > 0, 'workflow actions without required fields');
				const [before] = await run({
					resource: 'workItem',
					operation: 'get',
					workItemId: short(source),
				});
				const [after] = await run({
					resource: 'workItem',
					operation: 'update',
					workItemId: short(source),
					updateFields: { workflowAction: free[0].value },
				});
				assert.notEqual(after.status, before.status, `action ${free[0].value}`);
			}
		} finally {
			for (const item of [source, target]) {
				await run({ resource: 'workItem', operation: 'delete', workItemId: item.id });
			}
		}
	},
);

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

test('the lists of the editor come from the project', { skip }, async () => {
	const types = (await load('getWorkItemTypes')).map((o) => o.value);
	assert.ok(types.includes(TYPE), `work item type ${TYPE} in ${types}`);
	for (const method of [
		'getStatuses',
		'getPriorities',
		'getSeverities',
		'getLinkRoles',
		'getDocumentTypes',
		'getDocumentStatuses',
	]) {
		const options = await load(method, { type: TYPE });
		assert.ok(options.length > 0 && options.every((o) => o.name && o.value), method);
	}
	const spaces = (await load('searchSpaces')).results.map((r) => r.value);
	assert.ok(spaces.includes('_default'), `spaces ${spaces}`);
	if (VERSION >= 2512) {
		const documents = (await load('searchAllDocuments')).results;
		assert.ok(
			documents.every((d) => /^[^/]+\/[^/]+$/.test(d.value)),
			'space/name',
		);
	} else {
		await assert.rejects(load('searchDocuments', { space: '_default' }), /from version 2512 on/);
	}
});

test('documents and their parts', { skip }, async () => {
	const name = `n8n-test-${Date.now()}`;
	const documentType =
		process.env.POLARION_DOCUMENT_TYPE || (await load('getDocumentTypes'))[0].value;
	const space = { __rl: true, mode: 'id', value: '_default' };
	const documentName = { __rl: true, mode: 'name', value: name };
	const [created] = await run({
		resource: 'document',
		operation: 'create',
		space,
		newDocumentName: name,
		documentTitle: 'n8n test document',
		documentType,
		documentFields: {},
	});
	assert.equal(created.id, `${POLARION_PROJECT}/_default/${name}`);
	assert.equal(created.title, 'n8n test document');

	const [updated] = await run({
		resource: 'document',
		operation: 'update',
		space,
		documentName,
		documentUpdateFields: { title: 'n8n test document (updated)' },
	});
	assert.equal(updated.title, 'n8n test document (updated)');

	// A new work item in the document shows at its end
	const [item] = await run({
		resource: 'workItem',
		operation: 'create',
		type: TYPE,
		title: 'n8n document item',
		additionalFields: { document: { __rl: true, mode: 'path', value: `_default/${name}` } },
	});
	const shortId = item.id.split('/')[1];
	const parts = () =>
		run({ resource: 'documentPart', operation: 'getAll', space, documentName, returnAll: true });
	let all = await parts();
	assert.equal(all.at(-1).id, `${POLARION_PROJECT}/_default/${name}/workitem_${shortId}`);
	const [part] = await run({
		resource: 'documentPart',
		operation: 'get',
		space,
		documentName,
		partId: { __rl: true, mode: 'id', value: `workitem_${shortId}` },
	});
	assert.equal(part.type, 'workitem');
	await assert.rejects(
		run({
			resource: 'documentPart',
			operation: 'get',
			space,
			documentName,
			partId: { __rl: true, mode: 'id', value: `${POLARION_PROJECT}/_default/other/polarion_1` },
		}),
		/is not in document/,
	);

	const heading = {
		resource: 'documentPart',
		operation: 'create',
		space,
		documentName,
		partType: 'heading',
		headingText: 'Chapter',
		level: 1,
		position: 'before',
		referencePart: { __rl: true, mode: 'id', value: `workitem_${shortId}` },
	};
	if (VERSION < 2606) {
		await assert.rejects(run(heading), /not supported/);
		await run({ resource: 'workItem', operation: 'delete', workItemId: item.id });
		return;
	}
	const [created2] = await run(heading);
	await run({
		resource: 'documentPart',
		operation: 'create',
		space,
		documentName,
		partType: 'normal',
		content: '<p>Closing text</p>',
		position: 'end',
	});
	all = await parts();
	const headingIndex = all.findIndex((p) => p.id === created2.id);
	assert.equal(
		all[headingIndex + 1].id.split('/').pop(),
		`workitem_${shortId}`,
		'heading before item',
	);
	assert.equal(all.at(-1).type, 'normal');
	assert.match(all.at(-1).content, /Closing text/);

	// The second work item goes to the end; the move puts the first one after it
	const [second] = await run({
		resource: 'workItem',
		operation: 'create',
		type: TYPE,
		title: 'n8n document item 2',
		additionalFields: { document: { __rl: true, mode: 'path', value: `_default/${name}` } },
	});
	await run({
		resource: 'documentPart',
		operation: 'move',
		space,
		documentName,
		partId: { __rl: true, mode: 'id', value: `workitem_${shortId}` },
		parentPart: { __rl: true, mode: 'list', value: created2.id.split('/').pop() },
		position: 'end',
	});
	all = await parts();
	assert.equal(all.at(-1).id.split('/').pop(), `workitem_${shortId}`, 'item moved to the end');

	assert.deepEqual(
		await run({
			resource: 'documentPart',
			operation: 'delete',
			space,
			documentName,
			partId: { __rl: true, mode: 'list', value: created2.id.split('/').pop() },
		}),
		[{ deleted: true, id: created2.id }],
	);
	assert.ok(!(await parts()).some((p) => p.id === created2.id), 'deleted');
	await run({ resource: 'workItem', operation: 'delete', workItemId: item.id });
	await run({ resource: 'workItem', operation: 'delete', workItemId: second.id });

	// Word import: headings of the file become headings of the document
	const imported = `${name}-word`;
	const [document] = await run({
		resource: 'document',
		operation: 'importWord',
		space,
		newDocumentName: imported,
		documentTitle: 'n8n Word import',
		documentType,
		binaryPropertyName: 'data',
		importOptions: {},
	});
	assert.equal(document.id, `${POLARION_PROJECT}/_default/${imported}`);
	const importedParts = await run({
		resource: 'documentPart',
		operation: 'getAll',
		space,
		documentName: { __rl: true, mode: 'name', value: imported },
		returnAll: true,
	});
	assert.deepEqual(
		importedParts.filter((p) => p.type === 'heading').map((p) => [p.headingText, p.level]),
		[
			['Introduction', 1],
			['Requirements', 2],
			['Tests', 1],
		],
	);
	assert.ok(importedParts.some((p) => /brake within 200 ms/.test(p.content ?? '')));
});

test('attachments of a work item', { skip }, async () => {
	const [workItem] = await run({
		resource: 'workItem',
		operation: 'create',
		type: TYPE,
		title: `n8n attachment ${Date.now()}`,
		additionalFields: {},
	});
	const file = { fileName: 'notes.txt', mimeType: 'text/plain', data: Buffer.from('Ä test file') };
	const workItemId = workItem.id;
	try {
		const [uploaded] = await run(
			{
				resource: 'attachment',
				operation: 'create',
				workItemId,
				binaryPropertyName: 'data',
				attachmentOptions: { title: 'Notes' },
			},
			{ file },
		);
		assert.equal(uploaded.fileName, 'notes.txt');
		assert.equal(uploaded.title, 'Notes');
		assert.ok(uploaded.id.startsWith(`${workItemId}/`), uploaded.id);

		const all = await run({
			resource: 'attachment',
			operation: 'getAll',
			workItemId,
			returnAll: true,
		});
		assert.deepEqual(
			all.map((a) => a.id),
			[uploaded.id],
		);
		const options = await load('getAttachments', { workItemId });
		assert.deepEqual(
			options.map((o) => o.name),
			['Notes (notes.txt)'],
		);
		const attachmentId = options[0].value;
		const [read] = await run({
			resource: 'attachment',
			operation: 'get',
			workItemId,
			attachmentId,
		});
		assert.equal(read.id, uploaded.id);

		const [download] = await runItems({
			resource: 'attachment',
			operation: 'download',
			workItemId,
			attachmentId: uploaded.id,
			binaryPropertyName: 'file',
		});
		assert.equal(download.json.fileName, 'notes.txt');
		assert.equal(download.binary.file.fileName, 'notes.txt');
		assert.equal(download.binary.file.data.toString(), 'Ä test file');

		assert.deepEqual(
			await run({ resource: 'attachment', operation: 'delete', workItemId, attachmentId }),
			[{ deleted: true, id: uploaded.id }],
		);
		assert.deepEqual(
			await run({ resource: 'attachment', operation: 'getAll', workItemId, returnAll: true }),
			[],
		);
	} finally {
		await run({ resource: 'workItem', operation: 'delete', workItemId });
	}
});

test(
	'test runs, test records and the xUnit import',
	{ skip: skip || (VERSION < 2310 && 'needs 2310') },
	async () => {
		const stamp = Date.now();
		const [testCase] = await run({
			resource: 'workItem',
			operation: 'create',
			type: process.env.POLARION_TEST_CASE_TYPE || 'testcase',
			title: `n8n test case ${stamp}`,
			additionalFields: {},
		});
		const runIds = [];
		const trigger = new PolarionTrigger();
		const staticData = {};
		const poll = async () =>
			(
				await trigger.poll.call(
					context({ project, simplify: true, watch: 'testRun', options: {} }, { staticData }),
				)
			)?.[0] ?? [];
		assert.deepEqual(await poll(), [], 'first poll only sets the checkpoint');
		try {
			const templates = await load('getTestRunTemplates');
			const xUnit = templates.find((t) => /xunit/i.test(t.value));
			assert.ok(xUnit, `an xUnit template in ${templates.map((t) => t.value)}`);
			for (const method of ['getTestRunStatuses', 'getTestResults']) {
				assert.ok((await load(method)).length > 0, method);
			}

			const [created] = await run({
				resource: 'testRun',
				operation: 'create',
				newTestRunId: `n8n run ${stamp}`,
				template: xUnit.value,
				testRunFields: { title: 'n8n test run' },
			});
			runIds.push(created.id);
			assert.equal(created.id, `${POLARION_PROJECT}/n8n run ${stamp}`);
			assert.equal(created.title, 'n8n test run');
			const testRunId = { __rl: true, mode: 'id', value: `n8n run ${stamp}` };

			const [record] = await run({
				resource: 'testRecord',
				operation: 'create',
				testRunId,
				testCaseId: testCase.id,
				testResult: 'passed',
				testRecordFields: { comment: 'ok', duration: 1.5 },
			});
			assert.equal(record.result, 'passed');
			assert.equal(record.duration, 1.5);

			const [changed] = await run({
				resource: 'testRecord',
				operation: 'update',
				testRunId,
				testCaseId: testCase.id,
				testResult: 'failed',
				iteration: 0,
				testRecordFields: { comment: 'broke' },
			});
			assert.equal(changed.result, 'failed');

			const [updated] = await run({
				resource: 'testRun',
				operation: 'update',
				testRunId,
				testRunUpdateFields: { status: 'inProgress' },
			});
			assert.equal(updated.status, 'inProgress');

			// Comments and attachments of the test run
			const [comment] = await run({
				resource: 'comment',
				operation: 'create',
				parent: 'testRun',
				testRunId,
				text: '<p>Run comment</p>',
				commentTitle: '',
			});
			assert.match(comment.id, new RegExp(`^${POLARION_PROJECT}/n8n run ${stamp}/`));
			const [resolved] = await run({
				resource: 'comment',
				operation: 'update',
				parent: 'testRun',
				testRunId,
				commentId: comment.id,
				resolved: true,
			});
			assert.equal(resolved.resolved, true);
			const log = { fileName: 'build.log', mimeType: 'text/plain', data: Buffer.from('ok\n') };
			const [uploaded] = await run(
				{
					resource: 'attachment',
					operation: 'create',
					parent: 'testRun',
					testRunId,
					binaryPropertyName: 'data',
					attachmentOptions: {},
				},
				{ file: log },
			);
			assert.equal(uploaded.fileName, 'build.log');
			const options = await load('getAttachments', { parent: 'testRun', testRunId });
			assert.deepEqual(
				options.map((o) => o.value),
				[uploaded.id],
			);
			const [file] = await runItems({
				resource: 'attachment',
				operation: 'download',
				parent: 'testRun',
				testRunId,
				attachmentId: uploaded.id,
				binaryPropertyName: 'data',
			});
			assert.equal(Buffer.from(file.binary.data.data).toString(), 'ok\n');
			await run({
				resource: 'attachment',
				operation: 'delete',
				parent: 'testRun',
				testRunId,
				attachmentId: uploaded.id,
			});

			// The trigger sees the new test run once
			let emitted = [];
			for (
				let attempt = 0;
				attempt < 10 && !emitted.some((i) => i.json.id === created.id);
				attempt++
			) {
				await new Promise((resolve) => setTimeout(resolve, 2000));
				emitted = emitted.concat(await poll());
			}
			assert.equal(emitted.filter((i) => i.json.id === created.id).length, 1, 'run emitted once');

			const found = (await load('searchTestRuns', {}, 'n8n')).results;
			assert.ok(
				found.some((r) => r.value === `${POLARION_PROJECT}/n8n run ${stamp}`),
				JSON.stringify(found),
			);

			const xml = `<?xml version="1.0" encoding="UTF-8"?>
<testsuite name="n8n${stamp}" tests="2" failures="1">
	<testcase classname="n8n${stamp}.Suite" name="passes" time="0.5"/>
	<testcase classname="n8n${stamp}.Suite" name="fails" time="0.2"><failure message="expected 1">trace</failure></testcase>
</testsuite>`;
			await run(
				{ resource: 'testRun', operation: 'importXUnit', testRunId, binaryPropertyName: 'data' },
				{ file: { fileName: 'junit.xml', mimeType: 'text/xml', data: Buffer.from(xml) } },
			);
			const records = await run({
				resource: 'testRecord',
				operation: 'getAll',
				testRunId,
				returnAll: true,
			});
			assert.deepEqual(records.map((r) => r.result).sort(), ['failed', 'failed', 'passed']);

			const runs = await run({
				resource: 'testRun',
				operation: 'getAll',
				testRunQuery: `id:n8n\\ run\\ ${stamp}`,
				returnAll: true,
			});
			assert.deepEqual(
				runs.map((r) => r.id),
				[created.id],
			);
		} finally {
			for (const id of runIds) {
				await run({ resource: 'testRun', operation: 'delete', testRunId: id });
			}
			// The import creates a test case per xUnit test case and a defect per failure, named after the suite
			const imported = await run({
				resource: 'workItem',
				operation: 'getAll',
				query: `title:n8n${stamp}*`,
				returnAll: true,
			});
			for (const workItemId of [testCase.id, ...imported.map((w) => w.id)]) {
				await run({ resource: 'workItem', operation: 'delete', workItemId });
			}
		}
	},
);

test('custom fields of a work item type', { skip }, async () => {
	const mapper = await load('getCustomFields', { operation: 'create', type: TYPE });
	if (VERSION < 2512) {
		assert.deepEqual(mapper.fields, []);
		assert.match(mapper.emptyFieldsNotice, /from version 2512 on/);
		return;
	}
	const ids = mapper.fields.map((f) => f.id);
	assert.ok(ids.includes('dueDate'), ids.join(','));
	assert.ok(!ids.includes('title') && !ids.includes('status'), 'own fields left out');
	const options = mapper.fields.filter((f) => f.type === 'options');
	const bool = mapper.fields.find((f) => f.type === 'boolean');
	assert.ok(options.length && options.every((f) => Array.isArray(f.options)), 'options');

	const [created] = await run({
		resource: 'workItem',
		operation: 'create',
		type: TYPE,
		title: `n8n custom fields ${Date.now()}`,
		additionalFields: {},
		customFields: {
			mappingMode: 'defineBelow',
			value: { dueDate: '2026-12-31T00:00:00', ...(bool ? { [bool.id]: true } : {}) },
		},
	});
	try {
		const fields = async () =>
			(
				await run({
					resource: 'workItem',
					operation: 'get',
					workItemId: created.id,
					output: 'selected',
					fields: ['dueDate', bool?.id].filter(Boolean).join(','),
				})
			)[0];
		assert.equal((await fields()).dueDate, '2026-12-31');
		if (bool) assert.equal((await fields())[bool.id], true);
		const update = await load('getCustomFields', { operation: 'update', workItemId: created.id });
		assert.ok(update.fields.some((f) => f.id === 'dueDate'));
		await run({
			resource: 'workItem',
			operation: 'update',
			workItemId: created.id,
			updateFields: {},
			customFields: { mappingMode: 'defineBelow', value: { dueDate: '2027-01-15' } },
		});
		assert.equal((await fields()).dueDate, '2027-01-15');
	} finally {
		await run({ resource: 'workItem', operation: 'delete', workItemId: created.id });
	}
});

test(
	'approvals, test steps, hyperlinks and plans',
	{ skip: skip || (VERSION < 2310 && 'needs 2310') },
	async () => {
		const stamp = Date.now();
		const [workItem] = await run({
			resource: 'workItem',
			operation: 'create',
			type: process.env.POLARION_TEST_CASE_TYPE || 'testcase',
			title: `n8n planning ${stamp}`,
			additionalFields: {},
		});
		const workItemId = workItem.id;
		let planId;
		try {
			// Approvals
			const approverId = {
				__rl: true,
				mode: 'id',
				value: process.env.POLARION_APPROVER || 'admin',
			};
			const [added] = await run({
				resource: 'approval',
				operation: 'create',
				workItemId,
				approverId,
			});
			assert.equal(added.status, 'waiting');
			const [decided] = await run({
				resource: 'approval',
				operation: 'update',
				workItemId,
				approverId,
				approvalStatus: 'approved',
			});
			assert.equal(decided.status, 'approved');
			const approvals = await run({
				resource: 'approval',
				operation: 'getAll',
				workItemId,
				returnAll: true,
			});
			assert.deepEqual(
				approvals.map((a) => a.status),
				['approved'],
			);
			await run({ resource: 'approval', operation: 'delete', workItemId, approverId });
			assert.deepEqual(
				await run({ resource: 'approval', operation: 'getAll', workItemId, returnAll: true }),
				[],
			);

			// Test steps
			const steps = await run({
				resource: 'testStep',
				operation: 'create',
				workItemId,
				stepsJson: JSON.stringify([
					{ step: 'Open the page', expectedResult: 'The page shows' },
					{ step: 'Click Save', expectedResult: 'Saved' },
				]),
			});
			assert.deepEqual(
				steps.map((s) => [s.index, s.step, s.expectedResult]),
				[
					[1, 'Open the page', 'The page shows'],
					[2, 'Click Save', 'Saved'],
				],
			);
			const [changed] = await run({
				resource: 'testStep',
				operation: 'update',
				workItemId,
				stepIndex: 2,
				stepJson: '{"expectedResult": "Saved and closed"}',
			});
			assert.deepEqual([changed.step, changed.expectedResult], ['Click Save', 'Saved and closed']);
			await run({ resource: 'testStep', operation: 'delete', workItemId, deleteStepIndex: '1' });
			assert.deepEqual(
				(await run({ resource: 'testStep', operation: 'getAll', workItemId })).map((s) => s.step),
				['Click Save'],
			);

			// Hyperlinks
			const [role] = await load('getHyperlinkRoles');
			assert.ok(role, 'a hyperlink role');
			const hyperlinkUri = `https://issues.example.com/n8n-${stamp}`;
			const link = { resource: 'hyperlink', workItemId, hyperlinkUri, hyperlinkRole: role.value };
			await run({ ...link, operation: 'create' });
			const links = await run({ ...link, operation: 'create' });
			assert.equal(links.filter((l) => l.uri === hyperlinkUri).length, 1, 'added once');
			const [removed] = await run({ ...link, operation: 'delete', hyperlinkRole: '' });
			assert.equal(removed.removed, 1);
			assert.deepEqual(await run({ resource: 'hyperlink', operation: 'getAll', workItemId }), []);

			// Plans
			const templates = await load('getPlanTemplates');
			assert.ok(templates.length, 'plan templates');
			const [plan] = await run({
				resource: 'plan',
				operation: 'create',
				newPlanId: `n8n${stamp}`,
				planName: `n8n plan ${stamp}`,
				planTemplate: templates[0].value,
				planFields: { startDate: '2026-12-01T00:00:00', dueDate: '2026-12-14T00:00:00' },
			});
			planId = plan.id;
			assert.equal(plan.id, `${POLARION_PROJECT}/n8n${stamp}`);
			assert.equal(plan.dueDate, '2026-12-14');
			const [renamed] = await run({
				resource: 'plan',
				operation: 'update',
				planId,
				planUpdateFields: { name: `n8n plan ${stamp} (renamed)` },
			});
			assert.equal(renamed.name, `n8n plan ${stamp} (renamed)`);
			await run({ resource: 'plan', operation: 'addWorkItems', planId, planWorkItems: workItemId });
			const [withItem] = await run({ resource: 'plan', operation: 'get', planId, output: 'raw' });
			assert.deepEqual(
				withItem.relationships.workItems.data.map((w) => w.id),
				[workItemId],
			);
			await run({
				resource: 'plan',
				operation: 'removeWorkItems',
				planId,
				planWorkItems: workItemId,
			});
			for (const filter of [`n8n${stamp}`, `plan ${stamp}`]) {
				const found = (await load('searchPlans', {}, filter)).results;
				assert.deepEqual(
					found.map((p) => p.value),
					[planId],
					filter,
				);
			}
		} finally {
			if (planId) await run({ resource: 'plan', operation: 'delete', planId });
			await run({ resource: 'workItem', operation: 'delete', workItemId });
		}
	},
);
