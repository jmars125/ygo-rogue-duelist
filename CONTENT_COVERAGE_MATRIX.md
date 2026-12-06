# Content coverage matrix

Counts are distinct passcodes in the bundled CDB with TCG or OCG flags. Mechanics can overlap. These counts include alternate IDs and are therefore unsuitable as a count of unique, released physical cards.

| Mechanic | CDB rows | Web development rows | Classic base catalog | Current coverage |
| --- | ---: | ---: | ---: | --- |
| Fusion | 528 | 528 | 77 | Integrated Classic |
| Ritual | 217 | 217 | 42 | Integrated Classic |
| Synchro | 480 | 480 | 0 | Engine data present |
| Xyz | 556 | 556 | 0 | Engine data present |
| Pendulum | 360 | 360 | 0 | Engine data present |
| Link | 440 | 440 | 0 | Engine data present |
| Token | 223 | 223 | 0 | Tokens have separate runtime definitions and representative Classic tests. |

The baseline finds 12,603 rows with direct card scripts, 938 normal-monster rows without a direct script, and 187 rows to investigate for missing direct scripts. A policy exception, alias, or engine-provided behavior can account for some of the latter. The report does not prove script behavior or gameplay validity.

| Content area | Measured baseline | Generations coverage |
| --- | --- | --- |
| Dated regional card releases | Classic base data spans 1999–2024 with individual later exceptions and 17 undated rows. | Regional ledger awaits a successful dated source import. |
| Historical and curated booster products | 86 active Classic packs, including curated and merged pools. | External product adapter implemented. External coverage unmeasured. |
| Playable duelists and variants | 36 Classic duelists, with 36 alternate definitions. | Cross-generation roster pending. |
| Opponent decks | 254 distinct configurations in the CPU catalog across 135 entries. | Modern deck evidence pending. |
| Archetype metadata | 49 curated archetype records. | Modern archetype support pending. |
| Campaign | Existing Classic acts plus Endless and existing special modes. | New generation worlds and run formats pending. |
