import { useEffect, useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, ChefHat, Eye, EyeOff, Leaf, LockKeyhole, ReceiptText, ShieldCheck, Sparkles } from 'lucide-react';
import { api, errorMessage } from '../../lib/api.js';
import { BrandMark, Button, Field, InlineAlert, Input, Spinner } from '../../components/ui.jsx';
import { useToast } from '../../components/toast.jsx';

function BrandPanel() {
  return (
    <aside className="relative hidden overflow-hidden bg-[#163329] text-[#F3EDDF] lg:flex lg:flex-col lg:justify-between lg:p-12">
      <div aria-hidden="true" className="pointer-events-none absolute inset-0">
        <div className="absolute -right-24 -top-24 h-96 w-96 rounded-full bg-[#2E7A59]/40 blur-3xl" />
        <div className="absolute -bottom-32 -left-20 h-96 w-96 rounded-full bg-[#D99536]/20 blur-3xl" />
        <svg className="absolute inset-0 h-full w-full opacity-[0.07]" xmlns="http://www.w3.org/2000/svg">
          <defs>
            <pattern id="leafgrid" width="56" height="56" patternUnits="userSpaceOnUse">
              <path d="M8 40c12-18 30-20 40-12-8 16-26 20-40 12Z" fill="none" stroke="#F3EDDF" strokeWidth="1.2" />
              <circle cx="48" cy="10" r="1.6" fill="#F3EDDF" />
            </pattern>
          </defs>
          <rect width="100%" height="100%" fill="url(#leafgrid)" />
        </svg>
      </div>

      <div className="relative">
        <div className="flex items-center gap-3">
          <BrandMark size="lg" />
          <div>
            <p className="font-display text-2xl leading-none tracking-[-0.01em]">Food QR</p>
            <p className="mt-1 text-[12px] font-medium uppercase tracking-[0.16em] text-[#B9CDBF]">Restaurant service, simplified</p>
          </div>
        </div>
      </div>

      <div className="relative my-10 max-w-md">
        <p className="mb-4 inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/[0.06] px-3 py-1.5 text-[12px] font-semibold text-[#D8E7DC]">
          <Leaf className="h-3.5 w-3.5 text-[#E5B567]" aria-hidden="true" /> One calm place for the whole service
        </p>
        <h2 className="font-display text-[42px] leading-[1.08] tracking-[-0.02em] xl:text-[48px]">
          Run the dining room, not the chaos.
        </h2>
        <p className="mt-5 text-[15px] leading-relaxed text-[#C6D6CA]">
          Guests scan the table QR, the kitchen sees every ticket, waiters edit before the stove starts, and you settle only the tickets you select.
        </p>

        <div className="mt-9 space-y-3">
          {[
            { icon: ReceiptText, title: 'Tickets, not table tabs', text: 'Every checkout is its own ticket. Settle any combination of unpaid tickets.' },
            { icon: ChefHat, title: 'Kitchen and floor in step', text: 'New → Preparing → Ready → Served, with Hindi voice callouts.' },
            { icon: Sparkles, title: 'Daily prepared-dish limits', text: 'Set how much is prepared today; reservations are atomic.' },
          ].map((item) => (
            <div key={item.title} className="flex items-start gap-3 rounded-2xl border border-white/10 bg-white/[0.05] px-4 py-3.5 backdrop-blur-sm">
              <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/10 text-[#E7BC74]">
                <item.icon className="h-[18px] w-[18px]" aria-hidden="true" />
              </span>
              <div>
                <p className="text-sm font-semibold text-[#F6F1E6]">{item.title}</p>
                <p className="mt-0.5 text-[12.5px] leading-relaxed text-[#B8CCC0]">{item.text}</p>
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="relative flex items-center gap-2 text-[12.5px] text-[#9FB6A8]">
        <ShieldCheck className="h-4 w-4" aria-hidden="true" />
        Single-restaurant workspace · No customer accounts · No payment gateway
      </div>
    </aside>
  );
}

export function OwnerLoginPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const toast = useToast();
  const statusQuery = useQuery({ queryKey: ['auth', 'owner-status'], queryFn: () => api('/auth/owner/status'), retry: false, staleTime: 0 });
  const meQuery = useQuery({ queryKey: ['owner', 'me'], queryFn: () => api('/auth/owner/me'), retry: false, staleTime: 0 });

  const setupMode = statusQuery.data?.ownerExists === false;
  const [form, setForm] = useState({ name: '', email: '', password: '', restaurantName: '', bootstrapSecret: '' });
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});

  useEffect(() => {
    document.title = 'Owner sign in · Food QR';
  }, []);

  if (meQuery.data?.owner) return <Navigate to="/owner" replace />;

  const update = (key) => (event) => {
    setForm((old) => ({ ...old, [key]: event.target.value }));
    if (fieldErrors[key]) setFieldErrors((old) => ({ ...old, [key]: undefined }));
    if (error) setError('');
  };

  const validate = () => {
    const errors = {};
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) errors.email = 'Enter a valid email address.';
    if (!form.password) errors.password = 'Enter your password.';
    if (setupMode) {
      if (form.name.trim().length < 2) errors.name = 'Enter your name.';
      if (form.restaurantName.trim().length < 2) errors.restaurantName = 'Enter the restaurant name.';
      if (form.password.length < 10) errors.password = 'Use at least 10 characters.';
      if (statusQuery.data?.bootstrapSecretRequired && !form.bootstrapSecret) errors.bootstrapSecret = 'Enter the setup secret configured on the server.';
    }
    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const onSubmit = async (event) => {
    event.preventDefault();
    if (submitting || !validate()) return;
    setSubmitting(true);
    setError('');
    try {
      const payload = setupMode
        ? {
            name: form.name.trim(),
            email: form.email.trim(),
            password: form.password,
            restaurantName: form.restaurantName.trim(),
            ...(statusQuery.data?.bootstrapSecretRequired ? { bootstrapSecret: form.bootstrapSecret } : {}),
          }
        : { email: form.email.trim(), password: form.password };
      const data = await api(setupMode ? '/auth/owner/setup' : '/auth/owner/login', { method: 'POST', body: payload });
      queryClient.setQueryData(['owner', 'me'], { owner: data.owner });
      queryClient.setQueryDefaults(['owner'], { staleTime: 0 });
      await queryClient.invalidateQueries({ queryKey: ['owner'] });
      await queryClient.invalidateQueries({ queryKey: ['auth', 'owner-status'] });
      toast.success(setupMode ? 'Owner account created. Welcome to Food QR.' : `Welcome back, ${data.owner.name.split(' ')[0]}.`);
      navigate('/owner', { replace: true });
    } catch (submitError) {
      const code = submitError?.code;
      if (code === 'ACCOUNT_LOCKED') setError('Too many attempts. This account is temporarily locked — please wait and try again.');
      else if (code === 'BOOTSTRAP_SECRET_REQUIRED' || code === 'BOOTSTRAP_SECRET_INVALID') setError('The setup secret is missing or incorrect.');
      else if (code === 'OWNER_ALREADY_EXISTS') {
        setError('An owner account already exists. Reload the page to sign in instead.');
        queryClient.invalidateQueries({ queryKey: ['auth', 'owner-status'] });
      } else if (code === 'RATE_LIMITED') setError('Too many attempts from this connection. Please wait a minute and try again.');
      else setError(errorMessage(submitError));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-dvh bg-canvas lg:grid lg:grid-cols-[minmax(0,1.02fr)_minmax(0,1fr)]">
      <BrandPanel />

      <main className="flex min-h-dvh flex-col px-5 py-7 sm:px-10 lg:overflow-y-auto lg:px-14 lg:py-12">
        <div className="mb-8 flex items-center justify-between lg:hidden">
          <div className="flex items-center gap-2.5">
            <BrandMark />
            <span className="font-display text-xl tracking-[-0.01em] text-ink">Food QR</span>
          </div>
          <span className="rounded-full bg-cream px-3 py-1 text-[11.5px] font-semibold text-muted">Owner console</span>
        </div>

        <div className="mx-auto flex w-full max-w-[420px] flex-1 flex-col justify-center">
          {statusQuery.isLoading ? (
            <div className="flex flex-col items-center justify-center gap-3 py-20 text-sm text-muted">
              <Spinner className="h-6 w-6" />
              Checking your restaurant…
            </div>
          ) : statusQuery.isError ? (
            <InlineAlert tone="danger" title="Could not reach the restaurant server">
              {errorMessage(statusQuery.error)}
              <div className="mt-2">
                <Button size="sm" variant="secondary" onClick={() => statusQuery.refetch()}>
                  Try again
                </Button>
              </div>
            </InlineAlert>
          ) : (
            <>
              <p className="section-label mb-3">{setupMode ? 'First-time setup' : 'Owner console'}</p>
              <h1 className="font-display text-[34px] leading-[1.08] tracking-[-0.02em] text-ink sm:text-[40px]">
                {setupMode ? 'Set up your restaurant.' : 'Welcome back.'}
              </h1>
              <p className="mt-3 text-[14.5px] leading-relaxed text-muted">
                {setupMode
                  ? 'Create the single owner account for this workspace. You can add your menu, tables and staff right after.'
                  : 'Sign in to see today’s tickets, the kitchen board, prepared-dish limits and sales.'}
              </p>

              {error ? (
                <InlineAlert tone="danger" className="mt-6">
                  {error}
                </InlineAlert>
              ) : null}

              <form onSubmit={onSubmit} noValidate className="mt-7 space-y-4" aria-label={setupMode ? 'Create owner account' : 'Owner sign in'}>
                {setupMode ? (
                  <>
                    <Field label="Your name" htmlFor="owner-name" required error={fieldErrors.name}>
                      <Input id="owner-name" name="name" autoComplete="name" placeholder="e.g. Aarav Mehta" value={form.name} onChange={update('name')} invalid={Boolean(fieldErrors.name)} />
                    </Field>
                    <Field label="Restaurant name" htmlFor="restaurant-name" required error={fieldErrors.restaurantName}>
                      <Input id="restaurant-name" name="restaurantName" autoComplete="organization" placeholder="e.g. Noorbagh Kitchen" value={form.restaurantName} onChange={update('restaurantName')} invalid={Boolean(fieldErrors.restaurantName)} />
                    </Field>
                  </>
                ) : null}

                <Field label="Email address" htmlFor="owner-email" required error={fieldErrors.email}>
                  <Input id="owner-email" name="email" type="email" inputMode="email" autoComplete="username" placeholder="owner@restaurant.com" value={form.email} onChange={update('email')} invalid={Boolean(fieldErrors.email)} />
                </Field>

                <Field
                  label="Password"
                  htmlFor="owner-password"
                  required
                  error={fieldErrors.password}
                  hint={setupMode ? 'At least 10 characters. Use a phrase you do not reuse elsewhere.' : undefined}
                >
                  <div className="relative">
                    <Input
                      id="owner-password"
                      name="password"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete={setupMode ? 'new-password' : 'current-password'}
                      placeholder={setupMode ? 'Create a strong password' : 'Enter your password'}
                      value={form.password}
                      onChange={update('password')}
                      invalid={Boolean(fieldErrors.password)}
                      className="pr-12"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((value) => !value)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-2 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-lg text-muted transition hover:bg-cream hover:text-ink"
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" aria-hidden="true" /> : <Eye className="h-4 w-4" aria-hidden="true" />}
                    </button>
                  </div>
                </Field>

                {setupMode && statusQuery.data?.bootstrapSecretRequired ? (
                  <Field label="Setup secret" htmlFor="bootstrap-secret" required error={fieldErrors.bootstrapSecret} hint="The OWNER_BOOTSTRAP_SECRET value configured on the server.">
                    <Input id="bootstrap-secret" name="bootstrapSecret" type="password" autoComplete="off" value={form.bootstrapSecret} onChange={update('bootstrapSecret')} invalid={Boolean(fieldErrors.bootstrapSecret)} />
                  </Field>
                ) : null}

                <Button type="submit" size="lg" loading={submitting} iconRight={setupMode ? undefined : ArrowRight} className="mt-2 w-full">
                  {setupMode ? 'Create owner account' : 'Sign in'}
                </Button>
              </form>

              {setupMode ? (
                <p className="mt-5 flex items-start gap-2 text-[12.5px] leading-relaxed text-muted">
                  <LockKeyhole className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  There is no public sign-up. This setup screen disappears as soon as the owner account exists.
                </p>
              ) : (
                <p className="mt-6 rounded-xl border border-line bg-white/60 px-3.5 py-3 text-[12.5px] leading-relaxed text-muted">
                  <span className="font-semibold text-ink">Staff?</span> Chefs and waiters use the Food QR employee app with their employee code and 6-digit PIN — not this screen.
                </p>
              )}

              {import.meta.env.DEV && setupMode === false ? (
                <p className="mt-4 text-center text-[12px] leading-relaxed text-muted">
                  Running the local demo? The generated owner password is saved in <code className="rounded bg-cream px-1.5 py-0.5 text-[11px] text-ink">demo-credentials.local.txt</code>.
                </p>
              ) : null}
            </>
          )}
        </div>

        <footer className="mx-auto mt-10 flex w-full max-w-[420px] flex-wrap items-center justify-between gap-2 text-[12px] text-muted">
          <span>© {new Date().getFullYear()} Food QR</span>
          <a href="/" className="font-medium text-brand-dark underline-offset-2 hover:underline">
            Back to home
          </a>
        </footer>
      </main>
    </div>
  );
}
