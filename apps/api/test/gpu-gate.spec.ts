import { GpuGate } from '../src/llm/gpu-gate';

const tick = () => new Promise((r) => setImmediate(r));

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((r) => (resolve = r));
  return { promise, resolve };
}

describe('GpuGate', () => {
  it('lets LLM requests run side by side', async () => {
    const gate = new GpuGate();
    const log: string[] = [];
    const a = deferred();
    const b = deferred();
    const p1 = gate.shared(async () => {
      log.push('a start');
      await a.promise;
    });
    const p2 = gate.shared(async () => {
      log.push('b start');
      await b.promise;
    });
    await tick();
    expect(log).toEqual(['a start', 'b start']);
    a.resolve();
    b.resolve();
    await Promise.all([p1, p2]);
  });

  it('makes an image job wait for running LLM requests and holds new ones back until it is done', async () => {
    const gate = new GpuGate();
    const log: string[] = [];
    const llm = deferred();
    const render = deferred();
    const first = gate.shared(async () => {
      log.push('llm1 start');
      await llm.promise;
      log.push('llm1 end');
    });
    await tick();
    const image = gate.exclusive(async () => {
      log.push('render start');
      await render.promise;
      log.push('render end');
    });
    await tick();
    const second = gate.shared(async () => {
      log.push('llm2 start');
    });
    await tick();
    expect(log).toEqual(['llm1 start']);
    llm.resolve();
    await tick();
    await tick();
    expect(log).toEqual(['llm1 start', 'llm1 end', 'render start']);
    render.resolve();
    await Promise.all([first, image, second]);
    expect(log).toEqual(['llm1 start', 'llm1 end', 'render start', 'render end', 'llm2 start']);
  });

  it('releases the lock when the job throws', async () => {
    const gate = new GpuGate();
    await expect(gate.exclusive(async () => Promise.reject(new Error('oom')))).rejects.toThrow('oom');
    await expect(gate.shared(async () => 'ok')).resolves.toBe('ok');
  });

  it('keeps a lease for a stream until it is released, once', async () => {
    const gate = new GpuGate();
    const release = await gate.lease();
    let rendered = false;
    const image = gate.exclusive(async () => {
      rendered = true;
    });
    await tick();
    expect(rendered).toBe(false);
    release();
    release();
    await image;
    expect(rendered).toBe(true);
    await expect(gate.shared(async () => 1)).resolves.toBe(1);
  });
});
