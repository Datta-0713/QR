import { describe, it, expect, vi } from 'vitest';
import { render, screen, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Outlet, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ToastProvider } from '../../components/toast.jsx';
import { OrdersPage } from './OrdersPage.jsx';
import { apiError, findCalls, installFetchMock, jsonResponse } from '../../test/mock-fetch.js';

const SETTINGS = {
  timezone: 'Asia/Kolkata',
  receipt: { askAfterPayment: true },
  tax: { enabled: false, gstRegistered: false },
};

const PAID_T1 = {
  id: 'order-paid',
  orderNumber: 'FQ-20261216-0001',
  tableId: 't1',
  tableLabel: 'Table 1',
  source: 'QR_CUSTOMER',
  paymentStatus: 'PAID',
  paymentMethod: 'CASH',
  kitchenStatus: 'SERVED',
  createdAt: '2026-12-16T05:10:00.000Z',
  paidAt: '2026-12-16T05:40:00.000Z',
  note: '',
  createdByName: '',
  totals: { totalPaise: 32000, taxPaise: 0, discountPaise: 0 },
  lines: [{ id: 'l1', name: 'Paneer Tikka', variantName: 'Full', quantity: 1, state: 'SERVED', totalPaise: 32000, note: '' }],
};

const UNPAID_T1 = {
  id: 'order-t1-unpaid',
  orderNumber: 'FQ-20261216-0002',
  tableId: 't1',
  tableLabel: 'Table 1',
  source: 'QR_CUSTOMER',
  paymentStatus: 'UNPAID',
  paymentMethod: null,
  kitchenStatus: 'NEW',
  createdAt: '2026-12-16T06:05:00.000Z',
  paidAt: null,
  note: 'Less spicy please',
  createdByName: '',
  totals: { totalPaise: 24000, taxPaise: 0, discountPaise: 0 },
  lines: [
    { id: 'l2', name: 'Dal Makhani', variantName: 'Regular', quantity: 1, state: 'NEW', totalPaise: 24000, note: '' },
    { id: 'l3', name: 'Masala Chaas', variantName: 'Glass', quantity: 1, state: 'CANCELLED', totalPaise: 0, note: '' },
  ],
};

const UNPAID_T2 = {
  id: 'order-t2-unpaid',
  orderNumber: 'FQ-20261216-0003',
  tableId: 't2',
  tableLabel: 'Table 2',
  source: 'WAITER_MANUAL',
  paymentStatus: 'UNPAID',
  paymentMethod: null,
  kitchenStatus: 'PREPARING',
  createdAt: '2026-12-16T06:20:00.000Z',
  paidAt: null,
  note: '',
  createdByName: 'Priya Nair',
  totals: { totalPaise: 16000, taxPaise: 0, discountPaise: 0 },
  lines: [{ id: 'l4', name: 'Kesar Kulfi', variantName: 'Cup', quantity: 1, state: 'PREPARING', totalPaise: 16000, note: '' }],
};

function renderOrders({ settings = SETTINGS } = {}) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const refresh = vi.fn();
  const view = render(
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <MemoryRouter initialEntries={['/owner/orders']}>
          <Routes>
            <Route path="/owner" element={<Outlet context={{ settings, refresh, storage: {}, voice: {} }} />}>
              <Route path="orders" element={<OrdersPage />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </ToastProvider>
    </QueryClientProvider>,
    { container: document.body.appendChild(document.createElement('div')) },
  );
  return { ...view, refresh, queryClient };
}

