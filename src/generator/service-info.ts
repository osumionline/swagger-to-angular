import type { GeneratorOptions, ServiceInfo, SwaggerDoc } from './types.js';

/**
 * Valid format for an explicitly supplied service name.
 *
 * A name must start with a lowercase ASCII letter.
 * Subsequent segments may contain lowercase letters
 * and digits, separated by single hyphens.
 */
const SERVICE_NAME_PATTERN: RegExp = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;

/**
 * Extracts service metadata from an OpenAPI document.
 *
 * By default, the service name is inferred from the
 * last non-empty segment of the first server URL.
 *
 * When an explicit name is supplied, it replaces only
 * the naming slug. The original server URL is preserved.
 *
 * Explicit names are validated before any file is written.
 *
 * @param swagger Parsed Swagger/OpenAPI document.
 * @param options Optional generator behavior settings.
 * @returns Service filename, class name, base path key and server URL.
 * @throws Error when an explicit service name is invalid.
 */
export default function extractServiceName(
  swagger: SwaggerDoc,
  options: GeneratorOptions = {},
): ServiceInfo {
  const fullUrl: string = swagger.servers?.[0]?.url ?? '';

  if (options.name !== undefined && !SERVICE_NAME_PATTERN.test(options.name)) {
    throw new Error(
      `Invalid service name ${JSON.stringify(options.name)}. ` +
        'Expected a lowercase ASCII slug such as "game-api" ' +
        'or "admin-api".',
    );
  }

  const slug: string =
    options.name ?? fullUrl.split('/').filter(Boolean).pop() ?? 'api';

  const className: string =
    slug.replace(/(^\w|-\w)/g, (m: string): string => {
      return m.replace('-', '').toUpperCase();
    }) + 'Service';

  const fileName: string = `${slug}.service.ts`;

  const basePathName: string = `basePath${className.replace('Service', '')}`;

  return {
    fileName,
    className,
    basePathName,
    serverUrl: fullUrl,
  };
}
