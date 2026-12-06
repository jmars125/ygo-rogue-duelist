"""Import playable Rush Duel cards and their scripts from Project Ignis."""
from argparse import ArgumentParser
from pathlib import Path
import re

from generations_content import ROOT, encoded
from import_recovered_catalog import load_rows
from stage_edopro_catalog import needs_script, web_row
from safe_write import write_bytes


def main():
    parser = ArgumentParser(description=__doc__)
    parser.add_argument('sources', type=Path)
    parser.add_argument('banlist', type=Path)
    args = parser.parse_args()
    source = args.sources / 'CardScripts'
    rows = load_rows(args.sources / 'BabelCDB/cards-rush.cdb')
    limits = dict((int(code), int(limit)) for code, limit in re.findall(
        r'^(\d+)\s+([0-3])\b', args.banlist.read_text(encoding='utf-8-sig'), re.M))
    proc = (source/'proc_rush.lua').read_text(encoding='utf-8-sig')
    constants = (source/'card_counter_constants.lua').read_text(encoding='utf-8-sig')
    rush_constants = '\n'.join(re.findall(
        r'^CARD_(?:ALPHA_BURN_DRAKE|ALPHA_COUNT|LEGACY_OF_ZEIL)\s*=\s*\d+',constants,re.M))
    legend_source = re.search(r'local LEGEND_LIST=\{(.*?)\}', proc, re.S)
    legends = {int(code) for code in re.findall(r'\d+', legend_source[1])}
    scripts = {'proc_rush.lua': proc}
    cards = []
    missing = {}
    for cid in sorted(rows.keys() & limits.keys()):
        row = rows[cid]
        data = web_row(row)
        flags = data['type']
        if flags & 0x4000 or not limits[cid]:
            continue
        name = f'c{cid}.lua'
        script = source/'rush'/name
        if script.is_file():
            scripts[name] = script.read_text(encoding='utf-8-sig')
        elif needs_script(flags) and not (data['alias'] and (source/'rush'/f"c{data['alias']}.lua").is_file()):
            missing[str(cid)] = 'no-rush-script'
            continue
        kind = ('Fusion Monster' if flags & 0x40 else 'Ritual Monster' if flags & 0x81 == 0x81 else
                'Effect Monster' if flags & 0x20 else 'Normal Monster' if flags & 1 else
                'Spell Card' if flags & 2 else 'Trap Card')
        cards.append(dict(id=cid, name=row[9], desc=row[10], strings=list(row[11:27]), data=data,
                          race='', attribute={1:'EARTH',2:'WATER',4:'FIRE',8:'WIND',16:'LIGHT',32:'DARK',64:'DIVINE'}.get(data['attribute'],''),
                          type=kind, format='rush-duel', legend=cid in legends, level=data['level'], atk=data['attack'],
                          defense=data['defense'], limit=limits[cid]))
    write_bytes(ROOT/'data/generations-rush.json', encoded(dict(cards=cards,scripts=scripts,excluded=missing,
                                                                constant_additions=rush_constants)))
    print(f'{len(cards)} Rush cards imported, {len(missing)} held.')


if __name__=='__main__':
    main()
