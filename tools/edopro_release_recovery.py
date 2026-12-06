"""Recognize reviewed release passcodes still recorded as prereleases by Project Ignis."""

from hashlib import sha256
import sqlite3


DATABASE = 'prerelease-betb-en.cdb'
DATABASE_SHA256 = '618d03694a5c7184ad441dbcd503d805d8600f234c76adfc7bb1c93cbee5ac74'
# Permanent passcode, Project Ignis temporary passcode, Konami card ID, script digest.
REVIEWED_BETB = (
    (99630221, 101402082, 23514, 'ad88f52a5d8b495de1c9551a604d15b98bc68747f03ecc16f884410ac57f1fef'),
    (25024929, 101402083, 23515, '52d9a8e93271573ada8611f552d4fb40b5f369b00c12fd1b125662e565e19ac3'),
    (52123534, 101402084, 23516, '2ba16c1187c5a90c2243e6b1fa93a442830424e1c21f0bf97a713843686a21bd'),
    (98518633, 101402085, 23517, '8f2aba9be199d3e6b86c0a6a80363e91a7d1fd41841aed4160f36781f78689a3'),
    (24902348, 101402086, 23518, 'a1ea540c7c1aed7b02e48c0a7a67bab8563a1c1d7e1cabc6721e7c2e5794c885'),
    (51307986, 101402087, 23519, 'eb2a24d256133960a1d91eb1116dd7ac506a4b4b47fdd5cb874105356d212f5b'),
    (87395095, 101402088, 23520, '77899d273fed1112dc61b14bbd57e5f904e1c4292dc8ef545e6fb32c7572f7eb'),
    (24780790, 101402089, 23521, '965139fd17300c704b462bdc64826d29eee2c2b08c6cf8103434525333ddbdb8'),
    (50284408, 101402090, 23522, '1010d8161d160cd2906dd043762a59f07fb15ef7f4a7d4a8e06b9a04904134a7'),
    (86673403, 101402091, 23523, '66adde2fc1ebf54c0ff6cf02a420c2c593805b25fc4d53acdc8a780b973dc5b4'),
    (13068112, 101402092, 23524, '1e1d4284edcff2c989a5f9a36913b11ef81c071feb688a6461d2147a644ff3ee'),
    (59062857, 101402093, 23525, '28be39cf29f73cba40a4829fa4f8c3c3dead2ea740b0bbaddb51a18094e1c6cd'),
    (86457955, 101402094, 23526, '88ca52fc13d42b5c938f12a0121e4254d4fd8f131177ff96e3284bda0f46ac8f'),
    (12845564, 101402095, 23527, '19d74037193a680fd67630e2dc21dacafa8513d393bc8b7d6fb1dfbc3c589b9d'),
    (48340269, 101402096, 23528, 'ce5f44b02f8f3e17566b3ebf32e72ae9e0620b6e6e4348997830322cbf95f90d'),
    (52245126, 101402101, 23513, 'cd4945fc0fccb9fd73cd12cc896dec926546a2dcc8adff151e5e1fc100ff01f8'),
)
ROWS = (
    'SELECT d.id,d.alias,d.setcode,d.type,d.atk,d.def,d.level,d.race,d.attribute,'
    't.name,t.desc,' + ','.join(f't.str{i}' for i in range(1, 17)) + ' '
    'FROM datas d JOIN texts t USING (id) WHERE d.ot = 258 AND d.alias = 0'
)
RELEASE = '2026-10-09'


def beyond_the_brave(sources, eligible, cutoff):
    """Return audited engine rows and Lua indexed by permanent passcode."""
    path = sources / 'BabelCDB' / DATABASE
    if cutoff < RELEASE or not path.is_file():
        return {}
    contents = path.read_bytes()
    if sha256(contents).hexdigest() != DATABASE_SHA256:
        raise ValueError(f'{path}: the reviewed Beyond the Brave database has changed')
    with sqlite3.connect(':memory:') as db:
        db.deserialize(contents)
        rows = {row[0]: row for row in db.execute(ROWS)}

    recovered = {}
    for card_id, temporary_id, konami_id, digest in REVIEWED_BETB:
        card = eligible.get(card_id)
        if not card or card.get('konami_id') != konami_id:
            continue
        row = rows[temporary_id]
        if card['name'] != row[9]:
            raise ValueError(f'{path}: the reviewed name for {card_id} has changed')
        script = sources / 'CardScripts' / 'pre-release' / f'c{temporary_id}.lua'
        if not script.is_file():
            continue
        lua = script.read_bytes()
        if sha256(lua).hexdigest() != digest:
            raise ValueError(f'{script}: the reviewed Beyond the Brave script has changed')
        # All reviewed scripts use GetID() and have no explicit temporary IDs.
        recovered[card_id] = ((card_id, *row[1:]), lua.decode('utf-8-sig'))
    return recovered
