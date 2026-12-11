'use client';

import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useState, type Ref } from 'react';
import type { BookingDate } from './details';

const weekdays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const monthLabel = new Intl.DateTimeFormat('en-UG', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const dayLabel = new Intl.DateTimeFormat('en-UG', { dateStyle: 'full', timeZone: 'UTC' });
const navigation = 'grid size-11 place-items-center rounded-control border border-line bg-surface text-primary enabled:hover:bg-tint disabled:text-muted';

export function BookingDatePicker({ dates, selected, onChange, onBlur, fieldRef, error }: {
  dates: BookingDate[];
  selected: string;
  onChange: (date: string) => void;
  onBlur: () => void;
  fieldRef: Ref<HTMLFieldSetElement>;
  error?: string;
}) {
  const months = [...new Set(dates.map(({ value }) => value.slice(0, 7)))];
  const [monthIndex, setMonthIndex] = useState(0);
  const month = months[monthIndex];
  if (!month) return null;

  const first = new Date(`${month}-01T00:00:00Z`);
  const startingColumn = (first.getUTCDay() + 6) % 7;
  const daysInMonth = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  const byDate = new Map(dates.map((date) => [date.value, date]));

  return (
    <fieldset ref={fieldRef} tabIndex={-1} className="min-w-0 rounded-control"
      aria-invalid={Boolean(error) || undefined} aria-describedby={error ? 'booking-date-help booking-date-error' : 'booking-date-help'}>
      <legend className="mb-2 text-sm font-medium">Preferred date</legend>
      <div className="rounded-control border border-line-strong bg-surface p-2 sm:p-3">
        <div className="mb-2 grid grid-cols-[2.75rem_minmax(0,1fr)_2.75rem] items-center gap-1">
          <button type="button" className={navigation} aria-label="Previous month" disabled={monthIndex === 0}
            onClick={() => setMonthIndex(monthIndex - 1)}>
            <ChevronLeft aria-hidden="true" className="size-4" />
          </button>
          <span aria-live="polite" className="text-center text-sm font-semibold tabular-nums">{monthLabel.format(first)}</span>
          <button type="button" className={navigation} aria-label="Next month" disabled={monthIndex >= months.length - 1}
            onClick={() => setMonthIndex(monthIndex + 1)}>
            <ChevronRight aria-hidden="true" className="size-4" />
          </button>
        </div>
        <div className="grid grid-cols-7 gap-y-1 text-center">
          {weekdays.map((day) => <span key={day} aria-hidden="true" className="py-1 text-xs font-medium text-secondary">{day}</span>)}
          {Array.from({ length: startingColumn }, (_, index) => <span key={index} aria-hidden="true" />)}
          {Array.from({ length: daysInMonth }, (_, index) => {
            const day = index + 1;
            const value = `${month}-${String(day).padStart(2, '0')}`;
            const option = byDate.get(value);
            const unavailable = option ? option.availability : 'Outside booking window';
            const label = dayLabel.format(new Date(`${value}T00:00:00Z`));
            return (
              <label key={value} className="relative min-w-0">
                <input type="radio" name="date" value={value} checked={value === selected} disabled={Boolean(unavailable)}
                  aria-label={unavailable ? `${label}, ${unavailable}` : label}
                  className="peer sr-only" onChange={() => onChange(value)} onBlur={onBlur} />
                <span className="grid min-h-11 place-items-center rounded-control text-sm tabular-nums peer-enabled:cursor-pointer peer-enabled:hover:bg-tint peer-disabled:text-muted peer-disabled:line-through peer-checked:bg-primary peer-checked:text-on-primary peer-enabled:peer-checked:hover:bg-primary-hover peer-focus-visible:outline-2 peer-focus-visible:-outline-offset-2 peer-focus-visible:outline-primary">
                  {day}
                </span>
              </label>
            );
          })}
        </div>
      </div>
      <p id="booking-date-help" className="mt-2 text-xs text-secondary">Crossed-out days are unavailable.</p>
      <p aria-live="polite" className="text-sm font-medium text-primary">{selected && byDate.get(selected)?.label}</p>
      {error && <p id="booking-date-error" className="text-sm text-error-ink">{error}</p>}
    </fieldset>
  );
}
