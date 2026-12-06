// Deterministic CPU coverage for the actual authored Generations recipes.
import assert from 'node:assert/strict';
import {readFileSync, readdirSync} from 'node:fs';
import {join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {MobileDuel} from '../android/web/duel.js';
import {shuffleCPUDeck} from '../android/web/cpu-deck-model.js';

const read = path => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8').replace(/^\uFEFF/, ''));
const root = process.argv[2] ? resolve(process.argv[2]) : fileURLToPath(new URL('../android/web/', import.meta.url));
const readBuild = name => JSON.parse(readFileSync(join(root, name), 'utf8').replace(/^\uFEFF/, ''));
const config = read('../data/generations.json');
const meta = readBuild('content.json');
const chunks = readdirSync(root).filter(name => /^scripts-\d+\.json$/.test(name));
const resources = [readBuild('engine-data.json'),
  chunks.length ? Object.assign({}, ...chunks.map(readBuild)) : readBuild('scripts.json')];
const cards = [...meta.cards, ...meta.generationsCards, ...meta.tokenCards];
const byId = new Map(cards.map(card => [card.id, card]));
const matches = config.duelists.map((duelist, i) => [duelist, config.duelists[(i + 1) % config.duelists.length]]);

function deck(duelist, seed, seat) {
  const base = meta.cpuDecks[duelist.base][2];
  const pack = config.packs.find(row => row.id === duelist.pack);
  const additions = [...pack.enemy, ...pack.enemy];
  const baseMain = shuffleCPUDeck(base.main, seed, seat);
  const used = new Map();
  const legal = ids => ids.filter(id => {
    assert.ok(byId.has(id), `Missing card ${id}`);
    const row = byId.get(id);
    const canonical = byId.get(row.data.alias) || row;
    const count = used.get(canonical.name) || 0;
    used.set(canonical.name, count + 1);
    return count < 3;
  });
  return {
    main: shuffleCPUDeck(legal([...additions, ...baseMain.slice(0, Math.max(10, baseMain.length - additions.length))]), seed, seat),
    extra: legal([...pack.enemyExtra, ...base.extra]).slice(0, 15),
  };
}

const failures = [];
for (const [i, pair] of matches.entries()) {
  const seed = 200 + i;
  const [a, b] = pair.map((duelist, seat) => deck(duelist, seed, seat));
  const duel = await new MobileDuel(cards).init(resources);
  try {
    let snapshot = duel.start(a.main, b.main, 8000, 8000, 5, seed, a.extra, b.extra, '', 5, null, 5);
    let decisions = 0;
    while (!snapshot.finished && decisions < 5000) {
      snapshot = duel.respond(duel.auto());
      decisions++;
    }
    assert.ok(snapshot.finished, 'Decision limit exhausted');
    assert.deepEqual(duel.errors, []);
    console.log(`${pair[0].name} vs ${pair[1].name} — ${snapshot.turn} turns, ${decisions} decisions`);
  } catch (error) {
    failures.push({match: pair.map(duelist => duelist.name).join(' vs '), error: error.message});
  } finally {
    duel.destroy();
  }
}
assert.deepEqual(failures, []);
