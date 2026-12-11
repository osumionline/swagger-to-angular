import '@angular/compiler';

import { HttpClient, HttpParams, HttpResponse } from '@angular/common/http';

import type { HttpBackend, HttpEvent, HttpRequest } from '@angular/common/http';

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';

import type { Observable } from 'rxjs';
import { lastValueFrom, of } from 'rxjs';

import ts from 'typescript';
import { describe, expect, it } from 'vitest';

import generate from '../src/generator.js';
import generateInterfaces from '../src/generator/interfaces.js';
import generateMethods from '../src/generator/methods.js';

import type { SwaggerDoc } from '../src/generator/types.js';

/**
 * Available methods on the runtime test service.
 */
interface RuntimeAuditService {
  getRecord(...args: unknown[]): Observable<unknown>;
  createRecord(...args: unknown[]): Observable<unknown>;
  getDecimalRecord(...args: unknown[]): Observable<unknown>;
}

/**
 * Loads the OpenAPI 3.0.3 transport compatibility fixture.
 *
 * @returns Parsed OpenAPI document.
 */
function loadAuditFixture(): SwaggerDoc {
  const filePath: string = path.join(
    process.cwd(),
    'test',
    'fixtures',
    'void-transport-compatibility.json',
  );

  const content: string = fs.readFileSync(filePath, 'utf-8');

  return JSON.parse(content) as SwaggerDoc;
}

/**
 * Generates the HTTP methods for the audit document.
 *
 * The preserveHttpErrors option prevents unrelated
 * error handling from affecting runtime tests.
 *
 * @param swagger OpenAPI document.
 * @returns Generated TypeScript method declarations.
 */
function getAuditMethods(swagger: SwaggerDoc): string {
  return generateMethods(
    swagger.paths ?? {},
    'basePathAuditApi',
    swagger.components?.schemas ?? {},
    swagger.components?.parameters ?? {},
    swagger.components?.pathItems ?? {},
    swagger.components?.responses ?? {},
    swagger.components?.requestBodies ?? {},
    { preserveHttpErrors: true },
  );
}

/**
 * Executes one generated method using Angular HttpClient.
 *
 * A controlled HttpBackend captures the request and
 * returns a successful HTTP response without network IO.
 *
 * @param method Generated method to execute.
 * @param args Arguments passed to the generated method.
 * @returns HTTP request captured by the backend.
 */
async function executeGeneratedOperation(
  method: keyof RuntimeAuditService,
  args: unknown[],
): Promise<HttpRequest<unknown>> {
  const swagger: SwaggerDoc = loadAuditFixture();

  const methods: string = getAuditMethods(swagger);

  const requests: HttpRequest<unknown>[] = [];

  const backend: HttpBackend = {
    handle(request: HttpRequest<unknown>): Observable<HttpEvent<unknown>> {
      requests.push(request);

      return of(
        new HttpResponse<unknown>({
          status: request.method === 'POST' ? 201 : 200,
          body: {
            largeId: '9007199254740993',
            amount: '87.250000',
            occurredAt: '2026-12-11T09:10:11.123Z',
          },
        }),
      );
    },
  };

  const client: HttpClient = new HttpClient(backend);

  const source: string = `
class GeneratedAuditService {
  http = client;
  basePathAuditApi = 'https://example.com/api/v1';

${methods}
}

GeneratedAuditService;
`;

  const compiled: string = ts.transpileModule(source, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.None,
    },
  }).outputText;

  const ServiceConstructor = vm.runInNewContext(compiled, {
    client,
    HttpParams,
  }) as new () => RuntimeAuditService;

  const service: RuntimeAuditService = new ServiceConstructor();

  await lastValueFrom(service[method](...args));

  const request: HttpRequest<unknown> | undefined = requests[0];

  if (request === undefined) {
    throw new Error('The generated method did not perform an HTTP request.');
  }

  return request;
}

