import type { Statement } from '@/types/raw/wikibase';

export const MIN_SEARCH_LENGTH = 2;
export const MAX_ROWS = 2000;

/** One main string value as found in the wiki (not the SPARQL index). */
export type StringStatementRow = {
  entityId: string;
  propertyId: string;
  statementId: string;
  value: string;
  lastrevid: number;
  raw: Statement;
};

export type StringSearchResult = {
  rows: StringStatementRow[];
  /** Number of SPARQL hits before the re-check against the wiki. */
  total: number;
  truncated: boolean;
};
