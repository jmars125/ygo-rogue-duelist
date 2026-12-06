import assert from 'node:assert/strict';
import {cardFacts, cardTypeLabel} from './web/card-inspection.js';
import {duelBoardLayout, linkArrows, modernMonsterFacts, pendulumZoneLabel, sharedExtraZones} from './web/modern-field.js';

const left = {code: 101};
const right = {code: 102};
const players = [
 {monsters: [null, null, null, null, null, null, right]},
 {monsters: [null, null, null, null, null, null, left]},
];
assert.deepEqual(sharedExtraZones(players, 4, [], []).map(zone => [zone.column,zone.player,zone.sequence,zone.card.code]),
 [[4,1,6,101],[6,0,6,102]]);

const empty = [{monsters: []}, {monsters: []}];
const ownLeft = {player: 0, location: 4, sequence: 5};
const opposingLeft = {player: 1, location: 4, sequence: 6};
const invalid = {player: 0, location: 8, sequence: 6};
let slots = sharedExtraZones(empty, 4, [invalid, opposingLeft], []);
assert.deepEqual(slots.map(zone => zone.placement), [opposingLeft, undefined]);
assert.deepEqual(slots.map(zone => [zone.player,zone.sequence]), [[1,6],[0,6]]);
slots = sharedExtraZones(empty, 4, [ownLeft, opposingLeft], [opposingLeft]);
assert.equal(slots[0].placement, opposingLeft);
slots = sharedExtraZones(players, 4, [ownLeft], []);
assert.equal(slots[0].placement, ownLeft);
assert.equal(slots[0].card, left);
assert.deepEqual([slots[0].player, slots[0].sequence], [1, 6]);
slots = sharedExtraZones(players, 4, [ownLeft, opposingLeft], []);
assert.equal(slots[0].placement, opposingLeft);

assert.equal(pendulumZoneLabel(2, 6), '');
assert.equal(pendulumZoneLabel(3, 6), 'Left Pendulum Zone');
assert.equal(pendulumZoneLabel(3, 7), 'Right Pendulum Zone');
assert.equal(pendulumZoneLabel(3, 0), '');
assert.equal(pendulumZoneLabel(4, 0), 'Left Pendulum Zone');
assert.equal(pendulumZoneLabel(5, 4), 'Right Pendulum Zone');
assert.equal(pendulumZoneLabel(5, 6), '');

for (const rules of [1, 2, 3, 4, 5]) {
 const snapshot = {rules, players: empty.map(player => ({...player, spells: []}))};
 const {extraZones, slots, chain} = duelBoardLayout(snapshot, {MZONE: 4, SZONE: 8});
 const coordinates = new Set(slots.map(slot => `${slot.column},${slot.row}`));
 assert.equal(coordinates.size, slots.length);
 assert.ok(!coordinates.has(`${chain.column},${chain.row}`));
 assert.equal(extraZones, rules >= 4);
 assert.equal(slots.filter(slot => slot.help === 'Extra Monster Zone').length, extraZones ? 2 : 0);
 assert.equal(slots.filter(slot => slot.help?.endsWith('Pendulum Zone')).length, rules >= 3 ? 4 : 0);
 assert.equal(slots.filter(slot => slot.kind === 'extra').length, 2);
}

const link = {name:'Fixture Link', atk:900, defense:18, data:{type:0x4000021,level:2,defense:10}};
assert.equal(cardTypeLabel(link), 'Link Monster');
assert.deepEqual(linkArrows(10).map(x=>x.arrow), ['↓', '←']);
assert.deepEqual(linkArrows(10,true).map(x=>x.arrow), ['↑', '→']);
assert.match(cardFacts(link), /Link Rating/);
assert.match(cardFacts(link), /↓ ←/);
assert.doesNotMatch(cardFacts(link), /<small>(?:Level|DEF)<\/small>/);

const pendulumXyz = {name:'Fixture Xyz', atk:1200, defense:300, level:4, data:{type:0x1800021,lscale:1,rscale:1}};
const live = {rank:5,leftScale:0,rightScale:8,overlayCards:[101,102]};
assert.equal(cardTypeLabel(pendulumXyz), 'Xyz Pendulum Monster');
assert.deepEqual(modernMonsterFacts(pendulumXyz, live).materials, [101,102]);
assert.match(cardFacts(pendulumXyz, live), /<small>Rank<\/small><b>5<\/b>/);
assert.match(cardFacts(pendulumXyz, live), /<small>Materials<\/small><b>2<\/b>/);
assert.match(cardFacts(pendulumXyz, live), /<small>Pendulum scales<\/small><b>0 \/ 8<\/b>/);
assert.equal(cardTypeLabel({data:{type:0x2021}}), 'Synchro Monster');
assert.equal(cardTypeLabel({data:{type:0x41}}), 'Fusion Monster');
assert.equal(cardTypeLabel({data:{type:0x80|2}}), 'Ritual Spell');
console.log('PASS Generations board geometry, mirrored placement, Pendulum zones, Link arrows and Xyz inspection');
