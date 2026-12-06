"""Load dated deck limits for Generations run formats."""

from datetime import date
from pathlib import Path
import json
import re


ROOT = Path(__file__).resolve().parent
BUNDLE = ROOT / 'data/generation-banlists.json'
LOCAL_LISTS = ROOT / 'temp/generations/incoming/ProjectIgnis/repositories/lflists'
ENTRY = re.compile(r'([0-9]+)\s+([0-3])')
PERFECTRON = '13203964'


def _read_conf(path, header, *, whitelist=False):
    limits = {}
    list_found = False
    whitelist_found = False
    for line_number, line in enumerate(path.read_text(encoding='utf-8-sig').splitlines(), 1):
        content = line.partition('--')[0].strip()
        if not content or content.startswith('#'):
            continue
        if content == header and not list_found:
            list_found = True
            continue
        if content == '$whitelist' and list_found and not limits and not whitelist_found:
            whitelist_found = True
            continue
        match = ENTRY.fullmatch(content)
        if not list_found or not match:
            raise ValueError(f'{path}:{line_number}: unexpected banlist entry')
        raw_id, raw_limit = match.groups()
        passcode, limit = int(raw_id), int(raw_limit)
        if not 0 < passcode <= 0xFFFFFFFF:
            raise ValueError(f'{path}:{line_number}: invalid card passcode')
        card_id = str(passcode)
        if card_id in limits and limits[card_id] != limit:
            raise ValueError(f'{path}:{line_number}: conflicting limits for {card_id}')
        limits[card_id] = limit
    if not limits or whitelist_found != whitelist:
        raise ValueError(f'{path}: missing banlist entries or unexpected whitelist directive')
    return limits


def lists():
    """Return the bundled snapshots or import the supplied local lflist files."""
    if BUNDLE.is_file():
        return json.loads(BUNDLE.read_text(encoding='utf-8'))

    snapshots = {}
    path = LOCAL_LISTS / '0TCG.lflist.conf'
    if path.is_file():
        limits = _read_conf(path, '!2026.10 TCG')
        # Konami started applying the October changes on October 19. Perfectron
        # entered the TCG with a one-copy limit when Magnificent Maestros released.
        if limits.get(PERFECTRON) != 1:
            raise ValueError(f'{path}: missing the November 11 Perfectron limit')
        october_limits = limits.copy()
        del october_limits[PERFECTRON]
        snapshots['tcg-2026-10-19'] = {
            'date': '2026-10-19', 'through': '2026-11-10', 'region': 'TCG',
            'limits': october_limits,
        }
        snapshots['tcg-2026-11-11'] = {'date': '2026-11-11', 'region': 'TCG', 'limits': limits}

    path = LOCAL_LISTS / 'OCG.lflist.conf'
    if path.is_file():
        snapshots['ocg-2026-10-01'] = {
            'date': '2026-10-01', 'region': 'OCG', 'limits': _read_conf(path, '!2026.10 OCG'),
        }

    path = LOCAL_LISTS / 'World.lflist.conf'
    if path.is_file():
        # Project Ignis dates this combined snapshot to the month. Use the end of
        # that month as the earliest supported cutover for a day-specific query.
        snapshots['world-2026-10'] = {
            'date': '2026-10-31', 'region': 'WORLD', 'source_month': '2026-10',
            'limits': _read_conf(path, '!2026.10 Worlds'),
        }

    path = LOCAL_LISTS / 'GOAT.lflist.conf'
    if path.is_file():
        snapshots['goat-2005-04-01'] = {
            'date': '2005-04-01', 'through': '2005-09-30', 'region': 'TCG', 'whitelist': True,
            'limits': _read_conf(path, '!2005.4 GOAT', whitelist=True),
        }
    return snapshots


def select(by_id, mode, cutoff):
    """Choose the most recent applicable snapshot for a run cutoff."""
    region = {'historical': 'TCG', 'historical-ocg': 'OCG', 'world-championship': 'WORLD'}.get(mode)
    if region is None or not isinstance(cutoff, str):
        return None
    try:
        parsed_cutoff = date.fromisoformat(cutoff)
    except ValueError:
        return None
    if cutoff != parsed_cutoff.isoformat():
        return None
    applicable = (
        (snapshot['date'], list_id) for list_id, snapshot in by_id.items()
        if snapshot['region'] == region
        and snapshot['date'] <= cutoff <= snapshot.get('through', '9999-12-31')
    )
    return max(applicable, default=(None, None))[1]
