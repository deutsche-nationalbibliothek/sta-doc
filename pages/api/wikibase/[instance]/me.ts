import type { NextApiRequest, NextApiResponse } from 'next';
import {
  clearSession,
  readSession,
  routeInstance,
  sendError,
  writeSession,
} from '@/lib/wikibase/api-session';
import { createMwClient } from '@/lib/wikibase/mw-client';

/** Reports whether the stored MediaWiki session of the instance is still logged in. */
export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse
) {
  const instance = routeInstance(req, res);
  if (!instance) return;

  const session = readSession(req, instance);
  if (!session) {
    return res.status(401).json({ message: 'Not logged in.' });
  }

  try {
    const client = createMwClient(instance, session.cookies);
    const user = await client.userInfo();
    if (!user) {
      clearSession(req, res, instance);
      return res.status(401).json({ message: 'MediaWiki session expired.' });
    }
    writeSession(req, res, instance, {
      username: user.username,
      cookies: client.cookies,
    });
    return res.status(200).json({ instance, username: user.username });
  } catch (error) {
    return sendError(res, error);
  }
}
