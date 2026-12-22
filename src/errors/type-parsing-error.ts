import { details } from '@domain-first/errors';
import type { StandardSchemaV1 } from '@standard-schema/spec';
import { DomainFirstTypesError } from './namespace.js';

export const TypeParsingError = DomainFirstTypesError.error(
    'INVALID_DATA',
    details<{
        parsingIssues: readonly StandardSchemaV1.Issue[];
        value: unknown;
    }>()
);
