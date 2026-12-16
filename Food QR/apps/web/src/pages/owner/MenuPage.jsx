import { useEffect, useMemo, useRef, useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Edit3,
  FolderPlus,
  ImagePlus,
  Leaf,
  Plus,
  RefreshCw,
  Trash2,
  Upload,
  UtensilsCrossed,
  X,
} from 'lucide-react';
import { api, errorMessage } from '../../lib/api.js';
import { uploadImage } from '../../lib/upload.js';
import {
  bpsToPercentValue,
  cn,
  DEMO_ART_OPTIONS,
  FOOD_TYPE_META,
  formatQuantity,
  formatMoney,
  paiseToRupeeValue,
  percentInputToBps,
  rupeeInputToPaise,
  STOCK_UNIT_LABELS,
} from '../../lib/format.js';
import {
  Badge,
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  Field,
  FoodMark,
  InlineAlert,
  Input,
  Modal,
  PageHeader,
  PageLoading,
  SearchInput,
  Segmented,
  Select,
  Switch,
  Textarea,
} from '../../components/ui.jsx';
import { useToast } from '../../components/toast.jsx';

const FOOD_TYPES = ['VEG', 'NON_VEG', 'EGG', 'OTHER'];
const STOCK_UNITS = ['pcs', 'g', 'ml'];
const TAX_CATEGORIES = ['', 'Food', 'Beverages', 'Packaged', 'Other'];
const MAX_IMAGES = 8;

/* -------------------------------------------------------------------------- */
/*  Categories                                                                 */
/* -------------------------------------------------------------------------- */

function CategoryDialog({ open, onClose, category }) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [form, setForm] = useState({ name: '', sortOrder: '', active: true });
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    setForm({
      name: category?.name || '',
      sortOrder: category?.sortOrder !== undefined ? String(category.sortOrder) : '',
      active: category ? category.active !== false : true,
    });
    setError('');
  }, [open, category]);

  const onSubmit = async (event) => {
    event.preventDefault();
    if (submitting) return;
    const name = form.name.trim();
    if (!name) {
      setError('Enter a category name.');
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
      const payload = { name, active: form.active, ...(sortOrder !== undefined ? { sortOrder } : {}) };
      if (category) await api(`/owner/categories/${category.id}`, { method: 'PATCH', body: payload });
      else await api('/owner/categories', { method: 'POST', body: payload });
      await queryClient.invalidateQueries({ queryKey: ['owner'] });
      toast.success(category ? `Category “${name}” updated.` : `Category “${name}” added.`);
      onClose();
    } catch (submitError) {
      if (submitError?.code === 'CATEGORY_NAME_TAKEN') setError('A category with that name already exists.');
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
      title={category ? 'Edit category' : 'New category'}
      description="Categories group dishes on the owner menu, employee app and guest QR menu."
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={submitting}>
            Cancel
          </Button>
          <Button type="submit" form="category-form" loading={submitting}>
            {category ? 'Save category' : 'Add category'}
          </Button>
        </>
      }
    >
      <form id="category-form" onSubmit={onSubmit} noValidate className="space-y-4">
        {error ? <InlineAlert tone="danger">{error}</InlineAlert> : null}
        <Field label="Category name" htmlFor="category-name" required>
          <Input
            id="category-name"
            data-autofocus
            value={form.name}
            maxLength={80}
            placeholder="e.g. Starters"
            onChange={(event) => {
              setForm((old) => ({ ...old, name: event.target.value }));
              setError('');
            }}
          />
        </Field>
        <Field label="Display order" htmlFor="category-order" hint="Lower numbers appear first. Leave blank to add at the end.">
          <Input
            id="category-order"
            type="number"
            min={0}
            step={1}
            inputMode="numeric"
            value={form.sortOrder}
            placeholder="Automatic"
            onChange={(event) => setForm((old) => ({ ...old, sortOrder: event.target.value }))}
          />
        </Field>
        <Switch
          checked={form.active}
          onChange={(value) => setForm((old) => ({ ...old, active: value }))}
          label="Visible on the menu"
          description="Inactive categories and their dishes stay hidden until switched back on."
        />
      </form>
    </Modal>
  );
}

/* -------------------------------------------------------------------------- */
/*  Dish dialog                                                                */
/* -------------------------------------------------------------------------- */

let variantKeySeed = 0;
const nextVariantKey = () => `v-${Date.now()}-${(variantKeySeed += 1)}`;

function emptyVariant(overrides = {}) {
  return { key: nextVariantKey(), id: '', name: 'Regular', price: '', consumption: '', active: true, ...overrides };
}

function formFromItem(item, categories, fallbackCategoryId) {
  if (!item) {
    return {
      name: '',
      description: '',
      categoryId: fallbackCategoryId || categories[0]?.id || '',
      foodType: 'VEG',
      stockUnit: 'pcs',
      standardDailyPreparedQuantity: '0',
      taxRate: '',
      taxCategory: '',
      sortOrder: '',
      active: true,
      images: [],
      variants: [emptyVariant()],
    };
  }
  return {
    name: item.name || '',
    description: item.description || '',
    categoryId: item.categoryId || categories[0]?.id || '',
    foodType: item.foodType || 'VEG',
    stockUnit: item.stockUnit || 'pcs',
    standardDailyPreparedQuantity: String(item.standardDailyPreparedQuantity ?? 0),
    taxRate: item.taxRateBps === null || item.taxRateBps === undefined ? '' : String(bpsToPercentValue(item.taxRateBps)),
    taxCategory: item.taxCategory || '',
    sortOrder: String(item.sortOrder ?? 0),
    active: item.active !== false,
    images: (item.images || []).map((image) => ({ secureUrl: image.secureUrl, publicId: image.publicId || '', alt: image.alt || '' })),
    variants: (item.variants || []).map((variant) => ({
      key: nextVariantKey(),
      id: variant.id,
      name: variant.name,
      price: paiseToRupeeValue(variant.pricePaise),
      consumption: String(variant.consumptionAmount ?? 0),
      active: variant.active !== false,
    })),
  };
}

