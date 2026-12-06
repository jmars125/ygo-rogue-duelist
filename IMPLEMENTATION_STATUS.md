# Generations catalog and recovery

The production catalog includes the original December 6, 2026 snapshot, the verified recovery, and separate Speed Duel and Rush Duel pools. The three authored OCG product entries use recovered membership from the October and November releases and the Original Artwork Collection. Immortal Phoenix contains 80 recovered members. Beyond the Brave contains all 100 listed cards.

| Catalog | IDs | Distinct displayed names | Engine IDs |
| --- | ---: | ---: | ---: |
| Standard campaign | 14,445 | 14,411 | 14,440 |
| Custom-only | 12 | 12 | 12 |
| Rush Duel | 3,662 | 3,254 | 3,662 |
| Speed Duel Skills | 124 | 124 | 123 |

The packages contain 18,243 distinct catalog IDs and 18,237 distinct engine IDs across the four pools. The 630 pack IDs include 86 base entries and 544 Generations entries. The Generations catalog includes 22 Speed Duel product pools, ten Japanese Rush Duel boosters with 657 verified numbered card entries, and one Rush starter pool. The ten Rush boosters span April 2020 through November 2026. They use the printed membership and five-card pulls with the campaign's usual starter and rarity distribution. Shared physical releases may appear through curated recipes as well as dated product pools.

| Area | Implemented and checked | Remaining coverage |
| --- | --- | --- |
| Catalog | The full catalog is a reproducible production input under `data/generations-standard.json.gz`. All 335 original entries have a row in `data/generations-recovered.json`. The 186 verified entries went through their original probe or supported canonical records. A further 21 Immortal Phoenix entries match Konami print numbers, three use established canonical passcodes, and one Skill has an authored, tested effect. | The source ID `149694341` represents an unrevealed card. Individual effect-resolution coverage remains incomplete for the full catalog. |
| Run formats | Classic, Evolution, Unlimited, Historical, Generation, Legacy, World Championship, Chaos, Draft, Sealed, Endless, Daily, Weekly, Speed Duel, Custom Rules and Rush Duel use the shared campaign flow. Speed and Rush build format-specific themed opponents. All 16 formats completed a saved and resumed AI-versus-AI duel. | More format-specific AI strategies and complete regional product coverage remain open. |
| Historical rules | Regional TCG and OCG year cutoffs, MR1–5, date-filtered products and decks, official Worlds 2023–2026 restrictions, Edison, REDU, HAT, April 2005 GOAT and October 2026 OCG. The GOAT core uses 191 period card scripts with stable collection IDs. | Earlier championship years use labeled year-end rules. Additional historical lists, period errata and tournament deck lists still need coverage. |
| Campaign | 17 original specialists with unlocks, routes, shops, rewards, save and resume, and mechanic mastery. Championship enforces a 40-card Main Deck minimum. | Separate era worlds, broader authored opponent decks and bespoke per-era relics remain incomplete. |
| Verification | WASM checks passed for all 14,445 Standard rows, all 207 recovered Standard and Custom rows, 124 Skill rows, 191 GOAT variants, and 3,662 Rush rows. Tests resolve GOAT Rescue Cat, Speed Duel Skill modifiers and Crystallization, verify Rush Normal Summons and five-card purchases with durable ownership, cover modern summons and replay, and complete all nine Evolution duels. The Evolution fixture uses seed 177. An additional 17 specialist matchups and six Glorious Victors matchups finished with the live engine. | Individual effect resolution remains unverified for much of the catalog. |
| Local packages | Chromium checked the title version label against `VERSION` and reached a live Speed Duel from the web package and a Rush Duel from the Android APK's bundled web assets. The packages share byte-identical catalog and engine data. APK signature and alignment passed. | ADB did not start, so physical-device validation remains pending. |

All 544 Generations pack entries now have bundled covers. Fifteen use an existing product cover and 529 use a labeled illustrated campaign cover. The supplied Project Ignis cache added 157 card scans by printing ID. Cards without a matching scan continue to show a reference tile. The December 6 snapshot audit and recovery results include the source evidence for each held ID.

## Files changed during this recovery

