import type { INodeProperties } from 'n8n-workflow';
import { workItemField } from './documentDescriptions';

const show = (resource: string | string[], operation?: string[]) => {
	const resources = Array.isArray(resource) ? resource : [resource];
	return { show: operation ? { resource: resources, operation } : { resource: resources } };
};

const operations = (
	resource: string,
	defaultOperation: string,
	options: Array<{ name: string; value: string; action: string; description?: string }>,
): INodeProperties => ({
	displayName: 'Operation',
	name: 'operation',
	type: 'options',
	noDataExpression: true,
	displayOptions: show(resource),
	options,
	default: defaultOperation,
});

/** Operation lists of approvals, test steps, plans and hyperlinks */
export const planOperations: INodeProperties[] = [
	operations('approval', 'getAll', [
		{
			name: 'Add Approver',
			value: 'create',
			action: 'Add an approver to a work item',
			description:
				'Ask a user to approve the work item. The decision starts as Waiting. Needs Polarion 2310 or later.',
		},
		{
			name: 'Get Many',
			value: 'getAll',
			action: 'Get many approvals of a work item',
			description: 'List the approvers of the work item and their decisions',
		},
		{
			name: 'Remove Approver',
			value: 'delete',
			action: 'Remove an approver from a work item',
		},
		{
			name: 'Set Decision',
			value: 'update',
			action: 'Approve or disapprove a work item',
			description: 'Set the decision of an approver: approved, disapproved or waiting',
		},
	]),
	operations('testStep', 'getAll', [
		{
			name: 'Add',
			value: 'create',
			action: 'Add test steps to a test case',
			description: 'Append steps to the test steps of the work item. Needs Polarion 2310 or later.',
		},
		{ name: 'Delete', value: 'delete', action: 'Delete a test step' },
		{
			name: 'Get Many',
			value: 'getAll',
			action: 'Get the test steps of a test case',
			description: 'Read all test steps, one item per step',
		},
		{ name: 'Update', value: 'update', action: 'Update a test step' },
	]),
	operations('plan', 'get', [
		{
			name: 'Add Work Items',
			value: 'addWorkItems',
			action: 'Add work items to a plan',
		},
		{
			name: 'Create',
			value: 'create',
			action: 'Create a plan',
			description:
				'Create a release or iteration, optionally from a template. Needs Polarion 2310 or later.',
		},
		{ name: 'Delete', value: 'delete', action: 'Delete a plan' },
		{ name: 'Get', value: 'get', action: 'Get a plan' },
		{
			name: 'Get Many',
			value: 'getAll',
			action: 'Get many plans',
			description: 'Search the plans of a project with a Polarion query',
		},
		{
			name: 'Remove Work Items',
			value: 'removeWorkItems',
			action: 'Remove work items from a plan',
		},
		{ name: 'Update', value: 'update', action: 'Update a plan' },
	]),
	operations('hyperlink', 'getAll', [
		{
			name: 'Add',
			value: 'create',
			action: 'Add a hyperlink to a work item',
			description: 'Link the work item to a URL, for example an issue in another tool',
		},
		{
			name: 'Get Many',
			value: 'getAll',
			action: 'Get the hyperlinks of a work item',
		},
		{
			name: 'Remove',
			value: 'delete',
			action: 'Remove a hyperlink from a work item',
		},
	]),
];

const planFields = (update: boolean): INodeProperties[] => [
	...(update ? [{ displayName: 'Name', name: 'name', type: 'string', default: '' } as const] : []),
	{
		displayName: 'Custom Attributes (JSON)',
		name: 'attributesJson',
		type: 'json',
		default: '{}',
		description:
			'More attributes of the plan as JSON object, for example {"color": "#00aa00"}. A key that is also set by another field fails.',
	},
	{
		displayName: 'Description',
		name: 'description',
		type: 'string',
		typeOptions: { rows: 3 },
		default: '',
	},
	{ displayName: 'Due Date', name: 'dueDate', type: 'dateTime', default: '' },
	...(update
		? []
		: [
				{
					displayName: 'Parent Plan',
					name: 'parent',
					type: 'string',
					default: '',
					placeholder: 'Release 1',
					description: 'ID of the plan that contains the new plan, such as a release',
				} as const,
			]),
	{ displayName: 'Start Date', name: 'startDate', type: 'dateTime', default: '' },
	{
		displayName: 'Status',
		name: 'status',
		type: 'string',
		default: '',
		placeholder: 'open',
		description: 'ID of the plan status, such as open, inprogress or done',
	},
];

