import { useCallback, useEffect, useState } from 'react';
import { api } from './api';
import { useStore } from './store';

/** GET a resource; refreshes on app events and optionally on an interval. */
export function useData<T>(path: string, interval = 0) {
  const { events, toast } = useStore();
  const [data, setData] = useState<T | null>(null);
  const reload = useCallback(
    () => api<T>('GET', path).then(setData).catch((e) => toast(e.message, 'error')), [path, toast]);
  useEffect(() => {
    reload();
    if (!interval) return;
    const timer = setInterval(reload, interval);
    return () => clearInterval(timer);
  }, [reload, interval, events]);
  return { data, reload };
}
