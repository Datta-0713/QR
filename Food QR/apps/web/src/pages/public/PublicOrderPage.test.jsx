import { describe, it, expect } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ToastProvider } from '../../components/toast.jsx';
import { PublicOrderPage } from './PublicOrderPage.jsx';
import { apiError, findCalls, installFetchMock, jsonResponse } from '../../test/mock-fetch.js';

function makeMenu() {
  return {
    restaurant: { name: 'Noorbagh Kitchen', logo: null, address: '14, Lodhi Colony Market, New Delhi 110003' },
    table: { id: 't1', label: 'Table 1' },
    businessDate: '2026-12-16',
    tax: { enabled: false, gstRegistered: false, pricesIncludeTax: false },
    categories: [
      {
        id: 'c-mains',
        name: 'Mains',
        items: [
          {
            id: 'dish-dal',
            name: 'Dal Makhani',
            description: 'Slow cooked overnight on charcoal with white butter.',
            categoryId: 'c-mains',
            foodType: 'VEG',
            images: [],
            dishAvailable: true,
            manualOutOfStock: false,
            variants: [
              { id: 'v-dal-reg', name: 'Regular', pricePaise: 32000, consumptionAmount: 1, available: true, availableQuantity: 2 },
              { id: 'v-dal-fam', name: 'Family', pricePaise: 56000, consumptionAmount: 2, available: false, availableQuantity: 0 },
              { id: 'v-dal-extra', name: 'Extra gravy', pricePaise: 6000, consumptionAmount: 0, available: true, availableQuantity: null },
            ],
          },
          {
            id: 'dish-laal',
            name: 'Laal Maas',
            description: 'Rajasthani mutton curry with Mathania chillies.',
            categoryId: 'c-mains',
            foodType: 'NON_VEG',
            images: [],
            dishAvailable: true,
            manualOutOfStock: true,
            variants: [{ id: 'v-laal-half', name: 'Half', pricePaise: 42000, consumptionAmount: 1, available: false, availableQuantity: 0 }],
          },
        ],
      },
    ],
    generatedAt: '2026-12-16T06:00:00.000Z',
  };
}

const MENU_URL = '/api/v1/public/qr/tok-good/menu';
const ORDER_URL = '/api/v1/public/qr/tok-good/orders';

function renderPublic(entry = '/q/tok-good') {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  render(
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <MemoryRouter initialEntries={[entry]}>
          <Routes>
            <Route path="/q/:token" element={<PublicOrderPage />} />
            <Route path="/" element={<div>Food QR home</div>} />
          </Routes>
        </MemoryRouter>
      </ToastProvider>
    </QueryClientProvider>,
  );
}

const CONFIRMED_ORDER = {
  id: 'o1',
  orderNumber: 'FQ-20261216-0009',
  tableLabel: 'Table 1',
  lines: [{ name: 'Dal Makhani', variantName: 'Regular', quantity: 1, note: 'Less spicy', totalPaise: 32000 }],
  note: 'Bring together',
  totalPaise: 32000,
  taxPaise: 0,
};

