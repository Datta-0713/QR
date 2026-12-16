import { useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ChefHat,
  Clock,
  ConciergeBell,
  KeyRound,
  Lock,
  LockOpen,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  UserCheck,
  UserX,
  Users,
} from 'lucide-react';
import { api, errorMessage } from '../../lib/api.js';
import { cn, formatDateLabel, formatDateTime, initials } from '../../lib/format.js';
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
  SearchInput,
  Segmented,
  Select,
  StatCard,
  Switch,
} from '../../components/ui.jsx';
import { RoleBadge } from '../../components/domain.jsx';
import { useToast } from '../../components/toast.jsx';

const CODE_RE = /^[A-Za-z0-9_-]{2,24}$/;
const PIN_RE = /^\d{6}$/;

const ROLE_COPY = {
  CHEF: {
    label: 'Chef',
    hint: 'Sees live tickets and moves them New → Preparing → Ready. Can adjust today’s prepared quantities when stock control is allowed in Settings.',
    icon: ChefHat,
    avatar: 'bg-amber-soft text-[#8A5A18]',
  },
  WAITER: {
    label: 'Waiter',
    hint: 'Takes table orders, edits or cancels before the kitchen starts, and marks Ready dishes Served. Never sees prices or payments.',
    icon: ConciergeBell,
    avatar: 'bg-[#EAF1F8] text-[#2D5B86]',
  },
};

function isLocked(staff) {
  return Boolean(staff.lockedUntil && new Date(staff.lockedUntil).getTime() > Date.now());
}

/* -------------------------------------------------------------------------- */
/*  Add / edit employee dialog                                                 */
/* -------------------------------------------------------------------------- */

