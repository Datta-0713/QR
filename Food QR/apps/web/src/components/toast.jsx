import { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Check, Info, X } from 'lucide-react';
import { cn } from '../lib/format.js';

const ToastContext = createContext(null);

const TONES = {
  success: { icon: Check, className: 'border-[#C7DFD0] bg-success-soft text-success-dark', iconClass: 'bg-success text-white' },
  error: { icon: AlertTriangle, className: 'border-[#EFCFCB] bg-danger-soft text-[#7C2B25]', iconClass: 'bg-danger text-white' },
  info: { icon: Info, className: 'border-line-strong bg-surface text-ink', iconClass: 'bg-butter text-brand-dark' },
};

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const counter = useRef(0);

  const dismiss = useCallback((id) => {
    setToasts((list) => list.filter((toast) => toast.id !== id));
  }, []);

  const push = useCallback(
    (tone, message, options = {}) => {
      if (!message) return null;
      const id = ++counter.current;
      const duration = options.duration ?? (tone === 'error' ? 6500 : 4200);
      setToasts((list) => [...list.slice(-3), { id, tone, message, title: options.title }]);
      if (duration > 0) {
        window.setTimeout(() => dismiss(id), duration);
      }
      return id;
    },
    [dismiss],
  );

  const value = useMemo(
    () => ({
      success: (message, options) => push('success', message, options),
      error: (message, options) => push('error', message, options),
      info: (message, options) => push('info', message, options),
      dismiss,
    }),
    [push, dismiss],
  );

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div aria-live="polite" aria-atomic="false" className="no-print pointer-events-none fixed inset-x-3 bottom-4 z-[90] flex flex-col items-center gap-2 sm:inset-x-auto sm:bottom-6 sm:right-6 sm:items-end">
        {toasts.map((toast) => {
          const tone = TONES[toast.tone] || TONES.info;
          const Icon = tone.icon;
          return (
            <div
              key={toast.id}
              role={toast.tone === 'error' ? 'alert' : 'status'}
              className={cn('animate-rise pointer-events-auto flex w-full max-w-sm items-start gap-3 rounded-2xl border px-3.5 py-3 shadow-lift', tone.className)}
            >
              <span className={cn('mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full', tone.iconClass)}>
                <Icon className="h-3.5 w-3.5" aria-hidden="true" />
              </span>
              <div className="min-w-0 flex-1 text-[13px] leading-relaxed">
                {toast.title ? <p className="font-semibold">{toast.title}</p> : null}
                <p className={cn(toast.title ? 'mt-0.5 opacity-90' : 'font-medium')}>{toast.message}</p>
              </div>
              <button type="button" onClick={() => dismiss(toast.id)} aria-label="Dismiss notification" className="-mr-1 -mt-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg opacity-60 transition hover:bg-black/5 hover:opacity-100">
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const context = useContext(ToastContext);
  if (!context) throw new Error('useToast must be used inside ToastProvider');
  return context;
}
