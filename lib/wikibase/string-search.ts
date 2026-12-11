import { STRING_STATEMENT_SEARCH } from '@/bin/data/utils/sparql';
import type {
  Statement,
  WikibaseEntity,
  WikibaseInstance,
} from '@/types/raw/wikibase';
import { wikibaseInstanceUrl } from './instances';
import { createMwClient, MwApiError, mwApiUrl } from './mw-client';
import {
  MAX_ROWS,
  type StringSearchResult,
  type StringStatementRow,
} from './string-search-types';

export { MIN_SEARCH_LENGTH } from './string-search-types';
export type { StringSearchResult, StringStatementRow } from './string-search-types';

const SPARQL_LIMIT = 5000;
const ENTITY_CHUNK = 50;
const PARALLEL_CHUNKS = 4;

const ENTITY_ID = /^[QP]\d+$/;
export const isEntityId = (value: string) => ENTITY_ID.test(value);

type SearchBinding = {
  eId: { value: string };
  propertyId: { value: string };
  statement: { value: string };
  value: { value: string };
};

export const sparqlEndpoint = (instance: WikibaseInstance) =>
  `${mwApiUrl(instance).replace(/\/w\/api\.php$/, '')}/query/proxy/wdqs/bigdata/namespace/wdq/sparql`;

/** `.../entity/statement/Q1-abc-def` → `Q1$abc-def` (the RDF form replaces `$` with `-`). */
export const statementIriToGuid = (iri: string) => {
  const local = iri.slice(iri.lastIndexOf('/') + 1);
  const separator = local.indexOf('-');
  return separator > 0
    ? `${local.slice(0, separator)}$${local.slice(separator + 1)}`
    : local;
};

const chunk = <T>(list: T[], size: number) =>
  Array.from({ length: Math.ceil(list.length / size) }, (_, index) =>
    list.slice(index * size, index * size + size)
  );

const mainStringValue = (statement: Statement): string | null => {
  const { mainsnak } = statement;
  return mainsnak.datatype === 'string' &&
    mainsnak.snaktype === 'value' &&
    typeof mainsnak.datavalue?.value === 'string'
    ? mainsnak.datavalue.value
    : null;
};

const findClaim = (entity: WikibaseEntity, guid: string) => {
  const wanted = guid.toLowerCase();
  for (const statements of Object.values(entity.claims ?? {})) {
    const found = statements.find((statement) => statement.id.toLowerCase() === wanted);
    if (found) return found;
  }
  return undefined;
};

export type SearchStringStatementsInput = {
  instance: WikibaseInstance;
  search: string;
  entityIds?: string[];
  fetchImpl?: typeof fetch;
};

/**
 * Finds main string values containing `search` via SPARQL, then re-reads the hit entities
 * with wbgetentities: the SPARQL index can lag behind the wiki, and the edit needs the
 * current raw claim and `lastrevid` anyway. Hits that no longer match are dropped.
 */
export const searchStringStatements = async ({
  instance,
  search,
  entityIds = [],
  fetchImpl = fetch,
}: SearchStringStatementsInput): Promise<StringSearchResult> => {
  const query = STRING_STATEMENT_SEARCH(
    wikibaseInstanceUrl(instance),
    search,
    entityIds,
    SPARQL_LIMIT
  );
  const response = await fetchImpl(
    `${sparqlEndpoint(instance)}?query=${encodeURIComponent(query)}`,
    {
      headers: {
        Accept: 'application/sparql-results+json',
        'User-Agent': 'sta-doc wikibase-search-replace',
      },
    }
  );
  if (!response.ok) {
    throw new MwApiError('sparql', `SPARQL answered HTTP ${response.status}`, 502);
  }
  const bindings = ((await response.json()) as {
    results?: { bindings?: SearchBinding[] };
  }).results?.bindings ?? [];

  const guidsByEntity = new Map<string, string[]>();
  for (const binding of bindings) {
    const entityId = binding.eId?.value;
    if (!entityId || !isEntityId(entityId)) continue;
    const guid = statementIriToGuid(binding.statement.value);
    const guids = guidsByEntity.get(entityId) ?? [];
    if (!guids.includes(guid)) guids.push(guid);
    guidsByEntity.set(entityId, guids);
  }

  const client = createMwClient(instance, {}, fetchImpl);
  const rows: StringStatementRow[] = [];
  let truncated = bindings.length >= SPARQL_LIMIT;

  const batches = chunk(chunk([...guidsByEntity.keys()], ENTITY_CHUNK), PARALLEL_CHUNKS);
  for (const batch of batches) {
    if (rows.length >= MAX_ROWS) {
      truncated = true;
      break;
    }
    const results = await Promise.all(batch.map((ids) => client.getEntities(ids)));
    for (const entities of results) {
      for (const [entityId, entity] of Object.entries(entities)) {
        for (const guid of guidsByEntity.get(entityId) ?? []) {
          const raw = findClaim(entity, guid);
          const value = raw ? mainStringValue(raw) : null;
          if (!raw || value === null || !value.includes(search)) continue;
          rows.push({
            entityId,
            propertyId: raw.mainsnak.property,
            statementId: raw.id,
            value,
            lastrevid: entity.lastrevid ?? 0,
            raw,
          });
        }
      }
    }
  }

  if (rows.length > MAX_ROWS) {
    rows.length = MAX_ROWS;
    truncated = true;
  }
  return { rows, total: bindings.length, truncated };
};