function DishDialog({ open, onClose, item, categories, storage, presetCategory = '' }) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const fileRef = useRef(null);
  const [form, setForm] = useState(() => formFromItem(null, [], ''));
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});
  const [submitting, setSubmitting] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [urlInput, setUrlInput] = useState('');
  const [uploadNote, setUploadNote] = useState('');

  useEffect(() => {
    if (!open) return;
    setForm(formFromItem(item, categories, presetCategory));
    setError('');
    setFieldErrors({});
    setUrlInput('');
    setUploadNote('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, item]);

  const setField = (key, value) => {
    setForm((old) => ({ ...old, [key]: value }));
    setError('');
    if (fieldErrors[key]) setFieldErrors((old) => ({ ...old, [key]: undefined }));
  };

  const setVariant = (key, patch) => {
    setForm((old) => ({ ...old, variants: old.variants.map((variant) => (variant.key === key ? { ...variant, ...patch } : variant)) }));
    setError('');
    if (fieldErrors.variants) setFieldErrors((old) => ({ ...old, variants: undefined }));
  };

  const addVariant = () => {
    setForm((old) => (old.variants.length >= 12 ? old : { ...old, variants: [...old.variants, emptyVariant({ name: '' })] }));
  };

  const removeVariant = (key) => {
    setForm((old) => (old.variants.length <= 1 ? old : { ...old, variants: old.variants.filter((variant) => variant.key !== key) }));
  };

  const addImage = (image) => {
    setForm((old) => {
      if (old.images.length >= MAX_IMAGES) return old;
      if (old.images.some((existing) => existing.secureUrl === image.secureUrl)) return old;
      return { ...old, images: [...old.images, { secureUrl: image.secureUrl, publicId: image.publicId || '', alt: image.alt || '' }] };
    });
    setError('');
  };

  const removeImage = (secureUrl) => {
    setForm((old) => ({ ...old, images: old.images.filter((image) => image.secureUrl !== secureUrl) }));
  };

  const onAddUrl = () => {
    const url = urlInput.trim();
    if (!url) return;
    if (!/^https:\/\//i.test(url) && !url.startsWith('/')) {
      setFieldErrors((old) => ({ ...old, images: 'Image URLs must start with https:// or be a bundled path starting with /.' }));
      return;
    }
    addImage({ secureUrl: url, publicId: '', alt: form.name });
    setUrlInput('');
    setFieldErrors((old) => ({ ...old, images: undefined }));
  };

  const onPickFile = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setFieldErrors((old) => ({ ...old, images: undefined }));
    if (!storage?.configured) {
      setFieldErrors((old) => ({ ...old, images: 'Image uploads are not configured on this server. Use bundled demo art or paste an HTTPS image URL.' }));
      return;
    }
    setUploading(true);
    setUploadNote('');
    try {
      const uploaded = await uploadImage(file, 'menu');
      addImage({ secureUrl: uploaded.secureUrl, publicId: uploaded.publicId, alt: form.name });
      toast.success('Image uploaded. Save the dish to keep it.');
    } catch (uploadError) {
      if (uploadError?.code === 'STORAGE_NOT_CONFIGURED') {
        setFieldErrors((old) => ({ ...old, images: 'Image uploads are not configured on this server. Use bundled demo art or paste an HTTPS image URL.' }));
      } else {
        setFieldErrors((old) => ({ ...old, images: errorMessage(uploadError) }));
      }
    } finally {
      setUploading(false);
    }
  };

  const validate = () => {
    const errors = {};
    if (form.name.trim().length < 1) errors.name = 'Enter the dish name.';
    if (!form.categoryId) errors.categoryId = 'Choose a category.';
    const prep = Number(form.standardDailyPreparedQuantity);
    if (!Number.isInteger(prep) || prep < 0) errors.standardDailyPreparedQuantity = 'Enter a whole number, 0 or higher.';
    if (form.taxRate.trim() !== '') {
      if (percentInputToBps(form.taxRate) === null) errors.taxRate = 'Use a percentage between 0 and 100 with up to 2 decimals.';
    }
    if (form.sortOrder.trim() !== '') {
      const sortOrder = Number(form.sortOrder);
      if (!Number.isInteger(sortOrder) || sortOrder < 0) errors.sortOrder = 'Display order must be a whole number, 0 or higher.';
    }

    const activeCategory = categories.find((category) => category.id === form.categoryId);
    if (activeCategory && activeCategory.active === false && form.active) {
      errors.categoryId = 'This category is inactive. Pick an active category or keep the dish inactive.';
    }

    const variants = [];
    const variantError = [];
    let variantMessage = '';
    form.variants.forEach((variant, index) => {
      const name = variant.name.trim();
      const pricePaise = rupeeInputToPaise(variant.price);
      const consumptionAmount = Number(variant.consumption);
      const issues = [];
      if (!name) issues.push('name');
      if (pricePaise === null) issues.push('price');
      if (variant.consumption.trim() === '' || !Number.isInteger(consumptionAmount) || consumptionAmount < 0) issues.push('consumption');
      if (issues.length) {
        variantError.push(`${index}-${issues.join(',')}`);
        if (!variantMessage) variantMessage = `Check variant ${index + 1}: name, price (₹) and consumption (${STOCK_UNIT_LABELS[form.stockUnit] || form.stockUnit}) are required.`;
        return;
      }
      variants.push({
        ...(variant.id ? { id: variant.id } : {}),
        name,
        pricePaise,
        consumptionAmount,
        active: variant.active !== false,
      });
    });
    if (variantError.length) errors.variants = variantMessage;
    else if (!variants.some((variant) => variant.active)) errors.variants = 'Keep at least one active portion/variant.';
    if (!variantError.length && form.variants.length > 12) errors.variants = 'Up to 12 variants per dish.';

    setFieldErrors(errors);
    if (Object.keys(errors).length) return null;

    return {
      name: form.name.trim(),
      description: form.description.trim(),
      category: form.categoryId,
      foodType: form.foodType,
      images: form.images.map((image) => ({ secureUrl: image.secureUrl, publicId: image.publicId || '', alt: image.alt || form.name.trim() })),
      variants,
      stockUnit: form.stockUnit,
      standardDailyPreparedQuantity: prep,
      taxRateBps: form.taxRate.trim() === '' ? null : percentInputToBps(form.taxRate),
      taxCategory: form.taxCategory,
      active: form.active,
      sortOrder: form.sortOrder.trim() === '' ? 0 : Number(form.sortOrder),
    };
  };

  const onSubmit = async (event) => {
    event?.preventDefault();
    if (submitting) return;
    const payload = validate();
    if (!payload) return;
    setSubmitting(true);
    setError('');
    try {
      if (item) await api(`/owner/menu-items/${item.id}`, { method: 'PATCH', body: payload });
      else await api('/owner/menu-items', { method: 'POST', body: payload });
      await queryClient.invalidateQueries({ queryKey: ['owner'] });
      toast.success(item ? `“${payload.name}” updated.` : `“${payload.name}” added to the menu.`);
      onClose();
    } catch (submitError) {
      if (submitError?.code === 'VARIANTS_REQUIRED') setFieldErrors((old) => ({ ...old, variants: 'Keep at least one active portion/variant.' }));
      else if (submitError?.code === 'CATEGORY_NAME_TAKEN') setError('Category conflict — reload the page and try again.');
      else setError(errorMessage(submitError));
    } finally {
      setSubmitting(false);
    }
  };

  const unit = form.stockUnit;
  const unitLabel = STOCK_UNIT_LABELS[unit] || unit;
  const demoCount = form.images.filter((image) => image.secureUrl.startsWith('/demo-images/')).length;

  return (
    <Modal
      open={open}
      onClose={submitting ? () => {} : onClose}
      size="xl"
      title={item ? `Edit ${item.name}` : 'New dish'}
      description="Portions share one prepared base quantity. Consumption is how much of that base one portion uses."
      footer={
        <>
          <span className="mr-auto hidden text-[12px] text-muted sm:block">Changes go live on the owner console, employee app and QR menu immediately.</span>
          <Button variant="secondary" onClick={onClose} disabled={submitting}>
            Cancel
          </Button>
          <Button type="submit" form="dish-form" loading={submitting}>
            {item ? 'Save dish' : 'Add dish'}
          </Button>
        </>
      }
    >
      <form id="dish-form" onSubmit={onSubmit} noValidate className="space-y-6">
        {error ? <InlineAlert tone="danger">{error}</InlineAlert> : null}

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Dish name" htmlFor="dish-name" required error={fieldErrors.name} className="sm:col-span-2">
            <Input
              id="dish-name"
              data-autofocus
              value={form.name}
              maxLength={120}
              placeholder="e.g. Paneer Tikka"
              invalid={Boolean(fieldErrors.name)}
              onChange={(event) => setField('name', event.target.value)}
            />
          </Field>
          <Field label="Category" htmlFor="dish-category" required error={fieldErrors.categoryId}>
            <Select id="dish-category" value={form.categoryId} invalid={Boolean(fieldErrors.categoryId)} onChange={(event) => setField('categoryId', event.target.value)}>
              <option value="">{categories.length ? 'Choose a category' : 'Create a category first'}</option>
              {categories.map((category) => (
                <option key={category.id} value={category.id}>
                  {category.name}
                  {category.active === false ? ' (inactive)' : ''}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Food type" htmlFor="dish-food-type" hint="Shown as the veg / non-veg mark guests look for.">
            <Select id="dish-food-type" value={form.foodType} onChange={(event) => setField('foodType', event.target.value)}>
              {FOOD_TYPES.map((type) => (
                <option key={type} value={type}>
                  {FOOD_TYPE_META[type]?.label || type}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Description" htmlFor="dish-description" hint="Optional — one or two appetising lines for the QR menu." className="sm:col-span-2">
            <Textarea id="dish-description" rows={2} maxLength={800} value={form.description} placeholder="Char-grilled cottage cheese, smoked spices, mint chutney…" onChange={(event) => setField('description', event.target.value)} />
          </Field>
        </div>

        {/* Images */}
        <section aria-labelledby="dish-images-heading">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 id="dish-images-heading" className="text-[13px] font-bold uppercase tracking-[0.09em] text-muted">
                Photos
              </h3>
              <p className="mt-0.5 text-[12px] text-muted">First image is the cover. Up to {MAX_IMAGES} images.</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={onPickFile} aria-label="Upload dish image" />
              <Button size="sm" variant="secondary" icon={Upload} loading={uploading} disabled={form.images.length >= MAX_IMAGES} onClick={() => fileRef.current?.click()}>
                Upload
              </Button>
            </div>
          </div>

          {!storage?.configured ? (
            <p className="mb-3 rounded-xl border border-line bg-cream/60 px-3 py-2 text-[12px] leading-relaxed text-muted">
              Cloud image uploads are not configured on this server ({storage?.provider || 'Cloudinary'} keys missing). Use the bundled demo art below, or paste an HTTPS image URL.
            </p>
          ) : null}
          {uploadNote ? <p className="mb-3 text-[12px] text-muted">{uploadNote}</p> : null}
          {fieldErrors.images ? <p className="mb-3 text-[12.5px] font-medium text-danger">{fieldErrors.images}</p> : null}

          {form.images.length ? (
            <div className="mb-3 flex flex-wrap gap-2.5">
              {form.images.map((image, index) => (
                <div key={image.secureUrl} className="group relative h-20 w-28 overflow-hidden rounded-xl border border-line bg-cream">
                  <img src={image.secureUrl} alt={image.alt || form.name || 'Dish image'} className="h-full w-full object-cover" />
                  {index === 0 ? <span className="absolute left-1 top-1 rounded-md bg-[#163329] px-1.5 py-0.5 text-[9.5px] font-bold uppercase tracking-wide text-[#F4EFE2]">Cover</span> : null}
                  <button
                    type="button"
                    onClick={() => removeImage(image.secureUrl)}
                    aria-label={`Remove image ${index + 1}`}
                    className="absolute right-1 top-1 flex h-6 w-6 items-center justify-center rounded-lg bg-[#163329]/85 text-white opacity-90 transition hover:bg-danger"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              ))}
            </div>
          ) : null}

          <div className="flex flex-col gap-2 sm:flex-row">
            <div className="flex min-w-0 flex-1 gap-2">
              <Input
                aria-label="Image URL"
                placeholder="https://… image URL"
                value={urlInput}
                disabled={form.images.length >= MAX_IMAGES}
                onChange={(event) => setUrlInput(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault();
                    onAddUrl();
                  }
                }}
              />
              <Button variant="secondary" onClick={onAddUrl} disabled={!urlInput.trim() || form.images.length >= MAX_IMAGES}>
                Add URL
              </Button>
            </div>
          </div>

          <div className="mt-3">
            <p className="mb-1.5 flex items-center gap-1.5 text-[12px] font-semibold text-[#4E5A53]">
              <ImagePlus className="h-3.5 w-3.5" aria-hidden="true" /> Bundled demo art
            </p>
            <div className="grid grid-cols-4 gap-2 sm:grid-cols-8">
              {DEMO_ART_OPTIONS.map((option) => {
                const used = form.images.some((image) => image.secureUrl === option.url);
                return (
                  <button
                    key={option.url}
                    type="button"
                    title={option.label}
                    aria-label={`Use ${option.label} artwork`}
                    aria-pressed={used}
                    disabled={used || form.images.length >= MAX_IMAGES}
                    onClick={() => addImage({ secureUrl: option.url, publicId: '', alt: form.name || option.label })}
                    className={cn(
                      'group relative aspect-[4/3] overflow-hidden rounded-xl border bg-cream transition',
                      used ? 'border-brand ring-2 ring-brand/30' : 'border-line hover:border-line-strong hover:shadow-card',
                      'disabled:cursor-not-allowed disabled:opacity-60',
                    )}
                  >
                    <img src={option.url} alt="" className="h-full w-full object-cover transition group-hover:scale-105" />
                    {used ? <span className="absolute inset-0 flex items-center justify-center bg-brand/15 text-[10px] font-bold text-brand-dark">Added</span> : null}
                  </button>
                );
              })}
            </div>
            {demoCount > 0 ? <p className="mt-1.5 text-[11.5px] text-muted">{demoCount} bundled artwork {demoCount === 1 ? 'image' : 'images'} selected.</p> : null}
          </div>
        </section>

        {/* Portions */}
        <section aria-labelledby="dish-variants-heading">
          <div className="mb-2 flex flex-wrap items-end justify-between gap-2">
            <div>
              <h3 id="dish-variants-heading" className="text-[13px] font-bold uppercase tracking-[0.09em] text-muted">
                Portions & pricing
              </h3>
              <p className="mt-0.5 text-[12px] text-muted">
                Consumption is how much of today’s prepared base ({unitLabel}) one portion uses. Use 0 to sell it without tracking stock (e.g. a bottle).
              </p>
            </div>
            <Button size="sm" variant="secondary" icon={Plus} onClick={addVariant} disabled={form.variants.length >= 12}>
              Add portion
            </Button>
          </div>

          {fieldErrors.variants ? <p className="mb-2 text-[12.5px] font-medium text-danger">{fieldErrors.variants}</p> : null}

          <div className="space-y-2.5">
            {form.variants.map((variant, index) => {
              const pricePaise = rupeeInputToPaise(variant.price);
              return (
                <div key={variant.key} className="rounded-2xl border border-line bg-[#FBFAF7] p-3">
                  <div className="grid gap-2.5 sm:grid-cols-[1.2fr_0.9fr_1fr_auto] sm:items-end">
                    <Field label={`Portion ${index + 1} name`} htmlFor={`variant-name-${variant.key}`} required>
                      <Input
                        id={`variant-name-${variant.key}`}
                        value={variant.name}
                        maxLength={60}
                        placeholder="Half / Full / 500 g"
                        onChange={(event) => setVariant(variant.key, { name: event.target.value })}
                      />
                    </Field>
                    <Field label="Price (₹)" htmlFor={`variant-price-${variant.key}`} required error={variant.price.trim() !== '' && pricePaise === null ? 'Invalid price' : undefined}>
                      <Input
                        id={`variant-price-${variant.key}`}
                        inputMode="decimal"
                        value={variant.price}
                        placeholder="280"
                        invalid={variant.price.trim() !== '' && pricePaise === null}
                        onChange={(event) => setVariant(variant.key, { price: event.target.value })}
                      />
                    </Field>
                    <Field label={`Consumption (${unitLabel})`} htmlFor={`variant-consumption-${variant.key}`} required>
                      <Input
                        id={`variant-consumption-${variant.key}`}
                        type="number"
                        min={0}
                        step={1}
                        inputMode="numeric"
                        value={variant.consumption}
                        placeholder="0"
                        onChange={(event) => setVariant(variant.key, { consumption: event.target.value })}
                      />
                    </Field>
                    <div className="flex items-center justify-between gap-2 sm:justify-end sm:pb-1">
                      <label className="inline-flex cursor-pointer items-center gap-1.5 text-[12.5px] font-medium text-[#4E5A53]">
                        <input
                          type="checkbox"
                          checked={variant.active !== false}
                          onChange={(event) => setVariant(variant.key, { active: event.target.checked })}
                          className="h-4 w-4 rounded accent-[#246B4D]"
                        />
                        Active
                      </label>
                      <button
                        type="button"
                        onClick={() => removeVariant(variant.key)}
                        disabled={form.variants.length <= 1}
                        aria-label={`Remove portion ${index + 1}`}
                        className="flex h-9 w-9 items-center justify-center rounded-xl text-muted transition hover:bg-danger-soft hover:text-danger disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-muted"
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Preparation & tax */}
        <section aria-labelledby="dish-prep-heading">
          <h3 id="dish-prep-heading" className="mb-2 text-[13px] font-bold uppercase tracking-[0.09em] text-muted">
            Daily preparation & tax
          </h3>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <Field label="Base stock unit" htmlFor="dish-unit" hint="What the kitchen prepares and reserves in.">
              <Select id="dish-unit" value={form.stockUnit} onChange={(event) => setField('stockUnit', event.target.value)}>
                {STOCK_UNITS.map((unitValue) => (
                  <option key={unitValue} value={unitValue}>
                    {unitValue === 'pcs' ? 'Portions / pieces (pcs)' : STOCK_UNIT_LABELS[unitValue]}
                  </option>
                ))}
              </Select>
            </Field>
            <Field
              label={`Standard daily prepared (${unitLabel})`}
              htmlFor="dish-prep"
              required
              error={fieldErrors.standardDailyPreparedQuantity}
              hint="Used as the fresh default each business day. Today’s override never changes this."
            >
              <Input
                id="dish-prep"
                type="number"
                min={0}
                step={1}
                inputMode="numeric"
                value={form.standardDailyPreparedQuantity}
                invalid={Boolean(fieldErrors.standardDailyPreparedQuantity)}
                onChange={(event) => setField('standardDailyPreparedQuantity', event.target.value)}
              />
            </Field>
            <Field label="Tax rate %" htmlFor="dish-tax-rate" error={fieldErrors.taxRate} hint="Leave blank to inherit the restaurant’s default tax rate.">
              <Input
                id="dish-tax-rate"
                inputMode="decimal"
                placeholder="Default"
                value={form.taxRate}
                invalid={Boolean(fieldErrors.taxRate)}
                onChange={(event) => setField('taxRate', event.target.value)}
              />
            </Field>
            <Field label="Tax category" htmlFor="dish-tax-category" hint="Optional label used on tax invoices.">
              <Select id="dish-tax-category" value={form.taxCategory} onChange={(event) => setField('taxCategory', event.target.value)}>
                {TAX_CATEGORIES.map((category) => (
                  <option key={category} value={category}>
                    {category || 'None'}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Display order" htmlFor="dish-sort" error={fieldErrors.sortOrder} hint="Lower numbers appear first within the category.">
              <Input
                id="dish-sort"
                type="number"
                min={0}
                step={1}
                inputMode="numeric"
                value={form.sortOrder}
                invalid={Boolean(fieldErrors.sortOrder)}
                onChange={(event) => setField('sortOrder', event.target.value)}
              />
            </Field>
            <div className="flex items-end pb-1">
              <Switch
                className="w-full"
                checked={form.active}
                onChange={(value) => setField('active', value)}
                label="Available on the menu"
                description="Off hides it from ordering without deleting history."
              />
            </div>
          </div>
        </section>
      </form>
    </Modal>
  );
}

/* -------------------------------------------------------------------------- */
/*  Dish card                                                                  */
/* -------------------------------------------------------------------------- */

function DishCard({ item, onEdit, onDelete, onToggleActive, toggling }) {
  const cover = item.images?.[0]?.secureUrl;
  return (
    <article className={cn('card flex flex-col overflow-hidden transition hover:shadow-lift', item.active === false && 'opacity-80')}>
      <div className="relative aspect-[16/9] w-full overflow-hidden bg-cream">
        {cover ? (
          <img src={cover} alt={item.images[0]?.alt || item.name} loading="lazy" className="h-full w-full object-cover" />
        ) : (
          <div className="flex h-full w-full items-center justify-center bg-[radial-gradient(circle_at_30%_20%,#F5F1E6,#E7E1D2)] text-[#B8B2A2]">
            <UtensilsCrossed className="h-8 w-8" aria-hidden="true" />
          </div>
        )}
        <div className="absolute left-3 top-3 flex items-center gap-1.5">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-white/95 px-2 py-1 shadow-sm backdrop-blur">
            <FoodMark type={item.foodType} />
            <span className="text-[11px] font-bold text-ink">{FOOD_TYPE_META[item.foodType]?.label || item.foodType}</span>
          </span>
        </div>
        <div className="absolute right-3 top-3">
          {item.active === false ? <Badge tone="neutral">Hidden</Badge> : <Badge tone="success">On menu</Badge>}
        </div>
      </div>

      <div className="flex flex-1 flex-col p-4">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h3 className="truncate text-[16px] font-semibold tracking-[-0.01em] text-ink">{item.name}</h3>
            <p className="mt-0.5 text-[11.5px] font-medium uppercase tracking-[0.08em] text-muted">{item.categoryName}</p>
          </div>
          {item.taxRateBps !== null && item.taxRateBps !== undefined ? <Badge tone="neutral">{bpsToPercentValue(item.taxRateBps)}% tax</Badge> : null}
        </div>

        {item.description ? <p className="mt-2 line-clamp-2 text-[13px] leading-relaxed text-muted">{item.description}</p> : null}

        <ul className="mt-3.5 space-y-1.5 border-t border-line/80 pt-3">
          {item.variants.map((variant) => (
            <li key={variant.id} className={cn('flex items-center justify-between gap-2 text-[12.5px]', variant.active === false && 'opacity-50')}>
              <span className="flex min-w-0 items-center gap-1.5 text-[#4E5A53]">
                <span className="truncate font-medium text-ink">{variant.name}</span>
                <span className="shrink-0 text-muted">
                  · {formatQuantity(variant.consumptionAmount, item.stockUnit)}
                </span>
                {variant.active === false ? <span className="shrink-0 text-[10.5px] font-semibold uppercase text-muted">off</span> : null}
              </span>
              <span className="tabular shrink-0 font-semibold text-ink">{formatMoney(variant.pricePaise)}</span>
            </li>
          ))}
        </ul>

        <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-muted">
          <span className="inline-flex items-center gap-1.5">
            <Leaf className="h-3.5 w-3.5 text-brand" aria-hidden="true" />
            Standard prep: <span className="font-semibold text-ink">{formatQuantity(item.standardDailyPreparedQuantity, item.stockUnit)}</span>
          </span>
          {item.taxCategory ? <Badge tone="neutral">{item.taxCategory}</Badge> : null}
        </div>

        <div className="mt-3.5 flex items-center justify-between gap-2 border-t border-line/80 pt-3">
          <label className="inline-flex cursor-pointer items-center gap-2 text-[12px] font-medium text-muted">
            <input
              type="checkbox"
              checked={item.active !== false}
              disabled={toggling}
              onChange={(event) => onToggleActive(item, event.target.checked)}
              className="h-4 w-4 rounded accent-[#246B4D]"
              aria-label={`${item.name} available on the menu`}
            />
            Available
          </label>
          <div className="flex items-center gap-1.5">
            <Button size="sm" variant="secondary" icon={Edit3} onClick={() => onEdit(item)}>
              Edit
            </Button>
            <Button size="icon-sm" variant="ghost" icon={Trash2} aria-label={`Delete ${item.name}`} title="Delete dish" onClick={() => onDelete(item)} />
          </div>
        </div>
      </div>
    </article>
  );
}

/* -------------------------------------------------------------------------- */
/*  Page                                                                       */
/* -------------------------------------------------------------------------- */

export function MenuPage() {
  const { storage } = useOutletContext();
  const toast = useToast();
  const queryClient = useQueryClient();
  const menuQuery = useQuery({ queryKey: ['owner', 'menu'], queryFn: () => api('/owner/menu-items') });

  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [foodFilter, setFoodFilter] = useState('ALL');
  const [search, setSearch] = useState('');
  const [dishDialog, setDishDialog] = useState({ open: false, item: null, presetCategory: '' });
  const [categoryDialog, setCategoryDialog] = useState({ open: false, category: null });
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  const [togglingId, setTogglingId] = useState(null);

  const categories = useMemo(
    () => [...(menuQuery.data?.categories || [])].sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || a.name.localeCompare(b.name)),
    [menuQuery.data],
  );
  const items = useMemo(
    () =>
      [...(menuQuery.data?.items || [])].sort(
        (a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || a.name.localeCompare(b.name),
      ),
    [menuQuery.data],
  );

  const countsByCategory = useMemo(() => {
    const map = new Map();
    for (const item of items) map.set(item.categoryId, (map.get(item.categoryId) || 0) + 1);
    return map;
  }, [items]);

  useEffect(() => {
    if (categoryFilter !== 'ALL' && categories.length && !categories.some((category) => category.id === categoryFilter)) {
      setCategoryFilter('ALL');
    }
  }, [categories, categoryFilter]);

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    return items.filter((item) => {
      if (categoryFilter !== 'ALL' && item.categoryId !== categoryFilter) return false;
      if (foodFilter !== 'ALL' && item.foodType !== foodFilter) return false;
      if (!term) return true;
      return `${item.name} ${item.description} ${item.categoryName}`.toLowerCase().includes(term);
    });
  }, [items, categoryFilter, foodFilter, search]);

  const activeCategory = categories.find((category) => category.id === categoryFilter);
  const activeFilters = Boolean(search.trim()) || foodFilter !== 'ALL' || categoryFilter !== 'ALL';

  const clearFilters = () => {
    setSearch('');
    setFoodFilter('ALL');
    setCategoryFilter('ALL');
  };

  const openNewDish = (presetCategory = '') => {
    if (!categories.length) {
      toast.info('Create a category first, then add dishes to it.');
      setCategoryDialog({ open: true, category: null });
      return;
    }
    setDishDialog({ open: true, item: null, presetCategory });
  };

  const onToggleActive = async (item, active) => {
    setTogglingId(item.id);
    try {
      await api(`/owner/menu-items/${item.id}`, { method: 'PATCH', body: { active } });
      await queryClient.invalidateQueries({ queryKey: ['owner'] });
      toast.success(active ? `“${item.name}” is back on the menu.` : `“${item.name}” is hidden from ordering.`);
    } catch (toggleError) {
      toast.error(errorMessage(toggleError));
    } finally {
      setTogglingId(null);
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    setDeleteError('');
    try {
      if (deleteTarget.type === 'item') await api(`/owner/menu-items/${deleteTarget.id}`, { method: 'DELETE' });
      else await api(`/owner/categories/${deleteTarget.id}`, { method: 'DELETE' });
      await queryClient.invalidateQueries({ queryKey: ['owner'] });
      toast.success(deleteTarget.type === 'item' ? `“${deleteTarget.name}” deleted. Past sales keep their snapshots.` : `Category “${deleteTarget.name}” deleted.`);
      if (deleteTarget.type === 'category' && categoryFilter === deleteTarget.id) setCategoryFilter('ALL');
      setDeleteTarget(null);
    } catch (removeError) {
      if (removeError?.code === 'CATEGORY_NOT_EMPTY') setDeleteError('This category still has dishes. Move or delete them first.');
      else if (removeError?.code === 'TABLE_HAS_OPEN_ORDERS') setDeleteError(errorMessage(removeError));
      else setDeleteError(errorMessage(removeError));
    } finally {
      setDeleting(false);
    }
  };

  return (
    <>
      <PageHeader
        eyebrow="Menu"
        title="Dishes, portions & prices"
        description="Build the menu once — the owner console, employee app and table QR menu all read from this list, with live availability from today’s kitchen prep."
        actions={
          <>
            <Button variant="secondary" icon={RefreshCw} loading={menuQuery.isFetching && !menuQuery.isLoading} onClick={() => menuQuery.refetch()}>
              Refresh
            </Button>
            <Button variant="secondary" icon={FolderPlus} onClick={() => setCategoryDialog({ open: true, category: null })}>
              New category
            </Button>
            <Button icon={Plus} onClick={() => openNewDish(categoryFilter === 'ALL' ? '' : categoryFilter)}>
              New dish
            </Button>
          </>
        }
      />

      {menuQuery.isLoading ? (
        <PageLoading label="Loading the menu" />
      ) : menuQuery.isError ? (
        <ErrorState title="We could not load the menu" message={errorMessage(menuQuery.error)} onRetry={() => menuQuery.refetch()} />
      ) : (
        <div className="grid gap-5 lg:grid-cols-[236px_minmax(0,1fr)] xl:grid-cols-[256px_minmax(0,1fr)]">
          {/* Category rail */}
          <aside className="min-w-0">
            <Card className="p-3 lg:sticky lg:top-[84px]">
              <div className="flex items-center justify-between px-2 pb-2 pt-1">
                <h2 className="text-[11.5px] font-bold uppercase tracking-[0.12em] text-muted">Categories</h2>
                <button
                  type="button"
                  onClick={() => setCategoryDialog({ open: true, category: null })}
                  aria-label="Add category"
                  title="Add category"
                  className="flex h-7 w-7 items-center justify-center rounded-lg text-brand-dark transition hover:bg-brand-soft"
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
              <ul className="no-scrollbar flex gap-1.5 overflow-x-auto lg:flex-col lg:gap-0.5 lg:overflow-visible">
                <li className="shrink-0 lg:w-full">
                  <button
                    type="button"
                    onClick={() => setCategoryFilter('ALL')}
                    aria-current={categoryFilter === 'ALL' ? 'true' : undefined}
                    className={cn(
                      'flex w-full items-center justify-between gap-2 whitespace-nowrap rounded-xl px-3 py-2 text-left text-[13px] font-semibold transition',
                      categoryFilter === 'ALL' ? 'bg-brand-soft text-brand-dark' : 'text-[#4E5A53] hover:bg-cream/70 hover:text-ink',
                    )}
                  >
                    All dishes
                    <span className={cn('tabular rounded-full px-1.5 py-0.5 text-[10.5px] leading-none', categoryFilter === 'ALL' ? 'bg-white/80 text-brand-dark' : 'bg-black/5 text-muted')}>{items.length}</span>
                  </button>
                </li>
                {categories.map((category) => {
                  const active = categoryFilter === category.id;
                  return (
                    <li key={category.id} className="shrink-0 lg:w-full">
                      <div
                        className={cn(
                          'group flex items-center gap-1 rounded-xl pr-1 transition',
                          active ? 'bg-brand-soft text-brand-dark' : 'text-[#4E5A53] hover:bg-cream/70',
                        )}
                      >
                        <button
                          type="button"
                          onClick={() => setCategoryFilter(category.id)}
                          aria-current={active ? 'true' : undefined}
                          className="flex min-w-0 flex-1 items-center justify-between gap-2 whitespace-nowrap rounded-xl px-3 py-2 text-left text-[13px] font-semibold lg:whitespace-normal"
                        >
                          <span className={cn('truncate', category.active === false && 'opacity-60')}>
                            {category.name}
                            {category.active === false ? <span className="ml-1 text-[10px] font-bold uppercase text-muted">off</span> : null}
                          </span>
                          <span className={cn('tabular rounded-full px-1.5 py-0.5 text-[10.5px] leading-none', active ? 'bg-white/80 text-brand-dark' : 'bg-black/5 text-muted')}>
                            {countsByCategory.get(category.id) || 0}
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setCategoryDialog({ open: true, category })}
                          aria-label={`Edit category ${category.name}`}
                          title="Edit category"
                          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-muted opacity-100 transition hover:bg-white hover:text-ink lg:opacity-70 lg:group-hover:opacity-100"
                        >
                          <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setDeleteError('');
                            setDeleteTarget({ type: 'category', id: category.id, name: category.name });
                          }}
                          aria-label={`Delete category ${category.name}`}
                          title="Delete category"
                          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-muted opacity-100 transition hover:bg-danger-soft hover:text-danger lg:opacity-70 lg:group-hover:opacity-100"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
              {categories.length === 0 ? (
                <div className="mt-2 hidden rounded-xl border border-dashed border-line-strong px-3 py-3 text-[12px] leading-relaxed text-muted lg:block">
                  No categories yet. Add one to start building the menu.
                </div>
              ) : null}
            </Card>
          </aside>

          {/* Dishes */}
          <div className="min-w-0">
            <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center">
              <SearchInput className="flex-1" value={search} onChange={setSearch} placeholder="Search dishes, descriptions…" />
              <div className="no-scrollbar overflow-x-auto">
                <Segmented
                  size="sm"
                  ariaLabel="Filter by food type"
                  value={foodFilter}
                  onChange={setFoodFilter}
                  options={[
                    { value: 'ALL', label: 'All' },
                    { value: 'VEG', label: 'Veg' },
                    { value: 'NON_VEG', label: 'Non-veg' },
                    { value: 'EGG', label: 'Egg' },
                  ]}
                />
              </div>
              {activeFilters ? (
                <button type="button" onClick={clearFilters} className="shrink-0 text-[12.5px] font-semibold text-brand-dark underline-offset-2 hover:underline">
                  Clear
                </button>
              ) : null}
            </div>

            {items.length === 0 ? (
              <Card>
                <EmptyState
                  icon={UtensilsCrossed}
                  title={categories.length ? 'Your menu is empty' : 'Start with a category'}
                  description={
                    categories.length
                      ? 'Add your first dish with its portions and prices. It appears on the QR menu right away.'
                      : 'Create a category such as Starters, Mains or Drinks, then add dishes to it.'
                  }
                  action={
                    <Button icon={Plus} onClick={() => openNewDish()}>
                      {categories.length ? 'Add your first dish' : 'Create a category'}
                    </Button>
                  }
                />
              </Card>
            ) : filtered.length === 0 ? (
              <Card>
                <EmptyState
                  icon={UtensilsCrossed}
                  title="No dishes match these filters"
                  description="Try a different search or category."
                  action={
                    <Button variant="secondary" onClick={clearFilters}>
                      Clear filters
                    </Button>
                  }
                />
              </Card>
            ) : (
              <>
                <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
                  <h2 className="font-display text-[22px] leading-none tracking-[-0.01em] text-ink">{activeCategory ? activeCategory.name : 'All dishes'}</h2>
                  <p className="text-[12.5px] text-muted">
                    {filtered.length} {filtered.length === 1 ? 'dish' : 'dishes'}
                    {activeCategory && activeCategory.active === false ? ' · category hidden from ordering' : ''}
                  </p>
                </div>
                <div className="grid gap-4 sm:grid-cols-2 2xl:grid-cols-3">
                  {filtered.map((item) => (
                    <DishCard
                      key={item.id}
                      item={item}
                      toggling={togglingId === item.id}
                      onEdit={(dish) => setDishDialog({ open: true, item: dish, presetCategory: '' })}
                      onDelete={(dish) => {
                        setDeleteError('');
                        setDeleteTarget({ type: 'item', id: dish.id, name: dish.name });
                      }}
                      onToggleActive={onToggleActive}
                    />
                  ))}
                </div>
              </>
            )}
          </div>
        </div>
      )}

      <DishDialog
        key={`${dishDialog.open ? 'open' : 'closed'}-${dishDialog.item?.id || 'new'}`}
        open={dishDialog.open}
        onClose={() => setDishDialog({ open: false, item: null, presetCategory: '' })}
        item={dishDialog.item}
        categories={categories}
        storage={storage}
        presetCategory={dishDialog.presetCategory}
      />
      <CategoryDialog open={categoryDialog.open} onClose={() => setCategoryDialog({ open: false, category: null })} category={categoryDialog.category} />
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => {
          if (!deleting) setDeleteTarget(null);
        }}
        onConfirm={confirmDelete}
        loading={deleting}
        tone="danger"
        title={deleteTarget?.type === 'item' ? `Delete ${deleteTarget?.name}?` : `Delete category ${deleteTarget?.name}?`}
        description={
          deleteTarget?.type === 'item'
            ? 'The dish disappears from the menu and QR ordering. Past orders and sales reports keep their recorded name and price snapshots.'
            : 'Only empty categories can be deleted. Dishes must be moved or deleted first.'
        }
        confirmLabel={deleteTarget?.type === 'item' ? 'Delete dish' : 'Delete category'}
      >
        {deleteError ? <InlineAlert tone="danger">{deleteError}</InlineAlert> : null}
      </ConfirmDialog>
    </>
  );
}
