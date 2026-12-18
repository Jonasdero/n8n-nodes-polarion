import type {
	IDataObject,
	IExecuteFunctions,
	IHttpRequestMethods,
	IHttpRequestOptions,
	ILoadOptionsFunctions,
	INodePropertyOptions,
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

/** REST path of a document */
export const documentPath = (projectId: string, spaceId: string, documentName: string) =>
	`/projects/${seg(projectId)}/spaces/${seg(spaceId)}/documents/${seg(documentName)}`;

/** The last segment of a full ID such as `project/space/document/heading_WI-1`, or the input itself */
export const lastSegment = (value: unknown) =>
	String(value ?? '')
		.trim()
		.split('/')
		.pop() ?? '';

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

/** The character of a numeric entity; an entity beyond Unicode stays as it is */
const character = (code: number, entity: string) =>
	code <= 0x10ffff ? String.fromCodePoint(code) : entity;

/** Plain text of an HTML text: tags out, line breaks for blocks, the common entities decoded */
export function htmlToText(html: string): string {
	return (
		html
			// A link to a work item is an empty element with the ID in data-item-id
			.replace(/<[^>]*\bdata-item-id="([^"]*)"[^>]*>/gi, ' $1 ')
			.replace(/<\/t[dh]>/gi, ' ')
			.replace(/<br\s*\/?>|<\/(p|div|li|h[1-6]|tr)>/gi, '\n')
			.replace(/<[^>]*>/g, '')
			.replace(/&nbsp;/g, ' ')
			.replace(/&lt;/g, '<')
			.replace(/&gt;/g, '>')
			.replace(/&quot;/g, '"')
			.replace(/&#(\d+);/g, (entity, code: string) => character(Number(code), entity))
			.replace(/&#x([0-9a-f]+);/gi, (entity, code: string) => character(parseInt(code, 16), entity))
			.replace(/&amp;/g, '&')
			.replace(/[ \t]+/g, ' ')
			.replace(/ ?\n ?/g, '\n')
			.replace(/\n{3,}/g, '\n\n')
			.trim()
	);
}

/** A simplified resource with each rich text (`{type: 'text/html', value}`) as plain string */
export function withPlainText(resource: IDataObject): IDataObject {
	const result: IDataObject = {};
	for (const [key, value] of Object.entries(resource)) {
		const text = value as IDataObject | null;
		const rich =
			text && typeof text === 'object' && typeof text.value === 'string'
				? String(text.type ?? '')
				: '';
		// The content of a document part is an HTML string, not a text object
		if (key === 'content' && typeof value === 'string') {
			result[key] = htmlToText(value);
			continue;
		}
		result[key] = rich.startsWith('text/')
			? rich === 'text/html'
				? htmlToText(text!.value as string)
				: text!.value
			: value;
	}
	return result;
}

export const luceneTerm = (word: string) => word.replace(/[+\-&|!(){}[\]^"~*?:\\/]/g, '\\$&');

/** Polarion query for exactly this work item ID, as typed or in upper case */
export const workItemIdQuery = (word: string) =>
	[...new Set([word, word.toUpperCase()])].map((w) => `id:${luceneTerm(w)}`).join(' OR ');

/** Polarion query that finds items whose ID or title (plans: name) starts with each word of the filter */
export function workItemSearchQuery(filter: string, textField = 'title'): string {
	return filter
		.trim()
		.split(/\s+/)
		.filter(Boolean)
		.map((word) => {
			// IDs are case-sensitive and usually upper case; titles are not case-sensitive
			const ids = [...new Set([word, word.toUpperCase()])].map((w) => `id:${luceneTerm(w)}*`);
			return `(${[...ids, `${textField}:${luceneTerm(word)}*`].join(' OR ')})`;
		})
		.join(' AND ');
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
	options: {
		qs?: IDataObject;
		body?: IDataObject;
		/** A body that is not JSON, such as multipart/form-data or a file */
		raw?: { body: Buffer; contentType: string };
		/** Read the response as file: the result is `{ content, contentType, fileName }` */
		binary?: boolean;
		/** First Polarion version with this endpoint, named in the message when Polarion does not know the address */
		since?: string;
		/** False for a request that must not run twice, such as a PATCH with a workflow action */
		retry?: boolean;
	} = {},
): Promise<IDataObject> {
	const credentials = await this.getCredentials('polarionApi');
	const { raw, binary } = options;
	const request: IHttpRequestOptions = {
		method,
		url: `${restBaseUrl(credentials.url)}${path}`,
		qs: options.qs,
		body: raw ? raw.body : options.body,
		headers: raw
			? { Accept: 'application/json', 'Content-Type': raw.contentType }
			: { Accept: binary ? '*/*' : 'application/json' },
		json: !raw && !binary,
		...(binary ? { encoding: 'arraybuffer' as const } : {}),
		returnFullResponse: true,
		ignoreHttpStatusErrors: true,
		skipSslCertificateValidation: credentials.ignoreSslIssues === true,
	};
	const retries =
		options.retry !== false && (method === 'GET' || method === 'PATCH') ? RETRY_DELAYS_MS : [];
	for (let attempt = 0; ; attempt++) {
		let response: { statusCode: number; body: unknown; headers?: IDataObject };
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
		const { statusCode } = response;
		// Without `json`, the response comes as text
		if (binary && statusCode >= 200 && statusCode < 300) {
			const headers = response.headers ?? {};
			return {
				content: Buffer.from(response.body as ArrayBuffer),
				contentType: String(headers['content-type'] ?? 'application/octet-stream'),
				fileName: fileNameOf(String(headers['content-disposition'] ?? '')),
			};
		}
		const body = raw || binary ? parseJson(response.body) : response.body;
		if (RETRY_STATUS.includes(statusCode) && attempt < retries.length) {
			await sleep(retries[attempt]);
			continue;
		}
		const isPage = typeof body === 'string' && body.trim() !== '';
		if (statusCode >= 200 && statusCode < 300 && !isPage) {
			return body && typeof body === 'object' ? (body as IDataObject) : {};
		}
		const { message, description } = describeFailure(statusCode, body);
		const failure = (
			body && typeof body === 'object' ? body : { body: String(body) }
		) as JsonObject;
		const old =
			options.since && isUnknownAddress(statusCode, failure)
				? ` This operation needs Polarion ${options.since} or later.`
				: '';
		throw new NodeApiError(this.getNode(), failure, {
			message,
			description: description + old,
			httpCode: String(statusCode),
		});
	}
}

/**
 * Whether Polarion does not know the address, as in an older version: 404 or 405 without a detail.
 * A wrong ID also gives 404, but Polarion then names what it did not find.
 */
function isUnknownAddress(statusCode: number, body: JsonObject): boolean {
	if (statusCode !== 404 && statusCode !== 405) return false;
	// A web page instead of a JSON:API error comes from a wrong URL or a proxy, not from Polarion
	if (!Array.isArray(body.errors)) return false;
	return !(body.errors[0] as JsonObject | undefined)?.detail;
}

/** The file name of a Content-Disposition header: `filename*` (RFC 5987) first, then `filename` */
export function fileNameOf(disposition: string): string {
	const encoded = /(?:^|;)\s*filename\*\s*=\s*(?:[\w-]+'[^']*')?([^;]+)/i.exec(disposition);
	if (encoded) {
		try {
			return decodeURIComponent(encoded[1].trim().replace(/^"|"$/g, ''));
		} catch {
			// A malformed escape such as a bare %: fall back to the plain name
		}
	}
	const plain = /(?:^|;)\s*filename\s*=\s*(?:"((?:[^"\\]|\\.)*)"|([^;]+))/i.exec(disposition);
	if (!plain) return '';
	return plain[1] !== undefined ? plain[1].replace(/\\(.)/g, '$1') : plain[2].trim();
}

/** {@link isUnknownAddress} for a request that failed */
export const unknownAddress = (error: unknown) =>
	error instanceof NodeApiError &&
	isUnknownAddress(Number(error.httpCode), (error.errorResponse ?? {}) as JsonObject);

function parseJson(body: unknown): unknown {
	if (body instanceof ArrayBuffer) body = Buffer.from(body);
	if (typeof body !== 'string' && !Buffer.isBuffer(body)) return body;
	const text = body.toString();
	try {
		return JSON.parse(text);
	} catch {
		return text;
	}
}

/** A multipart/form-data body from text fields and one file */
export function multipartBody(
	fields: Record<string, string>,
	file: { field: string; name: string; type: string; data: Buffer },
): { body: Buffer; contentType: string } {
	const boundary = `n8n-polarion-${Date.now().toString(16)}${Math.random().toString(16).slice(2)}`;
	// Quotes and line breaks would end the header; Polarion only needs the extension
	const quote = (text: string) => text.replace(/["\r\n\\]/g, '_');
	const type = file.type.replace(/[\r\n]/g, '');
	const parts: Buffer[] = Object.entries(fields).map(([name, value]) =>
		Buffer.from(
			`--${boundary}\r\nContent-Disposition: form-data; name="${quote(name)}"\r\n\r\n${value}\r\n`,
		),
	);
	parts.push(
		Buffer.from(
			`--${boundary}\r\nContent-Disposition: form-data; name="${quote(file.field)}"; filename="${quote(file.name)}"\r\nContent-Type: ${type}\r\n\r\n`,
		),
		file.data,
		Buffer.from(`\r\n--${boundary}--\r\n`),
	);
	return {
		body: Buffer.concat(parts),
		contentType: `multipart/form-data; boundary=${boundary}`,
	};
}

/** Polls a Polarion job until it ends; fails when the job fails or runs longer than `timeoutMs` */
export async function waitForJob(
	this: Context,
	jobId: string,
	timeoutMs = 10 * 60_000,
	intervalMs = 2000,
): Promise<IDataObject> {
	const end = Date.now() + timeoutMs;
	for (;;) {
		const job = (await polarionRequest.call(this, 'GET', `/jobs/${seg(jobId)}`))
			.data as IDataObject;
		const attributes = (job?.attributes ?? {}) as IDataObject;
		const status = (attributes.status ?? {}) as IDataObject;
		if (
			attributes.state === 'FINISHED' ||
			['OK', 'FAILED', 'CANCELLED'].includes(status.type as string)
		) {
			if (status.type === 'OK') return job;
			throw new Error(
				`The Polarion job "${String(attributes.name ?? jobId)}" ended with ${String(status.type ?? attributes.state)}${status.message ? `: ${String(status.message)}` : ''}. Check the result in Polarion before you run the node again.`,
			);
		}
		if (Date.now() >= end) {
			throw new Error(
				`The Polarion job ${jobId} still runs after ${Math.round(timeoutMs / 60_000)} minutes. Polarion can still finish it: check the job and its result in Polarion before you run the node again.`,
			);
		}
		await sleep(intervalMs);
	}
}

/** All entries of a list, or up to `limit` */
export async function polarionList(
	this: Context,
	path: string,
	qs: IDataObject,
	limit: number,
	isLast?: (page: IDataObject[]) => boolean,
	since?: string,
): Promise<IDataObject[]> {
	return await paginate(
		async (pageNumber, pageSize) =>
			await polarionRequest.call(this, 'GET', path, {
				qs: { ...qs, 'page[size]': pageSize, 'page[number]': pageNumber },
				since,
			}),
		limit,
		isLast,
	);
}

/**
 * The values of a Polarion enumeration as dropdown options, for example the work item types
 * (`~/workitem-type/~`) or the statuses of a type (`~/status/requirement`)
 */
export async function enumerationOptions(
	this: ILoadOptionsFunctions,
	projectId: string,
	enumeration: string,
): Promise<INodePropertyOptions[]> {
	if (!projectId) return [];
	const path = enumeration.split('/').map(seg).join('/');
	const body = await polarionRequest.call(
		this,
		'GET',
		`/projects/${seg(projectId)}/enumerations/${path}`,
	);
	const options = ((body.data as IDataObject)?.attributes as IDataObject)?.options;
	return (Array.isArray(options) ? (options as IDataObject[]) : [])
		.filter((o) => !o.hidden)
		.map((o) => ({
			name: (o.name as string) || (o.id as string),
			value: o.id as string,
			description: o.description as string | undefined,
		}));
}

/** A JSON parameter as object; a string from an expression is parsed */
export function jsonObject(value: unknown, name: string): IDataObject {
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
