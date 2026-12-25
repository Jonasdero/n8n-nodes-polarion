// Runs against the build: pnpm run build && pnpm test
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
	describeFailure,
	fileNameOf,
	htmlToText,
	withPlainText,
	workItemIdQuery,
	workItemSearchQuery,
	MAX_PAGES,
	multipartBody,
	paginate,
	polarionRequest,
	restBaseUrl,
	seg,
	simplify,
	workItemBody,
	waitForJob,
	workItemIdIn,
} from '../dist/nodes/Polarion/GenericFunctions.js';
import { customValue } from '../dist/nodes/Polarion/customFields.js';
import { documentOption } from '../dist/nodes/Polarion/documents.js';

test('builds the REST address from what people type', () => {
	for (const url of [
		'https://alm.example.com',
		'https://alm.example.com/',
		'https://alm.example.com/polarion',
		'https://alm.example.com/polarion/',
		' https://alm.example.com/polarion/rest/v1/ ',
	]) {
		assert.equal(restBaseUrl(url), 'https://alm.example.com/polarion/rest/v1');
	}
	assert.equal(restBaseUrl('http://10.0.0.5:8080'), 'http://10.0.0.5:8080/polarion/rest/v1');
	// A server whose host name is "polarion"
	assert.equal(restBaseUrl('http://polarion'), 'http://polarion/polarion/rest/v1');
	assert.equal(restBaseUrl('http://polarion/polarion/'), 'http://polarion/polarion/rest/v1');
});

test('takes the work item ID with or without its project', () => {
	assert.equal(workItemIdIn('Drive', 'WI-1'), 'WI-1');
	assert.equal(workItemIdIn('Drive', ' Drive/WI-1 '), 'WI-1');
	// The selected project must not silently change another item with the same short ID
	assert.throws(() => workItemIdIn('Drive', 'Other/WI-1'), /belongs to project "Other"/);
	assert.throws(() => workItemIdIn('Drive', ''), /empty/);
	assert.throws(() => workItemIdIn('Drive', 'Drive/'), /empty/);
});

test('keeps each value in its path segment', () => {
	assert.equal(seg('a/b?c#d'), 'a%2Fb%3Fc%23d');
	// URL parsers resolve `.` and `..`, also as %2E
	assert.throws(() => seg('..'), /not a valid ID/);
	assert.throws(() => seg(' . '), /not a valid ID/);
	assert.equal(seg('v1.2'), 'v1.2');
});

test('simplifies a JSON:API resource without losing a clashing attribute', () => {
	const resource = {
		type: 'workitems',
		id: 'Drive/WI-1',
		attributes: { id: 'WI-1', title: 'Brake', type: 'requirement', relationships: 'x' },
		relationships: {
			author: { data: { type: 'users', id: 'jdoe' } },
			assignee: {
				data: [
					{ type: 'users', id: 'a' },
					{ type: 'users', id: 'b' },
				],
			},
			project: { data: null },
			comments: { links: { related: 'https://example.com' } },
		},
		links: { self: 'https://example.com' },
	};
	assert.deepEqual(simplify(resource), {
		id: 'Drive/WI-1',
		attribute_id: 'WI-1',
		title: 'Brake',
		type: 'requirement',
		attribute_relationships: 'x',
		relationships: { author: 'jdoe', assignee: ['a', 'b'], project: null },
	});
	assert.deepEqual(simplify({ id: 'p', attributes: { id: 'p', name: 'P' } }), {
		id: 'p',
		name: 'P',
	});
});

const pages = (sizes, { links = true } = {}) => {
	let n = 0;
	const calls = [];
	const fetchPage = async (page, size) => {
		calls.push([page, size]);
		const count = sizes[page - 1] ?? 0;
		const data = Array.from({ length: count }, () => ({ id: `I-${++n}` }));
		const body = { data };
		if (links) body.links = page < sizes.length ? { next: `?page=${page + 1}` } : {};
		return body;
	};
	return { fetchPage, calls };
};

