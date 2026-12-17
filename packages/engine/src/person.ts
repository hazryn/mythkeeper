import type { NameForms } from './character';

/** The hero the narrator talks to: their name, how it declines and whether they are "on" or "ona". */
export interface AddressedHero {
  name: string;
  forms?: NameForms;
  pronouns?: 'on' | 'ona' | 'ono';
}

/** Words that stand between the name and the verb and only tell how or when ("Śruba delikatnie dotyka"): they stay, in front of the verb. */
const HOW = new Set(['nie', 'już', 'wciąż', 'nadal', 'jeszcze', 'tylko', 'też', 'także', 'również', 'wreszcie', 'znowu', 'znów', 'ponownie', 'powoli', 'szybko', 'cicho', 'ostrożnie', 'delikatnie', 'natychmiast', 'nagle', 'błyskawicznie', 'idealnie', 'spokojnie', 'gwałtownie', 'lekko', 'mocno', 'pewnie', 'niepewnie', 'dalej', 'zaraz', 'wtedy', 'teraz', 'jednak', 'tymczasem', 'jedynie', 'właśnie', 'odruchowo', 'instynktownie', 'machinalnie', 'uważnie', 'zręcznie', 'sprawnie', 'bezgłośnie', 'niechętnie', 'chętnie']);

/** Words after the name that are no verb (a preposition, a conjunction, a word of size or company): the sentence is not one to turn. */
const NO_VERB = new Set(['i', 'a', 'oraz', 'lub', 'czy', 'albo', 'ale', 'z', 'ze', 'w', 'we', 'na', 'do', 'od', 'u', 'o', 'dla', 'za', 'przy', 'przed', 'pod', 'nad', 'obok', 'koło', 'przez', 'zza', 'spod', 'znad', 'jako', 'jak', 'to', 'ten', 'ta', 'sam', 'sama', 'cały', 'cała', 'wraz', 'razem', 'który', 'która', 'że', 'by', 'aby', 'gdy', 'kiedy', 'ani', 'po', 'bez']);

const IRREGULAR: Record<string, string> = { jest: 'jesteś', ma: 'masz', wie: 'wiesz', je: 'jesz', da: 'dasz', był: 'byłeś', była: 'byłaś', chce: 'chcesz', może: 'możesz', śpi: 'śpisz', stoi: 'stoisz', boi: 'boisz' };

/** The verb in the second person singular, from the third ("sięga" -> "sięgasz", "zastygł" -> "zastygłeś", "weszła" -> "weszłaś"); null for a word that does not read as one. */
function secondPerson(word: string, she: boolean): string | null {
  if (IRREGULAR[word]) return IRREGULAR[word]!;
  if (NO_VERB.has(word) || word.length < 3) return null;
  if (/ła$/u.test(word)) return she ? `${word}ś` : null;
  if (/ł$/u.test(word)) return she ? null : `${word}eś`;
  // "wysoki", "długi" are adjectives; the verbs in -y end in -czy, -rzy, -szy, -ży ("patrzy", "leży", "krzyczy").
  if (/(?:ki|gi)$/u.test(word)) return null;
  if (/[aei]$/u.test(word)) return `${word}sz`;
  if (/(?:cz|rz|sz|ż)y$/u.test(word)) return `${word}sz`;
  return null;
}

/** Endings only a verb has, for the hero's second deed after "i" ("chowa", "podaje", "nieruchomieje", "słyszy"); "i strażnika" ends otherwise, and the nouns that end alike are listed below. */
const AND_VERB = /(?:uje|aje|eje|ije|yje|iwa|ywa|uwa|owa|ąga|uca|aca|yka|eka|ęka|uka|ia|dzie|bie|pie|wie|nie|szy|rzy|czy|ży|ści|dzi|si|zi|ni|mi|wi|pi|bi|li)$/u;
const NOT_AND_VERB = new Set(['gdzie', 'wszędzie', 'nigdzie', 'rzeczy', 'głowa', 'rozmowa', 'chwili', 'pani', 'nie', 'wie', 'mnie', 'sobie', 'tobie', 'jemu', 'ziemi', 'dłoni', 'sieci', 'kości', 'twarzy', 'nocy', 'pomocy', 'mocy', 'dzielnicy', 'ulicy', 'stolicy', 'tablicy', 'ręce', 'wszyscy', 'ludzie', 'dzieci', 'goście', 'przyjaciele', 'wcześnie', 'późnie', 'dokładnie', 'ostrożnie', 'spokojnie', 'nagle']);

