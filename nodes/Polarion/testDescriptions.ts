import type { INodeProperties } from 'n8n-workflow';
import { workItemField } from './documentDescriptions';

const show = (resource: string, operation?: string[]) => ({
	show: operation ? { resource: [resource], operation } : { resource: [resource] },
});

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

/** Operation lists of attachments, test runs and test records */
export const testOperations: INodeProperties[] = [
	operations('attachment', 'getAll', [
		{
			name: 'Delete',
			value: 'delete',
			action: 'Delete an attachment',
		},
		{
			name: 'Download',
			value: 'download',
			action: 'Download an attachment',
			description: 'Read the file of an attachment into a binary field',
		},
		{ name: 'Get', value: 'get', action: 'Get an attachment' },
		{
			name: 'Get Many',
			value: 'getAll',
			action: 'Get many attachments',
			description: 'List the attachments of a work item or test run: file name, title, size',
		},
		{
			name: 'Upload',
			value: 'create',
			action: 'Upload an attachment',
			description: 'Attach the file of a binary field to the work item or test run',
		},
	]),
	operations('testRun', 'get', [
		{
			name: 'Create',
			value: 'create',
			action: 'Create a test run',
			description: 'Create a test run, optionally from a template. Needs Polarion 2310 or later.',
		},
		{ name: 'Delete', value: 'delete', action: 'Delete a test run' },
		{ name: 'Get', value: 'get', action: 'Get a test run' },
		{
			name: 'Get Many',
			value: 'getAll',
			action: 'Get many test runs',
			description: 'Search the test runs of a project with a Polarion query',
		},
		{
			name: 'Import xUnit Results',
			value: 'importXUnit',
			action: 'Import x unit results into a test run',
			description:
				'Read a JUnit or xUnit XML file into the test run. Polarion creates missing test cases.',
		},
		{
			name: 'Update',
			value: 'update',
			action: 'Update a test run',
			description: 'Change the title, the status or other fields of a test run',
		},
	]),
	operations('testRecord', 'create', [
		{
			name: 'Add Result',
			value: 'create',
			action: 'Add a test result to a test run',
			description: 'Record the result of a test case in the test run',
		},
		{
			name: 'Get Many',
			value: 'getAll',
			action: 'Get many test records of a test run',
			description: 'Read the results of a test run',
		},
		{
			name: 'Update',
			value: 'update',
			action: 'Update a test record',
			description: 'Change the result, comment or duration of a recorded test case',
		},
	]),
];

const testRunFields: INodeProperties[] = [
	{ displayName: 'Title', name: 'title', type: 'string', default: '' },
	{
		displayName: 'Status Name or ID',
		name: 'status',
		type: 'options',
		typeOptions: {
			loadOptionsMethod: 'getTestRunStatuses',
			loadOptionsDependsOn: ['project.value'],
		},
		default: '',
		description:
			'Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>',
	},
	{
		displayName: 'Custom Attributes (JSON)',
		name: 'attributesJson',
		type: 'json',
		default: '{}',
		description:
			'More attributes of the test run as JSON object, for example {"keepInHistory": true}. A key that is also set by another field fails.',
	},
];

const testRecordFields: INodeProperties = {
	displayName: 'Additional Fields',
	name: 'testRecordFields',
	type: 'collection',
	placeholder: 'Add Field',
	default: {},
	displayOptions: show('testRecord', ['create', 'update']),
	options: [
		{
			displayName: 'Comment',
			name: 'comment',
			type: 'string',
			typeOptions: { rows: 4 },
			default: '',
			description: 'Comment on the result. HTML is allowed.',
		},
		{
			displayName: 'Duration (Seconds)',
			name: 'duration',
			type: 'number',
			typeOptions: { minValue: 0, numberPrecision: 3 },
			default: 0,
		},
		{
			displayName: 'Executed',
			name: 'executed',
			type: 'dateTime',
			default: '',
			description: 'When the test ran. Empty on Add Result: now.',
		},
	],
};

