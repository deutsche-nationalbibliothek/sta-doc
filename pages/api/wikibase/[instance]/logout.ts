import type { NextApiRequest, NextApiResponse } from 'next';
import {
  clearSession,
  readSession,
  routeInstance,
} from '@/lib/wikibase/api-session';
import { createMwClient } from '@/lib/wikibase/mw-client';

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

  const session = readSession(req, instance);
  if (session) {
    try {
      await createMwClient(instance, session.cookies).logout();
    } catch (error) {
      // The local session is dropped regardless; the wiki session expires on its own.
      console.warn('wikibase logout failed', error);
    }
  }
  clearSession(req, res, instance);
  return res.status(200).json({ instance });
}