/** Things of the hero's own body and clothes: "jego dłoń" in a sentence told to the hero is just "dłoń" in Polish. */
const OWN = '(?:dłon|dłoń|ręk|ręc|rąk|palc|pięś|ocz|oko|wzrok|twarz|głos|serc|spojrz|ciał|plec|ramion|ramię|ust|warg|głow|nog|nóg|stop|brzuch|pierś|piersi|czoł|szyj|kark|myśl|umysł|kiesz|plecak|torb|kurtk|płaszcz|bluz|spodn|but|wszczep|implant|kolan|łok|zęb|szczęk|policz|brw|włos)';

/** Prepositions before which the hero's genitive (or an accusative that looks the same, "Gwidona") is plainly "ciebie". */
const PREPOSITIONS = 'do|od|z|ze|u|dla|obok|koło|wokół|bez|spod|zza|sprzed|znad|naprzeciw|zamiast|oprócz|według|na|za|przez|o|w|po|przed|pod|nad|wśród|dookoła|blisko|niedaleko';

/** Words that open a clause in which the hero may be the one doing something ("gdy Śruba próbuje", "aż Śruba poda"). */
const CLAUSE = 'gdy|kiedy|aż|że|jak|zanim|ale|a|choć|chociaż|bo|więc|dopóki|odkąd|jeśli|jeżeli|skoro|podczas gdy|i|który|która|które|którego|której|którym|którą|których|którymi|gdzie|dokąd|skąd';

/** Prepositions taking the genitive: "do plecaka Śruby" is "do twojego plecaka". */
const OF = new Set(['do', 'od', 'z', 'ze', 'u', 'dla', 'obok', 'koło', 'wokół', 'bez', 'spod', 'zza', 'sprzed', 'znad', 'naprzeciw', 'zamiast', 'oprócz', 'według', 'wśród', 'dookoła', 'blisko', 'niedaleko', 'wzdłuż', 'spośród']);
/** Prepositions taking the locative (or the accusative, which the ending tells apart only for some nouns). */
const AT = new Set(['na', 'w', 'we', 'o', 'przy', 'po']);
/** An adjective before the noun, whose ending shows the agreement better than the noun's ("metalowe nogi", "metalowego plecaka"). */
const ADJECTIVE = /^\p{L}{2,}(?:(?:ow|sk|ck|n|t|l|ł)(?:y|a|e|ej|ego|ym|ych|ymi|ą)|k(?:ie|iej|iego|im|ich|imi))$/u;
/** Verbs that take the genitive ("unika Śruby", "szuka Śruby", "nie widzi Śruby"), which no "twój" fits. */
const TAKES_OF = /^(?:się|nie|unika\p{L}*|szuka\p{L}*|słucha\p{L}*|dotyka\p{L}*|pilnuj\p{L}*|potrzebuj\p{L}*|używa\p{L}*|broni\p{L}*|pragnie|chce|żąda\p{L}*|wymaga\p{L}*|dogląda\p{L}*|nienawidzi\p{L}*|wypatruj\p{L}*|wysłuch\p{L}*|bronią|szukają|unikają)$/u;
const DETERMINER = new Set(['każdy', 'każda', 'każde', 'każdego', 'każdej', 'każdym', 'cały', 'cała', 'całe', 'całego', 'całej', 'ten', 'ta', 'te', 'tego', 'tej', 'tym', 'tę', 'ów', 'owa', 'owe', 'sam', 'sama', 'samo', 'jeden', 'jedna', 'jedno']);
const BY_ADJECTIVE: [RegExp, string][] = [[/i?ego$/u, 'twojego'], [/i?emu$/u, 'twojemu'], [/i?ej$/u, 'twojej'], [/[yi]mi$/u, 'twoimi'], [/[yi]ch$/u, 'twoich'], [/[yi]m$/u, 'twoim'], [/ą$/u, 'twoją'], [/a$/u, 'twoja'], [/i?e$/u, 'twoje'], [/[yi]$/u, 'twój']];
/** Neuter nouns in -ę, which "twoją" would not fit. */
const NEUTER_E = new Set(['ramię', 'imię', 'plemię', 'znamię', 'brzemię', 'ciemię', 'zwierzę', 'źrebię']);

