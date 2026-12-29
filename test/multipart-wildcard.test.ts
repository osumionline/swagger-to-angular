import fs from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import generateMethods from '../src/generator/methods.js';
import getRequestBodyInfo from '../src/generator/request-body-info.js';
import getResponseInfo from '../src/generator/response-info.js';

import type { SwaggerDoc, SwaggerPaths } from '../src/generator/types.js';

/**
 * Loads the synthetic multipart and wildcard fixture.
 *
 * @returns Generated Angular methods.
 */
function generateFixture(): string {
	const file: string = path.join(
		process.cwd(),
		'test',
		'fixtures',
		'multipart-wildcard.json'
	);

	const swagger: SwaggerDoc = JSON.parse(
		fs.readFileSync(file, 'utf-8')
	) as SwaggerDoc;

	return generateMethods(swagger.paths ?? {}, 'basePathApi');
}

describe('Multipart uploads and wildcard binary downloads', (): void => {
	it('generates a typed multipart upload', (): void => {
		const content: string = generateFixture();

		expect(content).toContain(
			'uploadRelease(payload?: { file: Blob; }): Observable<{ ok?: boolean; }>'
		);

		expect(content).toContain('const formData: FormData | undefined =');

		expect(content).toContain(
			'payload === undefined ? undefined : new FormData();'
		);

		expect(content).toContain('formData.append("file", payload["file"]);');

		expect(content).toContain(
			'.post<{ ok?: boolean; }>(`${this.basePathApi}/v1/releases`, formData, {})'
		);

		expect(content).not.toContain("headers['Content-Type']");
	});

	it('generates an ArrayBuffer download from */*', (): void => {
		const content: string = generateFixture();

		expect(content).toContain(
			'downloadRelease(version: string): Observable<ArrayBuffer>'
		);

		expect(content).toContain("responseType: 'arraybuffer' as const");

		expect(content).toContain('.get(`${this.basePathApi}/v1/releases/');
	});

	it('supports scalar and array multipart fields', (): void => {
		const paths: SwaggerPaths = {
			'/v1/upload': {
				post: {
					operationId: 'uploadFiles',
					requestBody: {
						required: true,
						content: {
							'multipart/form-data': {
								schema: {
									type: 'object',
									required: ['file', 'count'],
									properties: {
										file: {
											type: 'string',
											format: 'binary'
										},
										count: {
											type: 'integer'
										},
										enabled: {
											type: 'boolean'
										},
										tags: {
											type: 'array',
											items: {
												type: 'string'
											}
										},
										attachments: {
											type: 'array',
											items: {
												type: 'string',
												format: 'binary'
											}
										}
									}
								}
							}
						}
					}
				}
			}
		};

		const content: string = generateMethods(paths, 'basePathApi');

		expect(content).toContain(
			'payload: { file: Blob; count: number; enabled?: boolean; tags?: string[]; attachments?: Blob[]; }'
		);

		expect(content).toContain(
			'formData.append("count", String(payload["count"]));'
		);

		expect(content).toContain(
			'formData.append("enabled", String(payload["enabled"]));'
		);

		expect(content).toContain('formData.append("tags", String(value));');

		expect(content).toContain('formData.append("attachments", value);');

		expect(content).not.toContain("headers['Content-Type']");
	});

	it('rejects nested multipart objects', (): void => {
		expect((): void => {
			getRequestBodyInfo(
				{
					content: {
						'multipart/form-data': {
							schema: {
								type: 'object',
								properties: {
									metadata: {
										type: 'object',
										properties: {
											id: {
												type: 'integer'
											}
										}
									}
								}
							}
						}
					}
				},
				'uploadMetadata'
			);
		}).toThrow('Unsupported multipart/form-data schema');
	});

	it('rejects unsupported custom multipart encoding', (): void => {
		expect((): void => {
			getRequestBodyInfo(
				{
					content: {
						'multipart/form-data': {
							schema: {
								type: 'object',
								properties: {
									file: {
										type: 'string',
										format: 'binary'
									}
								}
							},
							encoding: {
								file: {
									contentType: 'image/png'
								}
							}
						}
					}
				},
				'uploadFile'
			);
		}).toThrow('custom encoding is not supported');
	});

	it('rejects wildcard responses without a binary schema', (): void => {
		expect((): void => {
			getResponseInfo({
				responses: {
					'200': {
						content: {
							'*/*': {
								schema: {
									type: 'string'
								}
							}
						}
					}
				}
			});
		}).toThrow('Unsupported wildcard response schema');
	});

	it('preserves JSON priority over multipart', (): void => {
		const result = getRequestBodyInfo(
			{
				content: {
					'multipart/form-data': {
						schema: {
							type: 'object',
							properties: {
								file: {
									type: 'string',
									format: 'binary'
								}
							}
						}
					},
					'application/json': {
						schema: {
							type: 'boolean'
						}
					}
				}
			},
			'sendData'
		);

		expect(result).toEqual({
			payloadType: 'boolean',
			contentType: 'application/json'
		});
	});
});