- Catalog inputs and Lua include `data/generation-banlists.json`, `data/generations-standard.json.gz`, `data/generations-glorious-victors.json.gz`, `data/generations-recovered.json`, `data/generations-rush.json`, `data/generations-rush-products.json`, `data/generations-goat.json`, `data/duel-scripts/c300302038.lua`.
- Campaign and transport include `generations.py`, `campaign.py`, `campaign_expansion.py`, `approved_relics.py`, `storage.py`, `android/mobile_backend.py`.
- Engine, client and replay include `android/web/engine.js`, `android/web/mobile.js`, `android/web/card-search.js`, `android/web/deck-minimum.js`, `android/web/modern-field.js`, `android/web/run-modes.js`, `android/web/duel-replay-viewer.js`, `multiplayer/replays/worker.mjs`.
- Import and packaging include `tools/import_recovered_catalog.py`, `tools/import_rush_catalog.py`, `tools/import_goat_errata.py`, `tools/stage_edopro_catalog.py`, `tools/build_android.py`, `tools/mobile_bundle.py`.
- Tests include `tools/test_recovered_duels.mjs`, `tools/test_generations_campaign.py`, `tools/test_generations_browser.cjs`, `tools/test_generations_playthrough.mjs`.
- Documentation includes `CONTENT_AUTHORING.md` and `IMPLEMENTATION_STATUS.md`.
## Recovery worktree file inventory

- `.gitignore`
- `CONTENT_AUTHORING.md`
- `CONTENT_COVERAGE_MATRIX.md`
- `CONTENT_GAP_ANALYSIS.md`
- `CURRENT_STATE_AUDIT.md`
- `GENERATIONS_ARCHITECTURE.md`
- `IMPLEMENTATION_ROADMAP.md`
- `IMPLEMENTATION_STATUS.md`
- `android/mobile_backend.py`
- `android/test_generations_board.mjs`
- `android/test_generations_card_data.mjs`
- `android/test_master_rules.mjs`
- `android/web/card-inspection.js`
- `android/web/card-search.js`
- `android/web/catalog-tiles.js`
- `android/web/character-settings.js`
- `android/web/cpu-viewer.js`
- `android/web/deck-minimum.js`
- `android/web/duel-replay-viewer.js`
- `android/web/duel.js`
- `android/web/encounter-reveal.js`
- `android/web/engine.js`
- `android/web/localized-cards.js`
- `android/web/mobile.css`
- `android/web/mobile.js`
- `android/web/modern-chain-info.js`
- `android/web/modern-cpu.js`
- `android/web/modern-field.js`
- `android/web/pack-opening.js`
- `android/web/run-modes.js`
- `android/web/scripts.zip`
- `android/web/startup-assets.js`
- `android/web/vendor/package/dist/index.js`
- `approved_relics.py`
- `boss_preview.py`
- `campaign.py`
- `campaign_catalog.py`
- `campaign_expansion.py`
- `content.py`
- `data/duel-scripts/c300302038.lua`
- `data/generation-banlists.json`
- `data/generations-glorious-victors.json.gz`
- `data/generations-goat.json`
- `data/generations-recovered.json`
- `data/generations-rush-products.json`
- `data/generations-rush.json`
- `data/generations-standard.json.gz`
- `data/generations.json`
- `data/sources/tcg-booster-releases-2025-2026.json`
- `generation_banlists.py`
- `generations.py`
- `multiplayer/replays/batch.test.mjs`
- `multiplayer/replays/worker.mjs`
- `storage.py`
- `tools/build_android.py`
- `tools/edopro_release_recovery.py`
- `tools/generations_art.py`
- `tools/generations_content.py`
- `tools/import_goat_errata.py`
- `tools/import_recovered_catalog.py`
- `tools/import_rush_catalog.py`
- `tools/mobile_bundle.py`
- `tools/package_assets.py`
- `tools/pwa/bundle-boot.js`
- `tools/stage_edopro_catalog.py`
- `tools/test_edopro_catalog.mjs`
- `tools/test_edopro_debug.mjs`
- `tools/test_edopro_release_recovery.py`
- `tools/test_generation_banlists.py`
- `tools/test_generations_browser.cjs`
- `tools/test_generations_campaign.py`
- `tools/test_generations_content.py`
- `tools/test_generations_matchups.mjs`
- `tools/test_generations_playthrough.mjs`
- `tools/test_recovered_duels.mjs`
- `tools/test_stage_edopro_catalog.py`
- `tools/tests/test_cancelled_special_summon.mjs`
- `validate_recovered_catalog.py`
- `verified_wasm_probe.json`
