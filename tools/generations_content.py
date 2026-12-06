"""Build and audit local Generations catalog snapshots. See CONTENT_AUTHORING.md."""

import argparse
import hashlib
import json
import sqlite3
import sys
from urllib.parse import urlsplit
from urllib.request import Request, urlopen
from collections import Counter
from datetime import date
from pathlib import Path

from safe_write import write_bytes

ROOT = Path(__file__).resolve().parents[1]
SCHEMA = 1
REGIONS = {"TCG", "OCG"}
KINDS = ("cards", "products", "product_references", "decks", "banlists")
EXTRA_TYPES = 0x40 | 0x2000 | 0x800000 | 0x4000000
MECHANICS = {
    "Fusion": 0x40, "Ritual": 0x80, "Synchro": 0x2000, "Xyz": 0x800000,
    "Pendulum": 0x1000000, "Link": 0x4000000, "Token": 0x4000,
}


def read_json(path):
    return json.loads(path.read_text(encoding="utf-8-sig"))


def encoded(value):
    return (json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":")) + "\n").encode()


def digest(blob):
    return hashlib.sha256(blob).hexdigest()


def iso(value):
    if not isinstance(value, str) or date.fromisoformat(value).isoformat() != value:
        raise ValueError(f"Expected YYYY-MM-DD, received {value!r}")
    return value


def valid_card_id(value):
    return type(value) is int and 0 < value <= 0xffffffff


def distinct_rows(rows, label):
    indexed = {}
    if not isinstance(rows, list):
        raise ValueError(f"{label}: expected a list")
    for row in rows:
        if not isinstance(row, dict):
            raise ValueError(f"{label}: rows must be objects")
        key = row.get("id")
        valid = valid_card_id(key) if label == "cards" else isinstance(key, str) and bool(key.strip())
        if not valid or key in indexed:
            raise ValueError(f"{label}: invalid or duplicate ID {key!r}")
        indexed[key] = row
    return indexed


def adapt_ygoprodeck(card_response, set_response):
    """Extract catalog facts from saved v7 responses without copying effect text or images."""
    if not isinstance(card_response, dict) or not isinstance(card_response.get("data"), list):
        raise ValueError("Expected a YGOPRODeck /cardinfo.php?misc=yes response")
    if not isinstance(set_response, list):
        raise ValueError("Expected a YGOPRODeck /cardsets.php response")
    cards, printings = [], {}
    for card_id, raw in distinct_rows(card_response["data"], "cards").items():
        misc = raw.get("misc_info") or [{}]
        if not isinstance(misc, list) or len(misc) != 1 or not isinstance(misc[0], dict):
            raise ValueError(f"YGOPRODeck card {card_id}: unexpected misc_info")
        info = misc[0]
        fields = {"TCG": "tcg_date", "OCG": "ocg_date"}
        releases = {region: iso(info[key]) for region, key in fields.items() if info.get(key)}
        formats = {value.casefold() for value in info.get("formats") or []}
        if raw.get("type") == "Token":
            kind = "token"
        elif releases or formats.intersection({"tcg", "ocg"}):
            kind = "standard"
        elif "rush duel" in formats:
            kind = "rush"
        else:
            kind = "unofficial"
        facts = ("name", "type", "race", "attribute", "level", "scale", "atk", "def",
                 "linkval", "linkmarkers", "archetype")
        row = {field: raw[field] for field in facts if field in raw}
        row.update(id=card_id, format=kind, releases=releases)
        if info.get("konami_id"):
            row["konami_id"] = info["konami_id"]
        cards.append(row)
        if kind != "standard" or "TCG" not in releases:
            continue
        for printing in raw.get("card_sets", []):
            fact = {"card": card_id, "code": printing["set_code"], "rarity": printing.get("set_rarity", "")}
            printings.setdefault(printing["set_name"], []).append((releases["TCG"], fact))
    groups = Counter((row["set_name"], row["set_code"]) for row in set_response if row.get("tcg_date"))
    shared_keys = Counter((row["set_code"], row["tcg_date"]) for row in set_response if row.get("tcg_date"))
    products, skipped = [], []
    for raw in set_response:
        name, code = raw["set_name"], raw["set_code"]
        if not raw.get("tcg_date") or groups[name, code] != 1:
            skipped.append({"name": name, "code": code, "reason": "missing date or ambiguous set code"})
            continue
        released = iso(raw["tcg_date"])
        entries = {(row["card"], row["code"], row["rarity"]): row for first, row in printings.get(name, [])
                   if first <= released and row["code"].split("-", 1)[0] == code}
        members = sorted({card for card, _, _ in entries})
        if not members:
            skipped.append({"name": name, "code": code, "reason": "no eligible printing matched"})
            continue
        product_id = f"TCG:{code}:{released}"
        if shared_keys[code, released] > 1:
            product_id += ":" + digest(name.encode("utf-8"))[:12]
        products.append({
            "id": product_id, "region": "TCG", "date": released, "name": name,
            "cards": members, "reported_printing_count": raw.get("num_of_cards"),
            "printings": [row for _, row in sorted(entries.items())],
        })
    return {
        "schema": SCHEMA, "cards": cards, "products": products, "unmatched_products": skipped,
        "source": "https://ygoprodeck.com/api-guide/",
    }