describe('STA-V03 - HTTP transport compatibility', (): void => {
  const swagger: SwaggerDoc = loadAuditFixture();

  const methods: string = getAuditMethods(swagger);

  it('preserves string types for BIGINT, DECIMAL and date-time', (): void => {
    const declarations: string = generateInterfaces(
      swagger.components?.schemas ?? {},
    );

    expect(declarations).toContain('export interface RecordInput {');

    expect(declarations).toContain('largeId: string;');
    expect(declarations).toContain('amount: string;');
    expect(declarations).toContain('occurredAt: string;');

    expect(declarations).not.toContain('occurredAt: Date;');

    expect(declarations).not.toContain('largeId: number;');
  });

  it('keeps camelCase operationIds and typed responses', (): void => {
    expect(methods).toContain(
      'getRecord(recordId: string, at?: string, noteNullable?: string | null): Observable<RecordResult>',
    );

    expect(methods).toContain(
      'getDecimalRecord(amount: string, bigintCursor?: string): Observable<RecordResult>',
    );

    expect(methods).toMatch(
      /createRecord\(recordId: string, [A-Za-z0-9_$]+: string, payload: RecordInput, amount\?: string\): Observable<RecordResult>/,
    );

    expect(methods).not.toContain('Observable<any>');
  });

  it('generates the required referenced idempotency header', (): void => {
    expect(methods).toContain("headers['Idempotency-Key']");

    expect(methods).not.toContain('randomUUID');

    expect(methods).not.toContain('crypto.randomUUID');
  });

  it('accepts security schemes and extensions without generating authentication', (): void => {
    expect(methods).toContain('getRecord(');
    expect(methods).toContain('createRecord(');

    expect(methods).not.toContain("headers['Authorization']");
  });

  it('preserves BIGINT and DECIMAL in path and query', async (): Promise<void> => {
    const request: HttpRequest<unknown> = await executeGeneratedOperation(
      'getDecimalRecord',
      ['87.250000', '9007199254740993'],
    );

    expect(request.method).toBe('GET');

    expect(request.url).toBe('https://example.com/api/v1/decimal/87.250000');

    expect(request.params.get('bigintCursor')).toBe('9007199254740993');
  });

  it('preserves header, JSON values and decimal query on POST', async (): Promise<void> => {
    const payload = {
      largeId: '9007199254740993',
      amount: '87.250000',
      occurredAt: '2026-12-11T09:10:11.123Z',
    };

    const request: HttpRequest<unknown> = await executeGeneratedOperation(
      'createRecord',
      [
        payload.largeId,
        '123e4567-e89b-42d3-a456-426614174000',
        payload,
        '87.250000',
      ],
    );

    expect(request.method).toBe('POST');

    expect(request.url).toBe(
      'https://example.com/api/v1/records/9007199254740993',
    );

    expect(request.headers.get('Idempotency-Key')).toBe(
      '123e4567-e89b-42d3-a456-426614174000',
    );

    expect(request.params.get('amount')).toBe('87.250000');

    expect(request.serializeBody()).toBe(JSON.stringify(payload));

    expect(request.headers.get('Content-Type')).toBe('application/json');
  });

  it('omits optional query parameters when undefined', async (): Promise<void> => {
    const request: HttpRequest<unknown> = await executeGeneratedOperation(
      'getRecord',
      ['9007199254740993'],
    );

    expect(request.params.has('at')).toBe(false);

    expect(request.params.has('noteNullable')).toBe(false);

    expect(request.params.toString()).toBe('');
  });

  it('preserves date-time query strings without converting them', async (): Promise<void> => {
    const timestamp: string = '2026-12-11T09:10:11.123Z';

    const request: HttpRequest<unknown> = await executeGeneratedOperation(
      'getRecord',
      ['9007199254740993', timestamp],
    );

    expect(request.params.get('at')).toBe(timestamp);
  });

  it('documents the existing nullable scalar query behavior', async (): Promise<void> => {
    const request: HttpRequest<unknown> = await executeGeneratedOperation(
      'getRecord',
      ['9007199254740993', undefined, null],
    );

    /*
     * Existing behavior: an optional scalar query
     * parameter omits undefined, but serializes null
     * through String(null).
     *
     * This is intentionally a compatibility test,
     * not a new null serialization policy.
     */
    expect(request.params.has('at')).toBe(false);

    expect(request.params.get('noteNullable')).toBe('null');
  });

  it('generates identical bytes from identical input and options', (): void => {
    const directory: string = fs.mkdtempSync(
      path.join(os.tmpdir(), 'swagger-sta-v03-'),
    );

    try {
      const options = {
        name: 'audit-api',
        preserveHttpErrors: true,
      };

      generate(swagger, directory, options);

      const filePath: string = path.join(
        directory,
        'audit-api',
        'audit-api.service.ts',
      );

      const first: Buffer = fs.readFileSync(filePath);

      generate(swagger, directory, options);

      const second: Buffer = fs.readFileSync(filePath);

      expect(second).toEqual(first);

      const generatedContent: string = second.toString('utf-8');

      expect(generatedContent).toContain('export class AuditApiService');

      expect(generatedContent).toContain('environment.basePathAuditApi');

      expect(generatedContent).not.toContain('catchError');
    } finally {
      fs.rmSync(directory, {
        recursive: true,
        force: true,
      });
    }
  });
});
