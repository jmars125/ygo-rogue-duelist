"""Run formats, pack availability and deck recipes shared by both clients."""

from functools import lru_cache
from datetime import date, timedelta
from collections import Counter
from pathlib import Path
import hashlib
import gzip
import json
import random
import generation_banlists

ROOT = Path(__file__).resolve().parent
DEFINITION = ROOT / 'data/generations.json'
GENERATED = ROOT / 'data/generations-cards.json'
UPSTREAM_BUILD = ROOT / 'data/generations-upstream.json'
UPSTREAM_STAGE = ROOT / 'temp/generations/edopro-staging/glorious-victors.json'
GLORIOUS_VICTORS_FILE = ROOT / 'data/generations-glorious-victors.json.gz'
FULL_STAGE = ROOT / 'temp/generations/edopro-staging/full-catalog.json'
STANDARD_FILE = ROOT / 'data/generations-standard.json.gz'
RECOVERED_FILE = ROOT / 'data/generations-recovered.json'
RUSH_FILE = ROOT / 'data/generations-rush.json'
RUSH_PRODUCTS_FILE = ROOT / 'data/generations-rush-products.json'
EXTRA_TYPES = 0x40 | 0x2000 | 0x800000 | 0x4000000
CLASSIC = 'classic'
CONFIG = json.loads(DEFINITION.read_text(encoding='utf8'))
upstream_path = UPSTREAM_BUILD if UPSTREAM_BUILD.is_file() else UPSTREAM_STAGE
UPSTREAM = (json.loads(gzip.decompress(GLORIOUS_VICTORS_FILE.read_bytes()))
            if not UPSTREAM_BUILD.is_file() and GLORIOUS_VICTORS_FILE.is_file() else
            json.loads(upstream_path.read_text(encoding='utf8')) if upstream_path.is_file() else {})
FULL = {}
if not UPSTREAM_BUILD.is_file():
    if STANDARD_FILE.is_file():
        FULL = json.loads(gzip.decompress(STANDARD_FILE.read_bytes()))
    elif FULL_STAGE.is_file():
        FULL = json.loads(FULL_STAGE.read_text(encoding='utf8'))
if not FULL and UPSTREAM.get('packs'):
    FULL = {'packs': UPSTREAM['packs'], 'cutoff': UPSTREAM.get('cutoff', '2026-12-06')}
RECOVERED = json.loads(RECOVERED_FILE.read_text(encoding='utf8')) if RECOVERED_FILE.is_file() else {}
RUSH = json.loads(RUSH_FILE.read_text(encoding='utf8')) if RUSH_FILE.is_file() else {}
RUSH_CARDS = {row['id']:row for row in RUSH.get('cards', [])}
SKILLS = {row['id']: row for row in RECOVERED.get('skills', [])}
CUSTOM_CARDS = set(RECOVERED.get('custom_ids',())) | {
    c['id'] for c in RECOVERED.get('cards', []) if c.get('format') == 'custom'}
