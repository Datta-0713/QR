import { useEffect, useId, useRef } from 'react';
import { AlertTriangle, Check, Info, Loader2, RefreshCw, Search, X } from 'lucide-react';
import { cn } from '../lib/format.js';

/* -------------------------------------------------------------------------- */
/*  Brand                                                                      */
/* -------------------------------------------------------------------------- */

export function BrandMark({ size = 'md' }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        'inline-flex shrink-0 items-center justify-center rounded-[13px] bg-brand text-[#F6EFE2] shadow-[inset_0_0_0_1px_rgba(255,255,255,.16),0_6px_14px_-8px_rgba(20,60,42,.8)]',
        size === 'sm' ? 'h-9 w-9 rounded-[11px]' : size === 'lg' ? 'h-12 w-12 rounded-[16px]' : 'h-11 w-11',
      )}
    >
      <svg viewBox="0 0 32 32" className={size === 'sm' ? 'h-5 w-5' : 'h-6 w-6'} fill="none">
        <path
          d="M16.4 4.2c5.6.5 9.8 4.5 10.1 9.9.4 6.7-4 11.9-10.5 12.2-4.2.2-7.6-1.6-9.7-4.7 5.9.5 10-2.7 10.4-8.6.2-3 .1-5.8-.3-8.8Z"
          fill="currentColor"
        />
        <path d="M6.6 25.6c3.6-3.7 7.2-6.9 11.4-9.7" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
        <rect x="5" y="6.4" width="3" height="3" rx=".8" fill="#E1A54A" />
        <rect x="9.6" y="6.4" width="3" height="3" rx=".8" fill="#E1A54A" opacity=".55" />
      </svg>
    </span>
  );
}

export function FoodMark({ type = 'VEG', className }) {
  const tone =
    type === 'NON_VEG'
      ? 'border-danger text-danger'
      : type === 'EGG'
        ? 'border-amber-deep text-amber-deep'
        : type === 'OTHER'
          ? 'border-muted text-muted'
          : 'border-brand text-brand';
  return (
    <span
      title={type === 'NON_VEG' ? 'Non-vegetarian' : type === 'EGG' ? 'Contains egg' : 'Vegetarian'}
      aria-label={type === 'NON_VEG' ? 'Non-vegetarian' : type === 'EGG' ? 'Contains egg' : type === 'OTHER' ? 'Other' : 'Vegetarian'}
      className={cn('inline-flex h-[15px] w-[15px] shrink-0 items-center justify-center rounded-[3px] border-[1.5px] bg-white', tone, className)}
    >
      <span className="h-[6px] w-[6px] rounded-full bg-current" />
    </span>
  );
}

/* -------------------------------------------------------------------------- */
/*  Buttons & badges                                                           */
/* -------------------------------------------------------------------------- */

const BUTTON_VARIANTS = {
  primary: 'bg-brand text-white hover:bg-brand-dark shadow-[0_10px_20px_-12px_rgba(27,84,60,.9)]',
  secondary: 'bg-surface text-ink border border-line-strong hover:bg-cream/70',
  outline: 'bg-transparent text-ink border border-line-strong hover:bg-surface',
  soft: 'bg-brand-soft text-brand-dark hover:bg-[#d9ebdf]',
  ghost: 'bg-transparent text-muted hover:bg-cream hover:text-ink',
  danger: 'bg-danger text-white hover:brightness-95 shadow-[0_10px_20px_-12px_rgba(185,67,59,.85)]',
  'danger-soft': 'bg-danger-soft text-danger hover:bg-[#f6dcd9]',
  amber: 'bg-amber-soft text-amber-deep hover:bg-[#ffe7c4]',
  dark: 'bg-[#17352A] text-[#F6EFE2] hover:bg-[#1d4335]',
};

const BUTTON_SIZES = {
  sm: 'h-8 gap-1.5 rounded-[10px] px-3 text-[13px]',
  md: 'h-10 gap-2 rounded-xl px-4 text-sm',
  lg: 'h-12 gap-2 rounded-2xl px-5 text-[15px]',
  icon: 'h-10 w-10 rounded-xl p-0',
  'icon-sm': 'h-8 w-8 rounded-[10px] p-0',
};

