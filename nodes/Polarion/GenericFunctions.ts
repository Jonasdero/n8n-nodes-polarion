import type {
	IDataObject,
	IExecuteFunctions,
	IHttpRequestMethods,
	IHttpRequestOptions,
	ILoadOptionsFunctions,
	IPollFunctions,
	JsonObject,
} from 'n8n-workflow';
import { NodeApiError, sleep } from 'n8n-workflow';

type Context = IExecuteFunctions | ILoadOptionsFunctions | IPollFunctions;

/** Polarion accepts at most 100 entries per page unless the administrator raises the limit */
export const PAGE_SIZE = 100;

/** A list longer than this many pages stops with a message; protects against a server that repeats pages */
export const MAX_PAGES = 1000;

/** Base URL of the REST API from what people type: host, host/polarion or host/polarion/rest/v1, with or without trailing slash */
export function restBaseUrl(url: unknown): string {
	return (
		String(url ?? '')
			.trim()
			.replace(/\/+$/, '')
			// Not right after `//`: a host named "polarion" is no path
			.replace(/(?<!\/)(\/polarion)?(\/rest\/v1)?$/, '')
			.concat('/polarion/rest/v1')
	);
}

/** Path segment, encoded so that a value can never leave its segment */
export function seg(value: unknown): string {
	const text = String(value ?? '').trim();
	// URL parsers resolve `.` and `..`, also when encoded as %2E
	if (text === '.' || text === '..') throw new Error(`"${text}" is not a valid ID`);
	return encodeURIComponent(text);
}

/**
 * Work item ID inside a project from `WI-1` or `MyProject/WI-1`.
 * A prefix of another project fails: the request would otherwise read or change WI-1 of the selected project.
 */
export function workItemIdIn(projectId: string, input: unknown): string {
	const value = String(input ?? '').trim();
	const slash = value.lastIndexOf('/');
	const id = slash < 0 ? value : value.slice(slash + 1);
	if (slash >= 0 && value.slice(0, slash) !== projectId) {
		throw new Error(
			`Work item "${value}" belongs to project "${value.slice(0, slash)}", not to the selected project "${projectId}"`,
		);
	}
	if (!id) throw new Error('The work item ID is empty');
	return id;
}

/** JSON:API resource ID `project/WI-1` from a short or full work item ID */
export const fullWorkItemId = (projectId: string, input: unknown) =>
	`${projectId}/${workItemIdIn(projectId, input)}`;

/** Keys the simplified output sets itself; an attribute with the same name and another value gets the prefix `attribute_` */
const RESERVED = ['id', 'relationships'];

/**
 * Flat form of a JSON:API resource: `id`, the attributes, and `relationships` with the ID (to-one) or the IDs
 * (to-many) of each related resource. Links, meta and the JSON:API type are dropped.
 */
export function simplify(resource: IDataObject): IDataObject {
	const result: IDataObject = { id: resource.id };
	for (const [key, value] of Object.entries((resource.attributes as IDataObject) ?? {})) {
		if (!RESERVED.includes(key)) result[key] = value;
		else if (value !== result[key]) result[`attribute_${key}`] = value;
	}
	const relationships: IDataObject = {};
	for (const [key, value] of Object.entries((resource.relationships as IDataObject) ?? {})) {
		if (!value || typeof value !== 'object' || !('data' in value)) continue;
		const data = (value as IDataObject).data;
		relationships[key] = Array.isArray(data)
			? data.map((d) => (d as IDataObject).id as string)
			: data
				? ((data as IDataObject).id as string)
				: null;
	}
	if (Object.keys(relationships).length) result.relationships = relationships;
	return result;
}

/**
 * Reads pages until the limit, an empty page, the last page or a page for which `isLast` is true. The last page has
 * no next link; without links, it is a short page. The page size stays the same on every page, so page numbers keep
 * their offsets. A response without a list, or the same page twice, fails: the list would be incomplete.
 */