CANONICAL_ALIASES = {int(cid): target for cid, target in RECOVERED.get('canonical_aliases', {}).items()}
FORMATS = dict(CONFIG['formats'])
FORMATS['open-rules'] = dict(FORMATS['open-rules'], name='Unlimited')
ERAS = {
    'classic': ('Duel Monsters', 1999, 2004, 1),
    'gx': ('GX', 2005, 2007, 1),
    '5ds': ("5D’s", 2008, 2010, 1),
    'zexal': ('ZEXAL', 2011, 2013, 2),
    'arc-v': ('ARC-V', 2014, 2016, 3),
    'vrains': ('VRAINS', 2017, 2019, 4),
    'modern': ('Modern', 2020, 2026, 5),
}
MODES = {
    'historical': ('Historical', 'Pick a year. Build with cards already released by then and play under that era’s Master Rule.'),
    'generation': ('Generation', 'Pick a generation. Its booster products drive the draft, shop shelves and opponent strategies.'),
    'legacy': ('Legacy', 'Start with classic decks, then unlock modern support through three acts.'),
    'world-championship': ('World Championship', 'Bring a 40-card Main Deck through a nine-duel tournament using the selected year’s card pool.'),
    'chaos': ('Chaos', 'Draft across unrelated eras. Routes and the shop mix a rotating selection of boosters.'),
    'draft': ('Draft', 'Start with six boosters. Buy sealed packs between duels to reshape your deck.'),
    'sealed': ('Sealed', 'Open six boosters and build every deck in the run from those cards. Relics remain available between duels.'),
    'endless': ('Endless', 'Start under modern rules and keep your deck as you challenge successive loops.'),
    'daily': ('Daily Challenge', 'Play a fixed-seed Yami Yugi run for the current UTC day.'),
    'weekly': ('Weekly Challenge', 'Play a fixed-seed Seto Kaiba run for the current UTC week.'),
    'speed-duel': ('Speed Duel', 'Build a Speed Duel deck and bring a Skill into three-zone duels.'),
    'custom-recovery': ('Custom Rules', 'Use the expanded pool with recovered exhibition and unofficial cards.'),
    'rush-duel': ('Rush Duel', 'Draft a separate Rush Duel deck, refill your hand and Normal Summon repeatedly.'),
}
FORMATS.update({key: {'name': name, 'description': description, 'rules': [5] * 9}
                for key, (name, description) in MODES.items()})
DATED = {'historical', 'generation', 'world-championship'}
SCOPED = DATED | {'speed-duel','rush-duel'}
BANLISTS = generation_banlists.lists()
HISTORICAL_SNAPSHOTS = {
    'goat-2005-04-01': ('April 2005 GOAT', '2005-09-30'),
    'ocg-2026-10-01': ('October 2026 OCG', '2026-12-06'),
}
HISTORICAL_SNAPSHOTS.update({
    key: (row['name'], row['pool_cutoff']) for key, row in BANLISTS.items()
    if row.get('region') == 'TCG' and 'pool_cutoff' in row
})
WORLD_EVENTS = {row['event_year']: key for key, row in BANLISTS.items() if 'event_year' in row}
PACK_REGIONS = {'EN': 'TCG', 'JP': 'OCG'}
CHALLENGES = {'daily': 0, 'weekly': 1}
PACKS = {row['id']: dict(row, region='CUSTOM', size=9) for row in CONFIG['packs']}
if UPSTREAM.get('pack'):
    extension_pack = UPSTREAM['pack']
    PACKS[extension_pack['id']] = dict(extension_pack, region='EN', size=9)
for row in FULL.get('packs', ()):
    speed = 'speed duel' in row['name'].lower()
    recovered_members = RECOVERED.get('product_members', {}).get(row.get('source_product'), [])
    added = [cid for cid in recovered_members if cid not in row['common'] and cid not in row['rare']]
    PACKS[row['id']] = dict(row, rare=[*row['rare'], *added], catalog_pool=True, speed=speed)
for product in RECOVERED.get('ocg_products', []):
    pid = 'OCG-'+product['id']
    members = product['cards']
    if len(members) < 9:
        continue
    # The individual members were matched to their printed product before promotion.
    PACKS[pid] = dict(id=pid,name=product['name'],region='JP',date=product['date'],round=8,
                      rules=5,size=9,common=members,rare=members,style='Fusion',
                      starter=[],enemy=[],enemyExtra=[],catalog_pool=True)
if RUSH_CARDS:
    common = [cid for cid,c in RUSH_CARDS.items() if c['data']['type'] & 0x11 == 0x11]
    normals = set(common)
    PACKS['RUSH-DRAFT'] = dict(id='RUSH-DRAFT',name='Rush Duel Starter Draft',date='',region='CUSTOM',
                              size=9,style='Fusion',rules=2,round=0,common=common,
                              rare=[cid for cid in RUSH_CARDS if cid not in normals],
                              enemy=[],enemyExtra=[],starter=[],catalog_pool=True,rush=True)
    for row in json.loads(RUSH_PRODUCTS_FILE.read_text(encoding='utf8')):
        PACKS[row['id']] = dict(row,region='JP',size=5,style='Fusion',rules=2,round=0,
                                enemy=[],enemyExtra=[],starter=[],catalog_pool=True,rush=True)
