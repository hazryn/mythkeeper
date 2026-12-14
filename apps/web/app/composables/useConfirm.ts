export interface ConfirmRequest {
  title: string;
  text?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  resolve: (ok: boolean) => void;
}

/** Promise-based confirmation in an app modal (never window.confirm). Rendered by <CommonConfirm> in app.vue. */
export function useConfirm() {
  const current = useState<ConfirmRequest | null>('confirm', () => null);
  function confirm(opts: Omit<ConfirmRequest, 'resolve'>): Promise<boolean> {
    return new Promise((resolve) => {
      current.value = { ...opts, resolve };
    });
  }
  function answer(ok: boolean) {
    current.value?.resolve(ok);
    current.value = null;
  }
  return { current, confirm, answer };
}
