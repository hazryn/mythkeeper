import { condenseMessages, summaryMessages } from '../llm/prompts';
import type { ChatMessage, ChatOptions } from '../llm/ollama.service';

/** The memory may grow to this many characters (about 900 tokens of the GM's 8k context) before its oldest part is shortened. */
export const MEMORY_MAX = 3200;
/** Newest paragraphs kept word for word when the memory is shortened. */
const KEEP_NEWEST = 3;

interface Completer {
  complete(messages: ChatMessage[], opts?: ChatOptions): Promise<string>;
}

/**
 * The campaign's memory for the GM: one paragraph per batch of lines, appended, so nothing old is rewritten away. A single rolling summary of a few sentences lost everything but the last few turns, and the GM greeted heroes at the inn as strangers after hours of play there. When the memory grows past MEMORY_MAX, everything but the newest paragraphs is shortened into one.
 */
export async function foldMemory(llm: Completer, previous: string, lines: string[], opts: ChatOptions = {}): Promise<string> {
  const paragraph = (await llm.complete(summaryMessages(previous, lines), { temperature: 0.3, maxTokens: 300, ...opts })).trim();
  const paragraphs = [...splitMemory(previous), ...(paragraph ? [paragraph] : [])];
  if (paragraphs.join('\n\n').length <= MEMORY_MAX || paragraphs.length <= KEEP_NEWEST) return paragraphs.join('\n\n');
  const older = paragraphs.slice(0, -KEEP_NEWEST).join('\n\n');
  const condensed = (await llm.complete(condenseMessages(older), { temperature: 0.3, maxTokens: 400, ...opts })).trim();
  return [condensed || older, ...paragraphs.slice(-KEEP_NEWEST)].join('\n\n');
}

function splitMemory(memory: string): string[] {
  return memory
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);
}
