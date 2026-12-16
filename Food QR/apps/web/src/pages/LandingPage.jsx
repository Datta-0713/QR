import { Link } from 'react-router-dom';
import { useEffect } from 'react';
import {
  ArrowRight,
  BadgeIndianRupee,
  ChartColumn,
  Check,
  ChefHat,
  ClipboardList,
  ConciergeBell,
  Flame,
  Printer,
  QrCode,
  ShieldCheck,
  Smartphone,
  Sparkles,
  UtensilsCrossed,
  Volume2,
} from 'lucide-react';
import { BrandMark, FoodMark } from '../components/ui.jsx';
import { formatMoney } from '../lib/format.js';

function BoardPreview() {
  const tickets = [
    { table: 'Table 2', source: 'QR order', state: 'New', tone: 'amber', lines: ['1 × Butter Chicken (Half)', '2 × Garlic Naan'], total: 21400 },
    { table: 'Table 5', source: 'Waiter order', state: 'Preparing', tone: 'blue', lines: ['1 × Murgh Dum Biryani', '1 × Sweet Lassi'], total: 50000 },
    { table: 'Table 1', source: 'QR order', state: 'Served', tone: 'success', lines: ['1 × Dal Makhani (Full)', '1 × Butter Naan (4 pcs)'], total: 46000, paid: true },
  ];
  const toneClass = {
    amber: 'bg-amber-soft text-amber-deep ring-[#F2DCB2]',
    blue: 'bg-info-soft text-info ring-[#CEDEEA]',
    success: 'bg-success-soft text-success-dark ring-[#C7DFD0]',
  };
  return (
    <div className="relative">
      <div aria-hidden="true" className="absolute -inset-6 -z-10 rounded-[40px] bg-[radial-gradient(closest-side,rgba(230,74,50,.14),transparent)]" />
      <div className="rounded-[28px] border border-line bg-cream p-3 shadow-lift sm:p-4">
        <div className="rounded-[22px] border border-white/70 bg-canvas p-4 sm:p-5">
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="section-label">Today’s service</p>
              <p className="mt-1 font-display text-[22px] leading-none tracking-[-0.01em] text-ink">Noorbagh Kitchen</p>
            </div>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-2.5 py-1 text-[11.5px] font-semibold text-ink-soft">
              <span className="h-2 w-2 rounded-full bg-success" /> Live
            </span>
          </div>

          <div className="mt-4 grid grid-cols-3 gap-2.5">
            {[
              { label: 'Collected', value: formatMoney(206000, { compact: true }), tone: 'text-success-dark' },
              { label: 'Outstanding', value: formatMoney(252000, { compact: true }), tone: 'text-amber-deep' },
              { label: 'Open tickets', value: '5', tone: 'text-ink' },
            ].map((stat) => (
              <div key={stat.label} className="rounded-2xl border border-line bg-surface px-3 py-3">
                <p className="text-[11px] font-medium text-muted">{stat.label}</p>
                <p className={`tabular mt-1 text-[20px] font-extrabold leading-none tracking-[-0.02em] sm:text-[23px] ${stat.tone}`}>{stat.value}</p>
              </div>
            ))}
          </div>

          <div className="mt-4 space-y-2.5">
            {tickets.map((ticket) => (
              <div key={ticket.table} className={`rounded-2xl border bg-surface px-3.5 py-3 ${ticket.paid ? 'border-[#C7DFD0] bg-success-soft/50' : 'border-line'}`}>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="truncate text-[13.5px] font-bold text-ink">{ticket.table}</span>
                    <span className="truncate text-[11.5px] text-muted">{ticket.source}</span>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    {ticket.paid ? (
                      <span className="rounded-full bg-success-soft px-2 py-0.5 text-[10.5px] font-bold text-success-dark ring-1 ring-inset ring-[#C7DFD0]">Paid</span>
                    ) : null}
                    <span className={`rounded-full px-2 py-0.5 text-[10.5px] font-bold ring-1 ring-inset ${toneClass[ticket.tone]}`}>{ticket.state}</span>
                  </div>
                </div>
                <div className="mt-2 flex items-end justify-between gap-3">
                  <ul className="min-w-0 space-y-0.5 text-[12px] leading-snug text-ink-soft">
                    {ticket.lines.map((line) => (
                      <li key={line} className="truncate">
                        {line}
                      </li>
                    ))}
                  </ul>
                  <span className="tabular shrink-0 text-[13px] font-bold text-ink">{formatMoney(ticket.total)}</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
      <p className="mt-3 text-center text-[11.5px] text-muted">Illustrative product preview — your restaurant’s real tickets appear here.</p>
    </div>
  );
}

const FLOW = [
  {
    icon: QrCode,
    step: '01',
    title: 'Guests scan and order',
    text: 'Each table has its own QR. Guests browse today’s actually-available dishes, pick portions and send a ticket — no app, no account, no phone number.',
  },
  {
    icon: ChefHat,
    step: '02',
    title: 'The kitchen moves the ticket',
    text: 'New tickets appear on the chef screen with a Hindi voice callout. Chefs start preparing and mark portions ready; waiters see the ready queue.',
  },
  {
    icon: ConciergeBell,
    step: '03',
    title: 'The floor stays in control',
    text: 'Waiters can edit quantities or cancel a dish only before preparation starts. So the kitchen never cooks a change it hasn’t seen, and stock is released exactly once.',
  },
  {
    icon: BadgeIndianRupee,
    step: '04',
    title: 'Settle only what you select',
    text: 'Every checkout is its own ticket, grouped by table. Pick any unpaid combination, choose cash, UPI, card or other, and receipts become available.',
  },
];

const FEATURES = [
  {
    icon: ClipboardList,
    title: 'Daily preparation limits',
    text: 'Set how many plates or how much curry is prepared today. Each accepted order reserves atomically; owners can override today’s number, never below what is already reserved.',
  },
  {
    icon: ChartColumn,
    title: 'Sales you can actually read',
    text: 'Today, week, month, quarter, half-year, year, lifetime or a custom range. One unit-share chart, Top 3 and Lowest 3 on the same page, and a matching PDF report.',
  },
  {
    icon: Smartphone,
    title: 'A staff app without money',
    text: 'Chefs and waiters sign in with an employee code, a 6-digit PIN and their role. Their screens never receive prices, payment status, GST or sales figures.',
  },
  {
    icon: Volume2,
    title: 'Hindi callouts on the floor',
    text: 'New orders, ready dishes and cancellations are announced in natural Hindi on the device — with duplicate-safe event IDs so reconnects never repeat a callout.',
  },
  {
    icon: Printer,
    title: 'Printable QR, honest receipts',
    text: 'Download or print a clean QR for every table. A paid ticket produces a receipt; it only says “Tax Invoice” when GST is switched on and registered.',
  },
  {
    icon: ShieldCheck,
    title: 'One restaurant, one owner',
    text: 'No public sign-up, no trial timers, no tenant admin clutter. The first-run setup creates the single owner account, and every other action is deliberate.',
  },
];

export function LandingPage() {
  useEffect(() => {
    document.title = 'Food QR — Restaurant operations & QR ordering';
  }, []);

  return (
    <div className="min-h-dvh overflow-x-hidden bg-canvas text-ink">
      <header className="sticky top-0 z-40 border-b border-line/70 bg-canvas/85 backdrop-blur-md">
        <div className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
          <Link to="/" className="flex items-center gap-2.5 rounded-xl" aria-label="Food QR home">
            <BrandMark size="sm" />
            <span className="text-[21px] font-extrabold tracking-[-0.02em] text-ink">Food QR</span>
          </Link>
          <nav aria-label="Primary" className="hidden items-center gap-6 text-[13.5px] font-semibold text-ink-soft sm:flex">
            <a href="#how-it-works" className="transition hover:text-brand-dark">
              How service flows
            </a>
            <a href="#features" className="transition hover:text-brand-dark">
              Features
            </a>
          </nav>
          <Link
            to="/owner/login"
            className="inline-flex h-10 items-center gap-2 rounded-xl bg-brand px-4 text-[13.5px] font-semibold text-white shadow-[0_10px_20px_-12px_rgba(230,74,50,.9)] transition hover:bg-brand-dark"
          >
            Owner sign in
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </div>
      </header>

      <main>
        {/* Hero */}
        <section className="relative">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-[520px] bg-[radial-gradient(ellipse_at_top_left,rgba(230,74,50,.13),transparent_58%),radial-gradient(ellipse_at_top_right,rgba(242,181,68,.16),transparent_50%)]"
          />
          <div className="mx-auto grid w-full max-w-6xl items-center gap-12 px-4 pb-16 pt-12 sm:px-6 sm:pt-16 lg:grid-cols-[1.04fr_0.96fr] lg:gap-14 lg:pb-24 lg:pt-20">
            <div className="min-w-0">
              <p className="inline-flex items-center gap-2 rounded-full border border-[#F5D2C8] bg-brand-soft/70 px-3 py-1.5 text-[12px] font-semibold text-brand-dark">
                <Flame className="h-3.5 w-3.5 text-brand" aria-hidden="true" />
                Table QR ordering · Kitchen flow · Ticket-level payments
              </p>
              <h1 className="mt-5 font-display text-[42px] font-semibold leading-[1.04] tracking-[-0.025em] text-ink sm:text-[56px] lg:text-[62px]">
                Your dining room, <span className="text-brand">finally in rhythm.</span>
              </h1>
              <p className="mt-5 max-w-xl text-[16px] leading-relaxed text-ink-soft sm:text-[17px]">
                Food QR is a focused workspace for a single restaurant: guests order from the table, the kitchen and floor work from the same live tickets, and the owner settles selected tickets and reads sales without a spreadsheet.
              </p>
              <div className="mt-8 flex flex-wrap items-center gap-3">
                <Link
                  to="/owner/login"
                  className="inline-flex h-12 items-center gap-2 rounded-2xl bg-brand px-5 text-[15px] font-semibold text-white shadow-[0_14px_26px_-14px_rgba(230,74,50,.95)] transition hover:bg-brand-dark"
                >
                  Open owner console
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
                <a
                  href="#how-it-works"
                  className="inline-flex h-12 items-center gap-2 rounded-2xl border border-line-strong bg-surface px-5 text-[15px] font-semibold text-ink transition hover:bg-butter/70"
                >
                  See how service flows
                </a>
              </div>
              <ul className="mt-8 flex flex-wrap gap-x-6 gap-y-2.5 text-[13px] text-ink-soft">
                {['No customer app or accounts', 'No payment gateway required', 'Runs on free hosting tiers'].map((item) => (
                  <li key={item} className="inline-flex items-center gap-1.5">
                    <span className="flex h-4.5 w-4.5 items-center justify-center rounded-full bg-brand-soft p-0.5 text-brand-dark">
                      <Check className="h-3 w-3" aria-hidden="true" />
                    </span>
                    {item}
                  </li>
                ))}
              </ul>
            </div>

            <BoardPreview />
          </div>
        </section>

        {/* How it works */}
        <section id="how-it-works" className="scroll-mt-20 border-y border-line bg-surface/70">
          <div className="mx-auto w-full max-w-6xl px-4 py-16 sm:px-6 sm:py-20">
            <div className="max-w-2xl">
              <p className="section-label">One pipeline, four moments</p>
              <h2 className="mt-3 text-[30px] font-extrabold leading-[1.1] tracking-[-0.03em] text-ink sm:text-[38px]">
                From the QR scan to the settled ticket.
              </h2>
              <p className="mt-4 text-[15.5px] leading-relaxed text-muted">
                QR orders, waiter orders and reception orders all enter the same pipeline. Kitchen state and payment state stay separate, so nothing is marked served that was not cooked and nothing is marked paid that was not chosen.
              </p>
            </div>

            <ol className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {FLOW.map((item) => (
                <li key={item.step} className="relative flex flex-col rounded-3xl border border-line bg-surface p-5 shadow-card">
                  <div className="flex items-center justify-between">
                    <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-brand-soft text-brand-dark">
                      <item.icon className="h-5 w-5" aria-hidden="true" />
                    </span>
                    <span className="tabular text-[24px] font-extrabold leading-none text-[#DCD0BF]">{item.step}</span>
                  </div>
                  <h3 className="mt-4 text-[16px] font-bold tracking-[-0.01em] text-ink">{item.title}</h3>
                  <p className="mt-2 text-[13.5px] leading-relaxed text-muted">{item.text}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* Features */}
        <section id="features" className="scroll-mt-20">
          <div className="mx-auto w-full max-w-6xl px-4 py-16 sm:px-6 sm:py-20">
            <div className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
              <div className="max-w-2xl">
                <p className="section-label">Thoughtful by default</p>
                <h2 className="mt-3 text-[30px] font-extrabold leading-[1.1] tracking-[-0.03em] text-ink sm:text-[38px]">Small surface. Serious service.</h2>
              </div>
              <div className="flex items-center gap-2 text-[13px] text-muted">
                <Sparkles className="h-4 w-4 text-amber-deep" aria-hidden="true" />
                Built for a live rush, not a demo deck
              </div>
            </div>

            <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {FEATURES.map((feature, index) => (
                <article
                  key={feature.title}
                  className={`flex flex-col rounded-3xl border p-6 shadow-card ${
                    index === 0
                      ? 'grain-warm relative overflow-hidden border-espresso bg-espresso text-butter sm:col-span-2 lg:col-span-2 lg:flex-row lg:gap-8'
                      : 'border-line bg-surface'
                  }`}
                >
                  <div className={index === 0 ? 'max-w-md' : ''}>
                    <span className={`flex h-11 w-11 items-center justify-center rounded-2xl ${index === 0 ? 'bg-white/10 text-amber' : 'bg-brand-soft text-brand-dark'}`}>
                      <feature.icon className="h-5 w-5" aria-hidden="true" />
                    </span>
                    <h3 className={`mt-4 text-[17px] font-bold tracking-[-0.01em] ${index === 0 ? 'text-butter' : 'text-ink'}`}>{feature.title}</h3>
                    <p className={`mt-2 text-[13.5px] leading-relaxed ${index === 0 ? 'text-[#CDBFB1]' : 'text-muted'}`}>{feature.text}</p>
                  </div>
                  {index === 0 ? (
                    <div className="relative mt-5 flex flex-1 flex-col justify-center gap-2.5 lg:mt-0">
                      {[
                        { name: 'Paneer Tikka', variant: 'Full · 320 g', left: '17 portions left' },
                        { name: 'Dal Makhani', variant: 'Half · 200 g', left: 'Only 2 left' },
                        { name: 'Laal Maas', variant: 'Regular · 300 g', left: 'Sold out today' },
                      ].map((dish) => (
                        <div key={dish.name} className="flex items-center justify-between gap-3 rounded-2xl border border-white/10 bg-white/[0.06] px-3.5 py-3">
                          <div className="flex min-w-0 items-center gap-2.5">
                            <FoodMark type={dish.name === 'Laal Maas' ? 'NON_VEG' : 'VEG'} />
                            <div className="min-w-0">
                              <p className="truncate text-[13px] font-semibold text-butter">{dish.name}</p>
                              <p className="truncate text-[11.5px] text-[#B5A493]">{dish.variant}</p>
                            </div>
                          </div>
                          <span className="shrink-0 text-[11.5px] font-semibold text-amber">{dish.left}</span>
                        </div>
                      ))}
                    </div>
                  ) : null}
                </article>
              ))}
            </div>
          </div>
        </section>

        {/* Closing band */}
        <section className="mx-auto w-full max-w-6xl px-4 pb-16 sm:px-6 sm:pb-20">
          <div className="grain-warm relative overflow-hidden rounded-[32px] bg-espresso px-6 py-10 text-butter sm:px-10 sm:py-12">
            <div aria-hidden="true" className="pointer-events-none absolute -right-16 -top-20 h-72 w-72 rounded-full bg-brand/25 blur-3xl" />
            <div aria-hidden="true" className="pointer-events-none absolute -bottom-24 left-1/3 h-64 w-64 rounded-full bg-amber/[0.12] blur-3xl" />
            <div className="relative flex flex-col items-start justify-between gap-7 lg:flex-row lg:items-center">
              <div className="max-w-2xl">
                <p className="inline-flex items-center gap-2 text-[12px] font-semibold uppercase tracking-[0.15em] text-amber">
                  <UtensilsCrossed className="h-4 w-4" aria-hidden="true" /> For the owner who is also on the floor
                </p>
                <h2 className="mt-3 text-[28px] font-extrabold leading-[1.12] tracking-[-0.03em] text-butter sm:text-[36px]">
                  Less chasing. More hospitality.
                </h2>
                <p className="mt-3 text-[14.5px] leading-relaxed text-[#CDBFB1]">
                  Guests scan the QR on their table to open the menu. You and your team open the owner console and employee app. That’s the whole setup.
                </p>
              </div>
              <Link
                to="/owner/login"
                className="inline-flex h-12 shrink-0 items-center gap-2 rounded-2xl bg-butter px-5 text-[15px] font-bold text-espresso transition hover:bg-white"
              >
                Go to owner sign in
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-line bg-surface/60">
        <div className="mx-auto flex w-full max-w-6xl flex-col items-start justify-between gap-4 px-4 py-8 sm:flex-row sm:items-center sm:px-6">
          <div className="flex items-center gap-2.5">
            <BrandMark size="sm" />
            <div>
              <p className="text-[17px] font-extrabold leading-none tracking-[-0.02em] text-ink">Food QR</p>
              <p className="mt-1 text-[11.5px] text-muted">A single-restaurant service workspace</p>
            </div>
          </div>
          <p className="text-[12px] text-muted">© {new Date().getFullYear()} Food QR · Built with Express, MongoDB and React</p>
        </div>
      </footer>
    </div>
  );
}
