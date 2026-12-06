import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

import generation_banlists as banlists


class BanlistTests(unittest.TestCase):
    def setUp(self):
        scratch = TemporaryDirectory()
        self.addCleanup(scratch.cleanup)
        self.path = Path(scratch.name)
        for name, value in {'BUNDLE': self.path / 'data.json', 'LOCAL_LISTS': self.path}.items():
            override = patch.object(banlists, name, value)
            override.start()
            self.addCleanup(override.stop)
        self.write('0TCG', '!2026.10 TCG\n1234 0 -- Forbidden\n13203964 1 -- Perfectron\n')
        self.write('OCG', '!2026.10 OCG\n1234 2\n')
        self.write('World', '!2026.10 Worlds\n1234 1\n')
        self.write('GOAT', '#[2005.4 GOAT]\n!2005.4 GOAT\n$whitelist\n003456 3\n4567 1\n4567 1\n')

    def write(self, list_name, content):
        (self.path / f'{list_name}.lflist.conf').write_text(content, encoding='utf-8')

    def test_import_and_bundle(self):
        data = banlists.lists()
        self.assertEqual(data['tcg-2026-10-19']['limits'], {'1234': 0})
        self.assertEqual(data['tcg-2026-11-11']['limits'], {'1234': 0, '13203964': 1})
        self.assertEqual(data['ocg-2026-10-01']['limits'], {'1234': 2})
        self.assertEqual(data['world-2026-10']['limits'], {'1234': 1})
        self.assertTrue(data['goat-2005-04-01']['whitelist'])
        self.assertEqual(data['goat-2005-04-01']['limits'], {'3456': 3, '4567': 1})
        banlists.BUNDLE.write_text(json.dumps(data), encoding='utf-8')
        self.write('0TCG', 'invalid source')
        self.assertEqual(banlists.lists(), data)

    def test_select_only_applicable_cutovers(self):
        data = banlists.lists()
        cases = (
            ('historical', '2005-03-31', None),
            ('historical', '2005-04-01', 'goat-2005-04-01'),
            ('historical', '2005-09-30', 'goat-2005-04-01'),
            ('historical', '2005-10-01', None),
            ('historical', '2025-12-31', None),
            ('historical', '2026-10-18', None),
            ('historical', '2026-10-19', 'tcg-2026-10-19'),
            ('historical', '2026-11-10', 'tcg-2026-10-19'),
            ('historical', '2026-11-11', 'tcg-2026-11-11'),
            ('historical', '2026-12-31', 'tcg-2026-11-11'),
            ('historical-ocg', '2026-10-01', 'ocg-2026-10-01'),
            ('world-championship', '2026-10-30', None),
            ('world-championship', '2026-10-31', 'world-2026-10'),
            ('world-championship', '2024-12-31', None),
            ('generation', '2026-12-31', None),
            ('historical', '2026-13-01', None),
            ('historical', '20261231', None),
            ('historical', None, None),
        )
        for mode, cutoff, expected in cases:
            with self.subTest(mode=mode, cutoff=cutoff):
                self.assertEqual(banlists.select(data, mode, cutoff), expected)

    def test_reject_conflicts_or_unexpected_format(self):
        cases = (
            '!2005.5 GOAT\n$whitelist\n4567 1\n',
            '!2005.4 GOAT\n4567 1\n',
            '!2005.4 GOAT\n$whitelist\n4567 1\n4567 2\n',
            '!2005.4 GOAT\n$whitelist\n4567 4\n',
            '!2005.4 GOAT\n$whitelist\n4294967296 1\n',
        )
        for content in cases:
            with self.subTest(content=content):
                self.write('GOAT', content)
                with self.assertRaises(ValueError):
                    banlists.lists()


if __name__ == '__main__':
    unittest.main()
