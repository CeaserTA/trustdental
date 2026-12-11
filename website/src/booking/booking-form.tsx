'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { type FieldErrors, type Resolver, useController, useForm } from 'react-hook-form';
import { BookingDatePicker } from './booking-date-picker';
import { bookingRequestsPath, type BookingDate, type BookingOption, receivedPath, returningOptions, serviceErrorMessage, slotLabel } from './details';
import {
  bookingFormSchema, type BookingError, type BookingFormValues, type BookingReceipt,
  type BookingRequest,
} from './schema';
import { useReceipt } from './receipt-state';
import { SecurityCheck } from './turnstile';
import { useAvailability } from './use-availability';

type FormField = keyof BookingFormValues;
type FormOutput = ReturnType<typeof bookingFormSchema.parse>;
const control = 'booking-control w-full rounded-control border border-line-strong bg-surface px-3 py-2 text-base text-ink aria-invalid:border-error';
const controlLabel = 'text-sm font-medium';

const resolveForm: Resolver<BookingFormValues, unknown, FormOutput> = (values) => {
  const parsed = bookingFormSchema.safeParse(values);
  if (parsed.success) return { values: parsed.data, errors: {} };
  const errors = Object.fromEntries(
    Object.entries(parsed.error.flatten().fieldErrors).map(([field, messages]) => [field, { type: 'validation', message: messages[0] }]),
  ) as FieldErrors<BookingFormValues>;
  return { values: {}, errors };
};

function Field({ name, label, optional, message, hint, className = 'lg:col-span-2', children }: {
  name: FormField;
  label: string;
  optional?: boolean;
  message?: string;
  hint?: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className={`flex min-w-0 flex-col gap-1 ${className}`}>
      <label htmlFor={name} className={controlLabel}>
        {label}{optional && <span className="font-normal text-secondary"> (optional)</span>}
      </label>
      {children}
      {hint && <p id={`${name}-hint`} className="text-xs text-secondary">{hint}</p>}
      {message && <p id={`${name}-error`} className="text-sm text-error-ink">{message}</p>}
    </div>
  );
}

