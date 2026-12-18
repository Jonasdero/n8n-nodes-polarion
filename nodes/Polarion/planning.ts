import type { IDataObject } from 'n8n-workflow';
import { NodeOperationError } from 'n8n-workflow';
import { customValue } from './customFields';
import type { Item } from './documents';
import { jsonObject, lastSegment, polarionList, polarionRequest, seg } from './GenericFunctions';
import { workItem } from './related';
import { ownId } from './testing';

/** Approvals, test steps and plans came with Polarion 2310 */
const SINCE = '2310';

const value = (item: Item, name: string) =>
	String(item.context.getNodeParameter(name, item.i, '', { extractValue: true }) ?? '').trim();

const fail = (item: Item, message: string) =>
	new NodeOperationError(item.context.getNode(), message, { itemIndex: item.i });

/** Work item IDs from a comma-separated list or an array; short IDs are in the selected project */
function workItemIds(item: Item, name: string): string[] {
	const input = item.context.getNodeParameter(name, item.i, '', { extractValue: true });
	const ids = (Array.isArray(input) ? input : String(input ?? '').split(','))
		.map((id) => String(id).trim())
		.filter(Boolean)
		.map((id) => (id.includes('/') ? id : `${item.project}/${id}`));
	if (!ids.length) throw fail(item, 'Enter at least one work item ID');
	return ids;
}

/**
 * Read, change and write a value that Polarion only replaces as a whole, such as the hyperlinks of a work item. Polarion
 * has no conditional write, so the node reads again just before the write and starts over when the value changed, at
 * most `attempts` times. `change` returns undefined when the value needs no write. `write` must not retry by itself: a
 * repeated request would send a value that the check did not cover.
 */
async function guardedWrite<T>(
	item: Item,
	what: string,
	read: () => Promise<T>,
	change: (current: T) => T | undefined,
	write: (next: T) => Promise<unknown>,
	attempts = 3,
	conflict = `${what} changed while the node wrote it. Run the node again.`,
): Promise<T> {
	let current = await read();
	for (let attempt = 0; attempt < attempts; attempt++) {
		const next = change(current);
		if (next === undefined) return current;
		const check = await read();
		if (JSON.stringify(check) !== JSON.stringify(current)) {
			current = check;
			continue;
		}
		await write(next);
		// No second round: Polarion can normalize the written value, such as HTML, so a compare would not settle.
		// A failed read must not fail the item: the write is done.
		try {
			return await read();
		} catch {
			return next;
		}
	}
	throw fail(item, conflict);
}

export async function approvalOperation(item: Item, operation: string): Promise<IDataObject[]> {
	const { context } = item;
	const { path, id } = workItem(item);
	const approvals = `${path}/approvals`;
	const read = async (user: string) => {
		const body = await polarionRequest.call(context, 'GET', `${approvals}/${seg(user)}`, {
			qs: item.fieldsQs(),
			since: SINCE,
		});
		return item.shape([body.data as IDataObject]);
	};
	if (operation === 'getAll') {
		return item.shape(
			await polarionList.call(context, approvals, item.fieldsQs(), item.limit(), undefined, SINCE),
		);
	}
	const user = value(item, 'approverId');
	if (!user) throw fail(item, 'The user is empty');
	if (operation === 'create') {
		// The approver starts with the decision waiting; Polarion rejects a status in the POST (HTTP 500)
		const body = await polarionRequest.call(context, 'POST', approvals, {
			since: SINCE,
			body: {
				data: [
					{
						type: 'workitem_approvals',
						relationships: { user: { data: { type: 'users', id: user } } },
					},
				],
			},
		});
		// A failed read must not fail the item: a retry would fail, because the approver exists
		try {
			return await read(user);
		} catch {
			const known = { type: 'workitem_approvals', id: `${id}/${user}` };
			return item.shape([((body.data as IDataObject[]) ?? [])[0] ?? known]);
		}
	}
	if (operation === 'update') {
		await polarionRequest.call(context, 'PATCH', `${approvals}/${seg(user)}`, {
			since: SINCE,
			body: {
				data: {
					type: 'workitem_approvals',
					id: `${id}/${user}`,
					attributes: { status: value(item, 'approvalStatus') },
				},
			},
		});
		return await read(user);
	}
	if (operation === 'delete') {
		await polarionRequest.call(context, 'DELETE', `${approvals}/${seg(user)}`, { since: SINCE });
		return [{ deleted: true, id: `${id}/${user}` }];
	}
	throw fail(item, `The operation "${operation}" of "approval" is not supported`);
}

