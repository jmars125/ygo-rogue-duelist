import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {MobileDuel} from '../android/web/duel.js';
import {I, L, M, R} from '../android/web/engine.js';
import {duelBoardLayout} from '../android/web/modern-field.js';

const load = name => JSON.parse(readFileSync(new URL(name, import.meta.url), 'utf8'));
const meta = load('../android/web/content.json');
const extension = load('../android/web/generations-engine.json');
const recovered = load('../data/generations-recovered.json');
const goat = load('../data/generations-goat.json');
const scripts = {...load('../android/web/scripts.json'), ...extension.scripts};
for (const [name, script] of Object.entries(extension.constant_additions)) scripts[name] += script;
const data = {...load('../android/web/engine-data.json'), ...extension.engine_data};
const cards = [...meta.cards, ...meta.generationsCards, ...meta.tokenCards, ...meta.speedDuelSkills];
const byId = new Map(cards.map(card => [card.id, card]));
const filler = Array(20).fill(70781052);
const engine = await new MobileDuel(cards).init([data, scripts]);
let started = 0;
const errors = [];

for (const card of recovered.cards) {
  assert.ok(byId.has(card.id), `Missing recovered printing ${card.id}`);
  const extra = Boolean(card.data.type & 0x4802040);
  try {
    engine.start(extra ? filler : [card.id, ...filler], filler, 8000, 8000, 5, 7,
      extra ? [card.id] : [], [], '', 5, null, 5);
    assert.deepEqual(engine.errors, []);
    started++;
  } catch (error) {
    errors.push([card.id, card.name, error.message]);
  } finally {
    engine.destroy();
  }
}
console.log('Recovered Standard and Custom starts', started, '/', recovered.cards.length);
let goatStarts = 0;
for (const [id, code] of Object.entries(goat.codes)) {
  const cid = Number(id);
  try {
    const extra = Boolean(data[code].type & 0x40);
    engine.start(extra ? filler : Array(20).fill(cid), filler, 8000, 8000, 5, 7,
      extra ? [cid] : [], [], '', 5, null, 1, {id:'goat'});
    assert.equal(engine.codeForDuel(cid), code);
    assert.equal(engine.printings.get(code), cid);
    assert.deepEqual(engine.errors, []);
    goatStarts++;
  } catch (error) {
    errors.push([cid, code, error.message]);
  } finally {
    engine.destroy();
  }
}
console.log('April 2005 GOAT card variants', goatStarts, '/', Object.keys(goat.codes).length);
for(const [id,canonical] of Object.entries(recovered.canonical_aliases)){
 const card=byId.get(Number(id));
 assert.equal(card.engine_id,canonical);
 assert.ok(data[canonical]);
 assert.ok(scripts[`c${canonical}.lua`]);
}

let skillStarts = 0;
for (const skill of meta.speedDuelSkills) {
  try {
    const state = engine.start(filler, filler, 4000, 4000, 4, 7, [], [], '', 4, null, 2,
      {id: 'speed-duel', skills: [skill.id, 300201002]});
    assert.deepEqual(engine.errors, []);
    assert.deepEqual(duelBoardLayout(state,L).slots.filter(s=>s.location===L.MZONE&&s.player===0).map(s=>s.sequence),[1,2,3]);
    assert.equal(state.skills[0].id, skill.id);
    assert.ok(state.players[0].hand.every(card => !(data[card?.code]?.type & 0x8000000)));
    skillStarts++;
  } catch (error) {
    errors.push([skill.id, skill.name, error.message]);
  } finally {
    engine.destroy();
  }
}
console.log('Speed Duel Skill starts', skillStarts, '/', meta.speedDuelSkills.length);
assert.deepEqual(errors, []);

function summon(state) {
  assert.equal(state.pending.type,M.SELECT_IDLECMD);
  assert.ok(state.pending.summons.length);
  state=engine.respond({type:R.SELECT_IDLECMD,action:I.SELECT_SUMMON,index:0});
  if(state.pending?.type===M.SELECT_PLACE)state=engine.respond(engine.choices()[0].response);
  return state;
}

const rescueCat = 14878871;
const beast = 22567609;
try {
  const deck = [...Array(15).fill(beast), ...Array(5).fill(rescueCat)];
  let state = engine.start(deck, filler, 8000, 8000, 5, 7, [], [], '', 5, null, 1, {id:'goat'});
  const code = goat.codes[rescueCat];
  assert.ok(state.pending.summons.some(card => card.code === code));
  state = engine.respond({type:R.SELECT_IDLECMD,action:I.SELECT_SUMMON,
    index:state.pending.summons.findIndex(card => card.code === code)});
  for (let step=0;step<20 && state.pending?.type!==M.SELECT_IDLECMD;step++) state=engine.respond(engine.auto());
  assert.equal(state.pending.type, M.SELECT_IDLECMD);
  const index = state.pending.activates.findIndex(entry => entry.code === code);
  assert.ok(index >= 0, 'GOAT Rescue Cat has an activatable effect');
  state = engine.respond({type:R.SELECT_IDLECMD,action:I.SELECT_ACTIVATE,index});
  for (let step=0;step<20 && state.pending?.type!==M.SELECT_IDLECMD;step++) state=engine.respond(engine.auto());
  assert.equal(state.players[0].monsters.filter(card => card?.code === engine.codeForDuel(beast)).length,2);
  assert.deepEqual(engine.errors, []);
} finally {engine.destroy()}
console.log('GOAT Rescue Cat resolves through its period script');