def fetch_ygoprodeck():
    def fetch(endpoint):
        request = Request("https://db.ygoprodeck.com/api/v7/" + endpoint,
                          headers={"Accept": "application/json", "User-Agent": "RogueDuelistContent/1"})
        with urlopen(request, timeout=45) as response:
            return json.load(response)

    return adapt_ygoprodeck(fetch("cardinfo.php?misc=yes"), fetch("cardsets.php"))


def bundled_source(root):
    """Collect existing engine facts and dated Classic printing evidence without card text."""
    paths = {
        "engine": root / "runtime/expansions/cards.cdb",
        "classic_cards": root / "data/era-cards.json",
        "classic_packs": root / "data/packs.json",
        "pack_merges": root / "data/pack-merges.json",
        "printing_archive": root / "data/sources/era-expansion-2005.json",
    }
    classic_rows = distinct_rows(read_json(paths["classic_cards"]), "cards")
    merged_ids = {row["canonical"] for row in read_json(paths["pack_merges"])}
    archive = read_json(paths["printing_archive"])
    regions = {"EN": "TCG", "JP": "OCG"}
    cards = {}
    with sqlite3.connect(paths["engine"].as_uri() + "?mode=ro", uri=True) as db:
        db.row_factory = sqlite3.Row
        rows = db.execute(
            'SELECT datas.id, ot, alias, setcode, type, atk, def, level, race, attribute, texts.name '
            'FROM datas LEFT JOIN texts ON datas.id = texts.id WHERE ot IN (1, 2, 3) ORDER BY datas.id'
        )
        for row in rows:
            card_id = row["id"]
            flags = row["type"]
            raw_level = row["level"]
            facts = {
                "name": row["name"], "type": flags, "alias": row["alias"],
                "setcodes": [value for shift in (0, 16, 32, 48) if (value := (row["setcode"] >> shift) & 0xffff)],
                "level": raw_level & 0xff, "atk": row["atk"],
                "race": str(row["race"] & 0xffffffffffffffff), "attribute": row["attribute"],
                "regions": [region for mask, region in ((1, "OCG"), (2, "TCG")) if row["ot"] & mask],
            }
            if flags & MECHANICS["Link"]:
                facts["link_rating"] = raw_level & 0xff
                facts["link_marker"] = row["def"]
            else:
                facts["def"] = row["def"]
            if flags & MECHANICS["Pendulum"]:
                facts["left_scale"] = (raw_level >> 24) & 0xff
                facts["right_scale"] = (raw_level >> 16) & 0xff
            cards[card_id] = {
                "id": card_id, "format": "token" if flags & MECHANICS["Token"] else "standard",
                "releases": {}, "engine_observations": facts,
            }
            recorded = classic_rows.get(card_id, {}).get("date")
            if recorded:
                cards[card_id]["classic_recorded_date"] = iso(recorded)

    def record_printing(card_id, region, printed):
        card = cards.get(card_id)
        if not card or card["format"] != "standard":
            return False
        dates = card.setdefault("regional_printed_by", {})
        dates[region] = min(dates.get(region, printed), printed)
        return True

    # The archive records both original regional checklists and corroborating printings
    # that never became a gameplay pack. A dated printing is an upper bound on first release.
    for card_id, printings in archive["provenance"].items():
        for printing in printings:
            if region := regions.get(printing["locale"].upper()):
                record_printing(int(card_id), region, iso(printing["date"]))
    packaged = [row for row in read_json(paths["classic_packs"]) if row["id"] not in merged_ids]
    editions = {row["id"]: row for row in packaged if row.get("date") and row.get("region") in regions}
    editions.update({row["id"]: row for row in archive["new_packs"]})
    products, skipped = [], []
    for product_id, row in sorted(editions.items()):
        region = regions[row["region"]]
        printed = iso(row["date"])
        # Use the regional pools only. Gameplay-only starter support and aliases
        # merged across regions cannot establish a physical printing.
        members = sorted(set(row["common"]) | set(row["rare"]))
        known = [card_id for card_id in members if record_printing(card_id, region, printed)]
        missing = sorted(set(members) - set(known))
        if missing:
            skipped.append({"product": product_id, "unmatched_card_ids": missing})
        if known:
            product = {
                "id": f"bundled:{product_id}", "region": region, "date": printed, "name": row["name"],
                "cards": known, "evidence": "repository-printing-observation",
                "repository_pack_id": product_id,
            }
            if row.get("code"):
                product["set_code"] = row["code"]
            if row.get("source_set"):
                product["source_set"] = row["source_set"]
            products.append(product)
    return {
        "schema": SCHEMA, "cards": list(cards.values()), "products": products, "unmatched_products": skipped,
        "source_files": {str(path.relative_to(root).as_posix()): digest(path.read_bytes()) for path in paths.values()},
    }


