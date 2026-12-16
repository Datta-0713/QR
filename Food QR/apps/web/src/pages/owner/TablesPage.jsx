import { useEffect, useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  Pencil,
  Plus,
  Printer,
  QrCode,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import { api, errorMessage, saveBlob } from '../../lib/api.js';
import { cn, formatDateLabel, formatDateTime } from '../../lib/format.js';
import {
  Badge,
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  Field,
  InlineAlert,
  Input,
  Modal,
  PageHeader,
  PageLoading,
  Switch,
} from '../../components/ui.jsx';
import { useToast } from '../../components/toast.jsx';

function slugify(value) {
  return String(value || 'table')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'table';
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

async function copyText(text) {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text);
    return;
  }
  const helper = document.createElement('textarea');
  helper.value = text;
  helper.setAttribute('readonly', '');
  helper.style.position = 'fixed';
  helper.style.opacity = '0';
  document.body.appendChild(helper);
  helper.select();
  const ok = document.execCommand?.('copy');
  helper.remove();
  if (!ok) throw new Error('Copy failed');
}

function downloadSvg(table) {
  const blob = new Blob([table.qrSvg], { type: 'image/svg+xml;charset=utf-8' });
  saveBlob(blob, `food-qr-${slugify(table.label)}.svg`);
}

function downloadPng(table) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => {
      try {
        const size = 1200;
        const quiet = 96;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const context = canvas.getContext('2d');
        context.fillStyle = '#FFFFFF';
        context.fillRect(0, 0, size, size);
        context.drawImage(image, quiet, quiet, size - quiet * 2, size - quiet * 2);
        canvas.toBlob((blob) => {
          if (!blob) {
            reject(new Error('Could not render the PNG.'));
            return;
          }
          saveBlob(blob, `food-qr-${slugify(table.label)}.png`);
          resolve();
        }, 'image/png');
      } catch (error) {
        reject(error);
      }
    };
    image.onerror = () => reject(new Error('Could not load the QR image.'));
    image.src = table.qrDataUrl;
  });
}

function printQr(table, settings) {
  const win = window.open('', '_blank', 'width=560,height=760');
  if (!win) return false;
  const restaurant = escapeHtml(settings?.name || 'Food QR');
  const address = escapeHtml(settings?.address || '');
  const label = escapeHtml(table.label);
  const url = escapeHtml(table.publicUrl);
  win.document.write(`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>${label} · Food QR</title>
<style>
  * { box-sizing: border-box; }
  body { margin: 0; font-family: "Segoe UI", system-ui, -apple-system, sans-serif; color: #211B18; background: #fff; }
  .sheet { width: 420px; margin: 24px auto; padding: 30px 28px 26px; border: 1px solid #E6DCCE; border-radius: 26px; text-align: center; }
  .brand { font-size: 11px; letter-spacing: .18em; text-transform: uppercase; font-weight: 700; color: #B93825; }
  h1 { margin: 8px 0 2px; font-family: Georgia, "Times New Roman", serif; font-size: 27px; font-weight: 600; letter-spacing: -.01em; }
  .addr { margin: 0; font-size: 12px; color: #82776D; }
  .qr { margin: 20px auto 16px; width: 250px; height: 250px; padding: 10px; border: 1px solid #E6DCCE; border-radius: 20px; background: #fff; }
  .qr img { width: 100%; height: 100%; display: block; }
  .table { display: inline-block; padding: 8px 22px; border-radius: 999px; background: #211B18; color: #FFF1D6; font-size: 21px; font-weight: 700; letter-spacing: -.01em; }
  .hint { margin: 14px 0 0; font-size: 13px; color: #302721; line-height: 1.5; }
  .url { margin: 8px 0 0; font-size: 10.5px; color: #A3978B; word-break: break-all; }
  @media print { .sheet { border: none; margin: 0 auto; } @page { margin: 14mm; } }
</style>
</head>
<body>
  <div class="sheet">
    <p class="brand">${restaurant}</p>
    <h1>Scan to see the menu</h1>
    ${address ? `<p class="addr">${address}</p>` : ''}
    <div class="qr"><img src="${table.qrDataUrl}" alt="QR code for ${label}" /></div>
    <div class="table">${label}</div>
    <p class="hint">Point your phone camera at the code, browse today’s dishes and send your order straight to the kitchen.</p>
    <p class="url">${url}</p>
  </div>
</body>
</html>`);
  win.document.close();
  window.setTimeout(() => {
    try {
      win.focus();
      win.print();
    } catch {
      // The user can still print from the opened tab.
    }
  }, 300);
  return true;
}

/* -------------------------------------------------------------------------- */
/*  Table dialog                                                               */
/* -------------------------------------------------------------------------- */

