import type { IDataObject, INodeExecutionData } from 'n8n-workflow';
import { NodeOperationError } from 'n8n-workflow';
import type { Item } from './documents';
import {
	fullWorkItemId,
	lastSegment,
	multipartBody,
	polarionList,
	polarionRequest,
	seg,
	workItemIdIn,
} from './GenericFunctions';
import { testRunId } from './testing';

const value = (item: Item, name: string) =>
	String(item.context.getNodeParameter(name, item.i, '', { extractValue: true }) ?? '').trim();

/** REST path and full ID of the selected work item */
export function workItem(item: Item) {
	const input = value(item, 'workItemId');
	return {
		path: `/projects/${seg(item.project)}/workitems/${seg(workItemIdIn(item.project, input))}`,
		id: fullWorkItemId(item.project, input),
	};
}

/** The work item or test run that holds a comment or attachment: REST path, full ID, name, JSON:API type prefix */
export function parentOf(item: Item) {
	if (value(item, 'parent') === 'testRun') {
		const run = testRunId(item);
		return {
			path: `/projects/${seg(item.project)}/testruns/${seg(run)}`,
			id: `${item.project}/${run}`,
			name: 'test run',
			prefix: 'testrun',
			since: '2310',
		};
	}
	return { ...workItem(item), name: 'work item', prefix: 'workitem', since: undefined };
}

/** Short ID such as `3` from `3` or `MyProject/WI-1/3` of a comment or attachment; a full ID of another parent fails */
function childId(item: Item, name: string, kind = 'comment'): string {
	const input = value(item, name);
	const id = lastSegment(input);
	const parent = parentOf(item);
	if (input.includes('/') && input !== `${parent.id}/${id}`) {
		throw new NodeOperationError(
			item.context.getNode(),
			`The ${kind} "${input}" is not ${/^[aeiou]/.test(kind) ? 'an' : 'a'} ${kind} of ${parent.name} ${parent.id}`,
			{ itemIndex: item.i },
		);
	}
	if (!id) {
		throw new NodeOperationError(item.context.getNode(), `The ${kind} is empty`, {
			itemIndex: item.i,
		});
	}
	return id;
}
const commentId = (item: Item, name: string) => childId(item, name);

export async function commentOperation(item: Item, operation: string): Promise<IDataObject[]> {
	const { context, i } = item;
	const { path, id, prefix, since } = parentOf(item);
	const type = `${prefix}_comments`;
	if (operation === 'getAll') {
		return item.shape(
			await polarionList.call(
				context,
				`${path}/comments`,
				item.fieldsQs(),
				item.limit(),
				undefined,
				since,
			),
		);
	}
	if (operation === 'update') {
		const comment = commentId(item, 'commentId');
		await polarionRequest.call(context, 'PATCH', `${path}/comments/${seg(comment)}`, {
			since,
			body: {
				data: {
					type,
					id: `${id}/${comment}`,
					attributes: { resolved: context.getNodeParameter('resolved', i) as boolean },
				},
			},
		});
		const body = await polarionRequest.call(context, 'GET', `${path}/comments/${seg(comment)}`, {
			qs: item.fieldsQs(),
			since,
		});
		return item.shape([body.data as IDataObject]);
	}
	if (operation === 'create') {
		const title = value(item, 'commentTitle');
		const replyTo = value(item, 'replyTo');
		const body = await polarionRequest.call(context, 'POST', `${path}/comments`, {
			since,
			body: {
				data: [
					{
						type,
						attributes: {
							text: { type: 'text/html', value: context.getNodeParameter('text', i) },
							...(title ? { title } : {}),
						},
						...(replyTo
							? {
									relationships: {
										parentComment: {
											data: {
												type,
												id: `${id}/${commentId(item, 'replyTo')}`,
											},
										},
									},
								}
							: {}),
					},
				],
			},
		});
		return body.data as IDataObject[];
	}
	throw new NodeOperationError(context.getNode(), `The operation "${operation}" is not supported`, {
		itemIndex: i,
	});
}

/** Full ID `OtherProject/WI-1` of the target work item; a short ID is in the selected project */
function targetId(item: Item): string {
	const target = value(item, 'targetWorkItemId');
	if (!target) {
		throw new NodeOperationError(item.context.getNode(), 'The target work item is empty', {
			itemIndex: item.i,
		});
	}
	return target.includes('/') ? target : `${item.project}/${target}`;
}

