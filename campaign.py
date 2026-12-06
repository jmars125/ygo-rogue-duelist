"""Campaign rules independent of Tk and the native EDOPro presentation."""
from collections import Counter
from pathlib import Path
import generations

ROOT = Path(__file__).resolve().parent
RUNTIME = ROOT / 'runtime'
SAVE = ROOT / 'saves/run.json'
# The card pool (data/era-cards.json) is loaded by campaign_expansion.install() at the end of this module.
CARDS = []
BY_ID = {}
BY_NAME = {}
# CHARACTERS, OPPONENTS, ARTIFACTS and the run actions (new_run, save, open_pack, opponent_deck,
# prepare_duel, finish_duel, restock, buy) are installed by campaign_expansion.install() below.

def deck(run):
    return [run['pool'][i] for i in run['selected']]

def is_extra(cid):
    row=BY_ID[cid]
    flags=row['data']['type']
    return bool(flags & generations.EXTRA_TYPES or row.get('format')=='rush-duel' and flags & 0x81 == 0x81)

def card_identity(cid):
    c=BY_ID[cid]
    target=c['data'].get('alias') or c.get('engine_id')
    return BY_ID.get(target,c)['name'].casefold()

def print_identity(cid):
    """Which cards are the same printing for packs and card sources: alternate artworks share their name, but a card that
    is only treated as another (Harpie Lady 1/2/3 and Cyber Harpie Lady as "Harpie Lady") is its own card there (user,
    2026-11-30: Mai's pack never dropped Harpie Lady 1/2/3 because the pack merged them into Harpie Lady)."""
    return BY_ID[cid]['name'].casefold()

def limit_identity(cid):
    """The name the three-copy limit counts: a card treated as another (Harpie Lady 1/2/3 and Cyber Harpie Lady as
    "Harpie Lady", A Legendary Ocean as "Umi", alternate artworks) shares that card's limit. The user undid separate
    Harpie limits on 2026-11-15."""
    return card_identity(cid)

def legal_fixed_cards(main,extra):
    """Apply shared-name limits to fixed player decks before presenting them."""
    counts=Counter();out=[[],[]]
    for zone,cards in enumerate((main,extra)):
        for cid in cards:
            key=limit_identity(cid)
            if counts[key]>=3 or len(out[zone])>=(60 if zone==0 else 15):continue
            counts[key]+=1;out[zone].append(cid)
    return out


def validate(run):
    cards = deck(run)
    if run.get('format'):
        available = generations.allowed_cards(run)
        base = {card['id'] for card in CARDS}
        if any(not generations.in_scope(run,cid,base,available) for cid in cards):
            return 'That card is not available in this act.'
    main = sum(not is_extra(c) for c in cards)
    extra = len(cards)-main
    from approved_relics import minimum
    speed = generations.format_id(run) == 'speed-duel'
    rush = generations.format_id(run) == 'rush-duel'
    if speed and (run['format'].get('parameters') or {}).get('skill') not in generations.SKILLS:
        return 'Choose a Speed Duel Skill.'
    if speed:
        tier=generations.speed_limited_cards(cards,run['format']['parameters']['skill'])
        if tier is not None:
            return 'A forbidden Speed Duel card is selected.' if tier==0 else f'Speed Duel allows only {tier} total cards from Limited {tier}, including your Skill.'
    if rush and not generations.rush_legends_legal(cards):
        return 'A Rush Duel deck can have one LEGEND Monster, one LEGEND Spell and one LEGEND Trap.'
    max_main, max_extra = (30,5) if speed else (60,15)
    if main < minimum(run) or main > max_main: return f'Your main deck needs {minimum(run)} to {max_main} cards.'
    if extra > max_extra and not (CHARACTERS[run['character']].get('copycat') and run.get('encore_active')): return f'Your Extra Deck can contain at most {max_extra} cards.'
    from approved_relics import copy_limit
    limit=3 if speed else copy_limit(run)
    counts=Counter(limit_identity(c) for c in cards)
    if (run.get('format') or {}).get('banlist') or rush:
        over=next((c for c in cards if counts[limit_identity(c)]>generations.card_limit(run,c)),None)
        if over is not None:
            return f"Under this format's deck limits, you can use at most {generations.card_limit(run,over)} copies of {BY_ID[over]['name']}."
    if limit is not None:
        over=next((c for c in cards if counts[limit_identity(c)]>limit),None)
        # Name the card (Discord, 2026-11-15: four Fire Princess blocked a Tag lock-in and the message did not say which).
        if over is not None: return f"You have {counts[limit_identity(over)]} copies of {BY_ID.get(BY_ID[over]['data'].get('alias',0),BY_ID[over])['name']}. You can use at most three copies of a card." if limit==3 else 'Singleton Pact: your Deck can contain only 1 copy of each card.'
    return None