/** A test step as flat object: index and one entry per column, such as step and expectedResult */
function stepObject(resource: IDataObject): IDataObject {
	const attributes = (resource.attributes ?? {}) as IDataObject;
	const keys = (attributes.keys ?? []) as string[];
	const values = (attributes.values ?? []) as IDataObject[];
	return {
		id: resource.id,
		index: Number(lastSegment(resource.id)),
		...Object.fromEntries(keys.map((key, j) => [key, values[j]?.value ?? ''])),
	};
}

/** Columns and texts of a step object in the form Polarion expects */
function stepAttributes(step: IDataObject): IDataObject {
	const keys = Object.keys(step);
	return {
		keys,
		values: keys.map((key) => ({ type: 'text/html', value: String(step[key] ?? '') })),
	};
}

export async function testStepOperation(item: Item, operation: string): Promise<IDataObject[]> {
	const { context } = item;
	const { path, id } = workItem(item);
	const steps = `${path}/teststeps`;
	const shape = (resources: IDataObject[]) => resources.map(stepObject);
	const list = async () =>
		shape(
			await polarionList.call(
				context,
				steps,
				{ 'fields[teststeps]': '@all' },
				Infinity,
				undefined,
				SINCE,
			),
		);
	if (operation === 'getAll') return await list();

	if (operation === 'create') {
		const input = context.getNodeParameter('stepsJson', item.i, '[]');
		let parsed: unknown = input;
		if (typeof input === 'string') {
			try {
				parsed = JSON.parse(input);
			} catch {
				throw fail(item, 'Steps (JSON) is not valid JSON');
			}
		}
		const entries = (Array.isArray(parsed) ? parsed : [parsed]) as IDataObject[];
		if (!entries.length || entries.some((e) => !e || typeof e !== 'object' || Array.isArray(e))) {
			throw fail(item, 'Steps (JSON) must be an object or a list of objects, one per step');
		}
		await polarionRequest.call(context, 'POST', steps, {
			since: SINCE,
			body: { data: entries.map((e) => ({ type: 'teststeps', attributes: stepAttributes(e) })) },
		});
		// A failed read must not fail the item: a retry would add the steps a second time
		try {
			// Add appends: the added steps are the last ones
			return (await list()).slice(-entries.length);
		} catch {
			return [{ id, added: entries.length }];
		}
	}

	const index = String(
		context.getNodeParameter(operation === 'delete' ? 'deleteStepIndex' : 'stepIndex', item.i, ''),
	).trim();
	if (!/^[1-9]\d*$/.test(index)) throw fail(item, 'Enter the number of the step, such as 2');
	if (operation === 'update') {
		const step = jsonObject(context.getNodeParameter('stepJson', item.i, '{}'), 'Step (JSON)');
		if (!Object.keys(step).length) throw fail(item, 'Step (JSON) has no columns');
		const readStep = async () => {
			const body = await polarionRequest.call(context, 'GET', `${steps}/${seg(index)}`, {
				qs: { 'fields[teststeps]': '@all' },
				since: SINCE,
			});
			// Only the columns: the comparison of two reads must not see other fields
			const { id: stepId, attributes } = (body.data ?? {}) as IDataObject;
			const { keys, values } = (attributes ?? {}) as IDataObject;
			return { id: stepId, attributes: { keys, values } } as IDataObject;
		};
		// PATCH replaces all columns of the step: keep the other columns with their text type
		const merge = (resource: IDataObject) => {
			const current = (resource.attributes ?? {}) as IDataObject;
			const keys = (current.keys ?? []) as string[];
			const values = (current.values ?? []) as IDataObject[];
			const merged = new Map(
				keys.map((key, j) => [key, values[j] ?? { type: 'text/html', value: '' }]),
			);
			for (const [key, text] of Object.entries(step)) {
				merged.set(key, { type: 'text/html', value: String(text ?? '') });
			}
			const attributes = { keys: [...merged.keys()], values: [...merged.values()] };
			return JSON.stringify(attributes) === JSON.stringify({ keys, values })
				? undefined
				: { ...resource, attributes };
		};
		const saved = await guardedWrite(
			item,
			`Step ${index}`,
			readStep,
			merge,
			async (next) =>
				await polarionRequest.call(context, 'PATCH', `${steps}/${seg(index)}`, {
					since: SINCE,
					retry: false,
					body: { data: { type: 'teststeps', id: `${id}/${index}`, attributes: next.attributes } },
				}),
			// One attempt: a changed step can be another step, after a delete above it
			1,
			`Step ${index} changed before the update, and the node wrote nothing. Read the test steps again and check the step index before you run the node again.`,
		);
		return shape([saved]);
	}
	if (operation === 'delete') {
		await polarionRequest.call(context, 'DELETE', `${steps}/${seg(index)}`, { since: SINCE });
		return [{ deleted: true, id: `${id}/${index}` }];
	}
	throw fail(item, `The operation "${operation}" of "testStep" is not supported`);
}