REVISION = hashlib.sha256(DEFINITION.read_bytes() + json.dumps(
    [(key, row['round']) for key, row in PACKS.items()], separators=(',', ':')
).encode()).hexdigest()[:16]
DUELISTS = {row['id']: row for row in CONFIG['duelists']}
TOKENS = (645088, 48068379, 53855410, 53855411, 27204312)
MASTERIES = {'Ritual': 0x80, 'Fusion': 0x40, 'Synchro': 0x2000, 'Xyz': 0x800000,
             'Pendulum': 0x1000000, 'Link': 0x4000000}


def format_id(run):
    return (run.get('format') or {}).get('id', CLASSIC)


def historical_rules(year):
    return next(rule for _, first, last, rule in ERAS.values() if first <= year <= last)


def period_for(key):
    from datetime import datetime, timezone
    today = datetime.now(timezone.utc).date()
    if key == 'weekly':
        iso = today.isocalendar()
        return f'{iso.year}-W{iso.week:02}'
    return today.isoformat()


def pin(key, parameters=None, *, keep_period=None):
    if key == CLASSIC:
        return None
    if key not in FORMATS:
        raise ValueError('Choose an available run format.')
    params = parameters or {}
    if not isinstance(params, dict):
        raise ValueError('Invalid format options.')
    rules = FORMATS[key]['rules'][:]
    pinned = {'id': key, 'revision': REVISION, 'rules': rules, 'parameters': {}}
    if key in DATED:
        if key == 'generation':
            era = params.get('era', 'modern')
            if not isinstance(era, str) or era not in ERAS:
                raise ValueError('Choose an available generation.')
            _, first, year, rule = ERAS[era]
            pinned['parameters']['era'] = era
            pinned['first_year'] = first
        else:
            year = params.get('year', max(WORLD_EVENTS, default=2004) if key == 'world-championship' else 2026)
            if type(year) is not int or not 1999 <= year <= 2026:
                raise ValueError('Choose a year from 1999 through 2026.')
            pinned['parameters']['year'] = year
            rule = historical_rules(year)
        pinned['until'] = min(f'{year}-12-31', FULL.get('cutoff', '2026-12-06'))
        if key == 'historical':
            region = params.get('region', 'OCG' if year < 2002 else 'TCG')
            if region not in ('OCG','TCG') or (region == 'TCG' and year < 2002):
                raise ValueError('Choose an available release region for this year.')
            pinned['parameters']['region'] = region
        snapshot = params.get('snapshot')
        if snapshot:
            if key != 'historical' or not isinstance(snapshot, str) or snapshot not in HISTORICAL_SNAPSHOTS or snapshot not in BANLISTS:
                raise ValueError('Choose an available historical snapshot.')
            pinned['until'] = HISTORICAL_SNAPSHOTS[snapshot][1]
            if date.fromisoformat(pinned['until']).year != year:
                raise ValueError('This rules snapshot belongs to a different year.')
            pinned['parameters'].update(snapshot=snapshot, region=BANLISTS[snapshot]['region'])
            rule = BANLISTS[snapshot].get('rules', historical_rules(year))
        elif key == 'world-championship' and year in WORLD_EVENTS:
            snapshot = WORLD_EVENTS[year]
            pinned['until'] = BANLISTS[snapshot]['pool_cutoff']
            rule = BANLISTS[snapshot]['rules']
        else:
            list_mode = 'historical-ocg' if pinned['parameters'].get('region') == 'OCG' else key
            snapshot = generation_banlists.select(BANLISTS, list_mode, pinned['until'])
        if snapshot:
            pinned['banlist'] = snapshot
        pinned['rules'] = [rule] * 9
    elif key == 'legacy':
        pinned['rules'] = FORMATS['evolution']['rules'][:]
    elif key == 'speed-duel':
        pinned['rules'] = [2] * 9
        skill = params.get('skill', next(iter(SKILLS), None))
        if type(skill) is not int or skill not in SKILLS or speed_category(skill) == 0:
            raise ValueError('Choose a Speed Duel Skill.')
        pinned['parameters']['skill'] = skill
    elif key == 'rush-duel':
        pinned['rules'] = [2]*9
    if key in CHALLENGES:
        pinned['period'] = keep_period or period_for(key)
    packs = {}
    for pack in PACKS.values():
        if bool(pack.get('rush')) != (key == 'rush-duel'):
            continue
        if key == 'speed-duel' and not pack.get('speed'):
            continue
        if key in DATED and pack.get('speed'):
            continue
        region = pinned['parameters'].get('region')
        if region and PACK_REGIONS.get(pack.get('region')) != region:
            continue
        if pack['id'] in BANLISTS.get(pinned.get('banlist'), {}).get('excluded_packs', ()):
            continue
        pack_date = pack.get('date', '')
        if key in DATED and (not pack_date or pack_date > pinned['until'] or
                             key == 'generation' and pack_date < f"{pinned['first_year']}-01-01"):
            continue
        packs[pack['id']] = pack['round'] if key in ('evolution', 'legacy') else 0
    pinned['packs'] = packs
    return pinned


