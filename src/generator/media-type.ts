/**
 * Context in which a media type is used.
 */
type MediaTypeUsage = 'request' | 'response';

/**
 * Supported HTTP body representation.
 */
type MediaTypeKind = 'json' | 'text' | 'binary' | 'multipart';

/**
 * A media type selected from an OpenAPI content object.
 */
interface SelectedMediaType {
	name: string;
	kind: MediaTypeKind;
}

/**
 * Supported media type classification and priority.
 */
interface MediaTypeCandidate {
	pattern: RegExp;
	kind: MediaTypeKind;
	responseOnly?: boolean;
	requestOnly?: boolean;
}

/**
 * Preferred media types, ordered by priority.
 *
 * Wildcard response bodies are supported only when their
 * schema explicitly declares binary content.
 */
const MEDIA_TYPE_PRIORITY: readonly MediaTypeCandidate[] = [
	{
		pattern: /^application\/json$/,
		kind: 'json'
	},
	{
		pattern: /^application\/[a-z0-9!#$&^_.+-]+\+json$/,
		kind: 'json'
	},
	{
		pattern: /^text\/json$/,
		kind: 'json'
	},
	{
		pattern: /^text\/plain$/,
		kind: 'text'
	},
	{
		pattern: /^application\/pdf$/,
		kind: 'binary',
		responseOnly: true
	},
	{
		pattern: /^application\/octet-stream$/,
		kind: 'binary'
	},
	{
		pattern: /^multipart\/form-data$/,
		kind: 'multipart',
		requestOnly: true
	},
	{
		pattern: /^\*\/\*$/,
		kind: 'binary',
		responseOnly: true
	}
];

/**
 * Extracts the MIME type without optional parameters.
 *
 * @param name Media type including optional parameters.
 * @returns Lowercase MIME type without parameters.
 */
function getBaseMediaType(name: string): string {
	return (name.split(';', 1)[0] ?? '').trim().toLowerCase();
}

/**
 * Selects a supported media type from an OpenAPI content object.
 *
 * @param mediaTypes Declared media types.
 * @param usage Whether the body is sent or received.
 * @returns Selected media type or undefined.
 */
export default function selectMediaType(
	mediaTypes: readonly string[],
	usage: MediaTypeUsage
): SelectedMediaType | undefined {
	for (const candidate of MEDIA_TYPE_PRIORITY) {
		if (
			(usage === 'request' && candidate.responseOnly === true) ||
			(usage === 'response' && candidate.requestOnly === true)
		) {
			continue;
		}

		const name: string | undefined = mediaTypes.find(
			(mediaType: string): boolean => {
				return candidate.pattern.test(getBaseMediaType(mediaType));
			}
		);

		if (name !== undefined) {
			return {
				name,
				kind: candidate.kind
			};
		}
	}

	return undefined;
}
