import type {
	IDataObject,
	IExecuteFunctions,
	ILoadOptionsFunctions,
	INodeExecutionData,
	INodeListSearchItems,
	INodeListSearchResult,
	INodePropertyOptions,
	INodeType,
	INodeTypeDescription,
} from 'n8n-workflow';
import { NodeApiError, NodeConnectionTypes, NodeOperationError } from 'n8n-workflow';
import { properties } from './descriptions';
import {
	documentOperation,
	documentOption,
	documentPartOperation,
	listDocuments,
	placeInDocument,
} from './documents';
import {
	enumerationOptions,
	fullWorkItemId,
	htmlToText,
	lastSegment,
	luceneTerm,
	polarionList,
	polarionRequest,
	seg,
	unknownAddress,
	simplify,
	withPlainText,
	workItemBody,
	workItemIdIn,
	workItemIdQuery,
	workItemSearchQuery,
} from './GenericFunctions';
import { customAttributes, getCustomFields, typeOfWorkItem } from './customFields';
import {
	attachmentOperation,
	commentOperation,
	downloadAttachment,
	linkOperation,
	userOperation,
} from './related';
import {
	approvalOperation,
	hyperlinkOperation,
	planOperation,
	testStepOperation,
} from './planning';
import { testRecordOperation, testRunOperation } from './testing';

/** JSON:API type of the resources each Get reads, for the `fields[...]` parameter */
const FIELDS_TYPE: Record<string, string> = {
	project: 'projects',
	workItem: 'workitems',
	document: 'documents',
	documentPart: 'document_parts',
	comment: 'workitem_comments',
	linkedWorkItem: 'linkedworkitems',
	user: 'users',
	attachment: 'workitem_attachments',
	testRun: 'testruns',
	testRecord: 'testrecords',
	approval: 'workitem_approvals',
	plan: 'plans',
};

/** Resources whose basic fields lack what people need, such as the text of a part or comment */
const ALL_FIELDS = [
	'documentPart',
	'comment',
	'linkedWorkItem',
	'attachment',
	'testRecord',
	'approval',
];

/** Entries of a search list whose name or value contains the filter */
const matching = (entries: INodeListSearchItems[], filter?: string): INodeListSearchResult => {
	const text = (filter ?? '').toLowerCase();
	return {
		results: entries
			.filter((e) => `${e.name} ${e.value}`.toLowerCase().includes(text))
			.sort((a, b) => a.name.localeCompare(b.name)),
	};
};

const current = (context: ILoadOptionsFunctions, name: string) =>
	String(context.getCurrentNodeParameter(name, { extractValue: true }) ?? '').trim();

/** REST path and JSON:API type prefix of the work item or test run of comments and attachments; empty when not set */
function parentPath(context: ILoadOptionsFunctions): { path: string; prefix: string } | undefined {
	const project = current(context, 'project');
	if (!project) return undefined;
	if (current(context, 'parent') === 'testRun') {
		const input = current(context, 'testRunId');
		const run = input.startsWith(`${project}/`) ? input.slice(project.length + 1) : input;
		// A test run of another project fails when the node runs; the list stays empty
		return run && !run.includes('/')
			? { path: `/projects/${seg(project)}/testruns/${seg(run)}`, prefix: 'testrun' }
			: undefined;
	}
	const workItem = current(context, 'workItemId');
	return workItem
		? {
				path: `/projects/${seg(project)}/workitems/${seg(workItemIdIn(project, workItem))}`,
				prefix: 'workitem',
			}
		: undefined;
}

/** Text of a document part for a search list: heading text, work item ID or the start of the text */
function partLabel(part: IDataObject): string {
	const attributes = (part.attributes ?? {}) as IDataObject;
	const id = lastSegment(part.id);
	if (attributes.type === 'heading' && attributes.headingText) {
		return `Heading: ${attributes.headingText as string}`;
	}
	if (attributes.type === 'workitem') return `Work item ${id.replace(/^workitem_/, '')}`;
	const text = String(attributes.content ?? '')
		.replace(/<[^>]*>/g, ' ')
		.replace(/\s+/g, ' ')
		.trim();
	const kind = attributes.type === 'normal' ? 'Text' : String(attributes.type);
	return text ? `${kind}: ${text.slice(0, 60)}` : `${kind} (${id})`;
}

