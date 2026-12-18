import type { INodeProperties } from 'n8n-workflow';
import { documentProperties, workItemField } from './documentDescriptions';
import { planOperations, planProperties } from './planDescriptions';
import { testOperations, testProperties } from './testDescriptions';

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
		displayName: 'Assignee Names or IDs',
		name: 'assignees',
		type: 'multiOptions',
		typeOptions: { loadOptionsMethod: 'getUsers' },
		default: [],
		description:
			'Replaces the current assignees. The list shows the first 1000 users. Choose from the list, or specify IDs using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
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
				name: 'Simplified (Plain Text)',
				value: 'text',
				description:
					'All fields as flat object; each text such as the description is a plain string without HTML. Good for AI agents.',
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
			{ name: 'Approval', value: 'approval' },
			{ name: 'Attachment', value: 'attachment' },
			{ name: 'Comment', value: 'comment' },
			{ name: 'Document', value: 'document' },
			{ name: 'Document Part', value: 'documentPart' },
			{ name: 'Hyperlink', value: 'hyperlink' },
			{ name: 'Linked Work Item', value: 'linkedWorkItem' },
			{ name: 'Plan', value: 'plan' },
			{ name: 'Project', value: 'project' },
			{ name: 'Test Record', value: 'testRecord' },
			{ name: 'Test Run', value: 'testRun' },
			{ name: 'Test Step', value: 'testStep' },
			{ name: 'User', value: 'user' },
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
			{
				name: 'Create',
				value: 'create',
				action: 'Create a work item',
				description: 'Create a work item, optionally at the end of a document',
			},
			{
				name: 'Delete',
				value: 'delete',
				action: 'Delete a work item',
				description: 'Delete a work item for good. Polarion keeps it only in the history.',
			},
			{
				name: 'Get',
				value: 'get',
				action: 'Get a work item',
				description: 'Read one work item by its ID',
			},
			{
				name: 'Get Many',
				value: 'getAll',
				action: 'Get many work items',
				description: 'Search work items of a project with a Polarion query',
			},
			{
				name: 'Update',
				value: 'update',
				action: 'Update a work item',
				description: 'Change fields of a work item or run a workflow action such as Approve',
			},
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
			{
				name: 'Get Many',
				value: 'getAll',
				action: 'Get many projects',
				description: 'List the projects the user can read',
			},
		],
		default: 'getAll',
	},
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: ['user'] } },
		options: [
			{ name: 'Get', value: 'get', action: 'Get a user' },
			{
				name: 'Get Many',
				value: 'getAll',
				action: 'Get many users',
				description: 'List or search the users of Polarion',
			},
		],
		default: 'getAll',
	},
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: ['comment'] } },
		options: [
			{
				name: 'Create',
				value: 'create',
				action: 'Add a comment',
				description: 'Add a comment to a work item or test run, or a reply to a comment',
			},
			{
				name: 'Get Many',
				value: 'getAll',
				action: 'Get many comments',
				description:
					'Read the comments of a work item or test run, with replies and resolved state',
			},
			{
				name: 'Update',
				value: 'update',
				action: 'Resolve or reopen a comment',
				description: 'Mark a comment as resolved or as not resolved',
			},
		],
		default: 'create',
	},
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: ['linkedWorkItem'] } },
		options: [
			{
				name: 'Create',
				value: 'create',
				action: 'Link two work items',
				description: 'Link the work item to a target work item with a role',
			},
			{
				name: 'Delete',
				value: 'delete',
				action: 'Remove a link between two work items',
				description: 'Remove the link with this role to the target work item',
			},
			{
				name: 'Get Many',
				value: 'getAll',
				action: 'Get many links of a work item',
				description: 'Read the links from the work item, or the links to it',
			},
		],
		default: 'create',
	},
	...documentProperties.slice(0, 2),
	...testOperations,
	...planOperations,
	{
		displayName: 'Parent',
		name: 'parent',
		type: 'options',
		noDataExpression: true,
		options: [
			{ name: 'Work Item', value: 'workItem' },
			{ name: 'Test Run', value: 'testRun', description: 'Needs Polarion 2310 or later' },
		],
		default: 'workItem',
		description: 'Whether the comments or attachments belong to a work item or a test run',
		displayOptions: { show: { resource: ['attachment', 'comment'] } },
	},

	// Two definitions: n8n shows a parameter when all keys of `show` match, so one cannot express "not Project Get Many"
	{
		...projectField,
		displayOptions: {
			show: {
				resource: [
					'approval',
					'attachment',
					'comment',
					'document',
					'documentPart',
					'hyperlink',
					'linkedWorkItem',
					'plan',
					'testRecord',
					'testRun',
					'testStep',
					'workItem',
				],
			},
		},
	},
	{ ...projectField, displayOptions: { show: { resource: ['project'], operation: ['get'] } } },

	// Work item
	workItemField('workItemId', 'Work Item', 'The work item', {
		show: { resource: ['workItem'], operation: ['delete', 'get', 'update'] },
	}),
	workItemField('workItemId', 'Work Item', 'The work item', {
		show: { resource: ['attachment', 'comment'], parent: ['workItem'] },
	}),
	workItemField('workItemId', 'Work Item', 'The work item', {
		show: { resource: ['linkedWorkItem'] },
	}),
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
			{
				displayName: 'Workflow Action Name or ID',
				name: 'workflowAction',
				type: 'options',
				typeOptions: {
					loadOptionsMethod: 'getWorkflowActions',
					loadOptionsDependsOn: ['project.value', 'workItemId.value'],
				},
				default: '',
				description:
					'Run this action of the workflow, for example Approve. The list needs Polarion 2310 or later. Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
			},
		],
	},
	{
		displayName: 'Custom Fields',
		name: 'customFields',
		type: 'resourceMapper',
		noDataExpression: true,
		default: { mappingMode: 'defineBelow', value: null },
		description: 'Custom fields of the work item type. The list needs Polarion 2512 or later.',
		typeOptions: {
			loadOptionsDependsOn: ['project.value', 'type', 'workItemId.value'],
			resourceMapper: {
				resourceMapperMethod: 'getCustomFields',
				valuesLabel: 'Custom Fields',
				mode: 'add',
				fieldWords: { singular: 'custom field', plural: 'custom fields' },
				addAllFields: false,
				supportAutoMap: false,
				noFieldsError: 'The work item type has no custom fields that this list can set',
			},
		},
		displayOptions: { show: { resource: ['workItem'], operation: ['create', 'update'] } },
	},
	{
		displayName: 'Options',
		name: 'readOptions',
		type: 'collection',
		placeholder: 'Add Option',
		default: {},
		displayOptions: { show: { resource: ['workItem'], operation: ['get', 'getAll'] } },
		options: [
			{
				displayName: 'Revision',
				name: 'revision',
				type: 'string',
				default: '',
				placeholder: '1234',
				description:
					'Read the work item as it was in this revision. Get Many needs Polarion 2404 or later.',
			},
			{
				displayName: 'Sort',
				name: 'sort',
				type: 'string',
				default: '',
				placeholder: '-updated',
				description:
					'Comma-separated field names. A minus sign before a name sorts in descending order.',
				displayOptions: { show: { '/operation': ['getAll'] } },
			},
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
	...outputField({ resource: ['workItem'], operation: ['create', 'get', 'getAll', 'update'] }),

	// Project
	...getManyFields('project'),
	...outputField({ resource: ['project'] }),

	// User
	{
		displayName: 'User',
		name: 'userId',
		type: 'resourceLocator',
		default: { mode: 'list', value: '' },
		required: true,
		displayOptions: { show: { resource: ['user'], operation: ['get'] } },
		modes: [
			{
				displayName: 'From List',
				name: 'list',
				type: 'list',
				typeOptions: { searchListMethod: 'searchUsers', searchable: true },
			},
			{ displayName: 'ID', name: 'id', type: 'string', placeholder: 'jdoe' },
		],
	},
	...getManyFields('user'),
	{
		displayName: 'Query',
		name: 'userQuery',
		type: 'string',
		default: '',
		placeholder: 'name:Doe*',
		description: 'Polarion query in Lucene syntax. Empty: all users.',
		displayOptions: { show: { resource: ['user'], operation: ['getAll'] } },
	},
	...outputField({ resource: ['user'] }),

	// Comment
	{
		...html('Text', 'text', 'Text of the comment. HTML is allowed.'),
		required: true,
		displayOptions: { show: { resource: ['comment'], operation: ['create'] } },
	},
	{
		displayName: 'Title',
		name: 'commentTitle',
		type: 'string',
		default: '',
		displayOptions: { show: { resource: ['comment'], operation: ['create'] } },
	},
	{
		displayName: 'Reply To Name or ID',
		name: 'replyTo',
		type: 'options',
		typeOptions: {
			loadOptionsMethod: 'getComments',
			loadOptionsDependsOn: ['project.value', 'parent', 'workItemId.value', 'testRunId.value'],
		},
		default: '',
		description:
			'Make the comment a reply to this comment. Empty: a new comment. Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
		displayOptions: { show: { resource: ['comment'], operation: ['create'] } },
	},
	{
		displayName: 'Comment Name or ID',
		name: 'commentId',
		type: 'options',
		typeOptions: {
			loadOptionsMethod: 'getComments',
			loadOptionsDependsOn: ['project.value', 'parent', 'workItemId.value', 'testRunId.value'],
		},
		required: true,
		default: '',
		description:
			'Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>',
		displayOptions: { show: { resource: ['comment'], operation: ['update'] } },
	},
	{
		displayName: 'Resolved',
		name: 'resolved',
		type: 'boolean',
		default: true,
		description: 'Whether the comment is resolved',
		displayOptions: { show: { resource: ['comment'], operation: ['update'] } },
	},
	...getManyFields('comment'),
	...outputField({ resource: ['comment'], operation: ['getAll', 'update'] }),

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
		displayOptions: { show: { resource: ['linkedWorkItem'], operation: ['create', 'delete'] } },
	},
	workItemField(
		'targetWorkItemId',
		'Target Work Item',
		'The work item at the other end of the link. The list shows the selected project; for another project enter OtherProject/WI-456 as ID.',
		{ show: { resource: ['linkedWorkItem'], operation: ['create', 'delete'] } },
	),
	{
		displayName: 'Suspect',
		name: 'suspect',
		type: 'boolean',
		default: false,
		description: 'Whether to mark the link as suspect, so that people review it',
		displayOptions: { show: { resource: ['linkedWorkItem'], operation: ['create'] } },
	},
	{
		displayName: 'Direction',
		name: 'direction',
		type: 'options',
		default: 'outgoing',
		options: [
			{
				name: 'From This Work Item',
				value: 'outgoing',
				description: 'Links that this work item has to other work items',
			},
			{
				name: 'To This Work Item',
				value: 'incoming',
				description: 'Links that other work items have to this one. Needs Polarion 2512 or later.',
			},
		],
		displayOptions: { show: { resource: ['linkedWorkItem'], operation: ['getAll'] } },
	},
	...getManyFields('linkedWorkItem'),
	...outputField({ resource: ['linkedWorkItem'], operation: ['getAll'] }),

	// Document and document part
	...documentProperties.slice(2),
	...getManyFields('document'),
	...getManyFields('documentPart'),
	...outputField({ resource: ['document'] }),
	...outputField({ resource: ['documentPart'], operation: ['get', 'getAll'] }),

	// Attachment, test run and test record
	...testProperties,
	...planProperties,
	...getManyFields('approval'),
	...getManyFields('plan'),
	...outputField({ resource: ['approval'], operation: ['create', 'getAll', 'update'] }),
	...outputField({ resource: ['plan'], operation: ['create', 'get', 'getAll', 'update'] }),
	...getManyFields('attachment'),
	...getManyFields('testRun'),
	...getManyFields('testRecord'),
	...outputField({ resource: ['attachment'], operation: ['create', 'get', 'getAll'] }),
	...outputField({
		resource: ['testRun'],
		operation: ['create', 'get', 'getAll', 'importXUnit', 'update'],
	}),
	...outputField({ resource: ['testRecord'] }),
];