export async function paginate(
	fetchPage: (pageNumber: number, pageSize: number) => Promise<IDataObject>,
	limit: number,
	isLast: (page: IDataObject[]) => boolean = () => false,
): Promise<IDataObject[]> {
	const pageSize = Math.min(PAGE_SIZE, limit);
	const all: IDataObject[] = [];
	let previous = '';
	for (let page = 1; page <= MAX_PAGES; page++) {
		const body = await fetchPage(page, pageSize);
		if (!Array.isArray(body.data)) {
			throw new Error(`Polarion sent no list for page ${page}`);
		}
		const data = body.data as IDataObject[];
		if (!data.length) return all.slice(0, limit);
		const key = data.map((d) => d.id).join('\n');
		if (key === previous) {
			throw new Error(
				`Polarion sent the same page twice (page ${page}). The server may not support paging; Polarion 2304 or later is needed.`,
			);
		}
		previous = key;
		all.push(...data);
		const links = body.links as IDataObject | undefined;
		const lastPage = links ? !links.next : data.length < pageSize;
		if (all.length >= limit || lastPage || isLast(data)) return all.slice(0, limit);
	}
	throw new Error(
		`The list has more than ${MAX_PAGES} pages. Narrow the query or switch off Return All.`,
	);
}

/** Message and description for a response that is not a success, without the word "error" (n8n UX rules) */
export function describeFailure(
	status: number,
	body: unknown,
): { message: string; description: string } {
	if (typeof body === 'string' && body.trim()) {
		return {
			message: `Polarion sent a web page instead of an API response (HTTP ${status})`,
			description:
				'Check the Polarion URL in the credential. A proxy, a single sign-on page or a server without the REST API answers like this. Polarion enables the REST API with com.siemens.polarion.rest.enabled=true.',
		};
	}
	const errors = (body as IDataObject | undefined)?.errors;
	const details = Array.isArray(errors)
		? (errors as IDataObject[])
				.map((e) => {
					const source = e.source as IDataObject | undefined;
					const where = source?.pointer ?? source?.parameter;
					return [e.detail ?? e.title, where ? `(${where as string})` : '']
						.filter(Boolean)
						.join(' ');
				})
				.filter(Boolean)
				.join('; ')
		: '';
	if (status === 401) {
		return {
			message: 'Polarion did not accept the personal access token',
			description:
				'Check the token in the credential. It can be expired or revoked, or the server does not allow tokens (com.siemens.polarion.security.restApiToken.enabled=true).',
		};
	}
	if (status === 403) {
		return {
			message: details || 'The user of the token may not do this in Polarion',
			description: 'Check the permissions of the token user in this project.',
		};
	}
	if (status === 404) {
		return {
			message: details || 'Polarion found nothing at this address',
			description:
				'Check the project, space, document and work item IDs. IDs are case-sensitive. If every request fails like this, check the Polarion URL and that the REST API is enabled.',
		};
	}
	if (status === 400 && details === 'Bad Request') {
		// Polarion answers like this, without detail, when the Host header is not one of its own names
		return {
			message: 'Polarion rejected the request without a reason',
			description:
				'If every request fails like this, Polarion does not accept the host name in the Polarion URL. Use the address in base.url of polarion.properties, or ask the administrator to add the host name to TomcatService.request.safeListedHosts.',
		};
	}
	return {
		message: details || `Polarion answered with HTTP ${status}`,
		description:
			status >= 500
				? 'Polarion could not handle the request. Look in the Polarion server log for the time of the run.'
				: 'Check the values of the node. Project-specific required fields and allowed values come from the Polarion project configuration.',
	};
}

const RETRY_STATUS = [429, 502, 503, 504];
const RETRY_DELAYS_MS = [1000, 3000];

/**
 * One request to the REST API. GET and PATCH are retried twice on 429, 502, 503, 504 and network failures:
 * they give the same result when sent again. POST and DELETE are never retried, because the server may have done
 * the work before the connection dropped.
 */
