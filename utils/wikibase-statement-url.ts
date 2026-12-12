const DEFAULT_MEDIAWIKI_URL = 'https://edit.sta.dnb.de';
const STA_LIVE_HOSTNAME = 'sta.dnb.de';

const normalizeWikiBase = (url: string): string => url.replace(/\/+$/, '');

const hostnameFromBase = (url: string): string | undefined => {
  const trimmed = url.trim();
  if (!trimmed) {
    return undefined;
  }
  const withProtocol = /^https?:\/\//i.test(trimmed)
    ? trimmed
    : `https://${trimmed}`;
  try {
    return new URL(withProtocol).hostname.toLowerCase();
  } catch {
    return undefined;
  }
};

/** True only when the public deployment host is exactly sta.dnb.de. */
export const isStaLiveUrl = (baseUrl?: string): boolean =>
  hostnameFromBase(baseUrl ?? process.env.NEXT_PUBLIC_URL ?? '') ===
  STA_LIVE_HOSTNAME;

/** Client-safe; do not import `@/lib/env` (uses Node `fs`). */
export const wikibaseStatementUrl = (
  statementId: string,
  baseUrl?: string
): string => {
  const entityId = statementId.split('$')[0];
  const namespace = entityId.startsWith('P') ? 'Property' : 'Item';
  const base = normalizeWikiBase(
    baseUrl ?? process.env.NEXT_PUBLIC_URL ?? DEFAULT_MEDIAWIKI_URL
  );

  return `${base}/wiki/${namespace}:${entityId}#${statementId}`;
};
