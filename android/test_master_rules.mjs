import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DuelEngine, M, R, I, L} from './web/engine.js';
import {MobileDuel} from './web/duel.js';

const scripts = JSON.parse(readFileSync(new URL('./web/scripts.json', import.meta.url)));
const ID = {normal: 90100101, tuner: 90100102, low: 90100103, high: 90100104, link: 90100105,
  xyz: 90100106, synchro: 90100107, observer: 90100108, reserve: 90100109};
const rows = Object.fromEntries([
  [ID.normal, 0x11, 4],
  [ID.tuner, 0x1011, 3],
  [ID.low, 0x1000021, 4, 1, 1],
  [ID.high, 0x1000021, 4, 8, 8],
  [ID.link, 0x4000021, 2, 0, 0, 0x82],
  [ID.xyz, 0x800021, 4],
  [ID.synchro, 0x2021, 7],
  [ID.observer, 0x2, 0],
  [ID.reserve, 0x1000021, 4, 2, 7],
].map(([code,type,level,lscale=0,rscale=0,link_marker=0])=>[
  code,{code,alias:0,setcodes:[],type,level,attribute:1,race:1,
    attack:{[ID.normal]:1600,[ID.tuner]:1700,[ID.link]:2200,[ID.xyz]:2500,[ID.synchro]:2600}[code]??1000,
    defense:500,lscale,rscale,link_marker},
]));
for(const [id, body] of [
  [ID.normal,''],
  [ID.tuner,''],
  [ID.low,'Pendulum.AddProcedure(c)'],
  [ID.high,'Pendulum.AddProcedure(c)'],
  [ID.reserve,'Pendulum.AddProcedure(c)'],
  [ID.link,`Link.AddProcedure(c,aux.TRUE,2,2)
c:EnableReviveLimit()
local e=Effect.CreateEffect(c)
e:SetType(EFFECT_TYPE_IGNITION)
e:SetRange(LOCATION_MZONE)
e:SetOperation(function(e)
 local source=e:GetHandler()
 Duel.SendtoGrave(source,REASON_EFFECT)
 if Duel.GetChainInfo(0,CHAININFO_TRIGGERING_LINK)~=2 then error("Link rating lost after movement") end
 Duel.Recover(0,100,REASON_EFFECT)
end)
c:RegisterEffect(e)`],
  [ID.xyz,'Xyz.AddProcedure(c,aux.TRUE,4,2)\nc:EnableReviveLimit()'],
  [ID.synchro,'Synchro.AddProcedure(c,nil,1,1,Synchro.NonTuner(aux.TRUE),1,1)\nc:EnableReviveLimit()'],
  [ID.observer,`local e=Effect.CreateEffect(c)
e:SetType(EFFECT_TYPE_ACTIVATE)
e:SetCode(EVENT_FREE_CHAIN)
e:SetOperation(function()
 local link,left,right,code=Duel.GetChainInfo(0,CHAININFO_TRIGGERING_LINK,
  CHAININFO_TRIGGERING_LSCALE,CHAININFO_TRIGGERING_RSCALE,CHAININFO_TRIGGERING_CODE)
 if link~=0 or left~=0 or right~=0 or code~=${ID.observer} then error("Unexpected chain properties") end
 local reserve=Duel.GetFirstMatchingCard(Card.IsCode,0,LOCATION_MZONE,0,nil,${ID.reserve})
 if reserve then Duel.Destroy(reserve,REASON_EFFECT) end
 Duel.Recover(0,100,REASON_EFFECT)
end)
c:RegisterEffect(e)`],
]) scripts[`c${id}.lua`]=`function c${id}.initial_effect(c)\n${body}\nend`;

const make = (Engine=DuelEngine) => new Engine(Object.keys(rows).map(id=>({id:Number(id),name:String(id)}))).init([rows,scripts]);
const start = (e,rules,deck,extra=[],passives='') =>
  e.start(deck,Array(20).fill(ID.normal),8000,8000,5,42,extra,[],passives,5,null,rules);

