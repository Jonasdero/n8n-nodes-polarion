import type {
	FieldType,
	IDataObject,
	IExecuteFunctions,
	ILoadOptionsFunctions,
	ResourceMapperField,
	ResourceMapperFields,
	ResourceMapperValue,
} from 'n8n-workflow';
import { NodeOperationError } from 'n8n-workflow';
import {
	polarionList,
	polarionRequest,
	seg,
	unknownAddress,
	workItemIdIn,
} from './GenericFunctions';

type Context = IExecuteFunctions | ILoadOptionsFunctions;
type Kinds = Record<string, string>;

/** Fields that have their own parameter, or that Polarion sets itself */
const OWN_FIELDS = [
	'id',
	'type',
	'title',
	'description',
	'status',
	'priority',
	'severity',
	'created',
	'updated',
	'resolvedOn',
	'outlineNumber',
];

const FIELD_TYPE: Record<string, FieldType> = {
	integer: 'number',
	float: 'number',
	currency: 'number',
	date: 'dateTime',
	'date-time': 'dateTime',
	boolean: 'boolean',
	enumeration: 'options',
};

interface Metadata {
	label?: string;
	type?: { kind?: string; multi?: boolean };
}

/** The fields of a work item type that the mapper can set: field ID, label and kind */
async function fieldsOf(
	this: Context,
	project: string,
	type: string,
): Promise<Array<{ id: string; label: string; kind: string }>> {
	const body = await polarionRequest.call(
		this,
		'GET',
		`/projects/${seg(project)}/actions/getFieldsMetadata`,
		{ qs: { resourceType: 'workitems', targetType: type }, since: '2512' },
	);
	const attributes = ((body.data as IDataObject)?.attributes ?? {}) as Record<string, Metadata>;
	// shortcut: multi-value fields and structures are left out; they stay possible in Custom Attributes (JSON)
	return Object.entries(attributes)
		.filter(
			([id, m]) =>
				!OWN_FIELDS.includes(id) &&
				!m.type?.multi &&
				!['structure', 'relationship'].includes(m.type?.kind ?? ''),
		)
		.map(([id, m]) => ({
			id,
			label: m.label && !m.label.startsWith('MESSAGE NOT FOUND') ? m.label : id,
			kind: m.type?.kind ?? 'string',
		}));
}

/** The type of the work item: from the Type parameter on create, from Polarion on update */
async function workItemType(
	this: Context,
	project: string,
	workItemInput: unknown,
): Promise<string> {
	const body = await polarionRequest.call(
		this,
		'GET',
		`/projects/${seg(project)}/workitems/${seg(workItemIdIn(project, workItemInput))}`,
		{ qs: { 'fields[workitems]': 'type' } },
	);
	return String(((body.data as IDataObject)?.attributes as IDataObject)?.type ?? '');
}

/** resourceMapping method: the custom fields of the selected work item type */
export async function getCustomFields(this: ILoadOptionsFunctions): Promise<ResourceMapperFields> {
	const param = (name: string) =>
		String(this.getCurrentNodeParameter(name, { extractValue: true }) ?? '').trim();
	const project = param('project');
	const create = param('operation') === 'create';
	// An expression that the editor cannot resolve yet arrives as text: there is no type to list fields for
	if ([project, param(create ? 'type' : 'workItemId')].some((v) => v.startsWith('='))) {
		return {
			fields: [],
			emptyFieldsNotice:
				'The project, type or work item is an expression. Set the custom fields in Custom Attributes (JSON).',
		};
	}
	const type = create
		? param('type')
		: param('workItemId') && (await workItemType.call(this, project, param('workItemId')));
	if (!project || !type) return { fields: [] };
	let fields: Awaited<ReturnType<typeof fieldsOf>>;
	try {
		fields = await fieldsOf.call(this, project, type);
	} catch (error) {
		if (!unknownAddress(error)) throw new NodeOperationError(this.getNode(), error as Error);
		// Before 2512: no list, but the rest of the node works
		return {
			fields: [],
			emptyFieldsNotice:
				'Polarion lists custom fields from version 2512 on. Set them in Custom Attributes (JSON).',
		};
	}
	return {
		fields: await Promise.all(
			fields.map(async ({ id, label, kind }): Promise<ResourceMapperField> => {
				const field: ResourceMapperField = {
					id,
					displayName: label,
					required: false,
					defaultMatch: false,
					display: true,
					type: FIELD_TYPE[kind] ?? 'string',
				};
				if (kind !== 'enumeration') return field;
				const options = await polarionList.call(
					this,
					`/projects/${seg(project)}/workitems/fields/${seg(id)}/actions/getAvailableOptions`,
					{ type },
					1000,
				);
				field.options = options
					.filter((o) => !o.hidden)
					.map((o) => ({ name: (o.name as string) || (o.id as string), value: o.id as string }));
				return field;
			}),
		),
	};
}

