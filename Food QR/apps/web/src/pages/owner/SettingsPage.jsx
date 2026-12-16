import { useEffect, useMemo, useRef, useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import {
  BadgeIndianRupee,
  CalendarDays,
  Check,
  Clock,
  Eye,
  EyeOff,
  ImagePlus,
  KeyRound,
  Lock,
  Megaphone,
  Receipt,
  ShieldCheck,
  Store,
  Trash2,
  Upload,
  Volume2,
  Wifi,
} from 'lucide-react';
import { api, errorMessage } from '../../lib/api.js';
import { uploadImage } from '../../lib/upload.js';
import { bpsToPercentValue, cn, percentInputToBps } from '../../lib/format.js';
import {
  Badge,
  BrandMark,
  Button,
  Field,
  InlineAlert,
  Input,
  SectionCard,
  Select,
  Switch,
  Textarea,
} from '../../components/ui.jsx';
import { useToast } from '../../components/toast.jsx';

const TIMEZONE_OPTIONS = [
  { value: 'Asia/Kolkata', label: 'Asia/Kolkata — IST (UTC+05:30)' },
  { value: 'Asia/Kathmandu', label: 'Asia/Kathmandu (UTC+05:45)' },
  { value: 'Asia/Dhaka', label: 'Asia/Dhaka (UTC+06:00)' },
  { value: 'Asia/Colombo', label: 'Asia/Colombo (UTC+05:30)' },
  { value: 'Asia/Dubai', label: 'Asia/Dubai (UTC+04:00)' },
  { value: 'Asia/Singapore', label: 'Asia/Singapore (UTC+08:00)' },
  { value: 'Europe/London', label: 'Europe/London' },
  { value: 'America/New_York', label: 'America/New_York' },
  { value: 'Australia/Sydney', label: 'Australia/Sydney' },
  { value: 'UTC', label: 'UTC' },
];

const GSTIN_RE = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

function formFromSettings(settings) {
  return {
    name: settings?.name || '',
    address: settings?.address || '',
    phone: settings?.phone || '',
    logoUrl: settings?.logo?.secureUrl || '',
    logoPublicId: settings?.logo?.publicId || '',
    timezone: settings?.timezone || 'Asia/Kolkata',
    businessDayStartTime: settings?.businessDayStartTime || '00:00',
    gstRegistered: Boolean(settings?.tax?.gstRegistered),
    taxEnabled: Boolean(settings?.tax?.enabled),
    gstin: settings?.tax?.gstin || '',
    pricesIncludeTax: Boolean(settings?.tax?.pricesIncludeTax),
    taxType: settings?.tax?.taxType || 'CGST_SGST',
    defaultTaxRate: String(bpsToPercentValue(settings?.tax?.defaultRateBps ?? 0)),
    askAfterPayment: settings?.receipt?.askAfterPayment !== false,
    allowChefStockControl: settings?.allowChefStockControl !== false,
    ownerAnnouncementsEnabled: Boolean(settings?.voice?.ownerAnnouncementsEnabled),
    voiceRate: Number(settings?.voice?.rate ?? 0.92),
    voiceVolume: Number(settings?.voice?.volume ?? 1),
  };
}

export function SettingsPage() {
  const { settings, storage, voice } = useOutletContext();
  const toast = useToast();
  const queryClient = useQueryClient();
  const logoFileRef = useRef(null);

  const [form, setForm] = useState(() => formFromSettings(settings));
  const [baseline, setBaseline] = useState(() => JSON.stringify(formFromSettings(settings)));
  const [errors, setErrors] = useState({});
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [uploadingLogo, setUploadingLogo] = useState(false);

  const [pw, setPw] = useState({ current: '', next: '', confirm: '' });
  const [pwErrors, setPwErrors] = useState({});
  const [pwError, setPwError] = useState('');
  const [pwSaving, setPwSaving] = useState(false);
  const [showPw, setShowPw] = useState(false);

  // Reload the form when the saved settings change (e.g. after a successful save).
  useEffect(() => {
    const fresh = formFromSettings(settings);
    setForm(fresh);
    setBaseline(JSON.stringify(fresh));
    setErrors({});
    setError('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings?.id, settings?.updatedAt]);

  const dirty = useMemo(() => JSON.stringify(form) !== baseline, [form, baseline]);

  const setField = (key, value) => {
    setForm((old) => ({ ...old, [key]: value }));
    setError('');
    if (errors[key]) setErrors((old) => ({ ...old, [key]: undefined }));
  };

  const timezoneOptions = useMemo(() => {
    if (TIMEZONE_OPTIONS.some((option) => option.value === form.timezone)) return TIMEZONE_OPTIONS;
    return [{ value: form.timezone, label: form.timezone }, ...TIMEZONE_OPTIONS];
  }, [form.timezone]);

  const onPickLogo = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (!storage?.configured) {
      toast.info('Image uploads are not configured on this server. Paste an HTTPS logo URL instead.');
      return;
    }
    setUploadingLogo(true);
    try {
      const uploaded = await uploadImage(file, 'branding');
      setForm((old) => ({ ...old, logoUrl: uploaded.secureUrl, logoPublicId: uploaded.publicId }));
      toast.success('Logo uploaded — save changes to apply it.');
      setError('');
    } catch (uploadError) {
      if (uploadError?.code === 'STORAGE_NOT_CONFIGURED') toast.info('Image uploads are not configured on this server. Paste an HTTPS logo URL instead.');
      else toast.error(errorMessage(uploadError));
    } finally {
      setUploadingLogo(false);
    }
  };

  const validate = () => {
    const next = {};
    if (form.name.trim().length < 2) next.name = 'Enter the restaurant name (at least 2 characters).';
    if (form.address.trim().length > 400) next.address = 'Keep the address under 400 characters.';
    if (form.phone.trim().length > 30) next.phone = 'Keep the phone number under 30 characters.';
    const logoUrl = form.logoUrl.trim();
    if (logoUrl && !/^https:\/\//i.test(logoUrl) && !logoUrl.startsWith('/')) {
      next.logoUrl = 'Use an HTTPS image URL or a bundled path starting with /.';
    }
    if (!form.businessDayStartTime || !/^([01]\d|2[0-3]):[0-5]\d$/.test(form.businessDayStartTime)) {
      next.businessDayStartTime = 'Enter the cutover time as HH:mm (24-hour).';
    }
    const rateBps = percentInputToBps(form.defaultTaxRate);
    if (rateBps === null) next.defaultTaxRate = 'Use a percentage between 0 and 100 with up to 2 decimals.';
    if (form.gstRegistered) {
      const gstin = form.gstin.trim().toUpperCase();
      if (form.taxEnabled && !gstin) next.gstin = 'GSTIN is required when GST collection is enabled.';
      else if (gstin && !GSTIN_RE.test(gstin)) next.gstin = 'Enter a valid 15-character GSTIN, e.g. 07ABCDE1234F1Z5.';
    }
    if (form.voiceRate < 0.5 || form.voiceRate > 1.5) next.voiceRate = 'Choose a rate between 0.5× and 1.5×.';
    if (form.voiceVolume < 0 || form.voiceVolume > 1) next.voiceVolume = 'Choose a volume between 0% and 100%.';
    setErrors(next);
    return Object.keys(next).length === 0 ? { ...next, rateBps } : null;
  };

  const onSave = async () => {
    if (saving || !dirty) return;
    const result = validate();
    if (!result) return;
    const payload = {
      name: form.name.trim(),
      address: form.address.trim(),
      phone: form.phone.trim(),
      logo: form.logoUrl.trim() ? { secureUrl: form.logoUrl.trim(), publicId: form.logoPublicId || '', alt: form.name.trim() } : null,
      timezone: form.timezone,
      businessDayStartTime: form.businessDayStartTime,
      tax: {
        enabled: form.gstRegistered && form.taxEnabled,
        gstRegistered: form.gstRegistered,
        gstin: form.gstRegistered ? form.gstin.trim().toUpperCase() : '',
        pricesIncludeTax: form.pricesIncludeTax,
        taxType: form.taxType,
        defaultRateBps: result.rateBps,
      },
      receipt: { askAfterPayment: form.askAfterPayment },
      voice: { ownerAnnouncementsEnabled: form.ownerAnnouncementsEnabled, rate: Number(form.voiceRate), volume: Number(form.voiceVolume) },
      allowChefStockControl: form.allowChefStockControl,
    };
    setSaving(true);
    setError('');
    try {
      const data = await api('/owner/settings', { method: 'PUT', body: payload });
      const saved = data.settings;
      const fresh = formFromSettings(saved);
      setForm(fresh);
      setBaseline(JSON.stringify(fresh));
      setErrors({});
      queryClient.setQueryData(['owner', 'settings'], (old) => (old ? { ...old, settings: saved } : old));
      queryClient.invalidateQueries({ queryKey: ['owner'], predicate: (query) => query.queryKey[1] !== 'settings' });
      voice.setRate(saved.voice?.rate ?? 0.92);
      voice.setVolume(saved.voice?.volume ?? 1);
      voice.setEnabled(Boolean(saved.voice?.ownerAnnouncementsEnabled));
      toast.success('Settings saved. New tickets and screens use them right away.');
    } catch (saveError) {
      if (saveError?.code === 'GSTIN_REQUIRED') {
        setErrors((old) => ({ ...old, gstin: 'GSTIN is required when GST collection is enabled.' }));
        setError(errorMessage(saveError));
      } else if (saveError?.code === 'GST_NOT_REGISTERED') {
        setError('GST can only be collected when the restaurant is GST-registered.');
      } else {
        setError(errorMessage(saveError));
      }
    } finally {
      setSaving(false);
    }
  };

  const onDiscard = () => {
    const fresh = formFromSettings(settings);
    setForm(fresh);
    setErrors({});
    setError('');
  };

  const onPasswordSubmit = async (event) => {
    event.preventDefault();
    if (pwSaving) return;
    const nextErrors = {};
    if (!pw.current) nextErrors.current = 'Enter your current password.';
    if (pw.next.length < 10) nextErrors.next = 'Use at least 10 characters for the new password.';
    if (!pw.confirm) nextErrors.confirm = 'Re-enter the new password.';
    else if (pw.confirm !== pw.next) nextErrors.confirm = 'The two new-password entries do not match.';
    setPwErrors(nextErrors);
    if (Object.keys(nextErrors).length) return;
    setPwSaving(true);
    setPwError('');
    try {
      const data = await api('/auth/owner/password', { method: 'POST', body: { currentPassword: pw.current, newPassword: pw.next } });
      queryClient.setQueryData(['owner', 'me'], { owner: data.owner });
      setPw({ current: '', next: '', confirm: '' });
      setShowPw(false);
      toast.success('Password changed. Other browser sessions have been signed out.');
    } catch (pwFailure) {
      if (pwFailure?.code === 'INVALID_CURRENT_PASSWORD') setPwErrors((old) => ({ ...old, current: 'That is not your current password.' }));
      else if (pwFailure?.code === 'RATE_LIMITED') setPwError('Too many attempts. Please wait a minute and try again.');
      else setPwError(errorMessage(pwFailure));
    } finally {
      setPwSaving(false);
    }
  };

  const taxInvoiceMode = form.gstRegistered && form.taxEnabled;
  const logoPreview = form.logoUrl.trim();

  return (
    <>
      <div className="mb-6 flex flex-col gap-4 sm:mb-7 lg:flex-row lg:items-end lg:justify-between">
        <div className="min-w-0 max-w-2xl">
          <p className="section-label mb-2">Settings</p>
          <h1 className="text-[28px] font-extrabold leading-[1.1] tracking-[-0.03em] text-ink sm:text-[34px]">Restaurant settings</h1>
          <p className="mt-2.5 text-[14.5px] leading-relaxed text-muted">
            Profile, business-day cutover, GST and receipt behaviour, voice announcements and team permissions — one workspace, one restaurant.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {dirty ? <Badge tone="amber">Unsaved changes</Badge> : null}
          <Button variant="secondary" onClick={onDiscard} disabled={!dirty || saving}>
            Discard
          </Button>
          <Button onClick={onSave} loading={saving} disabled={!dirty} icon={Check}>
            {saving ? 'Saving…' : 'Save changes'}
          </Button>
        </div>
      </div>

      {error ? (
        <InlineAlert tone="danger" className="mb-5">
          {error}
        </InlineAlert>
      ) : null}

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0 space-y-5">
          {/* Restaurant profile */}
          <SectionCard
            title="Restaurant profile"
            description="Shown to guests on the QR menu, printed QR cards and PDF receipts."
            action={
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-brand-soft text-brand-dark">
                <Store className="h-4 w-4" aria-hidden="true" />
              </span>
            }
          >
            <div className="space-y-4">
              <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
                <div className="flex h-[76px] w-[76px] shrink-0 items-center justify-center overflow-hidden rounded-2xl border border-line bg-cream">
                  {logoPreview ? (
                    <img src={logoPreview} alt={`${form.name || 'Restaurant'} logo`} className="h-full w-full object-cover" />
                  ) : (
                    <BrandMark size="lg" />
                  )}
                </div>
                <div className="min-w-0 flex-1 space-y-3">
                  <input ref={logoFileRef} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={onPickLogo} aria-label="Upload restaurant logo" />
                  <Field label="Logo image URL" htmlFor="settings-logo-url" error={errors.logoUrl} hint="Paste an HTTPS image URL or bundled path starting with /. Uploads need Cloudinary configured on the server.">
                    <Input
                      id="settings-logo-url"
                      value={form.logoUrl}
                      placeholder="https://… or leave blank to use the Food QR mark"
                      invalid={Boolean(errors.logoUrl)}
                      onChange={(event) => {
                        setField('logoUrl', event.target.value);
                        setForm((old) => ({ ...old, logoPublicId: '' }));
                      }}
                    />
                  </Field>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button size="sm" variant="secondary" icon={Upload} loading={uploadingLogo} onClick={() => logoFileRef.current?.click()}>
                      Upload logo
                    </Button>
                    {logoPreview ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        icon={Trash2}
                        onClick={() => setForm((old) => ({ ...old, logoUrl: '', logoPublicId: '' }))}
                      >
                        Remove logo
                      </Button>
                    ) : null}
                    {!storage?.configured ? <span className="text-[11.5px] text-muted">Uploads are in demo mode — URL or bundled image only.</span> : null}
                  </div>
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Restaurant name" htmlFor="settings-name" required error={errors.name} className="sm:col-span-2">
                  <Input id="settings-name" value={form.name} maxLength={120} invalid={Boolean(errors.name)} onChange={(event) => setField('name', event.target.value)} />
                </Field>
                <Field label="Phone" htmlFor="settings-phone" error={errors.phone} hint="Optional — printed on receipts when provided.">
                  <Input id="settings-phone" value={form.phone} maxLength={30} placeholder="+91 11 2461 0000" invalid={Boolean(errors.phone)} onChange={(event) => setField('phone', event.target.value)} />
                </Field>
                <Field label="Address" htmlFor="settings-address" error={errors.address} className="sm:col-span-2 sm:order-last">
                  <Textarea id="settings-address" rows={2} maxLength={400} value={form.address} invalid={Boolean(errors.address)} onChange={(event) => setField('address', event.target.value)} />
                </Field>
              </div>
            </div>
          </SectionCard>

          {/* Business day */}
          <SectionCard
            title="Business day & timezone"
            description="Controls when daily preparation resets and which day a ticket belongs to."
            action={
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-cream text-ink">
                <CalendarDays className="h-4 w-4" aria-hidden="true" />
              </span>
            }
          >
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Restaurant timezone" htmlFor="settings-timezone" hint="All business dates, sales periods and reports use this timezone.">
                <Select id="settings-timezone" value={form.timezone} onChange={(event) => setField('timezone', event.target.value)}>
                  {timezoneOptions.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Daily cutover time" htmlFor="settings-cutover" error={errors.businessDayStartTime} hint="Orders after midnight but before this time count toward the previous business day. Default is 00:00.">
                <Input
                  id="settings-cutover"
                  type="time"
                  value={form.businessDayStartTime}
                  invalid={Boolean(errors.businessDayStartTime)}
                  onChange={(event) => setField('businessDayStartTime', event.target.value)}
                />
              </Field>
            </div>
            <p className="mt-4 flex items-start gap-2 rounded-xl border border-line bg-[#FBF6EE] px-3.5 py-3 text-[12px] leading-relaxed text-muted">
              <Clock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-brand" aria-hidden="true" />
              Each business day, every active dish starts fresh at its standard prepared quantity. A same-day override never edits the standard, and no scheduled job is needed — the board switches on the first request after cutover.
            </p>
          </SectionCard>

          {/* Tax & receipts */}
          <SectionCard
            title="GST & receipts"
            description="Receipts stay honest: a paid ticket is only called a tax invoice when GST is switched on and the restaurant is registered."
            action={
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-soft text-amber-deep">
                <Receipt className="h-4 w-4" aria-hidden="true" />
              </span>
            }
          >
            <div className="space-y-4">
              <Switch
                checked={form.gstRegistered}
                onChange={(value) => {
                  setForm((old) => ({ ...old, gstRegistered: value, taxEnabled: value ? old.taxEnabled : false }));
                  setError('');
                  setErrors((old) => ({ ...old, gstin: undefined }));
                }}
                label="Restaurant is registered for GST"
                description="Turn this on only if you hold a GSTIN. Without it, tickets can never be billed as GST tax invoices."
              />

              <div className="border-t border-line pt-4">
                <Switch
                  checked={form.taxEnabled}
                  onChange={(value) => setField('taxEnabled', value)}
                  disabled={!form.gstRegistered}
                  label="Collect GST on new tickets"
                  description={
                    form.gstRegistered
                      ? 'When on, new tickets compute tax with their own immutable tax snapshot and paid receipts print as TAX INVOICE.'
                      : 'Available only when the restaurant is marked GST-registered above.'
                  }
                />
              </div>

              {form.gstRegistered ? (
                <div className="grid gap-4 border-t border-line pt-4 sm:grid-cols-2">
                  <Field label="GSTIN" htmlFor="settings-gstin" required={form.taxEnabled} error={errors.gstin} hint="15-character GSTIN. Stored uppercase.">
                    <Input
                      id="settings-gstin"
                      value={form.gstin}
                      maxLength={15}
                      autoCapitalize="characters"
                      placeholder="07ABCDE1234F1Z5"
                      invalid={Boolean(errors.gstin)}
                      onChange={(event) => setField('gstin', event.target.value.toUpperCase())}
                      className="font-mono uppercase tracking-wide"
                    />
                  </Field>
                  <Field label="Default tax rate %" htmlFor="settings-tax-rate" error={errors.defaultTaxRate} hint="Dishes can override this; blank dish rates inherit it.">
                    <Input
                      id="settings-tax-rate"
                      inputMode="decimal"
                      value={form.defaultTaxRate}
                      placeholder="5"
                      invalid={Boolean(errors.defaultTaxRate)}
                      onChange={(event) => setField('defaultTaxRate', event.target.value)}
                    />
                  </Field>
                  <Field label="Tax type" htmlFor="settings-tax-type" hint="Printed on the tax invoice breakdown.">
                    <Select id="settings-tax-type" value={form.taxType} onChange={(event) => setField('taxType', event.target.value)}>
                      <option value="CGST_SGST">CGST + SGST (intra-state)</option>
                      <option value="IGST">IGST (inter-state)</option>
                    </Select>
                  </Field>
                  <div className="flex items-end pb-1">
                    <Switch
                      className="w-full"
                      checked={form.pricesIncludeTax}
                      onChange={(value) => setField('pricesIncludeTax', value)}
                      label="Menu prices include tax"
                      description="On: tax is extracted from the listed price. Off: tax is added on top."
                    />
                  </div>
                </div>
              ) : null}

              <div className="border-t border-line pt-4">
                {taxInvoiceMode ? (
                  <InlineAlert tone="info">
                    Paid tickets created from now on print as <span className="font-semibold">TAX INVOICE</span> with GSTIN {form.gstin.trim().toUpperCase() || '—'} and a {form.pricesIncludeTax ? 'tax-inclusive' : 'tax-exclusive'} breakdown. Tickets already created keep the tax snapshot they were born with.
                  </InlineAlert>
                ) : (
                  <InlineAlert tone="neutral">
                    GST collection is off. Paid tickets print as a simple <span className="font-semibold">RECEIPT</span> and are never labelled “tax invoice”.
                  </InlineAlert>
                )}
              </div>

              <div className="border-t border-line pt-4">
                <Switch
                  checked={form.askAfterPayment}
                  onChange={(value) => setField('askAfterPayment', value)}
                  label="Offer a receipt download after settling tickets"
                  description="After you mark selected tickets paid, a dialog offers each paid ticket’s PDF (and download-all when several were settled together)."
                />
              </div>
            </div>
          </SectionCard>

          {/* Team & voice */}
          <SectionCard
            title="Team permissions & voice"
            description="What staff can change, and how announcements sound on this device."
            action={
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-brand-soft text-brand-dark">
                <Volume2 className="h-4 w-4" aria-hidden="true" />
              </span>
            }
          >
            <div className="space-y-4">
              <Switch
                checked={form.allowChefStockControl}
                onChange={(value) => setField('allowChefStockControl', value)}
                label="Let chefs adjust today’s prepared quantities"
                description="When on, chefs can raise or lower today’s prep and pause dishes as out of stock from the employee app. The owner can always adjust, and the reserved-quantity floor applies to everyone."
              />

              <div className="border-t border-line pt-4">
                <Switch
                  checked={form.ownerAnnouncementsEnabled}
                  onChange={(value) => setField('ownerAnnouncementsEnabled', value)}
                  label="Owner console voice announcements"
                  description="Default on/off for Hindi announcements on this browser. New orders, cancellations and ready dishes are spoken aloud while the tab is open; the Voice button in the header can mute or unmute instantly."
                />
              </div>

              <div className="grid gap-5 border-t border-line pt-4 sm:grid-cols-2">
                <Field label="Speech rate" htmlFor="settings-voice-rate" error={errors.voiceRate}>
                  <div className="flex items-center gap-3">
                    <input
                      id="settings-voice-rate"
                      type="range"
                      min={0.5}
                      max={1.5}
                      step={0.05}
                      value={form.voiceRate}
                      onChange={(event) => setField('voiceRate', Number(event.target.value))}
                      className="h-2 w-full cursor-pointer accent-[#E64A32]"
                    />
                    <span className="tabular w-12 shrink-0 text-right text-[12.5px] font-semibold text-ink">{Number(form.voiceRate).toFixed(2)}×</span>
                  </div>
                  <p className="mt-1.5 text-[12px] text-muted">0.50× (calm) to 1.50× (fast). Kitchen default is about 0.95×.</p>
                </Field>
                <Field label="Speech volume" htmlFor="settings-voice-volume" error={errors.voiceVolume}>
                  <div className="flex items-center gap-3">
                    <input
                      id="settings-voice-volume"
                      type="range"
                      min={0}
                      max={1}
                      step={0.05}
                      value={form.voiceVolume}
                      onChange={(event) => setField('voiceVolume', Number(event.target.value))}
                      className="h-2 w-full cursor-pointer accent-[#E64A32]"
                    />
                    <span className="tabular w-12 shrink-0 text-right text-[12.5px] font-semibold text-ink">{Math.round(Number(form.voiceVolume) * 100)}%</span>
                  </div>
                  <p className="mt-1.5 text-[12px] text-muted">Device volume still applies.</p>
                </Field>
              </div>

              <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-line bg-[#FBF6EE] px-3.5 py-3">
                <Button
                  size="sm"
                  variant="secondary"
                  icon={Megaphone}
                  disabled={!voice?.speechSupported}
                  onClick={() => voice?.test('टेबल नंबर चार, दो बटर चिकन तैयार हैं।')}
                >
                  Test Hindi voice
                </Button>
                <p className="min-w-0 flex-1 text-[12px] leading-relaxed text-muted">
                  {!voice?.speechSupported
                    ? 'This browser does not support speech synthesis. Visual alerts still work everywhere.'
                    : voice.hindiVoiceAvailable
                      ? 'A Hindi voice is installed on this device. The sample uses your current rate and volume.'
                      : 'No Hindi voice is installed on this device; the browser’s default voice will read the Hindi text. Rate and volume come from the sliders above.'}
                </p>
              </div>
            </div>
          </SectionCard>
        </div>

        {/* Side column */}
        <div className="min-w-0 space-y-5">
          <div className="xl:sticky xl:top-[84px] xl:space-y-5">
            <SectionCard title="Save your changes" className={cn(dirty && 'border-[#F0D8AE]')}>
              <div className="flex items-start gap-2.5">
                <span className={cn('mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg', dirty ? 'bg-amber-soft text-amber-deep' : 'bg-brand-soft text-brand-dark')}>
                  {dirty ? <Clock className="h-3.5 w-3.5" aria-hidden="true" /> : <Check className="h-3.5 w-3.5" aria-hidden="true" />}
                </span>
                <div className="min-w-0 text-[12.5px] leading-relaxed text-muted">
                  {dirty ? (
                    <>
                      <p className="font-semibold text-ink">You have unsaved changes.</p>
                      <p className="mt-0.5">Save to apply them to new tickets, menus and screens. Nothing has changed on the server yet.</p>
                    </>
                  ) : (
                    <>
                      <p className="font-semibold text-ink">Everything is saved.</p>
                      <p className="mt-0.5">Changes you make on this page stay local until you press Save changes.</p>
                    </>
                  )}
                </div>
              </div>
              <div className="mt-4 flex flex-col gap-2">
                <Button onClick={onSave} loading={saving} disabled={!dirty} icon={Check} className="w-full">
                  {saving ? 'Saving…' : 'Save changes'}
                </Button>
                <Button variant="secondary" onClick={onDiscard} disabled={!dirty || saving} className="w-full">
                  Discard changes
                </Button>
              </div>
            </SectionCard>

            <SectionCard title="Runtime & integrations" description="Read-only status of optional services on this server.">
              <ul className="space-y-3">
                <li className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 items-start gap-2.5">
                    <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-cream text-ink-soft">
                      <Wifi className="h-4 w-4" aria-hidden="true" />
                    </span>
                    <div className="min-w-0">
                      <p className="text-[13px] font-semibold text-ink">Realtime updates</p>
                      <p className="mt-0.5 text-[12px] leading-snug text-muted">
                        {settings?.features?.ably
                          ? 'Ably is configured. Owner pages refresh the moment a ticket changes.'
                          : 'Ably keys are not set. Owner pages auto-refresh every 7 seconds as a fallback.'}
                      </p>
                    </div>
                  </div>
                  <Badge tone={settings?.features?.ably ? 'success' : 'neutral'}>{settings?.features?.ably ? 'Live' : 'Polling'}</Badge>
                </li>
                <li className="flex items-start justify-between gap-3 border-t border-line pt-3">
                  <div className="flex min-w-0 items-start gap-2.5">
                    <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-cream text-ink-soft">
                      <ImagePlus className="h-4 w-4" aria-hidden="true" />
                    </span>
                    <div className="min-w-0">
                      <p className="text-[13px] font-semibold text-ink">Image uploads</p>
                      <p className="mt-0.5 text-[12px] leading-snug text-muted">
                        {storage?.configured
                          ? 'Cloudinary signed uploads are active for dish photos and branding.'
                          : 'Cloudinary keys are not set. Use a bundled demo photo or paste HTTPS image URLs — no uploads.'}
                      </p>
                    </div>
                  </div>
                  <Badge tone={storage?.configured ? 'success' : 'neutral'}>{storage?.configured ? 'Cloudinary' : 'Demo'}</Badge>
                </li>
                <li className="flex items-start justify-between gap-3 border-t border-line pt-3">
                  <div className="flex min-w-0 items-start gap-2.5">
                    <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-cream text-ink-soft">
                      <BadgeIndianRupee className="h-4 w-4" aria-hidden="true" />
                    </span>
                    <div className="min-w-0">
                      <p className="text-[13px] font-semibold text-ink">Payments</p>
                      <p className="mt-0.5 text-[12px] leading-snug text-muted">No payment gateway. Guests pay at the table or counter; you record cash, UPI, card or other when settling.</p>
                    </div>
                  </div>
                  <Badge tone="neutral">Manual</Badge>
                </li>
              </ul>
            </SectionCard>

            <SectionCard
              title="Change owner password"
              description="Use at least 10 characters. Other browser sessions are signed out."
              action={
                <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-cream text-ink">
                  <Lock className="h-4 w-4" aria-hidden="true" />
                </span>
              }
            >
              <form onSubmit={onPasswordSubmit} noValidate className="space-y-3.5">
                {pwError ? <InlineAlert tone="danger">{pwError}</InlineAlert> : null}
                <Field label="Current password" htmlFor="pw-current" required error={pwErrors.current}>
                  <Input
                    id="pw-current"
                    type={showPw ? 'text' : 'password'}
                    autoComplete="current-password"
                    value={pw.current}
                    invalid={Boolean(pwErrors.current)}
                    onChange={(event) => {
                      setPw((old) => ({ ...old, current: event.target.value }));
                      setPwError('');
                      if (pwErrors.current) setPwErrors((old) => ({ ...old, current: undefined }));
                    }}
                  />
                </Field>
                <Field label="New password" htmlFor="pw-next" required error={pwErrors.next} hint="At least 10 characters.">
                  <div className="relative">
                    <Input
                      id="pw-next"
                      type={showPw ? 'text' : 'password'}
                      autoComplete="new-password"
                      value={pw.next}
                      invalid={Boolean(pwErrors.next)}
                      className="pr-11"
                      onChange={(event) => {
                        setPw((old) => ({ ...old, next: event.target.value }));
                        setPwError('');
                        if (pwErrors.next) setPwErrors((old) => ({ ...old, next: undefined }));
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPw((value) => !value)}
                      aria-label={showPw ? 'Hide passwords' : 'Show passwords'}
                      className="absolute right-1.5 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg text-muted transition hover:bg-cream hover:text-ink"
                    >
                      {showPw ? <EyeOff className="h-4 w-4" aria-hidden="true" /> : <Eye className="h-4 w-4" aria-hidden="true" />}
                    </button>
                  </div>
                </Field>
                <Field label="Confirm new password" htmlFor="pw-confirm" required error={pwErrors.confirm}>
                  <Input
                    id="pw-confirm"
                    type={showPw ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={pw.confirm}
                    invalid={Boolean(pwErrors.confirm)}
                    onChange={(event) => {
                      setPw((old) => ({ ...old, confirm: event.target.value }));
                      setPwError('');
                      if (pwErrors.confirm) setPwErrors((old) => ({ ...old, confirm: undefined }));
                    }}
                  />
                </Field>
                <Button type="submit" variant="secondary" icon={KeyRound} loading={pwSaving} className="w-full">
                  Change password
                </Button>
                <p className="flex items-start gap-1.5 text-[11.5px] leading-relaxed text-muted">
                  <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  This browser stays signed in with a fresh session. Staff PINs are separate — reset those from the Employees page.
                </p>
              </form>
            </SectionCard>
          </div>
        </div>
      </div>
    </>
  );
}