for(const rules of [null,1,2,3,4,5]){
  const e=await make();
  try{
    const state=start(e,rules,Array(20).fill(ID.normal));
    assert.equal(state.rules,rules??1);
    assert.equal(state.players[0].hand.length,rules===null||rules<3?6:5);
    assert.equal(state.players[0].monsters.length,rules>=4?7:5);
    assert.equal(e.replayRecord.start[11],rules);
    if(rules>=3){
      assert.equal(state.players[0].spells.length,8);
      assert.deepEqual(state.players[0].faceUpExtra,[]);
    }
    assert.deepEqual(e.errors,[]);
  }finally{e.destroy()}
}
console.log('PASS Master Rules 1–5, first-turn draw, modern field size and replay header');

const setUp = (rules, fields, hand=[], extra=[]) => {
  const add = (id, p, zone, sequence=0, position='POS_FACEUP_ATTACK') =>
    `Debug.AddCard(${id},${p},${p},${zone},${sequence},${position})`;
  return [
    `Debug.ReloadFieldBegin(DUEL_MODE_MR${rules},1)`,
    'Debug.SetPlayerInfo(0,8000,0,1)',
    'Debug.SetPlayerInfo(1,8000,0,1)',
    ...fields.map((id,i)=>add(id,0,'LOCATION_MZONE',i)),
    ...hand.map(id=>add(id,0,'LOCATION_HAND',0,'POS_FACEDOWN')),
    ...extra.map(id=>add(id,0,'LOCATION_EXTRA',0,'POS_FACEDOWN_DEFENSE')),
    ...Array.from({length:10},()=>add(ID.normal,0,'LOCATION_DECK',0,'POS_FACEDOWN')),
    ...Array.from({length:10},()=>add(ID.normal,1,'LOCATION_DECK',0,'POS_FACEDOWN')),
    'Debug.ReloadFieldEnd()',
  ].join('\n');
};

async function staged(rules, fields, hand, extra, test, Engine){
  const e=await make(Engine);
  try{
    e.start([],[],8000,8000,0,73,[],[],setUp(rules,fields,hand,extra),0,null,rules);
    e.core.startDuel(e.h);
    const state=e.advance();
    test(e,state);
    assert.deepEqual(e.errors,[]);
  }finally{e.destroy()}
}

function chooseIdle(e,name,list,action){
  const m=e.pending;
  assert.equal(m.type,M.SELECT_IDLECMD);
  const index=m[list].findIndex(c=>c.code===name);
  assert.ok(index>=0,`Could not find legal card ${name} in ${list}`);
  return e.respond({type:R.SELECT_IDLECMD,index,action});
}
function finishAction(e,card){
  let state=e.snapshot();
  for(let i=0;i<12&&e.pending.type!==M.SELECT_IDLECMD;i++){
    const m=e.pending;
    let response;
    if(m.type===M.SELECT_UNSELECT_CARD)response={type:R.SELECT_UNSELECT_CARD,index:m.can_finish?null:0};
    else if(m.type===M.SELECT_PLACE){
      const places=e.choices(m);
      const extra=card===ID.link?places.find(c=>c.response.places[0].sequence===5):null;
      response=extra?.response||places[0].response;
    }else response=e.auto(m);
    state=e.respond(response);
  }
  assert.equal(e.pending.type,M.SELECT_IDLECMD);
  return state;
}

for(const rules of [4,5])await staged(rules,[ID.normal,ID.normal],[],[ID.link],(e)=>{
  chooseIdle(e,ID.link,'special_summons',I.SELECT_SPECIAL_SUMMON);
  const state=finishAction(e,ID.link);
  assert.equal(state.players[0].monsters[5].code,ID.link);
  assert.deepEqual(state.players[0].monsters[5].link,{rating:2,marker:0x82});
});
await staged(5,[ID.normal,ID.normal],[],[ID.xyz],(e)=>{
  chooseIdle(e,ID.xyz,'special_summons',I.SELECT_SPECIAL_SUMMON);
  const xyz=finishAction(e,ID.xyz).players[0].monsters.find(c=>c?.code===ID.xyz);
  assert.equal(xyz.rank,4);
  assert.deepEqual(xyz.overlayCards,[ID.normal,ID.normal]);
});
await staged(5,[ID.tuner,ID.normal],[],[ID.synchro],(e)=>{
  chooseIdle(e,ID.synchro,'special_summons',I.SELECT_SPECIAL_SUMMON);
  const synchro=finishAction(e,ID.synchro).players[0].monsters.find(c=>c?.code===ID.synchro);
  assert.equal(synchro.level,7);
});
console.log('PASS real Link, Xyz and Synchro procedures, placement and material snapshots');

