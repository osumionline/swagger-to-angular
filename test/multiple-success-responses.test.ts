import fs from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import generateMethods from '../src/generator/methods.js';
import getResponseInfo from '../src/generator/response-info.js';

import type {
  SwaggerDoc,
  SwaggerOperation,
  SwaggerResponseInfo,
  SwaggerResponseOrReference,
} from '../src/generator/types.js';

/**
 * Reads the OpenAPI 3.0.3 fixture used to audit
 * operations with multiple successful responses.
 *
 * @returns Parsed OpenAPI document.
 */
function loadAuditFixture(): SwaggerDoc {
  const filePath: string = path.join(
    process.cwd(),
    'test',
    'fixtures',
    'multiple-success-responses.json',
  );

  const content: string = fs.readFileSync(filePath, 'utf-8');

  return JSON.parse(content) as SwaggerDoc;
}

/**
 * Finds an operation in the audit fixture.
 *
 * @param swagger Parsed OpenAPI document.
 * @param route Operation path.
 * @param method HTTP method.
 * @returns OpenAPI operation.
 * @throws Error if the requested operation does not exist.
 */
function getOperation(
  swagger: SwaggerDoc,
  route: string,
  method: 'get' | 'post' | 'delete',
): SwaggerOperation {
  const operation: SwaggerOperation | undefined =
    swagger.paths?.[route]?.[method];

  if (operation === undefined) {
    throw new Error(
      `Missing audit operation: ${method.toUpperCase()} ${route}`,
    );
  }

  return operation;
}

/**
 * Resolves the current return type for an operation,
 * including local reusable response definitions.
 *
 * @param swagger Parsed OpenAPI document.
 * @param route Operation path.
 * @param method HTTP method.
 * @returns Selected response information.
 */
function getSelectedResponse(
  swagger: SwaggerDoc,
  route: string,
  method: 'get' | 'post' | 'delete',
): SwaggerResponseInfo {
  const definitions: Record<string, SwaggerResponseOrReference> =
    swagger.components?.responses ?? {};

  return getResponseInfo(getOperation(swagger, route, method), definitions);
}

describe('STA-V01 - Multiple success responses audit', (): void => {
  const swagger: SwaggerDoc = loadAuditFixture();

  it('uses the shared schema for equivalent 200 and 201 responses', (): void => {
    const result: SwaggerResponseInfo = getSelectedResponse(
      swagger,
      '/same',
      'post',
    );

    expect(result).toEqual({
      returnType: 'SharedResult',
      isBinary: false,
    });
  });

  it('selects 200 when 200 and 201 use different schemas', (): void => {
    const result: SwaggerResponseInfo = getSelectedResponse(
      swagger,
      '/different',
      'post',
    );

    /*
     * Known limitation: the current generator selects
     * only the lowest explicit success status.
     *
     * The CreatedResult schema of HTTP 201 is not
     * represented in the generated return type.
     */
    expect(result).toEqual({
      returnType: 'SharedResult',
      isBinary: false,
    });

    expect(result.returnType).not.toContain('CreatedResult');
  });

  it('selects the JSON body when 200 and 204 coexist', (): void => {
    const result: SwaggerResponseInfo = getSelectedResponse(
      swagger,
      '/optional-content',
      'get',
    );

    /*
     * Known limitation: the current return type does
     * not express the possible absence of a body
     * when the server responds with HTTP 204.
     */
    expect(result).toEqual({
      returnType: 'SharedResult',
      isBinary: false,
    });
  });

  it('supports a typed 202 response', (): void => {
    expect(getSelectedResponse(swagger, '/accepted', 'post')).toEqual({
      returnType: 'string',
      isBinary: false,
    });
  });

  it('returns void for a single 204 response', (): void => {
    expect(getSelectedResponse(swagger, '/no-content', 'delete')).toEqual({
      returnType: 'void',
      isBinary: false,
    });
  });

  it('resolves a 2XX response range', (): void => {
    expect(getSelectedResponse(swagger, '/wildcard', 'get')).toEqual({
      returnType: 'boolean',
      isBinary: false,
    });
  });

  it('prefers an explicit 200 over a 2XX range', (): void => {
    expect(
      getSelectedResponse(swagger, '/wildcard-and-explicit', 'get'),
    ).toEqual({
      returnType: 'SharedResult',
      isBinary: false,
    });
  });

  it('documents the limitation of incompatible media types', (): void => {
    const result: SwaggerResponseInfo = getSelectedResponse(
      swagger,
      '/mixed',
      'get',
    );

    /*
     * Known limitation: the 200 response is text/plain,
     * while the 201 response is application/pdf.
     *
     * The generator currently selects the first
     * successful status and its associated responseType.
     */
    expect(result).toEqual({
      returnType: 'string',
      isBinary: false,
      isText: true,
    });
  });

  it('generates methods using the currently selected types', (): void => {
    const methods: string = generateMethods(
      swagger.paths ?? {},
      'basePathApi',
      swagger.components?.schemas ?? {},
      {},
      {},
      swagger.components?.responses ?? {},
    );

    expect(methods).toContain('sameSuccessSchema(): Observable<SharedResult>');

    expect(methods).toContain(
      'differentSuccessSchemas(): Observable<SharedResult>',
    );

    expect(methods).toContain('maybeEmpty(): Observable<SharedResult>');

    expect(methods).toContain('acceptedJob(): Observable<string>');

    expect(methods).toContain('removeItem(): Observable<void>');

    expect(methods).toContain('wildcardSuccess(): Observable<boolean>');

    expect(methods).toContain(
      'explicitOverWildcard(): Observable<SharedResult>',
    );

    expect(methods).toContain(
      'mixedSuccessRepresentations(): Observable<string>',
    );

    expect(methods).toContain("responseType: 'text' as const");

    expect(methods).not.toContain(
      'differentSuccessSchemas(): Observable<SharedResult | CreatedResult>',
    );
  });
});
