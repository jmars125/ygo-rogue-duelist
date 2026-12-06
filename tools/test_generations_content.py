"""Regression checks for the offline Generations content pipeline."""

import json
import tempfile
import unittest
from pathlib import Path

import generations_content as content


class CatalogTests(unittest.TestCase):
    def setUp(self):
        self.through = "2026-12-31"
        self.observed = "2026-12-06"
        self.cards = [
            {"id": i, "format": "standard", "releases": {"TCG": "2025-02-01"}}
            for i in range(101, 142)
        ]
        self.cards[-1]["releases"] = {"TCG": "2026-12-16", "OCG": "2026-12-03"}
        self.catalog = {"schema": 1, "cards": self.cards}

    def normalize(self, *sources):
        return content.normalize([("upstream.json", self.catalog), *sources], self.through, self.observed)

    def test_snapshot_keeps_dates_but_scopes_region_to_observation(self):
        snapshot = self.normalize()
        self.assertEqual(snapshot["through"], self.through)
        self.assertEqual(snapshot["observed"], self.observed)
        self.assertEqual(content.availability(snapshot["cards"][-1], self.observed), "eligible")
        self.assertEqual(content.availability({"format": "standard", "releases": {"TCG": "2026-12-16"}},
                                              self.observed), "after-cutoff")

    def test_duplicate_and_cross_source_conflict(self):
        identical = {"schema": 1, "cards": [self.cards[0]]}
        snapshot = self.normalize(("second.json", identical))
        self.assertEqual(snapshot["cards"][0]["sources"], ["second.json", "upstream.json"])
        conflict = {"schema": 1, "cards": [dict(self.cards[0], releases={"TCG": "2025-02-02"})]}
        with self.assertRaisesRegex(ValueError, "conflicting TCG release dates"):
            self.normalize(("second.json", conflict))
        self.catalog["cards"].append(self.cards[0])
        with self.assertRaisesRegex(ValueError, "duplicate"):
            self.normalize()

    def test_bundled_printing_evidence_is_separate_from_regional_first_release(self):
        bundled = content.bundled_source(content.ROOT)
        snapshot = content.normalize([("bundled.json", bundled)], self.through, self.observed)
        rows = {row["id"]: row for row in snapshot["cards"]}
        modern = rows[6983839]
        self.assertEqual(modern["releases"], {})
        self.assertEqual(content.availability(modern, self.observed), "no-regional-date")
        printed = rows[89631139]
        self.assertEqual(printed["releases"], {})
        self.assertLessEqual(printed["regional_printed_by"]["TCG"], "2002-03-08")
        self.assertEqual(content.availability(printed, self.observed), "printing-observed")
        self.assertNotIn("desc", printed["engine_observations"])
        editions = {product["repository_pack_id"]: product for product in snapshot["products"]}
        self.assertEqual(editions["EN-FET"]["region"], "TCG")
        self.assertEqual(editions["JP-FET"]["region"], "OCG")
        self.assertNotIn("JP-LEC", editions)

    def test_offline_observations_merge_with_known_release(self):
        evidence = {
            "schema": 1,
            "cards": [dict(self.cards[0], releases={}, regional_printed_by={"OCG": "2024-12-01"})],
        }
        snapshot = self.normalize(("bundled.json", evidence))
        card = snapshot["cards"][0]
        self.assertEqual(card["releases"], {"TCG": "2025-02-01"})
        self.assertEqual(content.first_known_availability(card, "OCG"), "2024-12-01")
        evidence["cards"][0]["regional_printed_by"]["TCG"] = "2025-01-01"
        with self.assertRaisesRegex(ValueError, "release is later than dated printing evidence"):
            self.normalize(("bundled.json", evidence))

    def test_official_timeline_keeps_unmatched_products_out_of_available_pools(self):
        source = content.read_json(content.ROOT / "data/sources/tcg-booster-releases-2025-2026.json")
        snapshot = self.normalize(("official.json", source))
        summary = content.product_reference_summary(snapshot, self.observed)
        self.assertEqual(len(summary), 20)
        self.assertEqual(summary[-1]["name"], "Glorious Victors")
        self.assertEqual(summary[-1]["date"], "2026-12-04")
        self.assertEqual(summary[-1]["listed_cards"], 60)
        self.assertEqual(summary[-1]["membership_status"], "reference-only")
        self.assertEqual(snapshot["products"], [])
        self.assertEqual(len(content.product_reference_summary(snapshot, "2025-12-31")), 11)
        matched = {
            "id": "linked", "name": "Duelist's Advance", "date": "2025-07-04", "region": "TCG", "cards": [101],
        }
        snapshot = self.normalize(("official.json", source), ("products.json", {"schema": 1, "products": [matched]}))
        matches = [row for row in content.product_reference_summary(snapshot, self.observed)
                   if row["membership_status"] == "catalog-match"]
        self.assertEqual(len(matches), 1)
        self.assertEqual(matches[0]["catalog_products"], ["linked"])
        self.assertEqual(matched["cards"], [101])

    def test_date_and_legality_checks_cover_region_and_side_deck(self):
        product = {"id": "product", "date": "2026-12-04", "region": "TCG", "cards": [141]}
        with self.assertRaisesRegex(ValueError, "unavailable on the product date"):
            self.normalize(("products.json", {"schema": 1, "products": [product]}))
        product["region"] = "OCG"
        self.normalize(("products.json", {"schema": 1, "products": [product]}))
        banlist = {"id": "list", "date": "2025-02-01", "region": "TCG", "limits": {"101": 1}}
        deck = {"id": "deck", "date": "2025-02-01", "region": "TCG", "banlist": "list",
                "main": list(range(101, 141)), "side": [101]}
        sources = ("deck.json", {"schema": 1, "decks": [deck], "banlists": [banlist]})
        with self.assertRaisesRegex(ValueError, "copy limit"):
            self.normalize(sources)
        deck["side"] = [141]
        with self.assertRaisesRegex(ValueError, "unavailable in TCG"):
            self.normalize(sources)
        deck["side"] = []
        self.normalize(sources)

    def test_stable_revision_verifies_hash_and_keeps_prior_snapshots(self):
        before = self.normalize()
        with tempfile.TemporaryDirectory() as tmp:
            cache = Path(tmp)
            revision = content.save_revision(cache, before)
            self.assertEqual(content.save_revision(cache, before), revision)
            self.catalog["cards"] = self.cards[1:]
            after = self.normalize()
            next_revision = content.save_revision(cache, after)
            self.assertNotEqual(revision, next_revision)
            self.assertEqual(content.load_revision(cache), after)
            self.assertEqual(content.diff(content.load_revision(cache, revision), after)["cards"]["removed"], [101])
            content.revision_path(cache, revision).write_text("{}", encoding="utf-8")
            with self.assertRaisesRegex(ValueError, "hash verification"):
                content.load_revision(cache, revision)

    def test_adapter_keeps_same_code_and_date_products_distinct(self):
        names = ("Fixture Tin", "Fixture Tin Mega Pack")
        products = [{"set_name": name, "set_code": "FX", "tcg_date": "2025-02-01"} for name in names]
        cards = [
            {"id": i, "misc_info": [{"tcg_date": "2025-02-01"}],
             "card_sets": [{"set_name": name, "set_code": f"FX-EN00{i}"}]}
            for i, name in enumerate(names, 1)
        ]
        source = content.adapt_ygoprodeck({"data": cards}, products)
        reordered = content.adapt_ygoprodeck({"data": cards}, products[::-1])
        rows = {row["id"]: row["cards"] for row in source["products"]}
        self.assertEqual(len(rows), 2)
        self.assertEqual(rows, {row["id"]: row["cards"] for row in reordered["products"]})
        content.normalize([("source.json", source)], self.through, self.observed)

    def test_adapter_distinguishes_cards_printings_formats_and_unmatched_products(self):
        raw = {
            "id": 101, "name": "Test record", "type": "Normal Monster",
            "desc": "Test field excluded from the factual catalog", "card_images": [{"id": 101}],
            "misc_info": [{"formats": ["TCG", "OCG"], "tcg_date": "2024-01-01", "ocg_date": "2023-12-01"}],
            "card_sets": [
                {"set_name": "Fixture pack", "set_code": "TST-001", "set_rarity": rarity}
                for rarity in ("Rare", "Common")
            ],
        }
        product = {"set_name": "Fixture pack", "set_code": "TST", "tcg_date": "2024-01-01"}
        rush = {"id": 102, "type": "Normal Monster", "misc_info": [{"formats": ["Rush Duel"]}]}
        snapshot = content.adapt_ygoprodeck({"data": [raw, rush]}, [product, dict(product, set_code="NONE")])
        self.assertEqual([card["format"] for card in snapshot["cards"]], ["standard", "rush"])
        self.assertEqual(snapshot["products"][0]["cards"], [101])
        self.assertEqual(len(snapshot["products"][0]["printings"]), 2)
        self.assertEqual(len(snapshot["unmatched_products"]), 1)
        self.assertNotIn("desc", snapshot["cards"][0])
        self.assertNotIn("card_images", snapshot["cards"][0])
        content.normalize([("source.json", snapshot)], self.through, self.observed)

    def test_existing_deck_and_banlist_formats(self):
        with tempfile.TemporaryDirectory() as tmp:
            deck = Path(tmp) / "test.ydk"
            deck.write_text("#created by test\n#main\n101\n#extra\n102\n!side\n103\n", encoding="utf-8")
            self.assertEqual(content.read_ydk(deck), {"main": [101], "extra": [102], "side": [103]})
            banned = Path(tmp) / "test.conf"
            banned.write_text("# comment\n!Test list\n101 0 -- card\n102 2\n", encoding="utf-8")
            self.assertEqual(content.read_lflist(banned), {"101": 0, "102": 2})
            banned.write_text("!Whitelist\n$whitelist\n101 1\n", encoding="utf-8")
            with self.assertRaisesRegex(ValueError, "blacklist"):
                content.read_lflist(banned)


if __name__ == "__main__":
    unittest.main()