const USER_LIMIT = 1000;

/** All users as list entries: name and ID */
async function userEntries(this: ILoadOptionsFunctions): Promise<INodeListSearchItems[]> {
	// shortcut: reads up to USER_LIMIT users; the user search then asks the server
	const users = await polarionList.call(this, '/users', { 'fields[users]': 'name' }, USER_LIMIT);
	return users.map((u) => ({
		name: ((u.attributes as IDataObject)?.name as string) || (u.id as string),
		value: u.id as string,
	}));
}

export class Polarion implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Polarion',
		name: 'polarion',
		icon: { light: 'file:polarion.svg', dark: 'file:polarion.dark.svg' },
		group: ['transform'],
		version: 1,
		subtitle: '={{$parameter["operation"] + ": " + $parameter["resource"]}}',
		description:
			'Read, create, update and delete work items, comments, links, attachments, approvals, documents, plans, test runs, test steps and users in Siemens Polarion ALM',
		defaults: { name: 'Polarion' },
		usableAsTool: true,
		inputs: [NodeConnectionTypes.Main],
		outputs: [NodeConnectionTypes.Main],
		credentials: [{ name: 'polarionApi', required: true }],
		properties,
	};

	methods = {
		listSearch: {
			async searchProjects(
				this: ILoadOptionsFunctions,
				filter?: string,
			): Promise<INodeListSearchResult> {
				const projects = await polarionList.call(
					this,
					'/projects',
					{ 'fields[projects]': 'name' },
					1000,
				);
				return matching(
					projects.map((p) => ({
						name: ((p.attributes as IDataObject)?.name as string) || (p.id as string),
						value: p.id as string,
					})),
					filter,
				);
			},
			async searchWorkItems(
				this: ILoadOptionsFunctions,
				filter?: string,
			): Promise<INodeListSearchResult> {
				const project = current(this, 'project');
				if (!project) return { results: [] };
				const query = workItemSearchQuery(filter ?? '');
				// shortcut: the 50 most recently updated matches only; type more of the ID or title to narrow
				const workItems = await polarionList.call(
					this,
					`/projects/${seg(project)}/workitems`,
					{ ...(query ? { query } : {}), 'fields[workitems]': 'title', sort: '-updated' },
					50,
				);
				// An exact ID comes first, also when newer work items such as WI-10 to WI-99 match WI-1
				const word = (filter ?? '').trim();
				if (word && !/\s/.test(word)) {
					const exact = await polarionList.call(
						this,
						`/projects/${seg(project)}/workitems`,
						{ query: workItemIdQuery(word), 'fields[workitems]': 'title' },
						2,
					);
					const rest = workItems.filter((w) => !exact.some((e) => e.id === w.id));
					workItems.splice(0, workItems.length, ...exact, ...rest);
				}
				// The value is the full ID: after a change of the project, it fails instead of hitting another work item
				return {
					results: workItems.map((w) => {
						const id = lastSegment(w.id);
						const title = (w.attributes as IDataObject)?.title as string | undefined;
						return { name: title ? `${id} – ${title}` : id, value: w.id as string };
					}),
				};
			},
			async searchTestRuns(
				this: ILoadOptionsFunctions,
				filter?: string,
			): Promise<INodeListSearchResult> {
				const project = current(this, 'project');
				if (!project) return { results: [] };
				const query = workItemSearchQuery(filter ?? '');
				// shortcut: the 50 most recently updated matches only; type more of the ID or title to narrow
				const runs = await polarionList.call(
					this,
					`/projects/${seg(project)}/testruns`,
					{ ...(query ? { query } : {}), 'fields[testruns]': 'title', sort: '-updated' },
					50,
					undefined,
					'2310',
				);
				return {
					results: runs.map((r) => {
						const id = lastSegment(r.id);
						const title = (r.attributes as IDataObject)?.title as string | undefined;
						return { name: title && title !== id ? `${id} – ${title}` : id, value: r.id as string };
					}),
				};
			},
			async searchPlans(
				this: ILoadOptionsFunctions,
				filter?: string,
			): Promise<INodeListSearchResult> {
				const project = current(this, 'project');
				if (!project) return { results: [] };
				const query = workItemSearchQuery(filter ?? '', 'name');
				// shortcut: the 50 most recently updated matches only; type more of the ID or name to narrow
				const plans = await polarionList.call(
					this,
					`/projects/${seg(project)}/plans`,
					{ ...(query ? { query } : {}), 'fields[plans]': 'name', sort: '-updated' },
					50,
					undefined,
					'2310',
				);
				return {
					results: plans.map((p) => {
						const id = lastSegment(p.id);
						const name = (p.attributes as IDataObject)?.name as string | undefined;
						return { name: name && name !== id ? `${id} – ${name}` : id, value: p.id as string };
					}),
				};
			},
			async searchUsers(
				this: ILoadOptionsFunctions,
				filter?: string,
			): Promise<INodeListSearchResult> {
				const all = await userEntries.call(this);
				const words = (filter ?? '').trim().split(/\s+/).filter(Boolean);
				if (all.length < USER_LIMIT || !words.length) return matching(all, filter);
				// The list stopped at the limit: search on the server, so that the other users are found too
				const query = words
					.map((w) => `(id:${luceneTerm(w)}* OR name:${luceneTerm(w)}*)`)
					.join(' AND ');
				const users = await polarionList.call(
					this,
					'/users',
					{ 'fields[users]': 'name', query },
					100,
				);
				return matching(
					users.map((u) => ({
						name: ((u.attributes as IDataObject)?.name as string) || (u.id as string),
						value: u.id as string,
					})),
				);
			},
			async searchSpaces(
				this: ILoadOptionsFunctions,
				filter?: string,
			): Promise<INodeListSearchResult> {
				const project = seg(current(this, 'project'));
				let ids: string[];
				try {
					ids = (await polarionList.call(this, `/projects/${project}/spaces`, {}, 1000)).map((s) =>
						lastSegment(s.id),
					);
				} catch (error) {
					if (!unknownAddress(error)) throw new NodeOperationError(this.getNode(), error as Error);
					// Before 2612 Polarion has no list of spaces: the spaces of the documents, from 2512 on
					try {
						const documents = await polarionList.call(
							this,
							`/projects/${project}/documents`,
							{ 'fields[documents]': 'title' },
							10_000,
						);
						ids = [...new Set(documents.map((d) => String(d.id).split('/')[1]))];
					} catch (inner) {
						if (!unknownAddress(inner)) {
							throw new NodeOperationError(this.getNode(), inner as Error);
						}
						ids = ['_default'];
					}
				}
				return matching(
					ids.map((id) => ({ name: id === '_default' ? 'Default Space' : id, value: id })),
					filter,
				);
			},
			async searchDocuments(
				this: ILoadOptionsFunctions,
				filter?: string,
			): Promise<INodeListSearchResult> {
				const path = `/projects/${seg(current(this, 'project'))}/spaces/${seg(current(this, 'space'))}/documents`;
				const documents = await listDocuments.call(this, path);
				return matching(
					documents.map((d) => ({
						name: ((d.attributes as IDataObject)?.title as string) || lastSegment(d.id),
						value: lastSegment(d.id),
					})),
					filter,
				);
			},
			async searchAllDocuments(
				this: ILoadOptionsFunctions,
				filter?: string,
			): Promise<INodeListSearchResult> {
				const documents = await listDocuments.call(
					this,
					`/projects/${seg(current(this, 'project'))}/documents`,
				);
				return matching(
					documents.map((d) => {
						const [, space, name] = String(d.id).split('/');
						const title = ((d.attributes as IDataObject)?.title as string) || name;
						return { name: `${title} (${space})`, value: `${space}/${name}` };
					}),
					filter,
				);
			},
			async searchParts(
				this: ILoadOptionsFunctions,
				filter?: string,
			): Promise<INodeListSearchResult> {
				const document = `/projects/${seg(current(this, 'project'))}/spaces/${seg(current(this, 'space'))}/documents/${seg(current(this, 'documentName'))}`;
				const parts = await polarionList.call(
					this,
					`${document}/parts`,
					{ 'fields[document_parts]': 'type,headingText,content' },
					10_000,
				);
				// The order of the document matters here, so no sorting
				const text = (filter ?? '').toLowerCase();
				return {
					results: parts
						.map((p) => ({ name: partLabel(p), value: lastSegment(p.id) }))
						.filter((p) => `${p.name} ${p.value}`.toLowerCase().includes(text)),
				};
			},
		},
		loadOptions: {
			async getUsers(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
				return (await userEntries.call(this)).sort((a, b) => a.name.localeCompare(b.name));
			},
			async getWorkflowActions(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
				const project = current(this, 'project');
				const workItem = current(this, 'workItemId');
				if (!project || !workItem) return [];
				let body: IDataObject;
				try {
					body = await polarionRequest.call(
						this,
						'GET',
						`/projects/${seg(project)}/workitems/${seg(workItemIdIn(project, workItem))}/actions/getWorkflowActions`,
						{ qs: { 'page[size]': 100 } },
					);
				} catch (error) {
					if (!unknownAddress(error)) throw new NodeOperationError(this.getNode(), error as Error);
					throw new NodeOperationError(
						this.getNode(),
						'Polarion lists workflow actions from version 2310 on. Enter the action ID with an expression.',
					);
				}
				return ((body.data as IDataObject[]) ?? [])
					.map((a) => (a.attributes ?? a) as IDataObject)
					.filter((a) => a.available !== false)
					.map((a) => ({
						name: (a.name as string) || (a.nativeActionId as string),
						value: a.nativeActionId as string,
						description: [
							a.targetStatus ? `Status afterwards: ${a.targetStatus as string}` : '',
							Array.isArray(a.requiredFields) && a.requiredFields.length
								? `Needs: ${a.requiredFields.join(', ')}`
								: '',
						]
							.filter(Boolean)
							.join('. '),
					}));
			},
			async getComments(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
				const parent = parentPath(this);
				if (!parent) return [];
				const comments = await polarionList.call(
					this,
					`${parent.path}/comments`,
					{ [`fields[${parent.prefix}_comments]`]: 'title,text,resolved' },
					1000,
				);
				return comments.map((c) => {
					const attributes = (c.attributes ?? {}) as IDataObject;
					const text = htmlToText(String((attributes.text as IDataObject)?.value ?? ''));
					const label = (attributes.title as string) || text.slice(0, 60) || lastSegment(c.id);
					return {
						name: `${label}${attributes.resolved ? ' (resolved)' : ''}`,
						value: lastSegment(c.id),
					};
				});
			},
			async getWorkItemTypes(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
				return await enumerationOptions.call(this, current(this, 'project'), '~/workitem-type/~');
			},
			async getStatuses(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
				// Update has no type: then the statuses of all types
				const type = current(this, 'type');
				return await enumerationOptions.call(
					this,
					current(this, 'project'),
					`~/status/${type || '~'}`,
				);
			},
			async getPriorities(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
				return await enumerationOptions.call(this, current(this, 'project'), '~/priority/~');
			},
			async getSeverities(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
				return await enumerationOptions.call(this, current(this, 'project'), '~/severity/~');
			},
			async getLinkRoles(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
				return await enumerationOptions.call(
					this,
					current(this, 'project'),
					'~/workitem-link-role/~',
				);
			},
			async getDocumentTypes(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
				return await enumerationOptions.call(
					this,
					current(this, 'project'),
					'documents/document-type/~',
				);
			},
			async getAttachments(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
				const parent = parentPath(this);
				if (!parent) return [];
				const attachments = await polarionList.call(
					this,
					`${parent.path}/attachments`,
					{ [`fields[${parent.prefix}_attachments]`]: 'fileName,title' },
					1000,
				);
				return attachments.map((a) => {
					const attributes = (a.attributes ?? {}) as IDataObject;
					const fileName = (attributes.fileName as string) || lastSegment(a.id);
					return {
						name: attributes.title ? `${attributes.title as string} (${fileName})` : fileName,
						value: a.id as string,
					};
				});
			},
			async getTestRunTemplates(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
				const project = current(this, 'project');
				if (!project) return [];
				const templates = await polarionList.call(
					this,
					`/projects/${seg(project)}/testruns`,
					{ templates: true, 'fields[testruns]': 'title' },
					1000,
					undefined,
					'2310',
				);
				return templates
					.map((t) => ({
						name: ((t.attributes as IDataObject)?.title as string) || lastSegment(t.id),
						value: t.id as string,
					}))
					.sort((a, b) => a.name.localeCompare(b.name));
			},
			async getPlanTemplates(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
				const project = current(this, 'project');
				if (!project) return [];
				const templates = await polarionList.call(
					this,
					`/projects/${seg(project)}/plans`,
					{ templates: true, 'fields[plans]': 'name' },
					1000,
					undefined,
					'2310',
				);
				return templates
					.map((t) => ({
						name: ((t.attributes as IDataObject)?.name as string) || lastSegment(t.id),
						value: t.id as string,
					}))
					.sort((a, b) => a.name.localeCompare(b.name));
			},
			async getHyperlinkRoles(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
				return await enumerationOptions.call(this, current(this, 'project'), '~/hyperlink-role/~');
			},
			async getTestRunStatuses(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
				return await enumerationOptions.call(
					this,
					current(this, 'project'),
					'testing/testrun-status/~',
				);
			},
			async getTestResults(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
				return await enumerationOptions.call(
					this,
					current(this, 'project'),
					'testing/test-result/~',
				);
			},
			async getDocumentStatuses(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
				return await enumerationOptions.call(
					this,
					current(this, 'project'),
					'documents/document-status/~',
				);
			},
		},
		resourceMapping: { getCustomFields },
	};

	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		const items = this.getInputData();
		const returnData: INodeExecutionData[] = [];

		for (let i = 0; i < items.length; i++) {
			try {
				if (
					this.getNodeParameter('resource', i) === 'attachment' &&
					this.getNodeParameter('operation', i) === 'download'
				) {
					// A file instead of JSON: the output fields do not apply
					const project = String(
						this.getNodeParameter('project', i, '', { extractValue: true }),
					).trim();
					const file = await downloadAttachment({
						context: this,
						i,
						project,
						fieldsQs: () => ({}),
						shape: (resources) => resources,
						limit: () => 1,
					});
					returnData.push({ ...file, pairedItem: { item: i } });
					continue;
				}
				const results = await run.call(this, i);
				returnData.push(...results.map((json) => ({ json, pairedItem: { item: i } })));
			} catch (error) {
				const failure =
					error instanceof NodeApiError || error instanceof NodeOperationError
						? error
						: new NodeOperationError(this.getNode(), error as Error, { itemIndex: i });
				if (!this.continueOnFail()) throw failure;
				returnData.push({ json: { error: failure.message }, pairedItem: { item: i } });
			}
		}
		return [returnData];
	}
}