def seeded_rng(run, purpose, *parts):
    edition = run.get('format') or {}
    if edition.get('id') not in CHALLENGES and edition.get('id') != 'chaos':
        return random
    seed = (edition['id'], edition.get('period', run.get('started_at')), run['character'],
            run.get('round', 0), run.get('loop', 0), purpose, *parts)
    return random.Random(repr(seed))


def challenge_rng(edition, character):
    return seeded_rng({'format': edition, 'character': character}, 'start')


def valid_format(run):
    value = run.get('format')
    return value is None or (isinstance(value, dict) and valid_pin(value))


def valid_pin(value):
    key = value.get('id')
    rules = value.get('rules')
    revision = value.get('revision')
    packs = value.get('packs', {})
    return (isinstance(key, str) and key in FORMATS and isinstance(revision, str)
            and len(revision) == 16 and all(ch in '0123456789abcdef' for ch in revision)
            and isinstance(rules, list) and len(rules) == 9
            and all(type(rule) is int and 1 <= rule <= 5 for rule in rules)
            and isinstance(packs, dict)
            and (key not in DATED or isinstance(value.get('until'), str) and len(value['until']) == 10)
            and value.get('banlist') in (None, *BANLISTS)
            and all(pid in PACKS and type(index) is int and 0 <= index <= 8 for pid, index in packs.items()))


def round_rules(run):
    value = run.get('format')
    if not value:
        return 1
    if run.get('loop') and value['id'] not in SCOPED:
        return 5
    schedule = value['rules']
    return schedule[min(run['round'], len(schedule) - 1)]


def eligible_packs(run, round_index=None):
    key = format_id(run)
    if key == CLASSIC:
        return []
    round_index = run['round'] if round_index is None else round_index
    schedule = run['format'].get('packs', {p['id']: p['round'] for p in PACKS.values()})
    return [dict(row,round=schedule[row['id']]) for row in PACKS.values()
            if row['id'] in schedule and (run.get('loop') and key not in DATED or schedule[row['id']] <= round_index)]


def allowed_cards(run):
    ids = {card for row in eligible_packs(run) for card in row['common'] + row['rare']}
    edition = run.get('format') or {}
    key = edition.get('id')
    catalog = release_index()
    if key in DATED:
        region = edition.get('parameters', {}).get('region')
        excluded = excluded_event_cards(edition.get('banlist'))
        return {cid for cid in ids | catalog.keys() if cid not in CUSTOM_CARDS and cid not in excluded
                and release_by(cid, edition['until'], region) and card_limit(run, cid)}
    if key == 'speed-duel':
        return speed_cards()
    if key == 'rush-duel':
        return RUSH_CARDS.keys()
    if key in FORMATS and (key not in ('evolution','legacy') or round_rules(run) >= 5):
        ids.update(catalog)
    return ids if key == 'custom-recovery' else ids - CUSTOM_CARDS


