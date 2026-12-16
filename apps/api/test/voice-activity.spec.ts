import { VoiceActivity } from '../src/voice/voice-activity';

/** The scene painter waits while the voices are being made on the same GPU. */
describe('voice activity', () => {
  it('is busy while a voice is made and for a moment after', async () => {
    const v = new VoiceActivity();
    expect(v.isQuiet(3000)).toBe(true);
    let during = true;
    await v.speaking(async () => {
      during = v.isQuiet(0);
    });
    expect(during).toBe(false);
    expect(v.isQuiet(3000)).toBe(false);
    expect(v.isQuiet(3000, Date.now() + 3000)).toBe(true);
  });
  it('lets a waiting picture go after the longest wait', async () => {
    const v = new VoiceActivity();
    await v.speaking(async () => undefined);
    const start = Date.now();
    await v.quiet(60_000, 200, 50);
    expect(Date.now() - start).toBeLessThan(1000);
  });
});