export async function polarionRequest(
	this: Context,
	method: IHttpRequestMethods,
	path: string,
	options: { qs?: IDataObject; body?: IDataObject } = {},
): Promise<IDataObject> {
	const credentials = await this.getCredentials('polarionApi');
	const request: IHttpRequestOptions = {
		method,
		url: `${restBaseUrl(credentials.url)}${path}`,
		qs: options.qs,
		body: options.body,
		headers: { Accept: 'application/json' },
		json: true,
		returnFullResponse: true,
		ignoreHttpStatusErrors: true,
		skipSslCertificateValidation: credentials.ignoreSslIssues === true,
	};
	const retries = method === 'GET' || method === 'PATCH' ? RETRY_DELAYS_MS : [];
	for (let attempt = 0; ; attempt++) {
		let response: { statusCode: number; body: unknown };
		try {
			response = await this.helpers.httpRequestWithAuthentication.call(
				this,
				'polarionApi',
				request,
			);
		} catch (cause) {
			if (attempt < retries.length) {
				await sleep(retries[attempt]);
				continue;
			}
			throw new NodeApiError(this.getNode(), cause as JsonObject, {
				message: 'Polarion could not be reached',
				description: `${(cause as Error).message}. Check the Polarion URL, the network path from n8n to Polarion and the TLS certificate.`,
			});
		}
		const { statusCode, body } = response;
		if (RETRY_STATUS.includes(statusCode) && attempt < retries.length) {
			await sleep(retries[attempt]);
			continue;
		}
		const isPage = typeof body === 'string' && body.trim() !== '';
		if (statusCode >= 200 && statusCode < 300 && !isPage) {
			return body && typeof body === 'object' ? (body as IDataObject) : {};
		}
		const { message, description } = describeFailure(statusCode, body);
		throw new NodeApiError(
			this.getNode(),
			(body && typeof body === 'object' ? body : { body: String(body) }) as JsonObject,
			{ message, description, httpCode: String(statusCode) },
		);
	}
}

/** All entries of a list, or up to `limit` */
export async function polarionList(
	this: Context,
	path: string,
	qs: IDataObject,
	limit: number,
	isLast?: (page: IDataObject[]) => boolean,
): Promise<IDataObject[]> {
	return await paginate(
		async (pageNumber, pageSize) =>
			await polarionRequest.call(this, 'GET', path, {
				qs: { ...qs, 'page[size]': pageSize, 'page[number]': pageNumber },
			}),
		limit,
		isLast,
	);
}

/** A JSON parameter as object; a string from an expression is parsed */
function jsonObject(value: unknown, name: string): IDataObject {
	const parsed = typeof value === 'string' ? (value.trim() ? JSON.parse(value) : {}) : value;
	if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
		throw new Error(`${name} must be a JSON object`);
	}
	return parsed as IDataObject;
}

/** Attributes and relationships of a work item from the fields of Create or Update */
export function workItemBody(fields: IDataObject): {
	attributes: IDataObject;
	relationships: IDataObject;
} {
	const attributes: IDataObject = {};
	for (const key of ['type', 'title', 'status', 'priority', 'severity']) {
		if (fields[key] !== undefined && fields[key] !== '') attributes[key] = fields[key];
	}
	if (fields.description !== undefined) {
		attributes.description = {
			type: (fields.descriptionFormat as string) || 'text/html',
			value: fields.description,
		};
	}
	const relationships: IDataObject = {};
	if (fields.assignees !== undefined) {
		relationships.assignee = {
			data: String(fields.assignees)
				.split(',')
				.map((id) => id.trim())
				.filter(Boolean)
				.map((id) => ({ type: 'users', id })),
		};
	}
	const custom = jsonObject(fields.attributesJson ?? {}, 'Custom Attributes (JSON)');
	const customRelationships = jsonObject(fields.relationshipsJson ?? {}, 'Relationships (JSON)');
	for (const [extra, own] of [
		[custom, attributes],
		[customRelationships, relationships],
	]) {
		const twice = Object.keys(extra).filter((key) => key in own);
		if (twice.length) {
			throw new Error(
				`Set ${twice.join(', ')} either in its own field or in the JSON, not in both`,
			);
		}
		Object.assign(own, extra);
	}
	return { attributes, relationships };
}
