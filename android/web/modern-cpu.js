import {L,P} from './engine.js';

export const PENDULUM_TYPE=0x1000000;
export const MODERN_EXTRA_TYPES=0x2000|0x800000|0x4000000;

export function isPendulum(e,card){
 return !!(e.data[card?.code]?.type&PENDULUM_TYPE);
}

export function pendulumZones(rules){
 return rules===3?[6,7]:[0,4];
}

export function choosePendulumScale(e,m){
 const available=m.activates.map((card,index)=>({card,index}))
  .filter(({card})=>card.location===L.HAND&&isPendulum(e,card));
 if(!available.length)return -1;
 const p=m.player,[leftSequence,rightSequence]=pendulumZones(e.rules);
 const spells=e.query(p,L.SZONE),left=spells[leftSequence],right=spells[rightSequence];
 // An occupied outer back-row slot needs to be cleared before it can host a scale.
 if((left&&right)||(left&&!isPendulum(e,left))||(right&&!isPendulum(e,right)))return -1;
 const hand=e.query(p,L.HAND).filter(Boolean);
 const extra=e.query(p,L.EXTRA).filter(c=>c&&(c.position&P.FACEUP));
 const monsters=[...hand,...extra].filter(c=>(c.type&1)&&c.level>0);
 const candidates=available.map(entry=>{
  const {card}=entry;
  const scale=e.data[card.code];
  const remaining=monsters.filter(c=>c.location!==L.HAND||c.sequence!==card.sequence);
  const score=(leftScale,rightScale,skip=-1)=>{
   const low=Math.min(leftScale,rightScale),high=Math.max(leftScale,rightScale);
   return remaining.filter(c=>c.level>low&&c.level<high&&(c.location!==L.HAND||c.sequence!==skip)).length;
  };
  if(left)return {...entry,score:score(left.leftScale,scale.rscale)};
  if(right)return {...entry,score:score(scale.lscale,right.rightScale)};
  // Placement takes the left zone first. Find a compatible right scale in hand.
  const mates=available.filter(other=>other.card.sequence!==card.sequence);
  return {...entry,score:Math.max(0,...mates.map(other=>score(scale.lscale,e.data[other.card.code].rscale,other.card.sequence)))};
 }).filter(entry=>entry.score>0);
 return candidates.sort((a,b)=>b.score-a.score)[0]?.index??-1;
}