@lru_cache(maxsize=1)
def speed_cards():
    available = {c['id'] for c in runtime_cards()}
    return {cid for pack in RECOVERED.get('speed_products', []) for cid in pack['cards']
            if cid in available and cid not in CUSTOM_CARDS and speed_category(cid) != 0}


def speed_category(cid):
    canonical = SKILLS[cid]['engine_id'] if cid in SKILLS else card_aliases().get(cid, cid)
    limits = RECOVERED.get('speed_limits', {})
    return limits.get(str(cid), limits.get(str(canonical)))


def speed_skill_pool():
    return [cid for cid in SKILLS if speed_category(cid) != 0]


def speed_opponent_skill(run):
    return speed_theme(run)[0]


# These four field Skills affect the listed types for both players.
SPEED_THEMES = ((300201001, 0x00000002|0x00000008),  # Spellcaster, Fiend
                (300202001, 0x00002000|0x00000200|0x00001000),  # Dragon, Winged Beast, Thunder
                (300102002, 0x00040000|0x00020000|0x00001000|0x00000040),  # Fish, Sea Serpent, Thunder, Aqua
                (300203001, 0x00010000))  # Dinosaur


def speed_theme(run):
    pool = [(skill, race) for skill, race in SPEED_THEMES if skill in SKILLS and speed_category(skill) != 0]
    if not pool:
        return speed_skill_pool()[run['opponent'] % len(speed_skill_pool())], 0
    return pool[(run['opponent'] + run['round']) % len(pool)]


def speed_limited_cards(cards, skill):
    used = Counter()
    for cid in [skill, *cards]:
        category = speed_category(cid)
        if category is not None:
            used[category] += 1
            if used[category] > category:
                return category
    return None


def rush_legends_legal(cards):
    types = Counter(RUSH_CARDS[cid]['data']['type'] & 7 for cid in cards if RUSH_CARDS[cid]['legend'])
    return all(n <= 1 for n in types.values())


@lru_cache(maxsize=1)
def release_index():
    return {c['id']: c['releases'] for c in runtime_cards() if c.get('releases')}


def release_by(cid, cutoff, region=None):
    return any(day <= cutoff for territory, day in release_index().get(cid, {}).items()
               if region is None or territory == region)


@lru_cache(maxsize=None)
def excluded_event_cards(banlist):
    excluded = set()
    for pid in BANLISTS.get(banlist, {}).get('excluded_packs', ()):
        pack = PACKS.get(pid)
        if not pack:
            continue
        before_release = (date.fromisoformat(pack['date']) - timedelta(days=1)).isoformat()
        excluded.update(cid for cid in pack['common'] + pack['rare']
                        if not release_by(cid, before_release))
    return excluded


@lru_cache(maxsize=1)
def card_aliases():
    return {c['id']: c['data'].get('alias') or c['engine_id'] for c in runtime_cards()
            if c['data'].get('alias') or c.get('engine_id', c['id']) != c['id']}


def card_limit(run, cid):
    if format_id(run)=='rush-duel':
        return RUSH_CARDS[cid]['limit'] if cid in RUSH_CARDS else 0
    snapshot = BANLISTS.get((run.get('format') or {}).get('banlist'))
    if snapshot is None:
        return 3
    limits = snapshot['limits']
    found = [limits[key] for key in (str(cid), str(card_aliases().get(cid, 0))) if key in limits]
    return min(found, default=0 if snapshot.get('whitelist') else 3)


def in_scope(run, cid, classic_ids, eligible=None):
    key = format_id(run)
    if key == CLASSIC:
        return True
    if cid in classic_ids and key not in SCOPED:
        return True
    return cid in (allowed_cards(run) if eligible is None else eligible)


def choose_opponent_pack(run):
    available = eligible_packs(run)
    if not available:
        return None
    specialist = DUELISTS.get(run.get('opponent'))
    if specialist and any(p['id'] == specialist['pack'] for p in available):
        return PACKS[specialist['pack']]
    if format_id(run) in ('evolution','legacy'):
        unlocked_round = max(pack['round'] for pack in available)
        available = [pack for pack in available if pack['round'] == unlocked_round]
    return available[(run['opponent'] + run['round']) % len(available)]


