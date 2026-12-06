"""Compare supplied Project Ignis archives with the local catalog and stage additive duel data."""

import argparse
from collections import Counter
import gzip
from hashlib import sha256
import json
from pathlib import Path, PurePosixPath
import re
import sqlite3
from zipfile import ZipFile

from edopro_release_recovery import DATABASE as RECOVERED_DATABASE, RELEASE as BETB_RELEASE, beyond_the_brave
from generations_content import ROOT, encoded, load_revision, read_json
from safe_write import write_bytes

DATABASE = re.compile(r"(?:cards|release-[\w-]+)\.cdb")
SCRIPT = re.compile(r"c(\d+)\.lua")
CONSTANT = re.compile(r"^([A-Z][A-Z_0-9]+)\s*=\s*(0x[0-9a-fA-F]+|[0-9]+)\b", re.M)
SYMBOL = re.compile(r"\b[A-Z][A-Z_0-9]+\b")
CONSTANT_FILES = ("archetype_setcode_constants.lua", "card_counter_constants.lua", "constant.lua")
VERIFIED_ERRATA = {
    "c88264978.lua": "4b80f8bff91f319d19be490aaa7ac9cc33f86baca07f2bc8688d103eee72d414",
}
CARD_ROWS = (
    "SELECT d.id,d.alias,d.setcode,d.type,d.atk,d.def,d.level,d.race,d.attribute,"
    "t.name,t.desc," + ",".join(f"t.str{i}" for i in range(1, 17)) + " "
    "FROM datas d JOIN texts t USING (id) WHERE d.ot IN (1,2,3)"
)
EXTRA_TYPES = 0x40 | 0x2000 | 0x800000 | 0x4000000
PENDULUM = 0x1000000
LINK = 0x4000000
TOKEN = 0x4000


def archive_databases(archive):
    databases = []
    for member in archive.namelist():
        name = PurePosixPath(member).name
        if DATABASE.fullmatch(name):
            databases.append((name, member))
    names = {name for name, _ in databases}
    if "cards.cdb" not in names or len(names) != len(databases):
        raise ValueError("Expected a BabelCDB archive containing one copy of each database")
    for name, member in sorted(databases):
        with sqlite3.connect(":memory:") as db:
            db.deserialize(archive.read(member))
            yield name, db.execute(CARD_ROWS).fetchall()


def web_row(row):
    cid, alias, setcodes, card_type, attack, defense, level, race, attribute, *_ = row
    return {
        "code": cid, "alias": alias,
        "setcodes": [(setcodes >> n) & 0xffff for n in (0, 16, 32, 48) if (setcodes >> n) & 0xffff],
        "type": card_type, "level": level & 0xff, "race": str(race & 0xffffffffffffffff),
        "attribute": attribute, "attack": attack, "defense": 0 if card_type & LINK else defense,
        "lscale": (level >> 24) & 0xff, "rscale": (level >> 16) & 0xff,
        "link_marker": defense if card_type & LINK else 0,
    }


def archive_scripts(archive):
    scripts, shared = {}, {}
    for member in archive.namelist():
        path = PurePosixPath(member)
        if len(path.parts) == 3 and path.parts[1] == "official":
            if match := SCRIPT.fullmatch(path.name):
                scripts[int(match[1])] = member
        elif len(path.parts) == 3 and path.parts[1] == "pre-errata" and path.name in VERIFIED_ERRATA:
            # This reviewed file contains the current OCG erratum despite its source directory.
            if sha256(archive.read(member)).hexdigest() == VERIFIED_ERRATA[path.name]:
                scripts.setdefault(int(SCRIPT.fullmatch(path.name)[1]), member)
        elif len(path.parts) == 2 and path.suffix == ".lua":
            shared[path.name] = member
    if not scripts or "utility.lua" not in shared:
        raise ValueError("Expected a CardScripts archive containing official scripts and utility.lua")
    return scripts, shared


def needs_script(card_type):
    return card_type & 0x11 != 0x11 or bool(card_type & 0x1000020)


def recognized_bundle(cid, engine, bundled_types, bundled_scripts):
    current = engine.get(str(cid))
    return bool(current and current["type"] == bundled_types.get(cid) and (
        f"c{cid}.lua" in bundled_scripts or not needs_script(current["type"])
    ))


