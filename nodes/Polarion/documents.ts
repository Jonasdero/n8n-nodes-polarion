import type { IDataObject, IExecuteFunctions, ILoadOptionsFunctions } from 'n8n-workflow';
import { NodeOperationError } from 'n8n-workflow';
import {
	documentPath,
	fullWorkItemId,
	lastSegment,
	multipartBody,
	polarionList,
	polarionRequest,
	seg,
	unknownAddress,
	waitForJob,
} from './GenericFunctions';

/** Documents of a list address, for search lists; before Polarion 2512 there is no such list */
export async function listDocuments(
	this: ILoadOptionsFunctions,
	path: string,
): Promise<IDataObject[]> {
	try {
		return await polarionList.call(this, path, { 'fields[documents]': 'title' }, 10_000);
	} catch (error) {
		if (unknownAddress(error)) {
			throw new NodeOperationError(
				this.getNode(),
				'Polarion lists documents from version 2512 on. Enter the document name instead.',
			);
		}
		throw new NodeOperationError(this.getNode(), error as Error);
	}
}

/** Helpers of the execute function that the operations of a resource need, for one item */
export interface Item {
	context: IExecuteFunctions;
	i: number;
	project: string;
	/** The resource as the selected output wants it, from `fields` and the resources */
	fieldsQs: () => IDataObject;
	shape: (resources: IDataObject[]) => IDataObject[];
	limit: () => number;
}

const value = (item: Item, name: string) =>
	String(item.context.getNodeParameter(name, item.i, '', { extractValue: true }) ?? '').trim();

async function readDocument(item: Item, path: string): Promise<IDataObject[]> {
	const body = await polarionRequest.call(item.context, 'GET', path, { qs: item.fieldsQs() });
	return item.shape([body.data as IDataObject]);
}

export async function documentOperation(item: Item, operation: string): Promise<IDataObject[]> {
	const { context, i, project } = item;
	if (operation === 'getAll') {
		const query = value(item, 'documentQuery');
		try {
			return item.shape(
				await polarionList.call(
					context,
					`/projects/${seg(project)}/documents`,
					{ ...(query ? { query } : {}), ...item.fieldsQs() },
					item.limit(),
				),
			);
		} catch (error) {
			if (!unknownAddress(error)) throw new NodeOperationError(context.getNode(), error as Error);
			throw new NodeOperationError(
				context.getNode(),
				'Polarion lists documents from version 2512 on',
				{
					itemIndex: i,
				},
			);
		}
	}

	const space = value(item, 'space');
	if (operation === 'get')
		return await readDocument(item, documentPath(project, space, value(item, 'documentName')));

	if (operation === 'update') {
		const name = value(item, 'documentName');
		const attributes = Object.fromEntries(
			Object.entries(context.getNodeParameter('documentUpdateFields', i) as IDataObject).filter(
				([, v]) => v !== '' && v !== undefined,
			),
		);
		if (!Object.keys(attributes).length) {
			throw new NodeOperationError(context.getNode(), 'Add at least one field to update', {
				itemIndex: i,
			});
		}
		const path = documentPath(project, space, name);
		await polarionRequest.call(context, 'PATCH', path, {
			body: { data: { type: 'documents', id: `${project}/${space}/${name}`, attributes } },
		});
		return await readDocument(item, path);
	}

	const name = value(item, 'newDocumentName');
	const title = value(item, 'documentTitle') || name;
	const type = value(item, 'documentType');

	if (operation === 'create') {
		const { status } = context.getNodeParameter('documentFields', i) as IDataObject;
		await polarionRequest.call(
			context,
			'POST',
			`/projects/${seg(project)}/spaces/${seg(space)}/documents`,
			{
				body: {
					data: [
						{
							type: 'documents',
							attributes: {
								moduleName: name,
								title,
								...(type ? { type } : {}),
								...(status ? { status } : {}),
							},
						},
					],
				},
			},
		);
		return await readDocument(item, documentPath(project, space, name));
	}

	if (operation === 'importWord') {
		const field = value(item, 'binaryPropertyName');
		const binary = context.helpers.assertBinaryData(i, field);
		const options = context.getNodeParameter('importOptions', i) as IDataObject;
		const configurationId = String(options.configurationId ?? '').trim();
		const body = await polarionRequest.call(
			context,
			'POST',
			`/projects/${seg(project)}/spaces/${seg(space)}/documents/actions/importWordDocument`,
			{
				since: '2606',
				multipart: multipartBody(
					{
						// Polarion reads this field as text, not as a JSON part
						parameters: JSON.stringify({
							documentName: name,
							title,
							documentType: type,
							...(configurationId ? { configurationId } : {}),
						}),
					},
					{
						field: 'file',
						name: binary.fileName ?? 'document.docx',
						type:
							binary.mimeType ||
							'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
						data: await context.helpers.getBinaryDataBuffer(i, field),
					},
				),
			},
		);
		const jobId = String((body.data as IDataObject)?.id ?? '');
		if (!jobId) {
			throw new NodeOperationError(context.getNode(), 'Polarion did not start an import job', {
				itemIndex: i,
			});
		}
		await waitForJob.call(context, jobId, Number(options.timeout ?? 10) * 60_000);
		return await readDocument(item, documentPath(project, space, name));
	}

	throw new NodeOperationError(
		context.getNode(),
		`The operation "${operation}" of "document" is not supported`,
		{
			itemIndex: i,
		},
	);
}