export function Button({ variant = 'primary', size = 'md', loading = false, icon: Icon, iconRight: IconRight, className, children, disabled, type = 'button', ...props }) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      className={cn(
        'inline-flex shrink-0 select-none items-center justify-center whitespace-nowrap font-semibold transition-[background-color,color,box-shadow,transform,border-color] duration-150 active:scale-[.985] disabled:pointer-events-none disabled:opacity-50',
        BUTTON_VARIANTS[variant] || BUTTON_VARIANTS.primary,
        BUTTON_SIZES[size] || BUTTON_SIZES.md,
        className,
      )}
      {...props}
    >
      {loading ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : Icon ? <Icon className="h-4 w-4" aria-hidden="true" /> : null}
      {children}
      {IconRight && !loading ? <IconRight className="h-4 w-4" aria-hidden="true" /> : null}
    </button>
  );
}

const BADGE_TONES = {
  neutral: 'bg-cream text-[#58615B] ring-[#E1DDD2]',
  success: 'bg-brand-soft text-brand-dark ring-[#C9E1D2]',
  amber: 'bg-amber-soft text-amber-deep ring-[#F3D9AE]',
  danger: 'bg-danger-soft text-danger ring-[#F1CFCB]',
  info: 'bg-[#EAF1F8] text-[#2D5B86] ring-[#CADCEC]',
  dark: 'bg-[#2A3B33] text-[#F4EFE4] ring-[#2A3B33]',
};

export function Badge({ tone = 'neutral', dot = false, className, children }) {
  return (
    <span className={cn('inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-[11.5px] font-semibold leading-none ring-1 ring-inset', BADGE_TONES[tone] || BADGE_TONES.neutral, className)}>
      {dot ? <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden="true" /> : null}
      {children}
    </span>
  );
}

/* -------------------------------------------------------------------------- */
/*  Surfaces                                                                   */
/* -------------------------------------------------------------------------- */

export function Card({ className, children, as: Component = 'div', ...props }) {
  return (
    <Component className={cn('card', className)} {...props}>
      {children}
    </Component>
  );
}

export function SectionCard({ title, description, action, className, bodyClassName, children }) {
  return (
    <Card className={cn('overflow-hidden', className)}>
      {title || action ? (
        <div className="flex flex-wrap items-start justify-between gap-3 px-5 pb-1 pt-5 sm:px-6 sm:pt-6">
          <div className="min-w-0">
            {title ? <h2 className="text-[17px] font-semibold tracking-[-0.01em] text-ink">{title}</h2> : null}
            {description ? <p className="mt-1 text-[13px] leading-relaxed text-muted">{description}</p> : null}
          </div>
          {action ? <div className="flex shrink-0 items-center gap-2">{action}</div> : null}
        </div>
      ) : null}
      <div className={cn('px-5 pb-5 pt-4 sm:px-6 sm:pb-6', bodyClassName)}>{children}</div>
    </Card>
  );
}