/** "Twój" agreeing with the noun before the hero's genitive, from the noun's ending and the word before it; null where they do not show it plainly. */
function possessive(noun: string, before: string | undefined): string | null {
  const n = noun.toLowerCase();
  if (NO_VERB.has(n) || DETERMINER.has(n) || HOW.has(n) || n.length < 3 || TAKES_OF.test(n) || before === 'nie') return null;
  // An adjective or a verb in the noun's place: "do klatki piersiowej Śruby", "gałki oczne Śruby", "pilnują Śruby".
  if (/(?:ej|ego|emu|ym|ych|ymi|ują|ają|eją|uje|aje|eje|ije|yje)$/u.test(n) || (ADJECTIVE.test(n) && !NOT_AND_VERB.has(n))) return null;
  if (before && ADJECTIVE.test(before) && !NO_VERB.has(before) && !DETERMINER.has(before)) return BY_ADJECTIVE.find(([re]) => re.test(before))?.[1] ?? null;
  if (/(?:cji|sji|zji|ii|ji)$/u.test(n)) return 'twojej';
  if (/ą$/u.test(n)) return 'twoją';
  if (/ę$/u.test(n)) return NEUTER_E.has(n) ? 'twoje' : 'twoją';
  // After a preposition or a verb that takes the genitive the case is plain: "do plecaka", "z kieszeni", "szuka plecaka".
  if (before && (OF.has(before) || TAKES_OF.test(before))) return /[au]$/u.test(n) ? 'twojego' : /[yi]$/u.test(n) ? 'twojej' : null;
  if (before && AT.has(before)) return /[^i]u$/u.test(n) ? 'twoim' : null;
  if (before && (NO_VERB.has(before) || PREPOSITIONS.split('|').includes(before))) return null;
  // Otherwise only where the noun opens its phrase (a sentence, a clause, "każdy", a verb or a participle before it): after another noun it is itself a genitive ("kącik oka Śruby", "brakiem reakcji Śruby").
  if (before && !CLAUSES.has(before) && !DETERMINER.has(before) && !/(?:[aiye]|ąc)$/u.test(before)) return null;
  if (/(?:em|om|ami|ach|ów)$/u.test(n) || (AND_VERB.test(n) && !NOT_AND_VERB.has(n))) return null;
  // Soft endings are as often feminine as not ("obecność", "twarz", "dłoń").
  if (/(?:ść|ń|ź|ć|rz|cz|ż|l|j)$/u.test(n)) return null;
  if (/a$/u.test(n)) return 'twoja';
  if (/[oe]$/u.test(n)) return 'twoje';
  if (/[yi]$/u.test(n)) return 'twoje';
  if (/[bcdfghkłmnprstwz]$/u.test(n)) return 'twój';
  return null;
}

const CLAUSES = new Set(CLAUSE.split('|'));
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** One sentence told about the hero ("Śruba sięga do kieszeni, ale jego dłoń…") told to them ("Sięgasz do kieszeni, ale dłoń…"); unchanged when it does not open with the hero doing something. */
function turnSentence(sentence: string, hero: AddressedHero, upper = true): string {
  const she = hero.pronouns === 'ona';
  const lead = new RegExp(`^${escape(hero.name)} (?=\\p{Ll})`, 'u');
  if (!lead.test(sentence)) return sentence;
  const words = sentence.replace(lead, '').split(' ');
  const how: string[] = [];
  let self = false;
  let i = 0;
  for (; i < words.length; i++) {
    const w = words[i]!;
    if (w === 'się') self = true;
    else if (HOW.has(w)) how.push(w);
    else break;
  }
  const verb = words[i];
  if (!verb) return sentence;
  const bare = verb.replace(/[,.;:!?…]+$/u, '');
  const tail = verb.slice(bare.length);
  const turned = secondPerson(bare, she);
  if (!turned) return sentence;
  let out = [...how, `${turned}${self ? ` się${tail}` : tail}`, ...words.slice(i + 1)].join(' ');
  if (upper) out = out.charAt(0).toUpperCase() + out.slice(1);
  // The hero's next deed in the same sentence ("Kładziesz kredyty i podaje je barmanowi"): only a word that can only be a verb is turned.
  const and = new RegExp(`((?:,? i|,? po czym|, a potem|, a następnie) )((?:(?:${[...HOW].join('|')}) )*)(\\p{Ll}+)(?!\\p{L})`, 'gu');
  out = out.replace(and, (all: string, link: string, adv: string, word: string) => {
    const again = AND_VERB.test(word) && !NOT_AND_VERB.has(word) ? secondPerson(word, she) : null;
    return again ? `${link}${adv}${again}` : all;
  });
  return out.replace(new RegExp(`(?<!\\p{L})${she ? 'jej' : 'jego'} (?=${OWN})`, 'gu'), '');
}

