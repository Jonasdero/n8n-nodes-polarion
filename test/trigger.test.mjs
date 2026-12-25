// Runs against the build: pnpm run build && pnpm test
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
	fieldChanges,
	MAX_VALUES,
	newChanges,
	pollQuery,
	PolarionTrigger,
	queriesField,
} from '../dist/nodes/PolarionTrigger/PolarionTrigger.node.js';

const item = (id, updated) => ({ id, attributes: { updated } });

test('queries from the day before the window, so any server time zone is covered', () => {
	const from = new Date('2026-12-15T00:30:00Z');
	assert.equal(pollQuery(from, ''), 'updated:[20261214 TO *]');
	assert.equal(
		pollQuery(from, ' type:task OR type:defect '),
		'updated:[20261214 TO *] AND (type:task OR type:defect)',
	);
});

test('emits each change once across overlapping windows, oldest first', () => {
	// Poll 1 reads from 13:45; the next poll will read from 13:55
	const first = newChanges(
		[
			item('P/WI-2', '2026-12-15T13:58:00Z'),
			item('P/WI-1', '2026-12-15T13:50:00Z'),
			// Same day, but before the window: the day query returns it, the trigger drops it
			item('P/WI-0', '2026-12-15T09:00:00Z'),
		],
		[],
		new Date('2026-12-15T13:45:00Z'),
		new Date('2026-12-15T13:55:00Z'),
	);
	assert.deepEqual(
		first.emit.map((i) => i.id),
		['P/WI-1', 'P/WI-2'],
	);
	// WI-1 is older than the next window and cannot come again, so it is forgotten
	assert.deepEqual(first.seen, ['P/WI-2|2026-12-15T13:58:00Z']);

	const second = newChanges(
		[
			// Same item, later change: a new event
			item('P/WI-2', '2026-12-15T14:01:00Z'),
			// Indexed late, but inside the overlap
			item('P/WI-3', '2026-12-15T13:59:00Z'),
			item('P/WI-2', '2026-12-15T13:58:00Z'),
		],
		first.seen,
		new Date('2026-12-15T13:55:00Z'),
		new Date('2026-12-15T14:00:00Z'),
	);
	assert.deepEqual(
		second.emit.map((i) => `${i.id} ${i.attributes.updated}`),
		['P/WI-3 2026-12-15T13:59:00Z', 'P/WI-2 2026-12-15T14:01:00Z'],
	);
});

test('emits a change once when it shows on two pages', () => {
	// The item moved between two page requests
	const { emit } = newChanges(
		[item('P/WI-1', '2026-12-15T14:00:00Z'), item('P/WI-1', '2026-12-15T14:00:00Z')],
		[],
		new Date('2026-12-15T13:55:00Z'),
		new Date('2026-12-15T13:55:00Z'),
	);
	assert.equal(emit.length, 1);
});

test('drops items without an updated time', () => {
	const from = new Date('2026-12-15T13:55:00Z');
	assert.equal(newChanges([{ id: 'P/WI-1', attributes: {} }], [], from, from).emit.length, 0);
});

test('emits items with the same updated time', () => {
	const { emit } = newChanges(
		[item('P/WI-1', '2026-12-15T14:00:00Z'), item('P/WI-2', '2026-12-15T14:00:00Z')],
		['P/WI-1|2026-12-15T14:00:00Z'],
		new Date('2026-12-15T13:55:00Z'),
		new Date('2026-12-15T13:55:00Z'),
	);
	assert.deepEqual(
		emit.map((i) => i.id),
		['P/WI-2'],
	);
});

test('remembers every change inside the window, also more than 10000', () => {
	const items = Array.from({ length: 10_010 }, (_, i) => item(`P/WI-${i}`, '2026-12-15T14:00:00Z'));
	const from = new Date('2026-12-15T13:00:00Z');
	const first = newChanges(items, [], from, from);
	assert.equal(first.emit.length, 10_010);
	assert.equal(newChanges(items, first.seen, from, from).emit.length, 0);
});

