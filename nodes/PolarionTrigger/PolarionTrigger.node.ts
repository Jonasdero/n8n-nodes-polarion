import type {
	IDataObject,
	INodeExecutionData,
	INodeType,
	INodeTypeDescription,
	IPollFunctions,
} from 'n8n-workflow';
import { NodeConnectionTypes, NodeOperationError } from 'n8n-workflow';
import { projectField } from '../Polarion/descriptions';
import {
	PAGE_SIZE,
	polarionList,
	polarionRequest,
	seg,
	simplify,
} from '../Polarion/GenericFunctions';
import { Polarion } from '../Polarion/Polarion.node';

const DAY_MS = 86_400_000;
/** Pages and time that one poll uses at most; a larger backlog continues in the next poll */
const POLL_PAGES = 100;
const POLL_MS = 30_000;
/**
 * A count that drops and comes back right after the step-back, such as from two server nodes with a different index.
 * After this many per poll, the trigger reads on, so such a server cannot stop it.
 */
const MAX_FLAPS = 10;

/** Time of the last update of a work item in milliseconds; NaN without the field */
const updatedAt = (item: IDataObject) =>
	Date.parse((item.attributes as IDataObject | undefined)?.updated as string);

/**
 * Query for work items updated since `from`, combined with the query of the user. Polarion queries dates per day in
 * the time zone of the server, so the query starts one day early; the trigger filters by the exact time.
 */
export function pollQuery(from: Date, userQuery: string): string {
	const day = new Date(from.getTime() - DAY_MS).toISOString().slice(0, 10).replace(/-/g, '');
	const window = `updated:[${day} TO *]`;
	return userQuery.trim() ? `${window} AND (${userQuery.trim()})` : window;
}

/** Key of one change: the same work item with a later update is a new change */
const changeKey = (item: IDataObject) =>
	`${item.id as string}|${(item.attributes as IDataObject | undefined)?.updated as string}`;

/**
 * Changes since `from` that the trigger has not emitted yet, oldest first, and the keys to remember for the next
 * poll. The trigger remembers only changes from `nextFrom` on; older ones are outside every later window.
 */
export function newChanges(
	items: IDataObject[],
	seen: string[],
	from: Date,
	nextFrom: Date,
): { emit: IDataObject[]; seen: string[] } {
	const known = new Set(seen);
	const emit = items
		.filter((item) => {
			// An item that moved between two page requests can be in the list twice
			if (!(updatedAt(item) >= from.getTime()) || known.has(changeKey(item))) return false;
			known.add(changeKey(item));
			return true;
		})
		.sort((a, b) => updatedAt(a) - updatedAt(b));
	const keep = [...seen, ...emit.map(changeKey)].filter(
		(key) => !(Date.parse(key.slice(key.lastIndexOf('|') + 1)) < nextFrom.getTime()),
	);
	// No cap: the window bounds the keys, and a dropped key inside it would start the workflow again
	return { emit, seen: keep };
}

/** Items whose last field value the trigger keeps; those it read longest ago drop out first and count as not seen */
export const MAX_VALUES = 20_000;

/** Value of a field: an attribute, else the IDs of a relationship such as assignee; null when it is empty */
function fieldValue(item: IDataObject, field: string): unknown {
	const attribute = (item.attributes as IDataObject | undefined)?.[field];
	const relationship = (item.relationships as IDataObject | undefined)?.[field] as
		IDataObject | undefined;
	const data = relationship?.data;
	const value =
		attribute !== undefined
			? attribute
			: Array.isArray(data)
				? data.map((d) => (d as IDataObject).id)
				: (data as IDataObject | undefined)?.id;
	return value === '' || (Array.isArray(value) && !value.length) ? null : (value ?? null);
}

/** Text to compare; the order of a list is no change */
const compareText = (value: unknown) =>
	JSON.stringify(Array.isArray(value) ? value.map((v) => JSON.stringify(v)).sort() : value);

export interface FieldChange {
	field: string;
	/** Null when the field was empty, or on the first sight of the item */
	from: unknown;
	to: unknown;
	/** The trigger has no earlier value of this item, so the field may be unchanged */
	firstSeen: boolean;
}

/**
 * Changes in which `field` changed, to `changedTo` when it is set, and the last values to keep. In a field with a
 * list, such as assignee, `changedTo` matches when it is new in the list. Polarion has no history of field values in
 * its REST API, so the trigger compares with the value it saw last. An item that it did not see yet counts as
 * changed when the field has a value.
 */