/** A value of the mapper in the form Polarion expects for the kind of the field */
export function customValue(kind: string, input: unknown): unknown {
	if (kind === 'text' || kind === 'text/html') {
		return { type: kind === 'text' ? 'text/plain' : 'text/html', value: String(input) };
	}
	if (kind === 'boolean') {
		const text = String(input).trim().toLowerCase();
		if (text !== 'true' && text !== 'false')
			throw new Error(`"${String(input)}" is not true or false`);
		return text === 'true';
	}
	if (['integer', 'float', 'currency'].includes(kind)) {
		const number = Number(input);
		if (typeof input === 'boolean' || String(input).trim() === '' || !Number.isFinite(number)) {
			throw new Error(`"${String(input)}" is not a number`);
		}
		if (kind === 'integer' && !Number.isSafeInteger(number)) {
			throw new Error(`"${String(input)}" is not a whole number`);
		}
		return number;
	}
	if (kind === 'date') {
		// A Date is a moment: its calendar day is the day where n8n runs, not the day in UTC
		if (input instanceof Date) {
			if (Number.isNaN(input.getTime())) throw new Error('The date is not valid');
			const pad = (n: number) => String(n).padStart(2, '0');
			return `${input.getFullYear()}-${pad(input.getMonth() + 1)}-${pad(input.getDate())}`;
		}
		const day = String(input).slice(0, 10);
		const parsed = new Date(`${day}T00:00:00Z`);
		if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== day) {
			throw new Error(`"${String(input)}" is not a date such as 2026-12-31`);
		}
		return day;
	}
	if (kind === 'date-time') {
		const date = new Date(input as string);
		if (Number.isNaN(date.getTime())) throw new Error(`"${String(input)}" is not a date and time`);
		return date.toISOString();
	}
	return input;
}

/** Kinds of fields per work item type, read once for each execution */
const kindCache = new WeakMap<object, Map<string, Promise<Kinds>>>();

/** The attributes from the Custom Fields mapper of Create or Update */
export async function customAttributes(
	this: IExecuteFunctions,
	i: number,
	project: string,
	type: string | (() => Promise<string>),
): Promise<IDataObject> {
	const mapper = this.getNodeParameter('customFields', i, null) as ResourceMapperValue | null;
	const values = Object.entries(mapper?.value ?? {}).filter(
		([, v]) => v !== null && v !== undefined && v !== '',
	);
	if (!values.length) return {};
	const typeId = typeof type === 'string' ? type : await type();
	let cache = kindCache.get(this);
	if (!cache) kindCache.set(this, (cache = new Map()));
	const key = `${project}/${typeId}`;
	if (!cache.has(key)) {
		cache.set(
			key,
			fieldsOf
				.call(this, project, typeId)
				.then((fields) => Object.fromEntries(fields.map((f) => [f.id, f.kind]))),
		);
	}
	const kinds = await cache.get(key)!;
	const attributes: IDataObject = {};
	for (const [id, input] of values) {
		if (!kinds[id]) {
			throw new NodeOperationError(
				this.getNode(),
				`Custom field ${id} is not a field of work item type ${typeId} that the mapper can set. Set it in Custom Attributes (JSON).`,
				{ itemIndex: i },
			);
		}
		try {
			attributes[id] = customValue(kinds[id], input) as IDataObject[string];
		} catch (cause) {
			throw new NodeOperationError(
				this.getNode(),
				`Custom field ${id}: ${(cause as Error).message}`,
				{
					itemIndex: i,
				},
			);
		}
	}
	return attributes;
}

/** Fetch the type of a work item for {@link customAttributes} on update */
export const typeOfWorkItem = (context: IExecuteFunctions, project: string, input: unknown) => () =>
	workItemType.call(context, project, input);
