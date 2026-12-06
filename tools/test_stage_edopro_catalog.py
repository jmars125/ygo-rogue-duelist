"""Focused checks for catalog eligibility, product packing, and compatibility safeguards."""

import unittest

from stage_edopro_catalog import product_pack, safe_code_update, verified_reprint_aliases


def sample_card(cid, title=None, card_type=0x11):
    return {"id": cid, "name": title or f"Fixture {cid}", "desc": "", "level": 4, "data": {"type": card_type}}


class CatalogTests(unittest.TestCase):
    def test_product_keeps_nine_unique_cards_with_reprints_and_date_reference(self):
        cards = {cid: sample_card(cid) for cid in range(1, 10)}
        product = {
            "id": "TCG:ABC:2026-12-03", "name": "Dated Fixture", "date": "2026-12-03",
            "region": "TCG", "cards": [*cards, 100, 101],
            "printings": [{"card": 100, "rarity": "Rare"}, {"card": 9, "rarity": "Secret Rare"}],
        }
        pack = product_pack(product, cards, {100: 1}, "2026-12-04")
        self.assertEqual(pack["date"], "2026-12-04")
        self.assertEqual(pack["source_date"], "2026-12-03")
        self.assertEqual(pack["source_members"], 11)
        self.assertEqual(pack["eligible_members"], 9)
        self.assertEqual(pack["common"], [1])
        self.assertEqual(pack["rare"], list(range(2, 10)))
        self.assertIsNone(product_pack(product, dict(list(cards.items())[:-1]), {100: 1}))

    def test_extra_only_catalog_product_is_shop_only(self):
        cards = {cid: sample_card(cid, card_type=0x4000021) for cid in range(1, 10)}
        product = {"id": "T", "date": "2023-01-02", "name": "Extra Fixture",
                   "region": "OCG", "cards": list(cards), "printings": []}
        pack = product_pack(product, cards, {})
        self.assertTrue(pack["shop_only"])
        self.assertEqual(pack["starter"], [])
        self.assertEqual(pack["rules"], 4)

    def test_legacy_code_replacement_requires_inactive_old_card_and_available_new_card(self):
        self.assertTrue(safe_code_update("CARD_FIXTURE", "101402052", "40235813", {40235813}))
        self.assertFalse(safe_code_update("CARD_FIXTURE", "101402052", "40235813", {101402052, 40235813}))
        self.assertFalse(safe_code_update("CARD_FIXTURE", "101402052", "40235813", set()))
        self.assertFalse(safe_code_update("SET_FIXTURE", "101402052", "40235813", {40235813}))

    def test_canonical_reprint_requires_matching_stats_name_and_official_identity(self):
        stats = (0, 0x11, 1000, 900, 4, 1, 2)
        rows = {1: (1, 0, *stats, "Fixture Dragon"), 2: (2, 1, *stats, "Fixture Dragon")}
        self.assertEqual(verified_reprint_aliases([2], rows, {2: {"konami_id": 5}}, lambda cid: cid == 1), {2: 1})
        self.assertEqual(verified_reprint_aliases([2], rows, {2: {"konami_id": 5}, 1: {"konami_id": 6}},
                                                   lambda cid: True), {})
        rows[2] = (2, 1, *stats, "Other Monster")
        self.assertEqual(verified_reprint_aliases([2], rows, {2: {"konami_id": 5}}, lambda cid: True), {})


if __name__ == "__main__":
    unittest.main()
