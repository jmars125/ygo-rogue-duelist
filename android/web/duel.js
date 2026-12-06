import {rankedDecision} from './cpu-ranking.js';
import {tributeSelection} from './cpu-card-plans.js';
import {trackEffectTargets} from './selection-feedback.js';
import {forcedSourceCode,battleLockState} from './prompt-sources.js';
import {dnaSurgeryRace} from './dna-surgery-policy.js';
import {warlordsKeep} from './warlords-policy.js';
import {effectMessageCue,effectChoiceCue} from './effect-feedback.js';
import {planBattle} from './battle-planner.js';
import {FieldKnowledge} from './field-knowledge.js';
import {smartContext,exodiaPieces,egyptianGods,preferredSelectionCount,swapParity,diceJarOdds} from './smart_policy.js';
import {DuelEngine,M,R,I,B,L,P} from './engine.js';
import {choosePendulumScale,isPendulum,pendulumZones,MODERN_EXTRA_TYPES} from './modern-cpu.js';
import {observeSleeveMessage,sleeveMetricsEvent} from './sleeve-metrics.js';
import {withGrowth,GROWTH_HINT} from './time-wizard-growth.js';
import {statText} from './stat-cap.js';
export {M,R,I,B,L,P};
// Prompts a relic's own code can open (MobileDuel.trackPromptRelic). Turn flow and chain prompts are never a relic's.
const RELIC_PROMPTS=new Set([M.SELECT_CARD,M.SELECT_YESNO,M.SELECT_OPTION,M.SELECT_POSITION,M.SELECT_PLACE,M.SELECT_DISFIELD,M.SELECT_TRIBUTE,M.SELECT_SUM,M.SELECT_UNSELECT_CARD,M.SELECT_COUNTER,M.SORT_CARD,M.ANNOUNCE_RACE,M.ANNOUNCE_ATTRIB,M.ANNOUNCE_CARD,M.ANNOUNCE_NUMBER]);
export class MobileDuel extends DuelEngine {
 // Room tool and cheat mode changes (room-admin.js, cheat-mode.js), applied between two answers at the same log step on both devices. Only direct
 // state edits are safe while a prompt waits: Duel.SetLP from a Lua chunk, and a new card in the hand. Neither starts
 // engine processing, so the waiting prompt stays valid; a new hand card can be used from the next prompt on.
 // `side` is the engine player. The core keeps its last messages until the next process call, so only the tail is new.
 adminApply(op){
  const side=op.side,seen=this.core.duelGetMessage(this.h).length;
  if(side!==0&&side!==1)throw Error('Invalid side.');
  if(op.kind==='hand'){
   if(!this.data[op.code])throw Error('Unknown card.');
   this.core.duelNewCard(this.h,{code:op.code,team:side,duelist:0,controller:side,location:L.HAND,sequence:0,position:P.FACEDOWN_DEFENSE});
  }else{
   const amount=Math.max(0,Math.floor(Number(op.amount)||0));
   const lp=op.kind==='damage'?`math.max(0,Duel.GetLP(${side})-${amount})`:op.kind==='heal'?`Duel.GetLP(${side})+${amount}`:op.kind==='set-lp'?String(amount):null;
   if(lp===null)throw Error('Unknown duel change.');
   this.core.loadScript(this.h,'shadow-room-admin.lua',`Duel.SetLP(${side},${lp})`);
  }
  for(const m of this.core.duelGetMessage(this.h).slice(seen)){this.onMessage?.(m);if(m.type===M.LPUPDATE)this.lp[m.player]=m.lp}
  if(this.replayRecord)(this.replayRecord.admin??=[]).push({at:this.replayRecord.responses.length,op:{...op}});
 }
 constructor(cards){super(cards);this.fieldKnowledge=new FieldKnowledge();this.rebornMonsters=new Map();this.resolvingChain=0}
 trackFusionMaterial(c,{selected=false,moved=false}={}){if(!c?.code||!(Number(this.data[Number(c.code)]?.type)&1))return;const key=[c.controller,c.location,c.sequence,c.code].join(':');let item=this.fusionMaterialCandidates.find(x=>x.key===key);if(!item){item={code:Number(c.code),key,selected:false,moved:false};this.fusionMaterialCandidates.push(item);this.fusionMaterialCandidateKeys.add(key)}item.selected||=selected;item.moved||=moved;}
 unknownDefense(c){return this.tributeSets?.has(this.fieldKnowledge.key(c))?2000:1000}
 knownFieldCard(viewer,c){return this.fieldKnowledge?.known(viewer,c)||c?.rememberedCode||0}
 wasReborn(c){return this.rebornMonsters.get(this.fieldKnowledge.key(c))===c.code}
 // A monster Summoned onto its zone that has not changed control since (trackReborn summonedMonsters).
 summonedHere(c){return !!c&&this.summonedMonsters?.get(this.fieldKnowledge.key(c))===c.code}
 returnsAtEnd(c){if(!c)return false;const k=this.fieldKnowledge.key(c);return this.scientistMonsters?.get(k)===c.code||this.rescueCatMonsters?.get(k)===c.code}
 trackReborn(m){
  const key=c=>this.fieldKnowledge.key(c);
  if(m.type===M.CHAIN_SOLVING){const link=this.activeChain?.find(c=>c.link===m.chain_size);this.resolvingChain=link&&!link.inactive?link.code:0;if(link&&!link.inactive)this.effect={code:link.code,player:link.player};}
  if([M.CHAIN_SOLVED,M.CHAIN_END].includes(m.type))this.resolvingChain=0;
  // Magical Scientist's Fusions go back to the Extra Deck at the End Phase, so they are free to give away with
  // Creature Swap or to Tribute: tracked the same way as Monster Reborn's monsters (World Championship deck, 2026-11-22).
  // Rescue Cat's two Beasts are destroyed at the End Phase: the same (Animal March review, 2026-11-29: Beast Fangs went
  // on one, and was lost with it).
  // summonedMonsters (source -1): every monster Summoned onto its zone that has not changed control since. One the
  // opponent owns is ours for good then (Monster Reborn from their GY), unlike a Brain Control or Snatch Steal one
  // (flag e21a2f1d, 2026-11-29: a revived Blue-Eyes White Dragon was Tributed as "borrowed" for a Set Jinzo).
  for(const [memory,source] of [[this.rebornMonsters,83764718],[this.scientistMonsters??=new Map(),34206604],[this.rescueCatMonsters??=new Map(),14878871],[this.summonedMonsters??=new Map(),-1]]){
  if([M.SUMMONING,M.SPSUMMONING,M.FLIPSUMMONING].includes(m.type)&&!(source===-1&&m.type===M.FLIPSUMMONING)){
   memory.delete(key(m));
   if(m.type===M.SPSUMMONING&&this.resolvingChain===source||source===-1)memory.set(key(m),m.code);
  }
  if(m.type===M.MOVE){
   const code=memory.get(key(m.from));memory.delete(key(m.from));memory.delete(key(m.to));
   if(code&&m.from.location===L.MZONE&&m.to.location===L.MZONE&&(source!==-1||m.from.controller===m.to.controller))memory.set(key(m.to),code);
  }
  if(m.type===M.SWAP){const a=key(m.card1),b=key(m.card2),ca=memory.get(a),cb=memory.get(b);memory.delete(a);memory.delete(b);if(ca)memory.set(b,ca);if(cb)memory.set(a,cb);}
  if(m.type===M.SHUFFLE_SET_CARD)for(const c of m.cards||[]){memory.delete(key(c.from));memory.delete(key(c.to));}
  }
 }
 start(...args){this.selfReturns=null;this.metalmorphShields=null;this.effectShieldUsed=new Map();this.solvingMoves=null;this.ritualScarSummons=0;this.finalCountdowns=[];this.normalSummonTurn=null;this.ordealKnown=[[],[]];this.handSeen=null;this.handNameGuesses=0;this.misprintedHandStats=[new Map(),new Map()];this.misprintedHands=[new Set(),new Set()];this.cancelledAttacks=new Map();this.tributeSets=new Set();this.releasedForSet=[0,0];this.piercingTurn={};this.piercingCards=new Map();this.feedbackStats=new Map();this.orDealGuesses=0;this.hiddenAttackGuesses=[0,0];this.reasoningSeed=Number(args[5])>>>0;this.questionGuesses=0;this.summoningPlayer=null;this.expertTarget=null;this.attackLocks=new Map();this.cardTargets=new Map();this.limiterDoom=new Set();this.cardTurnCounts=new Map();this.activationCounts=new Map();this.disabledField=0;this.trapMonsterZones=[new Map(),new Map()];this.declaredRaces=new Map();this.rebornMonsters=new Map();this.summonedMonsters=new Map();this.resolvingChain=0;this.fieldKnowledge=new FieldKnowledge();this.exodiaPlan=[false,false];this.fieldToGraveTurn=[0,0];this.aiModifiers=JSON.parse(String(args[8]||'').match(/^-- SHADOW_RUN_AI (.+)$/m)?.[1]||'{}');this.fusionSupport={};this.fusionMaterialCandidates=[];this.fusionMaterialCandidateKeys=new Set();this.pendingSummons=[];this.events=[];this.visuals=[];this.selectionHint=null;this.peak={peak_attack:0,peak_defense:0,peak_field:0,turns:0};this.sleeveMetrics=null;this.effect=null;this.materialSubject=null;this.attacker=null;this.chainDepth=0;this.battleOpen=false;this.chainedSinceAttack=false;this.activeChain=[];this.effectTargets=[];this.battleProtected=[false,false];this.attackCard=null;this.attackTarget=null;this.inDamageStep=false;this.lastSummoned=[];this.revealedHands=[{},{}];this.resolutionSource=0;
  this.modernSummon=null;
  this.specialSummonAttempt=null;this.cancelledSpecialSummons=null;
  // Secret (time-wizard-growth.js): only for human seats (humanSeats) holding a Time Wizard; recorded with the duel.
  if(this.humanSeats?.length)args[8]=withGrowth(args[8],args,this.humanSeats,this.data);
  return super.start(...args)}
 // Ordeal of a Traveler shows its controller's random hand card to the attacker, and the hand is shuffled after.
 // ordealKnown[side] holds codes of distinct cards in that side's hand the other side has seen this way. Cards that
 // join the hand only add unknowns; a card leaving face-up drops its code; one leaving unseen (Set, to the deck,
 // to the other hand) or a Tag hand swap clears it. A repeat of a known code may be the same card, so it isn't added.
 ordealMemory(m){
  const known=this.ordealKnown??=[[],[]];
  if(m.type===M.CONFIRM_CARDS&&this.name(this.effect?.code)==='Ordeal of a Traveler'){
   for(const c of m.cards||[])if(c.location===L.HAND&&c.code&&c.controller!==m.player&&!known[c.controller].includes(c.code))known[c.controller].push(c.code);
  }
  if(m.type===M.TAG_SWAP&&known[m.player])known[m.player]=[];
  if(m.type===M.MOVE&&m.from?.location===L.HAND&&known[m.from.controller]?.length){
   const side=m.from.controller,to=m.to||{};
   const seen=[L.GRAVE,L.REMOVED,L.MZONE,L.SZONE].includes(to.location)&&!!(to.position&5)||to.location===L.GRAVE;
   if(!seen)known[side]=[];
   else{const i=known[side].indexOf(m.card);if(i>=0)known[side].splice(i,1);}
  }
 }
 ordealProbeFirst(m,r){
  const p=m.player,foe=1-p,hand=this.query(foe,L.HAND).filter(Boolean).length;
  if(hand<1||hand>2||this.ordealHand(foe))return r;
  if(!this.query(foe,L.SZONE).some(c=>c&&(c.position&5)&&!c.is_disabled&&this.name(c.code)==='Ordeal of a Traveler'))return r;
  // Only direct attacks: with blockers the order decides the battles, and that plan stays as it is.
  if(this.query(foe,L.MZONE).some(Boolean)||this.battleProtected?.[foe])return r;
  const power=c=>{const live=this.query(p,L.MZONE)[c.sequence];return live?.attack??c.attack??0};
  const chosen=m.attacks[r.index],keep=m.attacks.map((_,i)=>i).filter(i=>i!==r.index);
  if(!chosen||!keep.length)return r;
  const target=this.expertTarget,next=this.chooseDecision({...m,attacks:keep.map(i=>m.attacks[i])});
  if(next?.action!==B.SELECT_BATTLE)return (this.expertTarget=target,r);
  const probe=m.attacks[keep[next.index]];
  if(!(power(probe)<power(chosen)))return (this.expertTarget=target,r);
  return {...next,index:keep[next.index]};
 }
 // The opponent's hand codes the CPU has seen through Ordeal, when they account for every card in it.
 ordealHand(side){const known=this.ordealKnown?.[side]||[];const n=this.query(side,L.HAND).filter(Boolean).length;return n&&known.length===n?known:null;}
 // Hand cards the other player has been shown (Paul McGregor deck review, 2026-11-28; a Discord player asked whether the
 // CPU sees their hand: it only remembers what was revealed). handSeen[side].codes: codes seen in that hand, replaced by a
 // look at the whole hand (Great Phantom Thief, Mind Crush), added to by a single reveal (a searched card). gone: cards
 // that left that hand unseen since (Set, back to the Deck, to the other hand), any of which may have been a seen one. A
 // card leaving face-up drops its code. Only CONFIRM_CARDS and public moves feed it, never the engine's hidden codes.
 handMemory(m){
  const seen=this.handSeen??=[{codes:[],gone:0},{codes:[],gone:0}];
  if(m.type===M.CONFIRM_CARDS)for(const side of [0,1]){
   if(side===m.player)continue;
   const shown=(m.cards||[]).filter(c=>c.location===L.HAND&&c.controller===side&&c.code).map(c=>c.code);if(!shown.length)continue;
   if(shown.length>=this.query(side,L.HAND).filter(Boolean).length)seen[side]={codes:shown,gone:0};
   else for(const code of new Set(shown)){const need=shown.filter(x=>x===code).length;for(let have=seen[side].codes.filter(x=>x===code).length;have<need;have++)seen[side].codes.push(code);}
  }
  if(m.type===M.TAG_SWAP&&seen[m.player])seen[m.player]={codes:[],gone:0};
  if(m.type===M.MOVE&&m.from?.location===L.HAND&&seen[m.from.controller]?.codes.length){
   const memo=seen[m.from.controller],to=m.to||{};
   if(to.location===L.GRAVE||[L.REMOVED,L.MZONE,L.SZONE].includes(to.location)&&!!(to.position&5)){const i=memo.codes.indexOf(m.card);if(i>=0)memo.codes.splice(i,1);}
   else memo.gone++;
   if(memo.gone>=memo.codes.length)seen[m.from.controller]={codes:[],gone:0};
  }
 }
 // What `viewer` knows of side's hand: sure = code -> copies certainly there now (a revealed or public card, or a seen copy
 // beyond the unseen departures); maybe = codes seen there that may since have left unseen; kept/seen = how many of the seen
 // cards are surely still there out of how many were seen (4 seen and 1 Set since: at least 3 of the 4 remain).
 knownHand(viewer,side){
  const sure=new Map(),maybe=new Set(),count=(list,code)=>list.filter(x=>x===code).length;
  const memo=side===viewer?null:this.handSeen?.[side];
  const shown=this.query(side,L.HAND).map((c,sequence)=>c&&{...c,controller:side,location:L.HAND,sequence}).filter(c=>c&&this.handRevealed(viewer,c)).map(c=>c.code);
  for(const code of new Set([...shown,...(memo?.codes||[])])){
   const n=Math.max(count(shown,code),memo?count(memo.codes,code)-memo.gone:0);
   if(n>0)sure.set(code,n);else maybe.add(code);
  }
  return {sure,maybe,kept:memo?Math.max(0,memo.codes.length-memo.gone):0,seen:memo?.codes.length||0};
 }
 // Great Phantom Thief and Mind Crush name a card: one known to be in their hand (most copies, then the most dangerous),
 // then one seen there earlier, then a guess from the cards they have shown (field, Graveyard, banished) that they may hold
 // another copy of. Never a hidden card. null: no name to suggest.
 handNamePick(m,p){
  const allowed=new Map(this.choices(m).filter(c=>c.code).map(c=>[Number(c.code),c.response]));if(!allowed.size)return null;
  const {sure,maybe}=this.knownHand(p,1-p);
  const danger=code=>{const d=this.data[code]||{};return d.type&1?Math.max(d.attack||0,d.defense||0):1800};
  const best=codes=>codes.filter(code=>allowed.has(Number(code))).sort((a,b)=>((sure.get(b)||1)*danger(b)-(sure.get(a)||1)*danger(a))||a-b)[0];
  const known=best([...sure.keys()])??best([...maybe]);
  if(known!==undefined)return allowed.get(Number(known));
  const shown=[L.GRAVE,L.MZONE,L.SZONE,L.REMOVED].flatMap(l=>this.query(1-p,l)).filter(c=>c?.code&&(c.location===L.GRAVE||c.position&5)&&!(this.data[c.code]?.type&0x4000)&&(c.owner??1-p)===1-p).map(c=>c.code);
  const counts=new Map();for(const code of shown)counts.set(code,(counts.get(code)||0)+1);
  const pool=[...counts].filter(([code,n])=>n<3&&allowed.has(Number(code))).sort((a,b)=>a[0]-b[0]);
  if(!pool.length)return null;
  let hash=(this.reasoningSeed^Math.imul(this.turn,2654435761)^Math.imul(this.handNameGuesses=(this.handNameGuesses||0)+1,2246822519))>>>0;
  hash=Math.imul(hash^(hash>>>16),0x7feb352d);hash=(hash^(hash>>>15))>>>0;
  return allowed.get(Number(pool[hash%pool.length][0]));
 }
 handRevealed(viewer,c){return !!c?.code&&(!!c.isPublic||!!c.is_public||this.revealedHands?.[viewer]?.[c.controller+':'+c.sequence]===c.code);}
 // A relic's prompt names its relic, whatever the motion settings (Discord, Deds, 2026-11-21: several relics asked at
 // the start of a duel and the art cue alone was skipped). passives.py sends a relic hint just before each relic prompt:
 // 1850000000+i (art cue too), 1860000000+i (name only) or 1800000000+i (the relic acting, e.g. before a summon's zone
 // pick). It labels the prompts that follow with only hints in between; anything else ends it.
 trackPromptRelic(m){
  if(m.type===M.HINT){if(m.hint_type!==2)return;const v=Number(m.hint),k=v>=1800000000&&v<1870000000?(v-1800000000)%10000000:-1,band=Math.floor((v-1800000000)/10000000);
   const relic=[0,5,6].includes(band)?this.aiModifiers?.relicFeedback?.[k]:null;if(relic)this.promptRelic={relic,player:m.player,plain:band===0};return}
  const ask=this.promptRelic;if(!ask)return;
  // A plain "the relic acted" hint (band 0) only names a summon's position or zone pick: a relic's own card choice always
  // carries its ask or name hint (passives.feedback). A card choice after a plain hint is someone else's, such as the
  // End Phase hand-size discard that read "Relic effect Healing Echo" (Discord, Kamon, 2026-11-29).
  if(ask.plain&&[M.SELECT_CARD,M.SELECT_UNSELECT_CARD,M.SELECT_TRIBUTE,M.SELECT_SUM].includes(m.type)){this.promptRelic=null;return}
  if(RELIC_PROMPTS.has(m.type)&&m.player===ask.player){m.relic=ask.relic;return}
  this.promptRelic=null;
 }
 onMessage(m){
  this.fusionMaterialCandidates??=[];this.fusionMaterialCandidateKeys??=new Set();
  if(m.type===M.HINT&&m.hint_type===2){const marker=Number(m.hint)-1950000000;if(marker>=0&&marker<2000){const hand=this.misprintedHands?.[m.player];if(hand){const sequence=Math.floor(marker/2);if(marker%2)hand.add(sequence);else {hand.delete(sequence);this.misprintedHandStats?.[m.player]?.delete(sequence);}}return;}}
  if(m.type===M.HINT&&m.hint_type===2){const packed=Number(m.hint)-2100000000000;if(packed>=0&&packed<1000000000000){const sequence=Math.floor(packed/10000000000),stats=packed%10000000000;this.misprintedHandStats?.[m.player]?.set(sequence,{attack:Math.floor(stats/100000),defense:stats%100000});return;}}
  trackEffectTargets(this,m,M);
  if(m.type===M.HINT&&m.hint_type===2&&Number(m.hint)===1900000050&&m.player===0)this.events.push({kind:'ancient_treasure',card:190000050});
  // Secret (time-wizard-growth.js): the giggle plays on the device whose side it is (cuesFor flips PvP seat 1).
  if(m.type===M.HINT&&m.hint_type===2&&Number(m.hint)===GROWTH_HINT)this.visuals.push({kind:'giggle',player:m.player});
  if(m.type===M.HINT&&m.hint_type===2&&Number(m.hint)===1900000051&&m.player===0){this.events.push({kind:'ritual_scar'});this.ritualScarSummons=(this.ritualScarSummons||0)+1;}
  // A mandatory effect names its card before the choice it asks for; the Battle Phase lock is named on a tap (prompt-sources.js).
  if(m.type===M.HINT&&m.hint_type===2){const code=forcedSourceCode(m.hint);if(code)this.visuals.push({kind:'forced-source',code,player:m.player});const lock=m.player===0&&battleLockState(m.hint);if(lock)this.battleLock=lock.kind?lock:null;}
  this.trackReborn(m);
  if(m.type===M.HINT&&m.hint_type===2){const id=Number(m.hint)-1800000000,relic=this.aiModifiers?.relicFeedback?.[id];if(relic)this.visuals.push({kind:'relic',relic});const asking=this.aiModifiers?.relicFeedback?.[Number(m.hint)-1850000000];if(asking)this.visuals.push({kind:'relic-ask',relic:asking});}
  this.trackPromptRelic(m);
  if([M.NEW_TURN,M.NEW_PHASE].includes(m.type))this.cancelledAttacks?.clear();
  if(m.type===M.NEW_TURN)this.releasedForSet=[0,0];
  // Locked zones (Dragunfire, Discord 2026-11-21; user 2026-11-22: cross out every locked zone, whatever locks it). The
  // core reports zones disabled by effects (FIELD_DISABLED, bits for engine player 0 then 1 at +16); a Trap Monster keeps
  // the Spell & Trap Zone it came from, which no message reports, so its move is remembered until it leaves that zone.
  if(m.type===M.FIELD_DISABLED)this.disabledField=Number(m.field_mask)>>>0;
  if(m.type===M.MOVE&&m.from&&m.to){
   const zones=this.trapMonsterZones??=[new Map(),new Map()],f=m.from,t=m.to;
   if(f.location===L.MZONE)zones[f.controller]?.delete(f.sequence);
   if(f.location===L.SZONE&&t.location===L.MZONE&&f.controller===t.controller&&f.sequence<5&&(this.cards.get(Number(m.code))?.data?.type&4))zones[t.controller]?.set(t.sequence,f.sequence);
  }
  if(m.type===M.MOVE){
   const reason=m.reason??(m.wire?.length>=29?new DataView(Uint8Array.from(m.wire).buffer).getUint32(25,true):0);
   const old=this.fieldKnowledge.key(m.from),next=this.fieldKnowledge.key(m.to),was=this.tributeSets.has(old);
   this.tributeSets.delete(old);this.tributeSets.delete(next);
   if(was&&m.from.location===L.MZONE&&m.to.location===L.MZONE)this.tributeSets.add(next);
   if(m.from.location===L.MZONE&&(reason&2)&&(reason&16))this.releasedForSet[m.from.controller]++;
  }
  if(m.type===M.SWAP){const a=this.fieldKnowledge.key(m.card1),b=this.fieldKnowledge.key(m.card2),wasA=this.tributeSets.has(a),wasB=this.tributeSets.has(b);this.tributeSets.delete(a);this.tributeSets.delete(b);if(wasA)this.tributeSets.add(b);if(wasB)this.tributeSets.add(a);}
  if(m.type===M.SHUFFLE_SET_CARD){for(const c of m.cards||[]){this.tributeSets.delete(this.fieldKnowledge.key(c.from));this.tributeSets.delete(this.fieldKnowledge.key(c.to));}}
  if(m.type===M.SET&&m.location===L.MZONE){if(this.releasedForSet[m.controller])this.tributeSets.add(this.fieldKnowledge.key(m));this.releasedForSet[m.controller]=0;}
  if([M.SUMMONING,M.SPSUMMONING,M.CHAIN_END].includes(m.type))this.releasedForSet=[0,0];
  const feedback=effectMessageCue(this,m,M,L);if(feedback){this.visuals.push(feedback);this.logs.unshift((feedback.player===0?"You · ":feedback.player===1?"Opponent · ":"")+feedback.text);}
  if(m.type===M.NEW_TURN){this.limiterDoom=new Set();this.piercingTurn={};this.piercingCards=new Map();this.attacksThisTurn=new Map();this.extraAttacks=new Map();this.directAttackers=new Set();}
  // Last Will: a monster went from its controller's field to their GY this turn. A monster whose
  // Summon was negated (Horn of Heaven, Solemn Judgment) never was on the field, and the card ignores it.
  const negatedSummon=m.type===M.MOVE&&this.summoningPlayer===m.from?.controller&&this.lastSummoned?.some(x=>x.controller===m.from.controller&&x.location===m.from.location&&x.sequence===m.from.sequence);
  if(m.type===M.MOVE&&m.from?.location===L.MZONE&&m.to?.location===L.GRAVE&&m.to.controller===m.from.controller&&!negatedSummon)(this.fieldToGraveTurn??=[0,0])[m.from.controller]=this.turn;
  if(m.type===M.MOVE&&m.from?.location===L.MZONE){this.piercingCards?.delete(`${m.from.controller}:${m.from.sequence}`);this.attacksThisTurn?.delete(`${m.from.controller}:${m.from.sequence}`);this.extraAttacks?.delete(`${m.from.controller}:${m.from.sequence}`);this.attackLocks?.delete(`${m.from.controller}:${m.from.sequence}`);this.limiterDoom?.delete(`${m.from.controller}:${m.from.sequence}`);this.directAttackers?.delete(`${m.from.controller}:${m.from.sequence}`);}
  // Rare Metalmorph negates the first Spell that targets its monster, ours included: remember the shield until a Spell
  // targeting that monster resolves or either card leaves (Vagabond deck review, 2026-11-29: our own Rush Recklessly was
  // negated by it and Gradius lost the battle). smart_policy metalmorphShielded reads it.
  if(m.type===M.CHAIN_SOLVED){const link=this.activeChain?.find(c=>c.link===m.chain_size),mz=(link?.targets||[]).filter(t=>t.location===L.MZONE),key=t=>`${t.controller}:${t.sequence}`;if(link&&this.name(link.code)==='Rare Metalmorph'&&!link.inactive)for(const t of mz)(this.metalmorphShields??=new Map()).set(key(t),{controller:link.player,sequence:link.sequence});else if(link&&this.metalmorphShields?.size&&(this.data?.[link.code]?.type&2))for(const t of mz)this.metalmorphShields.delete(key(t));}
  if(m.type===M.MOVE&&this.metalmorphShields?.size&&(m.from?.location===L.MZONE||m.from?.location===L.SZONE))for(const [k,s] of this.metalmorphShields)if(m.from.location===L.MZONE?k===`${m.from.controller}:${m.from.sequence}`:s.controller===m.from.controller&&s.sequence===m.from.sequence)this.metalmorphShields.delete(k);
  if(m.type===M.CHAIN_SOLVED){const link=this.activeChain?.find(c=>c.link===m.chain_size);if(link&&!link.inactive){const n=this.name(link.code);if(n==='Meteorain')(this.piercingTurn??={})[link.player]=this.turn;if(n==='Exarion Universe')(this.piercingCards??=new Map()).set(`${link.player}:${link.sequence}`,link.code);if(link.location===L.MZONE&&/can attack twice/i.test(this.cards.get(link.code)?.desc||''))(this.extraAttacks??=new Map()).set(`${link.player}:${link.sequence}`,link.code);if(['Spellbinding Circle','Nightmare Wheel','Shadow Spell','Fiendish Chain'].includes(n))for(const t of link.targets||[])if(t.location===L.MZONE)this.attackLocks.set(`${t.controller}:${t.sequence}`,{code:link.code,controller:link.player,location:link.location,sequence:link.sequence});if(n==='Limiter Removal')for(const c of this.query(link.player,L.MZONE).filter(Boolean))if(this.cards.get(c.code)?.race==='Machine')this.limiterDoom.add(`${link.player}:${c.sequence}`);
   // Overpowering Eye's target can attack directly this turn; the manual switch below keeps it in Attack Position
   // (Ethan Shark T1 deck review, 2026-11-29: Dark Assailant went to Defense right after the Eye, which was wasted).
   if(n==='Overpowering Eye')for(const t of link.targets||[])if(t.location===L.MZONE)(this.directAttackers??=new Set()).add(`${t.controller}:${t.sequence}`);}}

  // Card links such as Viser Des's target: the effect only works while both cards stay where they are (flag, 2026-11-05).
  if(m.type===M.CARD_TARGET&&m.card?.location===L.MZONE&&m.target)(this.cardTargets??=new Map()).set(`${m.card.controller}:${m.card.sequence}`,{controller:m.target.controller,location:m.target.location,sequence:m.target.sequence});
  if(this.cardTargets?.size){
   const gone=c=>c&&[...this.cardTargets].forEach(([key,t])=>{if(key===`${c.controller}:${c.sequence}`&&c.location===L.MZONE||t.controller===c.controller&&t.location===c.location&&t.sequence===c.sequence)this.cardTargets.delete(key)});
   if(m.type===M.CANCEL_TARGET&&m.card)this.cardTargets.delete(`${m.card.controller}:${m.card.sequence}`);
   if(m.type===M.MOVE)gone(m.from);
   if(m.type===M.SWAP){gone(m.card1);gone(m.card2);}
   if(m.type===M.POS_CHANGE&&((m.position??m.current_position)&10))gone({controller:m.controller,location:m.location,sequence:m.sequence});
  }
  if(m.type===M.MOVE&&m.from?.location===L.SZONE)for(const [target,source] of this.attackLocks||[])if(source.controller===m.from.controller&&source.sequence===m.from.sequence)this.attackLocks.delete(target);
  // Read the core's public turn-counter hints rather than guessing elapsed turns.
  this.cardTurnCounts??=new Map();
  const counterKey=c=>`${c.controller}:${c.location}:${c.sequence}`;
  this.declaredRaces??=new Map();
  if(m.type===M.CARD_HINT&&m.card_hint===3)this.declaredRaces.set(counterKey(m),BigInt(m.description));
  if(m.type===M.MOVE){const race=this.declaredRaces.get(counterKey(m.from));this.declaredRaces.delete(counterKey(m.from));this.declaredRaces.delete(counterKey(m.to));if(race!==undefined&&m.from.location===L.MZONE&&m.to.location===L.MZONE&&!(m.to.position&10))this.declaredRaces.set(counterKey(m.to),race);}
  if(m.type===M.POS_CHANGE&&((m.position??m.current_position)&10))this.declaredRaces.delete(counterKey(m));
  // flag Nov 30: remember a face-up monster just turned face-down (Royal Keeper), so Shadow of Eyes can tell it is a FLIP monster.
  if(m.type===M.POS_CHANGE)this.lastTurnedSet=((m.prev_position??m.previous_position??0)&5)&&((m.position??m.current_position??0)&10)?{code:m.code,controller:m.controller,turn:this.turn}:null;
  if(m.type===M.SET||m.type===M.SPSUMMONED)this.lastTurnedSet=null;
  if(m.type===M.SWAP){const a=counterKey(m.card1),b=counterKey(m.card2),ra=this.declaredRaces.get(a),rb=this.declaredRaces.get(b);this.declaredRaces.delete(a);this.declaredRaces.delete(b);if(ra!==undefined)this.declaredRaces.set(b,ra);if(rb!==undefined)this.declaredRaces.set(a,rb);}
  if(m.type===M.CARD_HINT&&m.card_hint===1)this.cardTurnCounts.set(counterKey(m),Number(m.description));
  if(m.type===M.MOVE){
   const count=this.cardTurnCounts.get(counterKey(m.from));
   this.cardTurnCounts.delete(counterKey(m.from));this.cardTurnCounts.delete(counterKey(m.to));
   if(count!==undefined&&m.from.location===L.SZONE&&m.to.location===L.SZONE)this.cardTurnCounts.set(counterKey(m.to),count);
  }
  if(m.type===M.POS_CHANGE&&(m.position??m.current_position)&10)this.cardTurnCounts.delete(counterKey(m));
  // Time Machine restores control to the side that lost the monster, not its owner.
  if([M.NEW_TURN,M.NEW_PHASE,M.ATTACK,M.DAMAGE_STEP_START].includes(m.type))this.battleLosses=[];
  if(m.type===M.MOVE&&this.inDamageStep&&m.from?.location===L.MZONE&&m.to?.location===L.GRAVE)
   (this.battleLosses??=[]).push({code:m.card,controller:m.from.controller,graveController:m.to.controller});
  this.fieldKnowledge.message(m,M,L);
  this.revealedHands??=[{},{}];
  if([M.CONFIRM_DECKTOP,M.CONFIRM_EXTRATOP].includes(m.type)){
   const cards=(m.cards||[]).filter(c=>c.code).map(c=>({...c}));
   if(cards.length){const source=this.name(this.resolvingChain||this.effect?.code);const text=(source?source+' — ':'')+'Excavated cards (top first)';this.logs.unshift(text+': '+cards.map(c=>this.name(c.code)).join(', '));this.visuals.push({kind:'reveal',public:true,excavation:true,cards,text});}
  }
  if(m.type===M.CONFIRM_CARDS){
   for(const c of m.cards||[])if(c.location===L.HAND&&c.code)this.revealedHands[m.player][c.controller+':'+c.sequence]=c.code;
   const ordeal=this.name(this.effect?.code)==='Ordeal of a Traveler';
   const cards=(m.cards||[]).filter(c=>c.location===L.HAND&&(ordeal||c.controller!==0)&&c.code);
   if(ordeal&&cards.length){const text='Ordeal revealed '+cards.map(c=>this.name(c.code)).join(', ');this.logs.unshift(text);this.visuals.push({kind:'reveal',cards:cards.map(c=>({...c})),text});}
   if(!ordeal&&m.player===0){const shown=(m.cards||[]).filter(c=>c.code);if(shown.length)this.visuals.push({kind:'reveal',audience:0,cards:shown.map(c=>({...c})),text:(this.effect?.code?this.name(this.effect.code):'Card effect')+' — revealed cards'});}
  }
  this.ordealMemory(m);
  this.handMemory(m);
  if(m.type===M.SHUFFLE_HAND||m.type===M.TAG_SWAP||m.type===M.MOVE&&[m.from?.location,m.to?.location].includes(L.HAND)){
   const sides=[M.SHUFFLE_HAND,M.TAG_SWAP].includes(m.type)?[m.player]:[m.from?.controller,m.to?.controller];
   for(const known of this.revealedHands)for(const key of Object.keys(known))if(sides.includes(Number(key.split(':')[0])))delete known[key];
  }

  if([M.NEW_TURN,M.NEW_PHASE,M.CHAIN_END].includes(m.type))this.lastSummoned=[];
  if([M.SUMMONING,M.SPSUMMONING,M.FLIPSUMMONING].includes(m.type))this.summoningPlayer=m.controller;
  if([M.SUMMONED,M.SPSUMMONED,M.FLIPSUMMONED,M.NEW_TURN,M.CHAIN_END].includes(m.type))this.summoningPlayer=null;
  if([M.SUMMONING,M.SPSUMMONING,M.FLIPSUMMONING].includes(m.type))this.lastSummoned=[{controller:m.controller,location:m.location,sequence:m.sequence}];
  if(m.type===M.DAMAGE_STEP_START)this.inDamageStep=true;
  if([M.DAMAGE_STEP_END,M.NEW_TURN,M.NEW_PHASE,M.ATTACK_DISABLED].includes(m.type))this.inDamageStep=false;

  if(m.type===M.HINT&&m.hint_type===2){const v=Number(m.hint),group=Math.floor(v/100000000),value=v%100000000;
   if(group===10||group===11)this.events.push({kind:'loss_source',card:value,battle:group===11});
   if(group>=14&&group<=17)for(let i=0;i<Math.min(value,100);i++)this.events.push({kind:({14:'battle_destroy',15:'destroy',16:'banish',17:'tribute_summons'})[group]});
   if(group===12)this.events.push({kind:'loss_damage',amount:value});
   // Ring of Defense: LP the player's own card effects and costs took (approved_relic_effects ring_of_defense).
   if(group===20&&m.player===0)this.events.push({kind:'self_lp_loss',amount:value});
   if(group===13){this.resolutionSource=value;this.events.push({kind:'resolution',card:value});}
  }
  if(m.type===M.DAMAGE&&m.player===0){this.events.push({kind:'loss_damage',amount:m.amount});if(this.resolutionSource)this.events.push({kind:'loss_source',card:this.resolutionSource,battle:false});}
  if(m.type===M.NEW_PHASE)this.events.push({kind:'loss_source',card:0,battle:false});
  if(m.type===M.NEW_TURN){this.battleProtected=[false,false];this.attackCard=null;this.attackTarget=null;this.battleOpen=false;this.chainedSinceAttack=false;}
  if(m.type===M.ATTACK){this.attackCard=m.card;this.attackTarget=m.target;if(m.card){const key=`${m.card.controller}:${m.card.sequence}`;(this.attacksThisTurn??=new Map()).set(key,(this.attacksThisTurn.get(key)||0)+1);}}
  // A battle command prompt means no attack is in progress: an attacker destroyed on declaration (Widespread Ruin, flag
  // 2a0afff5, 2026-11-27) ends the attack without a damage step or ATTACK_DISABLED, which left the attack arrow up.
  if([M.NEW_PHASE,M.DAMAGE_STEP_END,M.ATTACK_DISABLED,M.SELECT_BATTLECMD].includes(m.type)){this.attackCard=null;this.attackTarget=null;}
  if(m.type===M.ATTACK&&this.player===0){this.battleOpen=true;this.chainedSinceAttack=false;}
  if(m.type===M.CHAINING)this.chainedSinceAttack=true;
  if(m.type===M.CHAIN_END)this.chainedSinceAttack=false;
  if(m.type===M.NEW_PHASE){this.battleOpen=false;this.chainedSinceAttack=false;}
  if(m.type===M.CHAIN_SOLVED){const x=this.activeChain?.find(c=>c.link===m.chain_size);if(x&&!x.inactive&&this.name(x.code)==='Cybernetic Fusion Support')(this.fusionSupport??={})[x.player]=this.turn;if(x&&!x.inactive&&['Waboku','Threatening Roar','Negate Attack'].includes(this.name(x.code)))(this.battleProtected??=[false,false])[x.player]=true;}
  if(m.type===M.HINT&&m.player===0&&Number(m.hint)===900000003)this.events.push({kind:'fusion_dividend'});
  if(m.type===M.HINT&&Number(m.hint)===900000002)this.events.push({kind:'tribute_dividend'});
  if(m.type===M.HINT&&Number(m.hint)===900000001)this.events.push({kind:'relic_used',relic:'phoenix_rebirth'});
  if(m.type===M.CHAINING){this.fusionMaterialCandidates=[];this.fusionMaterialCandidateKeys.clear();this.chainDepth=m.chain_size||1;(this.activeChain??=[]).push({code:m.code,player:m.triggering_controller??m.player??m.controller,targets:[],location:m.location,sequence:m.sequence,controller:m.controller,link:m.chain_size||1});}
  if(m.type===M.BECOME_TARGET&&this.activeChain?.length)this.activeChain[this.activeChain.length-1].targets.push(...m.cards);
  if([M.CHAIN_SOLVING,M.CHAIN_NEGATED,M.CHAIN_DISABLED].includes(m.type)){const link=this.activeChain?.find(c=>c.link===m.chain_size);if(link)this.visuals.push({kind:'chain',stage:m.type===M.CHAIN_SOLVING?'resolve':'negated',code:link.code,link:link.link,text:this.name(link.code),card:{controller:link.controller??link.player,location:link.location,sequence:link.sequence}});}
  // Final Countdown (CITYDRIVER, Discord 2026-11-18): the card counts turn ends from the Graveyard, where nobody sees it.
  // Each resolved copy is remembered with its turn, so the duel can show the turns left (the activation turn is turn 1).
  // Checked before the link is marked inactive just below.
  if(m.type===M.CHAIN_SOLVED){const x=this.activeChain?.find(c=>c.link===m.chain_size);if(x&&!x.inactive&&x.code===95308449)(this.finalCountdowns??=[]).push({player:x.player,turn:this.turn})}
  // Once-per-turn protection from destruction by effects (The Seal of Orichalcos, flag ee24a4d9, 2026-11-27): a destroy
  // effect that targeted a card and resolved without moving it spent that card's count this turn. The CPU reads it
  // (smart_policy effectShieldSpent) so it aims at the card again only once the count is gone. Keyed by zone; a card
  // leaving or entering the zone clears it.
  if(m.type===M.CHAIN_SOLVING)this.solvingMoves=[];
  if(m.type===M.MOVE){if(this.solvingMoves)this.solvingMoves.push(m.from);for(const z of [m.from,m.to])if(z)this.effectShieldUsed?.delete(`${z.controller}:${z.location}:${z.sequence}`);}
  if(m.type===M.CHAIN_SOLVED){const x=this.activeChain?.find(c=>c.link===m.chain_size);
   // flag Dec 1 (29270e1e4d): smart_policy now also reads a record as "this card survives destroy effects", so only a
   // face-up target of a destroy that does not hang on a die roll or coin toss (Snipe Hunter rolling a 1) is recorded.
   if(x&&!x.inactive&&/destroy/i.test(this.cards.get(x.code)?.desc||'')&&!/\b(?:roll|rolls|toss|tosses|coin|dice)\b/i.test(this.cards.get(x.code)?.desc||''))for(const t of x.targets||[])if(t&&!(this.solvingMoves||[]).some(z=>z&&z.controller===t.controller&&z.location===t.location&&z.sequence===t.sequence)&&(this.query(t.controller,t.location)?.[t.sequence]?.position&5))(this.effectShieldUsed??=new Map()).set(`${t.controller}:${t.location}:${t.sequence}`,this.turn);
   // flag Dec 1 (fbdc514f6a): a monster whose own effect from the GY Special Summons it "during your next Standby Phase"
   // (Revival Jam) is coming back: smart_policy selfReturning keeps revival cards off it until that Standby Phase is over.
   if(x&&!x.inactive&&x.location===L.GRAVE&&/Special Summon (?:this card|it)\b[^.]*?during (?:your|its owner.s|the) next (?:turn.s )?Standby Phase/i.test(this.cards.get(x.code)?.desc||""))(this.selfReturns??=new Map()).set(`${x.player}:${x.code}`,this.turn+(this.player===x.player?2:1));
   this.solvingMoves=null;}
  // Boss Monster (player relic, once per Duel) spent: the CPU's link on their Level 7+ monster was negated (flag Nov 30).
  if([M.CHAIN_NEGATED,M.CHAIN_DISABLED].includes(m.type)&&!this.bossMonsterSpent&&(this.aiModifiers?.activeRelics?.[0]||[]).includes('boss_monster')){const link=this.activeChain?.find(c=>c.link===m.chain_size);if(link&&link.player===1&&(link.targets||[]).some(t=>t&&t.controller===0&&t.location===L.MZONE&&(this.query(0,L.MZONE)[t.sequence]?.level??0)>=7))this.bossMonsterSpent=true;}
  if([M.CHAIN_NEGATED,M.CHAIN_DISABLED,M.CHAIN_SOLVED].includes(m.type)){
   const link=this.activeChain?.find(c=>c.link===m.chain_size);if(link)link.inactive=true;
  }
  if(m.type===M.CHAIN_END){this.activeChain=[];this.chainDepth=0;this.effect=null;this.materialSubject=null;this.materialSet=false;}
  if([M.SPSUMMONED,M.NEW_PHASE,M.NEW_TURN].includes(m.type))this.modernSummon=null;
  // An effect that resolves outside any chain (Maharaghi's Draw Phase look) must not borrow an older card's name: the
  // reveal window was titled "Swords of Revealing Light" turns later (Discord, Eriko, 2026-11-18).
  if([M.NEW_PHASE,M.NEW_TURN].includes(m.type)&&!this.activeChain?.length)this.effect=null;
  if(m.type===M.HINT&&m.hint_type===3)this.selectionHint=Number(m.hint);
  // Card sleeve feats (sleeve-metrics.js), read before this damage lowers the LP.
  observeSleeveMessage(this,m);
  // How far the final blow went past the opponent's remaining LP (Overkill Bounty, approved_relics.rewards).
  if(m.type===M.DAMAGE&&m.player===1&&this.lp[1]>0&&m.amount>this.lp[1])this.events.push({kind:'overkill',amount:m.amount-this.lp[1]});
  if(m.type===M.DAMAGE&&m.player===1&&m.amount>0&&m.amount===this.lp[1]){this.events.push({kind:'exact_lethal'});this.visuals.push({kind:'lethal-hit',player:m.player});}
  if(m.type===M.TOSS_DICE)this.visuals.push({kind:'dice',results:m.results,player:m.player});
  // Time Wizard's toss is shown as its roulette wheel (time-wizard-wheel.js); the result is the same coin.
  // The last coin toss and coin call, for Second Coin Toss's redo choice (smart.coinRedo).
  if(m.type===M.TOSS_COIN)this.lastCoin={player:m.player,results:[...(m.results||[])].map(Boolean),code:this.resolvingChain||this.effect?.code||0,turn:this.turn};
  if(m.type===M.TOSS_COIN)this.visuals.push({kind:'coin',results:m.results,player:m.player,wheel:this.name(this.effect?.code)==='Time Wizard'});
  // Jester's Coin: your Standby Phase toss sets the stat forecast, heads +300, tails -300.
  if(m.type===M.TOSS_COIN&&m.player===0&&this.phase===2&&(this.aiModifiers?.activeRelics?.[0]||[]).includes('cursed_jesters_coin')){this.jesterCall=m.results?.[0]?1:-1;const cue=this.visuals.at(-1);if(cue?.kind==='coin')cue.relic=true}
  if(m.type===M.POS_CHANGE){const previous=m.prev_position??m.previous_position??0,current=m.position??m.current_position??0,flippedFaceUp=!!(previous&10)&&!!(current&5);if(flippedFaceUp)this.visuals.push({kind:'flip-reveal',card:{controller:m.controller,location:m.location,sequence:m.sequence},code:Number(m.code)||this.fieldKnowledge.seats[0]?.get(this.fieldKnowledge.key(m))||0});
   // Acid Trap Hole and similar effects flip a card up and back down in one resolution.
   if(!!(previous&5)&&!!(current&10))this.visuals.push({kind:'flip-hide',card:{controller:m.controller,location:m.location,sequence:m.sequence}});this.visuals.push({kind:'set',card:{controller:m.controller,location:m.location,sequence:m.sequence},text:(m.controller===0?'Your monster':'Opponent’s monster')+' changes position'});}
  if((m.type===M.SUMMONING||m.type===M.SET&&m.location===L.MZONE)&&m.controller!==undefined)(this.normalSummonTurn??=[0,0])[m.controller]=this.turn;
  if(m.type===M.SET)this.visuals.push({kind:'set',card:{controller:m.controller,location:m.location,sequence:m.sequence},text:m.controller===0?'You set a card':'Opponent sets a card'});
  if(m.type===M.MOVE&&m.from.location){const reason=m.reason??(m.wire?.length>=29?new DataView(Uint8Array.from(m.wire).buffer).getUint32(25,true):0);
   // A token leaving the field has no destination; only its destruction or Tribute is shown.
   if(m.to.location||(m.from.location===L.MZONE&&(reason&3))){if(m.card&&(reason&0x8)&&[L.HAND,L.MZONE,L.GRAVE,L.REMOVED].includes(m.from.location)&&[L.GRAVE,L.REMOVED,L.EXTRA,L.DECK].includes(m.to.location))this.trackFusionMaterial({code:Number(m.card),controller:m.from.controller,location:m.from.location,sequence:m.from.sequence},{moved:true});this.visuals.push({kind:'move',reason,from:m.from,to:m.to,code:(m.from.controller===0||m.to.controller===0||((m.from.location&12)&&(m.from.position&5))||((m.to.location&12)&&(m.to.position&5))||m.to.location===L.GRAVE)?m.card:0});if(m.from.location===L.EXTRA&&m.to.location===L.MZONE&&m.to.controller===0&&(Number(this.data[Number(m.card)]?.type)&0x40)){const moved=this.fusionMaterialCandidates.filter(c=>c.moved),selected=moved.filter(c=>c.selected),materialCards=(selected.length>=2?selected:moved).slice(0,5).map(({code,controller,location,sequence})=>({code,controller,location,sequence}));this.visuals.push({kind:'fusion-summon',code:Number(m.card),materials:materialCards.map(c=>Number(c.code)),materialCards,card:{controller:m.to.controller,location:m.to.location,sequence:m.to.sequence}});this.fusionMaterialCandidates=[];this.fusionMaterialCandidateKeys.clear();}}}
  if(m.type===M.DRAW)this.visuals.push({kind:'draw',from:{controller:m.player,location:L.DECK},to:{controller:m.player,location:L.HAND},code:0});
  if(m.type===M.NEW_TURN)this.visuals.push({kind:'turn',player:m.player});
  if(m.type===M.NEW_PHASE)this.visuals.push({kind:'phase',phase:m.phase,cpuBattleEntry:this.player===1&&this.phase===4&&m.phase===8});
  if(m.type===M.ATTACK)this.visuals.push({kind:'attack',card:m.card,target:m.target,text:m.target?'ATTACK!':'DIRECT ATTACK!'});
  if([M.SUMMONING,M.SPSUMMONING,M.FLIPSUMMONING].includes(m.type))this.visuals.push({kind:'summon',code:m.code,method:m.type===M.SUMMONING?'normal':m.type===M.SPSUMMONING?'special':'flip',card:{controller:m.controller,location:m.location,sequence:m.sequence},text:(m.controller===0?'You summon ':'Opponent summons ')+this.name(m.code)});
  // Activations per card this turn, for the CPU's cap of 3 (behaviour flag 792f816d, 2026-11-23: Magical Scientist paid
  // 1000 LP 16 times in one turn under Reversed Remedy, gaining LP each time while Skill Drain negated it). Created here
  // when missing: tests and tools build a MobileDuel without start().
  if(m.type===M.CHAINING){const k=`${this.turn}:${m.controller}:${m.code}`;(this.activationCounts??=new Map()).set(k,(this.activationCounts.get(k)||0)+1)}
  if(m.type===M.CHAINING)this.visuals.push({kind:'chain',stage:'activate',code:m.code,link:m.chain_size||1,text:this.name(m.code),card:{controller:m.controller,location:m.location,sequence:m.sequence}});
  if([M.DAMAGE,M.RECOVER,M.PAY_LPCOST].includes(m.type)){const directDamage=m.type===M.DAMAGE&&m.amount>0&&this.inDamageStep&&!!this.attackCard&&Number.isInteger(this.attackCard.controller)&&!this.attackTarget&&!this.chainedSinceAttack&&!this.effect&&m.player!==this.attackCard.controller;this.visuals.push({kind:'lp',player:m.player,amount:m.amount*(m.type===M.RECOVER?1:-1),directDamage,cost:m.type===M.PAY_LPCOST,before:this.lp[m.player]});}
  if(m.type===M.LPUPDATE&&m.lp!==this.lp[m.player])this.visuals.push({kind:'lp',player:m.player,amount:m.lp-this.lp[m.player],before:this.lp[m.player]});
  const add=(kind,extra={})=>this.events.push({kind,...extra});
  if(m.type===M.NEW_TURN)this.peak.turns++;
  if([M.SUMMONING,M.SPSUMMONING,M.FLIPSUMMONING].includes(m.type)&&m.controller===0)this.pendingSummons.push({kind:'summon',card:m.code,method:m.type===M.SUMMONING?'normal':m.type===M.SPSUMMONING?'special':'flip'});
   if([M.SUMMONED,M.SPSUMMONED,M.FLIPSUMMONED].includes(m.type)){const code=Number(m.code)||0,controller=m.controller??m.player;this.fusionMaterialCandidates=[];this.fusionMaterialCandidateKeys.clear();if(code&&this.signatureCards?.has(code))this.visuals.push({kind:'signature-summon',code,card:{controller,location:m.location,sequence:m.sequence}});this.events.push(...this.pendingSummons);this.pendingSummons=[];}
  if(m.type===M.MOVE&&m.to?.location!==L.MZONE)this.pendingSummons=this.pendingSummons.filter(c=>c.card!==m.card);
  if(m.type===M.CHAINING){this.effect={code:m.code,player:m.controller??m.player};if(this.effect.player===0)add('activate',{card:m.code})}
  if(m.type===M.DAMAGE)add(m.player===1?'damage':'damage_taken',{amount:m.amount});
  if(m.player===0&&([M.DAMAGE,M.PAY_LPCOST].includes(m.type)&&m.amount>0||m.type===M.LPUPDATE&&m.lp<this.lp[0]))add('lp_lost');
  if(m.type===M.DAMAGE&&m.player===1&&!(this.battleOpen&&!this.chainedSinceAttack))this.events.push({kind:'effect_damage',amount:m.amount});
  if(m.type===M.RECOVER&&m.player===0)add('recover',{amount:m.amount});
  if(m.type===M.DRAW&&m.player===0)add('draw',{amount:m.drawn?.length??m.cards?.length??m.count??1});
  if(m.type===M.SET&&m.controller===0)add('set',{card:m.code});
 }
 snapshot(){const s=super.snapshot();s.effectTargets=(this.effectTargets||[]).map(t=>({...t}));
  // players[p].locked: that player's locked zones as bits, Monster Zones 0-4 and Spell & Trap Zones 8-13 (mobile.js zone()).
  s.players.forEach((side,p)=>{let bits=((this.disabledField||0)>>>(16*p))&0xffff;for(const z of this.trapMonsterZones?.[p]?.values()||[])bits|=1<<(8+z);side.locked=bits});
  const currentStats=new Map(),changes=[],changedCards=[];
  for(const side of s.players)for(const c of side.monsters)if(c&&(c.position&5)){
   const key=`${c.controller}:${c.location}:${c.sequence}:${c.code}`,old=this.feedbackStats?.get(key);currentStats.set(key,{attack:c.attack,defense:c.defense,level:c.level});
   if(old){const diff=[['attack','ATK'],['defense','DEF'],['level','Level']].filter(([k])=>old[k]!==undefined&&c[k]!==undefined&&old[k]!==c[k]).map(([k,label])=>k==='level'?`${label} ${old[k]} → ${c[k]}`:`${label} ${statText(old[k])} → ${statText(c[k])}`);if(diff.length){changes.push(this.name(c.code)+': '+diff.join(', '));changedCards.push({...c});}}
  }
  this.feedbackStats=currentStats;
  if(changes.length){this.visuals.push({kind:'effect-action',text:changes.join(' · '),cards:changedCards,statChange:true});this.logs.unshift(changes.join(' · '));}
for(const side of s.players)for(const c of [...side.monsters,...side.spells])if(c)c.turnCount=this.cardTurnCounts?.get(`${c.controller}:${c.location}:${c.sequence}`)??(c.location===L.SZONE&&(c.position&5)&&['Swords of Revealing Light','Wave-Motion Cannon',"Nightmare's Steelcage"].includes(this.name(c.code))?0:undefined);const own=s.players[0].monsters.filter(c=>c&&(c.position&5));
  this.peak.peak_field=Math.max(this.peak.peak_field,own.length);
  for(const c of own){this.peak.peak_attack=Math.max(this.peak.peak_attack,c.attack||0);this.peak.peak_defense=Math.max(this.peak.peak_defense,c.defense||0)}return s;
 }
 // A cancelled legal-target prompt must not restart the same attack on an unchanged board.
 // A trigger that resolves without changing anything (e.g. a negated Sinister Serpent) is offered
 // again at once; saying yes again would loop forever, so a repeat with an unchanged board is declined.
 effectYesKey(m){return [m.code,m.player,this.turn,this.phase].join(':')}
 effectYesBoard(){return this.attackBoardKey()+JSON.stringify([0,1].map(p=>[L.HAND,L.GRAVE,L.REMOVED].map(loc=>this.query(p,loc).filter(Boolean).map(c=>c.code))))}
 effectYesRepeats(m){return this.lastEffectYes?.key===this.effectYesKey(m)&&this.lastEffectYes.board===this.effectYesBoard()}
 attackBoardKey(){return JSON.stringify([this.turn,this.phase,this.lp,[0,1].map(p=>[L.MZONE,L.SZONE].map(loc=>this.query(p,loc).map(c=>c?[c.code,c.position,c.attack,c.defense,c.status,c.equipTarget,c.counters]:null)))]);}
 attackWasCancelled(p,c){const previous=this.cancelledAttacks?.get(p+':'+c.sequence);return previous!==undefined&&previous===this.attackBoardKey();}
 specialSummonKey(p,c){return [p,c.code,c.location,c.sequence].join(':')}
 respond(r){const m=this.pending;
  if(m?.type===M.SELECT_IDLECMD){const lists={[I.SELECT_SPELL_SET]:m.spell_sets,[I.SELECT_ACTIVATE]:m.activates,[I.SELECT_SUMMON]:m.summons,[I.SELECT_SPECIAL_SUMMON]:m.special_summons,[I.SELECT_MONSTER_SET]:m.monster_sets};const card=lists[r.action]?.[r.index];this.placementCode=card?.code||0;
  this.specialSummonAttempt=card&&r.action===I.SELECT_SPECIAL_SUMMON?{player:m.player,key:this.specialSummonKey(m.player,card)}:null;
  this.modernSummon=null;
  if(this.rules>=3&&r.action===I.SELECT_SPECIAL_SUMMON){
   if(card?.location===L.SZONE&&isPendulum(this,card))this.modernSummon='pendulum';
   if(card?.location===L.EXTRA&&(this.data[card.code]?.type&MODERN_EXTRA_TYPES))this.modernSummon='extra';
  }
   // The Normal Summons still open when a card was activated, for target prompts that need them (Brain Control, flag c9299a1c2a).
   // Its position changes and Battle Phase too, for Equip Spell targets (flag 49546946).
   this.lastIdle=r.action===I.SELECT_SUMMON||r.action===I.SELECT_MONSTER_SET?null:{player:m.player,turn:this.turn,summons:m.summons,pos_changes:m.pos_changes,to_bp:m.to_bp};}
  else if(m?.type===M.SELECT_CHAIN)this.placementCode=m.selects?.[r.index]?.code||0;

  if(m&&!(m.type===M.SELECT_OPTION&&this.name(this.effect?.code)==='Ordeal of a Traveler')){const feedback=effectChoiceCue(this,m,r,M);if(feedback){this.visuals.push(feedback);this.logs.unshift((m.player===0?'You · ':'Opponent · ')+feedback.text);}}
  if(m?.type===M.SELECT_CHAIN&&r.index!==null&&r.index!==undefined){this.effect={code:m.selects[r.index]?.code,player:m.player};this.lastEffectYes={key:this.effectYesKey(this.effect),board:this.effectYesBoard()};}
  if(m?.type===M.SELECT_EFFECTYN&&r.yes){this.effect={code:m.code,player:m.player};this.lastEffectYes={key:this.effectYesKey(m),board:this.effectYesBoard()};}
  if(m?.type===M.SELECT_OPTION&&this.name(this.effect?.code)==='Ordeal of a Traveler'){
   const text=(m.player===0?'You':'Opponent')+' guessed '+(['Monster','Spell','Trap'][r.index]||this.description(m.options[r.index]));
   this.logs.unshift(text);this.visuals.push({kind:'announcement',text});
  }
  if(m?.type===M.SELECT_IDLECMD&&[I.SELECT_SUMMON,I.SELECT_SPECIAL_SUMMON,I.SELECT_MONSTER_SET].includes(r.action)){const list=r.action===I.SELECT_SUMMON?m.summons:r.action===I.SELECT_SPECIAL_SUMMON?m.special_summons:m.monster_sets;this.materialSubject=list[r.index]?.code;this.materialSet=r.action===I.SELECT_MONSTER_SET;}
  if(m?.type===M.SELECT_CARD&&r.indicies?.length===1){const selected=m.selects[r.indicies[0]];if((this.data[selected?.code]?.type||0)&0xc0){this.materialSubject=selected.code;this.materialSet=false;}}
  const trackMaterial=c=>{if(!c?.code||![L.HAND,L.MZONE,L.GRAVE,L.REMOVED].includes(c.location))return;this.trackFusionMaterial(c,{selected:true})};if(m?.player===0&&[M.SELECT_CARD,M.SELECT_SUM].includes(m.type)&&Array.isArray(r.indicies))for(const index of r.indicies)trackMaterial(m.selects?.[index]);if(m?.player===0&&m.type===M.SELECT_UNSELECT_CARD&&Number.isInteger(r.index)){if(r.index<m.select_cards.length)trackMaterial(m.select_cards[r.index]);else{const c=m.unselect_cards[r.index-m.select_cards.length],key=c&&[c.controller,c.location,c.sequence,c.code].join(':');if(key){const item=this.fusionMaterialCandidates.find(x=>x.key===key);if(item)item.selected=false;}}}

  if(m?.type===M.SELECT_IDLECMD&&r.action===I.SELECT_ACTIVATE)this.effect={code:m.activates[r.index]?.code,player:m.player};
  // Mushroom Man deck review, 2026-11-30: Stealth Bird's turn-set is once per turn; the turn is remembered so it is not
  // Flip Summoned again right after it and left in face-up Attack Position (smart_policy flipUseful).
  if(m?.type===M.SELECT_IDLECMD&&r.action===I.SELECT_ACTIVATE&&m.activates[r.index]?.location===L.MZONE&&this.name(m.activates[r.index]?.code)==='Stealth Bird')(this.stealthSetTurn??=new Map()).set(m.player+':'+m.activates[r.index].sequence,this.turn);
  if(m?.type===M.SELECT_BATTLECMD&&r.action===B.SELECT_BATTLE){const c=m.attacks[r.index];this.attacker={...c,player:m.player,canStop:!!(m.to_m2||m.to_ep),attack:this.query(m.player,L.MZONE)[c.sequence]?.attack||0};if(m.player===0)this.events.push({kind:'attack',card:c.code})}
  if(m?.type===M.SELECT_BATTLECMD&&r.action===B.SELECT_CHAIN)this.effect={code:m.chains[r.index]?.code,player:m.player};
  if(m?.type===M.SELECT_CARD&&r.indicies===null&&this.selectionHint===549&&this.attacker?.player===m.player&&m.selects.every(c=>c.controller!==m.player&&c.location===L.MZONE))this.cancelledAttacks.set(m.player+':'+this.attacker.sequence,this.attackBoardKey());
  if(m?.type===M.SELECT_OPTION&&Number.isInteger(r.index)){const options=[...(m.options||[])].map(Number);if(options.includes(60)&&options.includes(61))this.coinCall={heads:options[r.index]===60,code:this.resolvingChain||0,turn:this.turn,player:m.player}}
  // An empty material selection can cancel a summon and return to exactly the same idle prompt.
  const attempt=this.specialSummonAttempt;
  const cancelled=attempt&&m?.player===attempt.player&&((m.type===M.SELECT_CARD&&m.can_cancel&&!r.indicies?.length)||(m.type===M.SELECT_UNSELECT_CARD&&m.can_cancel&&!m.can_finish&&r.index==null));
  const board=cancelled?this.effectYesBoard():null;
  this.selectionHint=null;const state=super.respond(r);
  if(cancelled&&this.pending?.type===M.SELECT_IDLECMD&&this.pending.player===attempt.player&&board===this.effectYesBoard()){
   if(this.cancelledSpecialSummons?.board!==board)this.cancelledSpecialSummons={board,keys:new Set()};
   this.cancelledSpecialSummons.keys.add(attempt.key);
  }
  if(this.pending?.type===M.SELECT_IDLECMD||state.finished)this.specialSummonAttempt=null;
  return state;
 }
 summary(){return [...this.events,sleeveMetricsEvent(this),{kind:'duel_metrics',grave_monsters:this.query(0,L.GRAVE).filter(c=>c&&(this.data[c.code]?.type&1)).length,...this.peak,banished_count:this.core.duelQueryCount(this.h,0,L.REMOVED)+this.core.duelQueryCount(this.h,1,L.REMOVED)}]}
 // Engine queries cross the WASM boundary and allocate card records. A decision
 // sees an immutable board; share each zone read only until auto() returns.
 query(player,location){
  const key=player+':'+location;
  if(this.decisionQueries?.has(key))return this.decisionQueries.get(key);
  const rows=super.query(player,location);
  // Off the field the core reports a ? stat (-2) as unsigned.
  for(const c of rows)if(c)for(const key of ['attack','defense'])if(c[key]>=0x80000000)c[key]-=0x100000000;
  if(location===L.HAND)for(const c of rows){const stats=c&&this.misprintedHandStats?.[player]?.get(c.sequence);if(stats)Object.assign(c,stats);}
  // The core does not report attack counts; attacks declared this turn are tracked from M.ATTACK.
  if(location===L.MZONE)for(const c of rows)if(c)c.attack_count=this.attacksThisTurn?.get(`${player}:${c.sequence}`)||0;
  // The core reports negation as STATUS_DISABLED (status bit 1): a face-up monster under Skill Drain, a Trap under Jinzo.
  // The CPU rules read is_disabled, which nothing filled, so ~80 "is this effect live" checks were always true in real
  // duels (found in the Sergei T3 deck review, 2026-11-30).
  if(location===L.MZONE||location===L.SZONE)for(const c of rows)if(c)c.is_disabled=!!((c.status||0)&1);
  this.decisionQueries?.set(key,rows);return rows;
 }
 // Deck size without building ~40 card records; a replaced query() or core (tests, tag facade) answers itself.
 deckCount(player){return this.query===MobileDuel.prototype.query&&this.core?.duelQueryCount?this.core.duelQueryCount(this.h,player,L.DECK):this.query(player,L.DECK).filter(Boolean).length}