test('does not emit changes from before the first poll', async () => {
	const staticData = {};
	const old = new Date(Date.now() - 60_000).toISOString();
	const context = {
		getWorkflowStaticData: () => staticData,
		getNodeParameter: (name, fallback) =>
			({ project: 'P', simplify: false, options: {} })[name] ?? fallback,
		getMode: () => 'trigger',
		getNode: () => ({ name: 'Polarion Trigger' }),
		getCredentials: async () => ({ url: 'https://alm.example.com', accessToken: 't' }),
		helpers: {
			httpRequestWithAuthentication: async () => ({
				statusCode: 200,
				body: { data: [item('P/WI-1', old)], links: {} },
			}),
			returnJsonArray: (items) => items.map((json) => ({ json })),
		},
	};
	const trigger = new PolarionTrigger();
	assert.equal(await trigger.poll.call(context), null);
	// The change is inside the overlap of the second poll, but older than the first poll
	assert.equal(await trigger.poll.call(context), null);
});

/**
 * Trigger context with a Polarion double that pages a list, newest first, with `meta.totalCount`.
 * `afterRead(page)` runs after each page read, as a change by someone else.
 */
function pagedServer(list, afterRead) {
	const staticData = {
		start: new Date(Date.now() - DAY).toISOString(),
		checkpoint: new Date(Date.now() - 60_000).toISOString(),
		seen: [],
	};
	return {
		list,
		staticData,
		getWorkflowStaticData: () => staticData,
		getNodeParameter: (name, fallback) =>
			({ project: 'P', simplify: false, options: {} })[name] ?? fallback,
		getMode: () => 'trigger',
		getNode: () => ({ name: 'Polarion Trigger' }),
		getCredentials: async () => ({ url: 'https://alm.example.com', accessToken: 't' }),
		helpers: {
			httpRequestWithAuthentication: async (_name, options) => {
				const size = options.qs['page[size]'];
				const number = options.qs['page[number]'];
				// The tests keep `list` newest first
				const data = list.slice((number - 1) * size, number * size);
				const more = number * size < list.length;
				const body = structuredClone({
					data,
					meta: { totalCount: list.length },
					links: more ? { next: 'next' } : {},
				});
				afterRead?.(number);
				return { statusCode: 200, body };
			},
			returnJsonArray: (items) => items.map((json) => ({ json })),
		},
	};
}

const DAY = 86_400_000;

async function pollAll(trigger, ctx, polls) {
	const emitted = [];
	for (let i = 0; i < polls; i++) {
		const result = await trigger.poll.call(ctx);
		if (result) emitted.push(...result[0].map((r) => r.json.id));
		// n8n stores static data as JSON between polls
		const stored = JSON.parse(JSON.stringify(ctx.staticData));
		for (const key of Object.keys(ctx.staticData)) delete ctx.staticData[key];
		Object.assign(ctx.staticData, stored);
	}
	return emitted;
}

test('does not miss a change when an item on a read page is deleted during the poll', async () => {
	const now = Date.now();
	const list = Array.from({ length: 150 }, (_, i) =>
		item(`P/WI-${i}`, new Date(now - 90_000 - i * 1000).toISOString()),
	);
	const ctx = pagedServer(list, (page) => {
		// Someone deletes the newest item after the first page: every item moves up one place
		if (page === 1 && list[0].id === 'P/WI-0') list.shift();
	});
	const emitted = await pollAll(new PolarionTrigger(), ctx, 1);
	assert.ok(emitted.includes('P/WI-100'), 'the item that moved to page 1 is emitted');
	assert.equal(new Set(emitted).size, 150);
});

