import { SessionService } from '../src/game/session.service';
import { PortraitJobs, SceneJobs } from '../src/game/painting-jobs';

/** A session service with no database: only its queues and background work are exercised here. */
function service(): SessionService {
  const itemArt = { onReady: () => undefined };
  const none = undefined as never;
  return new SessionService(none, none, none, none, none, none, none, none, none, itemArt as never, new PortraitJobs(), new SceneJobs(), none);
}

describe('restart', () => {
  it('lets a table finish its turn, and the pictures it started, before the process goes down', async () => {
    const session = service();
    const order: string[] = [];
    let release!: () => void;
    const turn = new Promise<void>((resolve) => (release = resolve));
    void session.enqueue('c1', async () => {
      await turn;
      order.push('turn');
      void session.track(Promise.resolve().then(() => order.push('portrait')));
    });
    const down = session.beforeApplicationShutdown().then(() => order.push('down'));
    await Promise.resolve();
    expect(order).toEqual([]);
    release();
    await down;
    expect(order).toEqual(['turn', 'portrait', 'down']);
  });

  it('waits for words still being transcribed and the turn they start', async () => {
    const session = service();
    const order: string[] = [];
    let heard!: () => void;
    const transcribed = new Promise<void>((resolve) => (heard = resolve));
    // A player's words: transcription first, the turn queued only afterwards.
    void session.track(
      transcribed.then(() => {
        order.push('words');
        void session.enqueue('c1', async () => {
          await new Promise((r) => setTimeout(r, 30));
          order.push('turn');
        });
      }),
    );
    const down = session.beforeApplicationShutdown().then(() => order.push('down'));
    await new Promise((r) => setTimeout(r, 10));
    heard();
    await down;
    expect(order).toEqual(['words', 'turn', 'down']);
  });

  it('goes down at once when nothing is running, and a failed job does not hold it', async () => {
    const session = service();
    await session.enqueue('c1', async () => 'ok');
    await expect(session.enqueue('c2', async () => Promise.reject(new Error('model down')))).rejects.toThrow('model down');
    await expect(session.track(Promise.reject(new Error('painter down')))).rejects.toThrow('painter down');
    await session.beforeApplicationShutdown();
  });
});
