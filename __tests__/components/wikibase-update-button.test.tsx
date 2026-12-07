import React from 'react';
import '@testing-library/jest-dom';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { App } from 'antd';
import I18nProvider from 'next-translate/I18nProvider';
import { MemoryRouterProvider } from 'next-router-mock/MemoryRouterProvider';

import wikibaseDe from '../../locales/de/wikibase.json';
import { group, loadQ11192, move } from '../fixtures/wikibase/q11192';
import { buildEditPlan, type EditPlan } from '@/lib/wikibase/build-edit-plan';
import { WikibaseUpdateButton } from '@/features/entity/components/wikibase-update/wikibase-update-button';
import {
  TopBarCenterPortal,
  TopBarCenterSlotProvider,
  TopBarCenterSlotTarget,
} from '@/components/top-bar-center-slot';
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

const buildPlan = (instance: WikibaseInstance): EditPlan => {
  const { loaded, dataSource } = loadQ11192();
  group(dataSource, 'P7').statements[0].value = 'A';
  group(dataSource, 'P2').statements[0].value = 'Q2';
  move(group(dataSource, 'P693').statements, 3, 0);
  return buildEditPlan({ loaded: { ...loaded, instance }, dataSource });
};

const session = (username: string | null): WikibaseSessionState => ({
  username,
  checking: false,
  refresh: jest.fn(async () => username),
  login: jest.fn(async () => undefined),
  logout: jest.fn(async () => {}),
});

const renderButton = (plan: EditPlan, sessionState: WikibaseSessionState) =>
  render(
    <MemoryRouterProvider>
      <I18nProvider lang="de" namespaces={{ wikibase: wikibaseDe }}>
        <App>
          <WikibaseUpdateButton plan={plan} session={sessionState} onUpdated={() => {}} />
        </App>
      </I18nProvider>
    </MemoryRouterProvider>
  );

describe('WikibaseUpdateButton', () => {
  it('names the target instance and counts the operations', () => {
    renderButton(buildPlan('prod'), session('Farmer'));
    const button = screen.getByRole('button', { name: 'Update → PROD' });
    expect(button).toBeInTheDocument();
    expect(screen.getByText('3')).toBeInTheDocument();
  });

  it('reminds which instance is written to before confirming', async () => {
    renderButton(buildPlan('prod'), session('Farmer'));
    fireEvent.click(screen.getByRole('button', { name: 'Update → PROD' }));

    const dialog = await screen.findByRole('dialog');
    expect(
      within(dialog).getByText(
        'Achtung: Die Änderungen werden direkt in die Wikibase-Instanz PROD (edit.sta.dnb.de) geschrieben.'
      )
    ).toBeInTheDocument();
    const summary = within(dialog).getByTestId('update-plan-summary');
    expect(summary).toHaveTextContent('2 Claims inhaltlich geändert');
    expect(summary).toHaveTextContent(
      'P693: Reihenfolge geändert – ab Position 1 werden 6 Claims gelöscht und in neuer Reihenfolge neu angelegt'
    );
    expect(within(dialog).getByRole('button', { name: 'Jetzt nach PROD schreiben' })).toBeEnabled();
  });

  it('requires typing LIVE before writing to the live instance', async () => {
    renderButton(buildPlan('live'), session('Farmer'));
    fireEvent.click(screen.getByRole('button', { name: 'Update → LIVE' }));

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/\(sta\.dnb\.de\) geschrieben/)).toBeInTheDocument();
    const ok = within(dialog).getByRole('button', { name: 'Jetzt nach LIVE schreiben' });
    expect(ok).toBeDisabled();

    fireEvent.change(within(dialog).getByPlaceholderText('LIVE'), { target: { value: 'LIVE' } });
    await waitFor(() => expect(ok).toBeEnabled());
  });

  it('asks for the wiki login first when not logged in', async () => {
    renderButton(buildPlan('prod'), session(null));
    fireEvent.click(screen.getByRole('button', { name: 'Update → PROD' }));

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Im Wiki anmelden')).toBeInTheDocument();
    expect(within(dialog).getByText(/edit\.sta\.dnb\.de/)).toBeInTheDocument();
  });
});

describe('TopBarCenterPortal', () => {
  it('renders page content into the top bar center slot', () => {
    render(
      <TopBarCenterSlotProvider>
        <header>
          <TopBarCenterSlotTarget />
        </header>
        <main>
          <TopBarCenterPortal>
            <button type="button">Update</button>
          </TopBarCenterPortal>
        </main>
      </TopBarCenterSlotProvider>
    );
    const slot = screen.getByTestId('top-bar-center-slot');
    expect(within(slot).getByRole('button', { name: 'Update' })).toBeInTheDocument();
  });
});