describe('PublicOrderPage', () => {
  it('shows today’s availability and sends a cart order with line notes, order note and an idempotency key', async () => {
    document.title = 'Food QR';
    const { calls } = installFetchMock([
      { url: MENU_URL, reply: jsonResponse(makeMenu()) },
      { method: 'POST', url: ORDER_URL, reply: jsonResponse({ order: CONFIRMED_ORDER }, { status: 201 }) },
    ]);

    renderPublic();

    expect(await screen.findByRole('heading', { name: 'What would you like today?' })).toBeInTheDocument();
    expect(document.title).toBe('Noorbagh Kitchen · Table 1 menu');

    // Availability labels: remaining stock, sold-out portions and unavailable dishes.
    expect(screen.getByText('Only 2 left today')).toBeInTheDocument();
    expect(screen.getAllByText('Sold out').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('Not available today').length).toBeGreaterThanOrEqual(1);
    // The sold-out portion and the unavailable dish cannot be added.
    expect(screen.queryByRole('button', { name: 'Add Dal Makhani Family to your order' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add Laal Maas Half to your order' })).not.toBeInTheDocument();
    // An untracked portion has no stock text and can be added.
    expect(screen.getByRole('button', { name: 'Add Dal Makhani Extra gravy to your order' })).toBeEnabled();

    await userEvent.click(screen.getByRole('button', { name: 'Add Dal Makhani Regular to your order' }));

    // Sticky cart bar appears once something is in the cart.
    const viewOrder = await screen.findByRole('button', { name: /View order/ });
    expect(viewOrder).toHaveTextContent('1 dish in your order');
    expect(viewOrder).toHaveTextContent('Estimated ₹320.00 · Table 1');
    await userEvent.click(viewOrder);

    const sheet = await screen.findByRole('dialog');
    await userEvent.type(within(sheet).getByLabelText('Note for Dal Makhani Regular'), 'Less spicy');
    await userEvent.type(within(sheet).getByLabelText(/Note for the whole order/), 'Bring together');
    await userEvent.click(within(sheet).getByRole('button', { name: 'Send order to kitchen' }));

    expect(await screen.findByRole('heading', { name: 'Your ticket is with the team' })).toBeInTheDocument();
    expect(screen.getByText(/Ticket FQ-20261216-0009/)).toBeInTheDocument();
    expect(findCalls(calls, 'POST', ORDER_URL)).toHaveLength(1);
    const [post] = findCalls(calls, 'POST', ORDER_URL);
    expect(typeof post.body.idempotencyKey).toBe('string');
    expect(post.body.idempotencyKey.length).toBeGreaterThan(10);
    expect(post.body.items).toEqual([{ menuItemId: 'dish-dal', variantId: 'v-dal-reg', quantity: 1, note: 'Less spicy' }]);
    expect(post.body.note).toBe('Bring together');
    // Public ordering is credential-free: no CSRF header.
    expect(post.headers['X-CSRF-Token']).toBeUndefined();

    // Ordering more returns to a clean menu with an empty cart.
    await userEvent.click(screen.getByRole('button', { name: 'Order something more' }));
    expect(await screen.findByRole('heading', { name: 'What would you like today?' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /View order/ })).not.toBeInTheDocument();
  });

  it('retries a failed send with the same idempotency key, and uses a new key once the cart changes', async () => {
    let attempts = 0;
    const { calls } = installFetchMock([
      { url: MENU_URL, reply: jsonResponse(makeMenu()) },
      {
        method: 'POST',
        url: ORDER_URL,
        reply: () => {
          attempts += 1;
          if (attempts <= 2) throw new TypeError('Failed to fetch');
          return jsonResponse({ order: CONFIRMED_ORDER }, { status: 201 });
        },
      },
    ]);

    renderPublic();
    await screen.findByRole('heading', { name: 'What would you like today?' });
    await userEvent.click(screen.getByRole('button', { name: 'Add Dal Makhani Regular to your order' }));
    await userEvent.click(await screen.findByRole('button', { name: /View order/ }));
    const sheet = await screen.findByRole('dialog');

    // First attempt fails at the network level; the cart and error stay visible.
    await userEvent.click(within(sheet).getByRole('button', { name: 'Send order to kitchen' }));
    expect(await within(sheet).findByRole('alert')).toHaveTextContent('Could not reach the restaurant server');
    expect(within(sheet).getByText('Dal Makhani')).toBeInTheDocument();

    // Retrying the identical cart reuses the key so the server can dedupe a double tap.
    await userEvent.click(within(sheet).getByRole('button', { name: 'Send order to kitchen' }));
    await waitFor(() => expect(findCalls(calls, 'POST', ORDER_URL)).toHaveLength(2));
    let posts = findCalls(calls, 'POST', ORDER_URL);
    expect(posts[1].body.idempotencyKey).toBe(posts[0].body.idempotencyKey);
    // Wait for the second attempt to settle before changing the cart.
    await waitFor(() => expect(within(sheet).getByRole('button', { name: 'Send order to kitchen' })).toBeEnabled());
    expect(within(sheet).getByRole('alert')).toHaveTextContent('Could not reach the restaurant server');

    // Changing the cart creates a new attempt and therefore a new key.
    await userEvent.type(within(sheet).getByLabelText(/Note for the whole order/), 'Extra raita');
    await userEvent.click(within(sheet).getByRole('button', { name: 'Send order to kitchen' }));
    expect(await screen.findByRole('heading', { name: 'Your ticket is with the team' })).toBeInTheDocument();
    posts = findCalls(calls, 'POST', ORDER_URL);
    expect(posts).toHaveLength(3);
    expect(posts[2].body.idempotencyKey).not.toBe(posts[0].body.idempotencyKey);
    expect(posts[2].body.note).toBe('Extra raita');
  });

  it('shows a clear message when a portion sells out while the order is being sent', async () => {
    let menuServed = 0;
    installFetchMock([
      {
        url: MENU_URL,
        reply: () => {
          menuServed += 1;
          return jsonResponse(makeMenu());
        },
      },
      {
        method: 'POST',
        url: ORDER_URL,
        reply: apiError(409, 'ITEM_UNAVAILABLE', 'Dal Makhani Regular just sold out for today.'),
      },
    ]);

    renderPublic();
    await screen.findByRole('heading', { name: 'What would you like today?' });
    await userEvent.click(screen.getByRole('button', { name: 'Add Dal Makhani Regular to your order' }));
    await userEvent.click(await screen.findByRole('button', { name: /View order/ }));
    const sheet = await screen.findByRole('dialog');
    await userEvent.click(within(sheet).getByRole('button', { name: 'Send order to kitchen' }));

    expect(await within(sheet).findByRole('alert')).toHaveTextContent('Dal Makhani Regular just sold out for today.');
    // The menu is refreshed so the sold-out portion disappears from the cart.
    await waitFor(() => expect(menuServed).toBeGreaterThanOrEqual(2));
  });

  it('shows the invalid-QR screen when the code is not active', async () => {
    installFetchMock([{ url: '/api/v1/public/qr/tok-dead/menu', reply: apiError(404, 'QR_INVALID', 'This QR code is not active.') }]);
    renderPublic('/q/tok-dead');
    expect(await screen.findByRole('heading', { name: /This QR code isn/ })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'What would you like today?' })).not.toBeInTheDocument();
  });
});
