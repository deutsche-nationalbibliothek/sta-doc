import type { NextApiRequest, NextApiResponse } from 'next';
import {
  readSession,
  routeInstance,
  sendError,
  writeSession,
} from '@/lib/wikibase/api-session';
import { validateEditPlan, type EditPlan } from '@/lib/wikibase/build-edit-plan';
import { executeEditPlan } from '@/lib/wikibase/execute-edit-plan';
import { createMwClient } from '@/lib/wikibase/mw-client';

export const config = {
  api: { bodyParser: { sizeLimit: '2mb' } },
};

/** Writes an edit plan to the selected instance with the user's MediaWiki session. */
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

  const plan = (req.body as { plan?: EditPlan } | undefined)?.plan;
  const invalid = validateEditPlan(plan);
  if (invalid || !plan) {
    return res.status(400).json({ message: `Invalid edit plan: ${invalid}` });
  }
  if (plan.instance !== instance) {
    return res.status(400).json({
      message: `Plan was built for '${plan.instance}' but sent to '${instance}'.`,
    });
  }

  const session = readSession(req, instance);
  if (!session) {
    return res.status(401).json({ message: 'Not logged in.', code: 'notloggedin' });
  }

  const client = createMwClient(instance, session.cookies);
  try {
    const result = await executeEditPlan(client, plan);
    writeSession(req, res, instance, { ...session, cookies: client.cookies });
    return res.status(200).json(result);
  } catch (error) {
    return sendError(res, error);
  }
}
