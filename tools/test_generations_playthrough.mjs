// A seeded Easy playthrough with the real campaign, shops, deck editor and WebAssembly results.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {createInterface} from 'node:readline';
import {MobileDuel} from '../android/web/duel.js';

const read = name => JSON.parse(readFileSync(new URL(`../android/web/${name}`, import.meta.url), 'utf8'));
const meta = read('content.json');
const cards = [...meta.cards, ...meta.generationsCards, ...meta.tokenCards, ...(meta.speedDuelSkills || [])];
const known = new Map(cards.map(card => [card.id, card]));
const overlay = read('generations-engine.json');
const scripts = {...read('scripts.json'), ...overlay.scripts};
for (const [name, text] of Object.entries(overlay.constant_additions ?? {})) scripts[name] = (scripts[name] ?? '') + text;
const resources = [{...read('engine-data.json'), ...overlay.engine_data}, scripts];
const stapleNames = /^(Raigeki|Monster Reborn|Pot of Greed|Change of Heart|Dark Hole|Mirror Force|Snatch Steal|Graceful Charity|Swords of Revealing Light|Ring of Destruction|Torrential Tribute|Bottomless Trap Hole|Lightning Vortex|Premature Burial|Call of the Haunted|Mystical Space Typhoon|Book of Moon|Harpie's Feather Duster)$/;
const server = spawn('python', ['-B', '-u', 'tools/test_generations_campaign.py', '--bridge'],
  {stdio: ['pipe', 'pipe', 'inherit']});
const lines = createInterface({input: server.stdout})[Symbol.asyncIterator]();

async function command(action, value) {
  server.stdin.write(JSON.stringify({action, value}) + '\n');
  const next = await lines.next();
  assert.ok(!next.done, 'Campaign test transport exited');
  const response = JSON.parse(next.value);
  assert.equal(response.error, undefined, action);
  return response.run ?? response.result ?? response;
}

function valueInSimpleDeck(card) {
  if (card.data.type & 1) {
    if (card.level > 4) return card.atk >= 2600 ? 1500 : -500;
    return 2300 + card.atk + (card.data.type & 32 ? 170 : 0);
  }
  if (stapleNames.test(card.name)) return 5350;
  if (/destroy|banish|draw|return|negate/i.test(card.desc)) return card.data.type & 4 ? 3400 : 3350;
  return 900;
}

async function chooseDeck(run, minimum) {
  const eligible = run.pool.map((id, i) => ({i, card: known.get(id)}))
    .filter(({card}) => !(card.data.type & 0x4802040))
    .sort((a, b) => valueInSimpleDeck(b.card) - valueInSimpleDeck(a.card));
  const desired = new Set();
  const copies = new Map();
  for (const {i, card} of eligible) {
    const name = (known.get(card.data.alias) ?? card).name;
    const count = copies.get(name) ?? 0;
    if (count >= 3) continue;
    copies.set(name, count + 1);
    desired.add(i);
    if (desired.size === minimum) break;
  }
  assert.equal(desired.size, minimum);
  const changes = [
    ...run.selected.filter(i => !desired.has(i)),
    ...[...desired].filter(i => !run.selected.includes(i)),
  ];
  if (changes.length) await command('toggle', changes);
}

async function play(run) {
  const duel = await new MobileDuel(cards).init(resources);
  const d = run.mobile_duel;
  try {
    let snapshot = duel.start(d.deck, d.enemy, d.lp, d.enemyLP, d.draw, d.seed,
      d.extra, d.enemyExtra, d.passives, d.enemyDraw, null, d.rules, d.format ?? null);
    for (let decisions = 0; decisions < 5000 && !snapshot.finished; decisions++) {
      snapshot = duel.respond(duel.auto());
    }
    assert.ok(snapshot.finished, 'Duel exceeded the decision limit');
    assert.deepEqual(duel.errors, []);
    console.log(`Duel ${run.round + 1} · ${d.format?.id ?? `MR${d.rules ?? 1}`} · ${snapshot.turn} turns`);
    return {
      id: run.duel.id, protocol: 1, winner: snapshot.finished.player, lp: snapshot.lp[0],
      reason: snapshot.finished.reason, events: duel.summary(),
    };
  } finally {
    duel.destroy();
  }
}

try {
  await command('seed', Number(process.env.GENERATIONS_TEST_SEED ?? 177));
  const format=process.env.GENERATIONS_DUEL_FORMAT;
  if(format||process.env.GENERATIONS_MODE_MATRIX==='1'){
    const modes=format?[format]:['classic',...Object.keys(meta.runFormats)];
    for(const mode of modes){
      await command('seed',161);
      const parameters=mode==='speed-duel'?{skill:300201001}:
        mode==='historical'?{year:2005,region:'TCG',snapshot:'goat-2005-04-01'}:{};
      let run=await command('new',{character:0,slot:1,replace:true,format:mode,parameters});
      await command('auto');
      await command('choose',run.routes[0]);
      const started=await command('begin');
      if(mode==='historical')assert.equal(started.mobile_duel.format?.id,'goat');
      const resumed=await command('select-slot',1);
      assert.deepEqual(resumed.mobile_duel,started.mobile_duel);
      const result=await play(resumed);
      run=await command('finish',result);
      assert.equal(run.stage,result.winner===0?'shop':'gameover');
      console.log('PASS complete AI versus AI campaign duel',mode);
    }
  }else{
  let run = await command('new', {character: 0, slot: 1, easy: true, format: 'evolution'});
  for (let round = 0; round < 9; round++) {
    if (run.cursed_offer) run = await command('cursed-skip');
    if (run.reward_slots?.pending) run = await command('reward-accept', 0);
    if (round) {
      const strong = run.shop.map((row, index) => ({row, index})).filter(({row}) =>
        row.kind === 'single' && stapleNames.test(known.get(Number(row.id))?.name));
      for (const {index} of strong) {
        if (!run.shop[index].sold && run.shop[index].price <= run.gold) run = await command('buy', index);
      }
      const item = run.shop.findIndex(row => row.kind === 'pack' && !row.sold && row.price <= run.gold);
      if (item >= 0) run = await command('buy', item);
    }
    await chooseDeck(run, Math.min(40, 20 + 10 * Math.floor(round / 3)));
    await command('choose', run.routes[0]);
    const result = await play(await command('begin'));
    assert.equal(result.winner, 0, `Expected a victory in duel ${round + 1}`);
    run = await command('finish', result);
  }
  assert.equal(run.stage, 'complete');
  assert.equal(run.timeline.length, 9);
  console.log('PASS complete nine-duel Generations run using real engine results');
  }
} finally {
  server.stdin.end();
  await lines.return();
}
