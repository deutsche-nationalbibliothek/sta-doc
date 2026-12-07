import type { NextApiRequest, NextApiResponse } from 'next';
import {
  routeInstance,
  sendError,
  writeSession,
} from '@/lib/wikibase/api-session';
import { createMwClient } from '@/lib/wikibase/mw-client';

/** Logs in to the selected wiki (MediaWiki clientlogin) and keeps its session cookies server-side. */
export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse
) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ message: 'Method not allowed' });
  }
  const instance = routeInstance(req, res);
  if (!instance) return;

  const { username, password } = (req.body ?? {}) as Record<string, unknown>;
  if (typeof username !== 'string' || typeof password !== 'string' || !username || !password) {
    return res.status(400).json({ message: 'Username and password are required.' });
  }

  try {
    const client = createMwClient(instance);
    const loggedInAs = await client.login(username, password);
    writeSession(req, res, instance, {
      username: loggedInAs,
      cookies: client.cookies,
    });
    return res.status(200).json({ instance, username: loggedInAs });
  } catch (error) {
    return sendError(res, error);
  }
}
