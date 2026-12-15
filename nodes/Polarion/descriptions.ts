import type { INodeProperties } from 'n8n-workflow';
import { documentProperties } from './documentDescriptions';

/** Project picker for every operation that works inside one project */
export const projectField: INodeProperties = {
	displayName: 'Project',
	name: 'project',
	type: 'resourceLocator',
	default: { mode: 'list', value: '' },
	required: true,
	description: 'The Polarion project',
	modes: [
		{
			displayName: 'From List',
			name: 'list',
			type: 'list',
			typeOptions: { searchListMethod: 'searchProjects', searchable: true },
		},
		{
			displayName: 'ID',
			name: 'id',
			type: 'string',
			placeholder: 'MyProject',
		},
	],
};

const workItemId = (operations: Record<string, string[]>): INodeProperties => ({
	displayName: 'Work Item ID',
	name: 'workItemId',
	type: 'string',
	required: true,
	default: '',
	placeholder: 'WI-123',
	description: 'ID of the work item, for example WI-123 or MyProject/WI-123',
	displayOptions: { show: operations },
});

const html = (displayName: string, name: string, description: string): INodeProperties => ({
	displayName,
	name,
	type: 'string',
	typeOptions: { rows: 4 },
	default: '',
	description,
});

/** Fields of a work item that create and update share */
const workItemFields: INodeProperties[] = [
	{
		displayName: 'Assignee IDs',
		name: 'assignees',
		type: 'string',
		default: '',
		placeholder: 'jdoe, asmith',
		description: 'Comma-separated user IDs. Replaces the current assignees.',
	},
	html('Description', 'description', 'Text of the work item. HTML is allowed.'),
	{
		displayName: 'Description Format',
		name: 'descriptionFormat',
		type: 'options',
		options: [
			{ name: 'HTML', value: 'text/html' },
			{ name: 'Plain Text', value: 'text/plain' },
		],
		default: 'text/html',
	},
	{
		displayName: 'Priority Name or ID',
		name: 'priority',
		type: 'options',
		description:
			'Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>',
		typeOptions: { loadOptionsMethod: 'getPriorities', loadOptionsDependsOn: ['project.value'] },
		default: '',
	},
	{
		displayName: 'Severity Name or ID',
		name: 'severity',
		type: 'options',
		description:
			'Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>',
		typeOptions: { loadOptionsMethod: 'getSeverities', loadOptionsDependsOn: ['project.value'] },
		default: '',
	},
	{
		displayName: 'Status Name or ID',
		name: 'status',
		type: 'options',
		typeOptions: {
			loadOptionsMethod: 'getStatuses',
			loadOptionsDependsOn: ['project.value', 'type'],
		},
		default: '',
		description:
			'The project workflow can refuse a status change. Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
	},
	{
		displayName: 'Custom Attributes (JSON)',
		name: 'attributesJson',
		type: 'json',
		default: '{}',
		description:
			'More attributes as JSON object, for example custom fields: {"dueDate": "2026-12-31", "myCustomField": "value"}. A key that is also set by another field fails.',
	},
	{
		displayName: 'Relationships (JSON)',
		name: 'relationshipsJson',
		type: 'json',
		default: '{}',
		description:
			'More relationships as JSON:API relationships object. The README has an example. A key that is also set by another field fails.',
	},
];

const outputField = (show: Record<string, string[]>): INodeProperties[] => [
	{
		displayName: 'Output',
		name: 'output',
		type: 'options',
		default: 'simplified',
		displayOptions: { show },
		options: [
			{
				name: 'Simplified',
				value: 'simplified',
				description:
					'The basic fields of Polarion as flat object: ID, attributes and IDs of related items',
			},
			{
				name: 'Raw',
				value: 'raw',
				description: 'All fields as JSON:API resource, as Polarion sends them',
			},
			{
				name: 'Selected Fields',
				value: 'selected',
				description: 'Only the fields you name, as flat object',
			},
		],
	},
	{
		displayName: 'Fields',
		name: 'fields',
		type: 'string',
		default: '',
		required: true,
		placeholder: 'title,status,updated',
		description:
			'Comma-separated field names. Relationships such as author or assignee count as fields.',
		displayOptions: { show: { ...show, output: ['selected'] } },
	},
];

const getManyFields = (resource: string): INodeProperties[] => [
	{
		displayName: 'Return All',
		name: 'returnAll',
		type: 'boolean',
		default: false,
		description: 'Whether to return all results or only up to a given limit',
		displayOptions: { show: { resource: [resource], operation: ['getAll'] } },
	},
	{
		displayName: 'Limit',
		name: 'limit',
		type: 'number',
		typeOptions: { minValue: 1 },
		default: 50,
		description: 'Max number of results to return',
		displayOptions: { show: { resource: [resource], operation: ['getAll'], returnAll: [false] } },
	},
];