function TableDialog({ open, onClose, table }) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [form, setForm] = useState({ label: '', sortOrder: '', active: true });
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    setForm({ label: table?.label || '', sortOrder: table?.sortOrder !== undefined ? String(table.sortOrder) : '', active: table ? table.active !== false : true });
    setError('');
  }, [open, table]);

  const onSubmit = async (event) => {
    event.preventDefault();
    if (submitting) return;
    const label = form.label.trim();
    if (!label) {
      setError('Enter a table name or number.');
      return;
    }
    const sortOrder = form.sortOrder.trim() === '' ? undefined : Number(form.sortOrder);
    if (form.sortOrder.trim() !== '' && (!Number.isInteger(sortOrder) || sortOrder < 0)) {
      setError('Display order must be a whole number, 0 or higher.');
      return;
    }
    setSubmitting(true);
    setError('');
    try {
      const payload = { label, ...(sortOrder !== undefined ? { sortOrder } : {}), ...(table ? { active: form.active } : {}) };
      if (table) await api(`/owner/tables/${table.id}`, { method: 'PATCH', body: payload });
      else await api('/owner/tables', { method: 'POST', body: payload });
      await queryClient.invalidateQueries({ queryKey: ['owner'] });
      toast.success(table ? `“${label}” updated.` : `“${label}” added with its own QR code.`);
      onClose();
    } catch (submitError) {
      if (submitError?.code === 'TABLE_LABEL_TAKEN') setError('A table with that name already exists.');
      else setError(errorMessage(submitError));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={submitting ? () => {} : onClose}
      size="sm"
      title={table ? 'Edit table' : 'Add a table'}
      description={table ? 'Renaming keeps the same QR. Toggle active to pause QR ordering for this table.' : 'Each table gets its own private QR link the moment it is created.'}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={submitting}>
            Cancel
          </Button>
          <Button type="submit" form="table-form" loading={submitting}>
            {table ? 'Save table' : 'Add table'}
          </Button>
        </>
      }
    >
      <form id="table-form" onSubmit={onSubmit} noValidate className="space-y-4">
        {error ? <InlineAlert tone="danger">{error}</InlineAlert> : null}
        <Field label="Table name" htmlFor="table-label" required hint="Shown to guests and staff, e.g. “Table 7” or “Terrace 2”.">
          <Input
            id="table-label"
            data-autofocus
            value={form.label}
            maxLength={60}
            placeholder="Table 7"
            onChange={(event) => {
              setForm((old) => ({ ...old, label: event.target.value }));
              setError('');
            }}
          />
        </Field>
        <Field label="Display order" htmlFor="table-order" hint="Lower numbers appear first. Leave blank to add at the end.">
          <Input
            id="table-order"
            type="number"
            min={0}
            step={1}
            inputMode="numeric"
            placeholder="Automatic"
            value={form.sortOrder}
            onChange={(event) => setForm((old) => ({ ...old, sortOrder: event.target.value }))}
          />
        </Field>
        {table ? (
          <Switch
            checked={form.active}
            onChange={(value) => setForm((old) => ({ ...old, active: value }))}
            label="Accepting QR orders"
            description="When off, this table’s QR link and printed code stop working until switched back on."
          />
        ) : null}
      </form>
    </Modal>
  );
}

/* -------------------------------------------------------------------------- */
/*  Table card                                                                 */
/* -------------------------------------------------------------------------- */

