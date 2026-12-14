# Content licence

Everything in `content/` (the Eryndor world, its lore, bestiary and campaigns, the d20 Mythkeeper ruleset, the art, music and sound) is licensed under the Creative Commons Attribution-NonCommercial-ShareAlike 4.0 International licence (CC BY-NC-SA 4.0): https://creativecommons.org/licenses/by-nc-sa/4.0/

In short: you may share and adapt it for non-commercial use, as long as you credit Mythkeeper and release your adaptation under the same licence. The full legal text is at https://creativecommons.org/licenses/by-nc-sa/4.0/legalcode

The code in the rest of the repository is under the GNU AGPL 3.0, see `LICENSE` in the repository root.

## Where the assets come from

- Images (portraits, wiki and scene art): generated with image models, mostly Z-Image Turbo in a local ComfyUI. The great map was painted with Google's Nano Banana 3 (`world.yaml` says so next to it).
- Music and the musical sound effects: written in Strudel (`*.strudel.js` next to each file) and rendered offline.
- Ambience loops and the other sound effects: procedural synthesis in `generate_ambience.py` and the `amb-*.py` scripts, partly built from takes generated with Stable Audio 3 Small (Stability AI Community License, which leaves the outputs to their author), see `sa3_generate.py`.