function EmployeeDialog({ open, onClose, staff }) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const editing = Boolean(staff);
  const [form, setForm] = useState({ name: '', employeeCode: '', role: 'WAITER', pin: '', active: true });
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    setForm({
      name: staff?.name || '',
      employeeCode: staff?.employeeCode || '',
      role: staff?.role || 'WAITER',
      pin: '',
      active: staff ? staff.active !== false : true,
    });
    setError('');
    setFieldErrors({});
  }, [open, staff]);

  const setField = (key, value) => {
    setForm((old) => ({ ...old, [key]: value }));
    setError('');
    if (fieldErrors[key]) setFieldErrors((old) => ({ ...old, [key]: undefined }));
  };

  const onSubmit = async (event) => {
    event.preventDefault();
    if (submitting) return;
    const errors = {};
    const name = form.name.trim();
    const code = form.employeeCode.trim().toUpperCase();
    if (name.length < 2) errors.name = 'Enter the employee’s name.';
    if (!editing) {
      if (!CODE_RE.test(form.employeeCode.trim())) errors.employeeCode = 'Use 2–24 letters, numbers, hyphen or underscore.';
      if (!PIN_RE.test(form.pin)) errors.pin = 'PIN must be exactly 6 digits.';
    }
    setFieldErrors(errors);
    if (Object.keys(errors).length) return;

    setSubmitting(true);
    setError('');
    try {
      if (editing) {
        await api(`/owner/staff/${staff.id}`, { method: 'PATCH', body: { name, role: form.role, active: form.active } });
        toast.success(`${name} updated.`);
      } else {
        await api('/owner/staff', { method: 'POST', body: { name, employeeCode: code, role: form.role, pin: form.pin } });
        toast.success(`${name} added. Share employee code ${code} and the PIN privately.`);
      }
      await queryClient.invalidateQueries({ queryKey: ['owner', 'staff'] });
      onClose();
    } catch (submitError) {
      if (submitError?.code === 'EMPLOYEE_CODE_TAKEN') setFieldErrors((old) => ({ ...old, employeeCode: 'That employee code is already in use.' }));
      else setError(errorMessage(submitError));
    } finally {
      setSubmitting(false);
    }
  };

  const roleMeta = ROLE_COPY[form.role] || ROLE_COPY.WAITER;

  return (
    <Modal
      open={open}
      onClose={submitting ? () => {} : onClose}
      size="md"
      title={editing ? `Edit ${staff?.name}` : 'Add an employee'}
      description={
        editing
          ? 'Names and roles can be changed here. Employee codes are permanent identifiers.'
          : 'Create a login for a chef or waiter. They sign in on the Food QR employee app — never on this owner console.'
      }
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={submitting}>
            Cancel
          </Button>
          <Button type="submit" form="employee-form" loading={submitting}>
            {editing ? 'Save employee' : 'Add employee'}
          </Button>
        </>
      }
    >
      <form id="employee-form" onSubmit={onSubmit} noValidate className="space-y-4">
        {error ? <InlineAlert tone="danger">{error}</InlineAlert> : null}

        <Field label="Full name" htmlFor="employee-name" required error={fieldErrors.name}>
          <Input
            id="employee-name"
            data-autofocus
            value={form.name}
            maxLength={100}
            autoComplete="off"
            placeholder="e.g. Imran Qureshi"
            invalid={Boolean(fieldErrors.name)}
            onChange={(event) => setField('name', event.target.value)}
          />
        </Field>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            label="Employee code"
            htmlFor="employee-code"
            required={!editing}
            error={fieldErrors.employeeCode}
            hint={editing ? 'Employee codes cannot be changed. Create a new employee if this one needs a new code.' : 'Letters and numbers, 2–24 characters. Case-insensitive at sign-in.'}
          >
            <Input
              id="employee-code"
              value={form.employeeCode}
              maxLength={24}
              disabled={editing}
              autoCapitalize="characters"
              autoComplete="off"
              placeholder="CHEF02"
              invalid={Boolean(fieldErrors.employeeCode)}
              onChange={(event) => setField('employeeCode', event.target.value.toUpperCase())}
              className={cn('font-mono uppercase tracking-wide', editing && 'bg-cream/60 text-muted')}
            />
          </Field>

          <Field label="Role" htmlFor="employee-role" required>
            <Select id="employee-role" value={form.role} onChange={(event) => setField('role', event.target.value)}>
              <option value="WAITER">Waiter</option>
              <option value="CHEF">Chef</option>
            </Select>
          </Field>
        </div>

        <div className="flex items-start gap-2.5 rounded-2xl border border-line bg-[#FBFAF7] px-3.5 py-3">
          <span className={cn('flex h-8 w-8 shrink-0 items-center justify-center rounded-xl', roleMeta.avatar)}>
            <roleMeta.icon className="h-4 w-4" aria-hidden="true" />
          </span>
          <div className="min-w-0 text-[12.5px] leading-relaxed text-muted">
            <p className="font-semibold text-ink">
              {roleMeta.label} access
              {editing && form.role !== staff?.role ? <span className="ml-2 font-semibold text-amber-deep">Role changed — sessions end on save</span> : null}
            </p>
            <p className="mt-0.5">{roleMeta.hint}</p>
          </div>
        </div>

        {!editing ? (
          <Field label="6-digit PIN" htmlFor="employee-pin" required error={fieldErrors.pin} hint="Share it privately. The employee can have it reset here at any time; PINs are stored hashed.">
            <Input
              id="employee-pin"
              inputMode="numeric"
              autoComplete="off"
              maxLength={6}
              placeholder="••••••"
              value={form.pin}
              invalid={Boolean(fieldErrors.pin)}
              onChange={(event) => setField('pin', event.target.value.replace(/\D/g, '').slice(0, 6))}
              className="w-40 tracking-[0.35em]"
            />
          </Field>
        ) : (
          <Switch
            checked={form.active}
            onChange={(value) => setField('active', value)}
            label="Active employee"
            description="Switching off blocks sign-in immediately and ends any open employee-app session for this person."
          />
        )}
      </form>
    </Modal>
  );
}