def read_ydk(path):
    deck = {"main": [], "extra": [], "side": []}
    sections = {"#main": "main", "#extra": "extra", "!side": "side"}
    seen = set()
    current = None
    for line in path.read_text(encoding="utf-8-sig").splitlines():
        line = line.strip()
        if line in sections:
            current = sections[line]
            if current in seen:
                raise ValueError(f"{path.name}: repeated {current} section")
            seen.add(current)
        elif line and not line.startswith("#"):
            if current is None or not line.isascii() or not line.isdecimal() or not valid_card_id(int(line)):
                raise ValueError(f"{path.name}: invalid deck entry {line!r}")
            deck[current].append(int(line))
    if "main" not in seen:
        raise ValueError(f"{path.name}: missing #main section")
    return deck


def read_lflist(path):
    limits = {}
    section = False
    for line in path.read_text(encoding="utf-8-sig").splitlines():
        line = line.strip()
        if not line or line.startswith("#"):
            continue
        if line.startswith("!"):
            if section:
                raise ValueError(f"{path.name}: pass a file with one banlist")
            section = True
            continue
        fields = line.split()
        if len(fields) < 2 or not all(field.isascii() and field.isdecimal() for field in fields[:2]):
            raise ValueError(f"{path.name}: expected a blacklist row containing a card ID and limit")
        number, count = map(int, fields[:2])
        key = str(number)
        if key in limits or not valid_card_id(number) or not 0 <= count <= 3:
            raise ValueError(f"{path.name}: invalid or duplicate limit for {key}")
        limits[key] = count
    if not limits:
        raise ValueError(f"{path.name}: empty blacklist")
    return limits


def write_source(path, payload):
    path.parent.mkdir(parents=True, exist_ok=True)
    write_bytes(path, encoded(payload))


def is_https_url(value):
    if not isinstance(value, str):
        return False
    url = urlsplit(value)
    return url.scheme == "https" and bool(url.hostname) and not (url.username or url.password)


