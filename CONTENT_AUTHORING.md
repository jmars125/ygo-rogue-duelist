# Generations content authoring

Run commands from the repository root with Python 3.11 or later. The pipeline stores local snapshots in `temp/generations` by default. Use `--cache PATH` before the command to choose a different snapshot directory.

## Capture data

```powershell
python -B tools/generations_content.py fetch-ygoprodeck --output temp/generations/ygoprodeck.json
python -B tools/generations_content.py prepare-ygoprodeck --cards temp/cardinfo.json --products temp/cardsets.json --output temp/generations/ygoprodeck.json
```

Use either command. The first makes two upstream requests on an empty cache. Pass `--refresh` to replace the factual cache once upstream data changes. The offline option reads saved `cardinfo.php?misc=yes` and `cardsets.php` responses. It emits card IDs, dates, factual stats, product references, and printing rarities. It uses set name and set code together and records unmatchable products. Check partial and unmatched TCG products against verified checklists. The endpoint gives TCG product dates. Use an independent regional source for OCG product dates and memberships.

### Use repository evidence offline

```powershell
python -B tools/generations_content.py prepare-bundled --output temp/generations/bundled.json
python -B tools/generations_content.py sync --year 2026 --source temp/generations/bundled.json
```

The repository source covers card facts from the bundled standard-flagged CDB and dated printing observations from existing regional Classic pack pools and their original edition archive. It includes CDB numeric stats and flags for modern cards. `regional_printed_by` gives a date by which the card was available in that region, and the coverage report counts it separately from verified first-release dates. `classic_recorded_date` preserves the original regionless date as context. CDB region flags express engine applicability. Game-only packs, undated collections, and curated starter support are excluded from printing evidence.

Pass `--source temp/generations/bundled.json --source temp/generations/ygoprodeck.json` together to combine engine facts, observed printings, and verified release dates. A source conflict includes the card ID, region where applicable, and input filenames.

### Track new products

