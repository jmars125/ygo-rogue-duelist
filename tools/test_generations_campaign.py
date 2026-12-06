"""Exercise Generations through the Android/web campaign transport and save slots."""

from collections import Counter
import json
from pathlib import Path
import random
import sys
from tempfile import TemporaryDirectory

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT), str(ROOT / 'android')]

import campaign as game
import generations
import mobile_backend as backend
import storage


def command(action, value=None):
    return json.loads(backend.dispatch(json.dumps({'action': action, 'value': value})))


def test_campaign():
    random.seed(51)
    baseline = {card['id'] for card in game.CARDS}
    with TemporaryDirectory() as directory:
        storage.ROOT = Path(directory)
        game.RUNTIME = storage.ROOT / 'runtime'
        game.RUNTIME.mkdir()
        test_opening(baseline)
        test_modes()
        command('new', dict(character=0, slot=2, replace=True, format='evolution', easy=True))
        filler = [card['id'] for card in game.CARDS if card['data']['type'] == 17 and card['level'] <= 4][:35]
        purchased = False
        for round_index, rule in enumerate(generations.FORMATS['evolution']['rules']):
            run = backend.run
            assert generations.format_id(run) == 'evolution'
            assert run['round'] == round_index
            if round_index:
                while run.get('cursed_offer'):
                    command('cursed-skip')
                generation_packs = [(i, row) for i, row in enumerate(run['shop'])
                                    if row['kind'] == 'pack' and row['id'] in generations.PACKS]
                assert all(row['id'] in {p['id'] for p in generations.eligible_packs(run)}
                           for _, row in generation_packs)
                if generation_packs and not purchased:
                    run['gold'] = 999
                    size = len(run['pool'])
                    command('buy', generation_packs[0][0])
                    assert len(run['pool']) == size + 9
                    purchased = True
            command('auto')
            if game.validate(run):
                run['pool'].extend(filler)
                command('auto')
            assert not game.validate(run)
            command('choose', run['routes'][0])
            command('begin')
            duel = run['mobile_duel']
            assert duel['rules'] == rule
            assert set(duel['deck'] + duel['extra'] + duel['enemy'] + duel['enemyExtra']) <= (
                baseline | generations.allowed_cards(run))
            assert all(game.is_extra(card) for card in duel['extra'] + duel['enemyExtra'])
            pack = generations.choose_opponent_pack(run)
            if pack:
                assert set(pack['enemy']) <= set(duel['enemy'])
                assert set(pack['enemyExtra']) <= set(duel['enemyExtra'])
            resumed = command('select-slot', 2)['run']
            assert resumed['mobile_duel'] == duel
            assert resumed['format'] == generations.pin('evolution')
            command('finish', dict(protocol=1, id=resumed['duel']['id'], winner=0, lp=7200, events=[]))
        assert backend.run['stage'] == 'complete'
        assert len(backend.run['timeline']) == 9
        assert purchased
        assert 'format' not in command('select-slot', 1)['run']
        test_specialists()


