import {lpText} from './lp-cap.js';
import {statText} from './stat-cap.js';
import {cardFacts,displayCardText} from './card-inspection.js';
import {duelBoardLayout,fieldMonsterBadge,modernMonsterFacts} from './modern-field.js';
import {CPUDeckEditor,loadSavedCPUDecks,deleteSavedCPUDeck} from './cpu-deck-editor.js';
import {cpuMatchDecks,shuffleCPUMainDecks} from './cpu-deck-model.js';
import {genreIcons,typeIcon} from './card-search.js';
import {loadDuelResources} from './engine.js';
import {MobileDuel,L} from './duel.js';
export {shuffleCPUDeck} from './cpu-deck-model.js';
const freshSeed=previous=>{const value=globalThis.crypto?.getRandomValues?crypto.getRandomValues(new Uint32Array(1))[0]:Date.now()>>>0;return value===(previous>>>0)?(value+1)>>>0:value};
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export class CPUViewer {
 constructor({root,content,inspect,dialog,onExit,...options}){
  Object.assign(this,{root,content,inspect,dialog,onExit,options});this.content={...content,characters:{...content.characters,...content.cpuWatchOpponents},cpuDecks:content.cpuWatchDecks||content.cpuDecks};this.ids=Object.keys(this.content.cpuDecks||{}).map(Number).filter(id=>this.content.cpuDecks[id]?.length&&this.content.characters[id]);this.characters=this.ids.slice(0,2);this.tiers=[0,0];this.testDeck=null;this.seed=Date.now()%2147483647;this.speed=700;this.paused=true;this.reveal=true;this.history=[];this.generation=0;
  this.listener=e=>{const b=e.target.closest('[data-cpu]');if(!b)return;e.stopImmediatePropagation();this.action(b.dataset.cpu,b).catch(error=>{this.paused=true;this.error=error.message;if(this.state)this.render();else{this.setup();this.dialog('CPU duel',`<p>${esc(error.message)}</p>`)}})};root.addEventListener('click',this.listener,true);this.setup();
 }
 setup(){this.editor?.destroy();this.editor=null;this.testDeck=null;clearTimeout(this.timer);this.paused=true;this.engine?.destroy();this.engine=null;this.generation++;this.state=null;this.editSide??=0;
  for(const side of [0,1])this.tiers[side]=Math.min(this.tiers[side],this.content.cpuDecks[this.characters[side]].length-1);
  this.ownDecks??=[null,null];
  const side=this.editSide,id=this.characters[side],ch=this.content.characters[id],own=this.ownDecks[side],deck=own?.deck||this.content.cpuDecks[id][this.tiers[side]];
  this.category??=ch.ultimate_collector?'uc':'regular';
  const ownList=this.category==='mine'?this.ownDeckList():null,regularCount=this.ids.filter(i=>!this.content.characters[i].ultimate_collector).length;
  const visibleIds=this.ids.filter(i=>!!this.content.characters[i].ultimate_collector===(this.category==='uc'));
  this.root.innerHTML=`<section class="page character-select-page cpu-setup"><header><button data-cpu="exit">Exit</button><button data-cpu="editor">Deck editor</button></header><div class="cpu-picker-title"><h2>${this.text.title}</h2><p>${this.text.subtitle}</p><nav class="cpu-category-tabs" aria-label="Opponent category">${[['regular','Characters'],['uc','Ultimate Collector'],['mine','My decks']].map(([key,label])=>`<button data-cpu="category" data-category="${key}" aria-pressed="${this.category===key}" class="${this.category===key?'active':''}">${label}</button>`).join('')}</nav></div><div class="char-layout"><div class="roster cpu-roster-${this.category}${ownList?' cpu-own-roster':''}" style="--roster-rows:${ownList?Math.max(4,Math.ceil(ownList.length/6)):Math.max(1,Math.ceil(visibleIds.length/6))}">${ownList?this.ownDeckTiles(ownList):visibleIds.map(i=>`<button class="portrait ${i===id?'selected':''}" data-cpu="character" data-id="${i}" aria-label="Choose ${esc(this.content.characters[i].name)}" title="${esc(this.content.characters[i].name)}" aria-pressed="${i===id}"><img loading="lazy" decoding="async" src="assets/${this.content.characters[i].sprite}" alt=""><span>${esc(this.content.characters[i].name)}</span>${this.characters.includes(i)?`<b class="cpu-seat">${this.seatLabel(this.characters.indexOf(i))}</b>`:''}</button>`).join('')}</div><div class="duelist-selection"><div class="cpu-side-tabs">${[0,1].map(p=>`<button data-cpu="side" data-side="${p}" class="${side===p?'active':''}" aria-pressed="${side===p}"><small>${this.seatLabel(p)}</small><strong>${esc(this.ownDecks[p]?.title||this.content.characters[this.characters[p]].name)}</strong></button>`).join('')}</div><aside class="char-details"><div class="duelist-hero" style="background-image:url('assets/${ch.background||'character-backgrounds/'+id+'.jpg'}')"><img src="assets/${ch.sprite}" alt="${esc(ch.name)}"><h2>${esc(ch.name)}</h2></div><div class="cpu-deck-select">${own?`<h3>${this.text.ownDeck||'Your deck'}</h3><p class="cpu-own-title"><strong>${esc(own.title)}</strong></p><p class="cpu-own-pilot"><small>Played by</small> ${esc(ch.name)}</p>`:''}${own?'':`<h3>Choose Deck</h3><div class="cpu-tier-tabs">${this.content.cpuDecks[id].map((record,t)=>`<button data-cpu="tier" data-tier="${t}" class="${this.tiers[side]===t?'active':''}" aria-pressed="${this.tiers[side]===t}">${esc(record.label||['Tier 1','Tier 2','Tier 3','Endless'][t]||'Deck')}</button>`).join('')}</div>`}<p>${deck.main.length} main deck cards${deck.extra.length?' · '+deck.extra.length+' Extra Deck':''}</p><button data-cpu="deck">Inspect deck</button>${own?' <button data-cpu="clear-own">Use campaign deck</button>':''}</div>${this.seatExtra(side)}</aside><p class="cpu-fair-match">${this.text.footer}</p><button class="primary cpu-start" data-cpu="start">${this.text.start}</button></div></div></section>`;
 }
 // Hooks for the Sandbox setup (sandbox-setup.js), which reuses this screen for a player-versus-CPU duel.
 get text(){return {title:'Watch CPU duel',subtitle:'Choose two opponents and their current campaign decks',footer:'8,000 LP each · No relics or curses',start:'Watch duel',testLabel:false}}
 seatLabel(p){return 'CPU '+(p+1)}
 seatExtra(){return ''}
 editedDeck(deck,title,label){return this.chooseTestOpponent(deck,title,label)}
 // "My decks" tab (Discord, Nori, 2026-11-22): the deck editor's saved drafts, custom decks first, then edited
 // character decks (played by that character). A custom deck is played by the character already in the seat.
 ownDeckList(){let saved={};try{saved=loadSavedCPUDecks()}catch{}const custom=[],edited=[];
  for(const [key,v] of Object.entries(saved)){
   if(key.startsWith('custom:')){custom.push({key,title:v.title,label:'Custom deck',deck:v.deck,character:null});continue}
   const cut=key.indexOf(':'),character=Number(key.slice(0,cut)),tier=this.content.cpuDecks[character]?.findIndex(r=>r.label===key.slice(cut+1));
   if(this.ids.includes(character)&&tier>=0)edited.push({key,title:this.content.characters[character].name,label:key.slice(cut+1),deck:v.deck,character,tier});
  }
  return [...custom.sort((a,b)=>a.key.localeCompare(b.key)),...edited];
 }
 ownDeckTiles(list){const add='<button class="cpu-new-deck" data-cpu="new-deck"><b aria-hidden="true">+</b><span>New Deck</span></button>';if(!list.length)return add+'<p class="cpu-own-empty">No saved decks yet. Build one in the Deck editor.</p>';
  return add+this.ownDeckTileList(list)}
 ownDeckTileList(list){
  const monster=deck=>deck.main.find(i=>this.content.cards.find(c=>c.id===i)?.data?.type&1)??deck.main[0];
  return list.map(o=>{const picture=o.character?this.content.characters[o.character].sprite:monster(o.deck)!=null?`cards/${monster(o.deck)}.jpg`:'',seat=this.ownDecks.findIndex(x=>x?.key===o.key);
   // Discord Dec 1: a × on every saved deck deletes it (after a confirm). An empty deck is greyed instead of disabled,
   // so its × still takes taps; choosing it still does nothing.
   const remove=`<b class="cpu-own-delete" role="button" tabindex="0" data-cpu="delete-own" data-key="${esc(o.key)}" aria-label="Delete ${esc(o.title)}" title="Delete">×</b>`;
   return `<button class="portrait cpu-own-deck ${o.character?'':'cpu-own-custom'} ${seat===this.editSide?'selected':''}${o.deck.main.length?'':' cpu-own-unplayable'}" data-cpu="own" data-key="${esc(o.key)}" aria-label="Choose ${esc(o.title)}" ${o.deck.main.length?'':'aria-disabled="true"'}>${picture?`<img loading="lazy" decoding="async" src="assets/${esc(picture)}" alt="">`:''}<span>${esc(o.title)}</span><small>${esc(o.label)}</small>${seat>=0?`<b class="cpu-seat">${this.seatLabel(seat)}</b>`:''}${remove}</button>`}).join('')}
 // Asks first; deleting also clears any seat that was using that deck.
 deleteOwnDeck(key){const o=this.ownDeckList().find(x=>x.key===key);if(!o)return;
  const d=document.createElement('dialog');d.className='cpu-own-delete-confirm';
  d.innerHTML=`<p>${esc(`Delete "${o.title}"? This can't be undone.`)}</p><div class="cpu-own-delete-buttons"><button type="button" data-no>Cancel</button><button type="button" class="primary" data-yes>Delete</button></div>`;
  d.querySelector('[data-no]').onclick=()=>d.close();
  d.querySelector('[data-yes]').onclick=()=>{d.close();try{deleteSavedCPUDeck(key)}catch{this.dialog('My decks','<p>Storage is full or unavailable.</p>');return}
   for(let p=0;p<2;p++)if(this.ownDecks?.[p]?.key===key)this.ownDecks[p]=null;this.remember?.();this.setup()};
  d.onclose=()=>d.remove();document.body.append(d);d.showModal()}
 chooseTestOpponent(deck,title,label=''){
  const side=this.editSide,opponentSide=1-side,ownCharacter=this.characters[side];
  const options=this.ids.filter(id=>id!==ownCharacter).flatMap(id=>this.content.cpuDecks[id].map((record,tier)=>({id,tier,record,character:this.content.characters[id]})));
  if(!options.length)throw Error('No opposing CPU decks are available.');
  const d=document.createElement('dialog');d.className='cpu-test-picker';
  d.innerHTML=`<header><h2>Choose an opposing deck</h2><button type="button" data-test-close>Cancel</button></header><p>Testing your edited deck: <strong>${esc(title)}</strong>${label?` · ${esc(label)}`:''}</p><div class="cpu-test-deck-list">${options.map(({id,tier,record,character})=>`<button type="button" class="cpu-test-deck" data-test-character="${id}" data-test-tier="${tier}"><span><strong>${esc(character.name)}</strong><small>${esc(record.label||'Deck '+(tier+1))}</small></span><small>${record.main.length} main${record.extra?.length?' · '+record.extra.length+' extra':''}</small></button>`).join('')}</div>`;
  d.addEventListener('click',e=>{
   if(e.target.closest('[data-test-close]')){d.close();return}
   const button=e.target.closest('[data-test-character]');if(!button)return;
   const id=Number(button.dataset.testCharacter),tier=Number(button.dataset.testTier);
   if(!this.content.cpuDecks[id]?.[tier]||id===ownCharacter)return;
   this.characters[opponentSide]=id;this.tiers[opponentSide]=tier;this.testDeck={deck:structuredClone(deck),title,label,side};
   d.close();this.editor?.destroy();this.editor=null;
   this.start().catch(error=>{this.setup();this.dialog('CPU duel',`<p>${esc(error.message)}</p>`)});
  });
  d.onclose=()=>{d.remove();if(this.testPicker===d)this.testPicker=null};
  document.body.append(d);this.testPicker=d;d.showModal();
 }
 async start(repeat=false,{replay=[],paused=false}={}){
  if(!repeat){if(this.characters[0]===this.characters[1])throw Error('Choose two different opponents.');this.seed=freshSeed(this.seed);}
  clearTimeout(this.timer);this.engine?.destroy();this.engine=null;const generation=++this.generation;this.history=[];this.decisions=[];this.paused=true;this.state=null;this.error='';this.preview=null;
  this.root.innerHTML='<section class="loading"><img class="loading-wizard" src="assets/time-wizard.png" alt="Time Wizard"><h2>Preparing CPU duel…</h2><progress></progress></section>';
  const resources=await loadDuelResources();
  if(generation!==this.generation)return;
  const created=await new MobileDuel([...this.content.cards,...(this.content.tokenCards||[])]).init(resources);
  if(generation!==this.generation){created.destroy();return}this.engine=created;
  const decks=this.testDeck?cpuMatchDecks(this.characters,this.tiers,this.content.cpuDecks,this.testDeck):this.characters.map((id,p)=>this.ownDecks?.[p]?.deck||this.content.cpuDecks[id][this.tiers[p]]);
  // Spectator matches deliberately receive no campaign passive script or modifiers.
  const main=shuffleCPUMainDecks(decks,this.seed);
  this.state=this.engine.start(main[0],main[1],8000,8000,5,this.seed,decks[0].extra,decks[1].extra,'-- SHADOW_RUN_RNG 2\nif Duel.EnableRogueAntiStreak then Duel.EnableRogueAntiStreak() end');this.capture();
  for(let i=0;i<replay.length;i++){
   this.applyDecision(replay[i]);
   if(i%25===24){await new Promise(resolve=>setTimeout(resolve,0));if(generation!==this.generation)return;}
  }
  this.paused=paused||!!this.state.finished;this.render();this.schedule();
 }
 capture(){const events=this.engine.visuals.splice(0).filter(x=>x.kind!=='move'&&x.kind!=='draw');for(const e of events){const actor=this.content.characters[this.characters[e.player??e.card?.controller??this.state.player]].name;this.history.push(e.kind==='lp'?`${actor}: ${e.amount>0?'+'+e.amount:e.amount<0?'-'+statText(-e.amount):e.amount} LP`:e.kind==='turn'?`${actor}'s turn`:e.text||e.kind)}if(this.history.length>1500)this.history.splice(0,this.history.length-1500);}
 schedule(){clearTimeout(this.timer);if(!this.paused&&!this.state?.finished&&this.engine)this.timer=setTimeout(()=>{try{this.step()}catch(error){this.paused=true;this.error=error.message;this.render()}},this.speed);}
 async stepBack(){if(!this.decisions?.length)return;this.paused=true;clearTimeout(this.timer);const replay=this.decisions.slice(0,-1);await this.start(true,{replay,paused:true});}
 applyDecision(saved){const prompt=this.engine.pending;const actor=this.content.characters[this.characters[prompt.player]].name;
  // Re-run policy bookkeeping, but replay the exact recorded core response.
  const generated=this.engine.auto(prompt),response=structuredClone(saved??generated);this.decisions.push(structuredClone(response));this.history.push(`${actor} · prompt ${prompt.type}: ${JSON.stringify(response,(_,v)=>typeof v==='bigint'?String(v):v)}`);this.state=this.engine.respond(response);this.capture();}
 step(){if(!this.engine||this.state.finished)return;this.applyDecision();if(this.state.finished)this.paused=true;this.render();this.schedule();}
 previewMarkup(){const c=this.engine?.cards?.get(this.preview)||this.content.cards.find(c=>c.id===this.preview);if(c&&this.state.rules>=3&&modernMonsterFacts(c).kind)return `<img src="assets/cards/${c.id}.jpg" alt="${esc(c.name)}">${cardFacts(c)}<div class="card-text">${esc(displayCardText(c.desc))}</div>`;return c?`<img src="assets/cards/${c.id}.jpg" alt="${esc(c.name)}"><h3>${esc(c.name)}</h3><div class="badges">${typeIcon(c)}${esc(c.type||'')} · ${esc(c.race||'')}${c.attribute?' · '+esc(c.attribute):''}</div>${c.data.type&1?`<div class="stats"><img class="genre-icon" src="assets/icons/level-star.png" alt="Level"> ${c.level}<br>ATK ${c.atk<0?'?':statText(c.atk)} / DEF ${c.defense<0?'?':statText(c.defense)}</div>`:''}${genreIcons(c)}<div class="card-text">${esc(displayCardText(c.desc))}</div>`:'<p>Tap any card to inspect it. Both hands and set cards are revealed to you.</p>'}
 zone(c,p,loc,seq,col,row,label='',help=''){
  const visible=c&&(this.reveal||!!(c.position&5)),monster=loc===L.MZONE;
  const facts=visible?modernMonsterFacts(this.engine.cards?.get(c.code),c):null;
  const badge=fieldMonsterBadge(facts,p,monster);
  return `<button class="zone ${p?'enemy':''} ${!c?'empty':''} ${monster&&c&&(c.position&12)?'defense':''}${help?' modern-zone':''}" style="grid-column:${col};grid-row:${row}" ${help?`title="${esc(help)}"`:''} ${c&&visible?`data-cpu="inspect" data-code="${c.code}" aria-label="Inspect ${esc(this.engine.name(c.code))}"`:'disabled'}>${c?`<img src="${visible?'assets/cards/'+c.code+'.jpg':'assets/card-back.jpg'}" alt="${visible?esc(this.engine.name(c.code)):'Set card'}">`:esc(label)}${c&&visible&&!(c.position&5)?'<span class="cpu-set-badge">SET</span>':''}${visible&&monster?`<span class="power">${statText(c.attack)}${facts?.isLink?'':` / ${statText(c.defense)}`}</span>`:''}${badge?`<span class="modern-field-badge" aria-label="${esc(badge.label)}">${esc(badge.text)}</span>`:''}</button>`;
 }
 pile(p,kind,col,row){
  const side=this.state.players[p],items=side[kind],count=Array.isArray(items)?items.filter(Boolean).length:items;
  const faceUp=kind==='extra'?side.faceUpExtra||[]:[];
  const top=faceUp.at(-1)||(Array.isArray(items)?items.filter(Boolean).at(-1):null);
  const visible=top&&(this.reveal||top.position&5),label={deck:'Deck',extra:'Extra',grave:'Graveyard',banished:'Banished'}[kind];
  return `<button class="zone pile" style="grid-column:${col};grid-row:${row}" data-cpu="pile" data-player="${p}" data-kind="${kind}" aria-label="CPU ${p+1} ${label}">${count?`<img src="${visible?'assets/cards/'+top.code+'.jpg':'assets/card-back.jpg'}" alt="">`:''}<span class="count">${count||0}</span><span class="zone-name">${label}</span>${faceUp.length?`<span class="modern-field-badge" aria-label="${faceUp.length} face-up">${faceUp.length} up</span>`:''}</button>`;
 }
 render(){if(!this.state)return;const s=this.state,chars=this.characters.map(i=>this.content.characters[i]),rows=[];
  this.preview??=s.players[0].hand.find(Boolean)?.code;
  const {extraZones,slots}=duelBoardLayout(s,L);
  for(const {card,player,location,sequence,column,row,kind,label,help} of slots){
   rows.push(kind?this.pile(player,kind,column,row):this.zone(card,player,location,sequence,column,row,label,help));
  }
  rows.push(`<div class="phases">${[[1,'DP'],[2,'SP'],[4,'MP1'],[8,'BP'],[256,'MP2'],[512,'EP']].map(([n,t])=>`<button disabled class="${(n===8?s.phase>=8&&s.phase<256:s.phase===n)?'active':''}">${t}</button>`).join('')}</div>`);
  const hand=p=>s.players[p].hand.filter(Boolean).map(c=>`<button ${this.reveal?`data-cpu="inspect" data-code="${c.code}" aria-label="Inspect ${esc(this.engine.name(c.code))}"`:'disabled'}><img src="${this.reveal?'assets/cards/'+c.code+'.jpg':'assets/card-back.jpg'}" alt="${this.reveal?esc(this.engine.name(c.code)):'Hidden card'}"></button>`).join('');
  const status=s.finished?`${s.finished.player<2?chars[s.finished.player].name+' wins':'Tie'}`:`${chars[s.player].name}'s turn${this.paused?' · Paused':''}`;
  this.root.innerHTML=`<div class="duel cpu-watch"><aside class="inspection"><div class="cpu-inspect-card">${this.previewMarkup()}</div><div class="cpu-playback"><div><button data-cpu="pause" ${s.finished?'disabled':''}>${this.paused?'Play':'Pause'}</button><select id="cpu-speed" aria-label="Playback speed">${[[1400,'0.5×'],[700,'1×'],[250,'3×'],[60,'10×']].map(([v,l])=>`<option value="${v}" ${v===this.speed?'selected':''}>${l}</option>`).join('')}</select></div><div><button data-cpu="back" ${this.decisions?.length?'':'disabled'}>Step back</button><button data-cpu="step" ${s.finished?'disabled':''}>Step</button></div><button data-cpu="reveal">${this.reveal?'Hide':'Reveal'} hands / sets</button><small>Inspecting pauses playback</small></div></aside><section class="duel-main"><div class="duel-particles" aria-hidden="true">${Array.from({length:14},(_,i)=>`<i style="--x:${(i*37+7)%100}%;--y:${(i*19+3)%100}%;--delay:-${(i*1.7).toFixed(2)}s;--duration:${10+i%6}s;--mote-steps:${2*(10+i%6)}"></i>`).join('')}</div><div class="lpbar"><div class="life"><strong>${lpText(s.lp[0])}</strong><span>${esc(chars[0].name)}</span></div><div class="turn">TURN<b>${s.turn}</b></div><div class="life enemy"><span>${esc(chars[1].name)}</span><strong>${lpText(s.lp[1])}</strong></div></div><div class="field-wrap cpu-field"><div class="enemy-hand cpu-hand">${hand(1)}</div><img class="field-character" src="assets/${chars[1].sprite}" alt="CPU 2"><img class="field-character own" src="assets/${chars[0].sprite}" alt="CPU 1"><div class="mat${extraZones?' with-extra-zones':''}">${rows.join('')}</div><div class="cpu-status" role="status">${esc(this.error||status)}</div></div><div class="hand cpu-hand">${hand(0)}</div><div class="duel-tools duel-tools-left"><button data-cpu="log">Log</button>${this.options.flag?'<button data-cpu="flag">Flag behaviour</button>':''}<button data-cpu="restart">Replay seed</button></div><div class="duel-tools duel-tools-right"><button data-cpu="setup">Matchup</button><button data-cpu="exit">Exit</button></div></section></div>`;
  const field=[s.players[0].spells[5],s.players[1].spells[5]].find(c=>c&&(c.position&5));if(field)this.root.querySelector('.duel').style.backgroundImage=`linear-gradient(#04171988,#031017aa),url('assets/fields/${field.code}.jpg')`;
  const speed=this.root.querySelector('#cpu-speed');speed.onpointerdown=()=>clearTimeout(this.timer);speed.onblur=()=>this.schedule();speed.onchange=e=>{this.speed=Number(e.target.value);this.schedule()};
 }
 async action(action,button){
  // "+ New Deck" in My decks (user, 2026-11-25) opens the editor straight on naming a new custom deck; Cancel comes back here.
  if(action==='editor'||action==='new-deck'){this.editor=new CPUDeckEditor({root:this.root,content:this.content,inspect:this.inspect,onBack:()=>this.setup(),onExit:()=>this.exitToMenu(),onTestDeck:(deck,title,label)=>this.editedDeck(deck,title,label),testLabel:this.text.testLabel});if(action==='new-deck')this.editor.newDeck(()=>this.setup());return}
  if(action==='exit')return this.exitToMenu()
  if(action==='category'){if(!['regular','uc','mine'].includes(button.dataset.category))return;this.category=button.dataset.category;return this.setup()}
  if(action==='side'){this.editSide=Number(button.dataset.side);this.category=this.ownDecks?.[this.editSide]?'mine':this.content.characters[this.characters[this.editSide]].ultimate_collector?'uc':'regular';return this.setup()}
  if(action==='own'){const o=this.ownDeckList().find(x=>x.key===button.dataset.key);if(!o?.deck.main.length)return;const side=this.editSide,other=1-side;this.ownDecks[side]={...o,deck:structuredClone(o.deck)};if(o.character!=null){if(this.characters[other]===o.character)this.characters[other]=this.characters[side];this.characters[side]=o.character;this.tiers[side]=o.tier}
   // Next, pick the opponent for the other seat.
   this.editSide=other;this.category=this.ownDecks[other]?'mine':this.content.characters[this.characters[other]].ultimate_collector?'uc':'regular';return this.setup()}
  if(action==='clear-own'){this.ownDecks[this.editSide]=null;return this.setup()}
  if(action==='delete-own')return this.deleteOwnDeck(button.dataset.key);
  if(action==='character'){const id=Number(button.dataset.id),other=1-this.editSide;this.ownDecks[this.editSide]=null;if(this.characters[other]===id)this.characters[other]=this.characters[this.editSide];this.characters[this.editSide]=id;return this.setup()}
  if(action==='tier'){this.ownDecks[this.editSide]=null;this.tiers[this.editSide]=Number(button.dataset.tier);return this.setup()}
  if(action==='deck'){const p=this.editSide,own=this.ownDecks?.[p],deck=own?.deck||this.content.cpuDecks[this.characters[p]][this.tiers[p]];return this.dialog('CPU '+(p+1)+' · '+(own?own.title:deck.label||'Deck '+(this.tiers[p]+1)),`<div class="cardgrid">${[...deck.main,...deck.extra].map(id=>`<button class="cardbtn" data-inspect="${id}"><img src="assets/cards/${id}.jpg" alt=""><span>${esc(this.content.cards.find(c=>c.id===id)?.name||id)}</span></button>`).join('')}</div>`)}
  if(action==='pile'){this.paused=true;clearTimeout(this.timer);const p=Number(button.dataset.player),kind=button.dataset.kind,location={deck:L.DECK,extra:L.EXTRA,grave:L.GRAVE,banished:L.REMOVED}[kind];const cards=kind==='extra'&&this.state.rules>=3&&!this.reveal?this.state.players[p].faceUpExtra||[]:this.engine.query(p,location).filter(Boolean);this.render();return this.dialog('CPU '+(p+1)+' · '+kind,`<div class="cardgrid">${cards.map(c=>`<button class="cardbtn" data-inspect="${c.code}"><img src="assets/cards/${c.code}.jpg" alt="${esc(this.engine.name(c.code))}"></button>`).join('')}</div>`)}
  if(action==='start')return this.start();if(action==='setup')return this.setup();if(action==='restart')return this.start(true);
  if(action==='pause'){this.paused=!this.paused;this.render();this.schedule()}
  if(action==='back')return this.stepBack();
  if(action==='step'){clearTimeout(this.timer);this.paused=true;this.step()}
  if(action==='reveal'){this.reveal=!this.reveal;this.render()}
  if(action==='inspect'){this.preview=Number(button.dataset.code);this.paused=true;clearTimeout(this.timer);this.render();this.inspect(Number(button.dataset.code))}
  // Flag behaviour in Watch CPU duels (MAGIKYLE, Discord 2026-11-28): pauses and attaches the replay so far.
  if(action==='flag'){this.paused=true;clearTimeout(this.timer);this.render();return this.options.flag?.(this.engine?.replayRecord,{mode:'cpu-watch',seat:0,turn:this.state?.turn,phase:this.state?.phase,seed:this.seed})}
  if(action==='log'){this.paused=true;clearTimeout(this.timer);this.render();this.dialog('CPU duel log',`<p>Seed ${this.seed}</p><pre class="cpu-log">${esc(this.history.join('\n'))}</pre>`)}
 }
 exitToMenu(){this.destroy();return this.onExit()}
 back(){if(this.editor)return this.editor.back();return this.exitToMenu()}
 destroy(){this.testPicker?.close();this.testPicker?.remove();this.editor?.destroy();this.editor=null;this.generation++;clearTimeout(this.timer);this.engine?.destroy();this.engine=null;this.root.removeEventListener('click',this.listener,true);}
}