def merge_card_facts(previous, row):
    result = {**previous, **row}
    for field in previous.keys() & row.keys():
        if field == "releases":
            first, other = previous[field], row[field]
            if not isinstance(first, dict) or not isinstance(other, dict):
                raise ValueError("invalid regional release fields")
            for region in first.keys() & other.keys():
                if first[region] != other[region]:
                    raise ValueError(f"conflicting {region} release dates")
            result[field] = {**first, **other}
        elif field == "regional_printed_by":
            first, other = previous[field], row[field]
            if not isinstance(first, dict) or not isinstance(other, dict):
                raise ValueError("invalid printing observations")
            result[field] = {**first, **other}
            for region in first.keys() & other.keys():
                result[field][region] = min(iso(first[region]), iso(other[region]))
        elif previous[field] != row[field]:
            raise ValueError(f"conflicting {field} values")
    return result


def normalize(sources, through, observed):
    combined = {kind: {} for kind in KINDS}
    provenance = {kind: {} for kind in KINDS}
    for source, payload in sources:
        if not isinstance(payload, dict) or payload.get("schema") != SCHEMA:
            raise ValueError(f"{source}: expected catalog schema {SCHEMA}")
        for kind in KINDS:
            for key, row in distinct_rows(payload.get(kind, []), kind).items():
                if kind == "product_references":
                    row = dict(row, source=row.get("source", payload.get("source")))
                previous = combined[kind].get(key)
                if previous is not None and previous != row:
                    old = ", ".join(provenance[kind][key])
                    if kind != "cards":
                        raise ValueError(f"{kind}/{key}: conflicting definitions in {old} and {source}")
                    try:
                        row = merge_card_facts(previous, row)
                    except ValueError as error:
                        raise ValueError(f"{kind}/{key}: {error} in {old} and {source}") from error
                combined[kind][key] = row
                provenance[kind].setdefault(key, []).append(source)
    for key, card in combined["cards"].items():
        releases = card.get("releases")
        if not isinstance(releases, dict) or not releases.keys() <= REGIONS:
            raise ValueError(f"cards/{key}: releases must map TCG or OCG to a date")
        for value in releases.values():
            iso(value)
        printed = card.get("regional_printed_by", {})
        if not isinstance(printed, dict) or not printed.keys() <= REGIONS:
            raise ValueError(f"cards/{key}: regional_printed_by must map TCG or OCG to a date")
        for region, value in printed.items():
            iso(value)
            if region in releases and releases[region] > value:
                raise ValueError(f"cards/{key}: {region} release is later than dated printing evidence")
        if card.get("format") not in {"standard", "rush", "unofficial", "custom", "token"}:
            raise ValueError(f"cards/{key}: invalid format")
    for kind in ("products", "product_references", "decks", "banlists"):
        for key, row in combined[kind].items():
            if row.get("region") not in REGIONS:
                raise ValueError(f"{kind}/{key}: invalid region")
            iso(row.get("date"))
    for key, reference in combined["product_references"].items():
        if not is_https_url(reference.get("source")):
            raise ValueError(f"product_references/{key}: expected an HTTPS source URL")
        if not all(isinstance(reference.get(field), str) and reference[field].strip()
                   for field in ("name", "market")):
            raise ValueError(f"product_references/{key}: missing name or market")
        if "cards" in reference:
            raise ValueError(f"product_references/{key}: use products for confirmed card membership")
        if "checklist" in reference and not is_https_url(reference["checklist"]):
            raise ValueError(f"product_references/{key}: expected an HTTPS checklist URL")
        if "listed_cards" in reference and (type(reference["listed_cards"]) is not int or reference["listed_cards"] <= 0):
            raise ValueError(f"product_references/{key}: invalid listed card count")
    for key, product in combined["products"].items():
        members = product.get("cards")
        if (not isinstance(members, list) or not members
                or not all(valid_card_id(card) and card in combined["cards"] for card in members)
                or len(set(members)) != len(members)):
            raise ValueError(f"products/{key}: card IDs must be unique and present in the catalog")
        for card_id in members:
            card = combined["cards"][card_id]
            release = card["releases"].get(product["region"])
            if product.get("evidence") == "repository-printing-observation":
                release = release or card.get("regional_printed_by", {}).get(product["region"])
            if card["format"] != "standard" or not release or release > product["date"]:
                raise ValueError(f"products/{key}: {card_id} is unavailable on the product date")
        printings = product.get("printings", [])
        if not isinstance(printings, list):
            raise ValueError(f"products/{key}: printings must be a list")
        member_ids = set(members)
        printing_keys = set()
        for printing in printings:
            if (not isinstance(printing, dict) or not valid_card_id(printing.get("card"))
                    or printing["card"] not in member_ids or not isinstance(printing.get("code"), str)
                    or not printing["code"].strip() or not isinstance(printing.get("rarity"), str)):
                raise ValueError(f"products/{key}: invalid printing")
            identity = (printing["card"], printing["code"], printing["rarity"])
            if identity in printing_keys:
                raise ValueError(f"products/{key}: duplicate printing {identity}")
            printing_keys.add(identity)
    for key, banlist in combined["banlists"].items():
        limits = banlist.get("limits")
        if not isinstance(limits, dict):
            raise ValueError(f"banlists/{key}: expected a limits mapping")
        for card, limit in limits.items():
            if (not card.isascii() or not card.isdecimal() or str(int(card)) != card
                    or int(card) not in combined["cards"] or type(limit) is not int or not 0 <= limit <= 3):
                raise ValueError(f"banlists/{key}: invalid card ID or copy limit {card!r}")
    for key, deck in combined["decks"].items():
        banlist_id = deck.get("banlist")
        banlist = combined["banlists"].get(banlist_id) if isinstance(banlist_id, str) else None
        if "banlist" in deck and (not banlist or banlist["region"] != deck["region"]
                                   or banlist["date"] > deck["date"]):
            raise ValueError(f"decks/{key}: banlist is unavailable for this date and region")
        copies = Counter()
        for zone, minimum, maximum in (("main", 40, 60), ("extra", 0, 15), ("side", 0, 15)):
            ids = deck.get(zone, [])
            if not isinstance(ids, list) or not minimum <= len(ids) <= maximum:
                raise ValueError(f"decks/{key}: invalid {zone} deck size")
            for card_id in ids:
                card = combined["cards"].get(card_id) if valid_card_id(card_id) else None
                region_date = first_known_availability(card, deck["region"]) if card else None
                if not card or card["format"] != "standard" or not region_date or region_date > deck["date"]:
                    raise ValueError(f"decks/{key}: {card_id!r} is unavailable in {deck['region']}")
                copies[card_id] += 1
        limits = banlist["limits"] if banlist else {}
        for card_id, count in copies.items():
            if count > limits.get(str(card_id), 3):
                raise ValueError(f"decks/{key}: {card_id} exceeds its copy limit")
    return {
        "schema": SCHEMA, "through": through, "observed": observed,
        "sources": {name: digest(encoded(payload)) for name, payload in sources},
        "unmatched_products": {name: payload["unmatched_products"] for name, payload in sources
                               if payload.get("unmatched_products")},
        **{kind: [dict(row, sources=sorted(provenance[kind][key]))
                  for key, row in sorted(combined[kind].items())] for kind in KINDS},
    }