/** Parameters of approvals, test steps, plans and hyperlinks */
export const planProperties: INodeProperties[] = [
	// Approval
	{
		displayName: 'User',
		name: 'approverId',
		type: 'resourceLocator',
		default: { mode: 'list', value: '' },
		required: true,
		displayOptions: show('approval', ['create', 'delete', 'update']),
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
	{
		displayName: 'Decision',
		name: 'approvalStatus',
		type: 'options',
		options: [
			{ name: 'Approved', value: 'approved' },
			{ name: 'Disapproved', value: 'disapproved' },
			{ name: 'Waiting', value: 'waiting' },
		],
		default: 'approved',
		displayOptions: show('approval', ['update']),
	},

	// Test step
	{
		displayName: 'Steps (JSON)',
		name: 'stepsJson',
		type: 'json',
		default: '[{"step": "Open the login page", "expectedResult": "The login form shows"}]',
		required: true,
		description:
			'One object per step. The keys are the column IDs of the test steps of the project, such as step and expectedResult. HTML is allowed.',
		displayOptions: show('testStep', ['create']),
	},
	{
		displayName: 'Step Index',
		name: 'stepIndex',
		type: 'number',
		typeOptions: { minValue: 1 },
		default: 1,
		description: 'Number of the step, as Get Many shows it in index',
		displayOptions: show('testStep', ['update']),
	},
	{
		displayName: 'Step Index',
		name: 'deleteStepIndex',
		type: 'string',
		required: true,
		default: '',
		placeholder: '2',
		description:
			'Number of the step to delete, as Get Many shows it in index. The steps after it move up by one.',
		displayOptions: show('testStep', ['delete']),
	},
	{
		displayName: 'Step (JSON)',
		name: 'stepJson',
		type: 'json',
		default: '{"expectedResult": ""}',
		required: true,
		description: 'The columns of the step to set, for example {"expectedResult": "Saved"}',
		displayOptions: show('testStep', ['update']),
	},

	// Plan
	{
		displayName: 'Plan',
		name: 'planId',
		type: 'resourceLocator',
		default: { mode: 'list', value: '' },
		required: true,
		displayOptions: show('plan', ['addWorkItems', 'delete', 'get', 'removeWorkItems', 'update']),
		modes: [
			{
				displayName: 'From List',
				name: 'list',
				type: 'list',
				typeOptions: { searchListMethod: 'searchPlans', searchable: true },
			},
			{ displayName: 'ID', name: 'id', type: 'string', placeholder: 'Release 1' },
		],
	},
	{
		displayName: 'Plan ID',
		name: 'newPlanId',
		type: 'string',
		default: '',
		description: 'ID of the new plan. Empty: Polarion makes one.',
		displayOptions: show('plan', ['create']),
	},
	{
		displayName: 'Name',
		name: 'planName',
		type: 'string',
		required: true,
		default: '',
		displayOptions: show('plan', ['create']),
	},
	{
		displayName: 'Template Name or ID',
		name: 'planTemplate',
		type: 'options',
		typeOptions: { loadOptionsMethod: 'getPlanTemplates', loadOptionsDependsOn: ['project.value'] },
		default: '',
		description:
			'The plan takes its type and settings from this template, such as Release or Iteration. Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
		displayOptions: show('plan', ['create']),
	},
	{
		displayName: 'Additional Fields',
		name: 'planFields',
		type: 'collection',
		placeholder: 'Add Field',
		default: {},
		displayOptions: show('plan', ['create']),
		options: planFields(false),
	},
	{
		displayName: 'Update Fields',
		name: 'planUpdateFields',
		type: 'collection',
		placeholder: 'Add Field',
		default: {},
		description:
			'A field that you add and leave empty clears the value. Name and status cannot be empty.',
		displayOptions: show('plan', ['update']),
		options: planFields(true),
	},
	{
		displayName: 'Query',
		name: 'planQuery',
		type: 'string',
		default: '',
		placeholder: 'name:Sprint*',
		description: 'Polarion query in Lucene syntax. Empty: all plans of the project.',
		displayOptions: show('plan', ['getAll']),
	},
	{
		displayName: 'Work Item IDs',
		name: 'planWorkItems',
		type: 'string',
		required: true,
		default: '',
		placeholder: 'WI-1, WI-2, OtherProject/WI-3',
		description: 'Comma-separated work item IDs, or an array from an expression',
		displayOptions: show('plan', ['addWorkItems', 'removeWorkItems']),
	},

	// Hyperlink
	{
		displayName: 'URL',
		name: 'hyperlinkUri',
		type: 'string',
		required: true,
		default: '',
		placeholder: 'https://issues.example.com/browse/ABC-1',
		displayOptions: show('hyperlink', ['create', 'delete']),
	},
	{
		displayName: 'Role Name or ID',
		name: 'hyperlinkRole',
		type: 'options',
		typeOptions: {
			loadOptionsMethod: 'getHyperlinkRoles',
			loadOptionsDependsOn: ['project.value'],
		},
		required: true,
		default: '',
		description:
			'Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>',
		displayOptions: show('hyperlink', ['create']),
	},
	{
		displayName: 'Role Name or ID',
		name: 'hyperlinkRole',
		type: 'options',
		typeOptions: {
			loadOptionsMethod: 'getHyperlinkRoles',
			loadOptionsDependsOn: ['project.value'],
		},
		default: '',
		description:
			'Empty: remove the URL with every role. Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
		displayOptions: show('hyperlink', ['delete']),
	},

	// The work item of approvals, test steps and hyperlinks
	workItemField('workItemId', 'Work Item', 'The work item', show(['approval', 'hyperlink'])),
	workItemField('workItemId', 'Test Case', 'The test case work item', show('testStep')),
];