export function PageHeader({ eyebrow, title, description, actions }) {
  return (
    <div className="mb-6 flex flex-col gap-4 sm:mb-7 lg:flex-row lg:items-end lg:justify-between">
      <div className="min-w-0 max-w-2xl">
        {eyebrow ? <p className="section-label mb-2">{eyebrow}</p> : null}
        <h1 className="font-display text-[30px] leading-[1.1] tracking-[-0.015em] text-ink sm:text-[36px]">{title}</h1>
        {description ? <p className="mt-2.5 text-[14.5px] leading-relaxed text-muted">{description}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}

export function StatCard({ label, value, hint, icon: Icon, tone = 'brand', loading = false, className }) {
  const tones = {
    brand: 'bg-brand-soft text-brand-dark',
    amber: 'bg-amber-soft text-amber-deep',
    ink: 'bg-cream text-ink',
    danger: 'bg-danger-soft text-danger',
    blue: 'bg-[#EAF1F8] text-[#2D5B86]',
  };
  return (
    <Card className={cn('p-5', className)}>
      <div className="flex items-start justify-between gap-3">
        <p className="text-[13px] font-medium text-muted">{label}</p>
        {Icon ? (
          <span className={cn('flex h-9 w-9 items-center justify-center rounded-xl', tones[tone] || tones.brand)}>
            <Icon className="h-[18px] w-[18px]" aria-hidden="true" />
          </span>
        ) : null}
      </div>
      <div className="mt-3">
        {loading ? (
          <Skeleton className="h-8 w-28" />
        ) : (
          <p className="tabular font-display text-[28px] leading-none tracking-[-0.02em] text-ink sm:text-[32px]">{value}</p>
        )}
      </div>
      {hint ? <p className="mt-2.5 text-[12.5px] leading-snug text-muted">{hint}</p> : null}
    </Card>
  );
}

/* -------------------------------------------------------------------------- */
/*  Forms                                                                      */
/* -------------------------------------------------------------------------- */

export function Field({ label, htmlFor, hint, error, required, children, className }) {
  return (
    <div className={cn('min-w-0', className)}>
      {label ? (
        <label htmlFor={htmlFor} className="mb-1.5 block text-[13px] font-semibold text-ink">
          {label}
          {required ? <span className="ml-0.5 text-danger">*</span> : null}
        </label>
      ) : null}
      {children}
      {error ? <p className="mt-1.5 text-[12.5px] font-medium text-danger">{error}</p> : null}
      {hint && !error ? <p className="mt-1.5 text-[12.5px] leading-snug text-muted">{hint}</p> : null}
    </div>
  );
}

export function Input({ className, invalid, ...props }) {
  return <input className={cn('input-base', invalid && 'input-error', className)} {...props} />;
}

export function Textarea({ className, invalid, rows = 3, ...props }) {
  return <textarea rows={rows} className={cn('input-base resize-y leading-relaxed', invalid && 'input-error', className)} {...props} />;
}

export function Select({ className, invalid, children, ...props }) {
  return (
    <div className="relative">
      <select className={cn('input-base cursor-pointer appearance-none pr-9', invalid && 'input-error', className)} {...props}>
        {children}
      </select>
      <svg viewBox="0 0 16 16" aria-hidden="true" className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" fill="none" stroke="currentColor" strokeWidth="1.6">
        <path d="m4 6 4 4 4-4" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </div>
  );
}

export function SearchInput({ value, onChange, placeholder = 'Search…', className, id }) {
  return (
    <div className={cn('relative', className)}>
      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" aria-hidden="true" />
      <input id={id} type="search" value={value} onChange={(event) => onChange(event.target.value)} placeholder={placeholder} className="input-base pl-9 pr-9" />
      {value ? (
        <button type="button" onClick={() => onChange('')} aria-label="Clear search" className="absolute right-2 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-lg text-muted hover:bg-cream hover:text-ink">
          <X className="h-3.5 w-3.5" />
        </button>
      ) : null}
    </div>
  );
}

export function Switch({ checked, onChange, disabled = false, label, description, id, className }) {
  const generatedId = useId();
  const switchId = id || generatedId;
  const control = (
    <button
      id={switchId}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label ? undefined : 'Toggle'}
      disabled={disabled}
      onClick={() => onChange?.(!checked)}
      className={cn(
        'relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors duration-200 disabled:opacity-50',
        checked ? 'bg-brand' : 'bg-[#D6D9D2]',
      )}
    >
      <span className={cn('inline-block h-[18px] w-[18px] rounded-full bg-white shadow-sm transition-transform duration-200', checked ? 'translate-x-[23px]' : 'translate-x-[3px]')} />
    </button>
  );
  if (!label && !description) return control;
  return (
    <div className={cn('flex items-start justify-between gap-4', className)}>
      <div className="min-w-0">
        {label ? (
          <label htmlFor={switchId} className="block cursor-pointer text-sm font-semibold text-ink">
            {label}
          </label>
        ) : null}
        {description ? <p className="mt-0.5 text-[12.5px] leading-snug text-muted">{description}</p> : null}
      </div>
      {control}
    </div>
  );
}

export function Segmented({ options, value, onChange, className, size = 'md', ariaLabel }) {
  return (
    <div role="group" aria-label={ariaLabel} className={cn('no-scrollbar inline-flex max-w-full gap-1 overflow-x-auto rounded-[14px] bg-[#ECEAE3] p-1', className)}>
      {options.map((option) => {
        const active = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(option.value)}
            className={cn(
              'inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[10px] font-semibold transition-all duration-150',
              size === 'sm' ? 'h-8 px-3 text-[12.5px]' : 'h-9 px-3.5 text-[13px]',
              active ? 'bg-surface text-ink shadow-[0_1px_2px_rgba(32,38,35,.08),0_4px_10px_-6px_rgba(32,38,35,.25)]' : 'text-[#6D756F] hover:text-ink',
            )}
          >
            {option.icon ? <option.icon className="h-3.5 w-3.5" aria-hidden="true" /> : null}
            {option.label}
            {option.count !== undefined ? (
              <span className={cn('tabular rounded-full px-1.5 py-0.5 text-[10.5px] leading-none', active ? 'bg-brand-soft text-brand-dark' : 'bg-black/5 text-muted')}>{option.count}</span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}

export function ProgressBar({ value, tone = 'brand', className }) {
  const clamped = Math.min(100, Math.max(0, Number(value) || 0));
  const tones = { brand: 'bg-brand', amber: 'bg-amber', danger: 'bg-danger', ink: 'bg-ink' };
  return (
    <div className={cn('h-2 w-full overflow-hidden rounded-full bg-[#ECEAE2]', className)} role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(clamped)}>
      <div className={cn('h-full rounded-full transition-[width] duration-500', tones[tone] || tones.brand)} style={{ width: `${clamped}%` }} />
    </div>
  );
}

export function Stepper({ value, onChange, min = 0, max = 99, disabled = false, size = 'md', label = 'quantity' }) {
  const btn =
    size === 'sm'
      ? 'h-7 w-7 rounded-lg text-base'
      : 'h-9 w-9 rounded-[11px] text-lg';
  return (
    <div className={cn('inline-flex items-center gap-1 rounded-[13px] border border-line bg-surface p-1', disabled && 'opacity-50')}>
      <button type="button" aria-label={`Decrease ${label}`} disabled={disabled || value <= min} onClick={() => onChange?.(Math.max(min, value - 1))} className={cn('flex items-center justify-center font-semibold leading-none text-brand-dark transition hover:bg-brand-soft disabled:opacity-35 disabled:hover:bg-transparent', btn)}>
        −
      </button>
      <span className="tabular min-w-6 text-center text-sm font-bold text-ink" aria-live="polite">
        {value}
      </span>
      <button type="button" aria-label={`Increase ${label}`} disabled={disabled || value >= max} onClick={() => onChange?.(Math.min(max, value + 1))} className={cn('flex items-center justify-center font-semibold leading-none text-brand-dark transition hover:bg-brand-soft disabled:opacity-35 disabled:hover:bg-transparent', btn)}>
        +
      </button>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*  Feedback & states                                                          */
/* -------------------------------------------------------------------------- */

export function Spinner({ className }) {
  return <Loader2 className={cn('h-5 w-5 animate-spin text-brand', className)} aria-hidden="true" />;
}

export function Skeleton({ className }) {
  return <div className={cn('animate-pulse rounded-xl bg-[#E9E7E0]', className)} aria-hidden="true" />;
}

export function InlineAlert({ tone = 'amber', title, children, action, className }) {
  const tones = {
    amber: 'border-[#F0D8AE] bg-amber-soft text-[#7A4C12]',
    danger: 'border-[#F1CFCB] bg-danger-soft text-[#8F2E28]',
    success: 'border-[#C9E1D2] bg-brand-soft text-brand-dark',
    info: 'border-[#CADCEC] bg-[#EAF1F8] text-[#2D5B86]',
    neutral: 'border-line bg-cream text-muted',
  };
  const Icon = tone === 'danger' || tone === 'amber' ? AlertTriangle : tone === 'success' ? Check : Info;
  return (
    <div role={tone === 'danger' ? 'alert' : 'status'} className={cn('flex items-start gap-3 rounded-[14px] border px-3.5 py-3 text-[13px] leading-relaxed', tones[tone] || tones.neutral, className)}>
      <Icon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <div className="min-w-0 flex-1">
        {title ? <p className="font-semibold">{title}</p> : null}
        {children ? <div className={cn(title && 'mt-0.5', 'opacity-90')}>{children}</div> : null}
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}

export function EmptyState({ icon: Icon, title, description, action, className }) {
  return (
    <div className={cn('flex flex-col items-center justify-center px-6 py-12 text-center', className)}>
      <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-cream text-muted">
        {Icon ? <Icon className="h-6 w-6" aria-hidden="true" /> : <Info className="h-6 w-6" aria-hidden="true" />}
      </span>
      <h3 className="mt-4 text-base font-semibold text-ink">{title}</h3>
      {description ? <p className="mt-1.5 max-w-sm text-sm leading-relaxed text-muted">{description}</p> : null}
      {action ? <div className="mt-5">{action}</div> : null}
    </div>
  );
}

export function ErrorState({ title = 'We could not load this', message, onRetry, className }) {
  return (
    <div role="alert" className={cn('flex flex-col items-center justify-center rounded-2xl border border-dashed border-[#E4C5C1] bg-[#FCF6F5] px-6 py-10 text-center', className)}>
      <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-danger-soft text-danger">
        <AlertTriangle className="h-5 w-5" aria-hidden="true" />
      </span>
      <h3 className="mt-3.5 text-base font-semibold text-ink">{title}</h3>
      {message ? <p className="mt-1.5 max-w-md text-sm leading-relaxed text-muted">{message}</p> : null}
      {onRetry ? (
        <Button variant="secondary" size="sm" icon={RefreshCw} onClick={onRetry} className="mt-4">
          Try again
        </Button>
      ) : null}
    </div>
  );
}

export function PageLoading({ label = 'Loading…' }) {
  return (
    <div className="space-y-5" aria-busy="true" aria-label={label}>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[0, 1, 2, 3].map((index) => (
          <Skeleton key={index} className="h-[118px] rounded-2xl" />
        ))}
      </div>
      <Skeleton className="h-[260px] rounded-2xl" />
      <div className="grid gap-4 lg:grid-cols-2">
        <Skeleton className="h-[220px] rounded-2xl" />
        <Skeleton className="h-[220px] rounded-2xl" />
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*  Modal & confirm dialog                                                     */
/* -------------------------------------------------------------------------- */

const MODAL_SIZES = {
  sm: 'sm:max-w-md',
  md: 'sm:max-w-lg',
  lg: 'sm:max-w-2xl',
  xl: 'sm:max-w-4xl',
};

export function Modal({ open, onClose, title, description, children, footer, size = 'md', className, bodyClassName, hideClose = false }) {
  const panelRef = useRef(null);
  const titleId = useId();
  const onCloseRef = useRef(onClose);

  // Keep the escape-key handler current without re-registering listeners every render.
  useEffect(() => {
    onCloseRef.current = onClose;
  });

  useEffect(() => {
    if (!open) return undefined;
    const previousFocus = document.activeElement;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        onCloseRef.current?.();
        return;
      }
      if (event.key !== 'Tab') return;
      const panel = panelRef.current;
      if (!panel) return;
      const focusables = [...panel.querySelectorAll('a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')].filter(
        (element) => element.offsetParent !== null,
      );
      if (!focusables.length) {
        event.preventDefault();
        panel.focus();
        return;
      }
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (event.shiftKey && (document.activeElement === first || document.activeElement === panel)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKeyDown, true);
    const focusTimer = window.setTimeout(() => {
      const panel = panelRef.current;
      if (!panel) return;
      const preferred = panel.querySelector('[data-autofocus]') || panel.querySelector('input:not([type="hidden"]):not([disabled]), select:not([disabled]), textarea:not([disabled])') || panel.querySelector('button:not([disabled])');
      (preferred || panel).focus?.();
    }, 40);
    return () => {
      window.clearTimeout(focusTimer);
      document.removeEventListener('keydown', onKeyDown, true);
      document.body.style.overflow = previousOverflow;
      try {
        previousFocus?.focus?.({ preventScroll: true });
      } catch {
        // ignore focus restoration issues
      }
    };
  }, [open]);

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[70] flex items-end justify-center sm:items-center sm:p-6">
      <div className="animate-fade absolute inset-0 bg-[#12211B]/55 backdrop-blur-[3px]" onClick={() => onCloseRef.current?.()} aria-hidden="true" />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={cn('animate-rise relative z-10 flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-[28px] bg-surface shadow-lift outline-none sm:rounded-[26px]', MODAL_SIZES[size] || MODAL_SIZES.md, className)}
      >
        {title ? (
          <div className="flex items-start justify-between gap-4 border-b border-line px-5 pb-4 pt-5 sm:px-6 sm:pt-6">
            <div className="min-w-0">
              <h2 id={titleId} className="font-display text-[23px] leading-tight tracking-[-0.01em] text-ink">
                {title}
              </h2>
              {description ? <p className="mt-1.5 text-[13.5px] leading-relaxed text-muted">{description}</p> : null}
            </div>
            {!hideClose ? (
              <button type="button" onClick={() => onCloseRef.current?.()} aria-label="Close dialog" className="no-print -mr-1 -mt-1 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-muted transition hover:bg-cream hover:text-ink">
                <X className="h-[18px] w-[18px]" aria-hidden="true" />
              </button>
            ) : null}
          </div>
        ) : null}
        <div className={cn('min-h-0 flex-1 overflow-y-auto px-5 py-5 sm:px-6', bodyClassName)}>{children}</div>
        {footer ? <div className={cn('flex flex-wrap items-center justify-end gap-2 border-t border-line bg-[#FBFAF7] px-5 py-4 sm:px-6', className && 'print:hidden')}>{footer}</div> : null}
      </div>
    </div>
  );
}

export function ConfirmDialog({ open, onClose, onConfirm, title, description, confirmLabel = 'Confirm', cancelLabel = 'Cancel', tone = 'primary', loading = false, children }) {
  return (
    <Modal
      open={open}
      onClose={loading ? () => {} : onClose}
      title={title}
      description={description}
      size="sm"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={loading}>
            {cancelLabel}
          </Button>
          <Button variant={tone === 'danger' ? 'danger' : 'primary'} onClick={onConfirm} loading={loading}>
            {confirmLabel}
          </Button>
        </>
      }
    >
      {children}
    </Modal>
  );
}
