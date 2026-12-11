import React from 'react';
import '@testing-library/jest-dom';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { App } from 'antd';
import I18nProvider from 'next-translate/I18nProvider';
import { MemoryRouterProvider } from 'next-router-mock/MemoryRouterProvider';

import wikibaseDe from '../../locales/de/wikibase.json';
import { loadQ11192 } from '../fixtures/wikibase/q11192';
import { buildReplacePlans, previewReplace } from '@/lib/wikibase/build-replace-plan';
import type { StringStatementRow } from '@/lib/wikibase/string-search-types';
import { WikibaseBulkUpdateButton } from '@/features/entity/components/wikibase-update/wikibase-bulk-update-button';
import type { WikibaseSessionState } from '@/hooks/use-wikibase-session';
import type { WikibaseInstance } from '@/types/raw/wikibase';

Object.defineProperty(window, 'matchMedia', {
  writable: true,
  value: (query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  }),
});

/** Q11192's string claims plus a copy of one claim on a second entity Q1. */
const buildPlans = (instance: WikibaseInstance) => {
  const { loaded } = loadQ11192();
  const rows: StringStatementRow[] = Object.values(loaded.entity.claims)
    .flat()
    .filter((claim) => claim.mainsnak.datatype === 'string')
    .map((raw) => ({
      entityId: 'Q11192',
      propertyId: raw.mainsnak.property,
      statementId: raw.id,
      value: raw.mainsnak.datavalue?.value as string,
      lastrevid: 196637,
      raw,
    }));
  const copy = rows[1];
  rows.push({ ...copy, entityId: 'Q1', statementId: 'Q1$x', lastrevid: 7, raw: { ...copy.raw, id: 'Q1$x' } });
  return buildReplacePlans(previewReplace(rows, 'GND-Umsetzung', 'GND-Konvertierung'), instance);
};

const session = (username: string | null): WikibaseSessionState => ({
  username,
  checking: false,
  refresh: jest.fn(async () => username),
  login: jest.fn(async () => undefined),
  logout: jest.fn(async () => {}),
});

const renderButton = (instance: WikibaseInstance, onFinished = jest.fn()) => {
  render(
    <MemoryRouterProvider>
      <I18nProvider lang="de" namespaces={{ wikibase: wikibaseDe }}>
        <App>
          <WikibaseBulkUpdateButton
            instance={instance}
            plans={buildPlans(instance)}
            session={session('Farmer')}
            search="GND-Umsetzung"
            replacement="GND-Konvertierung"
            onFinished={onFinished}
          />
        </App>
      </I18nProvider>
    </MemoryRouterProvider>
  );
  return onFinished;
};

const originalFetch = global.fetch;
afterEach(() => {
  jest.restoreAllMocks();
  global.fetch = originalFetch;
});

describe('WikibaseBulkUpdateButton', () => {
  it('counts the statements and names entities, search and replacement in the dialog', async () => {
    renderButton('prod');
    fireEvent.click(screen.getByRole('button', { name: 'Update → PROD' }));
    expect(screen.getByText('3')).toBeInTheDocument();

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByTestId('bulk-summary')).toHaveTextContent('3 Statements in 2 Entities');
    expect(within(dialog).getByText('GND-Konvertierung')).toBeInTheDocument();
    expect(within(dialog).getByText(/\(edit\.sta\.dnb\.de\) geschrieben/)).toBeInTheDocument();
  });

  it('requires typing LIVE before writing to the live instance', async () => {
    renderButton('live');
    fireEvent.click(screen.getByRole('button', { name: 'Update → LIVE' }));
    const dialog = await screen.findByRole('dialog');
    const ok = within(dialog).getByRole('button', { name: 'Jetzt nach LIVE schreiben' });
    expect(ok).toBeDisabled();
    fireEvent.change(within(dialog).getByPlaceholderText('LIVE'), { target: { value: 'LIVE' } });
    await waitFor(() => expect(ok).toBeEnabled());
  });

  it('writes entity by entity and continues after a conflict', async () => {
    const posted: string[] = [];
    const reply = (status: number, body: unknown) => ({
      ok: status < 400,
      status,
      json: async () => body,
    });
    global.fetch = jest.fn(async (_input: unknown, init?: RequestInit) => {
      const { plan } = JSON.parse(String(init?.body));
      posted.push(plan.entityId);
      return plan.entityId === 'Q11192'
        ? reply(409, { message: 'Q11192 changed since it was loaded' })
        : reply(200, { entityId: 'Q1', fromRevId: 7, toRevId: 8, operations: [] });
    }) as unknown as typeof fetch;
    const onFinished = renderButton('prod');
    fireEvent.click(screen.getByRole('button', { name: 'Update → PROD' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Jetzt nach PROD schreiben' }));

    const results = await within(dialog).findByTestId('bulk-results');
    await waitFor(() => expect(within(results).getByText(/r7 → r8/)).toBeInTheDocument());
    expect(posted).toEqual(['Q11192', 'Q1']);
    expect(within(results).getByText(/Konflikt: Q11192 changed/)).toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Schließen' }));
    expect(onFinished).toHaveBeenCalledWith([
      expect.objectContaining({ entityId: 'Q11192', status: 'error' }),
      expect.objectContaining({ entityId: 'Q1', status: 'success' }),
    ]);
  });
});
