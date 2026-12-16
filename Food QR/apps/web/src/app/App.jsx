import { useEffect } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter, Link, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { ToastProvider } from '../components/toast.jsx';
import { OwnerShell } from '../components/layout/OwnerShell.jsx';
import { LandingPage } from '../pages/LandingPage.jsx';
import { OwnerLoginPage } from '../pages/owner/OwnerLoginPage.jsx';
import { OverviewPage } from '../pages/owner/OverviewPage.jsx';
import { OrdersPage } from '../pages/owner/OrdersPage.jsx';
import { MenuPage } from '../pages/owner/MenuPage.jsx';
import { TablesPage } from '../pages/owner/TablesPage.jsx';
import { PreparationPage } from '../pages/owner/PreparationPage.jsx';
import { SalesPage } from '../pages/owner/SalesPage.jsx';
import { EmployeesPage } from '../pages/owner/EmployeesPage.jsx';
import { SettingsPage } from '../pages/owner/SettingsPage.jsx';
import { PublicOrderPage } from '../pages/public/PublicOrderPage.jsx';
import { BrandMark } from '../components/ui.jsx';

export function createQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 15_000,
        refetchOnWindowFocus: false,
        retry: (failureCount, error) => {
          const status = error?.status;
          return (status === 0 || status >= 500) && failureCount < 1;
        },
      },
    },
  });
}

function NotFoundPage() {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center bg-canvas px-6 text-center">
      <BrandMark size="lg" />
      <p className="section-label mt-6">404</p>
      <h1 className="mt-2 font-display text-4xl tracking-[-0.02em] text-ink">This table isn’t on the floor plan.</h1>
      <p className="mt-3 max-w-md text-[14.5px] leading-relaxed text-muted">
        The page you were looking for does not exist. Scan the QR code on your table to order, or head back to the home page.
      </p>
      <Link
        to="/"
        className="mt-6 inline-flex h-11 items-center justify-center rounded-xl bg-brand px-5 text-sm font-semibold text-white transition hover:bg-brand-dark"
      >
        Back to home
      </Link>
    </div>
  );
}

function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo?.({ top: 0 });
  }, [pathname]);
  return null;
}

const queryClient = createQueryClient();

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <BrowserRouter>
          <ScrollToTop />
          <Routes>
            <Route path="/" element={<LandingPage />} />
            <Route path="/owner/login" element={<OwnerLoginPage />} />
            <Route path="/owner" element={<OwnerShell />}>
              <Route index element={<OverviewPage />} />
              <Route path="orders" element={<OrdersPage />} />
              <Route path="menu" element={<MenuPage />} />
              <Route path="tables" element={<TablesPage />} />
              <Route path="preparation" element={<PreparationPage />} />
              <Route path="sales" element={<SalesPage />} />
              <Route path="employees" element={<EmployeesPage />} />
              <Route path="settings" element={<SettingsPage />} />
              <Route path="*" element={<Navigate to="/owner" replace />} />
            </Route>
            <Route path="/q/:token" element={<PublicOrderPage />} />
            <Route path="*" element={<NotFoundPage />} />
          </Routes>
        </BrowserRouter>
      </ToastProvider>
    </QueryClientProvider>
  );
}