describe('OrdersPage', () => {
  it('groups tickets by table, keeps paid tickets green, and settles only the ticked ticket from one table', async () => {
    document.cookie = 'fq_csrf=csrf-owner-token; path=/';
    const { calls } = installFetchMock([
      { url: '/api/v1/owner/orders/today', reply: jsonResponse({ orders: [PAID_T1, UNPAID_T1, UNPAID_T2] }) },
      {
        method: 'POST',
        url: '/api/v1/owner/orders/mark-paid',
        reply: (call) =>
          jsonResponse({
            alreadyPaid: false,
            totalPaise: 16000,
            orders: [{ ...UNPAID_T2, paymentStatus: 'PAID', paymentMethod: call.body.paymentMethod }],
          }),
      },
    ]);

    renderOrders();

    const table1 = await screen.findByRole('region', { name: 'Tickets for Table 1' });
    expect(within(table1).getByText('FQ-20261216-0001')).toBeInTheDocument();
    expect(within(table1).getByText('FQ-20261216-0002')).toBeInTheDocument();
    // Paid tickets stay visible but cannot be selected.
    expect(within(table1).getByText('Paneer Tikka')).toBeInTheDocument();
    expect(screen.queryByRole('checkbox', { name: 'Select ticket FQ-20261216-0001' })).not.toBeInTheDocument();
    // Cancelled lines are struck through and labelled.
    expect(within(table1).getByText('Cancelled')).toBeInTheDocument();
    expect(within(table1).getByText(/Less spicy please/)).toBeInTheDocument();

    // Tick the unpaid ticket on Table 1.
    await userEvent.click(screen.getByRole('checkbox', { name: 'Select ticket FQ-20261216-0002' }));
    expect(screen.getByText('1 ticket · Table 1')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Settle selected' })).toBeInTheDocument();

    // Ticking a ticket from another table moves the selection and explains why.
    await userEvent.click(screen.getByRole('checkbox', { name: 'Select ticket FQ-20261216-0003' }));
    expect(await screen.findByText(/Selection moved to Table 2/)).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'Select ticket FQ-20261216-0003' })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Select ticket FQ-20261216-0002' })).not.toBeChecked();
    expect(screen.getByText('1 ticket · Table 2')).toBeInTheDocument();

    // Settle exactly that selected ticket, paying by UPI.
    await userEvent.click(screen.getByRole('button', { name: 'Settle selected' }));
    const dialog = await screen.findByRole('dialog', { name: 'Settle 1 selected ticket' });
    expect(within(dialog).getByText('FQ-20261216-0003')).toBeInTheDocument();
    expect(within(dialog).queryByText('FQ-20261216-0002')).not.toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('radio', { name: /UPI/ }));
    await userEvent.click(within(dialog).getByRole('button', { name: /Mark paid · ₹160\.00/ }));

    await waitFor(() => expect(findCalls(calls, 'POST', '/api/v1/owner/orders/mark-paid')).toHaveLength(1));
    const [post] = findCalls(calls, 'POST', '/api/v1/owner/orders/mark-paid');
    expect(post.body).toEqual({ tableId: 't2', orderIds: ['order-t2-unpaid'], paymentMethod: 'UPI' });
    expect(post.headers['X-CSRF-Token']).toBe('csrf-owner-token');

    // A single settled ticket gets a receipt prompt with Done and no Download all.
    expect(await screen.findByRole('heading', { name: 'Tickets settled' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Done' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Download all' })).not.toBeInTheDocument();
    // The selection bar is cleared after settling.
    expect(screen.queryByRole('button', { name: 'Settle selected' })).not.toBeInTheDocument();
  });

  it('shows the server error inside the settle dialog when a selected ticket changed in the meantime', async () => {
    const { calls } = installFetchMock([
      { url: '/api/v1/owner/orders/today', reply: jsonResponse({ orders: [UNPAID_T1] }) },
      {
        method: 'POST',
        url: '/api/v1/owner/orders/mark-paid',
        reply: apiError(409, 'ORDER_NOT_UNPAID', 'One of those tickets was already settled. Refresh and try again.'),
      },
    ]);

    renderOrders();
    await userEvent.click(await screen.findByRole('checkbox', { name: 'Select ticket FQ-20261216-0002' }));
    await userEvent.click(screen.getByRole('button', { name: 'Settle selected' }));
    const dialog = await screen.findByRole('dialog', { name: 'Settle 1 selected ticket' });
    await userEvent.click(within(dialog).getByRole('button', { name: /Mark paid/ }));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent('One of those tickets was already settled');
    expect(findCalls(calls, 'POST', '/api/v1/owner/orders/mark-paid')).toHaveLength(1);
    // Dialog stays open, no receipt prompt is shown.
    expect(screen.queryByRole('heading', { name: 'Tickets settled' })).not.toBeInTheDocument();
    // The orders are refreshed so the stale selection can be pruned.
    await waitFor(() => expect(findCalls(calls, 'GET', '/api/v1/owner/orders/today').length).toBeGreaterThanOrEqual(2));
  });

  it('shows an empty state when there are no tickets yet today', async () => {
    installFetchMock([{ url: '/api/v1/owner/orders/today', reply: jsonResponse({ orders: [] }) }]);
    renderOrders();
    expect(await screen.findByText('No tickets yet today')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Create a reception order' })).toBeInTheDocument();
  });
});
