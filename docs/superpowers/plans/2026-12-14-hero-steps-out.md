# Wyprowadzenie bohatera z opowieści - plan wdrożenia

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Stół może wyprowadzić bohatera z trwającej opowieści i przywrócić go, bez kasowania postaci.

**Architecture:** Flaga `away` na `seats`; `inStory()` zwraca false dla wyprowadzonych, więc tura, walka i prompty, które już filtrują przez `inStory`, pomijają bohatera. Endpoint w `CampaignsController`, okno ustawień na TV, ekran odpoczynku na telefonie.

**Tech Stack:** NestJS + TypeORM (Postgres), Nuxt 4 + Vue, pakiet `@mythkeeper/engine` (typy protokołu).

**Spec:** `docs/superpowers/specs/2026-12-14-hero-steps-out-design.md`

## Global Constraints

- Teksty UI po polsku; bez długich myślników; bez natywnych dialogów przeglądarki (potwierdzenie przez `useConfirm()`).
- Migracja generatorem: `pnpm migration:generate src/migrations/SeatAway` w `apps/api`.
- Uruchamiać tylko testy zadania: `npx jest test/game-flow.spec.ts` w `apps/api`, typecheck API i weba.
- Po zmianie `packages/engine` przebudować: `pnpm --filter @mythkeeper/engine build`.

## Review Focus

- Wyprowadzenie ostatniego obecnego bohatera: odmowa 409 „Ktoś musi zostać w opowieści.”.
- Wyprowadzenie w trakcie tury MG (`state.busy`): odmowa 409, żeby tura nie liczyła bohatera w połowie.
- Telefon wyprowadzonego gracza wysyła mowę: odmowa 409 (albo `ignored` przy hands-free), bez tury.
- Walka: runda nie czeka na wyprowadzonego (lista `standing` przez `inStory`).
- Powrót: bohater dogania doświadczenie drużyny (`progress.catchUp`), dostaje wpis w dzienniku.

---

### Task 1: API: flaga, filtr i endpoint

**Files:**
- Modify: `apps/api/src/entities/seat.entity.ts` (kolumna `away boolean default false`)
- Create: `apps/api/src/migrations/<ts>-SeatAway.ts` (generator)
- Modify: `apps/api/src/game/session.service.ts` (`inStory`, `SeatView.away`)
- Modify: `apps/api/src/game/mechanics.service.ts:93,465` (pomocnik i odpoczynek tylko obecni), `apps/api/src/game/progress.service.ts:75` (XP tylko obecni)
- Modify: `apps/api/src/game/campaigns.service.ts` (`stepOut`, odmowa w `sayNow`), `apps/api/src/game/campaigns.controller.ts`
- Modify: `packages/engine/src/api.ts` (`SeatView.away: boolean`)
- Test: `apps/api/test/game-flow.spec.ts`

**Interfaces:**
- Produces: `PUT /api/campaigns/:id/seats/:n/away` body `{ away: boolean }` → 204; `SeatView.away: boolean`; `CampaignsService.stepOut(id: string, seatNo: SeatNo, away: boolean): Promise<void>`.

- [ ] **Step 1: Test** `it('lets a hero step out of the story and come back')` w game-flow (po teście „lists campaigns with heroes”): PUT away=true dla miejsca 2 → 204; `state().seats[1].away === true`; kontekst MG (`session.context`) ma tylko bohatera 1; dziennik zawiera „Wenda odłącza się od drużyny.”; `say(2, …)` → 409; PUT away=true dla miejsca 1 → 409; PUT away=false dla 2 → 204, dziennik „Wenda wraca do drużyny.”, `away === false`.
- [ ] **Step 2:** Uruchomić, ma paść (404 na endpoint).
- [ ] **Step 3:** Implementacja. `stepOut` przez `session.enqueue` (kolejka stołu, więc nie w środku tury), sprawdza fazę `playing`, gotowego bohatera, ostatniego obecnego; zapisuje `away`, wpis dziennika `kind: 'note'`, `seat: 'all'`, emituje `journal.added`; przy powrocie `progress.catchUp`; `session.broadcast`.
- [ ] **Step 4:** Migracja generatorem; `npx jest test/game-flow.spec.ts` zielone; `npx tsc --noEmit -p tsconfig.json` czyste.

### Task 2: Web: ustawienia na TV i ekran odpoczynku na telefonie

**Files:**
- Create: `apps/web/app/components/table/Settings.vue` (`<TableSettings>`)
- Modify: `apps/web/app/pages/table/[id].vue` (przycisk `Settings` z lucide w pasku, otwiera okno)
- Modify: `apps/web/app/components/table/Scene.vue`, `Bond.vue`, `Finale.vue` (bohaterowie bez `away`)
- Modify: `apps/web/app/pages/play/[id]/[seat].vue` (gdy `seat.away`: ekran „Twój bohater odpoczywa poza opowieścią”, bez przycisku mówienia)

**Interfaces:**
- Consumes: `SeatView.away`, endpoint z Task 1.

- [ ] **Step 1:** Okno: lista miejsc z bohaterem; przycisk „Wyprowadź z opowieści” (potwierdzenie `useConfirm()`: „<imię> odłączy się od drużyny. MG przestanie go prowadzić, a postać poczeka na powrót.”) albo „Przywróć”; błędy przez toast.
- [ ] **Step 2:** `npx nuxt typecheck` w `apps/web` czysty.
