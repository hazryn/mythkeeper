import { fold, itemStack } from '@mythkeeper/engine';

/** Something a hero meant to use but does not have: who holds it instead (another hero), or null when nobody does. */
export interface Lack {
  thing: string;
  holder: string | null;
}

/** Small words that say nothing about the thing ("moja lina", "ten nóż"). */
const SMALL = new Set(['moj', 'moja', 'moje', 'mojego', 'swoj', 'swoja', 'swoje', 'swojego', 'jego', 'jej', 'ich', 'ten', 'tej', 'tego', 'tych', 'ktory', 'ktora', 'ktore', 'dla', 'nad', 'pod', 'przy', 'oraz', 'albo', 'jaki', 'jakis', 'jakas', 'jakies', 'troche', 'kilka']);

/** Money is on the sheet on its own, never in the pack; the books check what a hero pays. */
const MONEY = /^(?:kredyt|pienia|pieni|zlot|zlocis|monet|gotowk|fors|szmal|grosz|dukat|zeton|kase$|kasa$|kasy$)/;

/** The body, the voice and what a hero knows are no belongings ("ręka", "głos", "wiedza"). */
const SELF = /^(?:rek|rak|dlon|palc|piesc|glow|nog|stop|oczy|oko|ocz|usta|ust$|warg|jezyk|wlos|plec|ramie|ramion|cial|glos|sil|umysl|wzrok|sluch|pamiec|wiedz|urok|usmiech|spojrz)/;

/** Words that say the hero takes the thing here and now ("biorę linę z ławki", "kupuję pigułki"): it comes from the scene, not from the pack. */
const TAKES = /(?<!\p{L})(?:bior\p{L}*|wezm\p{L}*|wziac|podnos\p{L}*|podnies\p{L}*|zabier\p{L}*|zabra\p{L}*|chwyt\p{L}*|chwyc\p{L}*|lapi\p{L}*|zlapa\p{L}*|kupuj\p{L}*|kupi\p{L}*|zdejmuj\p{L}*|zdejm\p{L}*|zrywam|wyrywam|zgarni\p{L}*|szukam|znajduj\p{L}*|pozycz\p{L}*|prosz\p{L}*)(?!\p{L})/u;

/** The words of a text that may name a thing, without the small ones. */
export function thingWords(text: string): string[] {
  return (fold(text).match(/\p{L}+/gu) ?? []).filter((w) => w.length >= 3 && !SMALL.has(w));
}

/** Two forms of one word ("lina" and "linę", "klucz" and "klucza", "pigułki" and "pigułek"): the same start, as long as the shorter word allows. */
function sameWord(a: string, b: string): boolean {
  const n = Math.min(a.length, b.length);
  const need = n <= 3 ? n : Math.max(3, Math.min(5, n - 1));
  return a.slice(0, need) === b.slice(0, need);
}

/** How many words of a thing's name a text has, in any form ("czytnik" in "podłącza czytnik do terminala" for "Czytnik z kodami"): 0 when none. */
export function mentionsThing(text: string, thing: string): number {
  const said = thingWords(text);
  return thingWords(itemStack(thing).name).filter((w) => w.length >= 4 && said.some((x) => sameWord(w, x))).length;
}

function shares(thing: string[], text: string[]): boolean {
  return thing.some((w) => text.some((x) => sameWord(w, x)));
}

/**
 * The things the hero uses that are not in their pack. One another hero holds is lacking for sure (Kilon sold the pills Bożena carried, 16.12.2026). One nobody holds is lacking only when the scene never had it and the player does not take it there and then.
 * `held` is everything the hero carries, potions and elixirs included; `scene` is what the place and the last lines show.
 */
export function lacking(uses: readonly string[], said: string, held: readonly string[], others: readonly { name: string; held: readonly string[] }[], scene: string, skip: readonly string[] = []): Lack[] {
  const own = held.map((e) => thingWords(itemStack(e).name));
  const skipped = skip.map((x) => thingWords(x));
  const seen = thingWords(scene);
  const takes = TAKES.test(fold(said));
  const out: Lack[] = [];
  for (const thing of uses) {
    const w = thingWords(thing).filter((x) => !MONEY.test(x) && !SELF.test(x));
    if (!w.length || own.some((e) => shares(w, e)) || skipped.some((e) => shares(w, e))) continue;
    const holder = others.find((o) => o.held.some((e) => shares(w, thingWords(itemStack(e).name))));
    if (holder) out.push({ thing: thing.trim(), holder: holder.name });
    else if (!takes && !shares(w, seen)) out.push({ thing: thing.trim(), holder: null });
  }
  return out;
}

/** The line for the GM's task: the part that needs the missing thing does not happen, said plainly. */
export function lackLine(heroName: string, lacks: readonly Lack[]): string {
  const list = lacks.map((x) => (x.holder ? `${x.thing} (ma to ${x.holder}, nie ${heroName})` : `${x.thing} (nie ma tego przy sobie)`)).join(', ');
  return `${heroName} nie ma przy sobie: ${list}. Wszystko, co miało się z tą rzeczą stać (rzut, sprzedaż, pokazanie, użycie), nie dzieje się wcale: powiedz to wprost w jednym zdaniu, krótko i bez złośliwości (sięga do kieszeni i nie znajduje, rozkłada puste ręce). Nie wyczarowuj tej rzeczy, nie wyjmuj jej z cudzej kieszeni i nie pozwól nikomu jej przyjąć, kupić ani użyć. Nie wymyślaj bohaterowi innego działania w zamian (uderzenia, kopnięcia, ucieczki, zastępczej rzeczy): bohater nie robi nic więcej, a co zrobi dalej, powie jego gracz. Potem najwyżej jedna, dwie linie: jak reagują obecni.`;
}
