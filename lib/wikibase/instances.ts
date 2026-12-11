import { apiUrlLive, apiUrlProd, hostnameFromUrl } from '@/lib/env';
import {
  isWikibaseInstance,
  type WikibaseInstance,
} from '@/types/raw/wikibase';

export const DEFAULT_WIKIBASE_INSTANCE: WikibaseInstance = 'prod';

/** Canonical (https) base URL of a Wikibase instance, e.g. `https://edit.sta.dnb.de`. */
export const wikibaseInstanceUrl = (instance: WikibaseInstance): string =>
  instance === 'live' ? apiUrlLive() : apiUrlProd();

export const wikibaseInstanceHost = (instance: WikibaseInstance): string =>
  hostnameFromUrl(wikibaseInstanceUrl(instance));

/** Parses a `live` query value; `undefined` falls back to prod, anything else is rejected with `null`. */
export const parseWikibaseInstance = (
  value: unknown
): WikibaseInstance | null => {
  if (value === undefined || value === '') {
    return DEFAULT_WIKIBASE_INSTANCE;
  }
  return isWikibaseInstance(value) ? value : null;
};
