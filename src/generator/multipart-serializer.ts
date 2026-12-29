import type { SwaggerMultipartField } from './types.js';

/**
 * Produces Angular-compatible FormData creation code.
 *
 * Content-Type is intentionally omitted so that the
 * browser can generate the multipart boundary.
 *
 * @param fields Validated multipart fields.
 * @returns Generated TypeScript code.
 */
export default function generateMultipartFormDataCode(
	fields: readonly SwaggerMultipartField[]
): string {
	const lines: string[] = [
		'    const formData: FormData | undefined =',
		'      payload === undefined ? undefined : new FormData();',
		'    if (payload !== undefined && formData !== undefined) {'
	];

	for (const field of fields) {
		const nameLiteral: string = JSON.stringify(field.name);
		const fieldAccess: string = `payload[${nameLiteral}]`;

		lines.push(`      if (${fieldAccess} !== undefined) {`);

		if (field.isArray) {
			lines.push(`        for (const value of ${fieldAccess}) {`);

			lines.push(
				`          formData.append(${nameLiteral}, ${
					field.isBinary ? 'value' : 'String(value)'
				});`
			);

			lines.push('        }');
		} else {
			const valueExpression: string = field.isBinary
				? fieldAccess
				: `String(${fieldAccess})`;

			lines.push(
				`        formData.append(${nameLiteral}, ${valueExpression});`
			);
		}

		lines.push('      }');
	}

	lines.push('    }');

	return `${lines.join('\n')}\n`;
}
