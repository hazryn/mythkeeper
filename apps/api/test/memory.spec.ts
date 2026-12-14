import type { ChatMessage } from '../src/llm/ollama.service';
import { MEMORY_MAX, foldMemory } from '../src/game/memory';

/** Answers a new paragraph with a fixed text and a condensing call with "Dawniej". */
const llm = (paragraph: string) => {
  const calls: ChatMessage[][] = [];
  return {
    calls,
    async complete(messages: ChatMessage[]) {
      calls.push(messages);
      return messages[0]!.content.startsWith('Skracasz') ? 'Dawniej: piwnica, Zapomniany pokonany, Kostek Wierzba odzyskał imię.' : paragraph;
    },
  };
};

describe('campaign memory', () => {
  it('appends what happened, never rewrites what was there', async () => {
    const m = llm('Foczyksia wyszła w zamieć i wpadła do dołu.');
    const out = await foldMemory(m, 'Foczyksia pokonała Zapomnianego w piwnicy.', ['Narrator: Śnieg sypie.']);
    expect(out).toBe('Foczyksia pokonała Zapomnianego w piwnicy.\n\nFoczyksia wyszła w zamieć i wpadła do dołu.');
    expect(m.calls).toHaveLength(1);
    expect(m.calls[0]![1]!.content).toContain('Foczyksia pokonała Zapomnianego w piwnicy.');
  });

  it('starts from nothing', async () => {
    expect(await foldMemory(llm('Bohaterka weszła do karczmy.'), '', ['Narrator: Drzwi skrzypią.'])).toBe('Bohaterka weszła do karczmy.');
  });

  it('when it grows too long, shortens the oldest part and keeps the newest paragraphs word for word', async () => {
    const old = Array.from({ length: 8 }, (_, i) => `Akapit ${i}. ${'Długa scena w karczmie. '.repeat(20)}`);
    const m = llm('Nowy akapit o zamieci.');
    const out = await foldMemory(m, old.join('\n\n'), ['Narrator: Wiatr wyje.']);
    const parts = out.split('\n\n');
    expect(parts[0]).toBe('Dawniej: piwnica, Zapomniany pokonany, Kostek Wierzba odzyskał imię.');
    expect(parts.slice(1)).toEqual([old[6]!.trim(), old[7]!.trim(), 'Nowy akapit o zamieci.']);
    expect(out.length).toBeLessThan(MEMORY_MAX);
    // What was shortened is exactly the older part.
    expect(m.calls[1]![1]!.content).toContain('Akapit 0.');
    expect(m.calls[1]![1]!.content).not.toContain('Akapit 6.');
  });
});
