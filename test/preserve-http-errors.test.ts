import '@angular/compiler';

import {
  HttpClient,
  HttpErrorResponse,
  HttpHeaders,
  HttpResponse,
} from '@angular/common/http';

import type { HttpBackend, HttpEvent } from '@angular/common/http';

import vm from 'node:vm';
import type { Observable } from 'rxjs';
import { lastValueFrom, of, throwError } from 'rxjs';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

import generateMethods from '../src/generator/methods.js';
import buildFullFile from '../src/generator/template.js';

import type {
  GeneratorOptions,
  ServiceInfo,
  SwaggerPaths,
} from '../src/generator/types.js';

/**
 * Provides a minimal OpenAPI operation for runtime tests.
 *
 * @returns OpenAPI paths containing a typed GET operation.
 */
function getPaths(): SwaggerPaths {
  return {
    '/v1/resource': {
      get: {
        operationId: 'getResource',
        responses: {
          '200': {
            content: {
              'application/json': {
                schema: { type: 'boolean' },
              },
            },
          },
        },
      },
    },
  };
}

/**
 * Generates the service methods using the supplied options.
 *
 * @param options Generator settings.
 * @returns Generated TypeScript method declarations.
 */
function getMethods(options: GeneratorOptions = {}): string {
  return generateMethods(
    getPaths(),
    'basePathApi',
    {},
    {},
    {},
    {},
    {},
    options,
  );
}

/**
 * Executes the generated method through a real Angular
 * HttpClient instance with a controlled HTTP backend.
 *
 * @param events Observable returned by the HTTP backend.
 * @returns Observable returned by the generated service.
 */
function executePreservedRequest(
  events: Observable<HttpEvent<unknown>>,
): Observable<unknown> {
  const backend: HttpBackend = {
    handle(): Observable<HttpEvent<unknown>> {
      return events;
    },
  };

  const client: HttpClient = new HttpClient(backend);

  const source: string = `
class GeneratedService {
  http = client;
  basePathApi = 'https://example.com/api';

${getMethods({ preserveHttpErrors: true })}
}

GeneratedService;
`;

  const compiled: string = ts.transpileModule(source, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.None,
    },
  }).outputText;

  const ServiceConstructor = vm.runInNewContext(compiled, {
    client,
  }) as new () => {
    getResource(): Observable<unknown>;
  };

  const service = new ServiceConstructor();

  return service.getResource();
}

describe('Preserve original HTTP errors', (): void => {
  const serviceInfo: ServiceInfo = {
    fileName: 'api.service.ts',
    className: 'ApiService',
    basePathName: 'basePathApi',
    serverUrl: 'https://example.com/api',
  };

  it('keeps the existing output by default', (): void => {
    const defaultMethods: string = getMethods();

    const explicitFalseMethods: string = getMethods({
      preserveHttpErrors: false,
    });

    expect(explicitFalseMethods).toBe(defaultMethods);

    expect(defaultMethods).toContain('.pipe(catchError(this.handleError))');

    const defaultFile: string = buildFullFile(serviceInfo, '', defaultMethods);

    const explicitFalseFile: string = buildFullFile(
      serviceInfo,
      '',
      explicitFalseMethods,
      { preserveHttpErrors: false },
    );

    expect(explicitFalseFile).toBe(defaultFile);

    expect(defaultFile).toContain(
      'private handleError(error: HttpErrorResponse)',
    );

    expect(defaultFile).toContain(
      'return throwError((): Error => new Error(errorMessage));',
    );
  });

  it('omits error transformation and unused imports', (): void => {
    const methods: string = getMethods({
      preserveHttpErrors: true,
    });

    const content: string = buildFullFile(serviceInfo, '', methods, {
      preserveHttpErrors: true,
    });

    expect(content).toContain('getResource(): Observable<boolean>');

    expect(content).toContain(
      '.get<boolean>(`${this.basePathApi}/v1/resource`, {})',
    );

    expect(content).not.toContain('catchError');
    expect(content).not.toContain('throwError');
    expect(content).not.toContain('HttpErrorResponse');
    expect(content).not.toContain('private handleError(');

    expect(content).toContain("import { Observable } from 'rxjs';");
  });

  it.each([
    {
      status: 409,
      body: {
        error: {
          code: 'INSUFFICIENT_CREDITS',
          message: 'Insufficient available credits.',
          details: {
            required: '50000',
            available: '37000',
          },
        },
        meta: {
          requestId: 'request-123',
        },
      },
    },
    {
      status: 422,
      body: {
        error: {
          code: 'VALIDATION_FAILED',
          details: {
            field: 'name',
          },
        },
      },
    },
    {
      status: 429,
      body: {
        error: {
          code: 'RATE_LIMITED',
        },
      },
    },
    {
      status: 503,
      body: '<html>Service unavailable</html>',
    },
    {
      status: 0,
      body: 'Network failure',
    },
  ])(
    'preserves the original HTTP error with status $status',
    async ({ status, body }): Promise<void> => {
      const headers = new HttpHeaders({
        'Retry-After': '60',
      });

      const error = new HttpErrorResponse({
        status,
        statusText: status === 0 ? 'Unknown Error' : 'HTTP Error',
        url: 'https://example.com/api/v1/resource',
        headers,
        error: body,
      });

      const observable: Observable<unknown> = executePreservedRequest(
        throwError(() => error),
      );

      await expect(lastValueFrom(observable)).rejects.toBe(error);

      expect(error.status).toBe(status);
      expect(error.error).toBe(body);
      expect(error.headers.get('Retry-After')).toBe('60');
    },
  );

  it('preserves unexpected non-HTTP errors', async (): Promise<void> => {
    const unexpected: TypeError = new TypeError('Unexpected interceptor error');

    const observable: Observable<unknown> = executePreservedRequest(
      throwError(() => unexpected),
    );

    await expect(lastValueFrom(observable)).rejects.toBe(unexpected);
  });

  it.each([
    { status: 200, body: true },
    { status: 201, body: false },
    { status: 204, body: null },
  ])(
    'preserves successful HTTP $status responses',
    async ({ status, body }): Promise<void> => {
      const response = new HttpResponse<unknown>({
        status,
        body,
      });

      const observable: Observable<unknown> = executePreservedRequest(
        of(response),
      );

      const result: unknown = await lastValueFrom(observable);

      expect(result).toBe(body);
    },
  );
});
