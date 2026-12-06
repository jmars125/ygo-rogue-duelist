"""Rebuild the offline Android APK from the current desktop campaign and assets."""
from pathlib import Path
import sys,json,shutil,zipfile,subprocess,hashlib,time,os,sqlite3
from PIL import Image
from mobile_bundle import web_files
import safe_write;safe_write.install()
ROOT=Path(__file__).resolve().parents[1];sys.path.insert(0,str(ROOT))
BUILD_TEMP=ROOT/'temp/build';BUILD_TEMP.mkdir(parents=True,exist_ok=True)
os.environ['TMP']=os.environ['TEMP']=str(BUILD_TEMP)

import campaign as game,content,approved_relics,generations
A=ROOT/'android';WEB=A/'web';BUILD=A/'build';DEP=ROOT/'dependencies/android'
SLEEVE_HEIGHT=307  # shipped card sleeve height (sync below)

def copy(source,destination):
 destination.parent.mkdir(parents=True,exist_ok=True)
 if not destination.exists() or source.stat().st_mtime>destination.stat().st_mtime:shutil.copy2(source,destination)

def sync():
 from generate_collector_catalog import generate as generate_collector
 generate_collector()
 import relic_affinity;relic_affinity.write_ceilings()
 from generate_art_crops import generate
 generate()
 WEB.mkdir(exist_ok=True)
 (WEB/'replay-version.js').write_text('export const replayVersion='+json.dumps((ROOT/'VERSION').read_text().strip())+';\n',encoding='utf8')
 champion_ids=json.loads((ROOT/'data/champion-ultra.json').read_text(encoding='utf8'))['cards']
 (WEB/'champion-cards.js').write_text('export const championCards='+json.dumps(champion_ids)+';\n',encoding='utf8')
 system_strings={}
 for line in (ROOT/'runtime/config/strings.conf').read_text(encoding='utf-8-sig').splitlines():
  if line.startswith('!system '):
   parts=line.split(maxsplit=2);system_strings[parts[1]]=parts[2] if len(parts)>2 else ''
 # Option and question texts of randomized cards (randomizer.lua R.Text), shown and translated like system strings.
 system_strings.update({k:v for k,v in json.loads((ROOT/'data/randomizer/prompt-strings.json').read_text(encoding='utf8')).items() if not k.startswith('_')})
 (WEB/'system-strings.js').write_text('export const systemStrings='+json.dumps(system_strings,ensure_ascii=False)+';\n',encoding='utf8')
 shared=['debug_codes.py','feedback_update.py','campaign_catalog.py','character_variants.py','variant_relics.py','archetype_relics.py','pack_odds.py','fallen_collectors.py','collector.py','approved_relics.py','relic_fusions.py','approved_relic_effects.py','choice_relics.py','payment.py','cursed_relics.py','artifact_effects.py','artifact_text.py','artifact_expansion.py','tag_campaign.py','draft_relics.py','secret_challenge.py','deck_view.py','character_progression.py','challenge_levels.py','loss_reason.py','campaign.py','campaign_expansion.py','content.py','storage.py','shop_rewards.py','unlocks.py','passives.py','duel_rewards.py','achievement_model.py','encounters.py','endless.py','deck_files.py']
 shared.extend(['randomizer.py','random_cards.py','reward_slots.py','boss_selection.py','boss_preview.py','progress_sync.py','golden_cards.py','relic_affinity.py','card_rarity.py','custom_cards.py','pack_merges.py','sleeve_progress.py','easy_mode.py','sandbox.py','deck_slots.py'])
 shared.extend(['generations.py','generation_banlists.py'])
 files={name:(ROOT/name).read_text(encoding='utf8') for name in shared}
 files['mobile_backend.py']=(A/'mobile_backend.py').read_text(encoding='utf8')
 # data/cards.json is not read by the game: campaign_expansion loads the pool from data/era-cards.json.
 for p in (ROOT/'data').glob('*.json'):
  if p.name not in ('cards.json','generations-recovered.json','generations-rush.json','generations-goat.json'):files['data/'+p.name]=p.read_text(encoding='utf8')
 if generations.RECOVERED:
  keys=('skills','speed_products','speed_limits','canonical_aliases','product_members','ocg_products')
  metadata={k:generations.RECOVERED[k] for k in keys}
  metadata['custom_ids']=sorted(generations.CUSTOM_CARDS)
  files['data/generations-recovered.json']=json.dumps(metadata,ensure_ascii=False)
 for p in (ROOT/'data/decks').glob('*'):files['data/decks/'+p.name]=p.read_text(encoding='utf8')
 generations_cards=generations.runtime_cards()
 if generations.BANLISTS:
  files['data/generation-banlists.json']=json.dumps(generations.BANLISTS,separators=(',',':'))
 if generations.UPSTREAM or generations.FULL:
  metadata={'packs':generations.FULL.get('packs',[]),'cutoff':generations.FULL.get('cutoff','2026-12-06')}
  if generations.UPSTREAM.get('pack'):metadata['pack']=generations.UPSTREAM['pack']
  files['data/generations-upstream.json']=json.dumps(metadata,ensure_ascii=False)
 bulk_engine={key:{**generations.FULL.get(key,{}),**generations.UPSTREAM.get(key,{})} for key in ('engine_data','scripts')}
 for key in ('engine_data','scripts'):
  bulk_engine[key].update(generations.RECOVERED.get(key,{}))
 bulk_engine['engine_data'].update(generations.RECOVERED.get('skills_data',{}))
 bulk_engine['engine_data'].update({str(cid):row['data'] for cid,row in generations.RUSH_CARDS.items()})
 bulk_engine['scripts'].update(generations.RUSH.get('scripts',{}))
 goat_path=ROOT/'data/generations-goat.json'
 if goat_path.is_file():
  goat=json.loads(goat_path.read_text(encoding='utf8'))
  base_engine=json.loads((WEB/'engine-data.json').read_text(encoding='utf8'))
  for original, variant in goat['codes'].items():
   data=bulk_engine['engine_data'].get(original,base_engine.get(original))
   if data:
    bulk_engine['engine_data'][original]=dict(data,goat_code=variant)
  for key,row in goat['cards'].items():
   bulk_engine['engine_data'][key]=dict(row['data'],era_desc=row['desc'],era_strings=row['strings'])
  bulk_engine['scripts'].update(goat['scripts'])
 additions=dict(generations.FULL.get('constant_additions',{}))
 for name,lua in generations.UPSTREAM.get('constant_additions',{}).items():
  if lua.strip() not in additions.get(name,''):additions[name]=additions.get(name,'')+lua
 bulk_engine['constant_additions']=additions
 if generations.SKILLS:
  # CardScripts defines this predicate in its expansion helpers.
  additions['utility.lua']=additions.get('utility.lua','')+'\nfunction Card.IsHelios(c) return c:IsCode(54493213,80887952,17286057,51043053,160214029) end\n'
 if generations.RUSH.get('constant_additions'):
  additions['card_counter_constants.lua']=additions.get('card_counter_constants.lua','')+'\n'+generations.RUSH['constant_additions']+'\n'
 (WEB/'generations-engine.json').write_text(json.dumps(bulk_engine,ensure_ascii=False),encoding='utf8')
 classic_ids={c['id'] for c in game.CARDS}
 extension=[c for c in generations_cards if c['id'] not in classic_ids]
 scan_ids={int(path.stem) for path in (ROOT/'assets/cards').glob('*.jpg') if path.stem.isdigit()}
 illustrated_ids=scan_ids|set(generations.TOKENS)
 files['data/generations-cards.json']=json.dumps([c for c in generations_cards if c.get('format')!='rush-duel'],ensure_ascii=False)
 (WEB/'campaign-files.json').write_text(json.dumps(files,ensure_ascii=False),encoding='utf8')
 from cache_tokens import audit
 audit(game.CARDS)
 tokens=json.loads((ROOT/'data/tokens.json').read_text());token_cards=[]
 with sqlite3.connect(ROOT/'runtime/expansions/cards.cdb') as db:
  for token in tokens:
   cid=token['id'];row=db.execute('SELECT name,desc,type,level,atk,def,race,attribute FROM texts JOIN datas USING(id) WHERE id=?',(cid,)).fetchone()
   if row:token_cards.append(dict(id=cid,name=row[0],desc=row[1],type='Token',level=row[3]&255,atk=row[4],defense=row[5],race='Token',attribute='',data=dict(type=row[2]),strings=[]))
 import custom_cards
 token_cards+=[dict(id=t['id'],name=t['name'],desc=t['desc'],type='Token',level=t['level'],atk=t['atk'],defense=t['defense'],race='Token',attribute='',data=dict(type=t['data']['type']),strings=[]) for t in custom_cards.TOKENS]
 custom_relic_art=json.loads((ROOT/'data/relic-custom-art.json').read_text(encoding='utf8'))
 meta=dict(tutorial=json.loads((ROOT/'data/tutorial.json').read_text(encoding='utf8')),preconstructedDecks=[{key:deck[key] for key in ('id','name','date','art','cards')} for deck in json.loads((ROOT/'data/preconstructed.json').read_text(encoding='utf8'))['decks']],characters=content.CHARACTERS,playable=content.PLAYABLE_IDS,packs=content.PACKS,artifacts=content.ARTIFACTS,retiredArtifacts=sorted(content.RETIRED_ARTIFACTS),artifactInfo={key:dict(value,art=custom_relic_art.get(key) or next((c['id'] for c in game.CARDS if c['name'].casefold()==str(value['art']).casefold()),game.BY_NAME['Pot of Greed']['id']),**({'parts':list(approved_relics.CURSED_PARTS[key])} if key in approved_relics.CURSED_PARTS else {})) for key,value in content.ART_INFO.items()},curses=content.CURSES,runLength=content.RUN_LENGTH,cards=game.CARDS,tokenCards=token_cards)
 from duel_rewards import RULES, VICTORY_ONLY, SECRET, SECRET_HINTS
 # Hidden coin feats (2026-11-20) stay out of every public list; the shop Coin scorecard shows the ones a player found.
 meta['battleBonusLabels']=[label for metric,_,label,_ in RULES if metric not in SECRET]
 meta['secretCoinRules']=[dict(id=metric,label=label,coins=coins,hint=SECRET_HINTS[metric]) for metric,_,label,coins in RULES if metric in SECRET]
 import relic_fusions
 meta['fusedRelics']=sorted(relic_fusions.KEYS)
 # Sandbox relic list (sandbox.py), worked out here: it builds a script per relic, seconds of Pyodide on a phone.
 import sandbox
 meta['sandboxRelics']=sandbox.relics()
 meta['runFormats']=generations.public_settings()
 meta['generationsCards']=[dict(c,reference_tile=c['id'] not in scan_ids)
                          for c in extension if c['id'] not in generations.TOKENS]
 meta['generationsPacks']=[dict(pack,bundled_cover=True) for pack in generations.PACKS.values()]
 meta['speedDuelSkills']=[dict(card,reference_tile=cid not in scan_ids) for cid,card in generations.SKILLS.items()]
 meta['generationsDuelists']=list(generations.DUELISTS)
 meta['generationReleaseReferences']=json.loads((ROOT/'data/sources/tcg-booster-releases-2025-2026.json').read_text(encoding='utf8'))['product_references']
 for cid, row in generations.DUELISTS.items():
  pack=generations.PACKS[row['pack']]
  meta['characters'][cid]=dict(meta['characters'][cid],cards=[game.BY_ID[i]['name'] for i in pack['starter'][:3]],
                               starting_packs=[pack['id'],pack['id'],*content.starting_packs(row['base'])[:2]])
 meta['tokenCards'].extend(c for c in extension if c['id'] in generations.TOKENS)
 # Shown only once the player has fused that relic (user, 2026-11-05); undiscovered ones show "???".
 meta['fusionMaterials']={k:{'pieces':list(p),'needed':relic_fusions.NEEDED.get(k,len(p)),**({'required':list(relic_fusions.REQUIRED[k])} if k in relic_fusions.REQUIRED else {})} for k,p in sorted(relic_fusions.RECIPES.items())}
 meta['archetypes']=json.loads((ROOT/'data/archetypes.json').read_text(encoding='utf8'))['archetypes']
 meta['battleCoinRules']=[dict(label=label,coins=coins,victoryOnly=metric in VICTORY_ONLY,metric=metric,threshold=threshold) for metric,threshold,label,coins in RULES if metric not in SECRET]
 meta['bossDeckNames']=json.loads((ROOT/'data/boss-deck-names.json').read_text(encoding='utf8'))['names']
 # Card-art sleeves (android/web/sleeves.js); the unlock rules stay in sleeve_progress.py.
 meta['cardSleeves']=[{k:s[k] for k in ('id','art','text','tier') if k in s} for s in json.loads((ROOT/'data/card-sleeves.json').read_text(encoding='utf8'))['sleeves']]
 voices=ROOT/'assets/sfx/boss'
 meta['ultimateCollectors']=sorted(content.UC_OPPONENTS)
 # boss-19.mp3 is not Duke Devlin (19): Duke joined after the names were recorded and that file says "Noah Kaiba"
 # (dev, Discord 2026-11-27), so Duke plays no name line and the Gallery leaves it out.
 UNMAPPED_VOICES={'boss-19.mp3'}
 meta['bossVoices']=sorted(p.name for p in voices.iterdir() if p.suffix in ('.mp3','.wav') and p.name not in UNMAPPED_VOICES) if voices.exists() else []
 # Duel-loss taunts (android/web/juice.js defeatVoice), one picked at random with the original you-lose.wav.
 lose=ROOT/'assets/sfx/lose'
 meta['loseVoices']=sorted(p.name for p in lose.iterdir() if p.suffix in ('.mp3','.wav')) if lose.exists() else []
 # Gallery > Audio (user, 2026-11-25) lists the shipped files only: the soundtrack's selected tracks and the
 # Legendary summon lines (renderGallery in android/web/mobile.js).
 soundtrack=json.loads((ROOT/'assets/music/soundtrack.json').read_text(encoding='utf8'))['tracks']
 meta['soundtrack']=[dict(id=k,title=v.get('title',k),game=v.get('game','')) for k,v in soundtrack.items() if (ROOT/'assets/music'/f'{k}.m4a').exists()]
 meta['summonVoices']=sorted(int(p.stem[7:]) for p in (ROOT/'assets/sfx').glob('summon-*.mp3') if p.stem[7:].isdigit())
 meta['cpuDecks']={str(i):[content.opponent_record(t*3,i) for t in range(3)]+[content.opponent_record(0,i,loop=1)] for i in content.GAME_DECKS}
 from campaign_catalog import watch_catalog
 meta.update(watch_catalog())

 (WEB/'content.json').write_text(json.dumps(meta,ensure_ascii=False),encoding='utf8')
 # Interface languages: card texts and translations loaded by android/web/i18n.js (tools/i18n/README.md).
 sys.path.insert(0,str(ROOT/'tools/i18n'));from build_bundles import build as build_language_bundles;build_language_bundles()
 # In-game patch notes (tools/patch_notes.py): data/patch-notes/<version>/<lang>.html into android/web/patch-notes/.
 sys.path.insert(0,str(ROOT/'tools'));from patch_notes import build as build_patch_notes;build_patch_notes()
 old=ROOT.parent/'Shadow Run/duel-run/dist'
 # Vendor the working engine once. Subsequent builds are self-contained.
 for folder,source in [('vendor',old/'vendor'),('pyodide',DEP/'pyodide/package')]:
  if source.exists():
   for p in source.rglob('*'):
    if p.is_file() and p.suffix not in ('.map','.ts'):copy(p,WEB/folder/p.relative_to(source))
 vendor=WEB/'vendor/package/dist/index.js'
 if vendor.exists():
  bridge=vendor.read_text(encoding='utf8').replace('t.counters[a]=c','t.counters[c]=a')
  # The bundled WASM card struct places right scale and Link markers directly after left scale.
  # Anchor on the 32-bit left-scale offset so the wrapper's other ABI path stays intact.
  bridge=bridge.replace(
   'e.setUint32(40,t.lscale??0,!0),e.setUint32(48,t.rscale??0,!0),e.setUint32(52,t.link_marker??0,!0)',
   'e.setUint32(40,t.lscale??0,!0),e.setUint32(44,t.rscale??0,!0),e.setUint32(48,t.link_marker??0,!0)')
  vendor.write_text(bridge,encoding='utf8')
 for name in ['engine-data.json','scripts.json']:
  if not (WEB/name).exists():copy(old/name,WEB/name)
 import custom_cards
 engine_data=json.loads((WEB/'engine-data.json').read_text(encoding='utf8'))
 scripts=json.loads((WEB/'scripts.json').read_text(encoding='utf8'))
 scripts['rogue-rng.lua']=(ROOT/'runtime/script/rogue-rng.lua').read_text(encoding='utf8')
 # Randomized cards (random_cards.py): every one runs on this shared block library.
 scripts['randomizer.lua']=(ROOT/'data/randomizer/randomizer.lua').read_text(encoding='utf8')
 scripts['c24096228.lua']=(ROOT/'runtime/script/official/c24096228.lua').read_text(encoding='utf8')
 # 29389368 Nutrient Z: scales its 2000 check by the run's battle damage changes (SR_BATTLE_SCALE, passives.py).
 # 17078030 Wall of Revealing Light: picks large LP amounts in two steps (the core's number prompt holds 255 choices).
 # 5703682 Thousand Energy: its +1000 ends with the End Phase even if the destruction fails (Discord 2026-11-28).
 for card in (78637313,53119267,93599951,85562745,94585852,49511705,29389368,17078030,5703682):
  scripts[f'c{card}.lua']=(ROOT/f'runtime/script/official/c{card}.lua').read_text(encoding='utf8')
 if 'Duel.LoadScript("rogue-rng.lua")' not in scripts['utility.lua']:scripts['utility.lua']+='\nDuel.LoadScript("rogue-rng.lua")\n'
 # Negated Equip Spells still equip, as in EDOPro (user, 2026-11-29: a game-wide "never equips" rule was reverted). Local
 # builds made with it carried rogue-rules.lua and Silent Swordsman LV3's patched script; both are taken back out here.
 scripts.pop('rogue-rules.lua',None);scripts['utility.lua']=scripts['utility.lua'].replace('Duel.LoadScript("rogue-rules.lua")\n','')
 scripts['c1995985.lua']=(ROOT/'runtime/script/official/c1995985.lua').read_text(encoding='utf8')
 # scripts.json builds on its last version, so a card taken off the pre-errata list gets its official script back.
 pre_errata=json.loads((ROOT/'data/pre-errata.json').read_text(encoding='utf8'))['cards']
 for name,text in list(scripts.items()):
  official=ROOT/'runtime/script/official'/name
  if '(Pre-Errata)' in text[:200] and name[1:-4] not in pre_errata and official.is_file():scripts[name]=official.read_text(encoding='utf8')
 # Pre-errata versions run under the original passcode, so they must not name their own EDOPro variant ID.
 for card,row in pre_errata.items():
  text=(ROOT/'runtime/script'/row['script']).read_text(encoding='utf8')
  assert Path(row['script']).stem[1:] not in text,row['script']
  scripts[f'c{card}.lua']=text
 for card in custom_cards.CARDS:
  engine_data[str(card['id'])]=card['data']
  scripts[f'c{card["id"]}.lua']=(ROOT/f'runtime/script/custom/c{card["id"]}.lua').read_text(encoding='utf8')
 # Custom tokens (data/custom-tokens.json, Moth Token 2026-11-23) have engine data but no script and are not pool cards.
 for token in custom_cards.TOKENS:engine_data[str(token['id'])]=token['data']
 # Cards always treated as an archetype's card (data/card-archetype-rules.json): the engine reads the setcodes that
 # campaign_expansion.install gave the card (Dark Sage is a "Dark Magician" card, 2026-11-19).
 for cid in json.loads((ROOT/'data/card-archetype-rules.json').read_text(encoding='utf8'))['cards']:
  engine_data[cid]['setcodes']=list(game.BY_ID[int(cid)]['data']['setcodes'])
 (WEB/'engine-data.json').write_text(json.dumps(engine_data,ensure_ascii=False),encoding='utf8')
 (WEB/'scripts.json').write_text(json.dumps(scripts,ensure_ascii=False),encoding='utf8')
 # Card assets include all pool cards, every token and the menu's decorative cards.
 # Custom tokens a relic summons (Dandelion Token, 2026-11-24) have no summoning card, so data/tokens.json lacks them.
 known_ids={c['id'] for c in generations_cards}|generations.SKILLS.keys()
 ids=classic_ids|(illustrated_ids&known_ids)|set(generations.TOKENS)|{c['id'] for c in json.loads((ROOT/'data/tokens.json').read_text())}|{t['id'] for t in custom_cards.TOKENS}
 excluded_packs=set(json.loads((ROOT/'data/content-era.json').read_text(encoding='utf8')).get('excluded_pack_ids',[]))
 selected_music=set(json.loads((ROOT/'assets/music/soundtrack.json').read_text(encoding='utf8'))['tracks'])
 for cid in generations.DUELISTS:
  sprite=game.CHARACTERS[cid]['sprite']
  if not (ROOT/'assets'/sprite).is_file():raise FileNotFoundError(f'Missing Generations portrait: {sprite}')
 for source in (ROOT/'assets').rglob('*'):
  if not source.is_file():continue
  relative=source.relative_to(ROOT/'assets')
  if relative.parts[:2]==('generations','boosters'):continue
  if relative.parts[0]=='music' and (len(relative.parts)!=2 or source.suffix.lower()!='.m4a' or source.stem not in selected_music):continue
  if any(part.casefold()=='potential sound effects' for part in relative.parts):continue
  if source.name.startswith('gx'):continue
  if relative.parts[0]=='packs' and source.stem in excluded_packs:continue
  if relative.parts[0]=='cards' and int(source.stem) not in ids:continue
  dest=WEB/'assets'/relative;dest.parent.mkdir(parents=True,exist_ok=True)
  variant_icon=relative.parts[0]=='relics' and source.name.startswith('variant-')
  # Card sleeves only cover small face-down cards: shipped at half size, 307 px tall (user, 2026-11-20). The Rainbow
  # strip keeps its three-sleeve width. Sources in assets/sleeves stay full size for the generators.
  sleeve=relative.parts[0]=='sleeves'
  if dest.exists() and dest.stat().st_mtime>=source.stat().st_mtime:
   if not variant_icon and not sleeve:continue
   with Image.open(dest) as current:
    if max(current.size)<=512 and not sleeve or sleeve and current.size[1]<=SLEEVE_HEIGHT:continue
  if source.suffix.lower() in ('.jpg','.png'):
   with Image.open(source) as im:
    if sleeve:im=im.resize((round(im.width*SLEEVE_HEIGHT/im.height),SLEEVE_HEIGHT),Image.Resampling.LANCZOS) if im.height>SLEEVE_HEIGHT else im
    else:im.thumbnail((288,420) if relative.parts[0]=='cards' else (512,512) if variant_icon else (1280,900),Image.Resampling.LANCZOS)
    if source.suffix.lower()=='.jpg':im=im.convert('RGB')
    im.save(dest,quality=85,optimize=True)
  else:copy(source,dest)
 from generations_art import render as render_generations_art
 illustrated=[c for c in extension if c['id'] in ids]
 token_tiles=[c for c in illustrated if c['id'] in generations.TOKENS]
 render_generations_art(ROOT,WEB,token_tiles,generations.PACKS.values(),content.PACKS,generations.DUELISTS.values())
 for card in [*game.CARDS,*illustrated]:
  if card['data']['type']&0x80000:
   source=ROOT/'assets/cards'/f'{card["id"]}.jpg'
   if not source.exists():source=WEB/'assets/cards'/source.name
   dest=WEB/'assets/fields'/source.name;dest.parent.mkdir(exist_ok=True)
   if not dest.exists() or source.stat().st_mtime>dest.stat().st_mtime:
    with Image.open(source) as im:
     w,h=im.size;im.crop((w*.12,h*.22,w*.88,h*.62)).convert('RGB').save(dest,quality=88)
 for folder in ['textures','sound']:
  for p in (ROOT/'runtime'/folder).glob('*'):
   if p.is_file():copy(p,WEB/folder/p.name)
 missing=[cid for cid in ids if not (WEB/'assets/cards'/f'{cid}.jpg').exists()]
 if missing:raise RuntimeError('Missing offline card images: '+str(missing))
 # Enumerate only assets shipped by the shared Android/web packaging policy.
 from package_assets import unused_textures
 dropped=unused_textures(WEB)
 packaged=[relative for _,relative in web_files(WEB) if relative.as_posix() not in dropped]
 audio=[p.as_posix() for p in packaged if p.suffix.lower() in ('.wav','.mp3','.ogg','.m4a')]
 images=[p.as_posix() for p in packaged if p.suffix.lower() in ('.jpg','.png','.webp','.gif','.svg') and p.parts[:2]!=('assets','cards')]
 (WEB/'startup-assets.json').write_text(json.dumps(dict(audio=audio,images=images)),encoding='utf8')
 digest=hashlib.sha256(json.dumps(files,sort_keys=True).encode()).hexdigest()
 (WEB/'build.json').write_text(json.dumps(dict(version=(ROOT/'VERSION').read_text().strip(),built=time.strftime('%Y-%m-%d %H:%M'),campaignHash=digest,webEngine='ocgcore-wasm 0.1.2',androidEngine='ocgcore-wasm 0.1.2',cards=len(game.CARDS),tokens=len(ids)-len(game.CARDS))))
 servers_and_signature()
 print('Synchronized campaign,',len(ids),'card/token images and desktop UI assets.',flush=True)