def eligible_duelists(run, round_index=None):
    packs = {p['id'] for p in eligible_packs(run, round_index)}
    return [index for index, row in DUELISTS.items() if row['pack'] in packs]


def opponent_deck(run, main, extra, game):
    """Give an existing opponent a different, rules-eligible strategy for this route."""
    mode = format_id(run)
    if mode == 'speed-duel':
        return build_speed_opponent(run, main, extra, game)
    if mode == 'rush-duel':
        return build_rush_opponent(run, game)
    pack = choose_opponent_pack(run)
    if pack is None and format_id(run) not in DATED:
        return main, extra
    if pack and pack.get('catalog_pool') and not pack.get('enemy'):
        available = [p for p in eligible_packs(run) if p.get('enemy') and not p.get('catalog_pool')]
        pack = available[run['opponent'] % len(available)] if available else None
    additions = pack.get('enemy', []) * 2 if pack else []
    main = sorted(main)
    random.Random((run['opponent'] + 1) * 17 + run['round']).shuffle(main)
    main = additions + main[:max(10, len(main) - len(additions))]
    extra = (pack.get('enemyExtra', []) if pack else []) + extra
    return scope_opponent(run, main, extra, game)


def build_speed_opponent(run, previous_main, previous_extra, game):
    skill, race = speed_theme(run)
    legal = allowed_cards(run)
    cards = game.BY_ID
    chosen = []
    counts = Counter()
    preferred = set(previous_main)

    def fill(candidates, length):
        for cid in candidates:
            if len(chosen) >= length:
                break
            identity = game.limit_identity(cid)
            if counts[identity] < 2 and speed_limited_cards([*chosen,cid],skill) is None:
                counts[identity] += 1
                chosen.append(cid)

    monsters = [cid for cid in sorted(legal) if game.normal_starter(cid)]
    themed = [cid for cid in monsters if int(cards[cid]['data']['race']) & race]
    fill(sorted(themed,key=lambda cid:(cid in preferred,cards[cid]['atk']),reverse=True)*2,12)
    fill(sorted(monsters,key=lambda cid:(cid in preferred,cards[cid]['atk']),reverse=True)*2,14)
    support = [cid for cid in previous_main if cid in legal and cards[cid]['data']['type'] & 6]
    fill(support,20)
    fill(monsters*2,20)
    return scope_opponent(run, chosen, previous_extra, game)


def build_rush_opponent(run, game):
    seed = (run['opponent']+1)*127+run['round']
    themes = ('Sevens Road', 'Harpie', 'Cyber Dragon', 'Dragias')
    theme = themes[seed % len(themes)].casefold()
    rng = random.Random(seed)
    cards = list(RUSH_CARDS.values())
    rng.shuffle(cards)
    chosen, extra, counts = [], [], Counter()

    def fill(rows, target):
        for row in rows:
            if len(chosen) >= target:
                break
            cid = row['id']
            identity = game.limit_identity(cid)
            if counts[identity] < min(2, card_limit(run,cid)) and rush_legends_legal([*chosen,cid]):
                chosen.append(cid)
                counts[identity] += 1

    named = [c for c in cards if theme in c['name'].casefold()]
    family = [c for c in named if not game.is_extra(c['id'])]
    starters = [c for c in cards if game.normal_starter(c['id']) and not c['legend']]
    support = [c for c in cards if c['data']['type']&6 and theme in c['desc'].casefold()]
    fill(family*2,12)
    fill(sorted(starters,key=lambda c:c['atk'],reverse=True),28)
    fill(support,35)
    # A basic Fusion card also supports its original Alternate Art passcode.
    fill([c for c in cards if c['name']=='Fusion'],36)
    fill([c for c in cards if c['data']['type']&4 and not c['legend']],40)
    fill(starters,40)
    if any(RUSH_CARDS[c]['name']=='Fusion' for c in chosen):
        extra = [c['id'] for c in named if c['data']['type']&0x40][:4]
    return game.legal_fixed_cards(chosen, extra)