function TableCard({ table, settings, index, pngBusy, onEdit, onDelete, onRegenerate, onDownloadPng }) {
  const toast = useToast();
  const [copied, setCopied] = useState(false);
  const active = table.active !== false;
  const hasQr = active && Boolean(table.qrDataUrl);

  const onCopy = async () => {
    try {
      await copyText(table.publicUrl);
      setCopied(true);
      toast.success(`Link for ${table.label} copied.`);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error('Could not copy the link. Select it and copy manually.');
    }
  };

  return (
    <article className={cn('card flex flex-col overflow-hidden', !active && 'border-dashed bg-[#FBF6EE]')}>
      <div className="flex items-start justify-between gap-3 border-b border-line px-4 py-3.5">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="tabular flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-butter text-[14px] font-extrabold text-brand-dark">
            {index + 1}
          </span>
          <div className="min-w-0">
            <h2 className="truncate text-[16px] font-bold tracking-[-0.01em] text-ink">{table.label}</h2>
            <p className="mt-0.5 text-[11.5px] text-muted">
              {active ? 'QR ordering active' : 'QR ordering paused'}
            </p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {active ? <Badge tone="success" dot>Active</Badge> : <Badge tone="neutral">Inactive</Badge>}
          <Button size="icon-sm" variant="ghost" icon={Pencil} aria-label={`Edit ${table.label}`} title="Edit table" onClick={() => onEdit(table)} />
          <Button size="icon-sm" variant="ghost" icon={Trash2} aria-label={`Delete ${table.label}`} title="Delete table" onClick={() => onDelete(table)} />
        </div>
      </div>

      <div className="flex flex-1 flex-col items-center px-4 py-5">
        {hasQr ? (
          <>
            <div className="rounded-[22px] border border-line bg-white p-3 shadow-[0_10px_28px_-18px_rgba(33,27,24,.35)]">
              <img src={table.qrDataUrl} alt={`QR code for ${table.label}`} className="h-[176px] w-[176px]" />
            </div>
            <p className="mt-3 text-center text-[12px] text-muted">Guests scan to open today’s menu & order.</p>
            <div className="mt-3 flex w-full items-center gap-1.5 rounded-xl border border-line bg-[#FBF6EE] py-1.5 pl-3 pr-1">
              <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-ink-soft" title={table.publicUrl}>
                {table.publicUrl}
              </span>
              <a
                href={table.publicUrl}
                target="_blank"
                rel="noreferrer"
                title="Open this table’s QR ordering page"
                aria-label={`Open QR ordering page for ${table.label}`}
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-muted transition hover:bg-cream hover:text-ink"
              >
                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
              </a>
              <button
                type="button"
                onClick={onCopy}
                title="Copy link"
                aria-label={`Copy link for ${table.label}`}
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-muted transition hover:bg-cream hover:text-ink"
              >
                {copied ? <Check className="h-3.5 w-3.5 text-success" aria-hidden="true" /> : <Copy className="h-3.5 w-3.5" aria-hidden="true" />}
              </button>
            </div>

            <div className="mt-4 grid w-full grid-cols-2 gap-2">
              <Button size="sm" variant="secondary" icon={Download} onClick={() => downloadSvg(table)}>
                SVG
              </Button>
              <Button size="sm" variant="secondary" icon={Download} loading={pngBusy} onClick={() => onDownloadPng(table)}>
                PNG
              </Button>
              <Button size="sm" variant="secondary" icon={Printer} onClick={() => printQr(table, settings)}>
                Print card
              </Button>
              <Button size="sm" variant="secondary" icon={Copy} onClick={onCopy}>
                {copied ? 'Copied' : 'Copy link'}
              </Button>
            </div>
          </>
        ) : (
          <div className="flex w-full flex-1 flex-col items-center justify-center rounded-2xl border border-dashed border-line-strong bg-[#FBF6EE]/70 px-5 py-10 text-center">
            <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-cream text-muted">
              <QrCode className="h-6 w-6" aria-hidden="true" />
            </span>
            <h3 className="mt-3 text-[14px] font-semibold text-ink">This table is paused</h3>
            <p className="mt-1.5 max-w-[240px] text-[12.5px] leading-relaxed text-muted">
              Its QR link is inactive and cannot take orders. Edit the table and switch QR ordering back on to restore the same code.
            </p>
            <Button size="sm" variant="secondary" icon={Pencil} className="mt-4" onClick={() => onEdit(table)}>
              Reactivate table
            </Button>
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line bg-[#FBF6EE] px-4 py-3">
        <span className="text-[11.5px] text-muted">
          {table.qrRotatedAt ? `QR issued ${formatDateTime(table.qrRotatedAt)}` : `Added ${formatDateLabel(new Date(table.createdAt).toISOString().slice(0, 10))}`}
        </span>
        {active ? (
          <Button size="sm" variant="ghost" icon={RefreshCw} onClick={() => onRegenerate(table)}>
            Regenerate QR
          </Button>
        ) : null}
      </div>
    </article>
  );
}

/* -------------------------------------------------------------------------- */
/*  Page                                                                       */
/* -------------------------------------------------------------------------- */

export function TablesPage() {
  const { settings } = useOutletContext();
  const toast = useToast();
  const queryClient = useQueryClient();
  const tablesQuery = useQuery({ queryKey: ['owner', 'tables'], queryFn: () => api('/owner/tables') });
  const tables = tablesQuery.data?.tables || [];

  const [dialog, setDialog] = useState({ open: false, table: null });
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  const [regenerateTarget, setRegenerateTarget] = useState(null);
  const [regenerating, setRegenerating] = useState(false);
  const [pngBusyId, setPngBusyId] = useState(null);

  const activeCount = tables.filter((table) => table.active !== false).length;
  const seatedLabel = activeCount === 1 ? '1 active table' : `${activeCount} active tables`;

  const confirmDelete = async () => {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    setDeleteError('');
    try {
      await api(`/owner/tables/${deleteTarget.id}`, { method: 'DELETE' });
      await queryClient.invalidateQueries({ queryKey: ['owner'] });
      toast.success(`“${deleteTarget.label}” deleted. Its QR code no longer works.`);
      setDeleteTarget(null);
    } catch (removeError) {
      if (removeError?.code === 'TABLE_HAS_OPEN_ORDERS') {
        setDeleteError('This table has unpaid tickets today. Settle them before deleting the table.');
      } else {
        setDeleteError(errorMessage(removeError));
      }
    } finally {
      setDeleting(false);
    }
  };

  const confirmRegenerate = async () => {
    if (!regenerateTarget || regenerating) return;
    setRegenerating(true);
    try {
      await api(`/owner/tables/${regenerateTarget.id}/qr/regenerate`, { method: 'POST', body: {} });
      await queryClient.invalidateQueries({ queryKey: ['owner'] });
      toast.success(`A new QR was issued for ${regenerateTarget.label}. Old printed codes stop working immediately.`);
      setRegenerateTarget(null);
    } catch (regenError) {
      toast.error(errorMessage(regenError));
    } finally {
      setRegenerating(false);
    }
  };

  const handleDownloadPng = async (table) => {
    setPngBusyId(table.id);
    try {
      await downloadPng(table);
    } catch (pngError) {
      toast.error(pngError?.message || 'Could not create the PNG. Try the SVG download instead.');
    } finally {
      setPngBusyId(null);
    }
  };

  return (
    <>
      <PageHeader
        eyebrow="Tables & QR"
        title="Every table has its own way in"
        description="Print a QR card for each table. The link carries the table identity, so every guest checkout lands on the right table — and invalid or rotated codes stop working immediately."
        actions={
          <>
            <Button variant="secondary" icon={RefreshCw} loading={tablesQuery.isFetching && !tablesQuery.isLoading} onClick={() => tablesQuery.refetch()}>
              Refresh
            </Button>
            <Button icon={Plus} onClick={() => setDialog({ open: true, table: null })}>
              Add table
            </Button>
          </>
        }
      />

      {tablesQuery.isLoading ? (
        <PageLoading label="Loading tables and QR codes" />
      ) : tablesQuery.isError ? (
        <ErrorState title="We could not load the tables" message={errorMessage(tablesQuery.error)} onRetry={() => tablesQuery.refetch()} />
      ) : tables.length === 0 ? (
        <Card>
          <EmptyState
            icon={QrCode}
            title="No tables yet"
            description="Add your first table to issue its QR code. Guests scan it to browse today’s menu and order without an app or account."
            action={
              <Button icon={Plus} onClick={() => setDialog({ open: true, table: null })}>
                Add your first table
              </Button>
            }
          />
        </Card>
      ) : (
        <>
          <div className="mb-5 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-2xl border border-line bg-surface px-4 py-3 text-[12.5px] text-muted">
            <span className="inline-flex items-center gap-2 font-semibold text-ink">
              <QrCode className="h-4 w-4 text-brand" aria-hidden="true" />
              {seatedLabel}
            </span>
            {tables.length - activeCount > 0 ? <span>{tables.length - activeCount} paused</span> : null}
            <span className="hidden sm:inline">·</span>
            <span>Guests scan → order from today’s kitchen prep → you settle only the tickets you select.</span>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {tables.map((table, index) => (
              <TableCard
                key={table.id}
                table={table}
                settings={settings}
                index={index}
                pngBusy={pngBusyId === table.id}
                onEdit={(entry) => setDialog({ open: true, table: entry })}
                onDelete={(entry) => {
                  setDeleteError('');
                  setDeleteTarget(entry);
                }}
                onRegenerate={(entry) => setRegenerateTarget(entry)}
                onDownloadPng={handleDownloadPng}
              />
            ))}
          </div>
        </>
      )}

      <TableDialog key={`${dialog.open ? 'open' : 'closed'}-${dialog.table?.id || 'new'}`} open={dialog.open} onClose={() => setDialog({ open: false, table: null })} table={dialog.table} />
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => {
          if (!deleting) setDeleteTarget(null);
        }}
        onConfirm={confirmDelete}
        loading={deleting}
        tone="danger"
        title={`Delete ${deleteTarget?.label}?`}
        description="Its public link and QR code stop working immediately. Tables with unpaid tickets today cannot be deleted."
        confirmLabel="Delete table"
      >
        {deleteError ? <InlineAlert tone="danger">{deleteError}</InlineAlert> : null}
      </ConfirmDialog>
      <ConfirmDialog
        open={Boolean(regenerateTarget)}
        onClose={() => {
          if (!regenerating) setRegenerateTarget(null);
        }}
        onConfirm={confirmRegenerate}
        loading={regenerating}
        tone="danger"
        title={`Issue a new QR for ${regenerateTarget?.label}?`}
        description="Any printed card or screenshot of the old QR stops working right away. Download and replace the printed cards for this table."
        confirmLabel="Regenerate QR"
      />
    </>
  );
}