def auto_deck(run):
    from content import fixed_deck
    if fixed_deck(run):return
    # Every signature card stays in the deck; they fill the first pool slots (the Deck Assembler variant has none).
    chosen, counts = list(range(len(run['guaranteed']))), Counter(limit_identity(c) for c in run['guaranteed'])
    edition = run.get('format') or {}
    rush = edition.get('id')=='rush-duel'
    from approved_relics import copy_limit, minimum
    limit = copy_limit(run)
    if run.get('format'):
        for i in run['selected']:
            cid=run['pool'][i]
            if i >= len(run['guaranteed']) and is_extra(cid) and (not edition.get('banlist') or counts[limit_identity(cid)] < generations.card_limit(run,cid)):
                chosen.append(i)
                counts[limit_identity(run['pool'][i])] += 1
    options = [i for i in range(len(run['guaranteed']),len(run['pool'])) if i not in chosen]
    score=lambda i:auto_score(run,i)
    for i in sorted(options, key=score, reverse=True):
        cid=run['pool'][i]
        if rush and not generations.rush_legends_legal([run['pool'][j] for j in chosen]+[cid]):
            continue
        if edition.get('id')=='speed-duel' and generations.speed_limited_cards([run['pool'][j] for j in chosen]+[cid],edition['parameters']['skill']) is not None:
            continue
        count=counts[limit_identity(cid)]
        if (limit is None or count<limit) and (not (edition.get('banlist') or rush) or count<generations.card_limit(run,cid)) and not is_extra(cid):
            chosen.append(i); counts[limit_identity(cid)]+=1
        if sum(not is_extra(run['pool'][j]) for j in chosen)>=minimum(run): break
    run['selected']=sorted(chosen)

# A playable draft needs enough low-level monsters, then useful spells/traps.
def auto_score(run,i):
    c=BY_ID[run['pool'][i]]
    if is_extra(c['id']): return -10000
    if c['data']['type'] & 1:
        return 3000 + max(c['atk'], c['defense']) if normal_starter(c['id']) else c['atk']-2500
    return 2500

# Auto-fill (user, 2026-11-23): the pool indices that bring the Main Deck up to its minimum, best first by auto_deck's
# score, keeping every card already chosen and the copy limit. The deck editor's arrow previews them, then adds them.
def fill_picks(run):
    from content import fixed_deck, copies_deck
    from approved_relics import copy_limit, minimum
    if fixed_deck(run) or copies_deck(run): return []
    limit=copy_limit(run);chosen=set(run['selected'])
    counts=Counter(limit_identity(run['pool'][i]) for i in chosen)
    need=minimum(run)-sum(not is_extra(run['pool'][i]) for i in chosen)
    picks=[]
    for i in sorted((i for i in range(len(run['pool'])) if i not in chosen), key=lambda i:auto_score(run,i), reverse=True):
        if need<=0: break
        cid=run['pool'][i]
        if generations.format_id(run)=='speed-duel' and generations.speed_limited_cards([run['pool'][j] for j in [*chosen,*picks]]+[cid],run['format']['parameters']['skill']) is not None:
            continue
        count=counts[limit_identity(cid)]
        if is_extra(cid) or limit is not None and count>=limit or (run.get('format') or {}).get('banlist') and count>=generations.card_limit(run,cid): continue
        picks.append(i);counts[limit_identity(cid)]+=1;need-=1
    return picks

def rewards(run, events):
    from duel_rewards import score
    return score(run,events,BY_ID)

import sys
from campaign_expansion import install
install(sys.modules[__name__])


def normal_starter(cid):
 c=BY_ID[cid];t=c['data']['type']
 return bool(t&1) and not bool(t&(generations.EXTRA_TYPES|0x80|0x2000000)) and 1<=c['level']<=4 and 'cannot be normal summoned' not in c.get('desc','').lower()
