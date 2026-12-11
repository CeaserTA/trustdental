'use client';

import { Calendar, ChevronLeft, ChevronRight } from 'lucide-react';
import { useEffect, useRef, useState, type Ref } from 'react';
import type { BookingDate } from './details';

const weekdays = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];
const monthLabel = new Intl.DateTimeFormat('en-UG', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const dayLabel = new Intl.DateTimeFormat('en-UG', { dateStyle: 'full', timeZone: 'UTC' });
const navBtn =
  'grid size-8 place-items-center rounded-control border border-line bg-surface text-primary enabled:hover:bg-tint disabled:text-muted';

export function BookingDatePicker({
  dates,
  selected,
  onChange,
  onBlur,
  fieldRef,
  error,
}: {
  dates: BookingDate[];
  selected: string;
  onChange: (date: string) => void;
  onBlur: () => void;
  fieldRef: Ref<HTMLButtonElement>;
  error?: string;
}) {
  const months = [...new Set(dates.map(({ value }) => value.slice(0, 7)))];
  const [open, setOpen] = useState(false);
  const [monthIndex, setMonthIndex] = useState(() => {
    if (!selected) return 0;
    const idx = months.indexOf(selected.slice(0, 7));
    return idx >= 0 ? idx : 0;
  });
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function onPointerDown(event: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
        onBlur();
      }
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setOpen(false);
        onBlur();
      }
    }
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open, onBlur]);

  const month = months[monthIndex];
  if (!month) return null;

  const first = new Date(`${month}-01T00:00:00Z`);
  const startingColumn = (first.getUTCDay() + 6) % 7;
  const daysInMonth = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  const byDate = new Map(dates.map((date) => [date.value, date]));
  const selectedLabel = selected ? byDate.get(selected)?.label ?? selected : '';

  return (
    <div ref={containerRef} className="relative flex min-w-0 flex-col gap-1 lg:col-span-3">
      <label htmlFor="date" className="text-sm font-medium">
        Preferred date
      </label>
      <button
        id="date"
        ref={fieldRef}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-invalid={Boolean(error) || undefined}
        aria-describedby={error ? 'booking-date-error' : undefined}
        onClick={() => setOpen((prev) => !prev)}
        className="booking-control flex w-full items-center justify-between gap-2 rounded-control border border-line-strong bg-surface px-3 py-2 text-left text-base text-ink aria-invalid:border-error"
      >
        <span className={selectedLabel ? 'truncate text-ink' : 'truncate text-secondary'}>
          {selectedLabel || 'Choose a date'}
        </span>
        <Calendar aria-hidden="true" className="size-4 shrink-0 text-secondary" strokeWidth={1.75} />
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Choose a preferred date"
          className="absolute top-full left-0 z-30 mt-1 w-72 max-w-[calc(100vw-2rem)] rounded-control border border-line-strong bg-surface p-3 shadow-md"
        >
          <div className="mb-2 flex items-center justify-between gap-1">
            <button
              type="button"
              className={navBtn}
              aria-label="Previous month"
              disabled={monthIndex === 0}
              onClick={() => setMonthIndex(monthIndex - 1)}
            >
              <ChevronLeft aria-hidden="true" className="size-4" />
            </button>
            <span aria-live="polite" className="text-sm font-semibold tabular-nums text-ink">
              {monthLabel.format(first)}
            </span>
            <button
              type="button"
              className={navBtn}
              aria-label="Next month"
              disabled={monthIndex >= months.length - 1}
              onClick={() => setMonthIndex(monthIndex + 1)}
            >
              <ChevronRight aria-hidden="true" className="size-4" />
            </button>
          </div>

          <div className="grid grid-cols-7 gap-0.5 text-center">
            {weekdays.map((day) => (
              <span key={day} aria-hidden="true" className="py-1 text-xs font-medium text-secondary">
                {day}
              </span>
            ))}
            {Array.from({ length: startingColumn }, (_, index) => (
              <span key={index} aria-hidden="true" />
            ))}
            {Array.from({ length: daysInMonth }, (_, index) => {
              const day = index + 1;
              const value = `${month}-${String(day).padStart(2, '0')}`;
              const option = byDate.get(value);
              const unavailable = option ? option.availability : 'Outside booking window';
              const isSelected = value === selected;
              const label = dayLabel.format(new Date(`${value}T00:00:00Z`));

              return (
                <button
                  key={value}
                  type="button"
                  disabled={Boolean(unavailable)}
                  aria-label={unavailable ? `${label}, ${unavailable}` : label}
                  aria-pressed={isSelected}
                  onClick={() => {
                    onChange(value);
                    setOpen(false);
                    onBlur();
                  }}
                  className={`grid size-9 place-items-center rounded-control text-sm tabular-nums transition-colors ${
                    isSelected
                      ? 'bg-primary font-medium text-on-primary hover:bg-primary-hover'
                      : 'text-ink enabled:cursor-pointer enabled:hover:bg-tint disabled:text-muted disabled:line-through'
                  }`}
                >
                  {day}
                </button>
              );
            })}
          </div>
          <p className="mt-2 border-t border-line pt-2 text-xs text-secondary">
            Crossed-out days are unavailable.
          </p>
        </div>
      )}

      {error && (
        <p id="booking-date-error" className="text-sm text-error-ink">
          {error}
        </p>
      )}
    </div>
  );
}
