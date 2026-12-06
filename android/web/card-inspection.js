import {typeIcon,genreIcons} from './card-search.js';
import {statText} from './stat-cap.js';
import {linkArrows,modernMonsterFacts} from './modern-field.js';
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const icon=name=>`<img class="pixel-badge" src="assets/icons/pixel/${name}.png" alt="">`;
export function cardFacts(c,live){
 const t=Number(c.data.type||0),monster=!!(t&1),kind=t&2?'spell':t&4?'trap':t&64?'fusion':t&128?'ritual':t&16?'normal':'effect';
 const row=(label,value,pixel,html)=>`<div>${pixel?icon(pixel):''}<span>${label?`<small>${label}</small>`:''}<b>${html??esc(value)}</b></span></div>`;
 const label=cardTypeLabel(c),attributeIcon=String(c.attribute||'').split(/\s*\/\s*/)[0].toLowerCase();
 const subs=monster?monsterSubtypes(t):[];
 let rows=row('Card type',label,'type-'+kind,subs.length?`<span class="card-subtype">${subs.join(' · ')}</span> · ${esc(label.replace(/ Monster$/,''))}`:null);
 if(monster){
  const facts=modernMonsterFacts(c,live);
  rows+=row('Attribute',c.attribute,'attribute-'+attributeIcon);
  if(facts.isLink){
   const arrows=linkArrows(facts.marker);
   rows+=row('Link Rating',facts.rating);
   if(arrows.length)rows+=row('Link arrows',null,null,`<span title="${esc(arrows.map(x=>x.label).join(', '))}">${esc(arrows.map(x=>x.arrow).join(' '))}</span>`);
  }else if(facts.isXyz){
   rows+=row('Rank',facts.rank);
   if(live?.overlayCards)rows+=row('Materials',facts.materials.length);
  }else{
   rows+=row('Level',c.level).replace('<div>', '<div><img class="genre-icon" src="assets/icons/level-star.png" alt="">');
  }
  if(facts.isPendulum&&facts.leftScale!=null)rows+=row('Pendulum scales',`${facts.leftScale} / ${facts.rightScale}`);
  rows+=row('Monster Type',c.race).replace('<div>', '<div>'+typeIcon(c))+row('ATK',c.atk<0?'?':statText(c.atk));
  if(!facts.isLink)rows+=row('DEF',c.defense<0?'?':statText(c.defense));
 }
 // Randomized cards (CrimsonLance, Discord 2026-11-21: read as plain rares) get a big rainbow title in the inspect window
 // and the desktop hover (user, 2026-11-22). A static gradient, no animation.
 const random=c.randomized?'<p class="randomized-title">??? RANDOMIZED ???</p>':'';
 return `${random}<h3 class="inspect-card-name">${esc(c.name)}</h3><div class="inspect-facts">${rows}</div>${genreIcons(c)}`;
}

// Monster subtypes shown in gold before the base type, e.g. "Spirit · Effect".
const SUBTYPES=[[0x200,'Spirit'],[0x400,'Union'],[0x800,'Gemini'],[0x400000,'Toon'],[0x1000,'Tuner'],[0x200000,'Flip']];
export const monsterSubtypes=t=>SUBTYPES.filter(([b])=>t&b).map(([,n])=>n);

export function cardTypeLabel(c){
 const t=Number(c.data.type||0);
 if(t&2){if(t&0x80)return 'Ritual Spell';if(t&0x80000)return 'Field Spell';if(t&0x40000)return 'Equip Spell';if(t&0x20000)return 'Continuous Spell';if(t&0x10000)return 'Quick-Play Spell';return 'Normal Spell';}
 if(t&4){if(t&0x100000)return 'Counter Trap';if(t&0x20000)return 'Continuous Trap';return 'Normal Trap';}
 if(t&1){
  const facts=modernMonsterFacts(c);
  const base=facts.kind||(t&0x40?'Fusion':t&0x80?'Ritual':t&0x10?'Normal':'Effect');
  return `${base}${facts.isPendulum?' Pendulum':''} Monster`;
 }
 return c.type||'Card';
}



// Hide database editorial footnotes without changing the engine's card text.
export const displayCardText=text=>String(text??'').replace(/(?:\r?\n)*\* The above text is unofficial and describes the card's functionality in the OCG\.[ \t]*(?=\r?\n|$)/g,'').trim();
