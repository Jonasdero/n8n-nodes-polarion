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
	lastSegment,
	polarionList,
	polarionRequest,
	seg,
	unknownAddress,
	simplify,
	workItemBody,
	workItemIdIn,
} from './GenericFunctions';

/** JSON:API type of the resources each Get reads, for the `fields[...]` parameter */
const FIELDS_TYPE: Record<string, string> = {
	project: 'projects',
	workItem: 'workitems',
	document: 'documents',
	documentPart: 'document_parts',
};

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

export class Polarion implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Polarion',
		name: 'polarion',
		icon: { light: 'file:polarion.svg', dark: 'file:polarion.dark.svg' },
		group: ['transform'],
		version: 1,
		subtitle: '={{$parameter["operation"] + ": " + $parameter["resource"]}}',
		description:
			'Read, create, update and delete work items, comments, links and documents in Siemens Polarion ALM',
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
			async getDocumentStatuses(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
				return await enumerationOptions.call(
					this,
					current(this, 'project'),
					'documents/document-status/~',
				);
			},
		},
	};

	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		const items = this.getInputData();
		const returnData: INodeExecutionData[] = [];

		for (let i = 0; i < items.length; i++) {
			try {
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
		const type = FIELDS_TYPE[resource];
		if (output() === 'raw') return { [`fields[${type}]`]: '@all' };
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
		return { [`fields[${type}]`]: resource === 'documentPart' ? '@all' : '@basic' };
	};
	const shape = (resources: IDataObject[]) =>
		output() === 'raw' ? resources : resources.map(simplify);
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
	const workItem = () =>
		`${items}/${seg(workItemIdIn(project, this.getNodeParameter('workItemId', i)))}`;

	if (resource === 'workItem') {
		if (operation === 'get' || operation === 'update') {
			if (operation === 'update') {
				const { attributes, relationships } = workItemBody(
					this.getNodeParameter('updateFields', i) as IDataObject,
				);
				if (!Object.keys(attributes).length && !Object.keys(relationships).length) {
					throw new NodeOperationError(this.getNode(), 'Add at least one field to update', {
						itemIndex: i,
					});
				}
				await polarionRequest.call(this, 'PATCH', workItem(), {
					body: {
						data: {
							type: 'workitems',
							id: fullWorkItemId(project, this.getNodeParameter('workItemId', i)),
							attributes,
							...(Object.keys(relationships).length ? { relationships } : {}),
						},
					},
				});
			}
			const body = await polarionRequest.call(this, 'GET', workItem(), { qs: fieldsQs() });
			return shape([body.data as IDataObject]);
		}
		if (operation === 'getAll') {
			const query = (this.getNodeParameter('query', i) as string).trim();
			return shape(
				await polarionList.call(
					this,
					items,
					{ ...(query ? { query } : {}), ...fieldsQs() },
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
			return created;
		}
		if (operation === 'delete') {
			const id = fullWorkItemId(project, this.getNodeParameter('workItemId', i));
			await polarionRequest.call(this, 'DELETE', items, {
				body: { data: [{ type: 'workitems', id }] },
			});
			return [{ deleted: true, id }];
		}
	}

	if (resource === 'comment') {
		const title = (this.getNodeParameter('commentTitle', i) as string).trim();
		const body = await polarionRequest.call(this, 'POST', `${workItem()}/comments`, {
			body: {
				data: [
					{
						type: 'workitem_comments',
						attributes: {
							text: { type: 'text/html', value: this.getNodeParameter('text', i) },
							...(title ? { title } : {}),
						},
					},
				],
			},
		});
		return body.data as IDataObject[];
	}

	if (resource === 'linkedWorkItem') {
		const target = String(this.getNodeParameter('targetWorkItemId', i)).trim();
		const body = await polarionRequest.call(this, 'POST', `${workItem()}/linkedworkitems`, {
			body: {
				data: [
					{
						type: 'linkedworkitems',
						attributes: { role: (this.getNodeParameter('role', i) as string).trim() },
						relationships: {
							workItem: {
								data: {
									type: 'workitems',
									id: target.includes('/') ? target : `${project}/${target}`,
								},
							},
						},
					},
				],
			},
		});
		return body.data as IDataObject[];
	}

	const item = { context: this, i, project, fieldsQs, shape, limit };
	if (resource === 'document') return await documentOperation(item, operation);
	if (resource === 'documentPart') return await documentPartOperation(item, operation);

	throw new NodeOperationError(
		this.getNode(),
		`The operation "${operation}" of "${resource}" is not supported`,
		{ itemIndex: i },
	);
}
