import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import generate from '../src/generator.js';
import buildFullFile from '../src/generator/template.js';

import type {
  GeneratorOptions,
  ServiceInfo,
  SwaggerDoc,
} from '../src/generator/types.js';

/**
 * Metadata used to test the generated Angular decorators.
 */
const serviceInfo: ServiceInfo = {
  fileName: 'api.service.ts',
  className: 'ApiService',
  basePathName: 'basePathApi',
  serverUrl: 'https://example.com/api',
};

/**
 * Generates a service using the minimal test contract.
 *
 * @param options Generator settings.
 * @returns Generated TypeScript source.
 */
function generateTestService(options: GeneratorOptions): string {
  const swagger: SwaggerDoc = {
    servers: [{ url: 'https://example.com/api' }],
    paths: {
      '/health': {
        get: {
          operationId: 'getHealth',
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
    },
  };

  const directory: string = fs.mkdtempSync(
    path.join(os.tmpdir(), 'swagger-angular21-'),
  );

  try {
    generate(swagger, directory, options);

    const slug: string = options.name ?? 'api';

    return fs.readFileSync(
      path.join(directory, slug, `${slug}.service.ts`),
      'utf-8',
    );
  } finally {
    fs.rmSync(directory, {
      recursive: true,
      force: true,
    });
  }
}

describe('STA-03 - Angular 21 compatibility', (): void => {
  it('preserves Angular 22 output by default', (): void => {
    const original: string = buildFullFile(serviceInfo, '', '');

    const explicitAngular22: string = buildFullFile(serviceInfo, '', '', {
      angular21: false,
    });

    expect(explicitAngular22).toBe(original);

    expect(original).toContain(
      "import { Service, inject } from '@angular/core';",
    );

    expect(original).toContain('@Service()');
    expect(original).not.toContain('@Injectable');
  });

  it('generates the Angular 21 injectable decorator', (): void => {
    const content: string = buildFullFile(serviceInfo, '', '', {
      angular21: true,
    });

    expect(content).toContain(
      "import { Injectable, inject } from '@angular/core';",
    );

    expect(content).toContain("@Injectable({ providedIn: 'root' })");

    expect(content).not.toContain('@Service()');
  });

  it('changes only the decorator and its import', (): void => {
    const angular22: string = buildFullFile(serviceInfo, '', '');

    const angular21: string = buildFullFile(serviceInfo, '', '', {
      angular21: true,
    });

    const expected: string = angular22
      .replace(
        "import { Service, inject } from '@angular/core';",
        "import { Injectable, inject } from '@angular/core';",
      )
      .replace('\n@Service()\n', "\n@Injectable({ providedIn: 'root' })\n");

    expect(angular21).toBe(expected);
  });

  it('works with --name and --preserve-http-errors', (): void => {
    const content: string = generateTestService({
      angular21: true,
      name: 'game-api',
      preserveHttpErrors: true,
    });

    expect(content).toContain('export class GameApiService');

    expect(content).toContain("@Injectable({ providedIn: 'root' })");

    expect(content).toContain('environment.basePathGameApi');

    expect(content).toContain('getHealth(): Observable<boolean>');

    expect(content).not.toContain('catchError');
    expect(content).not.toContain('private handleError(');
  });

  it('keeps the existing error handler in Angular 21 mode', (): void => {
    const content: string = generateTestService({
      angular21: true,
    });

    expect(content).toContain("@Injectable({ providedIn: 'root' })");

    expect(content).toContain('.pipe(catchError(this.handleError))');

    expect(content).toContain('private handleError(error: HttpErrorResponse)');
  });

  it('keeps Angular 22 as the default with all options', (): void => {
    const content: string = generateTestService({
      name: 'admin-api',
      preserveHttpErrors: true,
    });

    expect(content).toContain('@Service()');
    expect(content).not.toContain('@Injectable');

    expect(content).toContain('export class AdminApiService');
  });
});