def scope_opponent(run, main, extra, game):
    mode = format_id(run)
    if mode in SCOPED:
        eligible = allowed_cards(run)
        counts = Counter()
        identity = game.limit_identity
        speed_skill = speed_opponent_skill(run) if mode == 'speed-duel' else None
        selected = []
        def available(cid):
            return (cid in eligible and counts[identity(cid)] < card_limit(run,cid)
                    and (speed_skill is None or speed_limited_cards([*selected,cid],speed_skill) is None)
                    and (mode != 'rush-duel' or rush_legends_legal([*selected,cid])))
        def filter_zone(cards):
            out = []
            for cid in cards:
                if available(cid):
                    counts[identity(cid)] += 1
                    out.append(cid)
                    selected.append(cid)
            return out
        main, extra = filter_zone(main), filter_zone(extra)
        if mode == 'speed-duel':
            main, extra = main[:20], extra[:5]
        minimum = 40 if mode in ('world-championship','rush-duel') else 20
        if len(main) < minimum:
            starters = [cid for cid in sorted(eligible) if cid in game.BY_ID and game.normal_starter(cid)]
            rng = random.Random(f"{run['opponent']}:{run['round']}:{run['format'].get('until', mode)}")
            rng.shuffle(starters)
            if mode == 'rush-duel':
                spells = [cid for cid in sorted(eligible) if RUSH_CARDS[cid]['data']['type'] & 6 and not RUSH_CARDS[cid]['legend']]
                rng.shuffle(spells)
                selected_spells = filter(available,spells)
                for cid in list(selected_spells)[:10]:
                    main.append(cid)
                    counts[identity(cid)] += 1
                    selected.append(cid)
                starters = [cid for cid in starters if not RUSH_CARDS[cid]['legend']]
            for cid in starters * 3:
                if available(cid):
                    main.append(cid)
                    counts[identity(cid)] += 1
                    selected.append(cid)
                if len(main) >= minimum:
                    break
    return game.legal_fixed_cards(main, extra)


def newly_unlocked(run):
    return [row for row in eligible_packs(run) if row['id'] not in run.get('generation_kits', [])]


def get_starter_kits(run):
    if format_id(run) in SCOPED | {'draft', 'sealed', 'chaos'}:
        return []
    packs = [row for row in newly_unlocked(run) if not row.get('catalog_pool') and row.get('starter')]
    if not packs:
        return []
    claimed = run.setdefault('generation_kits', [])
    claimed.extend(row['id'] for row in packs)
    grouped = {}
    for row in packs:
        grouped.setdefault(row['round'], []).append(row)
    chosen = [group[run['character'] % len(group)] for group in grouped.values()]
    return [{'id': row['id'], 'cards': row['starter'][:]} for row in chosen]


def record_mastery(profile, run, events, cards):
    if not run.get('format'):
        return
    flags = 0
    for event in events:
        if event.get('kind') == 'summon' and event.get('method') == 'special':
            flags |= cards.get(event.get('card'), {}).get('data', {}).get('type', 0)
    if not flags & sum(MASTERIES.values()):
        return
    progress = profile.setdefault('generation_mastery', {}).setdefault(str(run['character']), [])
    progress.extend(name for name, mask in MASTERIES.items() if flags & mask and name not in progress)


def public_settings():
    ready = {key: {'name': row['name'], 'description': row['description']} for key, row in FORMATS.items()
             if key not in DATED or FULL}
    for key in ('historical','world-championship'):
        if key in ready:
            ready[key]['years'] = list(range(1999,2027))
    if 'generation' in ready:
        ready['generation']['eras'] = [{'id': key, 'name': row[0]} for key, row in ERAS.items()]
    if 'historical' in ready:
        ready['historical']['snapshots'] = [{'id': key, 'name': name, 'date': cutoff, 'region': BANLISTS[key]['region']}
                                            for key, (name, cutoff) in HISTORICAL_SNAPSHOTS.items() if key in BANLISTS]
    if 'world-championship' in ready:
        ready['world-championship']['officialYears'] = sorted(WORLD_EVENTS)
    if not SKILLS or not any(pack.get('speed') for pack in PACKS.values()):
        ready.pop('speed-duel')
    elif 'speed-duel' in ready:
        ready['speed-duel']['skills'] = [{'id': cid, 'name': SKILLS[cid]['name']} for cid in speed_skill_pool()]
    if not CUSTOM_CARDS:
        ready.pop('custom-recovery')
    if not RUSH_CARDS:
        ready.pop('rush-duel')
    return ready