/* -------------------------------------------------------------------------- */
/*  Reset PIN dialog                                                           */
/* -------------------------------------------------------------------------- */

function ResetPinDialog({ open, onClose, staff }) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [pin, setPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    setPin('');
    setConfirmPin('');
    setError('');
  }, [open, staff]);

  const onSubmit = async (event) => {
    event.preventDefault();
    if (submitting || !staff) return;
    if (!PIN_RE.test(pin)) {
      setError('PIN must be exactly 6 digits.');
      return;
    }
    if (pin !== confirmPin) {
      setError('The two PIN entries do not match.');
      return;
    }
    setSubmitting(true);
    setError('');
    try {
      await api(`/owner/staff/${staff.id}/reset-pin`, { method: 'POST', body: { pin } });
      await queryClient.invalidateQueries({ queryKey: ['owner', 'staff'] });
      toast.success(`PIN reset for ${staff.name}. They will need the new PIN on their next sign-in.`);
      onClose();
    } catch (submitError) {
      setError(errorMessage(submitError));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={submitting ? () => {} : onClose}
      size="sm"
      title={`Reset PIN for ${staff?.name || 'employee'}`}
      description="Existing employee-app sessions end right away, the account lock is cleared and the new 6-digit PIN takes effect immediately."
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={submitting}>
            Cancel
          </Button>
          <Button type="submit" form="reset-pin-form" loading={submitting}>
            Reset PIN
          </Button>
        </>
      }
    >
      <form id="reset-pin-form" onSubmit={onSubmit} noValidate className="space-y-4">
        {error ? <InlineAlert tone="danger">{error}</InlineAlert> : null}
        <Field label="New 6-digit PIN" htmlFor="reset-pin" required>
          <Input
            id="reset-pin"
            data-autofocus
            inputMode="numeric"
            autoComplete="off"
            maxLength={6}
            placeholder="••••••"
            value={pin}
            onChange={(event) => {
              setPin(event.target.value.replace(/\D/g, '').slice(0, 6));
              setError('');
            }}
            className="w-40 tracking-[0.35em]"
          />
        </Field>
        <Field label="Confirm new PIN" htmlFor="reset-pin-confirm" required>
          <Input
            id="reset-pin-confirm"
            inputMode="numeric"
            autoComplete="off"
            maxLength={6}
            placeholder="••••••"
            value={confirmPin}
            onChange={(event) => {
              setConfirmPin(event.target.value.replace(/\D/g, '').slice(0, 6));
              setError('');
            }}
            className="w-40 tracking-[0.35em]"
          />
        </Field>
        <p className="rounded-xl border border-line bg-[#FBFAF7] px-3.5 py-2.5 text-[12px] leading-relaxed text-muted">
          Tell {staff?.name?.split(' ')[0] || 'the employee'} the new PIN in person or over a private channel. The old PIN stops working straight away.
        </p>
      </form>
    </Modal>
  );
}

/* -------------------------------------------------------------------------- */
/*  Staff card                                                                 */
/* -------------------------------------------------------------------------- */

