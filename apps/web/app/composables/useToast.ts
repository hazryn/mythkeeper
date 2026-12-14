export interface Toast {
  id: number;
  kind: 'info' | 'error' | 'success' | 'secret';
  title?: string;
  text: string;
  timeout: number;
}

let nextId = 1;

/** App-wide toasts (never window.alert). Rendered by <CommonToasts> in app.vue. */
export function useToast() {
  const toasts = useState<Toast[]>('toasts', () => []);
  function dismiss(id: number) {
    toasts.value = toasts.value.filter((t) => t.id !== id);
  }
  function push(text: string, opts: Partial<Omit<Toast, 'id' | 'text'>> = {}) {
    const t: Toast = { id: nextId++, kind: opts.kind ?? 'info', title: opts.title, text, timeout: opts.timeout ?? 4500 };
    toasts.value = [...toasts.value.slice(-3), t];
    if (t.timeout > 0) setTimeout(() => dismiss(t.id), t.timeout);
    return t.id;
  }
  return {
    toasts,
    dismiss,
    info: (text: string, title?: string) => push(text, { kind: 'info', title }),
    success: (text: string, title?: string) => push(text, { kind: 'success', title }),
    error: (text: string, title?: string) => push(text, { kind: 'error', title, timeout: 7000 }),
    secret: (text: string) => push(text, { kind: 'secret', title: 'Tylko ty to widzisz', timeout: 14000 }),
  };
}