/**
 * Attributes of a plan from its fields collection; dates as Y-M-D. `update`: an empty field clears the value in
 * Polarion, except name and status, which a plan needs.
 */
function planAttributes(item: Item, fields: IDataObject, update = false): IDataObject {
	const { attributesJson, ...rest } = fields;
	const attributes: IDataObject = {};
	for (const [key, input] of Object.entries(rest)) {
		if (input === undefined || key === 'parent') continue;
		if (input === null || String(input).trim() === '') {
			if (!update) continue;
			if (key === 'name' || key === 'status') throw fail(item, `A plan needs a ${key}`);
			attributes[key] = null;
			continue;
		}
		if (key === 'startDate' || key === 'dueDate') {
			try {
				attributes[key] = customValue('date', input) as string;
			} catch (cause) {
				throw fail(item, `${key}: ${(cause as Error).message}`);
			}
		} else if (key === 'description') {
			attributes.description = { type: 'text/plain', value: String(input) };
		} else {
			attributes[key] = input;
		}
	}
	const custom = jsonObject(attributesJson ?? {}, 'Custom Attributes (JSON)');
	const twice = Object.keys(custom).filter((key) => key in attributes);
	if (twice.length) {
		throw fail(item, `Set ${twice.join(', ')} either in Custom Attributes (JSON) or in a field`);
	}
	const merged = { ...attributes, ...custom };
	for (const key of ['name', 'status']) {
		if (key in merged && (merged[key] === null || String(merged[key]).trim() === '')) {
			throw fail(item, `A plan needs a ${key}`);
		}
	}
	return merged;
}

