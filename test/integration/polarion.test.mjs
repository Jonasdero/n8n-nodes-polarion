// Smoke test against a real Polarion. It creates, changes and deletes one work item.
// Use a test server only:
//   POLARION_URL=http://localhost:8612 POLARION_TOKEN=... POLARION_PROJECT=drivepilot \
//   npm run build && npm run test:integration
// Optional: POLARION_TYPE (work item type to create, default task), POLARION_LINK_TARGET (work item ID to link to),
// POLARION_DOCUMENT_TYPE (document type, default the first of the project), POLARION_VERSION (for example 2304;
// default 2612): the version decides which document operations the test expects to work.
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
	const text = await response.text();
	let body = text;
	try {
		// Like n8n: without `json` the body stays text
		body = text && json ? JSON.parse(text) : text;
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
		getCurrentNodeParameter: (name) => get(name),
		helpers: {
			httpRequestWithAuthentication: (_name, options) => httpRequest(options),
			returnJsonArray: (items) => items.map((json) => ({ json })),
			assertBinaryData: () => ({ fileName: 'sample.docx', mimeType: DOCX }),
			getBinaryDataBuffer: async () =>
				readFileSync(new URL('../fixtures/sample.docx', import.meta.url)),
		},
	};
}

const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const project = { __rl: true, mode: 'id', value: POLARION_PROJECT };
const node = new Polarion();
const load = (method, parameters = {}) =>
	(node.methods.loadOptions[method] ?? node.methods.listSearch[method]).call(
		context({ project, ...parameters }),
	);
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
