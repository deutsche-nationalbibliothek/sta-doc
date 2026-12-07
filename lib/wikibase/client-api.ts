import type { WikibaseInstance } from '@/types/raw/wikibase';
import type { EditPlan } from './build-edit-plan';

const base = (instance: WikibaseInstance) => `/doc/api/wikibase/${instance}`;

export type WikibaseApiError = { status: number; message: string; code?: string };

export type UpdateResult = {
  entityId: string;
  fromRevId: number;
  toRevId: number;
  operations: { action: 'wbsetclaim' | 'wbeditentity'; revId: number; summary: string }[];
};

async function request<T>(
  url: string,
  init?: RequestInit
): Promise<{ data?: T; error?: WikibaseApiError }> {
  try {
    const response = await fetch(url, {
      credentials: 'same-origin',
      ...init,
      headers: {
        Accept: 'application/json',
        ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
      },
    });
    const body = (await response.json().catch(() => ({}))) as {
      message?: string;
      code?: string;
    };
    if (!response.ok) {
      return {
        error: {
          status: response.status,
          message: body?.message ?? `HTTP ${response.status}`,
          code: body?.code,
        },
      };
    }
    return { data: body as T };
  } catch (error) {
    return {
      error: {
        status: 0,
        message: error instanceof Error ? error.message : 'Network error',
      },
    };
  }
}

export const fetchWikibaseSession = (instance: WikibaseInstance) =>
  request<{ username: string }>(`${base(instance)}/me`);

export const loginWikibase = (
  instance: WikibaseInstance,
  username: string,
  password: string
) =>
  request<{ username: string }>(`${base(instance)}/login`, {
    method: 'POST',
    body: JSON.stringify({ username, password }),
  });

export const logoutWikibase = (instance: WikibaseInstance) =>
  request<unknown>(`${base(instance)}/logout`, { method: 'POST' });

export const updateWikibaseEntity = (plan: EditPlan) =>
  request<UpdateResult>(`${base(plan.instance)}/update`, {
    method: 'POST',
    body: JSON.stringify({ plan }),
  });