function StaffCard({ staff, busy, onEdit, onResetPin, onUnlock, onToggleActive }) {
  const meta = ROLE_COPY[staff.role] || ROLE_COPY.WAITER;
  const locked = isLocked(staff);
  const active = staff.active !== false;
  return (
    <article className={cn('card flex flex-col p-4 sm:p-5', !active && 'border-dashed bg-[#FBFAF7]', locked && 'border-[#EBC7C2]')}>
      <div className="flex items-start gap-3">
        <span className={cn('flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl text-[15px] font-bold', meta.avatar, !active && 'opacity-60')}>
          {initials(staff.name)}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <h2 className="truncate text-[15.5px] font-bold tracking-[-0.01em] text-ink">{staff.name}</h2>
              <p className="mt-0.5 font-mono text-[11.5px] font-semibold uppercase tracking-[0.08em] text-muted">{staff.employeeCode}</p>
            </div>
            <div className="flex shrink-0 flex-wrap justify-end gap-1.5">
              <RoleBadge role={staff.role} />
              {active ? <Badge tone="success" dot>Active</Badge> : <Badge tone="neutral">Inactive</Badge>}
            </div>
          </div>
        </div>
      </div>

      {locked ? (
        <div className="mt-3.5 flex items-start gap-2 rounded-xl border border-[#F1CFCB] bg-danger-soft/70 px-3 py-2.5 text-[12.5px] leading-relaxed text-[#8F2E28]">
          <Lock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <div className="min-w-0 flex-1">
            <p className="font-semibold">Locked after too many wrong PIN attempts.</p>
            <p className="mt-0.5 inline-flex items-center gap-1">
              <Clock className="h-3 w-3" aria-hidden="true" /> Unlocks automatically at {formatDateTime(staff.lockedUntil)}
            </p>
          </div>
        </div>
      ) : null}

      {staff.lockedUntil && !locked ? (
        <p className="mt-3 rounded-xl border border-line bg-cream/60 px-3 py-2 text-[12px] text-muted">
          Lock expired {formatDateTime(staff.lockedUntil)} — you can still clear it manually below.
        </p>
      ) : null}

      <div className="mt-3.5 flex items-center justify-between gap-2 text-[12px] text-muted">
        <span>Added {formatDateLabel(new Date(staff.createdAt).toISOString().slice(0, 10))}</span>
        <span className="inline-flex items-center gap-1.5">
          <meta.icon className="h-3.5 w-3.5" aria-hidden="true" />
          {staff.role === 'CHEF' ? 'Kitchen screen' : 'Floor screen'}
        </span>
      </div>

      <div className="mt-auto grid grid-cols-2 gap-2 border-t border-line/80 pt-4">
        <Button size="sm" variant="secondary" icon={Pencil} onClick={() => onEdit(staff)}>
          Edit
        </Button>
        <Button size="sm" variant="secondary" icon={KeyRound} onClick={() => onResetPin(staff)}>
          Reset PIN
        </Button>
        {locked || staff.lockedUntil ? (
          <Button size="sm" variant="secondary" icon={LockOpen} loading={busy === 'unlock'} onClick={() => onUnlock(staff)}>
            Unlock
          </Button>
        ) : null}
        {active ? (
          <Button size="sm" variant="danger-soft" icon={UserX} loading={busy === 'toggle'} onClick={() => onToggleActive(staff, false)}>
            Deactivate
          </Button>
        ) : (
          <Button size="sm" variant="soft" icon={UserCheck} loading={busy === 'toggle'} onClick={() => onToggleActive(staff, true)}>
            Reactivate
          </Button>
        )}
      </div>
    </article>
  );
}

/* -------------------------------------------------------------------------- */
/*  Page                                                                       */
/* -------------------------------------------------------------------------- */

