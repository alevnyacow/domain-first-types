import { details } from '@domain-first/errors';
import { DomainFirstTypesError } from './namespace.js';

export const DirectConstructionError = DomainFirstTypesError.error(
    'DIRECT_CONSTRUCTION',
    details<{
        className: string;
    }>()
);
