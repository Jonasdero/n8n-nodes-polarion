import type { IDataObject } from 'n8n-workflow';
import { NodeOperationError } from 'n8n-workflow';
import type { Item } from './documents';
import {
	fullWorkItemId,
	lastSegment,
	polarionList,
	polarionRequest,
	seg,
	workItemIdIn,
} from './GenericFunctions';

const value = (item: Item, name: string) =>
	String(item.context.getNodeParameter(name, item.i, '', { extractValue: true }) ?? '').trim();

/** REST path and full ID of the selected work item */
function workItem(item: Item) {
	const input = value(item, 'workItemId');
	return {
		path: `/projects/${seg(item.project)}/workitems/${seg(workItemIdIn(item.project, input))}`,
		id: fullWorkItemId(item.project, input),
	};
}

/** Short comment ID such as `3` from `3` or `MyProject/WI-1/3`; a full ID of another work item fails */
function commentId(item: Item, name: string): string {
	const input = value(item, name);
	const id = lastSegment(input);
	if (input.includes('/') && input !== `${workItem(item).id}/${id}`) {
		throw new NodeOperationError(
			item.context.getNode(),
			`Comment "${input}" is not a comment of work item ${workItem(item).id}`,
			{ itemIndex: item.i },
		);
	}
	if (!id) {
		throw new NodeOperationError(item.context.getNode(), 'The comment is empty', {
			itemIndex: item.i,
		});
	}
	return id;
}

export async function commentOperation(item: Item, operation: string): Promise<IDataObject[]> {
	const { context, i } = item;
	const { path, id } = workItem(item);
	if (operation === 'getAll') {
		return item.shape(
			await polarionList.call(context, `${path}/comments`, item.fieldsQs(), item.limit()),
		);
	}
	if (operation === 'update') {
		const comment = commentId(item, 'commentId');
		await polarionRequest.call(context, 'PATCH', `${path}/comments/${seg(comment)}`, {
			body: {
				data: {
					type: 'workitem_comments',
					id: `${id}/${comment}`,
					attributes: { resolved: context.getNodeParameter('resolved', i) as boolean },
				},
			},
		});
		const body = await polarionRequest.call(context, 'GET', `${path}/comments/${seg(comment)}`, {
			qs: item.fieldsQs(),
		});
		return item.shape([body.data as IDataObject]);
	}
	if (operation === 'create') {
		const title = value(item, 'commentTitle');
		const replyTo = value(item, 'replyTo');
		const body = await polarionRequest.call(context, 'POST', `${path}/comments`, {
			body: {
				data: [
					{
						type: 'workitem_comments',
						attributes: {
							text: { type: 'text/html', value: context.getNodeParameter('text', i) },
							...(title ? { title } : {}),
						},
						...(replyTo
							? {
									relationships: {
										parentComment: {
											data: {
												type: 'workitem_comments',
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