def servers_and_signature():
 """The online servers come from one file, android/web/multiplayer-config.json (SELF-HOSTING.md, 2026-11-24): the page's
 content security policy is written from it, then tools/sign_build.mjs signs this build's ID for the official servers
 (an empty signature without the maintainer's key, which only the official servers refuse)."""
 import re
 from urllib.parse import urlsplit
 config=json.loads((WEB/'multiplayer-config.json').read_text(encoding='utf8'))
 origins=[]
 for key in ('signalingUrl','replaysUrl','statsUrl'):
  url=urlsplit(str(config.get(key) or ''))
  if url.scheme!='https' or not url.netloc:raise RuntimeError(f'multiplayer-config.json: {key} must be an https:// address')
  origins.append(f'https://{url.netloc}')
  if key=='signalingUrl':origins.append(f'wss://{url.netloc}')
 index=WEB/'index.html';html=index.read_text(encoding='utf8')
 updated,count=re.subn(r"(connect-src 'self' blob:)[^;\"]*?( https://api\.github\.com)",lambda m:m.group(1)+' '+' '.join(dict.fromkeys(origins))+m.group(2),html)
 if count!=1:raise RuntimeError('index.html: connect-src not found')
 if updated!=html:index.write_text(updated,encoding='utf8')
 node=ROOT/'runtime/ai/node.exe'
 subprocess.run([str(node) if node.exists() else 'node',str(ROOT/'tools/sign_build.mjs')],check=True,cwd=ROOT)

