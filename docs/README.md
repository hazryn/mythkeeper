# Dokumentacja projektowa Mythkeeper

> **Uwaga:** to dokumenty projektowe pisane w trakcie planowania i budowy gry. Część z nich opisuje plany, które kod później zmienił (np. porty, nazwy modułów, wybór modeli, zakres V1). Źródłem prawdy jest kod oraz główny [README](../README.md) w katalogu głównym repozytorium.

Spis dokumentów:

* [01-wizja.md](01-wizja.md) - wizja produktu, zasady projektu, log decyzji i zakres V1.
* [02-architektura.md](02-architektura.md) - trzy warstwy (AI, silnik, stan kampanii), przepływ akcji gracza, pamięć, model danych i wdrożenie.
* [03-specyfikacja-techniczna.md](03-specyfikacja-techniczna.md) - Technical Blueprint 1.0: stack, struktura repo, tabele, REST API, zdarzenia Socket.IO i usługa głosu.
* [04-mistrz-gry-ai.md](04-mistrz-gry-ai.md) - jak Mistrz Gry rozmawia z modelem: wywołania, formaty wyjścia, budowa kontekstu i odporność na błędy.
* [05-ux-stol-i-telefon.md](05-ux-stol-i-telefon.md) - projekt interfejsu: wspólny ekran (TV) i telefon gracza jako karta postaci.
* [06-kampanie-jako-pakiety.md](06-kampanie-jako-pakiety.md) - silnik niezależny od treści: ruleset, świat i kampania jako pakiety plików.
* [07-zasady-d20.md](07-zasady-d20.md) - własny, prosty system d20: cechy, testy, walka, magia, archetypy i ludy.
* [08-ton-narracji.md](08-ton-narracji.md) - groza i czarny humor: rytm sceny, techniki, sesja zero i fragment promptu MG.
* [09-stack-ai.md](09-stack-ai.md) - dobór modeli lokalnych pod RTX 2080 Ti, budżet VRAM i docelowe opóźnienia.
* [10-audio.md](10-audio.md) - nasłuch graczy, głosy narratora i NPC oraz Audio Director (muzyka, ambient, SFX).
* [11-mowienie-bez-przycisku.md](11-mowienie-bez-przycisku.md) - tryb hands-free na telefonie: wykrywanie zdań, filtrowanie echa, przesłuchu i fantomów rozpoznawania mowy.
* [12-kandydaci-hugging-face.md](12-kandydaci-hugging-face.md) - modele i datasety z Hugging Face do sprawdzenia, ze statusem i wynikami testów.