test('reads a backlog of more than 100000 changes over several polls', async () => {
	const now = Date.now();
	const list = Array.from({ length: 100_100 }, (_, i) =>
		item(`P/WI-${i}`, new Date(now - 90_000 - i).toISOString()),
	);
	const ctx = pagedServer(list);
	const trigger = new PolarionTrigger();
	const emitted = await pollAll(trigger, ctx, 3);
	// A change during the backlog comes after the backlog
	list.unshift(item('P/WI-new', new Date().toISOString()));
	emitted.push(...(await pollAll(trigger, ctx, 15)));
	assert.equal(emitted.length, 100_101);
	assert.equal(new Set(emitted).size, 100_101);
});

test('starts a backlog again when the query changes', async () => {
	const now = Date.now();
	const list = Array.from({ length: 10_050 }, (_, i) =>
		// Older than the overlap of the next window: only the backlog reads them
		item(`P/WI-${i}`, new Date(now - 320_000 - i).toISOString()),
	);
	const ctx = pagedServer(list);
	const trigger = new PolarionTrigger();
	const first = await pollAll(trigger, ctx, 1);
	assert.equal(ctx.staticData.backlog.page, 101);
	// The new query drops 50 new items and adds 50 old ones: the same number, but page 101 holds other items
	const parameters = { project: 'P', simplify: false, options: { query: 'type:task' } };
	ctx.getNodeParameter = (name, fallback) => parameters[name] ?? fallback;
	list.splice(0, 50);
	list.push(
		...Array.from({ length: 50 }, (_, i) =>
			item(`P/OLD-${i}`, new Date(now - 330_000 - i).toISOString()),
		),
	);
	const rest = await pollAll(trigger, ctx, 2);
	// The new list is read from its start: a change can come twice, but none is missed
	assert.ok(rest.includes('P/WI-10000'));
	assert.ok(rest.includes('P/WI-10049'));
});

test('reads on when the item count of Polarion goes up and down', async () => {
	const now = Date.now();
	const list = Array.from({ length: 500 }, (_, i) =>
		item(`P/WI-${i}`, new Date(now - 90_000 - i * 100).toISOString()),
	);
	const ctx = pagedServer(list);
	// Two server nodes with a different count: every second answer has one item less
	const request = ctx.helpers.httpRequestWithAuthentication;
	let n = 0;
	ctx.helpers.httpRequestWithAuthentication = async (...args) => {
		const answer = await request(...args);
		if (n++ % 2) answer.body.meta.totalCount -= 1;
		return answer;
	};
	const emitted = await pollAll(new PolarionTrigger(), ctx, 1);
	assert.equal(new Set(emitted).size, 500);
});

test('does not stop when exactly one page of new changes comes on top between two reads', async () => {
	const now = Date.now();
	const list = Array.from({ length: 300 }, (_, i) =>
		item(`P/WI-${i}`, new Date(now - 90_000 - i * 100).toISOString()),
	);
	const ctx = pagedServer(list, (page) => {
		if (page === 1 && list[0].id === 'P/WI-0')
			list.unshift(
				...Array.from({ length: 100 }, (_, i) =>
					item(`P/NEW-${i}`, new Date(now + 1000).toISOString()),
				),
			);
	});
	const emitted = await pollAll(new PolarionTrigger(), ctx, 1);
	assert.equal(new Set(emitted).size, 300);
});

test('finishes a backlog while many new changes come on top', async () => {
	const now = Date.now();
	const list = Array.from({ length: 20_000 }, (_, i) =>
		item(`P/WI-${i}`, new Date(now - 90_000 - i).toISOString()),
	);
	const ctx = pagedServer(list);
	const trigger = new PolarionTrigger();
	const emitted = [];
	for (let poll = 0; poll < 6; poll++) {
		emitted.push(...(await pollAll(trigger, ctx, 1)));
		// 5,000 new changes between two polls
		list.unshift(
			...Array.from({ length: 5_000 }, (_, i) =>
				item(`P/NEW-${poll}-${i}`, new Date(Date.now() + 1000).toISOString()),
			),
		);
	}
	assert.ok(emitted.includes('P/WI-19999'), 'the backlog ends');
});

