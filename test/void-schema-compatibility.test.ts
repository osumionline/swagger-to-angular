import fs from 'node:fs';
import path from 'node:path';

import ts from 'typescript';
import { describe, expect, it } from 'vitest';

import generateInterfaces from '../src/generator/interfaces.js';
import { mapSwaggerSchemaToTs } from '../src/generator/schema-mapper.js';

import type { SwaggerDoc, SwaggerSchema } from '../src/generator/types.js';

/**
 * Loads the OpenAPI 3.0.3 schema compatibility fixture.
 *
 * @returns Parsed OpenAPI document.
 */
function loadAuditFixture(): SwaggerDoc {
  const filePath: string = path.join(
    process.cwd(),
    'test',
    'fixtures',
    'void-schema-compatibility.json',
  );

  const content: string = fs.readFileSync(filePath, 'utf-8');

  return JSON.parse(content) as SwaggerDoc;
}

/**
 * Resolves a named schema from the audit fixture.
 *
 * @param swagger Parsed OpenAPI document.
 * @param name Name of the schema.
 * @returns Requested OpenAPI schema.
 * @throws Error if the schema does not exist.
 */
function getSchema(swagger: SwaggerDoc, name: string): SwaggerSchema {
  const schema: SwaggerSchema | undefined = swagger.components?.schemas?.[name];

  if (schema === undefined) {
    throw new Error(`Missing audit schema: ${name}`);
  }

  return schema;
}

/**
 * Compiles generated declarations together with a
 * TypeScript consumer, using strict type checking.
 *
 * Temporary files are created inside the project so
 * TypeScript can resolve installed dependencies.
 *
 * @param declarations Generated TypeScript declarations.
 * @param consumer TypeScript code consuming the declarations.
 * @returns Compilation errors, if any.
 */
function compileConsumer(declarations: string, consumer: string): string[] {
  const directory: string = fs.mkdtempSync(
    path.join(process.cwd(), '.schema-audit-'),
  );

  try {
    const declarationsFile: string = path.join(directory, 'generated.ts');

    const consumerFile: string = path.join(directory, 'consumer.ts');

    fs.writeFileSync(declarationsFile, declarations, 'utf-8');

    fs.writeFileSync(consumerFile, consumer, 'utf-8');

    const compilerOptions: ts.CompilerOptions = {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.NodeNext,
      moduleResolution: ts.ModuleResolutionKind.NodeNext,
      strict: true,
      exactOptionalPropertyTypes: true,
      skipLibCheck: true,
      noEmit: true,
    };

    const program: ts.Program = ts.createProgram(
      [declarationsFile, consumerFile],
      compilerOptions,
    );

    const diagnostics: readonly ts.Diagnostic[] =
      ts.getPreEmitDiagnostics(program);

    return diagnostics
      .filter((diagnostic: ts.Diagnostic): boolean => {
        return diagnostic.category === ts.DiagnosticCategory.Error;
      })
      .map((diagnostic: ts.Diagnostic): string => {
        const message: string = ts.flattenDiagnosticMessageText(
          diagnostic.messageText,
          '\n',
        );

        if (diagnostic.file === undefined || diagnostic.start === undefined) {
          return `TS${diagnostic.code}: ${message}`;
        }

        const location: ts.LineAndCharacter =
          diagnostic.file.getLineAndCharacterOfPosition(diagnostic.start);

        return (
          `${path.basename(diagnostic.file.fileName)}:` +
          `${location.line + 1}:` +
          `${location.character + 1} ` +
          `TS${diagnostic.code}: ${message}`
        );
      });
  } finally {
    fs.rmSync(directory, {
      recursive: true,
      force: true,
    });
  }
}

