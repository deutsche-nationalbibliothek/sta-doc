import { ParsedStatementGroup } from "@/types/parsed/wikibase";
import { Snak, Statement, WikibaseResponse } from "@/types/raw/wikibase";

export const snakValue = (snak: Snak): string | undefined => {
  const value = snak.datavalue?.value;
  if (typeof value === 'string') {
    return value;
  }
  return typeof value?.id === 'string' ? value.id : undefined;
};

/** Qualifier property ids in Wikibase display order (`qualifiers-order`, then any missing keys). */
export const qualifierPropertyOrder = (statement: Statement): string[] => {
  const keys = Object.keys(statement.qualifiers ?? {});
  const ordered = (statement['qualifiers-order'] ?? []).filter((id) =>
    keys.includes(id)
  );
  return [...ordered, ...keys.filter((id) => !ordered.includes(id))];
};

/** Synthetic qualifier id; stable for a loaded revision so qualifiers can be mapped back to their raw snaks. */
export const qualifierId = (
  statementId: string,
  qualifierPropertyId: string,
  qualifierIndex: number
) => `${statementId}-${qualifierPropertyId}-${qualifierIndex}`;

export const parseWikibaseResponse = (data: WikibaseResponse, entityId: string) : ParsedStatementGroup[] => { 
  return data?.[entityId]?.claims
        ? Object.entries(data[entityId].claims).map(
            ([propertyId, statements]) => ({
              propertyId, statements: statements.map((statement) => ({
                key: statement.id,
                propertyId,
                snaktype: statement.mainsnak.snaktype,
                value: snakValue(statement.mainsnak),
                datatype: statement.mainsnak.datatype,
                type: statement.type,
                rank: statement.rank,
                statementId: statement.id,

                qualifiers: qualifierPropertyOrder(statement).flatMap(
                  (qualifierPropertyId) =>
                    (statement.qualifiers?.[qualifierPropertyId] ?? []).map(
                      (qualifier, qualifierIndex) => ({
                        id: qualifierId(statement.id, qualifierPropertyId, qualifierIndex),
                        propertyId: qualifierPropertyId,
                        snaktype: qualifier.snaktype,
                        value: snakValue(qualifier) ?? '',
                        datatype: qualifier.datatype,
                      })
                    )
                ),
              })),
            })
          )
        : [];
    }