export function BookingForm({ services, dentists, insurance, dates, consent, siteKey, apiOrigin }: {
  services: BookingOption[];
  dentists: BookingOption[];
  insurance: BookingOption[];
  dates: BookingDate[];
  consent: { text: string; version: number };
  siteKey: string;
  apiOrigin: string;
}) {
  const router = useRouter();
  const query = useSearchParams();
  const { showReceipt } = useReceipt();
  const [token, setToken] = useState('');
  const [securityRevision, setSecurityRevision] = useState(0);
  const [submitMessage, setSubmitMessage] = useState('');
  const loadedAt = useRef('');
  const sending = useRef(false);
  const selectedService = query.get('service_id') ?? '';
  const preselected = services.some(({ id }) => String(id) === selectedService) ? selectedService : '';
  const { control: formControl, register, watch, resetField, setError, handleSubmit, formState: { errors, isSubmitting } } =
    useForm<BookingFormValues, unknown, FormOutput>({
      resolver: resolveForm,
      defaultValues: {
        service_id: preselected, preferred_dentist_id: '', date: '', preferred_starts_at: '',
        full_name: '', phone: '', email: '', is_returning_patient: '', insurance_choice: '',
        insurance_other: '', reason: '', consent_given: false, website: '',
      },
    });
  const { field: dateField } = useController({ name: 'date', control: formControl });

  useEffect(() => {
    loadedAt.current ||= new Date().toISOString();
    showReceipt(null);
  }, [showReceipt]);

  const [service, dentist, insuranceChoice] = watch(['service_id', 'preferred_dentist_id', 'insurance_choice']);
  const availability = useAvailability(apiOrigin, service, dentist, dateField.value);
  const clearTime = () => resetField('preferred_starts_at');
  const bind = (name: FormField, hasHint = false) => {
    const descriptions = [hasHint && `${name}-hint`, errors[name] && `${name}-error`].filter(Boolean);
    return { id: name, 'aria-invalid': Boolean(errors[name]) || undefined, 'aria-describedby': descriptions.join(' ') || undefined };
  };

  async function submit(values: FormOutput) {
    if (sending.current) return;
    setSubmitMessage('');
    if (!availability.slots.includes(values.preferred_starts_at)) {
      setError('preferred_starts_at', { message: 'Choose an available time.' }, { shouldFocus: true });
      return;
    }
    if (!token || !loadedAt.current) {
      setSubmitMessage('Complete the security check to send your request.');
      return;
    }
    const payload: BookingRequest = {
      service_id: Number(values.service_id),
      preferred_dentist_id: values.preferred_dentist_id ? Number(values.preferred_dentist_id) : null,
      preferred_starts_at: values.preferred_starts_at,
      full_name: values.full_name,
      phone: values.phone,
      email: values.email || null,
      is_returning_patient: values.is_returning_patient,
      insurance_provider_id: insurance.some(({ id }) => String(id) === values.insurance_choice) ? Number(values.insurance_choice) : null,
      insurance_other: values.insurance_choice === 'other' ? values.insurance_other : null,
      reason: values.reason || null,
      consent_given: values.consent_given,
      consent_text_version: consent.version,
      turnstile_token: token,
      website: values.website,
      form_loaded_at: loadedAt.current,
    };
    sending.current = true;
    try {
      const response = await fetch(apiOrigin + bookingRequestsPath, {
        method: 'POST',
        credentials: 'omit',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(12_000),
      });
      if (response.ok) {
        const receipt = await response.json() as BookingReceipt;
        if (!/^BR-\d{6,}$/.test(receipt.reference)) throw new Error('Missing booking reference.');
        showReceipt(receipt.reference);
        router.replace(receivedPath);
        return;
      }

      const failure = await response.json() as BookingError;
      let first = true;
      for (const [field, messages] of Object.entries(failure.errors ?? {})) {
        if (!messages.length) continue;
        if (field === 'preferred_starts_at') {
          clearTime();
          availability.retry();
        }
        if (field === 'consent_text_version') {
          resetField('consent_given');
          setError('consent_given', { message: messages[0] }, { shouldFocus: first });
        } else {
          const target = field === 'insurance_provider_id' ? 'insurance_choice' : field;
          if (Object.hasOwn(values, target)) setError(target as FormField, { message: messages[0] }, { shouldFocus: first });
        }
        first = false;
      }
      setSubmitMessage(failure.message || serviceErrorMessage);
    } catch {
      setSubmitMessage(serviceErrorMessage);
    } finally {
      sending.current = false;
    }
    setToken('');
    setSecurityRevision((revision) => revision + 1);
  }

  return (
    <form
      noValidate
      onSubmit={handleSubmit(submit, () => setSubmitMessage('Check the highlighted fields and try again.'))}
      className="card grid gap-4 p-4 md:grid-cols-2 lg:grid-cols-6 lg:gap-x-6 lg:p-6"
    >
      <Field name="service_id" label="Service" message={errors.service_id?.message} className="lg:col-span-3">
        <select {...register('service_id', { onChange: clearTime })} {...bind('service_id')} required className={control}>
          <option value="">Choose a service</option>
          {services.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
        </select>
      </Field>
      <Field name="preferred_dentist_id" label="Dentist" optional message={errors.preferred_dentist_id?.message} className="lg:col-span-3">
        <select {...register('preferred_dentist_id', { onChange: clearTime })} {...bind('preferred_dentist_id')} className={control}>
          <option value="">Any dentist</option>
          {dentists.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
        </select>
      </Field>
      <div className="col-span-full grid items-start gap-5 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <BookingDatePicker dates={dates} selected={dateField.value} fieldRef={dateField.ref} onBlur={dateField.onBlur}
          onChange={(value) => { dateField.onChange(value); clearTime(); }} error={errors.date?.message} />
        <fieldset aria-describedby={errors.preferred_starts_at ? 'time-status time-error' : 'time-status'} className="min-w-0">
          <legend className={`mb-2 ${controlLabel}`}>Preferred time</legend>
          <div id="time-status" aria-live="polite" className="text-sm text-secondary">
            {!availability.ready && <p>Choose a service and date to see times.</p>}
            {availability.loading && <p>Finding available times…</p>}
            {availability.error && <p>{availability.error}</p>}
            {availability.ready && !availability.loading && !availability.error && !availability.slots.length && (
              <p>No times are available on this date. Choose another date.</p>
            )}
          </div>
          {availability.error && (
            <button type="button" className="action action-secondary mt-2" onClick={availability.retry}>Try again</button>
          )}
          {availability.slots.length > 0 && (
            <div className="grid grid-cols-3 gap-2 min-[26rem]:grid-cols-4">
              {availability.slots.map((slot) => (
                <label key={slot} className="relative cursor-pointer">
                  <input
                    {...register('preferred_starts_at')}
                    type="radio"
                    value={slot}
                    required
                    className="peer sr-only"
                    aria-invalid={Boolean(errors.preferred_starts_at) || undefined}
                    aria-describedby={errors.preferred_starts_at ? 'time-error' : undefined}
                  />
                  <span className="flex min-h-12 items-center justify-center rounded-control border border-line-strong px-1 text-sm font-medium tabular-nums hover:bg-subtle peer-checked:border-primary peer-checked:bg-primary peer-checked:text-on-primary peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-primary">
                    {slotLabel(slot)}
                  </span>
                </label>
              ))}
            </div>
          )}
          {errors.preferred_starts_at && <p id="time-error" className="mt-1 text-sm text-error-ink">{errors.preferred_starts_at.message}</p>}
        </fieldset>
      </div>
      <Field name="full_name" label="Full name" message={errors.full_name?.message}>
        <input {...register('full_name')} {...bind('full_name')} required autoComplete="name" maxLength={120} className={control} />
      </Field>
      <Field name="phone" label="Phone number" message={errors.phone?.message} hint="For example, 0772 123 456.">
        <input {...register('phone')} {...bind('phone', true)} required type="tel" autoComplete="tel" maxLength={30} className={control} />
      </Field>
      <Field name="email" label="Email" optional message={errors.email?.message}>
        <input {...register('email')} {...bind('email')} type="email" autoComplete="email" maxLength={254} className={control} />
      </Field>
      <fieldset className="min-w-0 lg:col-span-3" aria-describedby={errors.is_returning_patient ? 'returning-error' : undefined}>
        <legend className={`mb-1 ${controlLabel}`}>Have you visited us before?</legend>
        <div className="grid gap-2 min-[24rem]:grid-cols-3">
          {returningOptions.map(({ value, label }) => (
            <label key={value} className="card flex min-h-12 cursor-pointer items-center gap-2 px-2 text-sm whitespace-nowrap sm:px-3">
              <input
                {...register('is_returning_patient')}
                type="radio"
                required
                value={value}
                className="size-4 accent-primary"
                aria-invalid={Boolean(errors.is_returning_patient) || undefined}
                aria-describedby={errors.is_returning_patient ? 'returning-error' : undefined}
              />
              {label}
            </label>
          ))}
        </div>
        {errors.is_returning_patient && <p id="returning-error" className="mt-1 text-sm text-error-ink">{errors.is_returning_patient.message}</p>}
      </fieldset>
      <Field name="insurance_choice" label="Do you have dental insurance?" optional className="lg:col-span-3" message={errors.insurance_choice?.message}>
        <select
          {...register('insurance_choice', { onChange: () => resetField('insurance_other') })}
          {...bind('insurance_choice')}
          className={control}
        >
          <option value="">Choose an option</option>
          {insurance.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
          <option value="other">Other</option>
          <option value="none">No insurance</option>
        </select>
      </Field>
      {insuranceChoice === 'other' && (
        <Field name="insurance_other" label="Insurer name" className="md:col-span-full" message={errors.insurance_other?.message}>
          <input {...register('insurance_other')} {...bind('insurance_other')} required maxLength={100} className={control} />
        </Field>
      )}
      <Field name="reason" label="Reason for visit" optional className="md:col-span-full" message={errors.reason?.message} hint="Please leave out medical details. Maximum 300 characters.">
        <textarea {...register('reason')} {...bind('reason', true)} rows={2} maxLength={300} className={control} />
      </Field>
      <div className="flex flex-col gap-1 lg:col-span-3">
        <div className="flex items-start gap-3">
          <input
            {...register('consent_given')}
            {...bind('consent_given')}
            type="checkbox"
            required
            className="mt-1 size-4 shrink-0 accent-primary"
          />
          <div className="text-sm text-secondary">
            <label htmlFor="consent_given" className="inline-flex min-h-8 cursor-pointer items-start">{consent.text}</label>{' '}
            <Link href="/privacy" target="_blank" rel="noopener" className="text-link underline">
              Privacy notice <span className="sr-only">(opens in a new tab)</span>
            </Link>
          </div>
        </div>
        {errors.consent_given && <p id="consent_given-error" className="text-sm text-error-ink">{errors.consent_given.message}</p>}
      </div>
      <div hidden aria-hidden="true">
        <label htmlFor="website">Website</label>
        <input {...register('website')} id="website" tabIndex={-1} autoComplete="off" />
      </div>
      <div className="min-w-0 lg:col-span-3">
        <SecurityCheck key={securityRevision} siteKey={siteKey} onToken={setToken} />
      </div>
      {submitMessage && <p role="alert" className="md:col-span-full rounded-control border border-error-line bg-error-bg p-3 text-sm text-error-ink">{submitMessage}</p>}
      <button type="submit" disabled={isSubmitting} aria-busy={isSubmitting} className="action action-primary w-full md:col-span-full md:w-auto md:justify-self-end md:px-8 disabled:cursor-wait disabled:opacity-75">
        {isSubmitting ? 'Submitting…' : submitMessage ? 'Try again' : 'Submit'}
      </button>
    </form>
  );
}