/** Parameters of attachments, test runs and test records */
export const testProperties: INodeProperties[] = [
	// Attachment
	{
		displayName: 'Attachment Name or ID',
		name: 'attachmentId',
		type: 'options',
		typeOptions: {
			loadOptionsMethod: 'getAttachments',
			loadOptionsDependsOn: ['project.value', 'parent', 'workItemId.value', 'testRunId.value'],
		},
		required: true,
		default: '',
		description:
			'Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>',
		displayOptions: show('attachment', ['delete', 'download', 'get']),
	},
	{
		displayName: 'Input Binary Field',
		name: 'binaryPropertyName',
		type: 'string',
		required: true,
		default: 'data',
		hint: 'The name of the input binary field with the file',
		displayOptions: show('attachment', ['create']),
	},
	{
		displayName: 'Put Output File in Field',
		name: 'binaryPropertyName',
		type: 'string',
		required: true,
		default: 'data',
		hint: 'The name of the output binary field to put the file in',
		displayOptions: show('attachment', ['download']),
	},
	{
		displayName: 'Options',
		name: 'attachmentOptions',
		type: 'collection',
		placeholder: 'Add Option',
		default: {},
		displayOptions: show('attachment', ['create']),
		options: [
			{
				displayName: 'File Name',
				name: 'fileName',
				type: 'string',
				default: '',
				description: 'Empty: the file name of the binary field',
			},
			{ displayName: 'Title', name: 'title', type: 'string', default: '' },
		],
	},

	// Test run
	{
		displayName: 'Test Run',
		name: 'testRunId',
		type: 'resourceLocator',
		default: { mode: 'list', value: '' },
		required: true,
		displayOptions: show('testRun', ['delete', 'get', 'importXUnit', 'update']),
		modes: [
			{
				displayName: 'From List',
				name: 'list',
				type: 'list',
				typeOptions: { searchListMethod: 'searchTestRuns', searchable: true },
			},
			{ displayName: 'ID', name: 'id', type: 'string', placeholder: 'Nightly Build 42' },
		],
	},
	{
		displayName: 'Test Run',
		name: 'testRunId',
		type: 'resourceLocator',
		default: { mode: 'list', value: '' },
		required: true,
		displayOptions: show('testRecord'),
		modes: [
			{
				displayName: 'From List',
				name: 'list',
				type: 'list',
				typeOptions: { searchListMethod: 'searchTestRuns', searchable: true },
			},
			{ displayName: 'ID', name: 'id', type: 'string', placeholder: 'Nightly Build 42' },
		],
	},
	{
		displayName: 'Test Run',
		name: 'testRunId',
		type: 'resourceLocator',
		default: { mode: 'list', value: '' },
		required: true,
		displayOptions: { show: { resource: ['attachment', 'comment'], parent: ['testRun'] } },
		modes: [
			{
				displayName: 'From List',
				name: 'list',
				type: 'list',
				typeOptions: { searchListMethod: 'searchTestRuns', searchable: true },
			},
			{ displayName: 'ID', name: 'id', type: 'string', placeholder: 'Nightly Build 42' },
		],
	},
	{
		displayName: 'Test Run ID',
		name: 'newTestRunId',
		type: 'string',
		default: '',
		description: 'ID of the new test run. Empty: Polarion makes one.',
		displayOptions: show('testRun', ['create']),
	},
	{
		displayName: 'Template Name or ID',
		name: 'template',
		type: 'options',
		typeOptions: {
			loadOptionsMethod: 'getTestRunTemplates',
			loadOptionsDependsOn: ['project.value'],
		},
		default: '',
		description:
			'The test run takes type, test cases and settings from this template. Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
		displayOptions: show('testRun', ['create']),
	},
	{
		displayName: 'Additional Fields',
		name: 'testRunFields',
		type: 'collection',
		placeholder: 'Add Field',
		default: {},
		displayOptions: show('testRun', ['create']),
		options: testRunFields,
	},
	{
		displayName: 'Update Fields',
		name: 'testRunUpdateFields',
		type: 'collection',
		placeholder: 'Add Field',
		default: {},
		displayOptions: show('testRun', ['update']),
		options: testRunFields,
	},
	{
		displayName: 'Query',
		name: 'testRunQuery',
		type: 'string',
		default: '',
		placeholder: 'status:failed',
		description: 'Polarion query in Lucene syntax. Empty: all test runs of the project.',
		displayOptions: show('testRun', ['getAll']),
	},
	{
		displayName: 'Input Binary Field',
		name: 'binaryPropertyName',
		type: 'string',
		required: true,
		default: 'data',
		hint: 'The name of the input binary field with the JUnit or xUnit XML file',
		displayOptions: show('testRun', ['importXUnit']),
	},
	{
		displayName: 'Options',
		name: 'xUnitOptions',
		type: 'collection',
		placeholder: 'Add Option',
		default: {},
		displayOptions: show('testRun', ['importXUnit']),
		options: [
			{
				displayName: 'Timeout (Minutes)',
				name: 'timeout',
				type: 'number',
				typeOptions: { minValue: 1 },
				default: 10,
				description: 'How long the node waits for Polarion to finish the import',
			},
		],
	},

	// Test record
	workItemField(
		'testCaseId',
		'Test Case',
		'The test case work item. The list shows the selected project; for another project enter OtherProject/WI-456 as ID.',
		show('testRecord', ['create', 'update']),
	),
	{
		displayName: 'Result Name or ID',
		name: 'testResult',
		type: 'options',
		typeOptions: { loadOptionsMethod: 'getTestResults', loadOptionsDependsOn: ['project.value'] },
		required: true,
		default: '',
		description:
			'Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>',
		displayOptions: show('testRecord', ['create']),
	},
	{
		displayName: 'Result Name or ID',
		name: 'testResult',
		type: 'options',
		typeOptions: { loadOptionsMethod: 'getTestResults', loadOptionsDependsOn: ['project.value'] },
		default: '',
		description:
			'Empty: the result stays. Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
		displayOptions: show('testRecord', ['update']),
	},
	{
		displayName: 'Iteration',
		name: 'iteration',
		type: 'number',
		typeOptions: { minValue: 0 },
		default: 0,
		description: 'Which run of the test case in this test run: 0 for the first',
		displayOptions: show('testRecord', ['update']),
	},
	testRecordFields,
];