/** One item: the request for resource and operation, and the result as list of output objects */
async function run(this: IExecuteFunctions, i: number): Promise<IDataObject[]> {
	const resource = this.getNodeParameter('resource', i) as string;
	const operation = this.getNodeParameter('operation', i) as string;

	const output = () => this.getNodeParameter('output', i, 'simplified') as string;
	const fieldsQs = (): IDataObject => {
		const type =
			(resource === 'attachment' || resource === 'comment') &&
			this.getNodeParameter('parent', i, 'workItem') === 'testRun'
				? FIELDS_TYPE[resource].replace('workitem_', 'testrun_')
				: FIELDS_TYPE[resource];
		if (output() === 'raw' || output() === 'text') return { [`fields[${type}]`]: '@all' };
		if (output() === 'selected') {
			return {
				[`fields[${type}]`]: String(this.getNodeParameter('fields', i))
					.split(',')
					.map((f) => f.trim())
					.filter(Boolean)
					.join(','),
			};
		}
		// Without fields, Polarion sends only the ID; the basic fields of a part lack its text
		return { [`fields[${type}]`]: ALL_FIELDS.includes(resource) ? '@all' : '@basic' };
	};
	const shape = (resources: IDataObject[]) => {
		if (output() === 'raw') return resources;
		const simplified = resources.map(simplify);
		return output() === 'text' ? simplified.map(withPlainText) : simplified;
	};
	const limit = () =>
		this.getNodeParameter('returnAll', i)
			? Infinity
			: (this.getNodeParameter('limit', i) as number);

	if (resource === 'project') {
		if (operation === 'getAll') {
			return shape(await polarionList.call(this, '/projects', fieldsQs(), limit()));
		}
		const project = this.getNodeParameter('project', i, '', { extractValue: true }) as string;
		const body = await polarionRequest.call(this, 'GET', `/projects/${seg(project)}`, {
			qs: fieldsQs(),
		});
		return shape([body.data as IDataObject]);
	}

	const project = String(this.getNodeParameter('project', i, '', { extractValue: true })).trim();
	const items = `/projects/${seg(project)}/workitems`;
	const workItemInput = () => this.getNodeParameter('workItemId', i, '', { extractValue: true });
	const workItem = () => `${items}/${seg(workItemIdIn(project, workItemInput()))}`;
	const readOptions = () => {
		const { revision, sort } = this.getNodeParameter('readOptions', i, {}) as IDataObject;
		const qs: IDataObject = {};
		if (String(revision ?? '').trim()) qs.revision = String(revision).trim();
		if (operation === 'getAll' && String(sort ?? '').trim()) qs.sort = String(sort).trim();
		return qs;
	};

	if (resource === 'workItem') {
		if (operation === 'get' || operation === 'update') {
			if (operation === 'update') {
				const { workflowAction, ...fields } = this.getNodeParameter(
					'updateFields',
					i,
				) as IDataObject;
				const action = String(workflowAction ?? '').trim();
				const { attributes, relationships } = workItemBody(fields);
				mergeCustom(
					this,
					i,
					attributes,
					await customAttributes.call(
						this,
						i,
						project,
						typeOfWorkItem(this, project, workItemInput()),
					),
				);
				if (!action && !Object.keys(attributes).length && !Object.keys(relationships).length) {
					throw new NodeOperationError(this.getNode(), 'Add at least one field to update', {
						itemIndex: i,
					});
				}
				await polarionRequest.call(this, 'PATCH', workItem(), {
					qs: action ? { workflowAction: action } : undefined,
					// A workflow action can have done its work before the connection dropped
					retry: !action,
					body: {
						data: {
							type: 'workitems',
							id: fullWorkItemId(project, workItemInput()),
							attributes,
							...(Object.keys(relationships).length ? { relationships } : {}),
						},
					},
				});
			}
			const body = await polarionRequest.call(this, 'GET', workItem(), {
				qs: { ...fieldsQs(), ...(operation === 'get' ? readOptions() : {}) },
			});
			return shape([body.data as IDataObject]);
		}
		if (operation === 'getAll') {
			const query = (this.getNodeParameter('query', i) as string).trim();
			return shape(
				await polarionList.call(
					this,
					items,
					{ ...(query ? { query } : {}), ...fieldsQs(), ...readOptions() },
					limit(),
				),
			);
		}
		if (operation === 'create') {
			const { document: documentField, ...fields } = this.getNodeParameter(
				'additionalFields',
				i,
				{},
				{ extractValue: true },
			) as IDataObject;
			const { attributes, relationships } = workItemBody({
				...fields,
				type: this.getNodeParameter('type', i),
				title: this.getNodeParameter('title', i),
			});
			mergeCustom(
				this,
				i,
				attributes,
				await customAttributes.call(this, i, project, attributes.type as string),
			);
			const document = documentOption(documentField);
			if (document) {
				if (relationships.module) {
					throw new NodeOperationError(
						this.getNode(),
						'Set the document either in Document or in Relationships (JSON), not in both',
						{ itemIndex: i },
					);
				}
				relationships.module = {
					data: { type: 'documents', id: `${project}/${document.space}/${document.name}` },
				};
			}
			const body = await polarionRequest.call(this, 'POST', items, {
				body: {
					data: [
						{
							type: 'workitems',
							attributes,
							...(Object.keys(relationships).length ? { relationships } : {}),
						},
					],
				},
			});
			const created = body.data as IDataObject[];
			if (document) {
				await placeInDocument.call(
					this,
					project,
					document,
					created.map((c) => c.id as string),
				);
			}
			// Polarion answers with the ID only; read the new work item so that the output has its fields.
			// If the read fails, return what Polarion sent: an exception here would make a retry create a duplicate.
			const read: IDataObject[] = [];
			for (const c of created) {
				try {
					const one = await polarionRequest.call(
						this,
						'GET',
						`${items}/${seg(lastSegment(c.id))}`,
						{
							qs: fieldsQs(),
						},
					);
					read.push(one.data as IDataObject);
				} catch {
					read.push(c);
				}
			}
			return shape(read);
		}
		if (operation === 'delete') {
			const id = fullWorkItemId(project, workItemInput());
			await polarionRequest.call(this, 'DELETE', items, {
				body: { data: [{ type: 'workitems', id }] },
			});
			return [{ deleted: true, id }];
		}
	}

	const item = { context: this, i, project, fieldsQs, shape, limit };
	if (resource === 'attachment') return await attachmentOperation(item, operation);
	if (resource === 'testRun') return await testRunOperation(item, operation);
	if (resource === 'testRecord') return await testRecordOperation(item, operation);
	if (resource === 'document') return await documentOperation(item, operation);
	if (resource === 'documentPart') return await documentPartOperation(item, operation);
	if (resource === 'comment') return await commentOperation(item, operation);
	if (resource === 'linkedWorkItem') return await linkOperation(item, operation);
	if (resource === 'user') return await userOperation(item, operation);
	if (resource === 'approval') return await approvalOperation(item, operation);
	if (resource === 'testStep') return await testStepOperation(item, operation);
	if (resource === 'plan') return await planOperation(item, operation);
	if (resource === 'hyperlink') return await hyperlinkOperation(item, operation);

	throw new NodeOperationError(
		this.getNode(),
		`The operation "${operation}" of "${resource}" is not supported`,
		{ itemIndex: i },
	);
}

/** Adds the values of the Custom Fields mapper; a field that is also set elsewhere fails */
function mergeCustom(
	context: IExecuteFunctions,
	i: number,
	attributes: IDataObject,
	custom: IDataObject,
): void {
	const twice = Object.keys(custom).filter((key) => key in attributes);
	if (twice.length) {
		throw new NodeOperationError(
			context.getNode(),
			`Set ${twice.join(', ')} either in Custom Fields or in another field, not in both`,
			{ itemIndex: i },
		);
	}
	Object.assign(attributes, custom);
}
