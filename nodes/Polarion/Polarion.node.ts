import type {
	IDataObject,
	IExecuteFunctions,
	ILoadOptionsFunctions,
	INodeExecutionData,
	INodeListSearchResult,
	INodeType,
	INodeTypeDescription,
} from 'n8n-workflow';
import { NodeApiError, NodeConnectionTypes, NodeOperationError } from 'n8n-workflow';
import { properties } from './descriptions';
import {
	fullWorkItemId,
	polarionList,
	polarionRequest,
	seg,
	simplify,
	workItemBody,
	workItemIdIn,
} from './GenericFunctions';

/** JSON:API type of the resources each Get reads, for the `fields[...]` parameter */
const FIELDS_TYPE: Record<string, string> = {
	project: 'projects',
	workItem: 'workitems',
	document: 'documents',
};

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
				const text = (filter ?? '').toLowerCase();
				return {
					results: projects
						.map((p) => ({
							name: ((p.attributes as IDataObject)?.name as string) || (p.id as string),
							value: p.id as string,
						}))
						.filter((p) => `${p.name} ${p.value}`.toLowerCase().includes(text))
						.sort((a, b) => a.name.localeCompare(b.name)),
				};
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
		// Without fields, Polarion sends only the ID
		return { [`fields[${type}]`]: '@basic' };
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
			const { attributes, relationships } = workItemBody({
				...(this.getNodeParameter('additionalFields', i) as IDataObject),
				type: this.getNodeParameter('type', i),
				title: this.getNodeParameter('title', i),
			});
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
			return body.data as IDataObject[];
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

	if (resource === 'document') {
		const space = seg(this.getNodeParameter('space', i));
		const name = seg(this.getNodeParameter('documentName', i));
		const body = await polarionRequest.call(
			this,
			'GET',
			`/projects/${seg(project)}/spaces/${space}/documents/${name}`,
			{ qs: fieldsQs() },
		);
		return shape([body.data as IDataObject]);
	}

	throw new NodeOperationError(
		this.getNode(),
		`The operation "${operation}" of "${resource}" is not supported`,
		{ itemIndex: i },
	);
}