def stage(snapshot, engine, bundled_types, bundled_scripts, db_zip, scripts_zip, *, recovered=None):
    cutoff = min(snapshot["through"], snapshot["observed"])
    eligible = {card["id"]: card for card in snapshot["cards"] if card["format"] == "standard"
                and any(day <= cutoff for day in card["releases"].values())}
    rows, conflicts, sources = {}, set(), {}
    for name, records in archive_databases(db_zip):
        for row in records:
            cid = row[0]
            if cid in rows and row != rows[cid]:
                conflicts.add(cid)
            rows[cid] = row
            sources.setdefault(cid, []).append(name)
    recovered_rows = {cid: entry for cid, entry in (recovered or {}).items() if cid not in rows}
    for cid, (row, _) in recovered_rows.items():
        rows[cid] = row
        sources[cid] = [RECOVERED_DATABASE]
    official, shared = archive_scripts(scripts_zip)
    available = set()
    statuses, additions, scripts, cards = {}, {}, {}, []
    for cid, card in sorted(eligible.items()):
        name = f"c{cid}.lua"
        if recognized_bundle(cid, engine, bundled_types, bundled_scripts):
            statuses[cid] = "bundled"
        elif cid in conflicts:
            statuses[cid] = "conflicting-cdb-records"
        elif cid not in rows:
            statuses[cid] = "missing-standard-database"
        elif needs_script(rows[cid][3]) and cid not in official and cid not in recovered_rows:
            statuses[cid] = "missing-official-script"
        else:
            statuses[cid] = "staged"
            row = additions[str(cid)] = web_row(rows[cid])
            cards.append(dict(card, name=rows[cid][9], data=row, databases=sources[cid]))
            if cid in official:
                scripts[name] = scripts_zip.read(official[cid]).decode("utf-8-sig")
            elif cid in recovered_rows:
                scripts[name] = recovered_rows[cid][1]
        if statuses[cid] in {"bundled", "staged"}:
            available.add(cid)
    products = [{
        "id": product["id"], "name": product["name"], "date": product["date"],
        "listed_members": len(product["cards"]), "bundled_matches": sum(statuses.get(cid) == "bundled" for cid in product["cards"]),
        "staged_matches": sum(statuses.get(cid) == "staged" for cid in product["cards"]),
        "unresolved": sorted(set(product["cards"]) - available),
    } for product in snapshot["products"] if product["date"] <= cutoff]
    library_changes = sorted(name for name, member in shared.items()
                             if scripts_zip.read(member).decode("utf-8-sig").splitlines()
                             != bundled_scripts.get(name, "").splitlines())
    codes = {int(cid) for cid in engine} | {int(cid) for cid in additions}
    return (
        {"cards": cards, "engine_data": additions, "scripts": scripts,
         "constant_additions": constant_additions(scripts_zip, bundled_scripts, scripts, codes=codes, strict=False)},
        {"cutoff": cutoff, "statuses": dict(Counter(statuses.values())), "unresolved_cards": {
            str(cid): status for cid, status in statuses.items() if status not in {"bundled", "staged"}},
         "shared_script_differences": library_changes, "products": products},
    )


def constant_pairs(scripts_zip, bundled_scripts):
    _, shared = archive_scripts(scripts_zip)
    for filename in CONSTANT_FILES:
        current = bundled_scripts[filename]
        installed = dict(CONSTANT.findall(current))
        upstream = dict(CONSTANT.findall(scripts_zip.read(shared[filename]).decode("utf-8-sig")))
        yield filename, installed, upstream


def safe_code_update(key, previous, current, codes):
    # Replace a dead prerelease passcode only when its final ID is in the engine.
    return (key.startswith(("CARD_", "EFFECT_")) and int(previous, 0) >= 100000000
            and int(previous, 0) not in codes and int(current, 0) in codes)


def constant_additions(scripts_zip, bundled_scripts, card_scripts, *, codes=frozenset(), strict=True):
    lua = "\n".join(card_scripts.values())
    names = set(SYMBOL.findall(lua))
    result = {}
    for filename, installed, upstream in constant_pairs(scripts_zip, bundled_scripts):
        changed = {key for key in names & installed.keys() & upstream.keys()
                   if int(installed[key], 0) != int(upstream[key], 0)}
        updates = {key for key in changed if safe_code_update(key, installed[key], upstream[key], codes)}
        if strict and changed - updates:
            raise ValueError(f"{filename} has conflicting constants required by this product: {', '.join(sorted(changed - updates))}")
        added = sorted(updates | (names & (upstream.keys() - installed.keys())))
        if added:
            result[filename] = "\n" + "\n".join(f"{key} = {upstream[key]}" for key in added) + "\n"
    if ".LimitParams(" in lua and "function Auxiliary.LimitParams(" not in bundled_scripts["utility.lua"]:
        _, shared = archive_scripts(scripts_zip)
        utility = scripts_zip.read(shared["utility.lua"]).decode("utf-8-sig")
        helper = re.search(r"^function Auxiliary\.LimitParams\(.*?^end\s*$", utility, re.M | re.S)
        if not helper:
            raise ValueError("The supplied utility.lua does not contain Auxiliary.LimitParams")
        result["utility.lua"] = "\n" + helper[0].rstrip() + "\n"
    return result