def engine_inventory(root):
    path = root / "runtime/expansions/cards.cdb"
    with sqlite3.connect(path.as_uri() + "?mode=ro", uri=True) as db:
        # OCG and TCG applicability are flags. Do not treat the separate Rush CDB as standard.
        types = dict(db.execute("SELECT id, type FROM datas WHERE ot IN (1, 2, 3)"))
    web = root / "android/web"
    scripts = read_json(web / "scripts.json")
    data = read_json(web / "engine-data.json")
    return types, data, scripts


def engine_status(card_id, types, data, scripts):
    if card_id not in types:
        return "missing-standard-cdb"
    row = data.get(str(card_id))
    if not row:
        return "missing-web-engine-row"
    flags = types[card_id]
    if flags != row.get("type"):
        return "engine-type-mismatch"
    if f"c{card_id}.lua" not in scripts:
        if flags & 0x11 != 0x11 or flags & 0x1000020:
            return "missing-direct-script"
        return "engine-row-normal-monster"
    return "engine-row-and-direct-script"


def first_known_availability(card, region):
    return card["releases"].get(region) or card.get("regional_printed_by", {}).get(region)


def availability(card, cutoff):
    if card["format"] != "standard":
        return card["format"]
    if any(released <= cutoff for released in card["releases"].values()):
        return "eligible"
    printed = card.get("regional_printed_by", {})
    if any(observed <= cutoff for observed in printed.values()):
        return "printing-observed"
    return "after-cutoff" if card["releases"] or printed else "no-regional-date"


