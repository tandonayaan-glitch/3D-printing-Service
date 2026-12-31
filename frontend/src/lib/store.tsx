import { createContext, ReactNode, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { api, ApiError, onUnauthorized, requestId } from './api';
import type { AppEvent, Live } from './types';

export interface Toast { id: number; level: string; message: string; count: number }
const isAlert = (level: string) => level === 'error' || level === 'warning';
interface Store {
  /** The latest ordinary message, shown once with a repeat count. */
  notice: Toast | null;
  live: Live;
  socketOpen: boolean;
  events: number;
  toast: (message: string, level?: string) => void;
  confirm: (message: string) => Promise<boolean>;
  /** Run an API call, showing confirmation dialogs and errors. Resolves true on success. */
  act: (path: string, body?: Record<string, unknown>, options?: ActOptions) => Promise<boolean>;
}
interface ActOptions { method?: string; success?: string; confirmKey?: string; idempotent?: boolean }

const Context = createContext<Store>(null!);
export const useStore = () => useContext(Context);
const emptyLive: Live = { status: null, plate_clear: false, motion_busy: 0, transfer: null };

export function StoreProvider({ children }: { children: ReactNode }) {
  const [live, setLive] = useState<Live>(emptyLive);
  const [socketOpen, setSocketOpen] = useState(false);
  const [events, setEvents] = useState(0);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [notice, setNotice] = useState<Toast | null>(null);
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const [question, setQuestion] = useState<{ message: string; resolve: (v: boolean) => void } | null>(null);
  const nextToast = useRef(1);

  // Repeats of a message are counted in place, never stacked.
  const toast = useCallback((message: string, level = 'info') => {
    const id = nextToast.current++;
    const alert = isAlert(level);
    const key = alert ? `alert ${message}` : 'notice';
    const again = (old: Toast | null | undefined): Toast =>
      ({ id, level, message, count: old?.message === message ? old.count + 1 : 1 });
    if (alert) setToasts((all) => [...all.filter((t) => t.message !== message), again(all.find((t) => t.message === message))].slice(-2));
    else setNotice(again);
    clearTimeout(timers.current.get(key));
    timers.current.set(key, setTimeout(() => {
      if (alert) setToasts((all) => all.filter((t) => t.message !== message));
      else setNotice(null);
    }, level === 'error' ? 9000 : alert ? 6000 : 3000));
  }, []);

  const confirm = useCallback(
    (message: string) => new Promise<boolean>((resolve) => setQuestion({ message, resolve })), []);

  const act = useCallback<Store['act']>(async (path, body = {}, options = {}) => {
    const { method = 'POST', success, confirmKey = 'confirm', idempotent } = options;
    const payload: Record<string, unknown> = idempotent ? { ...body, request_id: requestId() } : { ...body };
    for (let attempt = 0; attempt < 4; attempt++) {
      try {
        await api(method, path, method === 'GET' || method === 'DELETE' ? undefined : payload);
        if (success) toast(success, 'success');
        return true;
      } catch (error) {
        if (error instanceof ApiError && error.code === 'confirm') {
          if (!(await confirm(error.message))) return false;
          // A print start lists every open question (plate and warnings) in one prompt.
          if (confirmKey === 'print') payload.plate_confirmed = payload.accept_warnings = true;
          else payload[confirmKey] = true;
          continue;
        }
        toast((error as Error).message, 'error');
        return false;
      }
    }
    return false;
  }, [confirm, toast]);

  useEffect(() => {
    let socket: WebSocket;
    let timer: ReturnType<typeof setTimeout>;
    let closed = false;
    const open = () => {
      socket = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/ws`);
      socket.onopen = () => setSocketOpen(true);
      socket.onmessage = (message) => {
        const data = JSON.parse(message.data);
        if (data.type === 'status') setLive(data);
        else if (data.type === 'event') {
          const event: AppEvent = data.event;
          setEvents((n) => n + 1);
          toast(event.message, event.level);
          if ('Notification' in window && Notification.permission === 'granted') {
            new Notification('A1 Studio', { body: event.message, tag: `a1-${event.id}` });
          }
        }
      };
      socket.onclose = (event) => {
        setSocketOpen(false);
        setLive(emptyLive);
        if (event.code === 4401) onUnauthorized();
        else if (!closed) timer = setTimeout(open, 2000);
      };
    };
    open();
    return () => { closed = true; clearTimeout(timer); socket.close(); };
  }, [toast]);

  const answer = (value: boolean) => { question?.resolve(value); setQuestion(null); };

  return (
    <Context.Provider value={{ notice, live, socketOpen, events, toast, confirm, act }}>
      {children}
      <div className="fixed bottom-16 right-3 z-40 lg:bottom-3 flex w-[min(22rem,calc(100vw-1.5rem))] flex-col gap-2" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`card !p-3 text-sm shadow-lg border-l-4 ${
            t.level === 'error' ? '!border-l-critical' : t.level === 'warning' ? '!border-l-warning'
              : t.level === 'success' ? '!border-l-good' : '!border-l-accent'}`}>{t.message}{t.count > 1 && <b className="ml-2 tabular-nums text-muted">×{t.count}</b>}</div>
        ))}
      </div>
      {question && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-4" role="alertdialog" aria-modal="true">
          <div className="card max-w-md shadow-2xl" onKeyDown={(e) => e.key === 'Escape' && answer(false)}>
            <h2 className="mb-2 font-semibold">Please confirm</h2>
            <p className="mb-4 text-sm">{question.message}</p>
            <div className="flex justify-end gap-2">
              <button className="btn" autoFocus onClick={() => answer(false)}>Cancel</button>
              <button className="btn-danger" onClick={() => answer(true)}>Yes, continue</button>
            </div>
          </div>
        </div>
      )}
    </Context.Provider>
  );
}