export const properties: INodeProperties[] = [
	{
		displayName: 'Resource',
		name: 'resource',
		type: 'options',
		noDataExpression: true,
		options: [
			{ name: 'Comment', value: 'comment' },
			{ name: 'Document', value: 'document' },
			{ name: 'Document Part', value: 'documentPart' },
			{ name: 'Linked Work Item', value: 'linkedWorkItem' },
			{ name: 'Project', value: 'project' },
			{ name: 'Work Item', value: 'workItem' },
		],
		default: 'workItem',
	},
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: ['workItem'] } },
		options: [
			{ name: 'Create', value: 'create', action: 'Create a work item' },
			{
				name: 'Delete',
				value: 'delete',
				action: 'Delete a work item',
				description: 'Delete a work item for good. Polarion keeps it only in the history.',
			},
			{ name: 'Get', value: 'get', action: 'Get a work item' },
			{
				name: 'Get Many',
				value: 'getAll',
				action: 'Get many work items',
				description: 'Search work items of a project with a Polarion query',
			},
			{ name: 'Update', value: 'update', action: 'Update a work item' },
		],
		default: 'get',
	},
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: ['project'] } },
		options: [
			{ name: 'Get', value: 'get', action: 'Get a project' },
			{ name: 'Get Many', value: 'getAll', action: 'Get many projects' },
		],
		default: 'getAll',
	},
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: ['comment'] } },
		options: [{ name: 'Create', value: 'create', action: 'Add a comment to a work item' }],
		default: 'create',
	},
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: ['linkedWorkItem'] } },
		options: [{ name: 'Create', value: 'create', action: 'Link two work items' }],
		default: 'create',
	},
	...documentProperties.slice(0, 2),

	// Two definitions: n8n shows a parameter when all keys of `show` match, so one cannot express "not Project Get Many"
	{
		...projectField,
		displayOptions: {
			show: { resource: ['comment', 'document', 'documentPart', 'linkedWorkItem', 'workItem'] },
		},
	},
	{ ...projectField, displayOptions: { show: { resource: ['project'], operation: ['get'] } } },

	// Work item
	workItemId({ resource: ['workItem'], operation: ['delete', 'get', 'update'] }),
	workItemId({ resource: ['comment', 'linkedWorkItem'] }),
	{
		displayName: 'Type Name or ID',
		name: 'type',
		type: 'options',
		description:
			'Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>',
		typeOptions: { loadOptionsMethod: 'getWorkItemTypes', loadOptionsDependsOn: ['project.value'] },
		required: true,
		default: '',
		displayOptions: { show: { resource: ['workItem'], operation: ['create'] } },
	},
	{
		displayName: 'Title',
		name: 'title',
		type: 'string',
		required: true,
		default: '',
		displayOptions: { show: { resource: ['workItem'], operation: ['create'] } },
	},
	{
		displayName: 'Additional Fields',
		name: 'additionalFields',
		type: 'collection',
		placeholder: 'Add Field',
		default: {},
		displayOptions: { show: { resource: ['workItem'], operation: ['create'] } },
		options: [
			...workItemFields,
			{
				displayName: 'Document',
				name: 'document',
				type: 'resourceLocator',
				default: { mode: 'list', value: '' },
				description:
					'Create the work item in this document, at its end. The list needs Polarion 2512 or later.',
				modes: [
					{
						displayName: 'From List',
						name: 'list',
						type: 'list',
						typeOptions: { searchListMethod: 'searchAllDocuments', searchable: true },
					},
					{
						displayName: 'Space/Name',
						name: 'path',
						type: 'string',
						placeholder: '_default/Requirements Specification',
						hint: 'The space and the name of the document, separated by a slash',
					},
				],
			},
		],
	},
	{
		displayName: 'Update Fields',
		name: 'updateFields',
		type: 'collection',
		placeholder: 'Add Field',
		default: {},
		displayOptions: { show: { resource: ['workItem'], operation: ['update'] } },
		options: [
			{ displayName: 'Title', name: 'title', type: 'string', default: '' },
			...workItemFields,
		],
	},
	...getManyFields('workItem'),
	{
		displayName: 'Query',
		name: 'query',
		type: 'string',
		default: '',
		placeholder: 'type:requirement AND status:open',
		description:
			'Polarion query in Lucene syntax, as in the search field of Polarion. Empty: all work items of the project.',
		displayOptions: { show: { resource: ['workItem'], operation: ['getAll'] } },
	},
	...outputField({ resource: ['workItem'], operation: ['get', 'getAll', 'update'] }),

	// Project
	...getManyFields('project'),
	...outputField({ resource: ['project'] }),

	// Comment
	{
		...html('Text', 'text', 'Text of the comment. HTML is allowed.'),
		required: true,
		displayOptions: { show: { resource: ['comment'] } },
	},
	{
		displayName: 'Title',
		name: 'commentTitle',
		type: 'string',
		default: '',
		displayOptions: { show: { resource: ['comment'] } },
	},

	// Linked work item
	{
		displayName: 'Role Name or ID',
		name: 'role',
		type: 'options',
		description:
			'Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>',
		typeOptions: { loadOptionsMethod: 'getLinkRoles', loadOptionsDependsOn: ['project.value'] },
		required: true,
		default: '',
		displayOptions: { show: { resource: ['linkedWorkItem'] } },
	},
	{
		displayName: 'Target Work Item ID',
		name: 'targetWorkItemId',
		type: 'string',
		required: true,
		default: '',
		placeholder: 'WI-456',
		description:
			'The work item to link to. WI-456 for one in the same project, OtherProject/WI-456 for one in another project.',
		displayOptions: { show: { resource: ['linkedWorkItem'] } },
	},

	// Document and document part
	...documentProperties.slice(2),
	...getManyFields('document'),
	...getManyFields('documentPart'),
	...outputField({ resource: ['document'] }),
	...outputField({ resource: ['documentPart'], operation: ['get', 'getAll'] }),
];
