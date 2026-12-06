// Validate staged card registration or exercise the built Glorious Victors pack in complete duels.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {DuelEngine, loadDuelResources} from '../android/web/engine.js';
import {MobileDuel} from '../android/web/duel.js';
import {shuffleCPUDeck} from '../android/web/cpu-deck-model.js';

const read = path => JSON.parse(readFileSync(path, 'utf8'));
const web = 'android/web';
const extra = card => Boolean(card.data.type & 0x4802040);
const originalError = console.error;
console.error = (...args) => { if (args[0] !== 'OCG') originalError(...args); };

async function registration(folder) {
  const bytes = readFileSync(join(folder, 'overlay.json'));
  const stage = JSON.parse(bytes);
  const scripts = {...read(join(web, 'scripts.json')), ...stage.scripts};
  for (const [name, code] of Object.entries(stage.constant_additions || {})) scripts[name] += code;
  const resources = [
    {...read(join(web, 'engine-data.json')), ...stage.engine_data},
    scripts,
  ];
  const engine = await new DuelEngine(stage.cards).init(resources);
  const filler = Array(12).fill(70781052);
  const passed = [];
  const failures = {};
  for (const card of stage.cards) {
    try {
      const state = engine.start(extra(card) ? filler : [card.id, ...filler], filler,
        8000, 8000, 5, 9, extra(card) ? [card.id] : [], [], '', 5, null, 5);
      assert.ok(state.pending || state.finished, 'No first decision');
      assert.equal(engine.errors.length, 0, engine.errors.slice(0, 4).join('\n'));
      passed.push(card.id);
    } catch (error) {
      failures[card.id] = error.message;
    } finally {
      engine.destroy();
    }
  }
  const overlay_sha256 = createHash('sha256').update(bytes).digest('hex');
  writeFileSync(join(folder, 'wasm-probe.json'), JSON.stringify({overlay_sha256, passed, failures}, null, 2));
  console.log('Registration passed:', passed.length, 'failed:', Object.keys(failures).length);
}

async function gloriousVictors() {
  globalThis.fetch = async path => new Response(readFileSync(join(web, path)));
  const meta = read(join(web, 'content.json'));
  const pack = meta.generationsPacks.find(row => row.id === 'GEN-GLVI');
  assert.ok(pack, 'Sync the client with the staged Glorious Victors data first');
  const ids = new Set([...pack.common, ...pack.rare]);
  assert.equal(ids.size, 60);
  const cards = [...meta.cards, ...meta.generationsCards, ...meta.tokenCards];
  const product = cards.filter(card => ids.has(card.id));
  assert.equal(product.length, 60);
  const resources = await loadDuelResources();
  for (const id of ids) assert.ok(resources[0][id], `Missing engine record ${id}`);
  const themes = [/Zenet/, /Raise Moon/, /Trirealm Rift/];
  const supportIds = new Set([39111158, 62514770, 85852291, 52467217, 92826944, 67723438, 89558743, 70711847, 63845230]);
  const extraIds = new Set([22110647, 82308875, 95784714, 96334243]);
  for (let i = 0; i < 6; i++) {
    const seed = 519 + i;
    const decks = [0, 1].map(seat => {
      const theme = product.filter(card => themes[(i + seat) % themes.length].test(card.name));
      const support = product.filter(card => supportIds.has(card.id));
      const toolbox = product.filter(card => extraIds.has(card.id));
      return {
        main: shuffleCPUDeck([...theme, ...support].filter(card => !extra(card))
          .flatMap(card => [card.id, card.id]).slice(0, 40), seed, seat),
        extra: [...theme, ...toolbox].filter(extra).map(card => card.id),
      };
    });
    const duel = await new MobileDuel(cards).init(resources);
    try {
      let state = duel.start(decks[0].main, decks[1].main, 8000, 8000, 5, seed,
        decks[0].extra, decks[1].extra, '', 5, null, 5);
      let decisions = 0;
      while (!state.finished && decisions < 3500) {
        state = duel.respond(duel.auto());
        decisions++;
      }
      assert.ok(state.finished, 'Decision limit exhausted');
      assert.equal(duel.errors.length, 0, duel.errors.slice(0, 6).join('\n'));
      console.log(`PASS Glorious Victors matchup ${i + 1}: ${state.turn} turns, ${decisions} decisions`);
    } finally {
      duel.destroy();
    }
  }
}

if (process.argv[2] === '--registration') await registration(process.argv[3]);
else await gloriousVictors();
