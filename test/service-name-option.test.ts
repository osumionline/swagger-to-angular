import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import generate from '../src/generator.js';
import extractServiceName from '../src/generator/service-info.js';

import type { ServiceInfo, SwaggerDoc } from '../src/generator/types.js';

import { loadFixture } from './_helpers.js';

/**
 * Executes a test with an isolated temporary directory
 * and removes it when the test finishes.
 *
 * @param action Test logic using the temporary directory.
 * @returns Nothing.
 */
function withTemporaryDirectory(action: (directory: string) => void): void {
  const directory: string = fs.mkdtempSync(
    path.join(os.tmpdir(), 'swagger-service-name-'),
  );

  try {
    action(directory);
  } finally {
    fs.rmSync(directory, {
      recursive: true,
      force: true,
    });
  }
}

/**
 * Loads the minimal fixture with the shared Void API URL.
 *
 * @returns OpenAPI document configured with the Void API URL.
 */
function getSwagger(): SwaggerDoc {
  const swagger: SwaggerDoc = loadFixture('minimal');

  swagger.servers = [{ url: 'https://apivoid.osumi.es/api/v1' }];

  return swagger;
}

describe('Explicit service name', (): void => {
  it('preserves legacy naming when the option is omitted', (): void => {
    const swagger: SwaggerDoc = getSwagger();

    const expected: ServiceInfo = {
      fileName: 'v1.service.ts',
      className: 'V1Service',
      basePathName: 'basePathV1',
      serverUrl: 'https://apivoid.osumi.es/api/v1',
    };

    expect(extractServiceName(swagger)).toEqual(expected);
    expect(extractServiceName(swagger, {})).toEqual(expected);
  });

  it('generates consistent metadata for game-api', (): void => {
    const result: ServiceInfo = extractServiceName(getSwagger(), {
      name: 'game-api',
    });

    expect(result).toEqual({
      fileName: 'game-api.service.ts',
      className: 'GameApiService',
      basePathName: 'basePathGameApi',
      serverUrl: 'https://apivoid.osumi.es/api/v1',
    });
  });

  it('generates consistent metadata for admin-api', (): void => {
    const result: ServiceInfo = extractServiceName(getSwagger(), {
      name: 'admin-api',
    });

    expect(result).toEqual({
      fileName: 'admin-api.service.ts',
      className: 'AdminApiService',
      basePathName: 'basePathAdminApi',
      serverUrl: 'https://apivoid.osumi.es/api/v1',
    });
  });

  it('does not depend on the server URL for explicit naming', (): void => {
    const first: SwaggerDoc = getSwagger();
    const second: SwaggerDoc = getSwagger();

    second.servers = [{ url: 'https://example.com/another/version' }];

    const firstInfo: ServiceInfo = extractServiceName(first, {
      name: 'game-api',
    });

    const secondInfo: ServiceInfo = extractServiceName(second, {
      name: 'game-api',
    });

    expect(firstInfo.fileName).toBe(secondInfo.fileName);
    expect(firstInfo.className).toBe(secondInfo.className);
    expect(firstInfo.basePathName).toBe(secondInfo.basePathName);

    expect(firstInfo.serverUrl).not.toBe(secondInfo.serverUrl);
  });

  it('supports an explicit name without servers', (): void => {
    const result: ServiceInfo = extractServiceName({}, { name: 'game-api' });

    expect(result).toEqual({
      fileName: 'game-api.service.ts',
      className: 'GameApiService',
      basePathName: 'basePathGameApi',
      serverUrl: '',
    });
  });

  it.each([
    '',
    ' ',
    'Game-api',
    '3game',
    '-game',
    'game-',
    'game--api',
    'game api',
    '../game',
    'game/api',
    'game\\api',
    'game.api',
    'ápi',
  ])(
    'rejects invalid name "%s" without writing files',
    (name: string): void => {
      withTemporaryDirectory((directory: string): void => {
        expect((): void => {
          generate(getSwagger(), directory, { name });
        }).toThrow(/Invalid service name/);

        expect(fs.readdirSync(directory)).toEqual([]);
      });
    },
  );

  it('generates two different services in one directory', (): void => {
    withTemporaryDirectory((directory: string): void => {
      const swagger: SwaggerDoc = getSwagger();

      generate(swagger, directory, {
        name: 'game-api',
        preserveHttpErrors: true,
      });

      generate(swagger, directory, {
        name: 'admin-api',
      });

      const gameFile: string = path.join(
        directory,
        'game-api',
        'game-api.service.ts',
      );

      const adminFile: string = path.join(
        directory,
        'admin-api',
        'admin-api.service.ts',
      );

      expect(fs.existsSync(gameFile)).toBe(true);
      expect(fs.existsSync(adminFile)).toBe(true);

      const gameContent: string = fs.readFileSync(gameFile, 'utf-8');

      const adminContent: string = fs.readFileSync(adminFile, 'utf-8');

      expect(gameContent).toContain('export class GameApiService');

      expect(adminContent).toContain('export class AdminApiService');

      expect(gameContent).toContain('environment.basePathGameApi');

      expect(adminContent).toContain('environment.basePathAdminApi');

      expect(gameContent).toContain('https://apivoid.osumi.es/api/v1');

      expect(adminContent).toContain('https://apivoid.osumi.es/api/v1');

      expect(gameContent).not.toContain('catchError');

      expect(adminContent).toContain('.pipe(catchError(this.handleError))');
    });
  });

  it('avoids collisions with the base path property', (): void => {
    const swagger: SwaggerDoc = getSwagger();

    swagger.paths = {
      '/health': {
        get: {
          operationId: 'basePathGameApi',
          responses: {
            '204': {
              description: 'No content',
            },
          },
        },
      },
    };

    withTemporaryDirectory((directory: string): void => {
      generate(swagger, directory, {
        name: 'game-api',
      });

      const filePath: string = path.join(
        directory,
        'game-api',
        'game-api.service.ts',
      );

      const content: string = fs.readFileSync(filePath, 'utf-8');

      expect(content).toContain('basePathGameApi: string');

      expect(content).toContain('basePathGameApi_get(): Observable<void>');
    });
  });

  it('regenerates deterministically and overwrites the file', (): void => {
    withTemporaryDirectory((directory: string): void => {
      const swagger: SwaggerDoc = getSwagger();

      generate(swagger, directory, {
        name: 'game-api',
        preserveHttpErrors: true,
      });

      const filePath: string = path.join(
        directory,
        'game-api',
        'game-api.service.ts',
      );

      const first: Buffer = fs.readFileSync(filePath);

      fs.writeFileSync(filePath, '// temporary content');

      generate(swagger, directory, {
        name: 'game-api',
        preserveHttpErrors: true,
      });

      const second: Buffer = fs.readFileSync(filePath);

      expect(second).toEqual(first);
    });
  });
});
