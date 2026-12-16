import { describe, it, expect, vi } from 'vitest';
import { render, screen, within, waitFor, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Outlet, Route, Routes, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ToastProvider } from '../../components/toast.jsx';
import { SalesPage } from './SalesPage.jsx';
import { findCalls, installFetchMock, jsonResponse } from '../../test/mock-fetch.js';
import { todayIsoDate } from '../../lib/format.js';

const SETTINGS = { timezone: 'Asia/Kolkata', receipt: { askAfterPayment: true }, tax: { enabled: false, gstRegistered: false } };
const TODAY = todayIsoDate('Asia/Kolkata');

function shiftDate(iso, days) {
  const date = new Date(`${iso}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function makeReport(overrides = {}) {
  return {
    period: 'TODAY',
    from: TODAY,
    to: TODAY,
    totals: {
      collectedTotalPaise: 64000,
      paidOrderCount: 2,
      totalUnits: 3,
      soldDishCount: 2,
      taxCollectedPaise: 0,
      discountTotalPaise: 0,
      hasSales: true,
    },
    paymentBreakdown: { CASH: 32000, UPI: 32000, CARD: 0, OTHER: 0 },
    daily: [
      { businessDate: TODAY, paidOrderCount: 2, collectedTotalPaise: 64000, paymentTotals: { CASH: 32000, UPI: 32000, CARD: 0 } },
    ],
    items: [
      { itemKey: 'dal', name: 'Dal Makhani', quantitySold: 2, salesPaise: 46000, sharePercent: 66.67, zeroSales: false },
      { itemKey: 'kulfi', name: 'Kesar Kulfi', quantitySold: 1, salesPaise: 18000, sharePercent: 33.33, zeroSales: false },
      { itemKey: 'laal', name: 'Laal Maas', quantitySold: 0, salesPaise: 0, sharePercent: 0, zeroSales: true },
    ],
    topSellers: [
      { itemKey: 'dal', name: 'Dal Makhani', quantitySold: 2, salesPaise: 46000, sharePercent: 66.67 },
      { itemKey: 'kulfi', name: 'Kesar Kulfi', quantitySold: 1, salesPaise: 18000, sharePercent: 33.33 },
    ],
    lowestSellers: [{ itemKey: 'laal', name: 'Laal Maas', quantitySold: 0, salesPaise: 0, sharePercent: 0 }],
    notes: {
      chart: 'Share of total dish units sold in this period.',
      collected: 'Collected counts paid tickets only.',
      lowest: 'Lowest 3 includes zero-sale active dishes.',
    },
    ...overrides,
  };
}

function LocationProbe() {
  const location = useLocation();
  return <output data-testid="location">{`${location.pathname}${location.search}`}</output>;
}

function renderSales(initialEntry = '/owner/sales') {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  render(
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <MemoryRouter initialEntries={[initialEntry]}>
          <Routes>
            <Route path="/owner" element={<Outlet context={{ settings: SETTINGS, refresh: () => {}, storage: {}, voice: {} }} />}>
              <Route path="sales" element={<SalesPage />} />
            </Route>
          </Routes>
          <LocationProbe />
        </MemoryRouter>
      </ToastProvider>
    </QueryClientProvider>,
  );
}

describe('SalesPage', () => {
  it('shows the unit share, top sellers and lowest sellers for today and keeps the period in the URL', async () => {
    const { calls } = installFetchMock([
      {
        url: (url) => url.startsWith('/api/v1/owner/sales?'),
        reply: (call) => {
          const period = new URL(call.url, 'http://localhost').searchParams.get('period');
          if (period === 'MONTHLY') {
            return jsonResponse(
              makeReport({ period: 'MONTHLY', from: shiftDate(TODAY, -10), to: TODAY, totals: { ...makeReport().totals, collectedTotalPaise: 120000 } }),
            );
          }
          return jsonResponse(makeReport({ period }));
        },
      },
    ]);

    renderSales();

    expect(await screen.findByRole('heading', { name: 'Top 3 sellers' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Lowest 3 sellers' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Unit share' })).toBeInTheDocument();
    // Collected amount and per-dish values are shown in rupees.
    expect(screen.getAllByText('₹640.00').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('₹460.00').length).toBeGreaterThanOrEqual(1);
    // The zero-sale dish is called out in the lowest sellers and the breakdown.
    expect(screen.getAllByText('0 sold').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('No sales')).toBeInTheDocument();
    expect(findCalls(calls, 'GET', '/api/v1/owner/sales?period=TODAY')).toHaveLength(1);
    // TODAY is the default, so it is omitted from the URL.
    expect(screen.getByTestId('location')).toHaveTextContent('/owner/sales');

    // Switching period updates the URL and refetches with that period.
    const periodGroup = screen.getByRole('group', { name: 'Sales period' });
    await userEvent.click(within(periodGroup).getByRole('button', { name: 'Monthly' }));
    await waitFor(() => expect(findCalls(calls, 'GET', '/api/v1/owner/sales?period=MONTHLY')).toHaveLength(1));
    expect(screen.getByTestId('location')).toHaveTextContent('/owner/sales?period=MONTHLY');
    expect(within(periodGroup).getByRole('button', { name: 'Monthly' })).toHaveAttribute('aria-pressed', 'true');
    expect((await screen.findAllByText('₹1,200.00')).length).toBeGreaterThanOrEqual(1);
  });

  it('asks for both dates when a custom range is opened without them, and makes no request', async () => {
    const { calls } = installFetchMock([
      {
        url: (url) => url.startsWith('/api/v1/owner/sales?'),
        reply: (call) => {
          const params = new URL(call.url, 'http://localhost').searchParams;
          return jsonResponse(makeReport({ period: params.get('period'), from: params.get('from') || TODAY, to: params.get('to') || TODAY }));
        },
      },
    ]);

    renderSales('/owner/sales?period=CUSTOM&from=&to=');
    expect(await screen.findByText('Choose both a start date and an end date for the custom range.')).toBeInTheDocument();
    expect(screen.getByText('Pick a date range')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sales PDF' })).toBeDisabled();
    expect(calls.filter((call) => call.url.startsWith('/api/v1/owner/sales?'))).toHaveLength(0);
  });

  it('validates a custom range on the client and only fetches a valid range', async () => {
    const { calls } = installFetchMock([
      {
        url: (url) => url.startsWith('/api/v1/owner/sales?'),
        reply: (call) => {
          const params = new URL(call.url, 'http://localhost').searchParams;
          return jsonResponse(makeReport({ period: params.get('period'), from: params.get('from') || TODAY, to: params.get('to') || TODAY }));
        },
      },
    ]);

    // Switching from Today to Custom seeds both dates with today's business date.
    renderSales();
    const periodGroup = screen.getByRole('group', { name: 'Sales period' });
    await screen.findByRole('heading', { name: 'Top 3 sellers' });
    await userEvent.click(within(periodGroup).getByRole('button', { name: 'Custom' }));
    const fromInput = await screen.findByLabelText('From');
    const toInput = screen.getByLabelText('To');
    expect(fromInput).toHaveValue(TODAY);
    expect(toInput).toHaveValue(TODAY);
    await waitFor(() =>
      expect(findCalls(calls, 'GET', `/api/v1/owner/sales?period=CUSTOM&from=${TODAY}&to=${TODAY}`)).toHaveLength(1),
    );

    // A start date after the end date is refused before any request is made.
    const tomorrow = shiftDate(TODAY, 1);
    fireEvent.change(fromInput, { target: { value: tomorrow } });
    expect(await screen.findByText('The start date must be on or before the end date.')).toBeInTheDocument();
    expect(screen.getByText('Pick a date range')).toBeInTheDocument();
    expect(
      calls.filter((call) => call.url.includes(`from=${tomorrow}`) && call.url.startsWith('/api/v1/owner/sales?')),
    ).toHaveLength(0);
    expect(screen.getByText(`/owner/sales?period=CUSTOM&from=${tomorrow}&to=${TODAY}`)).toBeInTheDocument();

    // Fixing the range to yesterday..today fetches again.
    const yesterday = shiftDate(TODAY, -1);
    fireEvent.change(fromInput, { target: { value: yesterday } });
    await waitFor(() =>
      expect(findCalls(calls, 'GET', `/api/v1/owner/sales?period=CUSTOM&from=${yesterday}&to=${TODAY}`)).toHaveLength(1),
    );
    expect(screen.queryByText('The start date must be on or before the end date.')).not.toBeInTheDocument();
  });

  it('downloads a PDF that matches the active period', async () => {
    const downloads = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function click() {
      downloads.push({ href: this.href, download: this.download });
    });
    URL.createObjectURL = vi.fn(() => 'blob:mock-sales');
    URL.revokeObjectURL = vi.fn();

    const { calls } = installFetchMock([
      { url: (url) => url.startsWith('/api/v1/owner/sales?'), reply: jsonResponse(makeReport({ period: 'MONTHLY' })) },
      {
        url: '/api/v1/owner/sales/report.pdf?period=MONTHLY',
        reply: jsonResponse('%PDF-1.4', {
          headers: { 'content-disposition': 'attachment; filename="food-qr-sales-monthly.pdf"', 'content-type': 'application/pdf' },
        }),
      },
    ]);

    renderSales('/owner/sales?period=MONTHLY');
    await screen.findByRole('heading', { name: 'Top 3 sellers' });
    await userEvent.click(screen.getByRole('button', { name: 'Sales PDF' }));

    await waitFor(() => expect(downloads).toHaveLength(1));
    expect(findCalls(calls, 'GET', '/api/v1/owner/sales/report.pdf?period=MONTHLY')).toHaveLength(1);
    expect(downloads[0].download).toBe('food-qr-sales-monthly.pdf');
    expect(downloads[0].href).toBe('blob:mock-sales');
    expect(await screen.findByText('Sales PDF downloaded for the selected range.')).toBeInTheDocument();
  });
});
