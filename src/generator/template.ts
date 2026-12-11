import type { GeneratorOptions, ServiceInfo } from './types.js';

/**
 * Builds the complete Angular service source file.
 *
 * By default, preserves the existing generic HTTP error
 * transformation. When preserveHttpErrors is enabled,
 * generated methods propagate the original errors and
 * the unused error handler and imports are omitted.
 *
 * @param serviceInfo Metadata identifying the generated service.
 * @param interfaces Generated TypeScript declarations.
 * @param methods Generated Angular HTTP method declarations.
 * @param options Optional generator behavior settings.
 * @returns Complete Angular service source code.
 */
export default function buildFullFile(
  serviceInfo: ServiceInfo,
  interfaces: string,
  methods: string,
  options: GeneratorOptions = {},
): string {
  const preserveHttpErrors: boolean = options.preserveHttpErrors === true;
  const angularCoreDecorator: string =
    options.angular21 === true ? 'Injectable' : 'Service';
  const decoratorDeclaration: string =
    options.angular21 === true
      ? "@Injectable({ providedIn: 'root' })"
      : '@Service()';

  const httpErrorImport: string = preserveHttpErrors
    ? ''
    : '  HttpErrorResponse,\n';

  const rxjsImports: string = preserveHttpErrors
    ? 'Observable'
    : 'catchError, Observable, throwError';

  const errorHandler: string = preserveHttpErrors
    ? ''
    : `

  /**
   * Generic HTTP error handler.
   *
   * @param error HttpErrorResponse
   * @returns Observable that errors with a normalized Error instance.
   */
  private handleError(error: HttpErrorResponse): Observable<never> {
    let errorMessage: string = "";

    if (error.error instanceof ErrorEvent) {
      errorMessage = "Error: " + error.error.message;
    } else {
      errorMessage = "Error " + error.status + ": " + error.message;
    }

    return throwError((): Error => new Error(errorMessage));
  }`;

  return `import {
  HttpClient,
${httpErrorImport}  HttpParams,
} from '@angular/common/http';
import { ${angularCoreDecorator}, inject } from '@angular/core';
import { environment } from 'src/environments/environment';
import { ${rxjsImports} } from 'rxjs';

${interfaces}

${decoratorDeclaration}
export class ${serviceInfo.className} {
  http: HttpClient = inject(HttpClient);
  ${serviceInfo.basePathName}: string = environment.${serviceInfo.basePathName} || '${serviceInfo.serverUrl}';

${methods}${errorHandler}
}`;
}
