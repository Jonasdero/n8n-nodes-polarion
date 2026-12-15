import type {
	IDataObject,
	INodeExecutionData,
	INodeType,
	INodeTypeDescription,
	IPollFunctions,
} from 'n8n-workflow';
import { NodeConnectionTypes } from 'n8n-workflow';
import { projectField } from '../Polarion/descriptions';
import { polarionList, seg, simplify } from '../Polarion/GenericFunctions';
import { Polarion } from '../Polarion/Polarion.node';

/** Most `id|updated` keys the trigger remembers between polls */
export const MAX_SEEN = 10_000;

const DAY_MS = 86_400_000;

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
	return { emit, seen: keep.slice(-MAX_SEEN) };
}

interface PollState {
	/** Time of the first poll: older changes never start the workflow */
	start?: string;
	checkpoint?: string;
	seen?: string[];
}

export class PolarionTrigger implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Polarion Trigger',
		name: 'polarionTrigger',
		icon: { light: 'file:polarion.svg', dark: 'file:polarion.dark.svg' },
		group: ['trigger'],
		version: 1,
		description: 'Starts the workflow when work items in a Polarion project are created or updated',
		subtitle: '={{"Work item created or updated"}}',
		defaults: { name: 'Polarion Trigger' },
		polling: true,
		inputs: [],
		outputs: [NodeConnectionTypes.Main],
		credentials: [{ name: 'polarionApi', required: true }],
		properties: [
			{
				displayName:
					'Polls Polarion for work items whose Updated date is in the poll window. Best effort: see the README for limits, for example deleted work items do not start the workflow.',
				name: 'notice',
				type: 'notice',
				default: '',
			},
			{ ...projectField, displayOptions: undefined },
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
						description: 'Only work items that match this Polarion query. Empty: all work items.',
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
		};
		const userQuery = options.query ?? '';
		const overlap = (options.overlapMinutes ?? 5) * 60_000;
		const simple = this.getNodeParameter('simplify', true) as boolean;
		const path = `/projects/${seg(project)}/workitems`;
		// Newest first (`~` is descending in Polarion), so reading can stop at the first page older than the window
		const qs = { 'fields[workitems]': '@all', sort: '~updated' };
		const now = new Date();
		const shape = (items: IDataObject[]) =>
			this.helpers.returnJsonArray(simple ? items.map(simplify) : items);

		if (this.getMode() === 'manual') {
			// Sample for the editor: the latest changes, without touching the checkpoint
			const items = await polarionList.call(
				this,
				path,
				{ ...qs, ...(userQuery.trim() ? { query: userQuery.trim() } : {}) },
				5,
			);
			return items.length ? [shape(items)] : null;
		}

		if (!state.checkpoint) {
			// First poll: start now, without the history
			state.start = now.toISOString();
			state.checkpoint = now.toISOString();
			state.seen = [];
			return null;
		}

		const from = new Date(
			Math.max(Date.parse(state.checkpoint) - overlap, Date.parse(state.start ?? '') || 0),
		);
		const items = await polarionList.call(
			this,
			path,
			{ ...qs, query: pollQuery(from, userQuery) },
			Infinity,
			(page) => page.some((item) => updatedAt(item) < from.getTime()),
		);
		// Only after the whole window was read: a failed page leaves the checkpoint where it was
		const { emit, seen } = newChanges(
			items,
			state.seen ?? [],
			from,
			new Date(now.getTime() - overlap),
		);
		state.checkpoint = now.toISOString();
		state.seen = seen;
		return emit.length ? [shape(emit)] : null;
	}
}
