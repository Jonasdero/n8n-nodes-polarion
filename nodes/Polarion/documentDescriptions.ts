import type { INodeProperties } from 'n8n-workflow';

/** Work item picker: search by ID or title, or an ID such as WI-123 or MyProject/WI-123 */
export const workItemField = (
	name: string,
	displayName: string,
	description: string,
	displayOptions: INodeProperties['displayOptions'],
): INodeProperties => ({
	displayName,
	name,
	type: 'resourceLocator',
	default: { mode: 'list', value: '' },
	required: true,
	description,
	displayOptions,
	modes: [
		{
			displayName: 'From List',
			name: 'list',
			type: 'list',
			typeOptions: { searchListMethod: 'searchWorkItems', searchable: true },
		},
		{
			displayName: 'ID',
			name: 'id',
			type: 'string',
			placeholder: 'WI-123',
			hint: 'WI-123, or MyProject/WI-123',
		},
	],
});

const show = (resource: string, operation?: string[]) => ({
	show: operation ? { resource: [resource], operation } : { resource: [resource] },
});

const spaceField = (displayOptions: INodeProperties['displayOptions']): INodeProperties => ({
	displayName: 'Space',
	name: 'space',
	type: 'resourceLocator',
	default: { mode: 'list', value: '' },
	required: true,
	description: 'The space (folder) of the document',
	displayOptions,
	modes: [
		{
			displayName: 'From List',
			name: 'list',
			type: 'list',
			typeOptions: { searchListMethod: 'searchSpaces', searchable: true },
		},
		{
			displayName: 'ID',
			name: 'id',
			type: 'string',
			placeholder: '_default',
			hint: '_default is the space "Default Space"',
		},
	],
});

const documentField = (displayOptions: INodeProperties['displayOptions']): INodeProperties => ({
	displayName: 'Document',
	name: 'documentName',
	type: 'resourceLocator',
	default: { mode: 'list', value: '' },
	required: true,
	description: 'The document. The list needs Polarion 2512 or later.',
	displayOptions,
	modes: [
		{
			displayName: 'From List',
			name: 'list',
			type: 'list',
			typeOptions: { searchListMethod: 'searchDocuments', searchable: true },
		},
		{
			displayName: 'Name',
			name: 'name',
			type: 'string',
			placeholder: 'Requirements Specification',
			hint: 'The name of the document in its space, not its title',
		},
	],
});

const partField = (
	name: string,
	displayName: string,
	description: string,
	displayOptions: INodeProperties['displayOptions'],
): INodeProperties => ({
	displayName,
	name,
	type: 'resourceLocator',
	default: { mode: 'list', value: '' },
	required: true,
	description,
	displayOptions,
	modes: [
		{
			displayName: 'From List',
			name: 'list',
			type: 'list',
			typeOptions: { searchListMethod: 'searchParts', searchable: true },
		},
		{
			displayName: 'ID',
			name: 'id',
			type: 'string',
			placeholder: 'heading_WI-12',
			hint: 'The ID of the part, for example heading_WI-12, workitem_WI-13 or polarion_1',
		},
	],
});

const newDocumentFields = (operation: string): INodeProperties[] => [
	{
		displayName: 'Document Name',
		name: 'newDocumentName',
		type: 'string',
		required: true,
		default: '',
		placeholder: 'Requirements Specification',
		description:
			'The name of the new document in its space. Polarion uses it in the address of the document.',
		displayOptions: show('document', [operation]),
	},
	{
		displayName: 'Title',
		name: 'documentTitle',
		type: 'string',
		default: '',
		description: 'The title that Polarion shows. Empty: the document name.',
		displayOptions: show('document', [operation]),
	},
	{
		displayName: 'Document Type Name or ID',
		name: 'documentType',
		type: 'options',
		description:
			'Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>',
		typeOptions: { loadOptionsMethod: 'getDocumentTypes', loadOptionsDependsOn: ['project.value'] },
		required: operation === 'importWord',
		default: '',
		displayOptions: show('document', [operation]),
	},
];

