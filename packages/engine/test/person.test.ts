import { describe, expect, it } from 'vitest';
import { addressHero } from '../src/person';

const sruba = { name: 'Śruba', pronouns: 'on' as const, forms: { gen: 'Śruby', dat: 'Śrubie', acc: 'Śrubę', ins: 'Śrubą', loc: 'Śrubie', voc: 'Śrubo' } };
const bozena = { name: 'Bożena', pronouns: 'ona' as const, forms: { gen: 'Bożeny', dat: 'Bożenie', acc: 'Bożenę', ins: 'Bożeną', loc: 'Bożenie', voc: 'Bożeno' } };

describe('addressHero, the narrator speaks to the hero, not about them (16.12.2026: "Śruba sięga do plecaka" in 126 of 283 cases)', () => {
  it('turns a sentence that opens with the hero doing something into the second person', () => {
    expect(addressHero('Śruba sięga do kieszeni.', sruba)).toBe('Sięgasz do kieszeni.');
    expect(addressHero('Śruba wyciąga z plecaka drugą butlę.', sruba)).toBe('Wyciągasz z plecaka drugą butlę.');
    expect(addressHero('Śruba stoi przed otwartą skrzynką Mavik.', sruba)).toBe('Stoisz przed otwartą skrzynką Mavik.');
    expect(addressHero('Śruba jest sam w swojej ciasnej komórce.', sruba)).toBe('Jesteś sam w swojej ciasnej komórce.');
    expect(addressHero('Śruba patrzy na barmana.', sruba)).toBe('Patrzysz na barmana.');
    expect(addressHero('Śruba zastygł w bezruchu na środku lokalu.', sruba)).toBe('Zastygłeś w bezruchu na środku lokalu.');
    expect(addressHero('Bożena weszła do karczmy.', bozena)).toBe('Weszłaś do karczmy.');
  });

  it('keeps a word that only tells how, and puts "się" after the verb', () => {
    expect(addressHero('Śruba delikatnie dotyka zamka.', sruba)).toBe('Delikatnie dotykasz zamka.');
    expect(addressHero('Śruba nie wie, co powiedzieć.', sruba)).toBe('Nie wiesz, co powiedzieć.');
    expect(addressHero('Śruba się uśmiecha.', sruba)).toBe('Uśmiechasz się.');
    expect(addressHero('Śruba uśmiecha się lekko.', sruba)).toBe('Uśmiechasz się lekko.');
  });

  it('drops "jego" before the hero\'s own hand in a sentence it turned', () => {
    expect(addressHero('Śruba sięga do kieszeni, ale jego dłoń napotyka jedynie pustkę.', sruba)).toBe('Sięgasz do kieszeni, ale dłoń napotyka jedynie pustkę.');
  });

  it('turns every sentence of the line, and leaves the others alone', () => {
    expect(addressHero('Barman milknie. Śruba kładzie kartę na ladzie. Śruba czeka.', sruba)).toBe('Barman milknie. Kładziesz kartę na ladzie. Czekasz.');
  });

  it('says "ty" for the hero named in another case in the middle of a sentence', () => {
    expect(addressHero('Barman patrzy na Śrubę z wyraźnym obrzydzeniem.', sruba)).toBe('Barman patrzy na ciebie z wyraźnym obrzydzeniem.');
    expect(addressHero('Strażnik podchodzi do Śruby.', sruba)).toBe('Strażnik podchodzi do ciebie.');
    expect(addressHero('Maya idzie ze Śrubą.', sruba)).toBe('Maya idzie z tobą.');
    expect(addressHero('Kobieta podaje Śrubie kubek.', sruba)).toBe('Kobieta podaje tobie kubek.');
  });

  it('turns the hero\'s second deed in the same sentence, not a second person in it', () => {
    expect(addressHero('Śruba kładzie na blacie kilka kredytów i podaje je barmanowi.', sruba)).toBe('Kładziesz na blacie kilka kredytów i podajesz je barmanowi.');
    expect(addressHero('Śruba bierze napój, po czym znów chowa naczynie do kieszeni.', sruba)).toBe('Bierzesz napój, po czym znów chowasz naczynie do kieszeni.');
    expect(addressHero('Śruba opada na podłogę i nieruchomieje.', sruba)).toBe('Opadasz na podłogę i nieruchomiejesz.');
    expect(addressHero('Śruba sięga po kubek i pije łyk.', sruba)).toBe('Sięgasz po kubek i pijesz łyk.');
    expect(addressHero('Śruba mija barmana i strażnika.', sruba)).toBe('Mijasz barmana i strażnika.');
    expect(addressHero('Śruba patrzy na drzwi i ludzie milkną.', sruba)).toBe('Patrzysz na drzwi i ludzie milkną.');
  });

  it('turns a clause about the hero after "gdy", "jak", "aż"', () => {
    expect(addressHero('Barman patrzy, jak Śruba sięga po szklankę.', sruba)).toBe('Barman patrzy, jak sięgasz po szklankę.');
    expect(addressHero('Strażnik czeka, aż Śruba poda mu dane.', sruba)).toBe('Strażnik czeka, aż podasz mu dane.');
    expect(addressHero('Kobieta milknie, gdy Śruba ignoruje telefon i skupia się na niej.', sruba)).toBe('Kobieta milknie, gdy ignorujesz telefon i skupiasz się na niej.');
    expect(addressHero('Jovan drgnął, gdy Śruba rzucił mu to ultimatum.', sruba)).toBe('Jovan drgnął, gdy rzuciłeś mu to ultimatum.');
    expect(addressHero('Barman i Śruba patrzą na siebie.', sruba)).toBe('Barman i Śruba patrzą na siebie.');
  });

  it('turns the genitive after a noun into "twój" when the noun shows how it must agree (17.12.2026: "Głowa Śruby drży", "Wokół Śruby robi się cicho")', () => {
    expect(addressHero('Zegar na nadgarstku Śruby pokazuje 20:29.', sruba)).toBe('Zegar na twoim nadgarstku pokazuje 20:29.');
    expect(addressHero('Głowa Śruby drży, a na czole pojawia się czerwony ślad.', sruba)).toBe('Twoja głowa drży, a na czole pojawia się czerwony ślad.');
    expect(addressHero('Wokół Śruby robi się nagle cicho.', sruba)).toBe('Wokół ciebie robi się nagle cicho.');
    expect(addressHero('Metalowe nogi Śruby blokują się w belkach.', sruba)).toBe('Twoje metalowe nogi blokują się w belkach.');
    expect(addressHero('Robotnik drga, gdy słyszy propozycję Śruby.', sruba)).toBe('Robotnik drga, gdy słyszy twoją propozycję.');
    expect(addressHero('Postać obserwuje każdy ruch Śruby.', sruba)).toBe('Postać obserwuje każdy twój ruch.');
    expect(addressHero('Jovan uderza w blat, aż filiżanka Śruby drży.', sruba)).toBe('Jovan uderza w blat, aż twoja filiżanka drży.');
    expect(addressHero('Barman sięga do plecaka Śruby.', sruba)).toBe('Barman sięga do twojego plecaka.');
    expect(addressHero('Wyjmuje chip z kieszeni Śruby.', sruba)).toBe('Wyjmuje chip z twojej kieszeni.');
  });

  it('keeps the genitive where the agreement is not plain', () => {
    expect(addressHero('Strażnik przykłada tablet do klatki piersiowej Śruby.', sruba)).toBe('Strażnik przykłada tablet do klatki piersiowej Śruby.');
    expect(addressHero('Kładzie dłoń na plecy Śruby.', sruba)).toBe('Kładzie dłoń na plecy Śruby.');
    expect(addressHero('Barman rzuca szmatę w stronę Śruby.', sruba)).toBe('Barman rzuca szmatę w twoją stronę.');
    expect(addressHero('Gwidon wstaje. Karczmarz patrzy na Gwidona.', { name: 'Gwidon', forms: { gen: 'Gwidona', dat: 'Gwidonowi', acc: 'Gwidona', ins: 'Gwidonem', loc: 'Gwidonie', voc: 'Gwidonie' } })).toBe('Wstajesz. Karczmarz patrzy na ciebie.');
  });

  it('leaves what it cannot turn safely', () => {
    // A name that is also a word: "Śruby" opening a sentence may be screws.
    expect(addressHero('Śruby leżą rozsypane na stole.', sruba)).toBe('Śruby leżą rozsypane na stole.');
    // Two people doing it together, a comma, a phrase before the verb, a name inside the sentence.
    expect(addressHero('Śruba i Maya idą dalej.', sruba)).toBe('Śruba i Maya idą dalej.');
    expect(addressHero('Śruba, czując chłód, cofa się.', sruba)).toBe('Śruba, czując chłód, cofa się.');
    expect(addressHero('Śruba z idealną precyzją kładzie dłoń przy uchu.', sruba)).toBe('Śruba z idealną precyzją kładzie dłoń przy uchu.');
    // Not the hero.
    expect(addressHero('Maya sięga do torby.', sruba)).toBe('Maya sięga do torby.');
    // A hero without declined forms keeps the other cases.
    expect(addressHero('Barman patrzy na Śrubę.', { name: 'Śruba' })).toBe('Barman patrzy na Śrubę.');
  });

  it('does not turn a word after the name that is no verb', () => {
    expect(addressHero('Śruba przy barze wygląda na zmęczonego.', sruba)).toBe('Śruba przy barze wygląda na zmęczonego.');
    expect(addressHero('Śruba cały drży.', sruba)).toBe('Śruba cały drży.');
  });

  it('turns a hero who acts inside a relative clause (17.12.2026: "autoryzacji, której Śruba nie posiada")', () => {
    expect(addressHero('Żadne polecenie nie daje pieniędzy bez autoryzacji, której Śruba nie posiada.', sruba)).toBe('Żadne polecenie nie daje pieniędzy bez autoryzacji, której nie posiadasz.');
    expect(addressHero('Kobieta, którą Śruba zna, macha ręką.', sruba)).toBe('Kobieta, którą znasz, macha ręką.');
  });
});
