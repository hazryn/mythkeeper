import { config } from '../src/config';
import { ImagesService } from '../src/images/images.service';
import { shutdown } from '../src/lifecycle';
import { voiceActivity } from '../src/voice/voice-activity';

/** A scene redraw shares the laptop's GPU with the voices: one caught by the next turn stops and runs again when they are quiet. */
describe('scene redraw gives way to the voices', () => {
  const realFetch = global.fetch;
  afterEach(() => {
    global.fetch = realFetch;
    config.comfyEditUrl = null;
  });

  it('drops the running job when a voice starts and finishes it later', async () => {
    config.comfyEditUrl = 'http://comfy.test';
    const calls: string[] = [];
    let prompts = 0;
    let speech: Promise<unknown> | null = null;
    global.fetch = jest.fn(async (url: string | URL, init?: RequestInit) => {
      const path = String(url).replace('http://comfy.test', '');
      calls.push(`${init?.method ?? 'GET'} ${path.split('?')[0]}${init?.method === 'POST' && path !== '/upload/image' ? ` ${String(init.body)}` : ''}`);
      const json = (v: unknown) => new Response(JSON.stringify(v));
      if (path === '/upload/image') return json({ name: 'scene.png' });
      if (path === '/prompt') return json({ prompt_id: `p${++prompts}` });
      if (path.startsWith('/history/p1')) {
        // The next turn starts speaking while the first redraw still runs.
        speech ??= voiceActivity.speaking(() => new Promise((r) => setTimeout(r, 300)));
        return json({});
      }
      if (path.startsWith('/history/p2')) return json({ p2: { outputs: { '13': { images: [{ filename: 'out.png', subfolder: '', type: 'output' }] } } } });
      if (path.startsWith('/view')) return new Response(Buffer.from('picture'));
      return json({});
    }) as typeof fetch;
    const images = new ImagesService({} as never, {} as never);
    const out = await images.edit(Buffer.from('old'), 'Add a gate.');
    expect(out.toString()).toBe('picture');
    expect(calls).toContain('POST /queue {"delete":["p1"]}');
    expect(calls).toContain('POST /interrupt {"prompt_id":"p1"}');
    expect(calls.filter((c) => c.startsWith('POST /prompt'))).toHaveLength(2);
    expect(calls.some((c) => c.includes('"p2"'))).toBe(false);
  }, 20_000);

  it('gives up while the voices keep talking once the API is restarting, so the restart does not wait for it', async () => {
    config.comfyEditUrl = 'http://comfy.test';
    global.fetch = jest.fn(async () => new Response('{}')) as typeof fetch;
    let talking = true;
    const talk = voiceActivity.speaking(async () => {
      while (talking) await new Promise((r) => setTimeout(r, 50));
    });
    const images = new ImagesService({} as never, {} as never);
    const job = images.edit(Buffer.from('old'), 'Add a gate.');
    setTimeout(() => (shutdown.requested = true), 200);
    const started = Date.now();
    await expect(job).rejects.toThrow(/restarting/);
    expect(Date.now() - started).toBeLessThan(3000);
    expect(global.fetch).not.toHaveBeenCalled();
    talking = false;
    await talk;
    shutdown.requested = false;
  }, 10_000);
});