export async function documentPartOperation(item: Item, operation: string): Promise<IDataObject[]> {
	const { context, i, project } = item;
	const space = value(item, 'space');
	const document = value(item, 'documentName');
	const parts = `${documentPath(project, space, document)}/parts`;
	const prefix = `${project}/${space}/${document}/`;
	/** Short part ID; a full ID must belong to this document, so a node never changes another document */
	const partIn = (input: string) => {
		if (
			input.includes('/') &&
			!(input.startsWith(prefix) && !input.slice(prefix.length).includes('/'))
		) {
			throw new NodeOperationError(
				context.getNode(),
				`Part "${input}" is not in document ${space}/${document}`,
				{ itemIndex: i },
			);
		}
		return lastSegment(input);
	};
	const fullId = (input: string) => {
		const part = partIn(input);
		if (!part) throw new NodeOperationError(context.getNode(), 'A part is empty', { itemIndex: i });
		return `${prefix}${part}`;
	};

	if (operation === 'getAll') {
		return item.shape(await polarionList.call(context, parts, item.fieldsQs(), item.limit()));
	}

	const part = partIn(value(item, 'partId'));
	if (!part && operation !== 'create') {
		throw new NodeOperationError(context.getNode(), 'Part is empty', { itemIndex: i });
	}
	const read = async () => {
		const body = await polarionRequest.call(context, 'GET', `${parts}/${seg(part)}`, {
			qs: item.fieldsQs(),
		});
		return item.shape([body.data as IDataObject]);
	};
	if (operation === 'get') return await read();

	if (operation === 'delete') {
		await polarionRequest.call(context, 'DELETE', parts, {
			since: '2606',
			body: { data: [{ type: 'document_parts', id: fullId(part) }] },
		});
		return [{ deleted: true, id: fullId(part) }];
	}

	const position = context.getNodeParameter('position', i) as string;
	const reference = position === 'end' ? '' : fullId(value(item, 'referencePart'));

	if (operation === 'move') {
		await polarionRequest.call(context, 'POST', `${parts}/${seg(part)}/actions/move`, {
			since: '2512',
			body: {
				parent: fullId(value(item, 'parentPart')),
				...(reference ? { [position]: reference } : {}),
			},
		});
		return await read();
	}

	if (operation === 'create') {
		const type = context.getNodeParameter('partType', i) as string;
		const attributes: IDataObject = { type };
		const relationships: IDataObject = {};
		if (type === 'heading') {
			attributes.headingText = value(item, 'headingText');
			attributes.level = context.getNodeParameter('level', i);
		}
		if (type === 'normal') attributes.content = context.getNodeParameter('content', i);
		if (type === 'workitem') {
			const workItem = value(item, 'workItemId');
			relationships.workItem = {
				data: {
					type: 'workitems',
					id: fullWorkItemId(project, workItem),
				},
			};
		}
		if (reference) {
			relationships[position === 'after' ? 'previousPart' : 'nextPart'] = {
				data: { type: 'document_parts', id: reference },
			};
		}
		const body = await polarionRequest.call(context, 'POST', parts, {
			body: {
				data: [
					{
						type: 'document_parts',
						attributes,
						...(Object.keys(relationships).length ? { relationships } : {}),
					},
				],
			},
		});
		return body.data as IDataObject[];
	}

	throw new NodeOperationError(
		context.getNode(),
		`The operation "${operation}" of "documentPart" is not supported`,
		{ itemIndex: i },
	);
}

/** `space/name` of the Document option of Work Item Create, split; empty when the option is not set */
export function documentOption(input: unknown): { space: string; name: string } | undefined {
	// A resource locator in a collection can arrive unresolved
	const raw = input && typeof input === 'object' ? (input as IDataObject).value : input;
	const text = String(raw ?? '').trim();
	if (!text) return undefined;
	const slash = text.indexOf('/');
	if (slash <= 0 || slash === text.length - 1) {
		throw new Error(`Document "${text}" must have the form Space/Document Name`);
	}
	return { space: text.slice(0, slash).trim(), name: text.slice(slash + 1).trim() };
}

/** Shows new work items at the end of their document; Polarion only adds them to the document, not to its content */
export async function placeInDocument(
	this: IExecuteFunctions,
	project: string,
	document: { space: string; name: string },
	workItemIds: string[],
): Promise<void> {
	const parts = `${documentPath(project, document.space, document.name)}/parts`;
	for (const id of workItemIds) {
		try {
			await polarionRequest.call(this, 'POST', parts, {
				body: {
					data: [
						{
							type: 'document_parts',
							attributes: { type: 'workitem' },
							relationships: { workItem: { data: { type: 'workitems', id } } },
						},
					],
				},
			});
		} catch (cause) {
			throw new NodeOperationError(
				this.getNode(),
				`Polarion created work item ${id} in document ${document.space}/${document.name}, but did not show it in the document: ${(cause as Error).message}`,
				{
					description:
						'The work item exists. Add it to the document with Document Part → Create (Work Item), or delete it.',
				},
			);
		}
	}
}
