import hashlib
from pathlib import Path
import sqlite3
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

import edopro_release_recovery as recovery


class BeyondTheBraveRecoveryTests(unittest.TestCase):
    def setUp(self):
        scratch = TemporaryDirectory()
        self.addCleanup(scratch.cleanup)
        self.sources = Path(scratch.name)
        database = self.sources / 'BabelCDB' / recovery.DATABASE
        database.parent.mkdir()
        with sqlite3.connect(':memory:') as db:
            db.execute('CREATE TABLE datas (id,ot,alias,setcode,type,atk,def,level,race,attribute)')
            db.execute('CREATE TABLE texts (id,name,desc,' + ','.join(f'str{i}' for i in range(1, 17)) + ')')
            db.execute('INSERT INTO datas VALUES (100001,258,0,0,33,1000,1000,4,1,1)')
            db.execute("INSERT INTO texts (id,name,desc) VALUES (100001,'Fixture','Fixture text')")
            blob = db.serialize()
        database.write_bytes(blob)
        self.script = self.sources / 'CardScripts/pre-release/c100001.lua'
        self.script.parent.mkdir(parents=True)
        self.lua = b'local s,id=GetID()\nfunction s.initial_effect(c) end\n'
        self.script.write_bytes(self.lua)
        self.eligible = {1234: {'konami_id': 101, 'name': 'Fixture'}}
        verified = patch.multiple(
            recovery,
            DATABASE_SHA256=hashlib.sha256(blob).hexdigest(),
            REVIEWED_BETB=((1234, 100001, 101, hashlib.sha256(self.lua).hexdigest()),),
        )
        verified.start()
        self.addCleanup(verified.stop)

    def test_release_cutover_and_permanent_id(self):
        self.assertEqual(recovery.beyond_the_brave(self.sources, self.eligible, '2026-10-08'), {})
        result = recovery.beyond_the_brave(self.sources, self.eligible, '2026-10-09')
        self.assertEqual(set(result), {1234})
        row, script = result[1234]
        self.assertEqual((row[0], row[1], row[9], row[10]), (1234, 0, 'Fixture', 'Fixture text'))
        self.assertEqual(script, self.lua.decode())

    def test_requires_matching_identity_and_reviewed_script(self):
        self.eligible[1234]['konami_id'] = 102
        self.assertEqual(recovery.beyond_the_brave(self.sources, self.eligible, '2026-10-09'), {})
        self.eligible[1234]['konami_id'] = 101
        self.script.write_bytes(b'changed')
        with self.assertRaisesRegex(ValueError, 'reviewed Beyond the Brave script has changed'):
            recovery.beyond_the_brave(self.sources, self.eligible, '2026-10-09')


if __name__ == '__main__':
    unittest.main()
