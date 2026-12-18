import type { IDataObject } from 'n8n-workflow';
import { NodeOperationError } from 'n8n-workflow';
import type { Item } from './documents';
import {
	fullWorkItemId,
	lastSegment,
	polarionList,
	polarionRequest,
	seg,
	waitForJob,
	workItemBody,
} from './GenericFunctions';

/** Test runs and test records came with Polarion 2310 */
const SINCE = '2310';

const value = (item: Item, name: string) =>
	String(item.context.getNodeParameter(name, item.i, '', { extractValue: true }) ?? '').trim();

/** Short ID such as `Run 1` from `Run 1` or `MyProject/Run 1` of a test run or plan; a full ID of another project fails */
export function ownId(item: Item, name: string, kind: string): string {
	const input = value(item, name);
	const prefix = `${item.project}/`;
	if (input.includes('/') && !input.startsWith(prefix)) {
		throw new NodeOperationError(
			item.context.getNode(),
			`The ${kind} "${input}" is not in project ${item.project}`,
			{ itemIndex: item.i },
		);
	}
	const id = input.startsWith(prefix) ? input.slice(prefix.length) : input;
	if (!id) {
		throw new NodeOperationError(item.context.getNode(), `The ${kind} is empty`, {
			itemIndex: item.i,
		});
	}
	return id;
}

export const testRunId = (item: Item) => ownId(item, 'testRunId', 'test run');

/** Attributes from a fields collection: empty values out, Custom Attributes (JSON) merged */
function attributesOf(fields: IDataObject): IDataObject {
	const { attributesJson, ...rest } = fields;
	const set = Object.fromEntries(
		Object.entries(rest).filter(([, v]) => v !== '' && v !== undefined),
	);
	return workItemBody({ ...set, attributesJson }).attributes;
}

export async function testRunOperation(item: Item, operation: string): Promise<IDataObject[]> {
	const { context, i, project } = item;
	const runs = `/projects/${seg(project)}/testruns`;
	const read = async (run: string) => {
		const body = await polarionRequest.call(context, 'GET', `${runs}/${seg(run)}`, {
			qs: item.fieldsQs(),
			since: SINCE,
		});
		return item.shape([body.data as IDataObject]);
	};

	if (operation === 'getAll') {
		const query = value(item, 'testRunQuery');
		return item.shape(
			await polarionList.call(
				context,
				runs,
				{ ...(query ? { query } : {}), ...item.fieldsQs() },
				item.limit(),
				undefined,
				SINCE,
			),
		);
	}

	if (operation === 'create') {
		const id = value(item, 'newTestRunId');
		const template = value(item, 'template');
		if (template.includes('/') && !template.startsWith(`${project}/`)) {
			throw new NodeOperationError(
				context.getNode(),
				`The template "${template}" is not in project ${project}`,
				{ itemIndex: i },
			);
		}
		const attributes = attributesOf(
			context.getNodeParameter('testRunFields', i, {}) as IDataObject,
		);
		if (id && 'id' in attributes) {
			throw new NodeOperationError(
				context.getNode(),
				'The test run ID is set twice: in Test Run ID and in Custom Attributes (JSON)',
				{ itemIndex: i },
			);
		}
		if (id) attributes.id = id;
		const body = await polarionRequest.call(context, 'POST', runs, {
			since: SINCE,
			body: {
				data: [
					{
						type: 'testruns',
						attributes,
						...(template
							? {
									relationships: {
										template: {
											data: {
												type: 'testruns',
												id: template.includes('/') ? template : `${project}/${template}`,
											},
										},
									},
								}
							: {}),
					},
				],
			},
		});
		const created = ((body.data as IDataObject[]) ?? [])[0];
		// A failed read must not fail the item: a retry would create a second test run
		try {
			return await read(lastSegment(created?.id));
		} catch {
			return item.shape([created]);
		}
	}

	const run = testRunId(item);
	if (operation === 'get') return await read(run);

	if (operation === 'update') {
		const attributes = attributesOf(
			context.getNodeParameter('testRunUpdateFields', i, {}) as IDataObject,
		);
		if (!Object.keys(attributes).length) {
			throw new NodeOperationError(context.getNode(), 'Add at least one field to update', {
				itemIndex: i,
			});
		}
		await polarionRequest.call(context, 'PATCH', `${runs}/${seg(run)}`, {
			since: SINCE,
			body: { data: { type: 'testruns', id: `${project}/${run}`, attributes } },
		});
		return await read(run);
	}

	if (operation === 'delete') {
		await polarionRequest.call(context, 'DELETE', `${runs}/${seg(run)}`, { since: SINCE });
		return [{ deleted: true, id: `${project}/${run}` }];
	}

	if (operation === 'importXUnit') {
		const field = value(item, 'binaryPropertyName');
		context.helpers.assertBinaryData(i, field);
		const options = context.getNodeParameter('xUnitOptions', i, {}) as IDataObject;
		const body = await polarionRequest.call(
			context,
			'POST',
			`${runs}/${seg(run)}/actions/importXUnitTestResults`,
			{
				since: SINCE,
				raw: {
					body: await context.helpers.getBinaryDataBuffer(i, field),
					contentType: 'application/octet-stream',
				},
			},
		);
		const jobId = String((body.data as IDataObject)?.id ?? '');
		if (!jobId) {
			throw new NodeOperationError(context.getNode(), 'Polarion did not start an import job', {
				itemIndex: i,
			});
		}
		try {
			await waitForJob.call(context, jobId, Number(options.timeout ?? 10) * 60_000);
		} catch (cause) {
			throw new NodeOperationError(context.getNode(), `xUnit import: ${(cause as Error).message}`, {
				itemIndex: i,
			});
		}
		// The import is done: a failed read must not fail the item, a retry would import again
		try {
			return await read(run);
		} catch {
			return item.shape([{ type: 'testruns', id: `${project}/${run}` }]);
		}
	}

	throw new NodeOperationError(
		context.getNode(),
		`The operation "${operation}" of "testRun" is not supported`,
		{ itemIndex: i },
	);
}

