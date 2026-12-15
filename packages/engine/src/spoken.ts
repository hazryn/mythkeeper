// Numbers as a Polish speaker says them, for the voice only: the subtitles keep the digits ("drzwi 31-17"), the speech synthesis gets words ("drzwi trzydzieści jeden siedemnaście"), which it reads far better than digits.

const UNITS = ['zero', 'jeden', 'dwa', 'trzy', 'cztery', 'pięć', 'sześć', 'siedem', 'osiem', 'dziewięć'];
const TEENS = ['dziesięć', 'jedenaście', 'dwanaście', 'trzynaście', 'czternaście', 'piętnaście', 'szesnaście', 'siedemnaście', 'osiemnaście', 'dziewiętnaście'];
const TENS = ['', '', 'dwadzieścia', 'trzydzieści', 'czterdzieści', 'pięćdziesiąt', 'sześćdziesiąt', 'siedemdziesiąt', 'osiemdziesiąt', 'dziewięćdziesiąt'];
const HUNDREDS = ['', 'sto', 'dwieście', 'trzysta', 'czterysta', 'pięćset', 'sześćset', 'siedemset', 'osiemset', 'dziewięćset'];
const SCALES: [number, [string, string, string]][] = [
  [1_000_000_000, ['miliard', 'miliardy', 'miliardów']],
  [1_000_000, ['milion', 'miliony', 'milionów']],
  [1_000, ['tysiąc', 'tysiące', 'tysięcy']],
];
/** Hours as on a clock, read the Polish way ("trzecia", "dwudziesta trzecia"). */
const HOURS = ['zero', 'pierwsza', 'druga', 'trzecia', 'czwarta', 'piąta', 'szósta', 'siódma', 'ósma', 'dziewiąta', 'dziesiąta', 'jedenasta', 'dwunasta', 'trzynasta', 'czternasta', 'piętnasta', 'szesnasta', 'siedemnasta', 'osiemnasta', 'dziewiętnasta', 'dwudziesta', 'dwudziesta pierwsza', 'dwudziesta druga', 'dwudziesta trzecia', 'dwudziesta czwarta'];

function below1000(n: number): string[] {
  const out: string[] = [];
  const h = Math.floor(n / 100);
  const rest = n % 100;
  if (h) out.push(HUNDREDS[h]!);
  if (rest >= 10 && rest < 20) out.push(TEENS[rest - 10]!);
  else {
    if (rest >= 20) out.push(TENS[Math.floor(rest / 10)]!);
    if (rest % 10) out.push(UNITS[rest % 10]!);
  }
  return out;
}

/** The form of "tysiąc" (and the like) that goes with a count: 1 tysiąc, 2–4 tysiące (but 12–14 tysięcy), else tysięcy. */
function scaleForm(count: number, forms: [string, string, string]): string {
  if (count === 1) return forms[0];
  const last = count % 10;
  const lastTwo = count % 100;
  return last >= 2 && last <= 4 && !(lastTwo >= 12 && lastTwo <= 14) ? forms[1] : forms[2];
}

/** A whole number in words, nominative ("trzydzieści jeden", "dwa tysiące dziewięćdziesiąt jeden"). */
export function polishNumber(n: number): string {
  if (!Number.isSafeInteger(n)) return String(n);
  if (n < 0) return `minus ${polishNumber(-n)}`;
  if (n === 0) return UNITS[0]!;
  const out: string[] = [];
  let rest = n;
  for (const [size, forms] of SCALES) {
    const count = Math.floor(rest / size);
    if (!count) continue;
    if (count > 1) out.push(...below1000(count));
    out.push(scaleForm(count, forms));
    rest %= size;
  }
  out.push(...below1000(rest));
  return out.join(' ');
}

/** A run of digits as spoken: a leading zero means a code read digit by digit ("007"), anything longer than a billion too. */
function digits(run: string): string {
  if ((run.length > 1 && run.startsWith('0')) || run.length > 12) return [...run].map((d) => UNITS[Number(d)]!).join(' ');
  return polishNumber(Number(run));
}

/** The text with every number written out for the voice: clock times, codes like 31-17, decimals, percents and plain numbers. Text without digits comes back as it was. */
export function spokenNumbers(text: string): string {
  if (!/\d/.test(text)) return text;
  return (
    text
      // Clock times: 3:17 is "trzecia siedemnaście", 3:05 "trzecia zero pięć", 3:00 just "trzecia"; after "o" the hour takes its "o której" form ("o trzeciej siedemnaście").
      .replace(/(?<![\d:])(\b[oO]\s+)?([01]?\d|2[0-4]):([0-5]\d)(?![\d:])/g, (_, at: string | undefined, h: string, m: string) => {
        const named = HOURS[Number(h)]!;
        const hour = `${at ?? ''}${at ? named.split(' ').map((w) => (w === 'zero' ? w : w.replace(/ga$/, 'giej').replace(/a$/, 'ej'))).join(' ') : named}`;
        if (m === '00') return hour;
        return m.startsWith('0') ? `${hour} zero ${UNITS[Number(m[1])]}` : `${hour} ${polishNumber(Number(m))}`;
      })
      // A range with an en dash: 1–2 is "jeden do dwa", plain enough to follow by ear.
      .replace(/(\d)\s*–\s*(\d)/g, '$1 do $2')
      // Decimals with a comma: 3,5 is "trzy przecinek pięć".
      .replace(/(\d),(\d)/g, '$1 przecinek $2')
      .replace(/(\d)\s*%/g, '$1 procent')
      // Codes and room numbers (31-17, 4/2) are read group by group.
      .replace(/(\d)[-/](?=\d)/g, '$1 ')
      .replace(/\d+/g, (run, at: number, all: string) => {
        const before = at > 0 && /\p{L}/u.test(all[at - 1]!) ? ' ' : '';
        const after = /\p{L}/u.test(all[at + run.length] ?? '') ? ' ' : '';
        return `${before}${digits(run)}${after}`;
      })
  );
}
