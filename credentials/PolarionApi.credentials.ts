import type {
	IAuthenticateGeneric,
	Icon,
	ICredentialTestRequest,
	ICredentialType,
	INodeProperties,
} from 'n8n-workflow';

export class PolarionApi implements ICredentialType {
	name = 'polarionApi';

	displayName = 'Polarion API';

	icon: Icon = {
		light: 'file:../nodes/Polarion/polarion.svg',
		dark: 'file:../nodes/Polarion/polarion.dark.svg',
	};

	documentationUrl = 'https://github.com/Jonasdero/n8n-nodes-polarion#credentials';

	properties: INodeProperties[] = [
		{
			displayName: 'Polarion URL',
			name: 'url',
			type: 'string',
			required: true,
			default: '',
			placeholder: 'https://polarion.example.com/polarion',
			description:
				'Address of your Polarion server. With or without /polarion and /rest/v1, for example https://polarion.example.com.',
		},
		{
			displayName: 'Personal Access Token',
			name: 'accessToken',
			type: 'string',
			typeOptions: { password: true },
			required: true,
			default: '',
			description:
				'Token from Polarion → My Account → Personal Access Token. The node can do what the user of the token can do.',
		},
		{
			displayName: 'Ignore SSL Issues (Insecure)',
			name: 'ignoreSslIssues',
			type: 'boolean',
			default: false,
			description:
				'Whether to connect even if the TLS certificate cannot be validated. Prefer to give n8n your internal CA with NODE_EXTRA_CA_CERTS.',
		},
	];

	authenticate: IAuthenticateGeneric = {
		type: 'generic',
		properties: {
			headers: {
				Authorization: '=Bearer {{$credentials.accessToken}}',
			},
		},
	};

	// Same normalization as restBaseUrl() in GenericFunctions.ts
	test: ICredentialTestRequest = {
		request: {
			baseURL:
				'={{$credentials.url.trim().replace(/\\/+$/, "").replace(/(?<!\\/)(\\/polarion)?(\\/rest\\/v1)?$/, "")}}/polarion/rest/v1',
			url: '/projects',
			qs: { 'page[size]': 1 },
			headers: { Accept: 'application/json' },
			skipSslCertificateValidation: '={{$credentials.ignoreSslIssues}}',
		},
	};
}