describe('STA-V02 - OpenAPI schema compatibility', (): void => {
  const swagger: SwaggerDoc = loadAuditFixture();

  const declarations: string = generateInterfaces(
    swagger.components?.schemas ?? {},
  );

  it('generates discriminated unions from referenced schemas', (): void => {
    expect(declarations).toContain(
      'export type KnownNode = DetectedNode | ChartedNode;',
    );

    expect(declarations).toContain('knowledgeLevel: "detected";');

    expect(declarations).toContain('knowledgeLevel: "charted";');

    expect(declarations).toContain(
      'export type KnownNodeArray = (DetectedNode | ChartedNode)[];',
    );
  });

  it('preserves intersections and composition precedence', (): void => {
    expect(declarations).toContain(
      'export type EnrichedNode = BaseNode & { name: string; };',
    );

    expect(declarations).toContain(
      'export type TaggedKnownNode = ' +
        '(DetectedNode | ChartedNode) & { source: string; };',
    );
  });

  it('preserves required, optional and nullable properties', (): void => {
    expect(declarations).toContain('export interface Optionality {');

    expect(declarations).toContain('requiredText: string;');

    expect(declarations).toContain('requiredNullable: string | null;');

    expect(declarations).toContain('optionalText?: string;');

    expect(declarations).toContain('optionalNullable?: string | null;');
  });

  it('supports nullable string enums declared in OpenAPI 3.0', (): void => {
    const type: string = mapSwaggerSchemaToTs(
      getSchema(swagger, 'NullableStatus'),
    );

    expect(type).toContain('"active"');
    expect(type).toContain('"inactive"');
    expect(type).toContain('null');

    /*
     * The current mapper may emit a redundant null
     * when the enum contains null and nullable is true.
     *
     * This does not change the meaning of the union.
     */
  });

  it('supports nullable alternatives without nullable $ref siblings', (): void => {
    expect(
      mapSwaggerSchemaToTs(getSchema(swagger, 'NullableReferenceOrText')),
    ).toBe('KnownNode | string | null');
  });

  it('generates a typed request DTO without an index signature', (): void => {
    expect(declarations).toContain(
      'export type CreateNodeRequest = ' +
        '{ label: string; credits: string; status?: NullableStatus; };',
    );

    expect(declarations).not.toContain(
      'export type CreateNodeRequest = { [key: string]: any }',
    );
  });

  it('compiles discriminated unions and strict DTO usage', (): void => {
    const consumer: string = `
import type {
  KnownNode,
  KnownNodeArray,
  EnrichedNode,
  TaggedKnownNode,
  NullableStatus,
  NullableReferenceOrText,
  Optionality,
  CreateNodeRequest,
} from './generated.js';

const nodes: KnownNodeArray = [
  {
    knowledgeLevel: 'detected',
    nodeId: 'node-1',
  },
  {
    knowledgeLevel: 'charted',
    nodeId: 'node-2',
    name: 'Charted system',
  },
];

function getNodeDescription(node: KnownNode): string {
  if (node.knowledgeLevel === 'charted') {
    const name: string = node.name;
    return name;
  }

  // @ts-expect-error DetectedNode does not have a name.
  return node.name;
}

const enriched: EnrichedNode = {
  nodeId: 'node-3',
  name: 'Enriched system',
};

const tagged: TaggedKnownNode = {
  knowledgeLevel: 'charted',
  nodeId: 'node-4',
  name: 'Tagged system',
  source: 'scanner',
};

const fields: Optionality = {
  requiredText: 'present',
  requiredNullable: null,
  optionalNullable: null,
};

const nullableStatus: NullableStatus = null;
const activeStatus: NullableStatus = 'active';

const nullableReference: NullableReferenceOrText = null;
const objectReference: NullableReferenceOrText = nodes[0];

const request: CreateNodeRequest = {
  label: 'New node',
  credits: '9007199254740993',
};

// @ts-expect-error A required nullable field cannot be omitted.
const missingRequired: Optionality = {
  requiredText: 'present',
};

// A non-nullable required field cannot be null.
const invalidRequired: Optionality = {
  // @ts-expect-error Null is not accepted here.
  requiredText: null,
  requiredNullable: 'value',
};

// @ts-expect-error exactOptionalPropertyTypes rejects explicit undefined.
const invalidOptional: Optionality = {
  requiredText: 'present',
  requiredNullable: 'value',
  optionalText: undefined,
};

// @ts-expect-error Unknown enum literal.
const invalidStatus: NullableStatus = 'unknown';

// Excess property in a fresh object literal.
const invalidRequest: CreateNodeRequest = {
  label: 'New node',
  credits: '100',
  // @ts-expect-error Additional fields are not declared.
  extra: true,
};

void [
  getNodeDescription,
  enriched,
  tagged,
  fields,
  nullableStatus,
  activeStatus,
  nullableReference,
  objectReference,
  request,
  missingRequired,
  invalidRequired,
  invalidOptional,
  invalidStatus,
  invalidRequest,
];
`;

    const errors: string[] = compileConsumer(declarations, consumer);

    expect(errors).toEqual([]);
  });
});