test('does not skip unread items when older items come at the end of the list', async () => {
	const now = Date.now();
	const list = Array.from({ length: 300 }, (_, i) =>
		item(`P/WI-${i}`, new Date(now - 90_000 - i * 100).toISOString()),
	);
	const ctx = pagedServer(list, (page) => {
		// For example another server node with a larger index: 200 older items at the end
		if (page === 1 && list.length === 300)
			list.push(
				...Array.from({ length: 200 }, (_, i) =>
					item(`P/LATE-${i}`, new Date(now - 200_000 - i).toISOString()),
				),
			);
	});
	const emitted = await pollAll(new PolarionTrigger(), ctx, 1);
	assert.equal(new Set(emitted).size, 500);
});

test('does not miss a change after many deletes during one poll', async () => {
	const now = Date.now();
	// Older than the overlap of the next window: a missed change does not come again
	const list = Array.from({ length: 2000 }, (_, i) =>
		item(`P/WI-${i}`, new Date(now - 320_000 - i * 10).toISOString()),
	);
	const original = list.map((i) => i.id);
	let deletes = 0;
	const ctx = pagedServer(list, (page) => {
		// Someone deletes the newest item after each of the first 15 reads of page 2
		if (page === 2 && deletes++ < 15) list.shift();
	});
	const emitted = new Set(await pollAll(new PolarionTrigger(), ctx, 3));
	assert.deepEqual(
		original.slice(15).filter((id) => !emitted.has(id)),
		[],
	);
});

const wi = (id, status, extra = {}) => ({ id, attributes: { status, ...extra } });

test('field change: a change to the value starts the workflow, an edit of another field does not', () => {
	const first = fieldChanges([wi('P/WI-1', 'open')], {}, 'status', 'done');
	// Not seen before and not the target value: nothing, but the value is kept
	assert.deepEqual(first.emit, []);
	const second = fieldChanges(
		[wi('P/WI-1', 'done'), wi('P/WI-2', 'done')],
		{ ...first.values, 'P/WI-2': 'done' },
		'status',
		'done',
	);
	assert.deepEqual(
		second.emit.map((e) => [e.item.id, e.change]),
		[['P/WI-1', { field: 'status', from: 'open', to: 'done', firstSeen: false }]],
	);
	// Changed To empty: any change of the field, but not the same value again
	const third = fieldChanges(
		[wi('P/WI-1', 'done'), wi('P/WI-2', 'open')],
		second.values,
		'status',
		'',
	);
	assert.deepEqual(
		third.emit.map((e) => e.change),
		[{ field: 'status', from: 'done', to: 'open', firstSeen: false }],
	);
});

test('field change: an item that was not seen yet starts the workflow with firstSeen, but not with an empty field', () => {
	const result = fieldChanges([wi('P/WI-9', 'done')], {}, 'status', 'done');
	assert.deepEqual(result.emit[0].change, {
		field: 'status',
		from: null,
		to: 'done',
		firstSeen: true,
	});
	const empty = fieldChanges([wi('P/WI-9', 'done')], {}, 'missing', '');
	assert.deepEqual(empty.emit, []);
	// An empty list and an empty text are empty fields too
	const blank = { id: 'P/WI-9', attributes: { note: '', tags: [] } };
	for (const field of ['note', 'tags'])
		assert.deepEqual(fieldChanges([blank], {}, field, '').emit, [], field);
	// The empty value counts as seen
	assert.deepEqual(empty.values, { 'P/WI-9': null });
});