def test_opening(baseline):
    command('new', dict(character=0, slot=1))
    assert set(backend.run['pool']) <= baseline
    command('new', dict(character=0, slot=3, format='open-rules'))
    run = backend.run
    assert {p['id'] for p in generations.eligible_packs(run)} == {
        p['id'] for p in generations.PACKS.values() if not p.get('rush')}
    assert generations.round_rules(run) == 5
    assert set(run['pool']) - baseline
    if generations.FULL:
        assert sum(generations.PACKS.get(pid, {}).get('catalog_pool', False) for pid in run['pack_ids']) >= 2
    command('restart-run')
    assert generations.format_id(backend.run) == 'open-rules'
    backend.run['format']['revision'] = '0123456789abcdef'
    backend.run['format']['packs'] = {'GEN-TUNERS': 0}
    game.save(backend.run)
    pinned = command('select-slot', 3)['run']
    assert [row['id'] for row in generations.eligible_packs(pinned)] == ['GEN-TUNERS']
    assert pinned['format']['revision'] == '0123456789abcdef'
    for row in generations.PACKS.values():
        pulls = game.open_pack(row['id'], random.Random(19))
        assert len(pulls) == len({game.print_identity(cid) for cid in pulls}) == row.get('size',9)
        assert Counter(game.is_extra(cid) for cid in row['enemyExtra'])[False] == 0
        if row.get('printings'):
            assert len(row['printings']) >= 51
            assert set(row['printings'].values()) == set(row['common']) | set(row['rare'])
            assert set(pulls) <= set(row['printings'].values())
    if generations.RUSH_CARDS:
        command('new', dict(character=0, slot=3, format='rush-duel', replace=True))
        rush = backend.run
        assert len(rush['pack_ids']) == len(rush['packs']) == 12
        assert any(pid.startswith('RD-KP') for pid in rush['pack_ids'])
        for pid, pulls in zip(rush['pack_ids'], rush['packs']):
            product = generations.PACKS[pid]
            assert product['rush'] and len(pulls) == product['size']
            assert set(pulls) <= set(product['common']) | set(product['rare'])
        command('auto')
        command('choose', rush['routes'][0])
        command('begin')
        command('finish', dict(protocol=1, id=backend.run['duel']['id'], winner=0, lp=7000, events=[]))
        shop = backend.run
        offers = [(i, offer['id']) for i, offer in enumerate(shop['shop']) if offer['kind']=='pack']
        assert offers and all(generations.PACKS[pid]['rush'] for _, pid in offers)
        purchase = next((offer for offer in offers if offer[1].startswith('RD-KP')), None)
        assert purchase
        index, pid = purchase
        before = len(shop['pool'])
        shop['gold'] = 999
        command('buy', index)
        pulls = backend.run['pool'][before:]
        assert len(pulls) == 5
        assert set(pulls) <= set(generations.PACKS[pid]['printings'].values())
        assert set(pulls) <= set(storage.registered_cards())
        resumed = command('select-slot', 3)['run']
        assert resumed['pool'][before:] == pulls
        assert resumed['shop'][index]['sold']


def test_modes():
    modes = [('legacy', {}, 1), ('chaos', {}, 5), ('draft', {}, 5), ('sealed', {}, 5), ('endless', {}, 5),
             ('daily', {}, 5), ('weekly', {}, 5)]
    if generations.FULL:
        modes.extend([('historical', {'year': 1999}, 1), ('historical', {'year': 2014}, 3),
                      ('world-championship', {'year': 2026}, 5)])
        for era, (_, _, _, rule) in generations.ERAS.items():
            modes.append(('generation', {'era': era}, rule))
        for snapshot in ('edison','redu','hat'):
            if snapshot in generations.BANLISTS:
                limits=generations.BANLISTS[snapshot]
                modes.append(('historical', {'year': int(limits['pool_cutoff'][:4]),'snapshot':snapshot}, limits['rules']))
        if 2025 in generations.WORLD_EVENTS:
            modes.append(('world-championship', {'year':2025}, 5))
        if 'goat-2005-04-01' in generations.BANLISTS:
            modes.append(('historical', {'year': 2005, 'snapshot': 'goat-2005-04-01'}, 1))
    if 'speed-duel' in generations.public_settings():
        modes.append(('speed-duel', {'skill': 300201002}, 2))
    if generations.RUSH_CARDS:
        modes.append(('rush-duel', {}, 2))
    if generations.CUSTOM_CARDS:
        modes.append(('custom-recovery', {}, 5))
    for mode, parameters, rule in modes:
        opened = command('new', dict(character=0, slot=2, replace=True, format=mode, parameters=parameters))
        run = backend.run
        assert generations.format_id(run) == mode, (mode, opened)
        if mode in ('draft','sealed'):
            assert len(run['packs']) == 6
        if mode in generations.CHALLENGES:
            expected = (run['character'], run['pool'], run['pack_ids'], run['routes'])
            assert expected[0] == generations.CHALLENGES[mode]
            command('restart-run')
            run = backend.run
            assert (run['character'], run['pool'], run['pack_ids'], run['routes']) == expected
        command('auto')
        assert game.validate(run) is None, (mode, parameters, game.validate(run))
        command('choose', run['routes'][0])
        command('begin')
        duel = run['mobile_duel']
        assert duel['rules'] == rule
        if mode in generations.SCOPED:
            eligible = generations.allowed_cards(run)
            for zone in ('deck','extra','enemy','enemyExtra'):
                assert set(duel[zone]) <= eligible
            for deck in (duel['deck'] + duel['extra'], duel['enemy'] + duel['enemyExtra']):
                counts = Counter(game.limit_identity(cid) for cid in deck)
                assert all(counts[game.limit_identity(cid)] <= generations.card_limit(run, cid) for cid in deck)
        if mode == 'world-championship':
            assert min(len(duel['deck']), len(duel['enemy'])) >= 40
            if parameters['year'] in generations.WORLD_EVENTS:
                event=generations.WORLD_EVENTS[parameters['year']]
                assert run['format']['banlist']==event
                assert run['format']['until']==generations.BANLISTS[event]['pool_cutoff']
        if mode=='historical' and 'region' in run['format']['parameters']:
            scope=run['format']['parameters']['region']
            assert all(generations.release_by(cid,run['format']['until'],scope)
                       for deck in ('deck','extra','enemy','enemyExtra') for cid in duel[deck])
        if mode == 'speed-duel':
            assert (duel['lp'],duel['enemyLP'],duel['draw'],duel['enemyDraw']) == (4000,4000,4,4)
            assert duel['format']['skills'][0] == parameters['skill']
            assert parameters['skill'] in storage.registered_cards()
        if mode == 'rush-duel':
            assert min(len(duel['deck']), len(duel['enemy'])) >= 40
            assert (duel['lp'],duel['enemyLP'],duel['draw'],duel['enemyDraw']) == (8000,8000,4,4)
        if mode in generations.SCOPED | {'draft','sealed'}:
            originally_owned = run['pool'][:]
            command('finish', dict(protocol=1, id=run['duel']['id'], winner=0, lp=7200, events=[]))
            if mode == 'draft':
                assert all(row['kind'] in ('pack','artifact') for row in backend.run['shop'])
            if mode == 'sealed':
                assert backend.run['pool'] == originally_owned
                assert all(row['kind']=='artifact' for row in backend.run['shop'])
            if mode in generations.SCOPED:
                for row in backend.run['shop']:
                    if row['kind'] == 'pack':
                        assert set(game.open_pack(row['id'], random.Random(3), eligible)) <= eligible


