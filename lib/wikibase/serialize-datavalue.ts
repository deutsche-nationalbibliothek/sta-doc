import type { DataValue } from '@/types/raw/wikibase';

export class DataValueError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DataValueError';
  }
}

const STRING_DATATYPES = new Set([
  'string',
  'external-id',
  'url',
  'commonsMedia',
  'math',
  'musical-notation',
  'geo-shape',
  'tabular-data',
]);

const ENTITY_DATATYPES: Record<string, { entityType: string; prefix: string }> =
  {
    'wikibase-item': { entityType: 'item', prefix: 'Q' },
    'wikibase-property': { entityType: 'property', prefix: 'P' },
  };

export const isSupportedDatatype = (datatype: string) =>
  STRING_DATATYPES.has(datatype) || datatype in ENTITY_DATATYPES;

/**
 * Converts an editor value (plain string or entity id) into a Wikibase `datavalue`.
 * Throws for empty values and datatypes the editor cannot write (time, quantity, ...),
 * so nothing is ever written in a guessed format.
 */
export const serializeDataValue = (
  datatype: string,
  value: string | undefined
): DataValue => {
  const trimmed = value?.trim() ?? '';
  if (!trimmed) {
    throw new DataValueError(`Empty value for datatype "${datatype}"`);
  }

  if (STRING_DATATYPES.has(datatype)) {
    return { type: 'string', value: trimmed };
  }

  const entity = ENTITY_DATATYPES[datatype];
  if (entity) {
    const match = new RegExp(`^${entity.prefix}(\\d+)$`).exec(trimmed);
    if (!match) {
      throw new DataValueError(
        `"${trimmed}" is not a valid ${entity.entityType} id (${entity.prefix}123)`
      );
    }
    return {
      type: 'wikibase-entityid',
      value: {
        'entity-type': entity.entityType,
        'numeric-id': Number(match[1]),
        id: trimmed,
      },
    };
  }

  throw new DataValueError(`Datatype "${datatype || 'unknown'}" is not supported`);
};