const genie=Array(20).fill(97590747);
try {
  const speed=engine.start(genie,genie,4000,4000,4,7,[],[],'',4,null,2,
    {id:'speed-duel',skills:[300201001,300201002]});
  assert.equal(speed.players[0].spells[5]?.code,300201001);
  const summoned=summon(speed);
  assert.equal(summoned.players[0].monsters.find(Boolean).attack,2000);
  assert.deepEqual(engine.errors,[]);
} finally {engine.destroy()}

const rush=Array(40).fill(160001001);
try {
  const state=engine.start(rush,rush,8000,8000,4,7,[],[],'',4,null,2,{id:'rush-duel'});
  assert.equal(state.players[0].hand.filter(Boolean).length,5);
  assert.equal(state.players[1].hand.filter(Boolean).length,4);
  const twice=summon(summon(state));
  assert.equal(twice.players[0].monsters.filter(Boolean).length,2);
  assert.deepEqual(engine.errors,[]);
} finally {engine.destroy()}
console.log('Speed Skill modifies attack and Rush permits two Normal Summons in one turn');

const crystal=Array(20).fill(7093411);
const crystalScenario=`
local fixture=Effect.GlobalEffect()
fixture:SetType(EFFECT_TYPE_FIELD|EFFECT_TYPE_CONTINUOUS)
fixture:SetCode(EVENT_SUMMON_SUCCESS)
fixture:SetOperation(function(e,tp,eg)
 e:Reset()
 local card=eg:GetFirst()
 Duel.Destroy(card,REASON_EFFECT)
 assert(card:IsLocation(LOCATION_SZONE) and card:GetCounter(0x1f01)==1,"Missing crystallization")
 assert(Duel.GetFusionMaterial(0):IsContains(card),"Crystal cannot serve as Fusion Material")
 Duel.SpecialSummon(card,0,0,0,true,false,POS_FACEUP)
 assert(card:IsLocation(LOCATION_MZONE) and card:GetCounter(0x1f01)==0,"Counter survived Special Summon")
end)
Duel.RegisterEffect(fixture,0)
`;
try {
 let state=engine.start(crystal,crystal,4000,4000,4,7,[],[],crystalScenario,4,null,2,
   {id:'speed-duel',skills:[300302038,300201002]});
 assert.equal(state.skills[0].faceUp,true);
 state=engine.respond({type:R.SELECT_IDLECMD,action:I.SELECT_SUMMON,index:0});
 let accepted=false;
 for(let step=0;step<20&&state.pending?.type!==M.SELECT_IDLECMD;step++){
  const prompt=state.pending;
  if(prompt.type===M.SELECT_YESNO)accepted=true;
  const answer=prompt.type===M.SELECT_YESNO?{type:R.SELECT_YESNO,yes:true}:
   prompt.type===M.SELECT_EFFECTYN?{type:R.SELECT_EFFECTYN,yes:false}:engine.auto();
  state=engine.respond(answer);
 }
 assert.equal(accepted,true);
 assert.equal(state.players[0].monsters.find(Boolean)?.code,7093411);
 assert.deepEqual(engine.errors,[]);
} finally {engine.destroy()}
console.log('Rainbow Crystal Collection replaces destruction and clears the counter on Special Summon');

if(process.env.GENERATIONS_TEST_ALL_RUSH==='1'){
 const rushCards=meta.generationsCards.filter(card=>card.format==='rush-duel');
 const failures=[];
 for(const card of rushCards){
  const flags=card.data.type;
  const extra=Boolean(flags&0x40||(flags&0x81)===0x81);
  try{
   engine.start(extra?rush:[card.id,...rush],rush,8000,8000,4,7,extra?[card.id]:[],[],'',4,null,2,{id:'rush-duel'});
   if(engine.errors.length)throw Error(engine.errors.at(-1));
  }catch(error){failures.push([card.id,card.name,error.message])}
  finally{engine.replayRecord=null;engine.destroy()}
 }
 console.log('Rush Duel starts',rushCards.length-failures.length,'/',rushCards.length);
 assert.deepEqual(failures,[]);
}

if (process.env.GENERATIONS_TEST_ALL_STANDARD === '1') {
  const standard = new Map([...meta.cards, ...meta.generationsCards]
    .filter(card => !['custom','rush-duel'].includes(card.format)).map(card => [card.id, card]));
  const failures = [];
  for (const card of standard.values()) {
    try {
      assert.ok(data[card.engine_id ?? card.id], 'Missing engine record');
      const extra = Boolean(card.data.type & 0x4802040);
      const state = engine.start(extra ? filler : [card.id, ...filler], filler, 8000, 8000, 5, 7,
        extra ? [card.id] : [], [], '', 5, null, 5);
      assert.ok(state.pending || state.finished, 'No first decision');
      assert.deepEqual(engine.errors, []);
    } catch (error) {
      failures.push([card.id, card.name, error.message]);
    } finally {
      engine.replayRecord = null;
      engine.destroy();
    }
  }
  console.log('Standard card starts', standard.size - failures.length, '/', standard.size);
  assert.deepEqual(failures, []);
}