export const documentProperties: INodeProperties[] = [
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: show('document'),
		options: [
			{ name: 'Create', value: 'create', action: 'Create an empty document' },
			{ name: 'Get', value: 'get', action: 'Get a document' },
			{
				name: 'Get Many',
				value: 'getAll',
				action: 'Get many documents',
				description: 'List the documents of a project. Needs Polarion 2512 or later.',
			},
			{
				name: 'Import From Word',
				value: 'importWord',
				action: 'Create a document from a word file',
				description:
					'Create a document from a .docx file, with headings and text. Needs Polarion 2606 or later.',
			},
			{ name: 'Update', value: 'update', action: 'Update a document' },
		],
		default: 'get',
	},
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: show('documentPart'),
		options: [
			{
				name: 'Create',
				value: 'create',
				action: 'Add a part to a document',
				description:
					'Add a heading, text or work item to a document. Headings and text need Polarion 2606 or later.',
			},
			{
				name: 'Delete',
				value: 'delete',
				action: 'Delete a part of a document',
				description:
					'Remove a part from the document. A work item stays in Polarion. Needs Polarion 2606 or later.',
			},
			{ name: 'Get', value: 'get', action: 'Get a part of a document' },
			{
				name: 'Get Many',
				value: 'getAll',
				action: 'Get many parts of a document',
				description: 'The parts in the order of the document',
			},
			{
				name: 'Move',
				value: 'move',
				action: 'Move a work item in a document',
				description:
					'Move a work item under a heading or another work item. Needs Polarion 2512 or later.',
			},
		],
		default: 'getAll',
	},

	spaceField({ show: { resource: ['document', 'documentPart'] }, hide: { operation: ['getAll'] } }),
	spaceField(show('documentPart', ['getAll'])),
	documentField(show('document', ['get', 'update'])),
	documentField(show('documentPart')),

	// Document
	...newDocumentFields('create'),
	...newDocumentFields('importWord'),
	{
		displayName: 'Input Binary Field',
		name: 'binaryPropertyName',
		type: 'string',
		required: true,
		default: 'data',
		hint: 'The name of the input binary field with the .docx file',
		displayOptions: show('document', ['importWord']),
	},
	{
		displayName: 'Options',
		name: 'importOptions',
		type: 'collection',
		placeholder: 'Add Option',
		default: {},
		displayOptions: show('document', ['importWord']),
		options: [
			{
				displayName: 'Import Configuration ID',
				name: 'configurationId',
				type: 'string',
				default: '',
				description:
					'An import configuration of the project. It decides which paragraphs become work items, for example requirements. Empty: headings become heading work items, the rest becomes text.',
			},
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
	{
		displayName: 'Additional Fields',
		name: 'documentFields',
		type: 'collection',
		placeholder: 'Add Field',
		default: {},
		displayOptions: show('document', ['create']),
		options: [
			{
				displayName: 'Status Name or ID',
				name: 'status',
				type: 'options',
				description:
					'Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>',
				typeOptions: {
					loadOptionsMethod: 'getDocumentStatuses',
					loadOptionsDependsOn: ['project.value'],
				},
				default: '',
			},
		],
	},
	{
		displayName: 'Update Fields',
		name: 'documentUpdateFields',
		type: 'collection',
		placeholder: 'Add Field',
		default: {},
		displayOptions: show('document', ['update']),
		options: [
			{
				displayName: 'Status Name or ID',
				name: 'status',
				type: 'options',
				description:
					'Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>',
				typeOptions: {
					loadOptionsMethod: 'getDocumentStatuses',
					loadOptionsDependsOn: ['project.value'],
				},
				default: '',
			},
			{ displayName: 'Title', name: 'title', type: 'string', default: '' },
			{
				displayName: 'Type Name or ID',
				name: 'type',
				type: 'options',
				description:
					'Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>',
				typeOptions: {
					loadOptionsMethod: 'getDocumentTypes',
					loadOptionsDependsOn: ['project.value'],
				},
				default: '',
			},
		],
	},
	{
		displayName: 'Query',
		name: 'documentQuery',
		type: 'string',
		default: '',
		placeholder: 'type:systemReqSpecification',
		description: 'Polarion query in Lucene syntax. Empty: all documents of the project.',
		displayOptions: show('document', ['getAll']),
	},

	// Document part
	partField('partId', 'Part', 'The part of the document', show('documentPart', ['delete', 'get'])),
	partField(
		'partId',
		'Part',
		'The work item part to move. Polarion moves work item parts only.',
		show('documentPart', ['move']),
	),
	partField(
		'parentPart',
		'Parent Part',
		'The heading or work item under which the part goes',
		show('documentPart', ['move']),
	),
	{
		displayName: 'Part Type',
		name: 'partType',
		type: 'options',
		default: 'heading',
		displayOptions: show('documentPart', ['create']),
		options: [
			{ name: 'Heading', value: 'heading', description: 'Needs Polarion 2606 or later' },
			{ name: 'Text', value: 'normal', description: 'Needs Polarion 2606 or later' },
			{
				name: 'Work Item',
				value: 'workitem',
				description:
					'A work item of the document. To create a new work item in a document, use Work Item → Create with the option Document.',
			},
		],
	},
	{
		displayName: 'Heading',
		name: 'headingText',
		type: 'string',
		required: true,
		default: '',
		displayOptions: {
			show: { resource: ['documentPart'], operation: ['create'], partType: ['heading'] },
		},
	},
	{
		displayName: 'Level',
		name: 'level',
		type: 'number',
		typeOptions: { minValue: 1, maxValue: 10 },
		default: 1,
		description: 'Outline level of the heading. 1 is a chapter, 2 a section of a chapter.',
		displayOptions: {
			show: { resource: ['documentPart'], operation: ['create'], partType: ['heading'] },
		},
	},
	{
		displayName: 'Text',
		name: 'content',
		type: 'string',
		typeOptions: { rows: 4 },
		required: true,
		default: '',
		placeholder: '<p>The system shall …</p>',
		description: 'The text. HTML is allowed; Polarion adds the IDs of the paragraphs.',
		displayOptions: {
			show: { resource: ['documentPart'], operation: ['create'], partType: ['normal'] },
		},
	},
	workItemField(
		'workItemId',
		'Work Item',
		'A work item of this document that the document does not show yet',
		{ show: { resource: ['documentPart'], operation: ['create'], partType: ['workitem'] } },
	),
	{
		displayName: 'Position',
		name: 'position',
		type: 'options',
		default: 'end',
		displayOptions: show('documentPart', ['create']),
		options: [
			{ name: 'At the End', value: 'end' },
			{ name: 'After a Part', value: 'after' },
			{ name: 'Before a Part', value: 'before' },
		],
	},
	{
		displayName: 'Position',
		name: 'position',
		type: 'options',
		default: 'end',
		displayOptions: show('documentPart', ['move']),
		options: [
			{ name: 'Last Under the Parent', value: 'end' },
			{ name: 'After a Part', value: 'after', description: 'A part under the same parent' },
			{ name: 'Before a Part', value: 'before', description: 'A part under the same parent' },
		],
	},
	partField('referencePart', 'Reference Part', 'The part before or after which the part goes', {
		show: {
			resource: ['documentPart'],
			operation: ['create', 'move'],
			position: ['after', 'before'],
		},
	}),
];