test('reads pages until the last one', async () => {
	const { fetchPage, calls } = pages([100, 100, 30]);
	assert.equal((await paginate(fetchPage, Infinity)).length, 230);
	assert.deepEqual(calls, [
		[1, 100],
		[2, 100],
		[3, 100],
	]);
});

test('stops at the limit, keeping the page size for every page', async () => {
	const { fetchPage, calls } = pages([7, 7, 7, 7]);
	assert.equal((await paginate(fetchPage, 7)).length, 7);
	assert.deepEqual(calls, [[1, 7]]);
	const second = pages([100, 100, 100]);
	assert.equal((await paginate(second.fetchPage, 150)).length, 150);
	assert.deepEqual(second.calls, [
		[1, 100],
		[2, 100],
	]);
});

test('stops on an empty page and a missing next link', async () => {
	assert.equal((await paginate(pages([]).fetchPage, Infinity)).length, 0);
	// Full pages but no next link
	const full = async (page) => ({
		data: Array.from({ length: 100 }, (_, i) => ({ id: `${page}-${i}` })),
		links: {},
	});
	assert.equal((await paginate(full, Infinity)).length, 100);
	// Without links at all: the short page ends the list
	assert.equal((await paginate(pages([100, 5], { links: false }).fetchPage, Infinity)).length, 105);
});

test('continues after a short page with a next link', async () => {
	// The administrator set a smaller page limit than the node asks for
	const { fetchPage, calls } = pages([50, 50, 20]);
	assert.equal((await paginate(fetchPage, Infinity)).length, 120);
	assert.equal(calls.length, 3);
});

test('fails instead of returning part of the list', async () => {
	// A server that ignores page[number] sends page 1 again
	const same = async () => ({
		data: Array.from({ length: 100 }, (_, i) => ({ id: `I-${i}` })),
		links: { next: '?' },
	});
	await assert.rejects(paginate(same, Infinity), /same page/);
	await assert.rejects(
		paginate(async () => ({ errors: [] }), Infinity),
		/no list/,
	);
});

test('stops after the page the caller marks as the last one', async () => {
	const { fetchPage, calls } = pages([100, 100, 100]);
	const items = await paginate(fetchPage, Infinity, (page) => page.some((i) => i.id === 'I-150'));
	assert.equal(items.length, 200);
	assert.equal(calls.length, 2);
});

test('fails instead of truncating a list longer than the page bound', async () => {
	let n = 0;
	const endless = async (page, size) => {
		n++;
		return {
			data: Array.from({ length: size }, (_, i) => ({ id: `${page}-${i}` })),
			links: { next: '?' },
		};
	};
	await assert.rejects(paginate(endless, Infinity), /more than/);
	assert.equal(n, MAX_PAGES);
});

test('explains failures with the text Polarion sends', () => {
	assert.match(
		describeFailure(400, {
			errors: [
				{
					status: '400',
					title: 'Bad Request',
					detail: 'Unknown field x',
					source: { pointer: '/data/attributes/x' },
				},
			],
		}).message,
		/Unknown field x \(\/data\/attributes\/x\)/,
	);
	assert.match(describeFailure(401, {}).message, /token/);
	assert.match(describeFailure(403, {}).description, /permissions/);
	assert.match(describeFailure(404, {}).description, /case-sensitive/);
	assert.match(describeFailure(200, '<html>login</html>').message, /web page/);
	assert.match(describeFailure(502, '').message, /HTTP 502/);
	// Host header not safelisted: Polarion sends only the title
	assert.match(
		describeFailure(400, { errors: [{ status: '400', title: 'Bad Request' }] }).description,
		/safeListedHosts/,
	);
	for (const status of [400, 401, 403, 404, 500]) {
		assert.doesNotMatch(describeFailure(status, {}).message, /error|problem|failure|mistake/i);
	}
});