export function fieldChanges(
	items: IDataObject[],
	values: Record<string, unknown>,
	field: string,
	changedTo: string,
): {
	emit: Array<{ item: IDataObject; change: FieldChange }>;
	values: Record<string, unknown>;
} {
	const next = { ...values };
	const emit: Array<{ item: IDataObject; change: FieldChange }> = [];
	const matches = (value: unknown) =>
		(Array.isArray(value) ? value : [value]).some((v) => String(v ?? '') === changedTo);
	for (const item of items) {
		const id = item.id as string;
		const firstSeen = !(id in next);
		const from = next[id] ?? null;
		const to = fieldValue(item, field);
		// Delete first: the key moves to the end, so the items read longest ago drop out first
		delete next[id];
		next[id] = to;
		if (compareText(from) === compareText(to)) continue;
		if (changedTo && (!matches(to) || matches(from))) continue;
		emit.push({ item, change: { field, from, to, firstSeen } });
	}
	const ids = Object.keys(next);
	for (const id of ids.slice(0, Math.max(0, ids.length - MAX_VALUES))) delete next[id];
	return { emit, values: next };
}

/**
 * Whether a Polarion query names the field, for example status:done, assignee.id:u1 or HAS_VALUE:status. It does not
 * look into SQL queries.
 */
export function queriesField(query: string, field: string): boolean {
	const name = field.replace(/[^\w]/g, '\\$&');
	// A quoted text can contain the name and a colon
	const unquoted = query.replace(/"(\\.|[^"\\])*"/g, '""');
	if (new RegExp(`\\bHAS_VALUE\\s*:[\\s("]*${name}(?![\\w-])`).test(query)) return true;
	return new RegExp(`(?<![\\w.]|\\w-)${name}(\\.\\w+)*\\s*:`).test(unquoted);
}

/** A window that one poll could not read to the end */
interface Backlog {
	/** List and query of the backlog: after a change of the parameters, the page numbers do not fit */
	list?: string;
	from: string;
	to: string;
	/** Next page to read */
	page: number;
	/** Number of items in the list at the last read, to see deletes between two reads */
	count?: number;
	/** Oldest update that the trigger emitted in this window, and the keys with exactly that time */
	low?: number;
	lowKeys: string[];
}

interface PollState {
	/** Time of the first poll: older changes never start the workflow */
	start?: string;
	checkpoint?: string;
	seen?: string[];
	backlog?: Backlog;
	/** Field that `values` belongs to */
	field?: string;
	/** Last value of the field per item ID, read longest ago first */
	values?: Record<string, unknown>;
}

const WATCH: Record<string, { type: string; since?: string }> = {
	workItem: { type: 'workitems' },
	testRun: { type: 'testruns', since: '2310' },
	document: { type: 'documents', since: '2512' },
};

