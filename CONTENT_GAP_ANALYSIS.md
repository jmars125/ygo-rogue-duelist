# Content gap analysis

| Area | Current constraint | Required evidence for expansion |
| --- | --- | --- |
| Release coverage | May 2005 campaign cutoff with individual exceptions. Engine rows lack dates. | A dated regional ledger reconciled with independent sources. Unknown dates and aliases need explicit treatment. |
| Historical products | Existing campaign boosters include curated and merged pools. | Region-specific printings and rarity records, purchase/reward eligibility, and playable odds. Unmatched TCG API products require checklist verification. |
| Summoning | The game now routes MR1–5 through the shared engine. The modern field and compatibility adapter cover the tested Synchro, Xyz, Pendulum, Link and chain behaviors. | Modern script-by-script conformance and edge-case replay coverage. |
| Historical rules | Generations progresses by Master Rule, and Open Rules starts under MR5. A few card scripts and descriptions have local pre-errata handling. | Effective-date format definitions, an enforced historical banlist, and rules and errata fixtures for supported eras. |
| Roster and decks | 36 playable Classic identities and 17 additional unlockable original specialists. | Additional characters and verified deck lineups across more eras. |
| Campaign modes | Generations and Open Rules isolate their new pack schedules from Classic. | Date and region across the entire historical run, plus additional worlds and special modes. |
| Modern relics and balance | Some existing relics depend on specific Classic cards, five zones, or legacy deck sizes. | Format-aware eligibility, tested duel effects, simulator results, and playable complete runs against tuned opponents. |
| Frontend and platform | The shared Collection filters by year and the modern duel board has live and replay layouts. Local catalogs still have limited dates. | A lazy catalog for a full multi-era install and Android device verification. |
| Rush Duel | Rush data exists separately from Standard. | Separate rules, pool, deck validator, UI, AI, and tests before enabling a mode. |

The December 31, 2026 cutoff extends beyond the December 6 observation date for this audit. The online API request failed at DNS from this checkout. The tool accepts cached source inputs, and the baseline report covers the bundled engine and active Classic catalog.

The current changes repair a separate data transfer issue. The web wrapper now supplies the right Pendulum scale and Link marker bits to the correct WASM fields. The browser engine also normalizes Link cards from the existing export that stored those bits in DEF.