export async function planOperation(item: Item, operation: string): Promise<IDataObject[]> {
	const { context, i, project } = item;
	const plans = `/projects/${seg(project)}/plans`;
	const read = async (plan: string) => {
		const body = await polarionRequest.call(context, 'GET', `${plans}/${seg(plan)}`, {
			qs: item.fieldsQs(),
			since: SINCE,
		});
		return item.shape([body.data as IDataObject]);
	};
	const planRef = (input: string) => ({
		type: 'plans',
		id: input.includes('/') ? input : `${project}/${input}`,
	});

	if (operation === 'getAll') {
		const query = value(item, 'planQuery');
		return item.shape(
			await polarionList.call(
				context,
				plans,
				{ ...(query ? { query } : {}), ...item.fieldsQs() },
				item.limit(),
				undefined,
				SINCE,
			),
		);
	}

	if (operation === 'create') {
		const fields = context.getNodeParameter('planFields', i, {}) as IDataObject;
		const newId = value(item, 'newPlanId');
		if (!value(item, 'planName')) throw fail(item, 'A plan needs a name');
		// ID and name go through the same check as the fields: Custom Attributes (JSON) must not set them again
		const attributes = planAttributes(item, {
			...fields,
			...(newId ? { id: newId } : {}),
			name: value(item, 'planName'),
		});
		const template = value(item, 'planTemplate');
		const parent = String(fields.parent ?? '').trim();
		const body = await polarionRequest.call(context, 'POST', plans, {
			since: SINCE,
			body: {
				data: [
					{
						type: 'plans',
						attributes,
						relationships: {
							...(template ? { template: { data: planRef(template) } } : {}),
							...(parent ? { parent: { data: planRef(parent) } } : {}),
						},
					},
				],
			},
		});
		const created = ((body.data as IDataObject[]) ?? [])[0];
		// A failed read must not fail the item: a retry would create a second plan
		try {
			return await read(lastSegment(created?.id));
		} catch {
			return item.shape([created]);
		}
	}

	const plan = ownId(item, 'planId', 'plan');
	if (operation === 'get') return await read(plan);

	if (operation === 'update') {
		const attributes = planAttributes(
			item,
			context.getNodeParameter('planUpdateFields', i, {}) as IDataObject,
			true,
		);
		if (!Object.keys(attributes).length) throw fail(item, 'Add at least one field to update');
		await polarionRequest.call(context, 'PATCH', `${plans}/${seg(plan)}`, {
			since: SINCE,
			body: { data: { type: 'plans', id: `${project}/${plan}`, attributes } },
		});
		return await read(plan);
	}

	if (operation === 'delete') {
		await polarionRequest.call(context, 'DELETE', `${plans}/${seg(plan)}`, { since: SINCE });
		return [{ deleted: true, id: `${project}/${plan}` }];
	}

	if (operation === 'addWorkItems' || operation === 'removeWorkItems') {
		const ids = workItemIds(item, 'planWorkItems');
		await polarionRequest.call(
			context,
			operation === 'addWorkItems' ? 'POST' : 'DELETE',
			`${plans}/${seg(plan)}/relationships/workItems`,
			{ since: SINCE, body: { data: ids.map((wi) => ({ type: 'workitems', id: wi })) } },
		);
		return [
			{
				id: `${project}/${plan}`,
				[operation === 'addWorkItems' ? 'added' : 'removed']: ids,
			},
		];
	}

	throw fail(item, `The operation "${operation}" of "plan" is not supported`);
}

export async function hyperlinkOperation(item: Item, operation: string): Promise<IDataObject[]> {
	const { context } = item;
	const { path, id } = workItem(item);
	const current = async () => {
		const body = await polarionRequest.call(context, 'GET', path, {
			qs: { 'fields[workitems]': 'hyperlinks' },
		});
		const attributes = ((body.data as IDataObject)?.attributes ?? {}) as IDataObject;
		return (attributes.hyperlinks ?? []) as IDataObject[];
	};
	const save = async (hyperlinks: IDataObject[]) =>
		await polarionRequest.call(context, 'PATCH', path, {
			retry: false,
			body: { data: { type: 'workitems', id, attributes: { hyperlinks } } },
		});
	const output = (hyperlinks: IDataObject[]) =>
		hyperlinks.map((h) => ({ workItem: id, role: h.role, uri: h.uri, title: h.title ?? '' }));

	if (operation === 'getAll') return output(await current());

	const uri = value(item, 'hyperlinkUri');
	if (!uri) throw fail(item, 'The URL is empty');
	const role = value(item, 'hyperlinkRole');
	const matches = (h: IDataObject) => h.uri === uri && (!role || h.role === role);

	if (operation === 'create') {
		if (!role) throw fail(item, 'The role is empty');
		const add = (hyperlinks: IDataObject[]) =>
			hyperlinks.some(matches) ? undefined : [...hyperlinks, { role, uri }];
		const saved = await guardedWrite(item, `The hyperlinks of ${id}`, current, add, save);
		// Only the added hyperlink: the others would run the next node once each
		return output(saved.filter(matches));
	}
	if (operation === 'delete') {
		let removed = 0;
		const remove = (hyperlinks: IDataObject[]) => {
			removed = 0;
			const rest = hyperlinks.filter((h) => !matches(h));
			if (rest.length === hyperlinks.length) return undefined;
			removed = hyperlinks.length - rest.length;
			return rest;
		};
		await guardedWrite(item, `The hyperlinks of ${id}`, current, remove, save);
		return [{ workItem: id, uri, removed }];
	}
	throw fail(item, `The operation "${operation}" of "hyperlink" is not supported`);
}
