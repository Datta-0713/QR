import { describe, it, expect } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ToastProvider } from '../../components/toast.jsx';
import { OwnerLoginPage } from './OwnerLoginPage.jsx';
import { apiError, findCalls, installFetchMock, jsonResponse } from '../../test/mock-fetch.js';

const OWNER = { id: 'owner1', name: 'Asha Kapoor', email: 'owner@example.com', active: true, createdAt: '2026-12-01T00:00:00.000Z' };

function renderLogin() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <MemoryRouter initialEntries={['/owner/login']}>
          <Routes>
            <Route path="/owner/login" element={<OwnerLoginPage />} />
            <Route path="/owner" element={<div>Owner dashboard stub</div>} />
          </Routes>
        </MemoryRouter>
      </ToastProvider>
    </QueryClientProvider>,
  );
}

describe('OwnerLoginPage', () => {
  it('signs an existing owner in, validating fields and sending the login payload', async () => {
    let signedIn = false;
    const { calls } = installFetchMock([
      { url: '/api/v1/auth/owner/status', reply: jsonResponse({ ownerExists: true, bootstrapSecretRequired: false }) },
      {
        url: '/api/v1/auth/owner/me',
        reply: () => (signedIn ? jsonResponse({ owner: OWNER }) : apiError(401, 'UNAUTHORIZED', 'Please sign in as the owner.')),
      },
      {
        method: 'POST',
        url: '/api/v1/auth/owner/login',
        reply: () => {
          signedIn = true;
          return jsonResponse({ owner: OWNER });
        },
      },
    ]);

    renderLogin();
    expect(await screen.findByRole('heading', { name: 'Welcome back.' })).toBeInTheDocument();
    // Setup-only fields must not be present in sign-in mode.
    expect(screen.queryByLabelText(/Restaurant name/)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Your name/)).not.toBeInTheDocument();

    // Client-side validation catches empty and malformed input before any request is sent.
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(screen.getByText('Enter a valid email address.')).toBeInTheDocument();
    expect(screen.getByText('Enter your password.')).toBeInTheDocument();
    expect(findCalls(calls, 'POST', '/api/v1/auth/owner/login')).toHaveLength(0);

    await userEvent.type(screen.getByLabelText(/Email address/), 'owner@example.com');
    await userEvent.type(screen.getByLabelText(/^Password/), 'OwnerPass!2345');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(await screen.findByText('Owner dashboard stub')).toBeInTheDocument();
    const [login] = findCalls(calls, 'POST', '/api/v1/auth/owner/login');
    expect(login.body).toEqual({ email: 'owner@example.com', password: 'OwnerPass!2345' });
  });

  it('runs first-time setup with the bootstrap secret and checks password length', async () => {
    const { calls } = installFetchMock([
      { url: '/api/v1/auth/owner/status', reply: jsonResponse({ ownerExists: false, bootstrapSecretRequired: true }) },
      { url: '/api/v1/auth/owner/me', reply: apiError(401, 'UNAUTHORIZED', 'Please sign in as the owner.') },
      { method: 'POST', url: '/api/v1/auth/owner/setup', reply: jsonResponse({ owner: OWNER }, { status: 201 }) },
    ]);

    renderLogin();
    expect(await screen.findByRole('heading', { name: 'Set up your restaurant.' })).toBeInTheDocument();
    expect(screen.getByLabelText(/Setup secret/)).toBeInTheDocument();

    await userEvent.type(screen.getByLabelText(/Your name/), 'Asha Kapoor');
    await userEvent.type(screen.getByLabelText(/Restaurant name/), 'Test Rasoi');
    await userEvent.type(screen.getByLabelText(/Email address/), 'owner@example.com');
    await userEvent.type(screen.getByLabelText(/^Password/), 'short');
    await userEvent.type(screen.getByLabelText(/Setup secret/), 'setup-secret-value');
    await userEvent.click(screen.getByRole('button', { name: 'Create owner account' }));

    expect(screen.getByText('Use at least 10 characters.')).toBeInTheDocument();
    expect(findCalls(calls, 'POST', '/api/v1/auth/owner/setup')).toHaveLength(0);

    await userEvent.clear(screen.getByLabelText(/^Password/));
    await userEvent.type(screen.getByLabelText(/^Password/), 'OwnerPass!2345');
    await userEvent.click(screen.getByRole('button', { name: 'Create owner account' }));

    expect(await screen.findByText('Owner dashboard stub')).toBeInTheDocument();
    const [setup] = findCalls(calls, 'POST', '/api/v1/auth/owner/setup');
    expect(setup.body).toEqual({
      name: 'Asha Kapoor',
      email: 'owner@example.com',
      password: 'OwnerPass!2345',
      restaurantName: 'Test Rasoi',
      bootstrapSecret: 'setup-secret-value',
    });
  });

  it('explains a locked account in plain language', async () => {
    installFetchMock([
      { url: '/api/v1/auth/owner/status', reply: jsonResponse({ ownerExists: true, bootstrapSecretRequired: false }) },
      { url: '/api/v1/auth/owner/me', reply: apiError(401, 'UNAUTHORIZED', 'Please sign in as the owner.') },
      { method: 'POST', url: '/api/v1/auth/owner/login', reply: apiError(423, 'ACCOUNT_LOCKED', 'Too many attempts. Try again later.') },
    ]);

    renderLogin();
    await screen.findByRole('heading', { name: 'Welcome back.' });
    await userEvent.type(screen.getByLabelText(/Email address/), 'owner@example.com');
    await userEvent.type(screen.getByLabelText(/^Password/), 'WrongPassword!1');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Too many attempts. This account is temporarily locked');
  });

  it('shows a retry state when the server cannot be reached', async () => {
    let reachable = false;
    const { calls } = installFetchMock([
      {
        url: '/api/v1/auth/owner/status',
        reply: () => (reachable ? jsonResponse({ ownerExists: true, bootstrapSecretRequired: false }) : new TypeError('offline')),
      },
      { url: '/api/v1/auth/owner/me', reply: () => apiError(401, 'UNAUTHORIZED', 'Please sign in as the owner.') },
    ]);

    renderLogin();
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Could not reach the restaurant server');
    reachable = true;
    await userEvent.click(screen.getByRole('button', { name: /Try again/ }));
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Welcome back.' })).toBeInTheDocument());
    expect(findCalls(calls, 'GET', '/api/v1/auth/owner/status').length).toBeGreaterThanOrEqual(2);
  });
});