/**
 * The narrator's line told to the hero in the second person, as the GM rules ask and the small model forgets: "Śruba sięga do kieszeni" becomes "Sięgasz do kieszeni", "patrzy na Śrubę" becomes "patrzy na ciebie". Once the story holds a line in the third person the model copies it, so the lines are turned before they are heard and when they are read back. Only what is safe is turned: a sentence that opens with the hero and a verb, and the hero's declined name where its case is plain; the hero inside a sentence in the nominative ("patrzy, jak Śruba sięga"), two people together ("Śruba i Maya idą") and the genitive after a noun ("na nadgarstku Śruby") stay.
 */
export function addressHero(text: string, hero: AddressedHero): string {
  if (!hero.name || !text.includes(hero.name.slice(0, Math.max(3, hero.name.length - 2)))) return text;
  const parts = text.split(/([.!?…]+["”»]?\s+)/u);
  // A clause about the hero after "gdy", "aż", "jak" ("patrzy, jak Śruba sięga") turns as well: "patrzy, jak sięgasz".
  const clause = new RegExp(`(?<!\\p{L})((?:${CLAUSE}) )(${escape(hero.name)} .*)$`, 'u');
  let out = parts
    .map((p, i) => {
      if (i % 2) return p;
      let t = turnSentence(p, hero);
      for (let n = 0; n < 3; n++) {
        const next = t.replace(clause, (all: string, link: string, rest: string) => {
          const turned = turnSentence(rest, hero, false);
          return turned === rest ? all : `${link}${turned}`;
        });
        if (next === t) break;
        t = next;
      }
      return t;
    })
    .join('');
  const f = hero.forms;
  if (f) {
    const form = (x: string) => `${escape(x)}(?!\\p{L})`;
    // "w stronę Śruby" is "w twoją stronę".
    out = out.replace(new RegExp(`(?<!\\p{L})([Ww]) stronę ${form(f.gen)}`, 'gu'), '$1 twoją stronę').replace(new RegExp(`(?<!\\p{L})([Ww]) kierunku ${form(f.gen)}`, 'gu'), '$1 twoim kierunku');
    // Only in the middle of a sentence ("Śruby" opening one may be screws).
    const mid = (x: string, pronoun: string, after = '\\p{Ll},?') => {
      if (x && x !== hero.name) out = out.replace(new RegExp(`(?<=${after} )${form(x)}`, 'gu'), pronoun);
    };
    mid(f.ins, 'tobą');
    mid(f.dat, 'tobie');
    mid(f.loc, 'tobie');
    if (f.acc !== f.gen) mid(f.acc, 'ciebie');
    mid(f.gen, 'ciebie', `(?<!\\p{L})(?:${PREPOSITIONS}|${PREPOSITIONS.split('|').map((p) => p[0]!.toUpperCase() + p.slice(1)).join('|')})`);
    // "Głowa Śruby" is "twoja głowa", "do plecaka Śruby" is "do twojego plecaka": the noun before the name, its ending and the word before it show how "twój" agrees; where they do not, the name stays.
    if (f.gen && f.gen !== hero.name) {
      out = out.replace(new RegExp(`(?<!\\p{L})(?:(\\p{L}+) )?(\\p{L}+) ${form(f.gen)}`, 'gu'), (all: string, before: string | undefined, noun: string) => {
        const yours = possessive(noun, before?.toLowerCase());
        if (!yours) return all;
        const adjective = before && ADJECTIVE.test(before.toLowerCase()) && !NO_VERB.has(before.toLowerCase()) ? before : null;
        const head = adjective ?? noun;
        const upper = /^\p{Lu}/u.test(head);
        const said = adjective ? `${yours} ${adjective.toLowerCase()} ${noun}` : `${yours} ${noun.toLowerCase() === noun ? noun : noun[0]!.toLowerCase() + noun.slice(1)}`;
        const lead = adjective ? '' : before ? `${before} ` : '';
        return `${lead}${upper ? said[0]!.toUpperCase() + said.slice(1) : said}`;
      });
    }
    out = out.replace(/(?<!\p{L})([Zz])e tobą/gu, '$1 tobą').replace(/(?<!\p{L})([Ww])e tobie/gu, '$1 tobie');
  }
  return out;
}
