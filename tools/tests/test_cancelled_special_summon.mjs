import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {I, L, M, MobileDuel, R} from '../../android/web/duel.js';

const read = name => JSON.parse(readFileSync(new URL(`../../android/web/${name}.json`, import.meta.url), 'utf8'));
const data = read('engine-data');
const scripts = read('scripts');
const subjects = [987654211, 987654212];
const filler = 70781052;
for (const code of subjects) {
  data[code] = {...data[filler], code, type: 0x21};
  scripts[`c${code}.lua`] = `
local s,id=GetID()
function s.initial_effect(c)
  local effect=Effect.CreateEffect(c)
  effect:SetType(EFFECT_TYPE_FIELD)
  effect:SetCode(EFFECT_SPSUMMON_PROC)
  effect:SetRange(LOCATION_HAND)
  effect:SetCondition(function(e,card)
    return card==nil or Duel.GetLocationCount(card:GetControler(),LOCATION_MZONE)>0
  end)
  effect:SetTarget(function(e,tp,eg,ep,ev,re,r,rp,chk,card)
    return #Duel.SelectMatchingCard(tp,Card.IsDiscardable,tp,LOCATION_HAND,0,0,1,card)>0
  end)
  c:RegisterEffect(effect)
end`;
}
const cards = subjects.map(id => ({id, name: `Test monster ${id}`, level: 4}));
const duel = await new MobileDuel(cards).init([data, scripts]);
const startSummon = index => ({type: R.SELECT_IDLECMD, action: I.SELECT_SPECIAL_SUMMON, index});

try {
  const deck = [...Array(8).fill(filler), ...subjects];
  duel.start(deck, deck, 8000, 8000, 5, 343, [], [], '', 5, null, 5);
  assert.equal(duel.pending.type, M.SELECT_IDLECMD);
  assert.equal(duel.pending.special_summons.length, 2);
  duel.respond(startSummon(0));
  assert.equal(duel.pending.type, M.SELECT_CARD);
  assert.equal(duel.pending.can_cancel, true);
  duel.respond({type: R.SELECT_CARD, indicies: []});

  assert.equal(duel.pending.type, M.SELECT_IDLECMD);
  assert.equal(duel.pending.special_summons.length, 2, 'Both choices remain available to a human');
  assert.deepEqual(duel.auto(), startSummon(1), 'The CPU can choose the other summon at its original index');
  duel.respond(duel.auto());
  duel.respond({type: R.SELECT_CARD, indicies: []});
  assert.notEqual(duel.auto().action, I.SELECT_SPECIAL_SUMMON, 'The CPU must leave both cancelled summons alone');

  duel.adminApply({kind: 'hand', side: 0, code: filler});
  assert.equal(duel.auto().action, I.SELECT_SPECIAL_SUMMON, 'The CPU may reconsider when its hand changes');
  assert.equal(duel.query(0, L.HAND).filter(Boolean).length, 6);
  assert.deepEqual(duel.errors, []);
  console.log('PASS a cancelled Special Summon cannot keep the CPU in the same idle prompt');
} finally {
  duel.destroy();
}
