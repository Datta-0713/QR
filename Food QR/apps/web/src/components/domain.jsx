import { Badge } from './ui.jsx';
import { KITCHEN_STATUS_META, SOURCE_LABELS } from '../lib/format.js';

export function KitchenStatusBadge({ status, className }) {
  const meta = KITCHEN_STATUS_META[status] || KITCHEN_STATUS_META.NEW;
  return (
    <Badge tone={meta.tone} dot className={className}>
      {meta.label}
    </Badge>
  );
}

export function PaymentBadge({ status, className }) {
  const paid = status === 'PAID';
  return (
    <Badge tone={paid ? 'success' : 'amber'} dot className={className}>
      {paid ? 'Paid' : 'Unpaid'}
    </Badge>
  );
}

export function SourceBadge({ source, className }) {
  return (
    <Badge tone={source === 'QR_CUSTOMER' ? 'info' : source === 'OWNER_MANUAL' ? 'neutral' : 'neutral'} className={className}>
      {SOURCE_LABELS[source] || source}
    </Badge>
  );
}

export function RoleBadge({ role, className }) {
  const chef = role === 'CHEF';
  return (
    <Badge tone={chef ? 'amber' : 'info'} className={className}>
      {chef ? 'Chef' : 'Waiter'}
    </Badge>
  );
}

export function LineStateDot({ state }) {
  const colors = {
    NEW: 'bg-amber',
    PREPARING: 'bg-[#3E78AD]',
    READY: 'bg-brand',
    SERVED: 'bg-muted',
    CANCELLED: 'bg-danger',
  };
  return <span aria-hidden="true" className={`inline-block h-2 w-2 shrink-0 rounded-full ${colors[state] || 'bg-muted'}`} />;
}
