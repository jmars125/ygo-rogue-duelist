"""Bundle Project Ignis's original GOAT card effects alongside modern scripts."""
from argparse import ArgumentParser
from pathlib import Path
from import_recovered_catalog import load_rows
from generations_content import ROOT, encoded
from stage_edopro_catalog import web_row
from safe_write import write_bytes


def main():
    parser = ArgumentParser(description=__doc__)
    parser.add_argument('source', type=Path)
    args = parser.parse_args()
    rows = load_rows(args.source / 'BabelCDB/goat-entries.cdb')
    scripts, cards, codes = {}, {}, {}
    for row in rows.values():
        cid, alias = row[:2]
        name = f'c{cid}.lua'
        source = args.source / 'CardScripts' / 'goat' / name
        if not source.is_file() or not alias:
            raise ValueError(f'GOAT entry {cid} is missing its script or original passcode')
        if str(alias) in codes:
            raise ValueError(f'Conflicting GOAT printings for {alias}')
        codes[str(alias)] = cid
        scripts[name] = source.read_text(encoding='utf-8-sig')
        cards[str(cid)] = dict(data=web_row(row), desc=row[10], strings=list(row[11:27]))
    write_bytes(ROOT / 'data/generations-goat.json', encoded(dict(scripts=scripts,cards=cards,codes=codes)))
    print(f'Bundled {len(codes)} GOAT card variants.')


if __name__ == '__main__':
    main()
