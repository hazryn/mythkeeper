import { CROSSTALK_WINDOW_MS, CrosstalkService } from '../src/game/crosstalk.service';

/** A guard on a manual clock: timers fire only when the test advances time. */
function guard() {
  const g = new CrosstalkService();
  let t = 1_000_000;
  let timers: { at: number; fire: () => void }[] = [];
  g.now = () => t;
  g.sleep = (ms) => new Promise<void>((fire) => timers.push({ at: t + ms, fire }));
  const flush = () => new Promise((r) => setImmediate(r));
  const advance = async (ms: number) => {
    t += ms;
    const due = timers.filter((x) => x.at <= t);
    timers = timers.filter((x) => x.at > t);
    due.forEach((x) => x.fire());
    await flush();
    await flush();
  };
  const open = (seat: 1 | 2, level: number | null) => g.open('c', seat, level === null ? { handsFree: false } : { handsFree: true, level });
  return { g, advance, open };
}

const SAID = 'Idziemy razem do kapliczki za mostem';

describe('CrosstalkService', () => {
  it('keeps the louder of two phones that heard the same sentence', async () => {
    const { g, advance, open } = guard();
    const quiet = open(2, -41);
    await advance(300);
    const loud = open(1, -24);
    const results = [g.settle(quiet, SAID), g.settle(loud, `${SAID}.`)];
    await advance(CROSSTALK_WINDOW_MS);
    expect(await Promise.all(results)).toEqual([false, true]);
  });

  it('waits for the louder copy that is still being transcribed, instead of letting the quiet one win', async () => {
    const { g, advance, open } = guard();
    const quiet = open(2, -45);
    await advance(200);
    const loud = open(1, -22);
    const q = g.settle(quiet, 'czemu łódź wróciła sama');
    await advance(CROSSTALK_WINDOW_MS);
    // The quiet copy's window is over, but the loud one arrived with it and has no words yet.
    const l = g.settle(loud, 'Pytam Halinę, czemu łódź wróciła sama');
    await advance(CROSSTALK_WINDOW_MS);
    expect(await q).toBe(false);
    expect(await l).toBe(true);
  });

  it('drops an open-microphone copy of words someone said with the button, and never drops the button', async () => {
    const { g, advance, open } = guard();
    const pressed = open(1, null);
    const overheard = open(2, -20);
    expect(await g.settle(pressed, 'Atakuję wilka')).toBe(true);
    const o = g.settle(overheard, 'Atakuję wilka');
    await advance(CROSSTALK_WINDOW_MS);
    expect(await o).toBe(false);
    // Both players pressing the button with the same words are both deliberate.
    const a = open(1, null);
    const b = open(2, null);
    expect(await Promise.all([g.settle(a, 'Uciekamy'), g.settle(b, 'Uciekamy')])).toEqual([true, true]);
  });

  it('treats the same words said seconds later as a new sentence: a proposal and then the decision', async () => {
    const { g, advance, open } = guard();
    const proposal = open(1, -24);
    const p = g.settle(proposal, 'Może idziemy do kapliczki?');
    await advance(CROSSTALK_WINDOW_MS);
    expect(await p).toBe(true);
    await advance(2500);
    const decision = open(2, -26);
    const d = g.settle(decision, 'Idziemy do kapliczki');
    await advance(CROSSTALK_WINDOW_MS);
    expect(await d).toBe(true);
  });

  it('plays different sentences said together, and does not wait forever for a copy that heard nothing', async () => {
    const { g, advance, open } = guard();
    const a = open(1, -25);
    const b = open(2, -25);
    const empty = open(2, -40);
    g.drop(empty);
    const results = [g.settle(a, 'Otwieram drzwi latarni'), g.settle(b, 'Ja pilnuję schodów z pochodnią')];
    await advance(CROSSTALK_WINDOW_MS);
    expect(await Promise.all(results)).toEqual([true, true]);
  });

  it('decides without the other copy when its transcription never comes', async () => {
    const { g, advance, open } = guard();
    const mine = open(1, -25);
    open(2, -40);
    const m = g.settle(mine, SAID);
    await advance(CROSSTALK_WINDOW_MS);
    await advance(4000);
    expect(await m).toBe(true);
  });
});
