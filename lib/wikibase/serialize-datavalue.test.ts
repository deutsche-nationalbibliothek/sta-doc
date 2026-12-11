import { describe, expect, it } from '@jest/globals';
import { DataValueError, serializeDataValue } from './serialize-datavalue';

describe('serializeDataValue', () => {
  it.each(['string', 'external-id', 'url'])('writes %s as trimmed string', (datatype) => {
    expect(serializeDataValue(datatype, '  Text  ')).toEqual({
      type: 'string',
      value: 'Text',
    });
  });

  it('writes wikibase-item as entity id value', () => {
    expect(serializeDataValue('wikibase-item', 'Q12048')).toEqual({
      type: 'wikibase-entityid',
      value: { 'entity-type': 'item', 'numeric-id': 12048, id: 'Q12048' },
    });
  });

  it('writes wikibase-property as entity id value', () => {
    expect(serializeDataValue('wikibase-property', 'P693')).toEqual({
      type: 'wikibase-entityid',
      value: { 'entity-type': 'property', 'numeric-id': 693, id: 'P693' },
    });
  });

  it('rejects ids of the wrong entity type', () => {
    expect(() => serializeDataValue('wikibase-item', 'P1')).toThrow(DataValueError);
    expect(() => serializeDataValue('wikibase-item', 'foo')).toThrow(DataValueError);
  });

  it('rejects empty values', () => {
    expect(() => serializeDataValue('string', '   ')).toThrow(DataValueError);
    expect(() => serializeDataValue('string', undefined)).toThrow(DataValueError);
  });

  it('rejects datatypes the editor cannot write', () => {
    expect(() => serializeDataValue('time', '+2020-01-01T00:00:00Z')).toThrow(
      /not supported/
    );
    expect(() => serializeDataValue('', 'x')).toThrow(/not supported/);
  });
});