test('field change: reads relationships, and values keep their type', () => {
	const item = {
		id: 'P/WI-1',
		attributes: { categories: ['a', 'b'], points: 5, safe: false },
		relationships: {
			assignee: { data: [{ type: 'users', id: 'u1' }] },
			author: { data: { type: 'users', id: 'u2' } },
		},
	};
	const change = (field, to = '') => fieldChanges([item], {}, field, to).emit[0]?.change.to;
	assert.deepEqual(change('assignee'), ['u1']);
	assert.equal(change('author'), 'u2');
	assert.deepEqual(change('categories'), ['a', 'b']);
	assert.equal(change('points', '5'), 5);
	assert.equal(change('safe', 'false'), false);
	assert.equal(change('points', '50'), undefined);
});

test('field change: keeps the values of the most recently changed items only', () => {
	const values = {};
	for (let i = 0; i < MAX_VALUES; i++) values[`P/WI-${i}`] = 'open';
	// WI-0 changes again, so WI-1 is now the least recently changed
	const result = fieldChanges([wi('P/WI-0', 'open'), wi('P/WI-new', 'open')], values, 'status', '');
	assert.equal(Object.keys(result.values).length, MAX_VALUES);
	assert.ok('P/WI-0' in result.values);
	assert.ok(!('P/WI-1' in result.values));
});

/** Parameters of a trigger on a changed field */
const onField =
	(field, options = {}) =>
	(name, fallback) =>
		({ project: 'P', simplify: true, triggerOn: 'fieldChanged', field, options })[name] ?? fallback;

test('poll with a field change: only the status change starts the workflow, with change in the output', async () => {
	const now = Date.now();
	const list = [
		{ id: 'P/WI-1', attributes: { status: 'open', updated: new Date(now - 90_000).toISOString() } },
		{ id: 'P/WI-2', attributes: { status: 'open', updated: new Date(now - 91_000).toISOString() } },
	];
	const ctx = pagedServer(list);
	ctx.getNodeParameter = onField('status', { changedTo: 'done' });
	const trigger = new PolarionTrigger();
	assert.deepEqual(await pollAll(trigger, ctx, 1), []);
	// WI-1 goes to done, WI-2 gets a new title
	const later = new Date(Date.now() - 1000).toISOString();
	list.splice(
		0,
		2,
		{ id: 'P/WI-1', attributes: { status: 'done', updated: later } },
		{ id: 'P/WI-2', attributes: { status: 'open', title: 'New', updated: later } },
	);
	const result = await trigger.poll.call(ctx);
	assert.deepEqual(
		result[0].map((r) => [r.json.id, r.json.status, r.json.change]),
		[['P/WI-1', 'done', { field: 'status', from: 'open', to: 'done', firstSeen: false }]],
	);
});

test('watches documents with the document list of the project', async () => {
	const paths = [];
	const ctx = pagedServer([]);
	ctx.getNodeParameter = (name, fallback) =>
		({ project: 'P', simplify: false, options: {}, watch: 'document' })[name] ?? fallback;
	const request = ctx.helpers.httpRequestWithAuthentication;
	ctx.helpers.httpRequestWithAuthentication = async (name, options) => {
		paths.push([options.url, options.qs['fields[documents]'], options.qs.sort]);
		return request(name, options);
	};
	await new PolarionTrigger().poll.call(ctx);
	assert.match(paths[0][0], /\/projects\/P\/documents$/);
	assert.deepEqual(paths[0].slice(1), ['@all', '~updated']);
});

/** A server and a trigger on a changed field */
function fieldServer(list, field, options) {
	const ctx = pagedServer(list);
	ctx.getNodeParameter = onField(field, options);
	return ctx;
}

test('field change: a query with the watched field is an error, because changes outside the query are not seen', async () => {
	const poll = (query) =>
		new PolarionTrigger().poll.call(fieldServer([], 'status', { query, changedTo: 'done' }));
	await assert.rejects(poll('type:defect AND status:done'), /must not contain the field status/);
	assert.equal(await poll('type:defect AND severity:critical'), null);
});

