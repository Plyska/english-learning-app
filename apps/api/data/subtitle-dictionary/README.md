# English–Ukrainian subtitle dictionary

`en-uk.json` is derived from the English–Ukrainian StarDict dictionary by
[koreader-dicts](https://github.com/DanielGregorini/koreader-dicts), built from
English Wiktionary via kaikki.org and Princeton WordNet. The data is provided
under CC BY-SA 4.0. See `ATTRIBUTION.txt`, `LICENSE.txt` and
`WORDNET-LICENSE.txt` for the upstream credits and licences. Wiktionary entry histories are available at
`https://en.wiktionary.org/wiki/<headword>`.

Source archive: https://github.com/DanielGregorini/koreader-dicts/releases/download/v1.3.0/en-uk.zip

Source dictionary date: 2026-09-21. Source archive SHA-256:
`2e5dfd0b86e5d9a8dd3d5f6eff932285829a5d3ef8d2cc6e8c6558d7e06583e3`.

The conversion retains English single-word headwords, Ukrainian translations and
inflected-form references. It removes stress marks, pronunciations, formatting,
definitions and non-Ukrainian translation strings. Rebuild from the archive:

```sh
python3 apps/api/scripts/build-subtitle-dictionary.py en-uk.zip apps/api/data/subtitle-dictionary/en-uk.json
```
