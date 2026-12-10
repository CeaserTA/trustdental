'use client';

import { useEffect, useRef, useState } from 'react';

type Turnstile = {
  render(target: HTMLElement, options: {
    sitekey: string;
    theme: 'light';
    size: 'flexible' | 'compact';
    callback: (token: string) => void;
    'error-callback': () => boolean;
    'expired-callback': () => void;
    'timeout-callback': () => void;
    retry: 'never';
    'response-field': false;
  }): string;
  remove(id: string): void;
};

declare global {
  interface Window {
    turnstile?: Turnstile;
  }
}

let pendingScript: Promise<Turnstile> | undefined;

function loadTurnstile() {
  if (window.turnstile) return Promise.resolve(window.turnstile);
  if (pendingScript) return pendingScript;

  pendingScript = new Promise<Turnstile>((resolve, reject) => {
    const script = document.createElement('script');
    function fail() {
      window.clearTimeout(timer);
      script.remove();
      reject(new Error('Could not load the security check.'));
    }
    const timer = window.setTimeout(fail, 10_000);
    script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    script.async = true;
    script.addEventListener('error', fail, { once: true });
    script.addEventListener('load', () => {
      window.clearTimeout(timer);
      if (window.turnstile) resolve(window.turnstile);
      else fail();
    }, { once: true });
    document.head.append(script);
  }).catch((error: unknown) => {
    pendingScript = undefined;
    throw error;
  });

  return pendingScript;
}

export function SecurityCheck({ siteKey, onToken }: { siteKey: string; onToken: (token: string) => void }) {
  const container = useRef<HTMLDivElement>(null);
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<'loading' | 'ready' | 'complete' | 'error'>('loading');
  const [size, setSize] = useState<'flexible' | 'compact'>();

  useEffect(() => {
    const target = container.current;
    if (!target) return;
    const resize = () => setSize(target.clientWidth < 300 ? 'compact' : 'flexible');
    const observer = new ResizeObserver(resize);
    observer.observe(target);
    resize();
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const target = container.current;
    if (!target || !size) return;
    let active = true;
    let widget: string | undefined;
    let turnstile: Turnstile | undefined;
    const onError = () => {
      if (active) {
        onToken('');
        setState('error');
      }
    };
    onToken('');
    void loadTurnstile().then((api) => {
      if (!active) return;
      turnstile = api;
      setState('ready');
      widget = api.render(target, {
        sitekey: siteKey,
        theme: 'light',
        size,
        retry: 'never',
        'response-field': false,
        callback: (token) => {
          if (active) {
            onToken(token);
            setState('complete');
          }
        },
        'error-callback': () => { onError(); return true; },
        'expired-callback': onError,
        'timeout-callback': onError,
      });
    }).catch(onError);

    return () => {
      active = false;
      if (widget !== undefined) turnstile?.remove(widget);
    };
  }, [attempt, onToken, siteKey, size]);

  return (
    <section aria-labelledby="security-label" className="flex min-w-0 flex-col gap-2">
      <h2 id="security-label" className="text-sm font-medium">Security check</h2>
      <div ref={container} className="min-w-0 overflow-x-auto" />
      <div aria-live="polite" className="text-sm text-secondary">
        {state === 'loading' && <p>Loading the security check…</p>}
        {state === 'ready' && <p>Complete the security check to send your request.</p>}
        {state === 'complete' && <p>Security check complete.</p>}
        {state === 'error' && <p>The security check couldn’t finish.</p>}
      </div>
      {state === 'error' && (
        <button type="button" className="action action-secondary w-fit" onClick={() => {
          setState('loading');
          setAttempt((value) => value + 1);
        }}>
          Try security check again
        </button>
      )}
    </section>
  );
}
