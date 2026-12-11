import type { NextApiRequest, NextApiResponse } from 'next';
import {
  isWikibaseInstance,
  type WikibaseInstance,
} from '@/types/raw/wikibase';
import { MwApiError } from './mw-client';
import {
  decryptSession,
  encryptSession,
  sessionCookieName,
  type WikibaseSession,
} from './session-cookie';

const SESSION_MAX_AGE_SECONDS = 7 * 24 * 60 * 60;

/** Reads `[instance]` from the route; answers 400 and returns null for anything but prod/live. */
export const routeInstance = (
  req: NextApiRequest,
  res: NextApiResponse
): WikibaseInstance | null => {
  const { instance } = req.query;
  if (!isWikibaseInstance(instance)) {
    res.status(400).json({ message: "Instance must be 'prod' or 'live'." });
    return null;
  }
  return instance;
};

export const readSession = (
  req: NextApiRequest,
  instance: WikibaseInstance
): WikibaseSession | null =>
  decryptSession(req.cookies?.[sessionCookieName(instance)]);

const isSecureRequest = (req: NextApiRequest) =>
  req.headers['x-forwarded-proto'] === 'https' ||
  process.env.NODE_ENV === 'production';

const cookieHeader = (
  req: NextApiRequest,
  instance: WikibaseInstance,
  value: string,
  maxAge: number
) =>
  [
    `${sessionCookieName(instance)}=${value}`,
    'Path=/doc',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${maxAge}`,
    ...(isSecureRequest(req) ? ['Secure'] : []),
  ].join('; ');

export const writeSession = (
  req: NextApiRequest,
  res: NextApiResponse,
  instance: WikibaseInstance,
  session: WikibaseSession
) => {
  res.setHeader(
    'Set-Cookie',
    cookieHeader(req, instance, encryptSession(session), SESSION_MAX_AGE_SECONDS)
  );
};

export const clearSession = (
  req: NextApiRequest,
  res: NextApiResponse,
  instance: WikibaseInstance
) => {
  res.setHeader('Set-Cookie', cookieHeader(req, instance, '', 0));
};

export const sendError = (res: NextApiResponse, error: unknown) => {
  if (error instanceof MwApiError) {
    const completed = (error as MwApiError & { completed?: unknown }).completed;
    return res
      .status(error.status)
      .json({ message: error.message, code: error.code, completed });
  }
  console.error('wikibase api error', error);
  return res.status(500).json({
    message: error instanceof Error ? error.message : 'Unknown error',
  });
};