def dated_card(row, facts, data):
    return dict(id=row[0], name=row[9], desc=row[10], strings=list(row[11:]),
                data=data, type=facts.get("type") or "", race=facts.get("race") or "",
                attribute=facts.get("attribute") or "", archetype=facts.get("archetype") or "",
                releases=facts["releases"], level=data["level"], atk=data["attack"],
                defense=data["defense"], date=min(facts["releases"].values()))


def prepare_glorious_victors(snapshot, overlay, report, db_zip, scripts_zip, engine, bundled_scripts, probe):
    product = next(row for row in snapshot["products"] if row["name"].casefold() == "glorious victors")
    reference = next(row for row in snapshot["product_references"] if row["name"] == "Glorious Victors")
    coverage = next(item for item in report["products"] if item["id"] == product["id"])
    members = set(product["cards"])
    staged = set(map(int, overlay["engine_data"])) & members
    if (probe.get("overlay_sha256") != sha256(encoded(overlay)).hexdigest()
            or coverage["unresolved"] or len(members) != reference["listed_cards"]
            or not staged <= set(probe["passed"])):
        raise ValueError("Glorious Victors is missing a dated card or a successful WASM registration")
    rows = {row[0]: row for _, records in archive_databases(db_zip) for row in records if row[0] in members}
    snapshot_cards = {card["id"]: card for card in snapshot["cards"] if card["id"] in members}
    cards = []
    for cid in sorted(members):
        row = rows[cid]
        facts = snapshot_cards[cid]
        data = overlay["engine_data"].get(str(cid)) or engine[str(cid)]
        cards.append(dated_card(row, facts, data))
    common = sorted({printing["card"] for printing in product["printings"]
                     if printing["rarity"].casefold() in {"common", "rare"}})
    pack = {
        "id": "GEN-GLVI", "name": product["name"], "date": reference["date"], "rules": 5, "round": 8,
        "style": "Ritual", "common": common, "rare": sorted(members - set(common)),
        "starter": [84512726, 10007434, 9762295, 46273941, 72278590, 10884847, 39111158],
        "enemy": [84512726, 10007434, 46273941, 72278590, 10884847, 47095439, 39111158],
        "enemyExtra": [],
    }
    selected_scripts = {name: script for name, script in overlay["scripts"].items()
                        if int(SCRIPT.fullmatch(name)[1]) in staged}
    return {
        "pack": pack, "cards": cards,
        "engine_data": {str(cid): overlay["engine_data"][str(cid)] for cid in sorted(staged)},
        "scripts": selected_scripts, "constant_additions": constant_additions(
            scripts_zip, bundled_scripts, selected_scripts, codes={int(cid) for cid in engine} | staged),
        "source": reference["checklist"],
    }


def normal_starter(card):
    flags = card["data"]["type"]
    return bool(flags & 1) and not flags & (EXTRA_TYPES | 0x80 | 0x2000000) and (
        1 <= card["level"] <= 4 and "cannot be normal summoned" not in card["desc"].lower()
    )


def unique_by_name(ids, cards):
    unique = {}
    for cid in ids:
        if cid in cards:
            unique.setdefault(cards[cid]["name"].casefold(), cid)
    return list(unique.values())