def product_reference_summary(snapshot, cutoff):
    def key(row):
        name = row.get("name")
        return row["region"], row["date"], name.casefold().replace("’", "'") if isinstance(name, str) else ""

    products = {}
    for row in snapshot["products"]:
        products.setdefault(key(row), []).append(row["id"])
    matches = []
    for row in snapshot.get("product_references", []):
        if row["date"] <= cutoff:
            linked = sorted(products.get(key(row), []))
            status = "catalog-match" if linked else "reference-only"
            matches.append(dict(row, catalog_products=linked, membership_status=status))
    return sorted(matches, key=lambda row: (row["date"], row["id"]))


def report(snapshot, root, baseline=False):
    types, data, scripts = engine_inventory(root)
    legacy = read_json(root / "data/era-cards.json")
    legacy_ids = {row["id"] for row in legacy}
    cutoff = min(snapshot["through"], snapshot["observed"])
    inventory = Counter()
    mechanics = {}
    cards = []
    for card in snapshot["cards"]:
        card_id = card["id"]
        cards.append({
            "id": card_id, "availability": availability(card, cutoff),
            "compatibility": engine_status(card_id, types, data, scripts),
            "in_classic_catalog": card_id in legacy_ids,
            "released_regions": {region: released for region, released in card["releases"].items()
                                 if released <= cutoff},
            "observed_printings": {region: printed for region, printed in card.get("regional_printed_by", {}).items()
                                   if printed <= cutoff},
        })
    for card_id in sorted(types):
        status = engine_status(card_id, types, data, scripts)
        inventory[status] += 1
        if baseline:
            cards.append({
                "id": card_id, "availability": "token" if types[card_id] & MECHANICS["Token"] else "no-regional-date",
                "compatibility": status, "in_classic_catalog": card_id in legacy_ids, "released_regions": {},
            })
    for name, flag in MECHANICS.items():
        ids = {key for key, flags in types.items() if flags & flag}
        mechanics[name] = {"standard_cdb": len(ids), "web_rows": sum(str(i) in data for i in ids),
                           "classic_catalog": len(ids & legacy_ids)}
    deck_issues = {}
    for deck in snapshot["decks"]:
        issues = []
        for zone in ("main", "extra", "side"):
            for card_id in sorted(set(deck.get(zone, []))):
                status = engine_status(card_id, types, data, scripts)
                if not status.startswith("engine-row-"):
                    issues.append(f"{zone}: {card_id} ({status})")
                if card_id in types and zone != "side" and (zone == "extra") != bool(types[card_id] & EXTRA_TYPES):
                    issues.append(f"{zone}: {card_id} is in the wrong deck zone")
        if issues:
            deck_issues[deck["id"]] = issues
    yearly = {region: dict(sorted(Counter(card["released_regions"][region][:4]
                                              for card in cards if region in card["released_regions"]
                                              and card["availability"] == "eligible").items()))
              for region in sorted(REGIONS)}
    printing_counts = {region: sum(region in card.get("observed_printings", {}) for card in cards)
                       for region in sorted(REGIONS)}
    product_references = product_reference_summary(snapshot, cutoff)
    return {
        "through": snapshot["through"], "observed": snapshot["observed"], "effective_cutoff": cutoff,
        "classic_catalog_cards": len(legacy_ids),
        "classic_recorded_dates_by_year": dict(sorted(Counter(card["date"][:4] if card.get("date") else "undated"
                                                               for card in legacy).items())),
        "classic_pack_definitions": len(read_json(root / "data/packs.json")),
        "standard_cdb_rows": len(types), "standard_cdb_compatibility": dict(inventory),
        "mechanics": mechanics, "catalog_availability": dict(Counter(c["availability"] for c in cards)),
        "eligible_by_year_and_region": yearly,
        "observed_printing_cards_by_region": printing_counts,
        "catalog_cards": cards,
        "products_in_scope": sum(row["date"] <= cutoff for row in snapshot["products"]),
        "product_references_in_scope": len(product_references),
        "product_references_by_year": dict(Counter(row["date"][:4] for row in product_references)),
        "product_references_by_membership": dict(Counter(row["membership_status"] for row in product_references)),
        "product_references": product_references,
        "unmatched_products": snapshot.get("unmatched_products", {}),
        "decks_in_scope": sum(row["date"] <= cutoff for row in snapshot["decks"]),
        "banlists_in_scope": sum(row["date"] <= cutoff for row in snapshot["banlists"]),
        "deck_compatibility_issues": deck_issues,
    }