for(const rules of [3,4,5])await staged(rules,[],[ID.low,ID.high,ID.reserve],[],(e)=>{
  chooseIdle(e,ID.low,'activates',I.SELECT_ACTIVATE);
  const first=finishAction(e).players[0].spells;
  assert.equal(first[rules===3?6:0].leftScale,1);
  chooseIdle(e,ID.high,'activates',I.SELECT_ACTIVATE);
  const second=finishAction(e).players[0].spells;
  assert.equal(second[rules===3?7:4].rightScale,8);
  const pendulum=e.pending.special_summons.findIndex(c=>c.code===ID.low||c.code===ID.high);
  assert.ok(pendulum>=0,'The engine must offer Pendulum Summon');
  e.respond({type:R.SELECT_IDLECMD,index:pendulum,action:I.SELECT_SPECIAL_SUMMON});
  const result=finishAction(e).players[0];
  assert.ok(result.monsters.some(c=>c?.code===ID.reserve));
});
console.log('PASS Pendulum Summon in separate and shared Pendulum Zones');

for(const rules of [3,4,5])await staged(rules,[],[ID.low,ID.high,ID.reserve],[],(e,state)=>{
  for(let steps=0;steps<24&&state.player===0;steps++){
    const field=state.players[0];
    if(field.monsters.some(c=>c?.code===ID.reserve)&&field.monsters.some(c=>c?.code===ID.normal)
       &&field.spells.some(c=>c?.code===ID.low)&&field.spells.some(c=>c?.code===ID.high))return;
    state=e.respond(e.auto());
  }
  assert.fail('CPU did not pair the two scales and Pendulum Summon both legal monsters');
},MobileDuel);
console.log('PASS CPU finds and activates a useful scale pair and handles a multi-card Pendulum Summon');

await staged(5,[ID.reserve],[ID.observer],[ID.link],(e)=>{
  chooseIdle(e,ID.observer,'activates',I.SELECT_ACTIVATE);
 const state=finishAction(e);
 assert.equal(state.lp[0],8100);
 assert.deepEqual(state.players[0].faceUpExtra.map(c=>c.code),[ID.reserve]);
 assert.equal(state.players[0].extra,2);
});
await staged(5,[ID.link],[],[],(e)=>{
 chooseIdle(e,ID.link,'activates',I.SELECT_ACTIVATE);
 const state=finishAction(e);
 assert.equal(state.lp[0],8100);
 assert.ok(state.players[0].grave.some(c=>c?.code===ID.link));
});
console.log('PASS old core resolves all three modern chain-info flags, preserves Link rating after movement and exposes only face-up Extra Deck cards');

const game=await make(MobileDuel), replay=await make(MobileDuel);
try{
  const opening=[
    ID.low,ID.high,ID.reserve,ID.normal,ID.normal,ID.tuner,ID.reserve,ID.normal,ID.tuner,ID.observer,
  ];
  const deck=Array.from({length:4},()=>opening).flat();
  let state=start(game,5,deck,[ID.link,ID.xyz,ID.synchro]);
  while(!state.finished&&game.replayRecord.responses.length<350)state=game.respond(game.auto());
  assert.ok(state.finished,'The ordinary MR5 duel must resolve without Debug setup or a stalled CPU');
  assert.ok(game.events.some(e=>e.kind==='summon'&&[ID.link,ID.xyz,ID.synchro].includes(e.card)),
    'The CPU must use its Extra Deck in the complete duel');
  assert.deepEqual(game.errors,[]);
  const {start:args,responses}=game.replayRecord;
  let restored=replay.start(...args);
  for(const response of responses)restored=replay.respond(response);
  assert.deepEqual(restored.finished,state.finished);
  assert.deepEqual(restored.lp,state.lp);
  assert.deepEqual(replay.errors,[]);
}finally{game.destroy();replay.destroy()}
console.log('PASS complete seeded MR5 CPU duel and exact-response replay');
