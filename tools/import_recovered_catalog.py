"""Promote a digest-bound recovery probe into the shared game catalog."""
from argparse import ArgumentParser
from collections import Counter
from hashlib import sha256
import json
from pathlib import Path
import sqlite3

from generations_content import ROOT, load_revision, read_json, encoded
from stage_edopro_catalog import dated_card, needs_script, web_row
from safe_write import write_bytes

ROWS = """SELECT d.id,d.alias,d.setcode,d.type,d.atk,d.def,d.level,d.race,d.attribute,
 t.name,t.desc,{strings},d.ot FROM datas d JOIN texts t USING(id)""".format(
    strings=','.join(f't.str{i}' for i in range(1, 17)))
RENAMED = {101304014: 56651978, 101303071: 50590801, 101206080: 77751766}
# Konami Immortal Phoenix checklist, product 1000009626000. Match printed
# IMPH-JP numbers to the temporary CDB slots before importing translated names.
IMPH = {
    23849: 38,
    23822: 11,
    23870: 59,
    23845: 34,
    23884: 73,
    23814: 3,
    23812: 1,
    23889: 78,
    23859: 48,
    23842: 31,
    23813: 2,
    23821: 10,
    23826: 15,
    23820: 9,
    23875: 64,
    23853: 42,
    23823: 12,
    23888: 77,
    23852: 41,
    23815: 4,
    23848: 37,
}
PRODUCTS = (
    ('prerelease-imph.cdb','IMPH','Immortal Phoenix','2026-10-31'),
    ('prerelease-rv02.cdb','RV02','Revolution Booster: Cubic, Marincess & Ghostrick','2026-11-21'),
    ('prerelease-yac1.cdb','YAC1','Original Artwork Collection','2026-09-26'),
)


def load_rows(path):
    with sqlite3.connect(path.resolve().as_uri() + '?mode=ro', uri=True) as db:
        return {row[0]: row for row in db.execute(ROWS)}


def speed_limits(path):
    limits, category = {}, None
    for line in path.read_text(encoding='utf-8-sig').splitlines():
        if line == '#Forbidden':
            category = 0
        elif line == '#Unlimited':
            category = None
        elif line.startswith('#Limited '):
            category = int(line.split()[-1])
        elif category is not None and line[:1].isdigit():
            code, limit = map(int, line.partition('--')[0].split())
            if limit != category:
                raise ValueError(f'Unexpected Speed Duel category for {code}')
            limits[str(code)] = category
    return limits


