import {
  qualifierId,
  qualifierPropertyOrder,
  snakValue,
} from '@/bin/data/parse/entities/entity/parse-wikibase-response';
import type { ParsedStatement, Qualifier } from '@/types/parsed/wikibase';
import type { Reference, Snak, Statement } from '@/types/raw/wikibase';
import { DataValueError, serializeDataValue } from './serialize-datavalue';

/** Claim JSON as sent to Wikibase; `id` is omitted for claims Wikibase should create. */
export type ClaimJson = Omit<Statement, 'id'> & { id?: string };

const PROPERTY_ID = /^P\d+$/;

export const stripSnakHash = (snak: Snak): Snak => {
  const copy = { ...snak };
  delete copy.hash;
  return copy;
};

export const stripReferenceHashes = (reference: Reference): Reference => ({
  ...(reference['snaks-order'] ? { 'snaks-order': reference['snaks-order'] } : {}),
  snaks: Object.fromEntries(
    Object.entries(reference.snaks).map(([propertyId, snaks]) => [
      propertyId,
      snaks.map(stripSnakHash),
    ])
  ),
});

/** Raw qualifier snaks keyed by the synthetic ids the parser assigns. */
const rawQualifiersById = (raw: Statement | undefined) => {
  const byId = new Map<string, Snak>();
  if (!raw) return byId;
  for (const propertyId of qualifierPropertyOrder(raw)) {
    (raw.qualifiers?.[propertyId] ?? []).forEach((snak, index) =>
      byId.set(qualifierId(raw.id, propertyId, index), snak)
    );
  }
  return byId;
};

const buildSnak = (
  propertyId: string,
  snaktype: string,
  datatype: string,
  value: string | undefined
): Snak => {
  if (!PROPERTY_ID.test(propertyId)) {
    throw new DataValueError(`"${propertyId || 'empty'}" is not a property id`);
  }
  if (snaktype !== 'value') {
    return { snaktype, property: propertyId, datatype };
  }
  return {
    snaktype,
    property: propertyId,
    datatype,
    datavalue: serializeDataValue(datatype, value),
  };
};

const buildQualifierSnak = (
  qualifier: Qualifier,
  raw: Snak | undefined
): Snak => {
  if (
    raw &&
    raw.property === qualifier.propertyId &&
    raw.datatype === qualifier.datatype &&
    raw.snaktype === qualifier.snaktype &&
    (snakValue(raw) ?? '') === qualifier.value
  ) {
    return stripSnakHash(raw);
  }
  return buildSnak(
    qualifier.propertyId,
    qualifier.snaktype || 'value',
    qualifier.datatype,
    qualifier.value
  );
};

export type BuildClaimOptions = {
  statement: ParsedStatement;
  /** Raw claim as loaded; undefined for statements added in the editor. */
  raw?: Statement;
  /** Datatype used when the statement itself has none (new rows). */
  fallbackDatatype?: string;
  deletedQualifierIds?: string[];
  /** Keep the claim GUID (wbsetclaim) or drop it so Wikibase creates a new one. */
  keepId: boolean;
};

/**
 * Builds Wikibase claim JSON for an edited statement. Unchanged snaks are copied from
 * the raw claim, so datatypes the editor cannot serialize survive untouched; rank and
 * references always come from the raw claim. Wikibase groups qualifiers by property,
 * so the editor order is reduced to "property order + order within each property".
 */
export const buildClaim = ({
  statement,
  raw,
  fallbackDatatype,
  deletedQualifierIds = [],
  keepId,
}: BuildClaimOptions): ClaimJson => {
  const datatype =
    statement.datatype || raw?.mainsnak.datatype || fallbackDatatype || '';

  const mainsnak =
    raw &&
    raw.mainsnak.snaktype === statement.snaktype &&
    snakValue(raw.mainsnak) === statement.value
      ? stripSnakHash(raw.mainsnak)
      : buildSnak(
          statement.propertyId,
          statement.snaktype || 'value',
          datatype,
          statement.value
        );

  const rawQualifiers = rawQualifiersById(raw);
  const qualifiers: Record<string, Snak[]> = {};
  for (const qualifier of statement.qualifiers) {
    if (deletedQualifierIds.includes(qualifier.id)) continue;
    const snak = buildQualifierSnak(qualifier, rawQualifiers.get(qualifier.id));
    (qualifiers[snak.property] ??= []).push(snak);
  }
  const qualifiersOrder = Object.keys(qualifiers);

  const claim: ClaimJson = {
    mainsnak,
    type: 'statement',
    rank: raw?.rank ?? statement.rank ?? 'normal',
  };
  if (keepId && raw) {
    claim.id = raw.id;
  }
  if (qualifiersOrder.length > 0) {
    claim.qualifiers = qualifiers;
    claim['qualifiers-order'] = qualifiersOrder;
  }
  if (raw?.references?.length) {
    claim.references = raw.references.map(stripReferenceHashes);
  }
  return claim;
};

const stableStringify = (value: unknown): string => {
  if (Array.isArray(value)) {
    return `[${value.map(stableStringify).join(',')}]`;
  }
  if (value && typeof value === 'object') {
    return `{${Object.keys(value)
      .sort()
      .map(
        (key) =>
          `${JSON.stringify(key)}:${stableStringify((value as Record<string, unknown>)[key])}`
      )
      .join(',')}}`;
  }
  return JSON.stringify(value);
};

/** Same as claimFingerprint, but qualifier order is ignored, the way Wikibase compares statements. */
const claimContentFingerprint = (claim: ClaimJson | Statement): string =>
  stableStringify({
    mainsnak: stripSnakHash(claim.mainsnak),
    rank: claim.rank,
    qualifiers: Object.values(claim.qualifiers ?? {})
      .flat()
      .map((snak) => stableStringify(stripSnakHash(snak)))
      .sort(),
  });

/**
 * Wikibase treats statements whose qualifiers differ only in order as equal, so wbsetclaim
 * silently drops such a change; only recreating the claim stores the new order.
 */
export const isQualifierOrderOnlyChange = (claim: ClaimJson, raw: Statement) =>
  claimFingerprint(claim) !== claimFingerprint(raw) &&
  claimContentFingerprint(claim) === claimContentFingerprint(raw);

/** Fingerprint of everything the editor can change on a claim (qualifier order included, key order ignored). */
export const claimFingerprint = (claim: ClaimJson | Statement): string => {
  const order = claim.qualifiers
    ? qualifierPropertyOrder({ ...(claim as Statement), id: '' })
    : [];
  return stableStringify({
    mainsnak: stripSnakHash(claim.mainsnak),
    rank: claim.rank,
    qualifiers: order.map((propertyId) => [
      propertyId,
      (claim.qualifiers?.[propertyId] ?? []).map(stripSnakHash),
    ]),
  });
};