test('without Field Changed, a left-over Changed To does not filter', async () => {
	const updated = new Date(Date.now() - 1000).toISOString();
	const ctx = fieldServer([{ id: 'P/WI-1', attributes: { status: 'open', updated } }], 'status', {
		changedTo: 'done',
	});
	const parameters = ctx.getNodeParameter;
	ctx.getNodeParameter = (name, fallback) =>
		name === 'triggerOn' ? 'updated' : parameters(name, fallback);
	const result = await new PolarionTrigger().poll.call(ctx);
	assert.equal(result[0][0].json.id, 'P/WI-1');
	assert.ok(!('change' in result[0][0].json));
});

test('finds the watched field in a query, but no other field with a similar name', () => {
	for (const query of [
		'status:done',
		'NOT status:(a OR b)',
		'(status:done)',
		'-status : done',
		'HAS_VALUE:status',
		'type:task AND HAS_VALUE:("status")',
	])
		assert.ok(queriesField(query, 'status'), query);
	assert.ok(queriesField('assignee.id:u1', 'assignee'));
	for (const query of [
		'',
		'substatus:done',
		'status_2:x',
		'title:status',
		'my.status:done',
		'my-status:done',
		'title:"Reset status:done"',
		'title:"SQL: status"',
		'HAS_VALUE:status_2',
	])
		assert.ok(!queriesField(query, 'status'), query);
});

test('field change: Changed To matches a value that is added to a list', () => {
	const assigned = (...ids) => ({
		id: 'P/WI-1',
		attributes: {},
		relationships: { assignee: { data: ids.map((id) => ({ type: 'users', id })) } },
	});
	const starts = (before, after, to) =>
		fieldChanges(
			[assigned(...after)],
			fieldChanges([assigned(...before)], {}, 'assignee', to).values,
			'assignee',
			to,
		).emit.length;
	assert.equal(starts([], ['u1'], 'u1'), 1);
	assert.equal(starts(['u2'], ['u2', 'u1'], 'u1'), 1);
	assert.equal(starts(['u1'], ['u1', 'u2'], 'u1'), 0);
	assert.equal(starts(['u1'], ['u2'], 'u1'), 0);
	assert.equal(starts([], ['u10'], 'u1'), 0);
	// The same users in another order are no change
	assert.equal(starts(['u1', 'u2'], ['u2', 'u1'], ''), 0);
});

test('field change: an empty Field ID is an error', async () => {
	await assert.rejects(new PolarionTrigger().poll.call(fieldServer([], ' ')), /Field ID/);
});

test('field change: another Field ID starts without the values of the old field', async () => {
	const updated = new Date(Date.now() - 1000).toISOString();
	const list = [{ id: 'P/WI-1', attributes: { status: 'high', priority: 'high', updated } }];
	const ctx = fieldServer(list, 'priority');
	Object.assign(ctx.staticData, { field: 'status', values: { 'P/WI-1': 'high' } });
	const result = await new PolarionTrigger().poll.call(ctx);
	assert.deepEqual(result[0][0].json.change, {
		field: 'priority',
		from: null,
		to: 'high',
		firstSeen: true,
	});
});

test('field change: the manual sample has the change, and a custom field named change stays', async () => {
	const updated = new Date(Date.now() - 1000).toISOString();
	const list = [{ id: 'P/WI-1', attributes: { status: 'open', change: 'CR-7', updated } }];
	const sample = async (field) => {
		const ctx = fieldServer(list, field, { changedTo: 'done' });
		ctx.getMode = () => 'manual';
		return (await new PolarionTrigger().poll.call(ctx))[0][0].json;
	};
	const json = await sample('status');
	assert.deepEqual(json.change, { field: 'status', from: null, to: 'open', firstSeen: true });
	assert.equal(json.attribute_change, 'CR-7');
	// A wrong Field ID shows as null
	assert.equal((await sample('Status')).change.to, null);
});