def test_specialists():
    classic = command('select-slot', 1)['run']
    assert not set(classic['routes']) & generations.DUELISTS.keys()
    command('new', dict(character=0, slot=2, replace=True, format='evolution'))
    run = backend.run
    run['round'] = 2
    game.routes(run)
    assert run['opponent'] in generations.DUELISTS
    command('auto')
    command('begin')
    opponent = run['opponent']
    command('finish', dict(protocol=1, id=run['duel']['id'], winner=0, lp=7200,
                           events=[dict(kind='summon', card=60800381, method='special')]))
    assert opponent in storage.profile()['generation_duelists']
    assert opponent in backend.run['generation_unlocks']
    assert storage.profile()['generation_mastery']['0'] == ['Synchro']
    profile = storage.profile()
    profile['generation_duelists'] = list(generations.DUELISTS)
    storage.write(storage.ROOT / 'profile.json', profile)
    for index, row in generations.DUELISTS.items():
        command('new', dict(character=index, slot=3, replace=True, format='open-rules'))
        assert set(generations.PACKS[row['pack']]['starter']) <= set(backend.run['pool'])
        command('auto')
        assert not game.validate(backend.run)


def serve_test_transport():
    with TemporaryDirectory() as directory:
        storage.ROOT = Path(directory)
        game.RUNTIME = storage.ROOT / 'runtime'
        game.RUNTIME.mkdir()
        for line in sys.stdin:
            try:
                request = json.loads(line)
                if request['action'] == 'seed':
                    random.seed(request['value'])
                    response = {}
                else:
                    response = json.loads(backend.dispatch(line))
            except (ValueError, KeyError) as error:
                response = {'error': str(error)}
            print(json.dumps(response), flush=True)


if __name__ == '__main__':
    if sys.argv[1:] == ['--bridge']:
        serve_test_transport()
    else:
        test_campaign()
        print('PASS both Generations formats, Classic isolation, boosters, purchases, nine saved/resumed encounters, and all specialist starts')