export function EmployeesPage() {
  const toast = useToast();
  const queryClient = useQueryClient();
  const staffQuery = useQuery({ queryKey: ['owner', 'staff'], queryFn: () => api('/owner/staff') });
  const staff = useMemo(() => staffQuery.data?.staff || [], [staffQuery.data]);

  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('ALL');
  const [dialog, setDialog] = useState({ open: false, staff: null });
  const [resetTarget, setResetTarget] = useState(null);
  const [toggleTarget, setToggleTarget] = useState(null);
  const [toggling, setToggling] = useState(false);
  const [busy, setBusy] = useState({});
  const [toggleError, setToggleError] = useState('');

  const counts = useMemo(
    () => ({
      all: staff.length,
      active: staff.filter((member) => member.active !== false).length,
      chefs: staff.filter((member) => member.role === 'CHEF' && member.active !== false).length,
      waiters: staff.filter((member) => member.role === 'WAITER' && member.active !== false).length,
      locked: staff.filter(isLocked).length,
    }),
    [staff],
  );

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    return staff.filter((member) => {
      if (roleFilter === 'CHEF' && member.role !== 'CHEF') return false;
      if (roleFilter === 'WAITER' && member.role !== 'WAITER') return false;
      if (roleFilter === 'INACTIVE' && member.active !== false) return false;
      if (!term) return true;
      return `${member.name} ${member.employeeCode} ${member.role}`.toLowerCase().includes(term);
    });
  }, [staff, roleFilter, search]);

  const onUnlock = async (member) => {
    setBusy((old) => ({ ...old, [member.id]: 'unlock' }));
    try {
      await api(`/owner/staff/${member.id}/unlock`, { method: 'POST', body: {} });
      await queryClient.invalidateQueries({ queryKey: ['owner', 'staff'] });
      toast.success(`${member.name} is unlocked and can sign in again with the same PIN.`);
    } catch (unlockError) {
      toast.error(errorMessage(unlockError));
    } finally {
      setBusy((old) => {
        const next = { ...old };
        delete next[member.id];
        return next;
      });
    }
  };

  const confirmToggle = async () => {
    if (!toggleTarget || toggling) return;
    const { staff: member, nextActive } = toggleTarget;
    setToggling(true);
    setToggleError('');
    try {
      await api(`/owner/staff/${member.id}`, { method: 'PATCH', body: { active: nextActive } });
      await queryClient.invalidateQueries({ queryKey: ['owner', 'staff'] });
      toast.success(nextActive ? `${member.name} can sign in again.` : `${member.name} deactivated and signed out everywhere.`);
      setToggleTarget(null);
    } catch (toggleFailure) {
      setToggleError(errorMessage(toggleFailure));
    } finally {
      setToggling(false);
    }
  };

  const clearFilters = () => {
    setSearch('');
    setRoleFilter('ALL');
  };

  return (
    <>
      <PageHeader
        eyebrow="Employees"
        title="Your kitchen and floor team"
        description="Each chef and waiter gets an employee code and a 6-digit PIN for the Food QR employee app. Their role comes from the server, and employee screens never receive prices, payment status, GST or sales."
        actions={
          <>
            <Button variant="secondary" icon={RefreshCw} loading={staffQuery.isFetching && !staffQuery.isLoading} onClick={() => staffQuery.refetch()}>
              Refresh
            </Button>
            <Button icon={Plus} onClick={() => setDialog({ open: true, staff: null })}>
              Add employee
            </Button>
          </>
        }
      />

      {staffQuery.isLoading ? (
        <PageLoading label="Loading the team" />
      ) : staffQuery.isError ? (
        <ErrorState title="We could not load the team" message={errorMessage(staffQuery.error)} onRetry={() => staffQuery.refetch()} />
      ) : (
        <>
          <div className="mb-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard label="Active team" value={counts.active} hint={`${counts.all} ${counts.all === 1 ? 'employee' : 'employees'} on record`} icon={Users} tone="ink" />
            <StatCard label="Chefs" value={counts.chefs} hint="Cook and move kitchen tickets" icon={ChefHat} tone="amber" />
            <StatCard label="Waiters" value={counts.waiters} hint="Take orders and serve Ready dishes" icon={ConciergeBell} tone="blue" />
            <StatCard label="Locked accounts" value={counts.locked} hint="Unlock here or reset the PIN" icon={Lock} tone={counts.locked > 0 ? 'danger' : 'brand'} />
          </div>

          <InlineAlert tone="info" className="mb-5">
            <span className="font-semibold text-[#2D5B86]">How employee sign-in works:</span> 5 wrong PIN attempts lock an account for 15 minutes. Deactivating an employee, changing their role or resetting their PIN ends their existing app session immediately. Staff members cannot sign in to this owner console.
          </InlineAlert>

          {staff.length === 0 ? (
            <Card>
              <EmptyState
                icon={Users}
                title="No employees yet"
                description="Add a chef to start moving tickets in the kitchen and a waiter to take orders and serve dishes from the employee app."
                action={
                  <Button icon={Plus} onClick={() => setDialog({ open: true, staff: null })}>
                    Add your first employee
                  </Button>
                }
              />
            </Card>
          ) : (
            <>
              <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-center">
                <SearchInput className="flex-1" value={search} onChange={setSearch} placeholder="Search by name, employee code or role…" />
                <div className="no-scrollbar overflow-x-auto">
                  <Segmented
                    size="sm"
                    ariaLabel="Filter employees"
                    value={roleFilter}
                    onChange={setRoleFilter}
                    options={[
                      { value: 'ALL', label: 'All', count: staff.length },
                      { value: 'CHEF', label: 'Chefs', count: staff.filter((member) => member.role === 'CHEF').length },
                      { value: 'WAITER', label: 'Waiters', count: staff.filter((member) => member.role === 'WAITER').length },
                      { value: 'INACTIVE', label: 'Inactive', count: staff.filter((member) => member.active === false).length },
                    ]}
                  />
                </div>
              </div>

              {filtered.length === 0 ? (
                <Card>
                  <EmptyState
                    icon={Search}
                    title="No employees match"
                    description="Try a different search or filter."
                    action={
                      <Button variant="secondary" onClick={clearFilters}>
                        Clear filters
                      </Button>
                    }
                  />
                </Card>
              ) : (
                <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                  {filtered.map((member) => (
                    <StaffCard
                      key={member.id}
                      staff={member}
                      busy={busy[member.id]}
                      onEdit={(entry) => setDialog({ open: true, staff: entry })}
                      onResetPin={(entry) => setResetTarget(entry)}
                      onUnlock={onUnlock}
                      onToggleActive={(entry, nextActive) => {
                        setToggleError('');
                        setToggleTarget({ staff: entry, nextActive });
                      }}
                    />
                  ))}
                </div>
              )}

              <div className="mt-5 flex items-start gap-2.5 rounded-2xl border border-line bg-[#FBFAF7] px-4 py-3.5 text-[12px] leading-relaxed text-muted">
                <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-brand" aria-hidden="true" />
                <p>
                  <span className="font-semibold text-ink">Least privilege by design:</span> the employee API only ever returns the day’s tickets, menu availability and preparation — never money, payment status, GST, invoices or sales. Owners settle tickets here in the console.
                </p>
              </div>
            </>
          )}
        </>
      )}

      <EmployeeDialog
        key={`${dialog.open ? 'open' : 'closed'}-${dialog.staff?.id || 'new'}`}
        open={dialog.open}
        staff={dialog.staff}
        onClose={() => setDialog({ open: false, staff: null })}
      />
      <ResetPinDialog
        key={`${resetTarget ? resetTarget.id : 'none'}`}
        open={Boolean(resetTarget)}
        staff={resetTarget}
        onClose={() => setResetTarget(null)}
      />
      <ConfirmDialog
        open={Boolean(toggleTarget)}
        onClose={() => {
          if (!toggling) setToggleTarget(null);
        }}
        onConfirm={confirmToggle}
        loading={toggling}
        tone={toggleTarget?.nextActive ? 'primary' : 'danger'}
        title={toggleTarget?.nextActive ? `Reactivate ${toggleTarget?.staff?.name}?` : `Deactivate ${toggleTarget?.staff?.name}?`}
        description={
          toggleTarget?.nextActive
            ? 'They can sign in to the employee app again with their existing PIN. Unlock them first if the account is still locked.'
            : 'They are signed out of the employee app immediately and cannot sign in again. Their past orders and audit history stay intact, and you can reactivate them later.'
        }
        confirmLabel={toggleTarget?.nextActive ? 'Reactivate' : 'Deactivate'}
      >
        {toggleError ? <InlineAlert tone="danger">{toggleError}</InlineAlert> : null}
      </ConfirmDialog>
    </>
  );
}