export async function testRecordOperation(item: Item, operation: string): Promise<IDataObject[]> {
	const { context, i, project } = item;
	const records = `/projects/${seg(project)}/testruns/${seg(testRunId(item))}/testrecords`;

	if (operation === 'getAll') {
		return item.shape(
			await polarionList.call(context, records, item.fieldsQs(), item.limit(), undefined, SINCE),
		);
	}

	// A test run can hold test cases of other projects: a short ID is in the selected project
	const caseInput = value(item, 'testCaseId');
	const testCase = caseInput.includes('/') ? caseInput : fullWorkItemId(project, caseInput);
	if (!/^[^/]+\/[^/]+$/.test(testCase)) {
		throw new NodeOperationError(
			context.getNode(),
			`The test case "${caseInput}" is not a work item ID such as WI-1 or MyProject/WI-1`,
			{ itemIndex: i },
		);
	}
	const fields = context.getNodeParameter('testRecordFields', i, {}) as IDataObject;
	const attributes: IDataObject = {};
	const result = value(item, 'testResult');
	if (result) attributes.result = result;
	if (String(fields.comment ?? '').trim()) {
		attributes.comment = { type: 'text/html', value: fields.comment };
	}
	if (fields.duration !== undefined && fields.duration !== '') {
		attributes.duration = Number(fields.duration);
	}
	if (String(fields.executed ?? '').trim()) {
		attributes.executed = new Date(fields.executed as string).toISOString();
	} else if (operation === 'create') {
		attributes.executed = new Date().toISOString();
	}
	const read = async (path: string) => {
		const body = await polarionRequest.call(context, 'GET', path, { qs: item.fieldsQs() });
		return item.shape([body.data as IDataObject]);
	};

	if (operation === 'create') {
		const body = await polarionRequest.call(context, 'POST', records, {
			since: SINCE,
			body: {
				data: [
					{
						type: 'testrecords',
						attributes,
						relationships: { testCase: { data: { type: 'workitems', id: testCase } } },
					},
				],
			},
		});
		// The ID ends with project, test case and iteration: MyProject/Run 1/MyProject/WI-1/0
		const created = ((body.data as IDataObject[]) ?? [])[0];
		const [caseProject, caseId, iteration] = String(created?.id ?? '')
			.split('/')
			.slice(-3);
		try {
			return await read(`${records}/${seg(caseProject)}/${seg(caseId)}/${seg(iteration)}`);
		} catch {
			return item.shape([created]);
		}
	}

	if (operation === 'update') {
		if (!Object.keys(attributes).length) {
			throw new NodeOperationError(context.getNode(), 'Add a result or at least one field', {
				itemIndex: i,
			});
		}
		const [caseProject, caseId] = testCase.split('/');
		const iteration = String(context.getNodeParameter('iteration', i, 0));
		const path = `${records}/${seg(caseProject)}/${seg(caseId)}/${seg(iteration)}`;
		await polarionRequest.call(context, 'PATCH', path, {
			since: SINCE,
			body: {
				data: {
					type: 'testrecords',
					id: `${project}/${testRunId(item)}/${testCase}/${iteration}`,
					attributes,
				},
			},
		});
		return await read(path);
	}

	throw new NodeOperationError(
		context.getNode(),
		`The operation "${operation}" of "testRecord" is not supported`,
		{ itemIndex: i },
	);
}