Add `--source data/sources/tcg-booster-releases-2025-2026.json` to include the North American booster dates published by Konami. The coverage report shows the applicable references by year and marks each `reference-only` or `catalog-match`. A match associates a release reference with a dated product record from another source. Campaign use still requires reviewed card membership and working engine rows. The linked official Neuron checklist for Glorious Victors currently lists 60 cards. Its web representation does not provide a standalone passcode manifest, and the bundled database lacks the named Zenet cards seen on that list. [Konami booster directory](https://www.yugioh-card.com/en/products/booster-pack/) · [Glorious Victors checklist](https://www.db.yugioh-card.com/yugiohdb/card_search.action?ope=1&pid=2000001729000&request_locale=en&rp=99999&sess=1)

Rarity Collection V uses Konami’s North American retail launch date of April 17, 2026, with an Official Tournament Store launch on April 15. The product page gives a set size of 152. Neuron’s checklist separately labels April 10 and lists 150 cards. The reference retains both records as evidence of the 2026 reprint. [Rarity Collection V launch](https://www.yugioh-card.com/en/products/ra05/) · [Rarity Collection 5 checklist](https://www.db.yugioh-card.com/yugiohdb/card_search.action?ope=1&pid=2000001606000&request_locale=en&rp=99999)

## Import and compare

```powershell
python -B tools/generations_content.py sync --through 2026-12-31 --observed 2026-12-06 --source temp/generations/ygoprodeck.json --dry-run
python -B tools/generations_content.py sync --year 2026 --observed 2026-12-06 --source temp/generations/ygoprodeck.json
python -B tools/generations_content.py validate
python -B tools/generations_content.py coverage-report
python -B tools/generations_content.py compatibility-report
python -B tools/generations_content.py diff BEFORE_REVISION AFTER_REVISION
python -B tools/generations_content.py rollback PRIOR_REVISION
```

`--year` sets the cumulative cutoff to December 31 of that year. The effective cutoff is the earlier of the requested date and source observation date. Supply every applicable source on each sync, including unchanged deck or banlist files. Updating a source creates another immutable snapshot and advances one local pointer. `diff` compares the selected snapshots and rollback selects a verified revision. Dry runs perform no writes. Older snapshots remain usable offline.

`coverage-report --baseline` gives aggregate engine and Classic counts with no external input. `compatibility-report --baseline` also accounts for each passcode in the bundled standard CDB. JSON on stdout can be redirected to a local report file.

## Source schema

A source is a schema-1 JSON object with any of the arrays below. Include accurate provenance in the source object, such as URL, revision, and date captured.

| Array | Required row fields | Optional fields |
| --- | --- | --- |
| `cards` | Numeric `id`, `format`, `releases` mapping `TCG` or `OCG` to ISO dates | Factual stats, archetype, identifiers, `regional_printed_by` date map |
| `products` | Stable string `id`, `region`, ISO `date`, unique numeric `cards` list | Name and `printings` entries with `card`, `code`, `rarity` |
| `product_references` | Stable string `id`, `region`, ISO `date`, `name`, `market`, HTTPS `source` from row or file | HTTPS `checklist`, `listed_cards` |
| `decks` | Stable string `id`, `region`, ISO `date`, numeric `main` deck | `extra`, `side`, `banlist` ID, and historical provenance |
| `banlists` | Stable string `id`, `region`, ISO effective `date`, `limits` mapping decimal card ID strings to 0–3 | Name and effective-list provenance |

The supported card format values are `standard`, `rush`, `unofficial`, `custom`, and `token`. Use an empty `releases` mapping when the date is unknown. Contradictory rows for the same ID cause the import to fail with the source names. Resolve the date or identity conflict in the source inputs before publishing the snapshot.

`prepare-deck FILE --id ID --region TCG --date YYYY-MM-DD --output FILE` converts an existing YDK. Add `--banlist ID` to bind a deck to a list. `prepare-banlist` takes the same arguments and accepts one ID-and-limit blacklist from a Project Ignis-style file. These commands create source fragments for the next sync. Standard deck validation enforces 40–60 Main Deck cards, up to 15 cards in each of the Extra and Side Decks, and copy limits across all zones. Classic roguelike decks can legitimately use different constraints.

## Promote content into a game mode

Use the compatibility report to investigate WebAssembly database rows, mismatched types, and direct script availability. Script presence and a valid deck structure are entry criteria for live tests. Tie curated pools and decks to an explicit format, test representative seeded duels, run the complete campaign with that format, and check save/resume. Snapshot preparation is an authoring step. The current Classic campaign reads its existing authored catalogs.

## Stage Project Ignis archives

After syncing a dated catalog to `temp/generations/live-catalog`, place the untouched BabelCDB and CardScripts ZIPs in `temp/generations/incoming`. The staging tool reads the standard base CDB and released regional supplements, and keeps prereleases and alternate game formats out of the staging pool. It compares passcodes and preserves the installed engine data for cards with existing standard support.

```powershell
$incoming = 'temp/generations/incoming'
$stage = 'temp/generations/edopro-staging'
$sourceFlags = @('--database', "$incoming/BabelCDB-master.zip", '--scripts', "$incoming/CardScripts-master.zip", '--catalog', 'temp/generations/live-catalog', '--output', $stage)
if (Test-Path "$incoming/card_recovery/recovery_sources") {
    $sourceFlags += @('--recovery-sources', "$incoming/card_recovery/recovery_sources")
}
python -B tools/stage_edopro_catalog.py @sourceFlags
node tools/test_edopro_catalog.mjs --registration $stage
python -B tools/stage_edopro_catalog.py @sourceFlags --prepare-glorious-victors "$stage/wasm-probe.json" --prepare-full-catalog "$stage/wasm-probe.json"
python -B tools/build_android.py --sync-only
node tools/test_edopro_catalog.mjs
```

`coverage.json` records the dated matching results and archive SHA-256 hashes. `wasm-probe.json` records initialization results against the bundled engine. The shared build reads the staged catalog and eligible product pools. The recovery option verifies known Beyond the Brave source rows and scripts before remapping them to permanent passcodes. The game uses nine-card boosters built from verified member IDs. The original engine tables and scripts stay in place, with the imported additions applied from a separate generated file.

The build uses the checked-in compressed Standard catalog and Glorious Victors snapshot. To update those production files, append `--production-output data/generations-standard.json.gz` to the staging command after verifying the registration probe. Recovered IDs and Rush Duel have their own production inputs.

```powershell
$recovery = "$incoming/card_recovery"
python -B tools/import_recovered_catalog.py --probe temp/generations/recovered-probe --recovery "$recovery/recovered_stage3_fast" --sources "$recovery/recovery_sources" --catalog temp/generations/live-catalog
python -B tools/import_rush_catalog.py "$recovery/recovery_sources" "$incoming/ProjectIgnis/repositories/lflists/Rush.lflist.conf"
python -B tools/build_android.py --sync-only
$env:GENERATIONS_TEST_ALL_RUSH = '1'
node tools/test_recovered_duels.mjs
```

## Author a playable Generations pack

Use `data/generations.json`. Enter stable passcodes in `common` and `rare`, the starter kit in `starter`, and the opponent recipe in `enemy` and `enemyExtra`. Gate release with `round` and verify the pinned rules at that round. A pack needs at least nine distinct card faces. Give the recipe coherent Main and Extra Deck roles. It is combined with an existing base opponent deck when the run starts a duel. Add a specialist only when the recipe plays well. Character IDs are append-only. Year filters use observed release dates. Historical deck limits apply where a supplied banlist covers the selected date and region.

The shared build resolves passcodes against the bundled database, engine, and scripts. It generates original readable placeholder tiles for cards that lack local art. Keep real product references tied to an official checklist and label partial selections. Rarity Collection V Selection uses 21 verified reprints. The 2025–2026 release calendar also includes reference-only product records.

```powershell
python -B tools/build_android.py --sync-only
python -B tools/test_generations_campaign.py
node android/test_master_rules.mjs
node tools/test_generations_matchups.mjs
node tools/test_generations_playthrough.mjs
node tools/test_generations_browser.cjs
```
