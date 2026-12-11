export type WikibaseResponse = {
  [key: string]: WikibaseEntity;
};

export type WikibaseEntity = {
  id?: string;
  lastrevid?: number;
  claims: Record<string, Statement[]>;
};

export type Statement = {
  mainsnak: Snak;
  type: string;
  id: string;
  rank: string;
  qualifiers?: Record<string, Snak[]>;
  'qualifiers-order'?: string[];
  references?: Reference[];
};

export type Snak = {
  snaktype: string;
  property: string;
  hash?: string;
  datavalue?: DataValue;
  datatype: string;
};

export type DataValue = {
  value: string | EntityValue | Record<string, unknown>;
  type: string;
};

export type Reference = {
  hash?: string;
  snaks: Record<string, Snak[]>;
  'snaks-order'?: string[];
};

export type EntityValue = {
  'entity-type': string;
  'numeric-id': number;
  id: string;
};

/** The two Wikibase instances the test editor may read from and write to. */
export type WikibaseInstance = 'prod' | 'live';

export const WIKIBASE_INSTANCES: WikibaseInstance[] = ['prod', 'live'];

export const isWikibaseInstance = (value: unknown): value is WikibaseInstance =>
  value === 'prod' || value === 'live';
