# Current state audit

Baseline for Generations is Rogue Duelist v0.2.53, commit `57090a06`.

| Area | Status | Evidence |
| --- | --- | --- |
| Shared client | Integrated | The static JavaScript client in `android/web` runs Python campaign code in Pyodide. Android hosts the client in a WebView. The web release is a PWA. |
| Rules engine | Validated for representative Classic duels | The repository bundles `ocgcore-wasm` 0.1.2. Runtime probes returned core version 11.0 and Lua 5.3. The upstream core commit could not be established. `engine.js` chooses MR1 or MR2 for current game calls. |
| Modern rule flags | Engine only | The underlying engine accepts MR3–MR5 and applies the revised first-turn draw behavior. Wrapper and board work is needed for modern fields and summon prompts. |
| Runtime campaign cards | Integrated | `campaign_expansion.install` loads 2,136 base definitions and 7 custom cards. The older `data/cards.json` is excluded from client bundles. `content-era.json` describes the May 29, 2005 cutoff with selected exceptions. |
| Engine card assets | Data present | `cards.cdb` has 13,729 total rows. 13,728 have TCG/OCG applicability flags, including tokens and alternate IDs. The full development web table has 14,764 rows across categories. These are engine entries, with no independent release dates in the CDB. |
| Pack system | Integrated | 86 loaded pack definitions, including 41 custom, 24 JP, 17 EN, and 4 game packs. Legacy merge aliases resolve through `PACK_BY_ID`. |
| Roster | Integrated with partial playability | 151 registered identities and 36 playable identities. 36 alternate definitions. Numeric character IDs are persisted. |
| Opponents | Integrated | 209 YDK source files. `campaign_catalog.watch_catalog()` exposes 135 CPU entries and 254 per-duelist distinct deck configurations. These figures are different from the number of source files. |
| Duel AI | Validated for representative Classic duels | Engine legal actions feed `smart_policy.js`, `deck_policy.js`, and `cpu-card-plans.js`. Existing simulation tools can seed engine-backed CPU matchups. Modern archetype and summoning strategies are unverified. |
| Campaign | Integrated | Nine duels per loop, routes, shops, and bosses, with repeat loops in `endless.py`. No generation-specific worlds or date-selected standard runs are wired. |
| Relics and progression | Integrated | 337 artifact definitions, 23 curse definitions, per-character unlocks and variants, and an existing collection. Historical and modern regional formats have no progression tracks. |
| Saves | Integrated | `storage.py` supports checksummed envelopes and legacy data. `campaign_expansion.load_run` resolves card IDs against the current catalog before resume. |
| Packaging and performance | Partially measured | Packaging prunes engine data and Lua to reachable content. Recent client metadata is assembled eagerly. Collection results paginate. Android packaging and mobile performance with an expanded catalog are unverified. |

## Code and data reviewed

Campaign entry points were traced through `android/mobile_backend.py`, `campaign.py`, `campaign_expansion.py`, `content.py`, `deck_files.py`, `campaign_catalog.py`, `character_variants.py`, `unlocks.py`, `storage.py`, and pack, shop, reward, boss, and relic modules. The engine and view were traced through `engine.js`, `duel.js`, `edopro-adapter.js`, `mobile.js`, and the CPU and replay files. Build entry points are `tools/build_android.py`, `tools/build_pwa.py`, and `tools/package_assets.py`. This audit inventories the repository and traces active code paths. It does not certify every tool, asset, Lua script, or deck among the 29,478 tracked files.

## Source provenance

The project uses CC0 for its own source and data. Its README and runtime notices identify the wrapper as MIT, the engine as AGPL-3.0, and other assets as separate works. YGOPRODeck documents region dates and TCG set metadata. Project Ignis publishes independent CDB, Lua, and list repositories. Their revisions need to be recorded separately. The Konami card database and effective-date banlists provide an authoritative reference for cross-checking regional records.

- [Project licenses and bundled components](README.md#license)
- [YGOPRODeck v7 API guide](https://ygoprodeck.com/api-guide/)
- [Project Ignis upstream repositories](https://github.com/ProjectIgnis)
- [Konami card database](https://www.db.yugioh-card.com/yugiohdb/)
