'use client';

import { useEffect, useState } from 'react';
import { availabilityPath, serviceErrorMessage } from './details';
import type { AvailabilityResponse, BookingError } from './schema';

type Availability = {
  key: string;
  slots?: string[];
  error?: string;
};

export function useAvailability(apiOrigin: string, service: string, dentist: string, date: string) {
  const [result, setResult] = useState<Availability>();
  const [attempt, setAttempt] = useState(0);
  const key = service && date ? [service, dentist, date, attempt].join(':') : '';

  useEffect(() => {
    if (!key) return;
    const controller = new AbortController();
    let active = true;
    const timer = window.setTimeout(() => controller.abort(), 10_000);
    const params = new URLSearchParams({ service_id: service, date });
    if (dentist) params.set('dentist_id', dentist);

    void (async () => {
      try {
        const response = await fetch(`${apiOrigin}${availabilityPath}?${params}`, {
          signal: controller.signal, cache: 'no-store', credentials: 'omit',
        });
        if (!response.ok) {
          const failure = await response.json() as BookingError;
          throw new Error(failure.message);
        }
        const payload = await response.json() as AvailabilityResponse;
        if (active) setResult({ key, slots: payload.slots });
      } catch (error) {
        if (active) {
          const message = error instanceof Error && error.name === 'Error' ? error.message : serviceErrorMessage;
          setResult({ key, error: message || serviceErrorMessage });
        }
      } finally {
        window.clearTimeout(timer);
      }
    })();
    return () => {
      active = false;
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [apiOrigin, date, dentist, key, service]);

  const current = result?.key === key ? result : undefined;
  return {
    ready: Boolean(key),
    loading: Boolean(key && !current),
    slots: current?.slots ?? [],
    error: current?.error,
    retry: () => setAttempt((value) => value + 1),
  };
}
