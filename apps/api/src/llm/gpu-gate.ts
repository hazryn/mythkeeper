import { Injectable } from '@nestjs/common';

/**
 * Readers-writer lock for the one local GPU. LLM requests share it (Ollama runs them side by side), a local image job needs it alone, because the GM model and Z-Image do not fit in 11 GB together. Writers win: once an image job waits, new LLM requests queue behind it, so a portrait is never starved by a long scene.
 */
@Injectable()
export class GpuGate {
  private readers = 0;
  private writer = false;
  private waitingWriters = 0;
  private waiters: (() => void)[] = [];

  async shared<T>(fn: () => Promise<T>): Promise<T> {
    while (this.writer || this.waitingWriters > 0) await this.wait();
    this.readers++;
    try {
      return await fn();
    } finally {
      this.readers--;
      this.wake();
    }
  }

  async exclusive<T>(fn: () => Promise<T>): Promise<T> {
    this.waitingWriters++;
    try {
      while (this.writer || this.readers > 0) await this.wait();
    } finally {
      this.waitingWriters--;
    }
    this.writer = true;
    try {
      return await fn();
    } finally {
      this.writer = false;
      this.wake();
    }
  }

  /** Holds a shared lease until release() is called; for streams that outlive a single await. */
  async lease(): Promise<() => void> {
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    let acquired!: () => void;
    const ready = new Promise<void>((r) => (acquired = r));
    void this.shared(() => {
      acquired();
      return held;
    });
    await ready;
    let done = false;
    return () => {
      if (!done) {
        done = true;
        release();
      }
    };
  }

  private wait(): Promise<void> {
    return new Promise((r) => this.waiters.push(r));
  }

  private wake(): void {
    const w = this.waiters;
    this.waiters = [];
    for (const r of w) r();
  }
}
