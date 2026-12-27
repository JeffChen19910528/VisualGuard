import { useCallback, useEffect, useRef, useState } from 'react';
import { t } from './i18n';

export async function api<T = any>(path: string, method = 'GET', body?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch('/api' + path, {
      method, credentials: 'same-origin',
      headers: { 'X-VisualGuard': '1', ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch { throw new Error(t('無法連線到 VisualGuard 服務，請確認服務已啟動')); }
  const text = await response.text();
  const data = text ? JSON.parse(text) : null;
  if (!response.ok) throw new Error(data?.error ?? t('要求失敗（HTTP {0}）', response.status));
  return data as T;
}

/** Loads a resource, optionally polling while `poll(data)` is true. */
export function useLoad<T = any>(path: string | null, poll?: (data: T) => boolean) {
  const [data, setData] = useState<T>();
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(!!path);
  const [tick, setTick] = useState(0);
  const pollRef = useRef(poll);
  pollRef.current = poll;
  const reload = useCallback(() => setTick(n => n + 1), []);

  useEffect(() => { setData(undefined); setError(''); setLoading(!!path); }, [path]);
  useEffect(() => {
    if (!path) return;
    let alive = true, timer = 0;
    api<T>(path).then(result => {
      if (!alive) return;
      setData(result); setError(''); setLoading(false);
      if (pollRef.current?.(result)) timer = window.setTimeout(reload, 1500);
    }).catch((e: Error) => { if (alive) { setError(e.message); setLoading(false); } });
    return () => { alive = false; clearTimeout(timer); };
  }, [path, tick, reload]);
  return { data, error, loading, reload };
}