def product_pack(product, cards, aliases, local_date=None):
    ids = unique_by_name(sorted({aliases.get(cid, cid) for cid in product["cards"]}), cards)
    if len(ids) < 9:
        return None
    commons = {aliases.get(p["card"], p["card"]) for p in product["printings"]
               if p["rarity"].casefold() in {"common", "rare"}}
    starters = [cid for cid in ids if normal_starter(cards[cid])]
    day = local_date or product["date"]
    year = int(day[:4])
    round_index = next((idx for idx, cutoff in enumerate((2003, 2005, 2007, 2010, 2013, 2016, 2019, 2022)) if year <= cutoff), 8)
    rules = max((4 if flags & LINK else 3 if flags & PENDULUM else 2 if flags & (0x2000 | 0x800000) else 1
                 for flags in (cards[cid]["data"]["type"] for cid in ids)), default=1)
    return {
        "id": "CAT-" + sha256(product["id"].encode()).hexdigest()[:16],
        "source_product": product["id"], "name": product["name"], "date": day,
        "source_date": product["date"],
        "region": "EN" if product["region"] == "TCG" else "JP",
        "rules": rules, "round": round_index, "style": "Ritual", "size": 9,
        "common": [cid for cid in ids if cid in commons], "rare": [cid for cid in ids if cid not in commons],
        "starter": starters[:5], "enemy": [], "enemyExtra": [], "shop_only": not starters,
        "catalog_product": True, "source_members": len(product["cards"]), "eligible_members": len(ids),
    }


def verified_reprint_aliases(excluded, rows, catalog, can_use):
    """Canonicalize verified reprints, retaining the original passcode in provenance."""
    aliases = {}
    for cid in excluded:
        row = rows.get(cid)
        target = rows.get(row[1]) if row and can_use(row[1]) else None
        if not target or row[2:9] != target[2:9] or row[9].casefold() != target[9].casefold():
            continue
        konami = catalog[cid].get("konami_id")
        target_konami = catalog.get(target[0], {}).get("konami_id")
        if konami and (not target_konami or konami == target_konami):
            aliases[cid] = target[0]
    return aliases