def revision_path(cache, revision):
    if len(revision) != 64 or any(c not in "0123456789abcdef" for c in revision):
        raise ValueError(f"Invalid snapshot revision {revision!r}")
    return cache / "snapshots" / f"{revision}.json"


def load_revision(cache, revision=None):
    revision = revision or (cache / "current").read_text(encoding="utf-8").strip()
    blob = revision_path(cache, revision).read_bytes()
    if digest(blob) != revision:
        raise ValueError(f"Snapshot {revision} failed hash verification")
    return json.loads(blob)


def save_revision(cache, snapshot):
    blob = encoded(snapshot)
    revision = digest(blob)
    path = revision_path(cache, revision)
    path.parent.mkdir(parents=True, exist_ok=True)
    if not path.exists():
        write_bytes(path, blob)
    else:
        load_revision(cache, revision)
    write_bytes(cache / "current", (revision + "\n").encode())
    return revision


def diff(before, after):
    changes = {}
    for kind in KINDS:
        old = {row["id"]: row for row in before.get(kind, [])}
        new = {row["id"]: row for row in after.get(kind, [])}
        changes[kind] = {
            "added": sorted(new.keys() - old.keys()), "removed": sorted(old.keys() - new.keys()),
            "changed": sorted(key for key in old.keys() & new.keys() if old[key] != new[key]),
        }
    return changes


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cache", type=Path, default=ROOT / "temp/generations")
    command = parser.add_subparsers(dest="command", required=True)
    sync = command.add_parser("sync")
    cutoff = sync.add_mutually_exclusive_group(required=True)
    cutoff.add_argument("--through")
    cutoff.add_argument("--year", type=int)
    sync.add_argument("--observed", default=date.today().isoformat())
    sync.add_argument("--source", action="append", type=Path, default=[])
    sync.add_argument("--dry-run", action="store_true")
    source = command.add_parser("prepare-ygoprodeck")
    source.add_argument("--cards", required=True, type=Path)
    source.add_argument("--products", required=True, type=Path)
    source.add_argument("--output", required=True, type=Path)
    fetch = command.add_parser("fetch-ygoprodeck")
    fetch.add_argument("--output", required=True, type=Path)
    fetch.add_argument("--refresh", action="store_true")
    bundled = command.add_parser("prepare-bundled", help="extract repository card and printing observations offline")
    bundled.add_argument("--output", required=True, type=Path)
    for name in ("deck", "banlist"):
        prepare = command.add_parser(f"prepare-{name}")
        prepare.add_argument("input", type=Path)
        prepare.add_argument("--id", required=True)
        prepare.add_argument("--region", choices=sorted(REGIONS), required=True)
        prepare.add_argument("--date", required=True)
        prepare.add_argument("--output", required=True, type=Path)
        if name == "deck":
            prepare.add_argument("--banlist")
    commands = {}
    for name in ("validate", "compatibility-report", "coverage-report", "rollback"):
        commands[name] = command.add_parser(name)
        commands[name].add_argument("revision", nargs=None if name == "rollback" else "?")
    for name in ("coverage-report", "compatibility-report"):
        commands[name].add_argument("--baseline", action="store_true")
        commands[name].add_argument("--through", default="2026-12-31")
        commands[name].add_argument("--observed", default=date.today().isoformat())
    compare = command.add_parser("diff")
    compare.add_argument("before")
    compare.add_argument("after")
    args = parser.parse_args()
    try:
        if args.command in {"prepare-ygoprodeck", "fetch-ygoprodeck"}:
            if args.command == "prepare-ygoprodeck":
                payload = adapt_ygoprodeck(read_json(args.cards), read_json(args.products))
            elif args.output.is_file() and not args.refresh:
                payload = read_json(args.output)
            else:
                payload = fetch_ygoprodeck()
            normalize([(args.output.name, payload)], "9999-12-31", date.today().isoformat())
            if args.command == "prepare-ygoprodeck" or args.refresh or not args.output.is_file():
                write_source(args.output, payload)
            result = {key: len(payload[key]) for key in ("cards", "products", "unmatched_products")}
        elif args.command == "prepare-bundled":
            payload = bundled_source(ROOT)
            normalize([(args.output.name, payload)], "9999-12-31", date.today().isoformat())
            write_source(args.output, payload)
            result = {key: len(payload[key]) for key in ("cards", "products", "unmatched_products")}
        elif args.command in {"prepare-deck", "prepare-banlist"}:
            row = {"id": args.id, "region": args.region, "date": iso(args.date)}
            if args.command == "prepare-deck":
                row.update(read_ydk(args.input))
                if args.banlist:
                    row["banlist"] = args.banlist
                kind = "decks"
            else:
                row["limits"] = read_lflist(args.input)
                kind = "banlists"
            payload = {"schema": SCHEMA, kind: [row], "source_sha256": digest(args.input.read_bytes())}
            distinct_rows(payload[kind], kind)
            write_source(args.output, payload)
            result = {"source": str(args.output), "id": args.id}
        elif args.command == "sync":
            through = iso(args.through or f"{args.year:04d}-12-31")
            observed = iso(args.observed)
            sources = [(path.name, read_json(path)) for path in args.source]
            if not sources or len({name for name, _ in sources}) != len(sources):
                raise ValueError("Pass one or more snapshot sources with distinct filenames")
            snapshot = normalize(sources, through, observed)
            result = report(snapshot, ROOT)
            if not args.dry_run:
                result["revision"] = save_revision(args.cache, snapshot)
            result["dry_run"] = args.dry_run
            result.pop("catalog_cards")
        elif args.command == "diff":
            result = diff(load_revision(args.cache, args.before), load_revision(args.cache, args.after))
        elif args.command == "rollback":
            load_revision(args.cache, args.revision)
            write_bytes(args.cache / "current", (args.revision + "\n").encode())
            result = {"revision": args.revision}
        else:
            baseline = getattr(args, "baseline", False)
            if baseline:
                if args.revision:
                    raise ValueError("Pass a revision or --baseline")
                snapshot = normalize([], iso(args.through), iso(args.observed))
            else:
                snapshot = load_revision(args.cache, args.revision)
            result = report(snapshot, ROOT, baseline)
            if args.command == "validate":
                result = {"deck_compatibility_issues": result["deck_compatibility_issues"]}
            if args.command != "compatibility-report":
                result.pop("catalog_cards", None)
    except (OSError, ValueError, KeyError, TypeError, sqlite3.Error) as error:
        parser.exit(1, f"{error}\n")
    print(json.dumps(result, indent=2, sort_keys=True))
    return int(args.command == "validate" and bool(result["deck_compatibility_issues"]))


if __name__ == "__main__":
    sys.exit(main())