export async function linkOperation(item: Item, operation: string): Promise<IDataObject[]> {
	const { context, i } = item;
	const { path, id } = workItem(item);
	if (operation === 'getAll') {
		const incoming = context.getNodeParameter('direction', i) === 'incoming';
		return item.shape(
			await polarionList.call(
				context,
				`${path}/${incoming ? 'backlinkedworkitems' : 'linkedworkitems'}`,
				item.fieldsQs(),
				item.limit(),
				undefined,
				incoming ? '2512' : undefined,
			),
		);
	}
	const role = value(item, 'role');
	const target = targetId(item);
	if (operation === 'delete') {
		const slash = target.lastIndexOf('/');
		await polarionRequest.call(
			context,
			'DELETE',
			`${path}/linkedworkitems/${seg(role)}/${seg(target.slice(0, slash))}/${seg(target.slice(slash + 1))}`,
		);
		return [{ deleted: true, id: `${id}/${role}/${target}` }];
	}
	if (operation === 'create') {
		const body = await polarionRequest.call(context, 'POST', `${path}/linkedworkitems`, {
			body: {
				data: [
					{
						type: 'linkedworkitems',
						attributes: {
							role,
							...(context.getNodeParameter('suspect', i, false) ? { suspect: true } : {}),
						},
						relationships: { workItem: { data: { type: 'workitems', id: target } } },
					},
				],
			},
		});
		return body.data as IDataObject[];
	}
	throw new NodeOperationError(context.getNode(), `The operation "${operation}" is not supported`, {
		itemIndex: i,
	});
}

export async function userOperation(item: Item, operation: string): Promise<IDataObject[]> {
	const { context } = item;
	if (operation === 'getAll') {
		const query = value(item, 'userQuery');
		return item.shape(
			await polarionList.call(
				context,
				'/users',
				{ ...(query ? { query } : {}), ...item.fieldsQs() },
				item.limit(),
			),
		);
	}
	const user = value(item, 'userId');
	if (!user) {
		throw new NodeOperationError(context.getNode(), 'The user is empty', { itemIndex: item.i });
	}
	const body = await polarionRequest.call(context, 'GET', `/users/${seg(user)}`, {
		qs: item.fieldsQs(),
	});
	return item.shape([body.data as IDataObject]);
}

export async function attachmentOperation(item: Item, operation: string): Promise<IDataObject[]> {
	const { context, i } = item;
	const { path, id, prefix, since } = parentOf(item);
	const attachments = `${path}/attachments`;
	const read = async (attachment: string) => {
		const body = await polarionRequest.call(context, 'GET', `${attachments}/${seg(attachment)}`, {
			qs: item.fieldsQs(),
			since,
		});
		return item.shape([body.data as IDataObject]);
	};
	if (operation === 'getAll') {
		return item.shape(
			await polarionList.call(
				context,
				attachments,
				item.fieldsQs(),
				item.limit(),
				undefined,
				since,
			),
		);
	}
	if (operation === 'create') {
		const field = value(item, 'binaryPropertyName');
		const binary = context.helpers.assertBinaryData(i, field);
		const options = context.getNodeParameter('attachmentOptions', i, {}) as IDataObject;
		const fileName = String(options.fileName ?? '').trim() || binary.fileName || 'file';
		const title = String(options.title ?? '').trim();
		const body = await polarionRequest.call(context, 'POST', attachments, {
			since,
			raw: multipartBody(
				{
					// Polarion reads this field as text, not as a JSON part
					resource: JSON.stringify({
						data: [
							{
								type: `${prefix}_attachments`,
								attributes: { fileName, ...(title ? { title } : {}) },
							},
						],
					}),
				},
				{
					field: 'files',
					// Polarion stores the upload in a temporary file under this name, which fails for non-ASCII characters
					// on servers without a UTF-8 file system encoding; the name of the attachment comes from `fileName` above
					name: fileName.replace(/[^\x20-\x7e]/g, '_'),
					type: binary.mimeType || 'application/octet-stream',
					data: await context.helpers.getBinaryDataBuffer(i, field),
				},
			),
		});
		const created = ((body.data as IDataObject[]) ?? [])[0];
		// A failed read must not fail the item: a retry would upload the file twice
		try {
			return await read(lastSegment(created?.id));
		} catch {
			return item.shape([created]);
		}
	}
	const attachment = childId(item, 'attachmentId', 'attachment');
	if (operation === 'get') return await read(attachment);
	if (operation === 'delete') {
		await polarionRequest.call(context, 'DELETE', `${attachments}/${seg(attachment)}`, { since });
		return [{ deleted: true, id: `${id}/${attachment}` }];
	}
	throw new NodeOperationError(context.getNode(), `The operation "${operation}" is not supported`, {
		itemIndex: i,
	});
}

/** The file of an attachment as binary data of the output item */
export async function downloadAttachment(item: Item): Promise<INodeExecutionData> {
	const { context } = item;
	const { path, id, since } = parentOf(item);
	const attachment = childId(item, 'attachmentId', 'attachment');
	const file = await polarionRequest.call(
		context,
		'GET',
		`${path}/attachments/${seg(attachment)}/content`,
		{ binary: true, since },
	);
	const fileName = (file.fileName as string) || attachment.replace(/^\d+-/, '');
	// Polarion sends every file as octet-stream: then n8n takes the type from the file name
	const contentType =
		file.contentType === 'application/octet-stream' ? undefined : (file.contentType as string);
	const binary = await context.helpers.prepareBinaryData(
		file.content as Buffer,
		fileName,
		contentType,
	);
	return {
		json: { id: `${id}/${attachment}`, fileName, contentType: binary.mimeType },
		binary: { [value(item, 'binaryPropertyName')]: binary },
	};
}
