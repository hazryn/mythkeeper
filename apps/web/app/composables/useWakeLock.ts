/** Keeps the screen on while the page is visible (phones at the table, the TV). */
export function useWakeLock() {
  let lock: WakeLockSentinel | null = null;
  async function acquire() {
    try {
      if ('wakeLock' in navigator && document.visibilityState === 'visible') lock = await navigator.wakeLock.request('screen');
    } catch {
      /* not allowed (e.g. battery saver); the game still works */
    }
  }
  const onVisible = () => document.visibilityState === 'visible' && acquire();
  onMounted(() => {
    void acquire();
    document.addEventListener('visibilitychange', onVisible);
  });
  onBeforeUnmount(() => {
    document.removeEventListener('visibilitychange', onVisible);
    void lock?.release();
  });
}
