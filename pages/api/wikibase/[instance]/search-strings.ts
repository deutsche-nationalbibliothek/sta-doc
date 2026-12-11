import type { NextApiRequest, NextApiResponse } from 'next';
import { routeInstance, sendError } from '@/lib/wikibase/api-session';
import {
  isEntityId,
  MIN_SEARCH_LENGTH,
  searchStringStatements,
} from '@/lib/wikibase/string-search';

const MAX_FILTER_ENTITIES = 50;

/** Finds main string values containing `q` on the instance (read-only, no session needed). */
export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse
) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ message: 'Method not allowed' });
  }
  const instance = routeInstance(req, res);
  if (!instance) return;

  const { q, entities } = req.query;
  if (typeof q !== 'string' || q.length < MIN_SEARCH_LENGTH) {
    return res.status(400).json({
      message: `Search string must have at least ${MIN_SEARCH_LENGTH} characters.`,
    });
  }

  const entityIds =
    typeof entities === 'string' && entities.trim()
      ? [...new Set(entities.split(',').map((id) => id.trim().toUpperCase()))]
      : [];
  if (!entityIds.every(isEntityId)) {
    return res.status(400).json({ message: 'Invalid entity id in filter.' });
  }
  if (entityIds.length > MAX_FILTER_ENTITIES) {
    return res.status(400).json({
      message: `At most ${MAX_FILTER_ENTITIES} entities can be used as filter.`,
    });
  }

  try {
    const result = await searchStringStatements({ instance, search: q, entityIds });
    return res.status(200).json(result);
  } catch (error) {
    return sendError(res, error);
  }
}