test('builds work item attributes and relationships from the fields', () => {
	assert.deepEqual(
		workItemBody({
			type: 'requirement',
			title: 'Brake',
			status: '',
			description: '<p>Stop</p>',
			assignees: 'jdoe, asmith ,',
			attributesJson: '{"dueDate": "2026-12-31"}',
			relationshipsJson: { categories: { data: [{ type: 'categories', id: 'Drive/ui' }] } },
		}),
		{
			attributes: {
				type: 'requirement',
				title: 'Brake',
				description: { type: 'text/html', value: '<p>Stop</p>' },
				dueDate: '2026-12-31',
			},
			relationships: {
				assignee: {
					data: [
						{ type: 'users', id: 'jdoe' },
						{ type: 'users', id: 'asmith' },
					],
				},
				categories: { data: [{ type: 'categories', id: 'Drive/ui' }] },
			},
		},
	);
	assert.deepEqual(
		workItemBody({ description: 'plain', descriptionFormat: 'text/plain' }).attributes.description,
		{ type: 'text/plain', value: 'plain' },
	);
	// A key in a field and in the JSON is ambiguous
	assert.throws(() => workItemBody({ title: 'A', attributesJson: '{"title": "B"}' }), /title/);
	assert.throws(() => workItemBody({ attributesJson: '[1]' }), /JSON object/);
	assert.throws(() => workItemBody({ attributesJson: '{nope' }));
});

test('builds a multipart body that a standard parser reads', async () => {
	const data = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x0d, 0x0a, 0x00, 0xff]);
	const { body, contentType } = multipartBody(
		{ parameters: JSON.stringify({ documentName: 'Spec "A"', title: 'Ä' }) },
		{ field: 'file', name: 'my "spec".docx', type: 'application/octet-stream', data },
	);
	const form = await new Response(body, { headers: { 'content-type': contentType } }).formData();
	assert.deepEqual(JSON.parse(form.get('parameters')), { documentName: 'Spec "A"', title: 'Ä' });
	const file = form.get('file');
	assert.equal(file.name, 'my _spec_.docx');
	assert.deepEqual(Buffer.from(await file.arrayBuffer()), data);
});

/** A context whose GET /jobs/... answers with the given job attributes, one after the other */
function jobContext(states) {
	const requests = [];
	return {
		requests,
		getCredentials: async () => ({ url: 'https://alm.example.com/polarion' }),
		getNode: () => ({ name: 'Polarion' }),
		helpers: {
			httpRequestWithAuthentication: async (_name, options) => {
				requests.push(options.url);
				const attributes = states[Math.min(requests.length - 1, states.length - 1)];
				return { statusCode: 200, body: { data: { type: 'jobs', id: 'J1', attributes } } };
			},
		},
	};
}

test('waits for a Polarion job and reports how it ended', async () => {
	const ok = jobContext([
		{ state: 'RUNNING' },
		{ state: 'RUNNING' },
		{ state: 'FINISHED', status: { type: 'OK' } },
	]);
	assert.equal((await waitForJob.call(ok, 'J1', 60_000, 1)).id, 'J1');
	assert.equal(ok.requests.length, 3);
	assert.match(ok.requests[0], /\/rest\/v1\/jobs\/J1$/);

	const failed = jobContext([
		{ name: 'Import', state: 'FINISHED', status: { type: 'FAILED', message: 'Not a Word file' } },
	]);
	await assert.rejects(
		waitForJob.call(failed, 'J1', 60_000, 1),
		/Import" ended with FAILED: Not a Word file/,
	);

	const slow = jobContext([{ state: 'RUNNING' }]);
	await assert.rejects(waitForJob.call(slow, 'J1', 5, 1), /still runs/);
});

test('reads the document of Work Item Create as space and name', () => {
	assert.equal(documentOption(''), undefined);
	assert.equal(documentOption({ __rl: true, mode: 'list', value: '' }), undefined);
	assert.deepEqual(documentOption('_default/Spec A'), { space: '_default', name: 'Spec A' });
	assert.deepEqual(documentOption({ __rl: true, mode: 'path', value: ' Design/Spec ' }), {
		space: 'Design',
		name: 'Spec',
	});
	for (const wrong of ['Spec', '/Spec', 'Design/']) {
		assert.throws(() => documentOption(wrong), /Space\/Document Name/);
	}
});