 auto(m=this.pending){
  const previous=this.decisionQueries;this.decisionQueries=new Map();
  try{
   let summonIndices;
   if(m?.type===M.SELECT_IDLECMD&&this.cancelledSpecialSummons){
    if(this.cancelledSpecialSummons.board!==this.effectYesBoard())this.cancelledSpecialSummons=null;
    else{
     summonIndices=m.special_summons.map((_,index)=>index).filter(index=>!this.cancelledSpecialSummons.keys.has(this.specialSummonKey(m.player,m.special_summons[index])));
     m={...m,special_summons:summonIndices.map(index=>m.special_summons[index])};
    }
   }
   let r=this.chooseDecision(m);
   // Nuvia the Wicked and Boar Soldier destroy themselves when Normal Summoned; they can still be Set (behaviour flag 2026-11-06).
   // Except Boar Soldier summoned on purpose to turn on Last Will (cpu-combos boarWillLine, 2026-11-28).
   if(m?.type===M.SELECT_IDLECMD&&r?.action===I.SELECT_SUMMON&&this.destroyedOnNormalSummon(m.summons[r.index])&&smartContext(this,m.player,L,m).comboChoice(()=>true)?.id!=='boar-will'){
    const keep=m.summons.map((_,i)=>i).filter(i=>!this.destroyedOnNormalSummon(m.summons[i]));
    r=this.chooseDecision({...m,summons:keep.map(i=>m.summons[i])});
    if(r?.action===I.SELECT_SUMMON)r={...r,index:keep[r.index]};
   }
   // A face-up King Tiger Wanghu destroys a summoned monster with 1400 or less ATK: Set it, or play something else
   // (Discord 2026-11-24: Sinister Serpent was Normal Summoned into it). Every summon path ends here, combos included.
   if(m?.type===M.SELECT_IDLECMD&&(r?.action===I.SELECT_SUMMON||r?.action===I.SELECT_SPECIAL_SUMMON)&&[0,1].some(s=>this.query(s,L.MZONE).some(c=>c&&(c.position&5)&&this.name(c.code)==='King Tiger Wanghu'))){
    const smart=smartContext(this,m.player,L,m),doomed=c=>smart.wanghuDestroys(c);
    if(doomed((r.action===I.SELECT_SUMMON?m.summons:m.special_summons)[r.index])){
     const summons=m.summons.filter(c=>!doomed(c)),special_summons=m.special_summons.filter(c=>!doomed(c));
     const next=this.chooseDecision({...m,summons,special_summons});
     r=next?.action===I.SELECT_SUMMON?{...next,index:m.summons.indexOf(summons[next.index])}:next?.action===I.SELECT_SPECIAL_SUMMON?{...next,index:m.special_summons.indexOf(special_summons[next.index])}:next;
    }
   }
   // Their face-up Ordeal of a Traveler with one or two unseen cards in hand: send the weakest planned direct attack
   // first, so its reveal tells the stronger attacks what to call (user, 2026-11-10).
   if(m?.type===M.SELECT_BATTLECMD&&r?.action===B.SELECT_BATTLE)r=this.ordealProbeFirst(m,r);
   // Kuriboh is worth more in the hand, where its discard stops lethal battle damage (Discord 2026-11-08: summoned at
   // 1100 LP beside Destiny Board, then pierced). It still comes out with Multiply ready.
   if(m?.type===M.SELECT_IDLECMD&&[I.SELECT_SUMMON,I.SELECT_MONSTER_SET].includes(r?.action)&&this.keptInHand(r.action===I.SELECT_SUMMON?m.summons[r.index]:m.monster_sets[r.index],m.player)){
    const summons=m.summons.filter(c=>!this.keptInHand(c,m.player)),sets=m.monster_sets.filter(c=>!this.keptInHand(c,m.player));
    const next=this.chooseDecision({...m,summons,monster_sets:sets});
    r=next?.action===I.SELECT_SUMMON?{...next,index:m.summons.indexOf(summons[next.index])}:next?.action===I.SELECT_MONSTER_SET?{...next,index:m.monster_sets.indexOf(sets[next.index])}:next;
   }
   // Mushroom Man deck review, 2026-11-30: a Set Mushroom Man #2 neither burns nor moves. Beside another monster of ours
   // (and above 800 LP, see mushroomKept) it is handed over at this End Phase, so it is Normal Summoned face-up instead.
   if(m?.type===M.SELECT_IDLECMD&&r?.action===I.SELECT_MONSTER_SET&&this.name(m.monster_sets[r.index]?.code)==='Mushroom Man #2'&&this.cpuReviewRules?.mushroom!==false&&this.query(m.player,L.MZONE).some(x=>x&&this.name(x.code)!=='Mushroom Man #2')){
    const index=m.summons.findIndex(c=>this.name(c.code)==='Mushroom Man #2');if(index>=0)r={...r,action:I.SELECT_SUMMON,index};
   }
   return summonIndices&&r?.action===I.SELECT_SPECIAL_SUMMON?{...r,index:summonIndices[r.index]}:r;
  }finally{this.decisionQueries=previous;}
 }
 // Dice Jar flips when attacked: not Set or summoned while its roll is likelier to finish us than them. Set at 2800 LP
 // against 7200 beside a monster, it was attacked and dealt us 6000 (Lamp deck review, 2026-11-22). An empty field takes
 // the attacks directly instead, so there it still comes out when only a 6 can finish us, or their attackers would.
 keptInHand(c,p){if(!c)return false;const n=this.name(c.code);if(this.mushroomKept(c,p,n))return true;if(n==='Dice Jar'&&this.cpuReviewRules?.diceJar!==false){const odds=diceJarOdds(this.lp[p],this.lp[1-p]);if(odds.death<=odds.kill)return false;if(this.query(p,L.MZONE).some(Boolean))return true;const attack=this.query(1-p,L.MZONE).reduce((s,x)=>s+(x&&(x.position&1)?Math.max(0,x.attack??0):0),0);return odds.death>1/6&&attack<this.lp[p]}return n==='Kuriboh'&&![...this.query(p,L.HAND),...this.query(p,L.SZONE)].some(x=>x&&this.name(x.code)==='Multiply')}
 // Mushroom Man deck review, 2026-11-30. Mushroom Man #2 comes out beside another monster of ours (a Set Sangan or Stealth
 // Bird first): handed over alone at the End Phase it attacked our empty field (34 of 55 baseline summons were onto an
 // empty field). Never at 800 LP or less, where its Standby burn and the 500 hand-over finish us (game 01: summoned at
 // 1350, dead to its own burn at 100). Our face-up Kaiser Colosseum caps their monsters at our count: a new monster of
 // ours that would lift the cap above what they control after our End Phase hand-over is held while they have cards in
 // hand, but only while they will hold a Mushroom Man #2 through their turn (its burn is the progress; without it the hold
 // stalled game 32 into a deck-out at 11500 LP), and never for our first Stealth Bird (the other burn). Only a player with
 // a face-up Kaiser Colosseum, or Mushroom Man #2 itself, is affected.
 mushroomKept(c,p,n){
  if(this.cpuReviewRules?.mushroom===false)return false;
  const mine=this.query(p,L.MZONE).filter(Boolean),mush=x=>this.name(x.code)==='Mushroom Man #2';
  if(n==='Mushroom Man #2'){
   if(this.lp[p]<=800)return true;
   const body=x=>{const t=this.data[x.code]?.type||0;return (t&1)&&!(t&0x40c0)&&(this.cards.get(x.code)?.level||0)<=4};
   return !mine.some(x=>!mush(x))&&this.query(p,L.HAND).some(x=>x&&!mush(x)&&body(x));
  }
  if(!this.query(p,L.SZONE).some(x=>x&&(x.position&5)&&this.name(x.code)==='Kaiser Colosseum'&&!x.is_disabled))return false;
  const their=this.query(1-p,L.MZONE).filter(Boolean),theirs=their.length,handed=this.lp[p]>500?Math.min(5-theirs,mine.filter(x=>mush(x)&&(x.position&5)).length):0;
  if(!handed&&!their.some(x=>mush(x)&&(x.position&5)))return false;
  if(n==='Stealth Bird'&&!mine.some(x=>this.name(x.code)==='Stealth Bird'))return false;
  const ours=mine.length-handed;
  return ours>=1&&ours+1>theirs+handed&&this.query(1-p,L.HAND).some(Boolean);
 }
 destroyedOnNormalSummon(c){return !!c&&/If this (?:card|monster) is Normal Summoned, destroy this card/i.test(this.cards.get(c.code)?.desc||'')}
 chooseDecision(m){
  if(m.type===M.SELECT_PLACE){
   // Prefer the center of each row without changing controller/row priority or legal zones.
   const places=this.choices(m).map(c=>c.response.places[0]);
   if(this.rules>=3&&isPendulum(this,{code:this.placementCode})&&m.count===1){
    const [left]=pendulumZones(this.rules);
    const preferred=places.find(p=>p.player===m.player&&p.location===L.SZONE&&p.sequence===left);
    if(preferred)return {type:R.SELECT_PLACE,places:[preferred]};
   }
   const destiny=[L.DECK,L.HAND,L.SZONE,L.GRAVE,L.REMOVED].some(loc=>this.query(m.player,loc).some(c=>c&&this.name(c.code)==='Destiny Board'));
   const boardCard=this.name(this.placementCode)==='Destiny Board'||this.name(this.resolvingChain)==='Destiny Board';
   const rank=p=>{const edge=boardCard?(p.player===1?4-p.sequence:p.sequence):(p.player===1?p.sequence:4-p.sequence);return (p.player===m.player?0:16)+(p.location===L.MZONE?0:8)+(destiny&&p.location===L.SZONE&&p.sequence<5?edge:([4,2,0,1,3][p.sequence]??p.sequence));};
   places.sort((a,b)=>rank(a)-rank(b));
   if(places.length)return {type:R.SELECT_PLACE,places:places.slice(0,m.count||1)};
  }
  this.fieldKnowledge.observe(m.player,(p,l)=>this.query(p,l),L);
  const p=m.player,own=this.query(p,L.MZONE).filter(Boolean),enemy=this.query(1-p,L.MZONE).filter(Boolean);
  const stat=c=>this.data[c.code]||{},live=c=>c.location===L.MZONE?this.query(c.controller??p,L.MZONE)[c.sequence]:null,swapOriginalStats=side=>swapParity(this.aiModifiers,side),atk=c=>{const current=live(c);if(current?.attack!==undefined)return current.attack;const value=c.attack??stat(c).attack??0;return (stat(c).type&1)&&c.location!==L.MZONE&&swapOriginalStats(c.controller??p)?(c.defense??stat(c).defense??value):value},def=c=>{const current=live(c);if(current?.defense!==undefined)return current.defense;const value=c.defense??stat(c).defense??0;return (stat(c).type&1)&&c.location!==L.MZONE&&swapOriginalStats(c.controller??p)?(c.attack??stat(c).attack??value):value};
  const smart=smartContext(this,p,L,m);
  if(this.rules>=3&&m.type===M.SELECT_UNSELECT_CARD){
   if(this.modernSummon==='pendulum'&&m.select_cards.every(c=>c.controller===p&&(c.location===L.HAND||c.location===L.EXTRA))){
    const candidates=m.select_cards.map((card,index)=>({index,value:smart.projectedAttack(card)}));
    if(candidates.length)return {type:R.SELECT_UNSELECT_CARD,index:candidates.sort((a,b)=>b.value-a.value)[0].index};
    if(m.can_finish||m.can_cancel)return {type:R.SELECT_UNSELECT_CARD,index:null};
   }
   if(this.modernSummon==='extra'&&m.select_cards.every(c=>c.controller===p&&c.location===L.MZONE)){
    if(m.can_finish)return {type:R.SELECT_UNSELECT_CARD,index:null};
    const materials=m.select_cards.map((c,index)=>({index,value:smart.expendable(live(c)||c)}));
    if(materials.length)return {type:R.SELECT_UNSELECT_CARD,index:materials.sort((a,b)=>a.value-b.value)[0].index};
   }
  }
  // Gambler of Legend's 1 head: destroy our cheapest card (smart.ownLossPick), before the generic selection below.
  if(m.type===M.SELECT_CARD&&this.name(this.resolvingChain)==='Gambler of Legend'&&m.selects.length&&m.selects.every(c=>c.controller===p&&(c.location===L.MZONE||c.location===L.SZONE))){const source=this.activeChain?.find(l=>l.code===this.resolvingChain&&(l.controller??l.player)===p);return {type:R.SELECT_CARD,indicies:[smart.ownLossPick(m.selects.map(c=>({...c,...(this.query(p,c.location)[c.sequence]||{})})),source)]}}
  const visible=c=>!!(c.position&5),strength=c=>visible(c)?(c.position&1?atk(c):def(c)):smart.hiddenDefense(c);
  const threat=Math.max(0,...enemy.map(strength));
  const fodder=own.map(c=>Math.max(0,atk(c))+(stat(c).type&0x4000?-1500:0)).sort((a,b)=>a-b);
  // Once the Tributes can no longer attack this turn (Main Phase 2), their combined ATK is no reason to keep
  // them; tributeWorth has already required a real upgrade (deck-sim, 2026-11-04).
  // Against an empty field the monsters already out attack directly: Tributing them is only worth a clearly stronger monster
  // (flag dd0bd09e, 2026-11-26, user: Flying Penguin was Tributed in Main Phase 2 to Set Rude Kaiser).
  const worthwhile=(c,setting=false)=>{const level=this.cards.get(c.code)?.level||0,n=level>6?2:level>4?1:0;if(n&&own.length>=n&&!enemy.length&&!/^(Obelisk the Tormentor|Slifer the Sky Dragon|The Winged Dragon of Ra)$/.test(this.name(c.code))&&own.some(x=>(x.position&1)&&atk(x)>0)&&smart.projectedAttack(c)<fodder.slice(0,n).reduce((a,b)=>a+b,0)+1000)return false;const limit=smart.tributeWorth(c,setting);if(limit!==null)return limit;return !n||own.length<n||!(this.phase===4&&m.to_bp)||smart.projectedAttack(c)>fodder.slice(0,n).reduce((a,b)=>a+b,0)||smart.projectedAttack(c)>threat&&own.every(x=>atk(x)<=threat)};
  const safeCost=c=>{const cost=/pay ([\d,]+) (?:LP|Life Points)/i.exec(this.cards.get(c.code)?.desc||'');return !cost||this.lp[p]-Number(cost[1].replaceAll(',',''))>Math.max(500,enemy.length&&!own.length?threat:0)};
  const desc=c=>this.cards.get(c.code)?.desc?.toLowerCase()||'';
  const text=this.cards.get(this.effect?.code)?.desc?.toLowerCase()||'';
  const hostileEquip=['Snatch Steal','Mask of the Accursed'].includes(this.name(this.effect?.code));
  const benefit=!hostileEquip&&/equip|gains? \d+ atk|increase.*atk|recover|increase.*def/.test(text)&&!/destroy.*equip/.test(text);
  // Patrician of Darkness: its controller chooses the target of every attack against them.
  const theyPickTargets=enemy.length>0&&smart.effectsEnabled(1-p)&&enemy.some(c=>visible(c)&&!c.is_disabled&&this.name(c.code)==='Patrician of Darkness');
  const rank=rankedDecision(this,m);
  if(m.type===M.SELECT_OPTION){const index=smart.resourceOption(m.options);if(index!==null)return {type:R.SELECT_OPTION,index};}
  if(m.type===M.ANNOUNCE_RACE&&this.name(this.effect?.code)==='DNA Surgery'&&m.count===1){const race=dnaSurgeryRace(this,p,L,m.available);if(race!==null)return {type:R.ANNOUNCE_RACE,races:[race]};}
  if(m.type===M.ANNOUNCE_RACE&&this.name(this.effect?.code)==='Tribe-Infecting Virus'&&m.count===1){const race=smart.virusRace(m.available);if(race!==null)return {type:R.ANNOUNCE_RACE,races:[race]};}
  // flag/Discord Nov 30b: Rivalry of Warlords / Gozen Match keep the Type/Attribute worth the most (warlords-policy.js).
  if((m.type===M.ANNOUNCE_RACE||m.type===M.ANNOUNCE_ATTRIB)&&m.count===1&&!['DNA Surgery','Tribe-Infecting Virus'].includes(this.name(this.effect?.code))){const kind=m.type===M.ANNOUNCE_RACE?'race':'attribute',v=warlordsKeep(this,p,L,m.available,kind);if(v!==null)return kind==='race'?{type:R.ANNOUNCE_RACE,races:[v]}:{type:R.ANNOUNCE_ATTRIB,attributes:[v]};}
  if(m.type===M.SELECT_UNSELECT_CARD&&this.name(this.effect?.code)==='Axe of Despair'){
   if(m.can_finish)return {type:R.SELECT_UNSELECT_CARD,index:null};
   const choices=(m.select_cards||[]).map((c,i)=>({c:live(c)||c,i})).filter(x=>x.c.controller===p&&x.c.location===L.MZONE).sort((a,b)=>smart.expendable(a.c)-smart.expendable(b.c));
   if(choices.length)return {type:R.SELECT_UNSELECT_CARD,index:choices[0].i};
   if(m.can_cancel)return {type:R.SELECT_UNSELECT_CARD,index:null};
  }
  // Lava Golem deck review, 2026-11-30: Lava Golem's own summon Tributes monsters the opponent controls, with no effect
  // resolving. The engine's fallback took the first zones: the second Lava Golem Tributed the first one, already burning
  // them (deck trace game 03). Take their best monster each time, never one we own (smart.lavaTributeScore).
  if(m.type===M.SELECT_UNSELECT_CARD&&!this.effect?.code&&m.select_cards?.length&&m.select_cards.every(c=>c.controller===1-p&&c.location===L.MZONE)&&this.query(p,L.HAND).some(c=>c&&this.name(c.code)==='Lava Golem')){
   if(m.can_finish)return {type:R.SELECT_UNSELECT_CARD,index:null};
   const choices=m.select_cards.map((c,i)=>({c:live(c)||c,i})).sort((a,b)=>smart.lavaTributeScore(b.c)-smart.lavaTributeScore(a.c));
   return {type:R.SELECT_UNSELECT_CARD,index:choices[0].i};
  }
  // A lethal Cannon Soldier or Catapult Turtle feeds itself last.
  if(m.type===M.SELECT_UNSELECT_CARD&&['Cannon Soldier','Catapult Turtle'].includes(this.name(this.effect?.code))&&smart.burnPlan()){
   if(m.can_finish)return {type:R.SELECT_UNSELECT_CARD,index:null};
   const body=smart.burnPlan().body,choices=(m.select_cards||[]).map((c,i)=>({c,i})).sort((a,b)=>(a.c.sequence===body.sequence)-(b.c.sequence===body.sequence));
   if(choices.length)return {type:R.SELECT_UNSELECT_CARD,index:choices[0].i};
  }
  if(m.type===M.SELECT_UNSELECT_CARD&&this.name(this.effect?.code)==='Multiplication of Ants'){
   if(m.can_finish)return {type:R.SELECT_UNSELECT_CARD,index:null};
   const choices=(m.select_cards||[]).map((c,i)=>({c:live(c)||c,i})).sort((a,b)=>smart.expendable(a.c)-smart.expendable(b.c));
   if(choices.length)return {type:R.SELECT_UNSELECT_CARD,index:choices[0].i};
  }
  // Panther Warrior's cost: the cheapest by smart.pantherTributeCost, Sinister Serpent or a spent Giant Orc first (2026-11-28).
  // The attacker is the one just declared (this.attacker): with two Panther Warriors the first one was judged, refused the
  // other as too strong and cancelled the attack forever (sim game 10, 2026-11-28). A cancelled attack is not retried.
  if(m.type===M.SELECT_UNSELECT_CARD&&(this.name(this.effect?.code)==='Panther Warrior'||!this.effect&&this.selectionHint===500&&this.phase>=8&&this.phase<256&&this.attacker?.player===p&&this.name(this.attacker?.code)==='Panther Warrior'&&m.select_cards?.every(c=>c.controller===p&&c.location===L.MZONE))){
   const seq=this.attacker?.player===p?this.attacker.sequence:this.attackCard?.sequence,attacker=own.find(c=>c.sequence===seq&&this.name(c.code)==='Panther Warrior')||own.find(c=>this.name(c.code)==='Panther Warrior');
   const choices=(m.select_cards||[]).map((c,i)=>({c:live(c)||c,i})).filter(x=>attacker&&smart.pantherTributeAllowed(attacker,x.c,!enemy.length)).sort((a,b)=>smart.pantherTributeCost(a.c)-smart.pantherTributeCost(b.c));
   if(choices.length)return {type:R.SELECT_UNSELECT_CARD,index:choices[0].i};
   if(m.can_cancel||m.can_finish){if(this.attacker?.player===p)this.cancelledAttacks?.set(p+':'+this.attacker.sequence,this.attackBoardKey());return {type:R.SELECT_UNSELECT_CARD,index:null};}
  }
  // Obelisk's cost: Tribute 2 other monsters, never Obelisk itself (flag 38896d7b, 2026-11-26: it Tributed itself and lost a
  // won game). The cheapest first, as for Enemy Controller.
  if(m.type===M.SELECT_UNSELECT_CARD&&this.name(this.effect?.code)==='Obelisk the Tormentor'){
   if(m.can_finish)return {type:R.SELECT_UNSELECT_CARD,index:null};
   const choices=(m.select_cards||[]).map((c,i)=>({c:live(c)||c,i})).filter(x=>this.name(x.c.code)!=='Obelisk the Tormentor').sort((a,b)=>smart.expendable(a.c)-smart.tributeAdj(a.c)-smart.expendable(b.c)+smart.tributeAdj(b.c));
   if(choices.length)return {type:R.SELECT_UNSELECT_CARD,index:choices[0].i};
  }
  // Fenrir and Aqua Spirit banish GY WATER monsters to come out (Daedalus deck review, 2026-11-30): in the order of
  // smart_policy waterBanishScore (Levia-Dragon - Daedalus first, for Dimension Fusion), not the first card offered.
  if(m.type===M.SELECT_UNSELECT_CARD&&!this.effect?.code&&['Fenrir','Aqua Spirit'].includes(this.name(this.materialSubject))&&m.select_cards?.length&&m.select_cards.every(c=>c.controller===p&&c.location===L.GRAVE)){
   if(m.can_finish)return {type:R.SELECT_UNSELECT_CARD,index:null};
   const by=this.name(this.materialSubject),choices=m.select_cards.map((c,i)=>({c,i})).sort((a,b)=>smart.targetScore(by,b.c,{})-smart.targetScore(by,a.c,{}));
   return {type:R.SELECT_UNSELECT_CARD,index:choices[0].i};
  }
  // Enemy Controller's Tribute: the cheapest monster, as its plan assumed.
  if(m.type===M.SELECT_UNSELECT_CARD&&this.name(this.effect?.code)==='Enemy Controller'){
   if(m.can_finish)return {type:R.SELECT_UNSELECT_CARD,index:null};
   const choices=(m.select_cards||[]).map((c,i)=>({c:live(c)||c,i})).sort((a,b)=>smart.expendable(a.c)-smart.tributeAdj(a.c)-smart.expendable(b.c)+smart.tributeAdj(b.c));
   if(choices.length)return {type:R.SELECT_UNSELECT_CARD,index:choices[0].i};
  }
  // Share the Pain's Tribute: the monster its rule priced (smart.sharePainPrice, Fish Force deck review, 2026-11-30b), not a Set wall.
  if(m.type===M.SELECT_UNSELECT_CARD&&m.player===p&&this.name(this.effect?.code)==='Share the Pain'&&(m.select_cards||[]).every(c=>c.controller===p)){
   if(m.can_finish)return {type:R.SELECT_UNSELECT_CARD,index:null};
   const choices=(m.select_cards||[]).map((c,i)=>({c:live(c)||c,i})).sort((a,b)=>smart.sharePainPrice(a.c)-smart.sharePainPrice(b.c));
   if(choices.length)return {type:R.SELECT_UNSELECT_CARD,index:choices[0].i};
  }
  // Monster Gate's Tribute (Gatling Hex deck review, 2026-11-30): a Token first, then the cheapest, as its rule assumed. The
  // first card listed was paid: a 1600 Breaker beside a Set Spirit Reaper.
  if(m.type===M.SELECT_UNSELECT_CARD&&m.player===p&&this.name(this.effect?.code)==='Monster Gate'){
   if(m.can_finish)return {type:R.SELECT_UNSELECT_CARD,index:null};
   const cost=c=>(stat(c).type&0x4000?-1:smart.expendable(c))-smart.tributeAdj(c),choices=(m.select_cards||[]).map((c,i)=>({c:live(c)||c,i})).sort((a,b)=>cost(a.c)-cost(b.c));
   if(choices.length)return {type:R.SELECT_UNSELECT_CARD,index:choices[0].i};
  }
  // A Ritual Spell's Tributes come one card at a time when our Monster Zones are full (the core then asks with
  // SELECT_UNSELECT_CARD, not SELECT_SUM). No rule took it, so the first card listed was paid: a 2300 Chaos Sorcerer
  // and a Thousand-Eyes Restrict holding Vorse Raider went for Relinquished beside Sheep Tokens. Pay the cheapest
  // card by the SELECT_SUM order, never our Relinquished, and stop once the Levels are met (Relinquished deck review, 2026-11-30).
  if(m.type===M.SELECT_UNSELECT_CARD&&m.player===p&&(stat({code:this.effect?.code}).type&0x82)===0x82){
   if(m.can_finish)return {type:R.SELECT_UNSELECT_CARD,index:null};
   // As in SELECT_SUM (Zorc deck review): never a copy we own of the Ritual Monster being summoned.
   const subject=(this.data[this.materialSubject]?.type&0x81)===0x81?this.name(this.materialSubject):null;
   const cost=c=>smart.ritualMaterialCost(c,subject),choices=(m.select_cards||[]).map((c,i)=>({c:live(c)||c,i})).filter(x=>!(x.c.controller===p&&x.c.location===L.MZONE&&(this.name(x.c.code)==='Relinquished'||subject&&this.name(x.c.code)===subject&&(x.c.owner??p)===p))).sort((a,b)=>cost(a.c)-cost(b.c));
   if(choices.length)return {type:R.SELECT_UNSELECT_CARD,index:choices[0].i};
  }
  // Metamorphosis asks for its Tribute the same way, so its planned body (cpu-combos metamorphosisPick, scored in
  // targetScore) was never used: Relinquished holding Vorse Raider went beside three Sheep Tokens (same review).
  if(m.type===M.SELECT_UNSELECT_CARD&&m.player===p&&this.name(this.effect?.code)==='Metamorphosis'){
   if(m.can_finish)return {type:R.SELECT_UNSELECT_CARD,index:null};
   const cost=c=>smart.expendable(c)+smart.attackReadyValue(c),choices=(m.select_cards||[]).map((c,i)=>({c:live(c)||c,i,s:smart.targetScore('Metamorphosis',live(c)||c)})).sort((a,b)=>b.s-a.s||cost(a.c)-cost(b.c));
   if(choices.length)return {type:R.SELECT_UNSELECT_CARD,index:choices[0].i};
  }
  // Chaos Sorcerer and Black Luster Soldier banish 1 LIGHT and 1 DARK from our GY to summon themselves (no effect is
  // resolving; the core asks one card at a time). The first card listed went: the newest in the GY, a Relinquished or a
  // Chaos Sorcerer as readily as a Tsukuyomi. Banish the card we would least revive (printed ATK; Relinquished and Thousand-Eyes Restrict absorb again
  // when revived) (Relinquished deck review, 2026-11-30).
  if(m.type===M.SELECT_UNSELECT_CARD&&m.player===p&&!this.effect&&['Chaos Sorcerer','Black Luster Soldier - Envoy of the Beginning'].includes(this.name(this.materialSubject))&&(m.select_cards||[]).length){
   if(m.can_finish)return {type:R.SELECT_UNSELECT_CARD,index:null};
   const keepValue=c=>c.location!==L.GRAVE?100000:Math.max(0,stat(c).attack??0)+(['Relinquished','Thousand-Eyes Restrict'].includes(this.name(c.code))?1500:0);
   const choices=m.select_cards.map((c,i)=>({c,i})).sort((a,b)=>keepValue(a.c)-keepValue(b.c));
   return {type:R.SELECT_UNSELECT_CARD,index:choices[0].i};
  }
  // Daedalus recheck, 2026-11-30: a Tribute Summon or Set with a full Monster Zone asks for its Tributes one card at a time
  // (SELECT_UNSELECT_CARD, no effect resolving), and no rule took it, so the first monsters listed went: Dark Magician of
  // Chaos Tributed a 2600 Levia-Dragon - Daedalus beside a second Fenrir and Marshmallon, a Tribute took Goblin Attack Force
  // beside A Cat of Ill Omen and Nimble Momonga, another a Thousand-Eyes Restrict beside Sinister Serpent. Same order as
  // SELECT_TRIBUTE below (for every deck). Main Phase only, with the monster being summoned still in hand: an attack cost
  // (Insect Queen) asks the same way, and finishing that prompt looped the Battle Phase.
  if(m.type===M.SELECT_UNSELECT_CARD&&m.player===p&&!this.effect&&this.materialSubject&&(this.phase===4||this.phase===256)&&this.query(p,L.HAND).some(c=>c?.code===this.materialSubject)&&(m.select_cards||[]).length&&m.select_cards.every(c=>c.controller===p&&c.location===L.MZONE)){
   if(m.can_finish)return {type:R.SELECT_UNSELECT_CARD,index:null};
   const worth=c=>{const f=live(c)||c;return -smart.expendable(f)+(stat(c).type&0x4000?5000:0)+smart.tributeAdj(f)};
   const choices=m.select_cards.map((c,i)=>({i,s:worth(c)})).sort((a,b)=>b.s-a.s);
   return {type:R.SELECT_UNSELECT_CARD,index:choices[0].i};
  }
  // Equal positive ATK destroys both Attack Position monsters; equal DEF does not.
  const tradeTarget=(power,t,attacker=null)=>power>0&&visible(t)&&(t.position&1)&&!(stat(t).type&0x4000)&&power===(attacker?smart.combatPower(t,attacker):atk(t))&&!this.battleProtected?.[1-p]&&!smart.battleProof(t,attacker)&&!smart.attackLocked(t);
  const idle=(action,index=null)=>({type:R.SELECT_IDLECMD,action,index});
  if(m.type===M.SELECT_IDLECMD){
   const usefulAttacker=c=>!smart.attackBlocked(c,p,true)&&smart.projectedAttack(c)>0&&(!enemy.length||enemy[theyPickTargets?'every':'some'](t=>{const power=smart.projectedAttack(c),damage=smart.battleDamage(visible(t)&&(t.position&1)?Math.max(0,power-strength(t)):smart.pierce(c)?Math.max(0,power-strength(t)):0);return power>strength(t)&&smart.attackScore(c,t,{dmg:damage})>-99999})||smart.clearedLane(c));
   // Clearing their Set back-row comes before a lethal attack (replay review 2026-11-10).
   const clearFirst=m.to_bp?m.activates.findIndex(c=>smart.lethalClear(c)&&smart.activation(c,false)>=125):-1;
   if(clearFirst>=0)return idle(I.SELECT_ACTIVATE,clearFirst);
   // Lethal already on board: attack now, unless set back-row could stop one attacker and a
   // free extra attacker is available to keep the total lethal.
   const extraAttacker=m.summons.some(c=>(this.cards.get(c.code)?.level||0)<=4&&smart.attackAllowed(c,true)&&!smart.attackBlocked(c,p,true));
   if(m.to_bp&&!enemy.length&&own.filter(c=>(c.position&1)&&smart.attackAllowed(c,true)&&!smart.attackBlocked(c,p)).reduce((n,c)=>n+smart.battleDamage(atk(c)),0)>=this.lp[1-p]&&!(extraAttacker&&this.query(1-p,L.SZONE).some(c=>c&&!visible(c))))return idle(I.TO_BP);
   // Multi-card lines are judged by the board they end on, not by the first monster they play.
   const combo=smart.comboChoice(usefulAttacker),comboStep=s=>idle({summon:I.SELECT_SUMMON,special:I.SELECT_SPECIAL_SUMMON,activate:I.SELECT_ACTIVATE,flip:I.SELECT_POS_CHANGE,set:I.SELECT_MONSTER_SET}[s.kind],s.index);
   if(combo?.lethal)return comboStep(combo.start);
   // With no defenders, a Normal Summon that makes the direct attacks lethal comes before
   // anything else (some spells forbid summoning afterwards). Flip monsters included: winning
   // beats keeping a Flip effect. Only cards that really stop the attack hold it back.
   if(m.to_bp&&!enemy.length&&!this.battleProtected?.[1-p]&&m.summons.length){
    const ready=own.filter(c=>(c.position&1)&&smart.attackAllowed(c,true)&&!smart.attackBlocked(c,p)).reduce((n,c)=>n+smart.battleDamage(atk(c)),0);
    const lethal=m.summons.map((c,i)=>{const level=this.cards.get(c.code)?.level||0,tributes=level>6?2:level>4?1:0;
     const damage=smart.attackAllowed(c,true)&&!smart.attackBlocked(c,p,true)?smart.battleDamage(smart.projectedAttack(c))*smart.swings(c):0;
     return {i,damage,total:damage+(tributes?0:ready)};}).filter(x=>x.damage>0&&x.total>=this.lp[1-p]).sort((a,b)=>b.damage-a.damage);
    if(lethal.length)return idle(I.SELECT_SUMMON,lethal[0].i);
   }
   // Lethal through defenders (2026-10-28 replay review): Normal Summon, or switch to Attack, the monster
   // that makes the battle plan lethal, instead of setting it or leaving it in Defense.
   if(m.to_bp&&!this.battleProtected?.[1-p]&&!theyPickTargets&&smart.planDamage()<this.lp[1-p]){
    const summon=m.summons.map((c,i)=>({i,level:this.cards.get(c.code)?.level||0,a:smart.projectedAttack(c)})).filter(x=>x.level<=4&&smart.attackAllowed(m.summons[x.i],!enemy.length)&&!smart.attackBlocked(m.summons[x.i],p,true)&&smart.planDamage(Array(smart.swings(m.summons[x.i])).fill(x.a))>=this.lp[1-p]).sort((a,b)=>b.a-a.a)[0];
    if(summon)return idle(I.SELECT_SUMMON,summon.i);
    const toAttack=m.pos_changes.map((c,i)=>({i,f:this.query(p,L.MZONE)[c.sequence]})).filter(x=>x.f&&!(x.f.position&1)&&!exodiaPieces.has(x.f.code)&&!(this.name(x.f.code)==='Mystical Beast of Serket'&&smart.flipUseful('Mystical Beast of Serket',x.f)===false)&&!(stat(x.f).type&0x200000&&!visible(x.f))&&atk(x.f)>0&&smart.attackAllowed(x.f,!enemy.length)&&!smart.attackBlocked(x.f,p)&&smart.planDamage([atk(x.f)])>=this.lp[1-p]).sort((a,b)=>atk(b.f)-atk(a.f))[0];
    if(toAttack)return idle(I.SELECT_POS_CHANGE,toAttack.i);
   }
   // Use a legal God special summon first (saving the Normal Summon), then
   // prioritize a legal three-Tribute Normal Summon over ordinary plays.
   const godSpecial=m.special_summons.findIndex(c=>egyptianGods.has(this.name(c.code))&&smart.specialOk(c)!==false);
   if(godSpecial>=0)return idle(I.SELECT_SPECIAL_SUMMON,godSpecial);
   // Never pay for a God by tributing another God: with a God out, three other monsters must be available.
   const godForGod=own.some(c=>egyptianGods.has(this.name(c.code)))&&own.filter(c=>!egyptianGods.has(this.name(c.code))).length<3;
   const godSummon=godForGod?-1:m.summons.findIndex(c=>egyptianGods.has(this.name(c.code)));
   if(godSummon>=0)return idle(I.SELECT_SUMMON,godSummon);
   const activate=m.activates.map((c,index)=>({c,index,name:this.name(c.code),text:desc(c)})).filter(x=>safeCost(x.c));
   // Exodia Necross: Set Contract with Exodia before Card Destruction discards the hand (user, 2026-11-23).
   const contractSet=smart.necrossSetFirst(m.spell_sets);if(contractSet>=0)return idle(I.SELECT_SPELL_SET,contractSet);
   const planned=activate.map(x=>({...x,score:smart.activation(x.c,false)})).filter(x=>x.score!==null&&x.score>=80).sort(rank);
   // Draw first, and lay a Field Spell before the summons it boosts or triggers on.
   const fieldFirst=activate.find(x=>(stat(x.c).type&0x80000)&&x.c.location===L.HAND&&!this.query(p,L.SZONE)[5]&&(smart.activation(x.c,false)??-1)>=0);
   if(combo&&fieldFirst&&!['Pot of Greed','Graceful Charity','Upstart Goblin'].includes(planned[0]?.name))return idle(I.SELECT_ACTIVATE,fieldFirst.index);
   if(combo&&!['Pot of Greed','Graceful Charity','Upstart Goblin'].includes(planned[0]?.name))return comboStep(combo.start);
   if(planned.length)return idle(I.SELECT_ACTIVATE,planned[0].index);
   const clear=activate.find(x=>smart.activation(x.c,false)!==-1&&['Raigeki','Harpie\'s Feather Duster','Dark Hole','Heavy Storm'].includes(x.name)&&(x.name.includes('Duster')?this.query(1-p,L.SZONE).some(Boolean):x.name==='Heavy Storm'?this.query(1-p,L.SZONE).filter(Boolean).length>this.query(p,L.SZONE).filter(Boolean).length:enemy.length&&(x.name!=='Dark Hole'||enemy.reduce((s,c)=>s+strength(c),0)>own.reduce((s,c)=>s+atk(c),0))));
   if(clear)return idle(I.SELECT_ACTIVATE,clear.index);
   const helpful=activate.find(x=>{
    const value=smart.activation(x.c,false);if(value!==null)return value>=0;
    if(x.name==='Breaker the Magical Warrior')return this.query(1-p,L.SZONE).some(Boolean);
    if(x.name==='Magical Scientist')return own.length<4&&enemy.length>0&&this.lp[p]>2500;
    if(x.name==='Nobleman of Crossout')return enemy.some(c=>!visible(c));
    if(x.name==='Snatch Steal'||x.name==='Change of Heart')return enemy.some(visible);
    if(x.name==='Heavy Storm')return this.query(1-p,L.SZONE).filter(Boolean).length>this.query(p,L.SZONE).filter(Boolean).length;
    if(x.name==='Mystical Space Typhoon')return this.query(1-p,L.SZONE).some(Boolean);
    if(['Fissure','Smashing Ground','Swords of Revealing Light'].includes(x.name))return enemy.length>0;
    if(/destroy|tribute.*monster.*you control/.test(x.text))return false;
    if(/draw \d+ card/.test(x.text)&&!/discard|banish|pay/.test(x.text))return this.core.duelQueryCount(this.h,p,L.DECK)>3;
    if(/gain \d+ life|recover|increase your life/.test(x.text))return this.lp[p]<8000;
    if(/equip|gains? \d+ atk/.test(x.text))return own.some(visible);
    if(['Monster Reborn','Premature Burial','Call of the Haunted'].includes(x.name))return this.query(p,L.GRAVE).some(c=>c&&atk(c)>threat)||this.query(1-p,L.GRAVE).some(c=>c&&atk(c)>threat);
    return false;
   });
   if(helpful)return idle(I.SELECT_ACTIVATE,helpful.index);
   if(this.rules>=3){
    const pendulum=m.special_summons.findIndex(c=>c.location===L.SZONE&&isPendulum(this,c));
    if(pendulum>=0)return idle(I.SELECT_SPECIAL_SUMMON,pendulum);
    const scale=choosePendulumScale(this,m);
    if(scale>=0)return idle(I.SELECT_ACTIVATE,scale);
   }
   const ranked=list=>list.map((c,i)=>({c,i})).sort((a,b)=>atk(b.c)-atk(a.c));
   const firstMove=own.length===0&&enemy.length===0&&this.query(p,L.GRAVE).filter(Boolean).length===0;
   if(smart.battleBeforeSummon())return idle(I.TO_BP);
   // Cyber Jar's reset changes the value of every subsequent summon. Resolve
   // its useful flip first, without imposing a generic flip-before-summon rule.
   const cyberJarFlip=m.pos_changes.findIndex(c=>{
    if(this.name(c.code)!=='Cyber Jar')return false;
    const field=this.query(p,L.MZONE)[c.sequence];
    if(!field||visible(field))return false;
    if(smart.flipUseful('Cyber Jar',field)===true)return true;
    // This turn's other plays shrink the hand until the flip becomes worthwhile, and the flip
    // would then destroy any monster Normal Summoned or Set first. Flip it before that monster.
    if(!m.summons.length&&!m.monster_sets.length)return false;
    const backrow=this.query(p,L.SZONE).filter((x,i)=>x&&(x.sequence??i)<5).length;
    const spellSets=Math.min(Math.max(0,(this.aiModifiers?.spellTrapZones??5)-1-backrow),m.spell_sets.filter(x=>smart.setAllowed(x)).length);
    return smart.cyberJarFlipUseful(this.query(p,L.HAND).filter(Boolean).length-1-spellSets)===true;
   });
   if(cyberJarFlip>=0)return idle(I.SELECT_POS_CHANGE,cyberJarFlip);
   const specialCandidates=ranked(m.special_summons).filter(x=>smart.specialOk(x.c)!==false);
   // Megarock Dragon's printed database ATK is a placeholder; compare its
   // graveyard-scaled value before allowing a lower-power special summon to
   // take priority just because the raw card data sorts it last.
   const megarock=specialCandidates.find(x=>this.name(x.c.code)==='Megarock Dragon');
   if(megarock){
    const projected=smart.projectedAttack(megarock.c);
    if(projected>=1400){
     specialCandidates.splice(specialCandidates.indexOf(megarock),1);
     const position=specialCandidates.findIndex(x=>projected>=smart.projectedAttack(x.c));
     specialCandidates.splice(position<0?specialCandidates.length:position,0,megarock);
    }
   }
   const special=specialCandidates.find(x=>usefulAttacker(x.c)||smart.summonUtility(x.c));if(special)return idle(I.SELECT_SPECIAL_SUMMON,special.i);
   const flip=m.pos_changes.findIndex(c=>{if(exodiaPieces.has(c.code))return false;const field=this.query(p,L.MZONE)[c.sequence];const name=this.name(c.code);if(field&&visible(field)&&smart.attackBlocked(field,p))return false;
    // A face-up Flip monster switched to Attack triggers nothing: judge it as a plain attacker (flag, 2026-11-05).
    if(field&&visible(field)&&(stat(c).type&0x200000))return !!(!(field.position&1)&&m.to_bp&&!smart.attackBlocked(field,p)&&(atk(field)>threat||smart.clearedLane(field)||smart.attackOpportunity(field)));
    const useful=name==='Magician of Faith'?this.query(p,L.GRAVE).some(c=>stat(c).type&2):name==='Mask of Darkness'?this.query(p,L.GRAVE).some(c=>stat(c).type&4):['Man-Eater Bug','Penguin Soldier'].includes(name)?enemy.length>0:name==='Morphing Jar'?(this.query(p,L.HAND).length<3&&this.query(p,L.DECK).length>5):false;const extra=smart.flipUseful(name,field);return field&&!(field.position&1)&&(extra===true||smart.saferPosition(field)!==false)&&extra!==false&&(useful||extra===true||m.to_bp&&!smart.attackBlocked(field,p)&&(atk(field)>threat||smart.clearedLane(field)||smart.attackOpportunity(field)))});if(flip>=0)return idle(I.SELECT_POS_CHANGE,flip);
   // A monster whose direct attack wins the Duel this turn (Jinzo #7 with the opponent at 400 LP) is Normal Summoned first
   // (云洛, Discord 2026-11-26: it was Set).
   {const win=(m.summons||[]).findIndex(c=>smart.directLethalSummon(c));if(win>=0)return idle(I.SELECT_SUMMON,win);}
   // Compare all legal defenders before choosing an individually safer ATK summon.
   // A different monster in DEF may be the only line that survives piercing.
   if(this.cpuReviewRules?.survivalGuard!==false&&enemy.filter(c=>visible(c)&&(c.position&1)).reduce((n,c)=>n+atk(c),0)>=this.lp[p]){
    const attacks=m.summons.filter(c=>!smart.preferSet(c)&&smart.summonScore(c)>=0&&worthwhile(c));
    const safe=m.monster_sets.map((c,index)=>({c,index,damage:smart.incomingDamage(c,false)})).filter(x=>!exodiaPieces.has(x.c.code)&&worthwhile(x.c,true)&&x.damage<this.lp[p]).sort((a,b)=>a.damage-b.damage);
    if(safe.length&&attacks.length&&attacks.every(c=>smart.incomingDamage(c,true)>=this.lp[p]&&!(m.to_bp&&!enemy.length&&!smart.attackBlocked(c,p,true)&&smart.battleDamage(smart.projectedAttack(c))>=this.lp[1-p])))return idle(I.SELECT_MONSTER_SET,safe[0].index);
   }
   // A Flip monster is summoned face-up only when that is safer, or when a card rule says to (preferSet false, e.g. Slate Warrior).
   // A summon chosen only because Attack Position loses less LP to piercing waits for a Set Flip removal that answers the
   // attacker: White Magical Hat (1000) went up against a piercing 1800 Tiger Axe beside a Man-Eater Bug (behaviour flag 2026-11-20).
   const flipAnswer=enemy.some(c=>visible(c))&&m.monster_sets.some(c=>!exodiaPieces.has(c.code)&&(stat(c).type&0x200000)&&['Man-Eater Bug','Hane-Hane','Penguin Soldier','Old Vindictive Magician',"Gravekeeper's Guard"].includes(this.name(c.code))&&smart.effectsEnabled(p)&&smart.incomingDamage(c,false)<this.lp[p]);
   const summon=ranked(m.summons).filter(x=>(!(stat(x.c).type&0x200000)||smart.saferPosition(x.c)===true||!smart.preferSet(x.c))&&!smart.preferSet(x.c)&&smart.summonScore(x.c)>=0).sort((a,b)=>(smart.summonScore(b.c)-smart.summonScore(a.c))||(atk(b.c)-atk(a.c))).find(x=>(usefulAttacker(x.c)||smart.summonUtility(x.c)||smart.saferPosition(x.c)===true&&!flipAnswer)&&worthwhile(x.c));
   const summonIsLethal=x=>!!x&&m.to_bp&&!enemy.length&&!this.battleProtected?.[1-p]&&!smart.attackBlocked(x.c,p,true)&&smart.attackAllowed(x.c,true)&&smart.battleDamage(smart.projectedAttack(x.c))>=this.lp[1-p];
   if(summon&&(!firstMove||smart.projectedAttack(summon.c)>1500||smart.summonUtility(summon.c)||summonIsLethal(summon)))return idle(I.SELECT_SUMMON,summon.i);

   const holdHand=smart.holdHandForBattle();
   // Disturbed Sleep flips Set monsters face-up Attack Position at the End Phase: Set the one with the better ATK.
   const setStat=c=>smart.sleepFlips?smart.projectedAttack(c):smart.projectedDefense(c);
   if(!holdHand&&m.monster_sets.some(c=>!exodiaPieces.has(c.code)&&smart.saferPosition(c)!==true&&worthwhile(c,true))){const index=m.monster_sets.map((c,i)=>({c,i})).filter(x=>!exodiaPieces.has(x.c.code)&&smart.saferPosition(x.c)!==true&&worthwhile(x.c,true)).sort((a,b)=>((smart.preferSet(b.c)?1:0)-(smart.preferSet(a.c)?1:0))||((setStat(b.c)+(stat(b.c).type&0x200000?600:0))-(setStat(a.c)+(stat(a.c).type&0x200000?600:0))))[0].i;const candidate=m.monster_sets[index];if(this.cpuReviewRules?.reflectBounder!==false&&this.name(candidate.code)==='Reflect Bounder'&&smart.effectsEnabled(p)&&!smart.attackBlocked(candidate,p,true)&&smart.incomingDamage(candidate,true)<this.lp[p]){const summonIndex=m.summons.findIndex(c=>c.code===candidate.code&&c.sequence===candidate.sequence);if(summonIndex>=0)return idle(I.SELECT_SUMMON,summonIndex)}return idle(I.SELECT_MONSTER_SET,index)}
   // Exodia Necross: nothing else to Set, so a piece is Set as a blocker; destroyed, it lands in the Graveyard (2026-11-23).
   const pieceSet=holdHand?-1:smart.necrossPieceSet(m.monster_sets);if(pieceSet>=0)return idle(I.SELECT_MONSTER_SET,pieceSet);
   // Light of Intervention (or Shield Breaker) leaves no Set: a weak Attack Position blocker still beats an empty field
   // when it cuts the damage coming next turn (flag e7aef02f91, 2026-11-08: nothing summoned for 7 turns).
   if(!m.monster_sets.length&&m.summons.length&&enemy.length){
    const base=smart.incomingDamage(null,true);
    const blocker=m.summons.map((c,i)=>({c,i,damage:smart.incomingDamage(c,true)})).filter(x=>(this.cards.get(x.c.code)?.level||0)<=4&&!exodiaPieces.has(x.c.code)&&!this.keptInHand(x.c,p)&&!this.destroyedOnNormalSummon(x.c)&&smart.summonScore(x.c)>=0&&x.damage<base).sort((a,b)=>a.damage-b.damage||smart.projectedAttack(b.c)-smart.projectedAttack(a.c))[0];
    if(blocker)return idle(I.SELECT_SUMMON,blocker.i);
   }
   // Keep one main back-row slot free for spells from hand; the Field Zone is separate.
   const backrowCount=this.query(p,L.SZONE).filter((c,i)=>c&&(c.sequence??i)<5).length;
   // Spell Sanctuary (shadow relic, 2026-11-19): no Spell can be activated from the hand, so every Spell is Set to be used
   // from the next turn on, and no slot is kept free for one. A Field Spell goes to the Field Zone, whatever the back row.
   // The slot is only kept while the hand holds a Spell that needs it (flag d94caeeb, 2026-11-26: a returned Negate Attack
   // was never Set again with only Traps in hand). Field Spells use the Field Zone, so they don't count. In Tag the back
   // row is shared and the partner's hand is unseen, so the slot stays kept there.
   const handSpell=(this.activeSeats&&!this.pvp)||this.query(p,L.HAND).some(x=>x&&stat(x).type&2&&!(stat(x).type&0x80000));
   const sanctuary=(this.aiModifiers?.activeRelics?.[p]||[]).includes('cursed_spell_sanctuary'),backrowFree=backrowCount<(this.aiModifiers?.spellTrapZones??5)-(sanctuary||!handSpell?0:1);
   const setCandidates=m.spell_sets.map((c,index)=>({c,index})).filter(x=>smart.setAllowed(x.c)&&(stat(x.c).type&4||stat(x.c).type&0x10000||sanctuary&&stat(x.c).type&2)&&(backrowFree||sanctuary&&stat(x.c).type&0x80000&&!this.query(p,L.SZONE)[5])).sort((a,b)=>smart.setScore(b.c)-smart.setScore(a.c));const set=!holdHand?(setCandidates[0]?.index??-1):-1;if(set>=0)return idle(I.SELECT_SPELL_SET,set);
   // Never switch an attacker to Defense when the board already has lethal through the blockers.
   const boardLethal=m.to_bp&&!this.battleProtected?.[1-p]&&!theyPickTargets&&smart.planDamage()>=this.lp[1-p];
   const attackPlan=m.to_bp&&!theyPickTargets?smart.battleLine(smart.readyAttackers()):null;
   // Stronger enemy monsters that our other ready attackers destroy first (one each) are no reason to defend: the
   // monster attacks after them (flag 6baa89ce, 2026-11-23: Mechanicalchaser went to Defense although Fusilier Dragon
   // cleared the only stronger monster, losing 1850 direct damage).
   const clearedFirst=f=>{if(!m.to_bp||smart.attackBlocked(f,p))return false;const threats=enemy.filter(x=>(x.position&1)&&atk(x)>atk(f));const helpers=this.query(p,L.MZONE).filter(h=>h&&h!==f&&visible(h)&&(h.position&1)&&!(h.attack_count>0)&&!smart.attackBlocked(h,p)).map(atk).sort((a,b)=>b-a);return threats.length>0&&threats.length<=helpers.length&&threats.map(strength).sort((a,b)=>b-a).every((s,i)=>helpers[i]>s)};
   // Defense saves nothing when every visible attacker that beats its ATK also beats its DEF and pierces: it only adds
   // the piercing damage (flag e287cd5e: Nin-Ken Dog 1800/1000 went to Defense before a piercing 2300 Luster Dragon).
   const piercedAnyway=f=>{const beats=enemy.filter(x=>visible(x)&&(x.position&1)&&atk(x)>atk(f));return beats.length>0&&beats.every(x=>atk(x)>def(f)&&smart.pierce(x,1-p,true))};
   const defend=boardLethal||attackPlan?-1:m.pos_changes.findIndex(c=>{const f=this.query(p,L.MZONE)[c.sequence];return f&&(f.position&1)&&smart.saferPosition(f)!==true&&!clearedFirst(f)&&!piercedAnyway(f)&&/* Guarded by our back row (Paul McGregor deck review, 2026-11-28). */!smart.guardedRaider({controller:p,location:L.MZONE,...f,sequence:c.sequence})&&/* Overpowering Eye let it attack directly (Ethan Shark T1 deck review, 2026-11-29). */!(m.to_bp&&!(f.attack_count>0)&&!smart.attackBlocked(f,p)&&this.directAttackers?.has(`${p}:${c.sequence}`))&&(/* flag/Discord Nov 30b (flag 06172016): a 0-ATK monster with DEF never wins a battle in Attack Position (Ojama Yellow took 1,500 for lethal), even before the opponent has a monster out. */(atk(f)<=0&&def(f)>0&&!/(declares an attack|this card attacks|attacks directly)/i.test(desc(f)))||(this.name(f.code)==='Spirit Reaper'&&!smart.reaperDirectReady(f))||(smart.attackBlocked(f,p)&&def(f)>atk(f))||enemy.some(x=>(x.position&1)&&atk(x)>atk(f)))&&(this.name(f.code)==='Spirit Reaper'?!smart.reaperBattleReady(f):!(m.to_bp&&!smart.attackBlocked(f,p)&&enemy.some(x=>atk(f)>strength(x))));});
   if(defend>=0)return idle(I.SELECT_POS_CHANGE,defend);
   return idle(m.to_bp?I.TO_BP:I.TO_EP);
  }
  // Royal Decree before the attacks when it clears the set cards in front of a lethal battle.
  if(m.type===M.SELECT_BATTLECMD&&p===1){const decree=(m.chains||[]).findIndex(c=>this.name(c.code)==='Royal Decree'&&smart.activation(c,true)>=100);if(decree>=0)return {type:R.SELECT_BATTLECMD,action:B.SELECT_CHAIN,index:decree};}
  // Every CPU follows the bounded battle search when it finds lethal; expert opponents always follow it.
  // An attacker whose best target cannot be attacked (The Legendary Fisherman under Umi) still attacks directly when the
  // engine offers it (云洛, Discord 2026-11-26: it went to Main Phase 2 instead).
  if(m.type===M.SELECT_BATTLECMD){const expert=!!this.aiModifiers?.expertOpponent,lethalReach=m.attacks.length>1&&smart.battleDamage(own.reduce((n,c)=>n+Math.max(0,atk(c))*(smart.attacksAll(c)?Math.max(1,enemy.length):smart.swings(c)),0))>=this.lp[1-p];if(p===1&&(expert||lethalReach)&&!theyPickTargets){const plan=planBattle(this,p,L,m,smart);if(plan&&(expert||plan.lethal)&&!this.attackWasCancelled(p,m.attacks[plan.index])){this.expertTarget={...plan,turn:this.turn};return {type:R.SELECT_BATTLECMD,action:B.SELECT_BATTLE,index:plan.index}}}if((m.to_m2||m.to_ep)&&this.battleProtected?.[1-p]&&!enemy.some(t=>!visible(t)))return {type:R.SELECT_BATTLECMD,action:m.to_m2?B.TO_M2:B.TO_EP,index:null};const boosts=(m.chains||[]).map((c,index)=>({index,score:smart.activation(c,true)})).filter(x=>x.score!==null&&x.score>=0).sort((a,b)=>b.score-a.score);if(boosts.length)return {type:R.SELECT_BATTLECMD,action:B.SELECT_CHAIN,index:boosts[0].index};if(!theyPickTargets){const ready=m.attacks.map(c=>own.find(x=>x.sequence===c.sequence)).filter(Boolean),line=smart.battleLine(ready),index=line?m.attacks.findIndex(c=>c.sequence===line.card.sequence):-1;if(index>=0&&!this.attackWasCancelled(p,m.attacks[index])){this.expertTarget={attacker:line.card.sequence,target:line.target.sequence,turn:this.turn};return {type:R.SELECT_BATTLECMD,action:B.SELECT_BATTLE,index}}}let best=null;const oppDeck=this.query(1-p,L.DECK).length;for(let i=0;i<m.attacks.length;i++){const c=m.attacks[i];if((m.to_m2||m.to_ep)&&this.attackWasCancelled(p,c))continue;const a=own.find(x=>x.sequence===c.sequence)||this.query(p,L.MZONE)[c.sequence],power=smart.combatPower(a||c),an=a||c,nm=this.name(an.code);const direct=!this.battleProtected?.[1-p]&&(c.can_direct||!enemy.length);if(!smart.attackAllowed(an,direct))continue;/* flag/Discord Nov 30b (flag 06172016): a 0-ATK monster's direct attack deals nothing and only uses up its position change (Ojama Yellow stayed in Attack Position and took 1,500 for lethal); skip it unless the card does something when it attacks. */if(direct&&power<=0&&!/(declares an attack|this card attacks|attacks directly|when this card is attacking)/i.test(desc(an)))continue;const noPoke=(nm==='Goblin Attack Force'||nm==='Panther Warrior');let score=direct?smart.battleDamage(power)+(smart.battleDamage(power)>=this.lp[1-p]?100000000:0):-Infinity;let bt=null,bd=0,cands=[];if(direct)bd=smart.battleDamage(power);for(const t of enemy){if(this.battleProtected?.[1-p]&&visible(t))continue;const v=strength(t);if(!(power>v))continue;const atkPos=visible(t)&&(t.position&1);const over=atkPos?power-v:0;const edef=visible(t)?(t.defense??this.data[t.code]?.defense??0):v;const dmg=smart.battleDamage(atkPos?over:((!atkPos&&smart.pierce(an))?Math.max(0,power-edef):0));if(dmg<=0&&noPoke)continue;const cand=2000+v+over+(visible(t)&&dmg>0&&dmg>=this.lp[1-p]?100000000:0);cands.push({cand,t,dmg});if(cand>score){score=cand;bt=t;bd=dmg;}}if(theyPickTargets&&!direct){const open=enemy.filter(t=>!(this.battleProtected?.[1-p]&&visible(t)));if(cands.length<open.length||cands.some(x=>smart.attackScore(an,x.t,{dmg:x.dmg,deckOut:oppDeck<=2})<=-99999))continue;const worst=cands.reduce((w,x)=>x.cand<w.cand?x:w);score=worst.cand;bt=worst.t;bd=worst.dmg;}let fb=false;if(score===-Infinity&&(nm==='Goblin Attack Force'||nm==='Panther Warrior')){for(const t of enemy){if(this.battleProtected?.[1-p]&&visible(t))continue;const v2=strength(t);if(power>v2){const cand=2000+v2;if(cand>score){score=cand;bt=t;bd=0;fb=true;}}}}if(score>-Infinity){let adj=smart.attackScore(an,bt,{dmg:bd,deckOut:oppDeck<=2});if(adj<=-99999){cands.sort((a,b)=>b.cand-a.cand);let fixed=false;for(const q of cands){if(q.t===bt)continue;const a2=smart.attackScore(an,q.t,{dmg:q.dmg,deckOut:oppDeck<=2});if(a2<=-99999)continue;bt=q.t;bd=q.dmg;score=q.cand;adj=a2;fixed=true;break;}if(!fixed){if(!direct)continue;bt=null;bd=smart.battleDamage(power);score=bd+(bd>=this.lp[1-p]?100000000:0);adj=smart.attackScore(an,null,{dmg:bd,deckOut:oppDeck<=2});if(adj<=-99999)continue;}}score+=adj;const _pw=power,_bw=best?best.power:0;
    if(!best||score>best.score||(score===best.score&&((_pw>=1400)?(_bw<1400||_pw<_bw):(_bw<1400&&_pw>_bw))))best={score,i,power:_pw};}}
   // Only trade after exhausting every existing winning/direct attack option.
   if(!best&&!theyPickTargets){for(let i=0;i<m.attacks.length;i++){const c=m.attacks[i];if((m.to_m2||m.to_ep)&&this.attackWasCancelled(p,c))continue;const a=own.find(x=>x.sequence===c.sequence)||c,power=atk(a);if(!smart.attackAllowed(a,false))continue;if(enemy.some(t=>tradeTarget(power,t,a))&&(!best||power>best.power))best={i,power};}}
   if(!best&&!theyPickTargets&&!this.battleProtected?.[1-p]){for(let i=0;i<m.attacks.length;i++){const c=m.attacks[i];if((m.to_m2||m.to_ep)&&this.attackWasCancelled(p,c))continue;const a=own.find(x=>x.sequence===c.sequence)||c;if(!smart.attackAllowed(a,false))continue;const v=smart.suicideScore(a);if(v>0&&(!best||v>best.score))best={score:v,i,power:0};}}
   // The core may withhold both phase-advance actions when an effect mandates
   // an attack. Preserve that rule, but never force an attack when the player
   // can legally move to Main Phase 2 or the End Phase.
   if(!best&&!m.to_m2&&!m.to_ep&&m.attacks.length){const forced=m.attacks.map((c,i)=>({i,a:own.find(x=>x.sequence===c.sequence)||c,power:atk(own.find(x=>x.sequence===c.sequence)||c)})).filter(x=>{const targets=enemy.filter(t=>x.power>strength(t));return !targets.length||targets.some(t=>!smart.attackBackfires(x.a,t))}).sort((a,b)=>b.power-a.power);best=forced[0]||null;}
   return best?{type:R.SELECT_BATTLECMD,action:B.SELECT_BATTLE,index:best.i}:{type:R.SELECT_BATTLECMD,action:m.to_m2?B.TO_M2:B.TO_EP,index:null}}
  if(m.type===M.SELECT_SUM){
   // Keep engine legality checks, but try expendable materials before valuable bodies.
   // Zorc deck review, 2026-11-30 (Araw): a Ritual Spell never pays a copy of the Ritual Monster it summons that we own on the
   // field (a Zorc paid for a Zorc, sim 3 of 50; smart ritualMaterialReady does not cast it then). For Dark Master - Zorc,
   // The Masked Beast in hand with no Curse of the Masked Beast in hand is dead weight and the material of choice.
   const ritualSubject=(this.data[this.materialSubject]?.type&0x81)===0x81&&(this.data[this.effect?.code]?.type&0x82)===0x82?this.name(this.materialSubject):null;
   const maskedFodder=c=>ritualSubject==='Dark Master - Zorc'&&c.location===L.HAND&&this.name(c.code)==='The Masked Beast'&&!this.query(p,L.HAND).some(x=>x&&this.name(x.code)==='Curse of the Masked Beast');
   // The Chef deck review, 2026-11-30b: Ritual material is priced by smart.ritualMaterialCost (spare Ritual Monster copies, Marshmallon).
   const cost=c=>maskedFodder(c)?-1:ritualSubject?smart.ritualMaterialCost(c,ritualSubject):smart.expendable(c)+smart.attackReadyValue(c),order=m.selects.map((c,i)=>({c,i})).sort((a,b)=>cost(live(a.c)||a.c)-cost(live(b.c)||b.c));
   const sorted={...m,selects:order.map(x=>x.c)},keep=c=>c.controller===p&&c.location===L.MZONE&&(this.name(c.code)==='Relinquished'||ritualSubject&&this.name(c.code)===ritualSubject&&(live(c)?.owner??p)===p);
   // The first legal set in that order is not the cheapest one: Revival of Dokurorider paid Pyramid Turtle and Dark
   // Assailant (2400) from the hand while a spare Dokurorider (1900) covered the 6 Levels alone, and no monster was left
   // to summon (Ethan Shark T1 deck review, 2026-11-29). With few candidates, take the legal set of lowest total cost
   // (fewer cards on a tie); larger prompts keep the ordered search.
   let best=null;
   if(order.length<=12){const price=order.map(x=>cost(live(x.c)||x.c));
    for(let mask=1;mask<1<<order.length;mask++){const idx=[];let total=0;for(let i=0;i<order.length;i++)if(mask&1<<i){idx.push(i);total+=price[i];}
     if(idx.some(i=>keep(order[i].c))||!this.sumValid(sorted,idx))continue;
     if(!best||total<best.total||total===best.total&&idx.length<best.idx.length)best={idx,total};}}
   const indices=best?.idx||this.sumSelection(sorted,keep);
   return {type:R.SELECT_SUM,indicies:indices.map(i=>order[i].i)};
  }
  // Patrician of Darkness lets us choose which of our monsters the opponent's attack hits:
  // one that destroys the attacker, else a defender that survives, else the cheapest loss.
  if(m.type===M.SELECT_CARD&&this.selectionHint===549&&this.attacker&&this.attacker.player!==p&&m.selects.length&&m.selects.every(c=>c.controller===p&&c.location===L.MZONE)){
   const a=enemy.find(x=>x.sequence===this.attacker.sequence)||this.attacker,power=smart.combatPower(a),pierce=smart.pierce(a,1-p);
   const outcome=c=>{const f=own.find(x=>x.sequence===c.sequence)||c;
    if(f.position&1)return atk(f)>power?300000+atk(f)-power:atk(f)===power?100000-smart.expendable(f):-smart.expendable(f)-2*(power-atk(f));
    const d=f.defense??def(f);return d>power?200000+d-power:d===power?150000:-smart.expendable(f)-(pierce?2*(power-d):0);};
   const best=m.selects.map((c,i)=>({i,score:outcome(c)})).sort((x,y)=>y.score-x.score)[0];
   return {type:R.SELECT_CARD,indicies:[best.i]};
  }
  if(m.type===M.SELECT_CARD||m.type===M.SELECT_TRIBUTE){
   const targetAttack=this.selectionHint===549&&this.attacker?.player===p&&m.selects.every(c=>c.controller!==p&&c.location===L.MZONE);
   const candidates=m.selects.map((c,i)=>({c,i,score:0}));
   // hidden info Dec 1: their Set monster the CPU has never seen face-up (its real card is not public).
   const unseenFoe=f=>!!f&&f.controller!==p&&f.location===L.MZONE&&!visible(f)&&!this.knownFieldCard(p,f);
   const fxN=this.name(this.effect?.code);const _locs=m.selects.map(_s=>_s.location);const _tinfo={text:text,min:m.min,cands:m.selects,allGrave:_locs.length>0&&_locs.every(_l=>_l===L.GRAVE),maha:benefit&&m.selects.some(_s=>_s.controller===p&&_s.location===L.MZONE)};
    for(const x of candidates){const c=x.c,field=c.location===L.MZONE?this.query(c.controller,L.MZONE)[c.sequence]:null;
     // This outranks card-specific target heuristics and works without effect text
     // (e.g. hand-size discard), for discard and send-to-GY selections alike.
     // An Exodia Necross deck discards its pieces first instead (smart_policy handLoss; Gozaburo deck, 2026-11-23).
     if(c.controller===p&&c.location===L.HAND&&exodiaPieces.has(c.code)&&!smart.necrossPlan){x.score=-Infinity;continue;}
      if(fxN==='Good Goblin Housekeeping'&&c.controller===p&&c.location===L.HAND){x.score=-smart.handLoss(c);continue;}

     // A safe, visible lethal attack outranks removal and a previously planned target.
     if(targetAttack&&field&&visible(field)&&!this.battleProtected?.[1-p]){
      const attacker=this.query(p,L.MZONE)[this.attacker.sequence]||this.attacker,power=smart.combatPower(attacker,field);
      const opposing=(field.position&1)?smart.combatPower(field,attacker):strength(field);
      const damage=smart.battleDamage((field.position&1)||smart.pierce(attacker)?Math.max(0,power-opposing):0);
      if(damage>0&&damage>=this.lp[1-p]&&smart.attackAllowed(attacker,false)&&smart.attackScore(attacker,field,{dmg:damage})>-99999){x.score=100000000+damage;continue;}
     }
     if(targetAttack&&field&&smart.attackBackfires(this.query(p,L.MZONE)[this.attacker.sequence]||this.attacker,field)){x.score=-Infinity;continue;}
     if(targetAttack&&field&&this.expertTarget?.turn===this.turn&&this.expertTarget.attacker===this.attacker?.sequence&&this.expertTarget.target===c.sequence){x.score=10000000;continue;}
     if(targetAttack&&field&&visible(field)&&this.battleProtected?.[1-p]){x.score=-Infinity;continue;}
     if(targetAttack&&field&&tradeTarget(this.attacker.attack,field,this.query(p,L.MZONE)[this.attacker.sequence]||this.attacker)){x.score=5000+Math.min(4000,this.attacker.attack);continue;}
     if(targetAttack&&field){const attacker=this.query(p,L.MZONE)[this.attacker.sequence]||this.attacker,power=smart.combatPower(attacker,field),opposing=strength(field),damage=smart.battleDamage((field.position&1)?Math.max(0,power-opposing):smart.pierce(attacker)?Math.max(0,power-opposing):0);const adjustment=smart.attackScore(attacker,field,{dmg:damage});if(adjustment<=-99999||power<opposing&&smart.suicideScore(attacker,field)<=0){x.score=-Infinity;continue;}const fAtk=field.attack??this.data[field.code]?.attack??0,fDef=field.defense??this.data[field.code]?.defense??0,base=visible(field)&&!(field.position&1)&&fAtk>attacker.attack&&fDef<attacker.attack?20000+fAtk:opposing<attacker.attack?10000+opposing:-opposing;x.score=base+adjustment;continue;}
     if(fxN==='Dark Coffin'&&c.controller===p&&c.location===L.MZONE){x.score=-smart.coffinMonsterLoss(field||c);continue;}
     if(this.selectionHint===501&&this.phase===512&&!/discard/.test(text)&&m.selects.every(x=>x.controller===p&&x.location===L.HAND)){const value=smart.handLimitScore(c);if(value!==null){x.score=value;continue;}}
     if(m.selects.every(x=>x.controller===p&&x.location===L.HAND)&&(this.selectionHint===501||/discard/.test(text))){x.score=-smart.handLoss(c);continue;}
     const _over=targetAttack?null:smart.targetScore(fxN,c,_tinfo);if(_over!==null&&_over!==undefined){x.score=_over;continue;}
    if(m.type===M.SELECT_TRIBUTE)x.score=c.controller!==p?(unseenFoe(field)?1000:smart.expendable(field||c)):-smart.expendable(field||c)+(stat(c).type&0x4000?5000:0)+smart.tributeAdj(field||c);
    else if(['Monster Reborn','Premature Burial','Call of the Haunted','Re-Fusion'].includes(this.name(this.effect?.code)))x.score=atk(c);
    else if(m.selects.every(x=>x.controller===p&&x.location===L.HAND)&&/discard/.test(text))x.score=-(smart.expendable(c)+(stat(c).type&6?1600:0)+(this.name(c.code)==='Raigeki'?5000:0)+(this.name(c.code).includes('Forbidden One')?100000:0));
    else if(targetAttack){const power=field?strength(field):900;const fAtk=field?(field.attack??this.data[field.code]?.attack??0):0,fDef=field?(field.defense??this.data[field.code]?.defense??0):0;if(field&&visible(field)&&this.battleProtected?.[1-p])x.score=-Infinity;else if(field&&visible(field)&&!(field.position&1)&&fAtk>this.attacker.attack&&fDef<this.attacker.attack)x.score=20000+fAtk;else x.score=power<this.attacker.attack?10000+power:-power}
    // hidden info Dec 1: a Set monster of theirs that the CPU has not seen counts as 1000, not its real ATK.
    else if(benefit)x.score=(c.controller===p?10000:-10000)+(unseenFoe(field)?1000:atk(field||c));
    else if((hostileEquip||/destroy|banish|return.*hand|take control/.test(text))&&[L.MZONE,L.SZONE].includes(c.location))x.score=(c.controller!==p?10000:-10000)+(field&&visible(field)?atk(field):800);
    else x.score=(unseenFoe(field)?1000:atk(c))+(c.controller===p?200:0);
   }
   candidates.sort(rank);if(targetAttack&&m.can_cancel&&this.attacker.canStop!==false&&candidates.every(x=>x.score===-Infinity))return {type:R.SELECT_CARD,indicies:null};
   // Face-down monsters it cannot tell apart (Magical Hats; user, 2026-11-23, after idkjustputagoodname on Discord): when the
   // chosen attack target is a face-down card the CPU has not seen, it attacks a random one of the face-down cards that
   // look the same to it (same public DEF guess), so the decoys' real stats never steer it. Seeded like its other guesses.
   // The count is per seat and starts at 0 each duel (2026-11-29): shared and never reset, the guess depended on the other
   // seat's guesses and earlier duels, so the EDOPro adapter (one seat, fresh each duel) attacked the other face-down twin.
   if(targetAttack&&candidates.length>1&&candidates[0].score!==-Infinity){
    const unseen=x=>{const f=this.query(x.c.controller,L.MZONE)[x.c.sequence];return f&&!visible(f)&&!this.knownFieldCard(p,f)?f:null};
    const top=unseen(candidates[0]);
    if(top){const look=smart.hiddenDefense(top),twins=candidates.filter(x=>{const f=unseen(x);return f&&smart.hiddenDefense(f)===look});
     if(twins.length>1){const hash=(this.reasoningSeed^Math.imul(this.turn,2654435761)^Math.imul((this.hiddenAttackGuesses||=[0,0])[p]=(this.hiddenAttackGuesses[p]||0)+1,2246822519))>>>0,pick=twins[hash%twins.length];
      pick.score=candidates[0].score;candidates.splice(candidates.indexOf(pick),1);candidates.unshift(pick)}}
   }let n=0,indicies=[];
   const held=new Set(this.query(p,L.HAND).filter(Boolean).map(c=>c.code));
   const recoverPieces=fxN==='Backup Soldier'?new Set(m.selects.filter(c=>c.controller===p&&c.location===L.GRAVE&&exodiaPieces.has(c.code)&&!held.has(c.code)).map(c=>c.code)).size:0;
    const need=fxN==='The Cheerful Coffin'?Math.max(m.min,Math.min(m.max,candidates.filter(x=>x.score>600).length)):fxN==='Penguin Soldier'?Math.max(m.min,Math.min(m.max,candidates.filter(x=>x.c.controller!==p&&x.c.location===L.MZONE&&x.score>0).length)):recoverPieces?Math.max(m.min,Math.min(m.max,recoverPieces)):fxN==='Soul Charge'&&m.selects.every(c=>c.controller===p&&c.location===L.GRAVE)?Math.max(m.min,Math.min(m.max,5-own.length,Math.max(0,Math.floor((this.lp[p]-2000)/1000)))):fxN==='Megarock Dragon'?preferredSelectionCount(m.min,m.max,candidates.map(x=>x.score),true):m.type===M.SELECT_CARD&&m.max>m.min?preferredSelectionCount(m.min,m.max,candidates.map(x=>x.score)):m.min;
   if(m.type===M.SELECT_TRIBUTE){const selected=tributeSelection(candidates,need);if(selected)return {type:R.SELECT_TRIBUTE,indicies:selected};}
   for(const x of candidates){if(n>=need)break;if(x.score===-Infinity&&n>=m.min)continue;indicies.push(x.i);n+=m.type===M.SELECT_TRIBUTE?(x.c.release_param||1):1}
   return {type:m.type===M.SELECT_TRIBUTE?R.SELECT_TRIBUTE:R.SELECT_CARD,indicies};
  }
  if(m.type===M.SELECT_CHAIN){
   // Relic triggers (no card: code 0, location 0) always activate first (user, 2026-11-17), as for the player.
   {const relic=(m.selects||[]).findIndex(c=>!Number(c?.code)&&!Number(c?.location));if(relic>=0){this.effect={code:0,player:p};return {type:R.SELECT_CHAIN,index:relic};}}
   // Rank every legal response rather than accepting the first adequate one.
   const choices=m.selects.map((c,index)=>{
    const name=this.name(c.code);let score=smart.activation(c,true);
    if(score===null){
     score=-1;
     if(['Mirror Force','Sakuretsu Armor','Trap Hole','Bottomless Trap Hole','Magic Jammer','Seven Tools of the Bandit'].includes(name))score=80;
     else if(name==='Torrential Tribute'&&enemy.length>own.length)score=80;
     else if(['Waboku','Negate Attack'].includes(name)&&this.player!==p&&enemy.some(x=>visible(x)&&atk(x)>Math.max(0,...own.map(atk))))score=80;
     else if(name==='Call of the Haunted'&&own.length<5&&this.query(p,L.GRAVE).some(c=>c&&atk(c)>threat))score=80;
    }
    return {c,index,score};
   // A repeat with nothing changed is a negated trigger the core keeps re-offering (Sinister Serpent under Dark Ruler Ha Des
   // looped forever in a Nov 13 flag): skip it, as SELECT_EFFECTYN already does.
   }).filter(x=>Number.isFinite(x.score)&&x.score>=0&&!this.effectYesRepeats({code:x.c.code,player:p})).sort(rank);
   const index=choices[0]?.index??-1;
   if(index>=0){this.effect={code:m.selects[index].code,player:p};return {type:R.SELECT_CHAIN,index}}
   return {type:R.SELECT_CHAIN,index:m.forced?0:null};
  }
  // Wall of Revealing Light (T4 review, 2026-11-24): pay what stops their strongest monster, not the first amount.
  if(m.type===M.ANNOUNCE_NUMBER&&this.name(this.effect?.code)==='Wall of Revealing Light'&&m.options?.length)return {type:R.ANNOUNCE_NUMBER,value:smart.wallPayment(m.options)};
  if(m.type===M.ANNOUNCE_NUMBER&&this.name(this.effect?.code)==='Reasoning'&&this.cpuReviewRules?.reasoning!==false){
   // Reproducible guess from public state, never the opponent's hidden deck.
   let hash=(this.reasoningSeed^Math.imul(this.turn,2654435761)^Math.imul(this.query(p,L.DECK).length,2246822519)^Math.imul(this.query(1-p,L.GRAVE).length,3266489917))>>>0;
   hash=Math.imul(hash^(hash>>>16),0x7feb352d);hash=Math.imul(hash^(hash>>>15),0x846ca68b);hash=(hash^(hash>>>16))>>>0;
   const other=m.options.map((v,i)=>({level:Number(v),i})).filter(x=>x.level>=1&&x.level<=8&&x.level!==4),four=m.options.findIndex(v=>Number(v)===4);
   const index=four>=0&&hash%10<3?four:other[Math.floor(hash/10)%other.length]?.i??Math.max(0,four);
   return {type:R.ANNOUNCE_NUMBER,value:index};
  }
  // Before this the name was the first card of the whole catalogue every time (Paul McGregor deck review, 2026-11-28).
  if(m.type===M.ANNOUNCE_CARD&&['Great Phantom Thief','Mind Crush'].includes(this.name(this.effect?.code))){const pick=this.handNamePick(m,p);if(pick)return pick;}
  if(m.type===M.ANNOUNCE_CARD&&this.name(this.effect?.code)==='Question'){
   const allowed=this.choices(m),monsters=new Set(this.query(1-p,L.GRAVE).filter(c=>c&&(this.data[c.code]?.type&1)).map(c=>c.code));
   const guesses=allowed.filter(c=>monsters.has(c.code));
   if(guesses.length){const seed=((this.turn*1103515245+(++this.questionGuesses)*2654435761+this.query(p,L.DECK).length*12345)>>>0);return guesses[seed%guesses.length].response;}
  }
  if(m.type===M.SELECT_OPTION&&this.name(this.effect?.code)==='Ordeal of a Traveler'){
   // Guess from public hand information only; otherwise use a reproducible mixed guess.
   const publicCards=this.query(1-p,L.HAND).filter(c=>this.handRevealed(p,c));
   // With one or two cards left and each seen by an earlier Ordeal, call only a type in that hand: its one type, or
   // either of two, equally, since the random card is picked before the call (user, 2026-11-10).
   const remembered=this.ordealHand(1-p),seenTypes=remembered&&remembered.length<=2?[1,2,4].map(t=>remembered.some(code=>this.data[code]?.type&t)):null;
   let index;if(seenTypes&&seenTypes.some(Boolean)){
    const options=seenTypes.map((ok,i)=>ok?i:-1).filter(i=>i>=0);
    let hash=(this.reasoningSeed^Math.imul(this.turn,2654435761)^Math.imul(this.orDealGuesses=(this.orDealGuesses||0)+1,2246822519))>>>0;
    hash=Math.imul(hash^(hash>>>16),0x7feb352d);hash=(hash^(hash>>>15))>>>0;
    index=options[hash%options.length];
   }
   else if(publicCards.length){const counts=[1,2,4].map(t=>publicCards.filter(c=>this.data[c.code]?.type&t).length);index=counts.indexOf(Math.max(...counts));}
   else {
    // The old seed's terms were all 0 mod 3 but the counter, so it called the same type nearly every time (Iceman,
    // Discord 2026-11-09: always Trap). Mix it properly and weight each type by the opponent's public cards
    // (Graveyard, field, banished), one extra each so no type is ruled out.
    let hash=(this.reasoningSeed^Math.imul(this.turn,2654435761)^Math.imul(this.orDealGuesses=(this.orDealGuesses||0)+1,2246822519)^Math.imul(this.query(1-p,L.HAND).length,3266489917))>>>0;
    hash=Math.imul(hash^(hash>>>16),0x7feb352d);hash=Math.imul(hash^(hash>>>15),0x846ca68b);hash=(hash^(hash>>>16))>>>0;
    const seen=[L.GRAVE,L.MZONE,L.SZONE,L.REMOVED].flatMap(l=>this.query(1-p,l)).filter(c=>c?.code&&(c.location===L.GRAVE||c.position&5));
    const weights=[1,2,4].map(t=>1+seen.filter(c=>this.data[c.code]?.type&t).length),total=weights.reduce((a,b)=>a+b,0);
    let roll=hash%total;index=weights.findIndex(w=>(roll-=w)<0);
   }
   return {type:R.SELECT_OPTION,index};
  }
  if(m.type===M.SELECT_OPTION&&this.name(this.effect?.code)==='Poison of the Old Man'){
   const heal=smart.healingAllowed(p)&&this.lp[1-p]>800&&(this.lp[p]<4000||own.some(c=>visible(c)&&this.name(c.code)==='Fire Princess'));
   const desired=BigInt(heal?0:1),code=8842266n;const index=m.options.findIndex(v=>BigInt(v)===(code<<20n)+desired||BigInt(v)===(code<<4n)+desired);
   if(index>=0)return {type:R.SELECT_OPTION,index};
  }
  if(m.type===M.SELECT_OPTION&&this.name(this.effect?.code)==='Ominous Fortunetelling'){
   // Guess only from the opponent's publicly revealed hand; hidden cards stay
   // out of the calculation. With no public majority, use a reproducible mix.
   const publicCards=this.query(1-p,L.HAND).filter(c=>this.handRevealed(p,c));
   const typeBit={70:1,71:2,72:4},counts=new Map([...m.options].map(v=>[Number(v),0]));
   for(const c of publicCards)for(const [option,bit] of Object.entries(typeBit))if(counts.has(Number(option))&&(this.data[c.code]?.type&bit))counts.set(Number(option),counts.get(Number(option))+1);
   const max=Math.max(0,...counts.values()),best=[...counts].filter(([,n])=>n===max).map(([option])=>option);
   const pool=publicCards.length&&max>0?best:[...counts.keys()];
   if(pool.length){const seed=((this.turn*1103515245+this.query(p,L.DECK).length*12345+(this.ominousGuesses=(this.ominousGuesses||0)+1)*2654435761)>>>0);const wanted=pool[seed%pool.length],index=m.options.findIndex(v=>Number(v)===wanted);if(index>=0)return {type:R.SELECT_OPTION,index};}
  }
  // Mirror of Yata lets a Spirit stay on the field: decline its End Phase return.
  if(m.type===M.SELECT_EFFECTYN&&this.phase===512&&(this.data[m.code]?.type&0x200)&&this.query(p,L.SZONE).some(x=>{const t=x&&(x.position&5)&&this.name(x.code)==='Mirror of Yata'&&(x.equipCard||x.equip_card);return t&&t.controller===p&&this.query(p,L.MZONE)[t.sequence]?.code===m.code}))return {type:R.SELECT_EFFECTYN,yes:false};
  // Good Spirits (relic) makes the End Phase return optional: smart.spiritStays picks which Spirits stay (2026-11-13).
  if(m.type===M.SELECT_EFFECTYN&&this.phase===512&&(this.data[m.code]?.type&0x200)&&(this.aiModifiers?.activeRelics?.[p]||[]).some(id=>id==='good_spirits'||id==='spirit_sanctuary')){const spirit=this.query(p,L.MZONE).map((c,sequence)=>c&&{controller:p,location:L.MZONE,sequence,...c}).find(c=>c&&c.code===m.code&&(c.position&5));if(spirit)return {type:R.SELECT_EFFECTYN,yes:!smart.spiritStays(spirit)}}
  // Dust Tornado's optional Set: never Set a Field Spell over your own active one.
  if(m.type===M.SELECT_YESNO&&this.name(this.effect?.code)==='Dust Tornado'&&this.query(p,L.SZONE)[5]?.position&5&&this.query(p,L.HAND).filter(c=>c&&this.data[c.code]?.type&6).every(c=>this.data[c.code].type&0x80000))return {type:R.SELECT_YESNO,yes:false};
  // Magical Dimension's optional destroy hits any monster: with no opposing monster it could only take ours (flag, 2026-11-05).
  if(m.type===M.SELECT_YESNO&&this.name(this.effect?.code)==='Magical Dimension'&&!this.query(1-p,L.MZONE).some(Boolean))return {type:R.SELECT_YESNO,yes:false};
  // Standby Phase upkeep: never pay the last of our LP to keep a card (the core allows paying down to 0).
  if(m.type===M.SELECT_YESNO&&this.phase===2&&m.description!==undefined&&smart.lethalUpkeep(Number(BigInt(m.description)>>20n)))return {type:R.SELECT_YESNO,yes:false};
  if(m.type===M.SELECT_YESNO&&this.phase===2&&m.description!==undefined&&smart.releaseUpkeep(Number(BigInt(m.description)>>20n)))return {type:R.SELECT_YESNO,yes:false};
  if(m.type===M.SELECT_EFFECTYN&&this.name(m.code)==='Second Coin Toss'){const yes=smart.coinRedo(this.lastCoin,this.coinCall?.player===p?this.coinCall:null);if(yes)this.coinRedoTurn={...this.coinRedoTurn,[p]:this.turn};return {type:R.SELECT_EFFECTYN,yes}}
  if(m.type===M.SELECT_EFFECTYN){if(this.effectYesRepeats(m))return {type:R.SELECT_EFFECTYN,yes:false};const value=smart.activation(m,true);return {type:R.SELECT_EFFECTYN,yes:value===null||value>=0}}
  if(m.type===M.SELECT_POSITION){const _forecast={code:m.code,controller:p,location:L.HAND},_pos=smart.position(this.name(m.code),_forecast)??smart.betterPosition(_forecast)??(smart.attackNowSummon(_forecast)||null);const attack=_pos!==null?_pos:(this.cpuReviewRules?.positionForecast===false?(this.data[m.code]?.attack||0):smart.projectedAttack({code:m.code,controller:p,location:L.HAND}))>threat;const flip=_pos!==true&&!!(this.data[m.code]?.type&0x200000)&&(this.data[m.code]?.attack||0)<1000;const order=flip?[8,4,1,2]:attack?[1,4,8,2]:[4,8,1,2];return {type:R.SELECT_POSITION,position:order.find(x=>m.positions&x)}}
  return super.auto(m);
 }
}
