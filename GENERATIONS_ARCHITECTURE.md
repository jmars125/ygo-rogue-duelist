# Generations architecture

The campaign currently reads its own card and pack catalogs. The web client runs the same Python campaign in Pyodide on both supported platforms. The EDOPro WASM wrapper owns duel legality. Generations extends those boundaries.

| Layer | Contract |
| --- | --- |
| Source snapshots | Retain independent source IDs, dates, regions, and hashes. A physical set code or alternate artwork does not become a duel card ID. |
| Normalized catalog | Index by canonical card ID and product ID. Record availability by region and distinguish dates beyond the observation date. |
| Compatibility | Compare the catalog with both the source CDB and the actual web engine tables and scripts. Reserve gameplay validation for executed duels. |
| Curated gameplay | Keep starting decks, pack odds, encounters, and relics in the existing campaign definitions. A metadata import must never promote content into a run. |
| Format and saves | Existing numeric character IDs remain stable. Generations runs store their content revision, rules schedule, and pack unlock schedule. Saves without a format use the original campaign rules. New identities and pack IDs are append-only. Historical regional formats will also need a verified cutoff and banlist revision. |
| Platform | Share the same rules and catalog interfaces on web and Android. Keep raw imports out of the app bundle. Load player-facing indexes only as needed. |

## Compatibility evidence

A record can have a CDB entry, a web engine row, and a script before any UI or CPU validation. Those are independent checks. Modern mechanics require evidence for engine initialization, human prompts and board rendering, CPU action selection, and a campaign run that reaches and rewards that mechanic. Use the original ruleset and pool as regression fixtures.

## Integrating a format

Make the selected format constrain starter decks, encounter decks, pack slots, shops, reward generators, and deck editing through a common eligibility check. Resolve the format once per run. Keep an explicit ruleset description wherever current scripts approximate historical behavior. Rush Duel uses a separate card and rules namespace.