test('names the Polarion version only when Polarion does not know the address', async () => {
	const answer = (statusCode, detail) => ({
		getCredentials: async () => ({ url: 'https://alm.example.com/polarion' }),
		getNode: () => ({ name: 'Polarion' }),
		helpers: {
			httpRequestWithAuthentication: async () => ({
				statusCode,
				body: { errors: [{ status: String(statusCode), title: 'Not Found', detail }] },
			}),
		},
	});
	const fail = (context) =>
		polarionRequest.call(context, 'POST', '/x', { body: {}, since: '2606' }).then(
			() => assert.fail('no error'),
			(error) => error.description,
		);
	assert.match(await fail(answer(404, null)), /needs Polarion 2606 or later/);
	assert.match(await fail(answer(405, null)), /needs Polarion 2606 or later/);
	assert.doesNotMatch(
		await fail(answer(404, "Document 'P/_default/X' was not found.")),
		/needs Polarion/,
	);
});

test('plain text output turns rich texts into strings and keeps other values', () => {
	assert.equal(
		htmlToText('<p>Brake &amp; <b>stop</b></p><p>within&nbsp;2&lt;s</p>'),
		'Brake & stop\nwithin 2<s',
	);
	assert.equal(
		htmlToText(
			'<p>See <span class="polarion-rte-link" data-type="workItem" data-item-id="WI-5" data-option-id="long"></span>.</p><table><tr><td>A</td><td>B</td></tr></table>',
		),
		'See WI-5 .\nA B',
	);
	assert.equal(htmlToText('50 &#176;C &#x2264; 60'), '50 °C ≤ 60');
	assert.equal(htmlToText('&#99999999; &#x110000;'), '&#99999999; &#x110000;');
	assert.deepEqual(withPlainText({ content: '<h2>Scope</h2><p>Text</p>' }), {
		content: 'Scope\nText',
	});
	assert.deepEqual(
		withPlainText({
			id: 'P/WI-1',
			description: { type: 'text/html', value: '<p>a<br>b</p>' },
			note: { type: 'text/plain', value: '<kept>' },
			priority: '50.0',
			relationships: { author: 'u' },
		}),
		{
			id: 'P/WI-1',
			description: 'a\nb',
			note: '<kept>',
			priority: '50.0',
			relationships: { author: 'u' },
		},
	);
});

test('work item search matches ID or title per word and escapes query syntax', () => {
	assert.equal(workItemSearchQuery('  '), '');
	assert.equal(workItemSearchQuery('DP-54'), '(id:DP\\-54* OR title:DP\\-54*)');
	assert.equal(
		workItemSearchQuery('brake ped'),
		'(id:brake* OR id:BRAKE* OR title:brake*) AND (id:ped* OR id:PED* OR title:ped*)',
	);
	assert.equal(workItemIdQuery('dp-5'), 'id:dp\\-5 OR id:DP\\-5');
	assert.equal(
		workItemSearchQuery('a:(b)'),
		'(id:a\\:\\(b\\)* OR id:A\\:\\(B\\)* OR title:a\\:\\(b\\)*)',
	);
	// Plans have a name, no title
	assert.equal(workItemSearchQuery('v2', 'name'), '(id:v2* OR id:V2* OR name:v2*)');
});