def promote(probe_dir, recovery_dir, sources, catalog, speed_banlist):
    overlay_file = probe_dir / 'overlay.json'
    overlay = read_json(overlay_file)
    proof = read_json(probe_dir / 'wasm-probe.json')
    if proof['overlay_sha256'] != sha256(overlay_file.read_bytes()).hexdigest() or proof['failures']:
        raise ValueError('Recovery probe is stale or contains registration failures.')
    verified = {c['id'] for c in overlay['cards']}
    if verified != set(proof['passed']):
        raise ValueError('The passed IDs must exactly match the recovery candidates.')

    facts = {row['id']: row for row in catalog['cards']}
    rows = load_rows(recovery_dir / 'import.cdb')
    imph_rows = load_rows(sources/'BabelCDB/prerelease-imph.cdb')
    bundled_scripts = read_json(ROOT / 'android/web/scripts.json')
    manifest = read_json(recovery_dir / 'import_manifest.json')
    profiles = {'cards': [], 'skills': [], 'skills_data': {}, 'scripts': {}, 'engine_data': {}, 'disposition': []}
    records = {}
    for item in manifest:
        original = item['passcode']
        canonical = item.get('engine_id')
        if item.get('source') == 'cards-skills.cdb':
            skill = rows[canonical]
            filename = f'c{canonical}.lua'
            # Some product printings share an effect and the same engine ID.
            lua_path = sources / 'CardScripts' / 'skill' / filename
            if not lua_path.is_file():
                raise ValueError(f'Missing Skill script {filename}')
            lua = lua_path.read_text(encoding='utf-8-sig')
            profiles['scripts'][filename] = lua
            data = profiles['skills_data'][str(canonical)] = web_row(skill)
            profiles['skills'].append(dict(id=original, engine_id=canonical, name=item['name'],
                                           desc=skill[10], strings=list(skill[11:27]), data=data,
                                           releases=facts[original]['releases'], type='Skill Card'))
            status = 'speed-duel'
        elif original == 300302038:
            # SGX1-ENS14 is absent from the supplied Skill CDB. Use Jesse's
            # Skill frame and implement the published Crystallization effect.
            canonical = original
            data = dict(web_row(rows[300304006]),code=canonical,alias=0)
            profiles['skills_data'][str(canonical)] = data
            name = f'c{canonical}.lua'
            profiles['scripts'][name] = (ROOT/'data'/'duel-scripts'/name).read_text(encoding='utf-8')
            profiles['skills'].append(dict(id=original, engine_id=canonical, name=item['name'],
                desc='Flip this Skill at duel start. A face-up Crystal Beast can become a Continuous Spell with a Crystallization Counter instead of being destroyed. That card can serve as material for an Ultimate Crystal Fusion Monster. It loses its counter if Special Summoned.',
                strings=['Use Rainbow Crystal Collection to replace this destruction?'],
                data=data, releases=facts[original]['releases'], type='Skill Card'))
            status = 'authored-speed-duel'
        elif canonical in verified:
            engine = overlay['engine_data'][str(canonical)]
            row = rows[canonical]
            source = item['source']
            custom = row[-1] == 8 or facts[original].get('type') == 'Match Winner'
            direct = f'c{canonical}.lua'
            script_id = item.get('script_id') or canonical
            if direct in overlay['scripts']:
                profiles['scripts'][direct] = overlay['scripts'][direct]
            elif direct not in bundled_scripts and needs_script(engine['type']):
                fallback = f'c{script_id}.lua'
                if not engine['alias'] or fallback not in bundled_scripts and fallback not in overlay['scripts']:
                    raise ValueError(f'Validated card {canonical} has no resolvable script')
                if fallback in overlay['scripts']:
                    profiles['scripts'][fallback] = overlay['scripts'][fallback]
            profiles['engine_data'][str(canonical)] = engine
            card = dated_card(row[:-1], facts[original], engine)
            card.update(id=original, engine_id=canonical, name=facts[original]['name'], source=source)
            if custom:
                card['format'] = 'custom'
            records[original] = card
            status = 'custom-rules' if custom else 'standard'
        elif facts[original].get('konami_id') in IMPH:
            fact = facts[original]
            if fact['releases'].get('OCG') != '2026-10-31':
                raise ValueError(f'IMPH release evidence changed for {original}')
            canonical = 101403000 + IMPH[fact['konami_id']]
            row = imph_rows[canonical]
            lua = (sources/'CardScripts'/'pre-release'/f'c{canonical}.lua').read_text(encoding='utf-8-sig')
            data = profiles['engine_data'][str(canonical)] = web_row(row)
            profiles['scripts'][f'c{canonical}.lua'] = lua
            card = dated_card(row[:-1], fact, data)
            card.update(id=original, engine_id=canonical, name=fact['name'], source=PRODUCTS[0][0])
            records[original] = card
            status = 'verified-print-number'
        elif original in RENAMED:
            canonical = RENAMED[original]
            status = 'renamed-standard'
        else:
            status = 'unidentified' if original==149694341 else 'awaiting-engine-data'
        disposition = dict(id=original,name=item['name'],status=status,engine_id=canonical,source=item.get('source'))
        if original==149694341:
            disposition['reason']='The source marks an unrevealed deck entry, with no identified printed card or effect.'
        if original==101206080:
            disposition.update(source='ROTA-JP080 / Konami 20556',canonical_name='Summer Schoolwork Successful!')
        elif status=='verified-print-number':
            disposition.update(source=f'IMPH-JP{IMPH[facts[original]["konami_id"]]:03d}',konami_id=facts[original]['konami_id'])
        elif status=='authored-speed-duel':
            disposition['source']='SGX1-ENS14'
        profiles['disposition'].append(disposition)
    for product in catalog['products']:
        for printing in product['printings']:
            cid = printing['card']
            if cid in records:
                records[cid].setdefault('sets', []).append(dict(set_name=product['name'],set_code=printing['code'],
                                                                rarity=printing['rarity'],date=product['date']))
    profiles['cards'] = list(records.values())
    profiles['canonical_aliases'] = {str(k): v for k, v in RENAMED.items()
                                     if any(x['id']==k and x['status']=='renamed-standard' for x in profiles['disposition'])}
    # Product membership in the dated archive governs regular booster legality.
    profiles['product_members'] = {p['id']: [cid for cid in p['cards'] if cid in records and records[cid].get('format')!='custom']
                                   for p in catalog['products'] if any(cid in records for cid in p['cards'])}
    profiles['speed_products'] = [p for p in catalog['products'] if 'speed duel' in p['name'].lower()]
    profiles['ocg_products'] = [
        dict(id=code,name=name,date=date,region='OCG',source=source,
             cards=[cid for cid,c in records.items() if c['source']==source and c['releases'].get('OCG')==date])
        for source,code,name,date in PRODUCTS
    ]
    profiles['speed_limits'] = speed_limits(speed_banlist)
    profiles['proof'] = proof['overlay_sha256']
    return profiles


def main():
    parser = ArgumentParser(description=__doc__)
    parser.add_argument('--probe', type=Path, required=True)
    parser.add_argument('--recovery', type=Path, required=True)
    parser.add_argument('--sources', type=Path, required=True)
    parser.add_argument('--catalog', type=Path, required=True)
    parser.add_argument('--speed-banlist', type=Path,
                        default=ROOT/'temp/generations/incoming/ProjectIgnis/repositories/lflists/Speed.lflist.conf')
    parser.add_argument('--output', type=Path, default=ROOT/'data/generations-recovered.json')
    args = parser.parse_args()
    data = promote(args.probe, args.recovery, args.sources, load_revision(args.catalog), args.speed_banlist)
    write_bytes(args.output, encoded(data))
    print(dict(Counter(row['status'] for row in data['disposition'])))


if __name__ == '__main__':
    main()
