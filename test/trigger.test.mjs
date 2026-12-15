// Runs against the build: npm run build && npm test
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
	MAX_SEEN,
	newChanges,
	pollQuery,
	PolarionTrigger,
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

test('remembers a bounded number of changes', () => {
	const items = Array.from({ length: MAX_SEEN + 10 }, (_, i) =>
		item(`P/WI-${i}`, '2026-12-15T14:00:00Z'),
	);
	const from = new Date('2026-12-15T13:00:00Z');
	const { emit, seen } = newChanges(items, [], from, from);
	assert.equal(emit.length, MAX_SEEN + 10);
	assert.equal(seen.length, MAX_SEEN);
	assert.equal(seen.at(-1), `P/WI-${MAX_SEEN + 9}|2026-12-15T14:00:00Z`);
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