def prepare_full_catalog(snapshot, overlay, db_zip, scripts_zip, engine, bundled_rows, bundled_scripts, probe,
                         *, recovered=None):
    if probe.get("overlay_sha256") != sha256(encoded(overlay)).hexdigest():
        raise ValueError("The WASM probe does not match the staged engine data")
    cutoff = min(snapshot["through"], snapshot["observed"])
    local_rows = {row[0]: row for row in bundled_rows}
    local_types = {cid: row[3] for cid, row in local_rows.items()}
    remote_rows = {row[0]: row for _, records in archive_databases(db_zip) for row in records}
    recovered_rows = {cid: entry[0] for cid, entry in (recovered or {}).items() if cid not in remote_rows}
    remote_rows.update(recovered_rows)
    staged = set(probe["passed"]) & {int(cid) for cid in overlay["engine_data"]}
    codes = {int(cid) for cid in engine} | staged
    clashes = {key for _, old, new in constant_pairs(scripts_zip, bundled_scripts)
               for key in old.keys() & new.keys() if int(old[key], 0) != int(new[key], 0)
               and not safe_code_update(key, old[key], new[key], codes)}
    held = {int(match[1]) for name, lua in overlay["scripts"].items()
            if (match := SCRIPT.fullmatch(name)) and clashes.intersection(SYMBOL.findall(lua))}
    cards, added, reasons = {}, {}, {}
    catalog = {facts["id"]: facts for facts in snapshot["cards"]}
    for facts in snapshot["cards"]:
        if facts["format"] != "standard" or not any(day <= cutoff for day in facts["releases"].values()):
            continue
        cid = facts["id"]
        if facts.get("type") in {"Skill Card", "Match Winner"}:
            reasons[str(cid)] = "outside-standard-gameplay"
            continue
        if recognized_bundle(cid, engine, local_types, bundled_scripts):
            row, data = remote_rows.get(cid, local_rows[cid]), engine[str(cid)]
        elif cid in staged and cid not in held:
            row = remote_rows[cid]
            data = added[str(cid)] = overlay["engine_data"][str(cid)]
        else:
            reasons[str(cid)] = ("upstream-constant-conflict" if cid in held else
                                 "wasm-registration-failure" if str(cid) in probe["failures"] else
                                 "missing-or-unverified-engine-record")
            continue
        if int(data["type"]) & TOKEN:
            reasons[str(cid)] = "token"
            continue
        if cid in recovered_rows:
            facts = dict(facts, releases={**facts["releases"], "TCG": BETB_RELEASE})
        cards[cid] = dated_card(row, facts, data)
    def can_use_alias_target(cid):
        return cid in cards or recognized_bundle(cid, engine, local_types, bundled_scripts)

    aliases = verified_reprint_aliases((int(cid) for cid, reason in reasons.items()
                                       if reason == "missing-or-unverified-engine-record"),
                                      remote_rows, catalog, can_use_alias_target)
    for cid, target in aliases.items():
        reasons.pop(str(cid))
        if target not in cards:
            cards[target] = dict(dated_card(remote_rows[target], catalog[cid], engine[str(target)]),
                                 catalog_id=cid)
    scripts = {name: lua for name, lua in overlay["scripts"].items() if SCRIPT.fullmatch(name)[1] in added}
    release_dates = {(row["region"], row["name"].casefold()): row["date"] for row in snapshot.get("product_references", [])}
    packs = []
    for product in snapshot["products"]:
        local_date = release_dates.get((product["region"], product["name"].casefold()))
        if (local_date or product["date"]) <= cutoff and (pack := product_pack(product, cards, aliases, local_date)):
            packs.append(pack)
    packs.sort(key=lambda pack: (pack["date"], pack["name"], pack["id"]))
    return {
        "schema": 1, "cutoff": cutoff, "cards": list(cards.values()), "packs": packs,
        "engine_data": added, "scripts": scripts, "reprint_aliases": aliases,
        "constant_additions": constant_additions(scripts_zip, bundled_scripts, scripts, codes=codes),
        "coverage": {
            "eligible": len(cards), "products": len(packs), "staged": len(added), "matched_reprint_aliases": len(aliases),
            "cards_in_products": len({cid for pack in packs for cid in pack["common"] + pack["rare"]}),
            "excluded": dict(Counter(reasons.values())), "excluded_cards": reasons,
        },
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--database", type=Path, required=True)
    parser.add_argument("--scripts", type=Path, required=True)
    parser.add_argument("--catalog", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--recovery-sources", type=Path, metavar="DIRECTORY")
    parser.add_argument("--prepare-glorious-victors", type=Path, metavar="WASM_PROBE")
    parser.add_argument("--prepare-full-catalog", type=Path, metavar="WASM_PROBE")
    parser.add_argument("--production-output", type=Path, metavar="COMPRESSED_CATALOG")
    args = parser.parse_args()
    web = ROOT / "android/web"
    bundled = ROOT / "runtime/expansions/cards.cdb"
    with sqlite3.connect(bundled.as_uri() + "?mode=ro", uri=True) as db:
        bundled_rows = db.execute(CARD_ROWS).fetchall()
    bundled_types = {row[0]: row[3] for row in bundled_rows}
    snapshot = load_revision(args.catalog)
    engine = read_json(web / "engine-data.json")
    bundled_scripts = read_json(web / "scripts.json")
    recovered = None
    if args.recovery_sources:
        cutoff = min(snapshot["through"], snapshot["observed"])
        cards = {card["id"]: card for card in snapshot["cards"] if card["format"] == "standard"
                 and any(day <= cutoff for day in card["releases"].values())}
        recovered = beyond_the_brave(args.recovery_sources, cards, cutoff)
    with ZipFile(args.database) as database, ZipFile(args.scripts) as scripts:
        overlay, report = stage(snapshot, engine, bundled_types, bundled_scripts, database, scripts,
                                recovered=recovered)
        if args.prepare_glorious_victors:
            candidate = prepare_glorious_victors(snapshot, overlay, report, database, scripts, engine, bundled_scripts,
                                                 read_json(args.prepare_glorious_victors))
        else:
            candidate = None
        if args.prepare_full_catalog:
            full = prepare_full_catalog(snapshot, overlay, database, scripts, engine, bundled_rows, bundled_scripts,
                                        read_json(args.prepare_full_catalog), recovered=recovered)
        else:
            full = None
    report["inputs"] = {key: sha256(path.read_bytes()).hexdigest()
                        for key, path in {"database": args.database, "scripts": args.scripts}.items()}
    args.output.mkdir(parents=True, exist_ok=True)
    write_bytes(args.output / "overlay.json", encoded(overlay))
    write_bytes(args.output / "coverage.json", encoded(report))
    if candidate:
        write_bytes(args.output / "glorious-victors.json", encoded(candidate))
        if args.production_output:
            write_bytes(args.production_output.with_name("generations-glorious-victors.json.gz"),
                        gzip.compress(encoded(candidate), mtime=0))
    if full:
        write_bytes(args.output / "full-catalog.json", encoded(full))
        if args.production_output:
            write_bytes(args.production_output, gzip.compress(encoded(full), mtime=0))
        print(json.dumps({key: value for key, value in full["coverage"].items() if key != "excluded_cards"}, sort_keys=True))
    print(json.dumps(report["statuses"], sort_keys=True))


if __name__ == "__main__":
    main()