test('reads a file response with its name and type, and a failure as JSON', async () => {
	const answer = (statusCode, body, headers) => ({
		getCredentials: async () => ({ url: 'https://alm.example.com/polarion' }),
		getNode: () => ({ name: 'Polarion' }),
		helpers: { httpRequestWithAuthentication: async () => ({ statusCode, body, headers }) },
	});
	const bytes = new TextEncoder().encode('hi').buffer;
	const file = await polarionRequest.call(
		answer(200, bytes, {
			'content-type': 'text/plain',
			'content-disposition': "attachment; filename*=UTF-8''Pr%C3%BCfung%201.txt",
		}),
		'GET',
		'/x/content',
		{ binary: true },
	);
	assert.deepEqual(file, {
		content: Buffer.from('hi'),
		contentType: 'text/plain',
		fileName: 'Prüfung 1.txt',
	});
	const plain = await polarionRequest.call(
		answer(200, bytes, { 'content-disposition': 'attachment; filename="a b.txt"' }),
		'GET',
		'/x/content',
		{ binary: true },
	);
	assert.equal(plain.fileName, 'a b.txt');
	assert.equal(plain.contentType, 'application/octet-stream');
	const failure = new TextEncoder().encode(
		JSON.stringify({ errors: [{ status: '404', detail: 'Attachment not found' }] }),
	).buffer;
	await assert.rejects(
		polarionRequest.call(answer(404, failure, {}), 'GET', '/x/content', { binary: true }),
		(error) => error.httpCode === '404',
	);
});

test('turns custom field values into the form Polarion expects', () => {
	assert.deepEqual(customValue('text', 'a'), { type: 'text/plain', value: 'a' });
	assert.deepEqual(customValue('text/html', '<b>a</b>'), { type: 'text/html', value: '<b>a</b>' });
	assert.equal(customValue('boolean', 'true'), true);
	assert.equal(customValue('boolean', false), false);
	assert.equal(customValue('boolean', 'FALSE'), false);
	assert.throws(() => customValue('boolean', 'yes'), /not true or false/);
	assert.equal(customValue('integer', '47'), 47);
	assert.throws(() => customValue('integer', '4.7'), /not a whole number/);
	assert.throws(() => customValue('integer', '9007199254740993'), /not a whole number/);
	assert.throws(() => customValue('float', 'Infinity'), /not a number/);
	assert.throws(() => customValue('float', true), /not a number/);
	assert.throws(() => customValue('date', '2026-02-31'), /not a date/);
	assert.throws(() => customValue('date', 'tomorrow'), /not a date/);
	assert.equal(customValue('float', 4.5), 4.5);
	assert.equal(customValue('currency', '12.30'), 12.3);
	assert.throws(() => customValue('integer', 'x'), /not a number/);
	assert.throws(() => customValue('float', ''), /not a number/);
	assert.equal(customValue('date', '2026-12-31T00:00:00'), '2026-12-31');
	assert.equal(customValue('date-time', '2026-12-31T10:00:00Z'), '2026-12-31T10:00:00.000Z');
	assert.throws(() => customValue('date-time', 'soon'), /not a date/);
	assert.equal(customValue('duration', '1d 2h'), '1d 2h');
	assert.equal(customValue('enumeration', 'done'), 'done');
});

test('reads the file name of a download from unusual headers', () => {
	assert.equal(fileNameOf('attachment; filename="100%.txt"'), '100%.txt');
	assert.equal(fileNameOf('attachment; filename="a;b.txt"'), 'a;b.txt');
	assert.equal(fileNameOf('attachment; filename=plain.txt; size=3'), 'plain.txt');
	assert.equal(
		fileNameOf('attachment; filename*=UTF-8\'\'100%.txt; filename="100.txt"'),
		'100.txt',
	);
	assert.equal(fileNameOf("attachment; filename*=UTF-8''%C3%84.txt"), 'Ä.txt');
	assert.equal(fileNameOf('inline'), '');
	assert.equal(fileNameOf('attachment; xfilename=evil.txt; filename=real.txt'), 'real.txt');
});

test('a custom date from a Date object keeps the local calendar day', () => {
	// UTC+14: the UTC day of local midnight is the day before, also on a CI runner in UTC
	const tz = process.env.TZ;
	process.env.TZ = 'Pacific/Kiritimati';
	try {
		assert.equal(customValue('date', new Date(2026, 4, 2, 0, 30)), '2026-05-02');
	} finally {
		if (tz === undefined) delete process.env.TZ;
		else process.env.TZ = tz;
	}
});
