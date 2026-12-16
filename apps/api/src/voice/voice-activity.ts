/**
 * When the table's voices are being made. The scene painter (Flux Kontext) and the cloned voices (Chatterbox) share the laptop's GPU: a picture redrawn while the GM speaks makes both twice as slow, so the voice stutters. A picture waits for a quiet moment instead.
 */
export class VoiceActivity {
  private active = 0;
  private last = 0;

  /** Runs one synthesis and counts it as speaking. */
  async speaking<T>(fn: () => Promise<T>): Promise<T> {
    this.active++;
    try {
      return await fn();
    } finally {
      this.active--;
      this.last = Date.now();
    }
  }

  /** Whether a voice is being made right now. */
  busy(): boolean {
    return this.active > 0;
  }

  /** Whether no voice is being made now nor was for `ms`. */
  isQuiet(ms: number, now = Date.now()): boolean {
    return this.active === 0 && now - this.last >= ms;
  }

  /** Resolves once the voices have been quiet for `ms`, or after `max` at the latest, so a picture is late but never lost; at once when `stop` turns true. */
  async quiet(ms = 3000, max = 180_000, step = 500, stop: () => boolean = () => false): Promise<void> {
    const until = Date.now() + max;
    while (!this.isQuiet(ms) && Date.now() < until && !stop()) await new Promise((r) => setTimeout(r, step));
  }
}

/** One for the process: the voice client counts, the image service waits. */
export const voiceActivity = new VoiceActivity();
