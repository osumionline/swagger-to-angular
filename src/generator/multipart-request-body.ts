import formatPropertyName from './property-name.js';
import { mapSwaggerSchemaToTs } from './schema-mapper.js';

import type {
	SwaggerMultipartField,
	SwaggerRequestBodyInfo,
	SwaggerSchema
} from './types.js';

/**
 * Rejects unsupported multipart schemas.
 *
 * @param operationId OpenAPI operation identifier.
 * @param reason Explanation of the unsupported structure.
 */
function unsupported(operationId: string, reason: string): never {
	throw new Error(
		`Unsupported multipart/form-data schema for "${operationId}": ${reason}.`
	);
}

/**
 * Converts a simple OpenAPI multipart schema into a typed
 * payload and a list of fields to serialize.
 *
 * Complex multipart encodings are deliberately rejected.
 *
 * @param schema Multipart request schema.
 * @param encoding Optional OpenAPI encoding metadata.
 * @param operationId OpenAPI operation identifier.
 * @returns Multipart request body metadata.
 */
export default function getMultipartRequestBodyInfo(
	schema: SwaggerSchema | undefined,
	encoding: Record<string, unknown> | undefined,
	operationId: string
): SwaggerRequestBodyInfo {
	if (encoding !== undefined && Object.keys(encoding).length > 0) {
		unsupported(operationId, 'custom encoding is not supported');
	}

	if (
		schema === undefined ||
		(schema.type !== 'object' && schema.type !== undefined) ||
		schema.$ref !== undefined ||
		schema.nullable === true ||
		schema.oneOf !== undefined ||
		schema.anyOf !== undefined ||
		schema.allOf !== undefined ||
		schema.additionalProperties !== undefined ||
		schema.enum !== undefined ||
		schema.properties === undefined ||
		Object.keys(schema.properties).length === 0
	) {
		unsupported(
			operationId,
			'an inline object with properties is required'
		);
	}

	const requiredNames: Set<string> = new Set<string>(schema.required ?? []);
	const fieldNames: Set<string> = new Set<string>(
		Object.keys(schema.properties)
	);

	for (const requiredName of requiredNames) {
		if (!fieldNames.has(requiredName)) {
			unsupported(
				operationId,
				`unknown required field ${JSON.stringify(requiredName)}`
			);
		}
	}

	const fields: SwaggerMultipartField[] = [];
	const typeProperties: string[] = [];

	for (const [name, property] of Object.entries(schema.properties)) {
		const isArray: boolean = property.type === 'array';

		const item: SwaggerSchema | undefined = isArray
			? property.items
			: property;

		if (
			item === undefined ||
			property.$ref !== undefined ||
			property.nullable === true ||
			property.oneOf !== undefined ||
			property.anyOf !== undefined ||
			property.allOf !== undefined ||
			property.additionalProperties !== undefined ||
			(isArray &&
				(property.enum !== undefined ||
					property.format !== undefined)) ||
			item.$ref !== undefined ||
			item.nullable === true ||
			item.oneOf !== undefined ||
			item.anyOf !== undefined ||
			item.allOf !== undefined ||
			item.items !== undefined ||
			item.additionalProperties !== undefined
		) {
			unsupported(
				operationId,
				`unsupported field ${JSON.stringify(name)}`
			);
		}

		const validScalar: boolean =
			item.type === 'string' ||
			item.type === 'integer' ||
			item.type === 'number' ||
			item.type === 'boolean';

		if (!validScalar) {
			unsupported(
				operationId,
				`unsupported field ${JSON.stringify(name)}`
			);
		}

		const isBinary: boolean =
			item.type === 'string' && item.format === 'binary';

		const itemType: string = isBinary ? 'Blob' : mapSwaggerSchemaToTs(item);

		const fieldType: string = isArray ? `${itemType}[]` : itemType;
		const optional: string = requiredNames.has(name) ? '' : '?';

		typeProperties.push(
			`${formatPropertyName(name)}${optional}: ${fieldType};`
		);

		fields.push({
			name,
			isArray,
			isBinary
		});
	}

	return {
		payloadType: `{ ${typeProperties.join(' ')} }`,
		multipartFields: fields
	};
}
