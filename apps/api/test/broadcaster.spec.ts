import type { Server } from 'socket.io';
import type { CampaignState } from '@mythkeeper/engine';
import { Broadcaster, REVEAL_GRACE_MS, REVEAL_LIMIT_MS } from '../src/game/broadcaster.service';

const C = 'camp';
const state = (hp: number) => ({ id: C, hp }) as unknown as CampaignState;
const wound = { seatNo: 1 as const, heroName: 'Ola', delta: -4, hp: 6, hpMax: 10, reason: 'rana' };

describe('broadcaster: a roll is the narrator\'s to tell', () => {
  let sent: { event: string; payload: unknown }[];
  let bus: Broadcaster;

  beforeEach(() => {
    jest.useFakeTimers();
    sent = [];
    bus = new Broadcaster();
    bus.attach({ to: () => ({ emit: (event: string, payload: unknown) => sent.push({ event, payload }) }) } as unknown as Server);
    bus.toCampaign(C, 'state', state(10));
    sent = [];
  });
  afterEach(() => jest.useRealTimers());

  const events = () => sent.map((s) => s.event);

  it('keeps the wound and the new numbers off the screens until the table has spoken the narration', () => {
    bus.conceal(C);
    bus.toCampaign(C, 'dice.rolled', {} as never);
    bus.toCampaign(C, 'hero.changed', wound);
    bus.toCampaign(C, 'state', state(8));
    bus.toCampaign(C, 'state', state(6));
    expect(events()).toEqual(['dice.rolled']);

    bus.tableSpeaking(C, true);
    bus.toCampaign(C, 'narration.done', { turnId: 't' });
    jest.advanceTimersByTime(REVEAL_GRACE_MS * 3);
    // Written is not heard: the voice is still playing.
    expect(events()).toEqual(['dice.rolled', 'narration.done']);

    bus.tableSpeaking(C, false);
    expect(events()).toEqual(['dice.rolled', 'narration.done', 'hero.changed', 'state']);
    expect(sent.at(-1)!.payload).toEqual(state(6));
  });

  it('a screen that joins during the hold sees what the others see', () => {
    bus.conceal(C);
    bus.toCampaign(C, 'state', state(6));
    expect(bus.stateFor(C, state(6))).toEqual(state(10));
    bus.toCampaign(C, 'narration.done', { turnId: 't' });
    jest.advanceTimersByTime(REVEAL_GRACE_MS);
    expect(bus.stateFor(C, state(6))).toEqual(state(6));
  });

  it('with no voice at the table, reveals shortly after the narration is written', () => {
    bus.conceal(C);
    bus.toCampaign(C, 'hero.changed', wound);
    bus.toCampaign(C, 'narration.done', { turnId: 't' });
    expect(events()).toEqual(['narration.done']);
    jest.advanceTimersByTime(REVEAL_GRACE_MS);
    expect(events()).toEqual(['narration.done', 'hero.changed']);
  });

  it('a short narration whose voice starts after it is written still waits for the voice', () => {
    bus.conceal(C);
    bus.toCampaign(C, 'hero.changed', wound);
    bus.toCampaign(C, 'narration.done', { turnId: 't' });
    bus.tableSpeaking(C, true);
    jest.advanceTimersByTime(REVEAL_GRACE_MS * 3);
    expect(events()).toEqual(['narration.done']);
    bus.tableSpeaking(C, false);
    expect(events()).toEqual(['narration.done', 'hero.changed']);
  });

  it('never hides the wounds for good: a turn that failed before narrating lets go after the limit', () => {
    bus.conceal(C);
    bus.toCampaign(C, 'hero.changed', wound);
    jest.advanceTimersByTime(REVEAL_LIMIT_MS);
    expect(events()).toEqual(['hero.changed']);
    bus.toCampaign(C, 'hero.changed', wound);
    expect(events()).toEqual(['hero.changed', 'hero.changed']);
  });

  it('without a roll nothing waits', () => {
    bus.toCampaign(C, 'hero.changed', wound);
    bus.toCampaign(C, 'state', state(6));
    expect(events()).toEqual(['hero.changed', 'state']);
  });
});