export class PolarionTrigger implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Polarion Trigger',
		name: 'polarionTrigger',
		icon: { light: 'file:polarion.svg', dark: 'file:polarion.dark.svg' },
		group: ['trigger'],
		version: 1,
		description:
			'Starts the workflow when work items, test runs or documents in a Polarion project are created or updated',
		subtitle:
			'={{({ testRun: "Test run", document: "Document" })[$parameter["watch"]] ?? "Work item"}} {{$parameter["triggerOn"] === "fieldChanged" ? "field changed" : "created or updated"}}',
		defaults: { name: 'Polarion Trigger' },
		polling: true,
		inputs: [],
		outputs: [NodeConnectionTypes.Main],
		credentials: [{ name: 'polarionApi', required: true }],
		properties: [
			{
				displayName:
					'Polls Polarion for work items, test runs or documents whose Updated date is in the poll window. Best effort: see the README for limits, for example deleted items do not start the workflow.',
				name: 'notice',
				type: 'notice',
				default: '',
			},
			{ ...projectField, displayOptions: undefined },
			{
				displayName: 'Watch',
				name: 'watch',
				type: 'options',
				required: true,
				noDataExpression: true,
				options: [
					{ name: 'Work Items', value: 'workItem' },
					{
						name: 'Test Runs',
						value: 'testRun',
						description:
							'For example a test run whose status changed. Needs Polarion 2310 or later.',
					},
					{
						name: 'Documents',
						value: 'document',
						description: 'Documents of all spaces of the project. Needs Polarion 2512 or later.',
					},
				],
				default: 'workItem',
			},
			{
				displayName: 'Trigger On',
				name: 'triggerOn',
				type: 'options',
				noDataExpression: true,
				options: [
					{
						name: 'Created or Updated',
						value: 'updated',
						description: 'Start the workflow on each change',
					},
					{
						name: 'Field Changed',
						value: 'fieldChanged',
						description:
							'Start the workflow only when one field changes. The trigger compares with the value of the last poll.',
					},
				],
				default: 'updated',
			},
			{
				displayName: 'Field ID',
				name: 'field',
				type: 'string',
				default: 'status',
				required: true,
				placeholder: 'status',
				displayOptions: { show: { triggerOn: ['fieldChanged'] } },
				description:
					'ID of a standard or custom field, for example status or assignee. IDs are case-sensitive. The Query must not contain this field.',
			},
			{
				displayName: 'Simplify',
				name: 'simplify',
				type: 'boolean',
				default: true,
				description: 'Whether to return a flat object instead of the JSON:API resource',
			},
			{
				displayName: 'Options',
				name: 'options',
				type: 'collection',
				placeholder: 'Add Option',
				default: {},
				options: [
					{
						displayName: 'Query',
						name: 'query',
						type: 'string',
						default: '',
						placeholder: 'type:requirement',
						description:
							'Only work items, test runs or documents that match this Polarion query, for example type:requirement. Empty: all.',
					},
					{
						displayName: 'Changed To',
						name: 'changedTo',
						type: 'string',
						default: '',
						placeholder: 'done',
						displayOptions: { show: { '/triggerOn': ['fieldChanged'] } },
						description:
							'Only when the field gets this value, for example done. Empty: any change.',
					},
					{
						displayName: 'Overlap (Minutes)',
						name: 'overlapMinutes',
						type: 'number',
						typeOptions: { minValue: 0, maxValue: 1440 },
						default: 5,
						description:
							'Each poll also reads this many minutes before the last poll, for changes that Polarion indexed late. The trigger drops changes it already emitted.',
					},
				],
			},
		],
	};

	methods = { listSearch: new Polarion().methods.listSearch };

	async poll(this: IPollFunctions): Promise<INodeExecutionData[][] | null> {
		const state = this.getWorkflowStaticData('node') as PollState;
		const project = String(this.getNodeParameter('project', '', { extractValue: true })).trim();
		const options = this.getNodeParameter('options', {}) as {
			query?: string;
			overlapMinutes?: number;
			changedTo?: string;
		};
		const onField = this.getNodeParameter('triggerOn', 'updated') === 'fieldChanged';
		const field = onField ? String(this.getNodeParameter('field', '') ?? '').trim() : '';
		const changedTo = String(options.changedTo ?? '').trim();
		// An expression can be empty
		if (onField && !field) {
			throw new NodeOperationError(this.getNode(), 'Enter a Field ID, for example status');
		}
		const userQuery = options.query ?? '';
		// The trigger does not see an item outside the query: a value that comes back would look unchanged
		if (field && queriesField(userQuery, field)) {
			throw new NodeOperationError(
				this.getNode(),
				`The Query must not contain the field ${field} from Field ID`,
				{
					description: `The trigger would miss changes of ${field} while an item is outside the query. Remove ${field} from the Query, and set the value in Changed To.`,
				},
			);
		}
		const overlap = (options.overlapMinutes ?? 5) * 60_000;
		const simple = this.getNodeParameter('simplify', true) as boolean;
		const { type, since } =
			WATCH[this.getNodeParameter('watch', 'workItem') as string] ?? WATCH.workItem;
		const path = `/projects/${seg(project)}/${type}`;
		// Newest first (`~` is descending in Polarion), so reading can stop at the first page older than the window
		const qs = { [`fields[${type}]`]: '@all', sort: '~updated' };
		const now = new Date();
		const shape = (items: IDataObject[], changes?: FieldChange[]) =>
			this.helpers.returnJsonArray(
				items.map((item, index) => {
					const json = simple ? simplify(item) : item;
					if (!changes) return json;
					// A custom field can have the ID change
					const own = 'change' in json ? { attribute_change: json.change } : {};
					return { ...json, ...own, change: changes[index] as unknown as IDataObject };
				}),
			);

		if (this.getMode() === 'manual') {
			// Sample for the editor: the latest changes, without touching the checkpoint
			const items = await polarionList.call(
				this,
				path,
				{ ...qs, ...(userQuery.trim() ? { query: userQuery.trim() } : {}) },
				5,
				undefined,
				since,
			);
			if (!items.length) return null;
			if (!field) return [shape(items)];
			// The sample has no earlier value: change.to is the current value
			const sample = (item: IDataObject) => ({
				field,
				from: null,
				to: fieldValue(item, field),
				firstSeen: true,
			});
			return [shape(items, items.map(sample))];
		}

		if (!state.checkpoint) {
			// First poll: start now, without the history
			state.start = now.toISOString();
			state.checkpoint = now.toISOString();
			state.seen = [];
			return null;
		}

		const list = `${path}?${userQuery.trim()}`;
		const window: Backlog =
			state.backlog?.list === list
				? state.backlog
				: {
						list,
						// A backlog of other parameters starts again from its start
						from:
							state.backlog?.from ??
							new Date(
								Math.max(
									Date.parse(state.checkpoint) - overlap,
									Date.parse(state.start ?? '') || 0,
								),
							).toISOString(),
						to: now.toISOString(),
						page: 1,
						lowKeys: [],
					};
		const from = new Date(window.from);
		const to = Date.parse(window.to);
		const items: IDataObject[] = [];
		let { page, count } = window;
		// Static data is JSON: no Infinity
		let low = window.low ?? Infinity;
		const lowKeys = new Set(window.lowKeys);
		let done = false;
		let previous = '';
		let flaps = 0;
		let steppedBack = false;
		/** Whether the trigger already read this item in this window, or it belongs to the next window */
		const isRead = (item: IDataObject) => {
			const updated = updatedAt(item);
			return updated > to || updated > low || (updated === low && lowKeys.has(changeKey(item)));
		};
		const started = Date.now();
		for (
			let reads = 0;
			reads < POLL_PAGES && !done && (reads === 0 || Date.now() - started < POLL_MS);
			reads++
		) {
			const body = (await polarionRequest.call(this, 'GET', path, {
				qs: {
					...qs,
					query: pollQuery(from, userQuery),
					'page[size]': PAGE_SIZE,
					'page[number]': page,
				},
				since,
			})) as IDataObject;
			if (!Array.isArray(body.data))
				throw new NodeOperationError(this.getNode(), `Polarion sent no list for page ${page}`);
			const data = body.data as IDataObject[];
			const total = (body.meta as IDataObject | undefined)?.totalCount;
			const before = count;
			if (steppedBack && typeof total === 'number' && typeof before === 'number' && total > before)
				flaps++;
			steppedBack = false;
			if (
				typeof total === 'number' &&
				typeof count === 'number' &&
				total < count &&
				flaps < MAX_FLAPS
			) {
				// Items were deleted since the last read and the rest moved up: read again from where the moved items are now
				page = Math.max(1, page - Math.ceil((count - total) / PAGE_SIZE));
				count = total;
				previous = '';
				steppedBack = true;
				continue;
			}
			if (typeof total === 'number') count = total;
			const key = data.map((d) => d.id).join('\n');
			// The same page again with the same count: the server ignores the page number
			if (data.length && key === previous && total === before) {
				throw new NodeOperationError(
					this.getNode(),
					`Polarion sent the same page twice (page ${page}). The server may not support paging; Polarion 2304 or later is needed.`,
				);
			}
			previous = key;
			for (const item of data) {
				// Newer changes belong to the next window. Items at or above `low` moved down after a change on top: emitted.
				if (isRead(item)) continue;
				const updated = updatedAt(item);
				if (updated < low) {
					low = updated;
					lowKeys.clear();
				}
				lowKeys.add(changeKey(item));
				items.push(item);
			}
			const links = body.links as IDataObject | undefined;
			done =
				!data.length ||
				(links ? !links.next : data.length < PAGE_SIZE) ||
				data.some((item) => updatedAt(item) < from.getTime());
			page++;
		}
		// Only after the pages were read: a failed page leaves the state where it was
		const { emit, seen } = newChanges(items, state.seen ?? [], from, new Date(to - overlap));
		state.seen = seen;
		let output: INodeExecutionData[];
		if (field) {
			// Values of another field do not fit
			const changed = fieldChanges(
				emit,
				state.field === field ? (state.values ?? {}) : {},
				field,
				changedTo,
			);
			state.field = field;
			state.values = changed.values;
			output = shape(
				changed.emit.map((e) => e.item),
				changed.emit.map((e) => e.change),
			);
		} else {
			delete state.field;
			delete state.values;
			output = shape(emit);
		}
		if (done) {
			state.checkpoint = window.to;
			delete state.backlog;
		} else {
			state.backlog = {
				...window,
				page,
				count,
				low: Number.isFinite(low) ? low : undefined,
				lowKeys: [...lowKeys],
			};
		}
		return output.length ? [output] : null;
	}
}