# Audio is stored uncompressed (as aapt would), so NativeAudio.java plays it straight from the APK through openFd instead
# of copying it out first (Android audio focus, 2026-11-30). Compression saved only ~6 MB on these already-compressed files.
AUDIO=('.wav','.mp3','.m4a','.ogg')
def stored_aligned(archive,name,source):
 """Writes an uncompressed entry whose data starts on a 4-byte boundary, using the alignment extra field apksigner and
 zipalign write (0xD935), so the archive passes zipalign -c 4 without being rewritten."""
 import struct
 data=source if isinstance(source,bytes) else Path(source).read_bytes()
 stamp=time.localtime(Path(source).stat().st_mtime if not isinstance(source,bytes) else time.time())[:6]
 info=zipfile.ZipInfo(name,date_time=max(stamp,(1980,1,1,0,0,0)));info.compress_type=zipfile.ZIP_STORED;info.external_attr=0o644<<16
 pad=(-(archive.fp.tell()+30+len(name.encode('utf8'))+6))%4
 info.extra=struct.pack('<HHH',0xD935,2+pad,4)+bytes(pad)
 archive.writestr(info,data)

def build():
 BUILD.mkdir(exist_ok=True)
 jdk=Path(os.environ['YGO_ANDROID_JDK']) if 'YGO_ANDROID_JDK' in os.environ else next((DEP/'jdk').glob('jdk-*'))
 bt=Path(os.environ.get('YGO_ANDROID_BUILD_TOOLS',DEP/'sdk/android-15'))
 platform=Path(os.environ.get('YGO_ANDROID_PLATFORM_JAR',DEP/'sdk/android-35/android.jar'))
 def run(args):subprocess.run([str(x) for x in args],check=True,cwd=A)
 def reset_build_dir(path):
  resolved=path.resolve();build_root=BUILD.resolve()
  if resolved==build_root or build_root not in resolved.parents:raise RuntimeError(f'Refusing to reset non-build directory: {resolved}')
  if resolved.exists():shutil.rmtree(resolved)
  resolved.mkdir(parents=True)
  return resolved
 classes=BUILD/'classes';classes.mkdir(exist_ok=True)
 run([jdk/'bin/javac.exe','-encoding','UTF-8','-source','8','-target','8','-classpath',platform,'-d',classes,*list((A/'src').rglob('*.java'))])
 run([jdk/'bin/jar.exe','cf',BUILD/'classes.jar','-C',classes,'.'])
 run([jdk/'bin/java.exe','-cp',bt/'lib/d8.jar','com.android.tools.r8.D8','--min-api','29','--lib',platform,'--output',BUILD,BUILD/'classes.jar'])
 code=int(time.time()//60);version=(ROOT/'VERSION').read_text().strip()
 # AAPT2 writes .flat resources into an output directory; passing a .zip file here crashes it.
 compiled_resources=reset_build_dir(BUILD/'compiled-resources')
 run([bt/'aapt2.exe','compile','--dir',A/'res','-o',compiled_resources])
 flat_resources=sorted(compiled_resources.glob('*.flat'))
 if not flat_resources:raise RuntimeError('AAPT2 did not produce any compiled resources')
 linked_resources=reset_build_dir(BUILD/'linked-resources')
 for folder in (A/'res').rglob('*'):
  if folder.is_dir():(linked_resources/'res'/folder.relative_to(A/'res')).mkdir(parents=True,exist_ok=True)
 run([bt/'aapt2.exe','link',*flat_resources,'-o',linked_resources,'--output-to-dir','--manifest',A/'AndroidManifest.xml','-I',platform,'--replace-version','--version-code',str(code),'--version-name',version])
 with zipfile.ZipFile(BUILD/'unsigned.apk','w',zipfile.ZIP_DEFLATED,compresslevel=6) as archive:
  for p in sorted(linked_resources.rglob('*')):
   if p.is_file():
    name=p.relative_to(linked_resources).as_posix()
    # Android 11+ rejects APKs whose resource table is compressed or not 4-byte aligned.
    compression=zipfile.ZIP_STORED if name=='resources.arsc' else zipfile.ZIP_DEFLATED
    archive.write(p,name,compress_type=compression)
  archive.write(BUILD/'classes.dex','classes.dex')
  # WebP images, only the card scripts/data a duel can reach, no unused textures (tools/package_assets.py).
  from package_assets import packaged_files
  for relative,source in packaged_files(WEB,list(web_files(WEB))):
   name='assets/web/'+relative.as_posix()
   if relative.suffix.lower() in AUDIO:stored_aligned(archive,name,source)
   elif isinstance(source,bytes):archive.writestr(name,source)
   else:archive.write(source,name)
 with zipfile.ZipFile(BUILD/'unsigned.apk') as archive:
  if archive.getinfo('resources.arsc').compress_type!=zipfile.ZIP_STORED:
   raise RuntimeError('Android resource table must be stored uncompressed in the APK')
 unsigned=BUILD/'unsigned.apk';aligned=BUILD/'aligned.apk';zipalign=bt/'zipalign.exe'
 # Don't rewrite a valid archive: this bundled zipalign can crash after truncating its output.
 checked=subprocess.run([str(zipalign),'-c','4',str(unsigned)],cwd=A,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
 if checked.returncode==0:shutil.copy2(unsigned,aligned)
 else:
  run([zipalign,'-f','4',unsigned,aligned])
  run([zipalign,'-c','4',aligned])
 key=Path(os.environ.get('YGO_ANDROID_KEYSTORE',A/'signing/private-experiment.jks'))
 key.parent.mkdir(parents=True,exist_ok=True)
 if not key.exists():run([jdk/'bin/keytool.exe','-genkeypair','-keystore',key,'-storepass','shadowrun-private','-keypass','shadowrun-private','-alias','shadowrun','-dname','CN=Shadow Run Private Experiment','-keyalg','RSA','-keysize','2048','-validity','10000'])
 release=ROOT/'releases';release.mkdir(exist_ok=True)
 apk=Path(os.environ.get('ANDROID_APK_OUTPUT',str(release/'YGO-Rogue-Android.apk'))).resolve()
 apk.parent.mkdir(parents=True,exist_ok=True)
 from android_delta import archive_base
 archive_base(apk)
 sign=[jdk/'bin/java.exe','-jar',bt/'lib/apksigner.jar']
 run(sign+['sign','--ks',key,'--ks-key-alias','shadowrun','--ks-pass','pass:shadowrun-private','--out',apk,aligned])
 run(sign+['verify','--verbose',apk])
 run([zipalign,'-c','4',apk])
 with zipfile.ZipFile(apk) as archive:
  if archive.getinfo('resources.arsc').compress_type!=zipfile.ZIP_STORED:
   raise RuntimeError('Signed APK resource table is compressed; refusing to publish an un-installable APK')
 (apk.parent/'build.json').write_text((WEB/'build.json').read_text())
 print('APK:',apk,'-',round(apk.stat().st_size/1024/1024,1),'MiB',flush=True)

if __name__=='__main__':
 sync()
 if '--sync-only' not in sys.argv:
  build()
  # Releases deploy changed Workers before the clients; say so while the build output is on screen.
  try:
   import check_worker_deploys;check_worker_deploys.main()
  except Exception as error:print('Worker deploy check skipped:',error)