@lru_cache(maxsize=1)
def runtime_cards():
    if GENERATED.is_file():
        return [*json.loads(GENERATED.read_text(encoding='utf8')), *RUSH_CARDS.values()]
    # Pyodide gets the prebuilt catalog. Native Python tests and authoring tools can read the checked-in CDB.
    from sqlite3 import connect
    ids = {card for row in PACKS.values() if not row.get('rush') for zone in ('common', 'rare') for card in row[zone]} | set(TOKENS)
    imported = {c['id']: c for c in FULL.get('cards', [])}
    for card in UPSTREAM.get('cards', []):
        imported[card['id']] = {**imported.get(card['id'], {}), **card}
    for card in RECOVERED.get('cards', []):
        imported[card['id']] = {**imported.get(card['id'], {}), **card}
    for cid, target in CANONICAL_ALIASES.items():
        if target in imported:
            imported[cid] = dict(imported[target], id=cid, engine_id=target)
    cards = list(imported.values())
    bundled_ids = ids - {card['id'] for card in cards}
    database = ROOT / 'runtime/expansions/cards.cdb'
    with connect(database.as_uri() + '?mode=ro', uri=True) as db:
        rows = db.execute(f"SELECT texts.*,datas.* FROM texts JOIN datas USING(id) WHERE datas.id IN ({','.join('?' for _ in bundled_ids)})",
                          sorted(bundled_ids)).fetchall()
    engine = json.loads((ROOT / 'android/web/engine-data.json').read_text(encoding='utf8'))
    scripts = json.loads((ROOT / 'android/web/scripts.json').read_text(encoding='utf8'))
    for row in rows:
        cid, name, description, *values = row
        data = engine[str(cid)]
        flags = data['type']
        if f'c{cid}.lua' not in scripts and flags & 0x11 != 0x11:
            raise ValueError(f'Generations card {cid} is missing its effect script.')
        if flags & 0x4000000 and not data.get('link_marker'):
            data = dict(data, link_marker=data['defense'], defense=0)
        frame = next((label for bit, label in (
            (0x4000000, 'Link'), (0x800000, 'Xyz'), (0x2000, 'Synchro'), (0x40, 'Fusion'),
            (0x80, 'Ritual'), (0x1000000, 'Pendulum'), (0x20, 'Effect'), (0x1, 'Normal'),
            (0x2, 'Spell'), (0x4, 'Trap'),
        ) if flags & bit), 'Card')
        kind = 'Token' if flags & 0x4000 else frame + (' Monster' if flags & 1 else ' Card')
        cards.append(dict(id=cid, name=name, desc=description, strings=list(values[:16]),
                          type=kind, level=data['level'], atk=data['attack'], defense=data['defense'],
                          attribute={1: 'EARTH', 2: 'WATER', 4: 'FIRE', 8: 'WIND', 16: 'LIGHT', 32: 'DARK', 64: 'DIVINE'}.get(data['attribute'], ''),
                          race={1: 'Warrior', 2: 'Spellcaster', 4: 'Fairy', 8: 'Fiend', 16: 'Zombie', 32: 'Machine',
                                128: 'Pyro', 4096: 'Thunder', 8192: 'Dragon', 1048576: 'Psychic', 16777216: 'Cyberse'}.get(int(data['race']), ''),
                          data=data))
    if not ids <= {card['id'] for card in cards}:
        raise ValueError('Generations references card IDs absent from the checked-in database.')
    for card in cards:
        for field in ('type', 'race', 'attribute', 'archetype'):
            if card.get(field) is None:
                card[field] = ''
    return sorted([*cards,*RUSH_CARDS.values()], key=lambda card: card['id'])
