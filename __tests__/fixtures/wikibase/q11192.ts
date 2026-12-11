import { parseWikibaseResponse } from '@/bin/data/parse/entities/entity/parse-wikibase-response';
import type { LoadedWikibaseEntity } from '@/lib/wikibase/build-edit-plan';
import type { ParsedStatementGroup } from '@/types/parsed/wikibase';
import type { WikibaseResponse } from '@/types/raw/wikibase';
import fixture from './Q11192.json';

/**
 * Snapshot of the dedicated test entity Q11192 on prod (edit.sta.dnb.de, r196637),
 * trimmed to the first 6 of its 144 P693 claims.
 */
export const loadQ11192 = () => {
  const response = JSON.parse(JSON.stringify(fixture)) as WikibaseResponse;
  const loaded: LoadedWikibaseEntity = {
    entityId: 'Q11192',
    instance: 'prod',
    entity: response.Q11192,
  };
  const dataSource = parseWikibaseResponse(response, 'Q11192');
  return { response, loaded, dataSource };
};

export const group = (dataSource: ParsedStatementGroup[], propertyId: string) => {
  const found = dataSource.find((item) => item.propertyId === propertyId);
  if (!found) throw new Error(`No group ${propertyId}`);
  return found;
};

export const move = <T,>(list: T[], from: number, to: number) => {
  const [item] = list.splice(from, 1);
  list.splice(to, 0, item);
};
