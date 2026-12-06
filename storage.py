"""Versioned JSON, atomic replacement, fsync and last-known-good backup."""
import hashlib, json, os, shutil, uuid
from pathlib import Path
ROOT=Path(__file__).parent/'saves'
def encoded(value): return json.dumps(value,sort_keys=True,separators=(',',':'),ensure_ascii=False).encode('utf8')
def read(path,default=None,validate=None):
 path=Path(path)
 for candidate in (path,path.with_suffix('.bak')):
  try:
   if candidate.stat().st_size>8_000_000: continue
   obj=json.loads(candidate.read_text(encoding='utf-8-sig'))
   if 'payload' in obj:
    if obj.get('schema')!=1 or hashlib.sha256(encoded(obj['payload'])).hexdigest()!=obj.get('sha256'): continue
    obj=obj['payload']
   if validate and not validate(obj): continue
   return obj
  except (OSError,ValueError,TypeError,KeyError): pass
 return default
def write(path,value):
 path=Path(path);path.parent.mkdir(parents=True,exist_ok=True)
 if path.parent==ROOT and path.name in ('run.json','run-2.json','run-3.json','collector.json'):
  register_collection(value)
 envelope={'schema':1,'sha256':hashlib.sha256(encoded(value)).hexdigest(),'payload':value}
 tmp=path.with_name(path.name+'.'+uuid.uuid4().hex+'.tmp')
 try:
  with tmp.open('wb') as f: f.write(encoded(envelope));f.flush();os.fsync(f.fileno())
  previous=read(path) if path.exists() else None
  if previous is not None:
   # Back up validated data, never replace a good backup with corrupt bytes.
   backup=path.with_suffix('.bak');bt=backup.with_suffix('.tmp')
   bt.write_bytes(encoded({'schema':1,'sha256':hashlib.sha256(encoded(previous)).hexdigest(),'payload':previous}));os.replace(bt,backup)
  os.replace(tmp,path)
 finally: tmp.unlink(missing_ok=True)
def profile():
 p=read(ROOT/'profile.json',{})
 if not isinstance(p,dict): p={}
 for k,v in {'unlocked':[0,1],'wins':0,'runs':0,'victories':0,'won_as':[],'max_gold':0,'max_bought':0,'max_artifacts':0,'decks_bought':0}.items():p.setdefault(k,v)
 import challenge_levels
 challenge_levels.sync_engine_unlock(p)
 if 'achievement_notices' in p:p['achievement_notices']=[n for n in p['achievement_notices'] if not str(n.get('id','')).startswith(('card:','pack:'))]
 return p
def record_run_start(run):
 p=profile()
 ident=str(run.get('started_at'))+':'+str(run.get('character'))
 if p.get('last_counted_run')!=ident:
  history=p.get('run_history',[])
  p['runs']=max(int(p.get('runs',0)),len(history),int(p.get('wins',0)))+1
  p['last_counted_run']=ident
  write(ROOT/'profile.json',p)

# Character settings (itch.io request, user 2026-11-18): per character, saved card marks ({card id: 1 or -1}) that every
# new run of that character starts with, and whether marks set during a run are saved back here (keepRunMarks).
def character_settings(raw):
 out={}
 if not isinstance(raw,dict):return out
 for key,row in list(raw.items())[:200]:
  try:index=int(key)
  except (TypeError,ValueError):continue
  if not isinstance(row,dict) or not 0<=index<1000:continue
  marks={}
  for cid,mark in list((row.get('marks') if isinstance(row.get('marks'),dict) else {}).items())[:5000]:
   try:cid=int(cid);mark=int(mark)
   except (TypeError,ValueError):continue
   if 0<cid<2**31 and mark in (-1,1):marks[str(cid)]=mark
  entry={'marks':marks,'keepRunMarks':bool(row.get('keepRunMarks',False))}
  # Favourite packs per character (magna98, user 2026-11-21).
  packs=list(dict.fromkeys(k for k in (row.get('packs') if isinstance(row.get('packs'),list) else []) if isinstance(k,str) and 0<len(k)<=64))[:300]
  if packs:entry['packs']=packs
  if marks or entry['keepRunMarks'] or packs:out[str(index)]=entry
 return out
# Rebound keyboard hotkeys (Settings > Hotkeys, user 2026-11-24): {action id: [key, key]}, only the actions the player
# changed. android/web/hotkeys.js owns the action list and drops unknown ids and reserved keys itself; this keeps the
# shape and the size bounded. '' is an empty slot.
def hotkeys_setting(raw):
 import re
 out={}
 if not isinstance(raw,dict):return out
 for action,keys in list(raw.items())[:64]:
  if not isinstance(action,str) or not re.fullmatch(r'[a-z0-9.-]{1,32}',action) or not isinstance(keys,list):continue
  row=[k if isinstance(k,str) and (k=='' or re.fullmatch(r'[^\s\x00-\x1f\x7f]{1,24}',k)) else '' for k in keys[:2]]
  out[action]=row+['']*(2-len(row))
 return out
def saved_marks(character):
 return dict(settings().get('characterSettings',{}).get(str(character),{}).get('marks') or {})
# Auto-Placement is on until the player turns it off (user, 2026-11-23): saved settings carry autoPlacement=False for
# everyone who never touched it, so only autoPlacementSet (written by the toggle) makes the saved value count.
# Split Deck Editor is on until the player turns it off (user, 2026-11-25): it only splits an editor showing 10 or
# more cards per row (card-search.js DECK_SPLIT_MIN), so small screens are unchanged. Same rule as Auto-Placement:
# only deckSplitSet (written by the toggle) makes a saved deckSplit=False count.
# notchSpace (Discord 2026-11-29, Hambone): on keeps the screen's safe-area insets (phone notches) free; off uses the whole screen.
def settings():
 p=read(ROOT/'settings.json',{})
 if not isinstance(p,dict):p={}
 def volume(key,default):
  try:return max(0,min(100,int(p.get(key,default))))
  except (ValueError,TypeError):return default
 def bounded(key,default,minimum,maximum):
  try:return max(minimum,min(maximum,int(p.get(key,default))))
  except (ValueError,TypeError):return default
 resolution=p.get('resolution','1280x880')
 if resolution not in ['1024x768','1280x720','1280x880','1600x900','1920x1080']:resolution='1280x880'
 compatibility=p.get('compatibilityMode')
 return dict(pauseWhenHidden=bool(p.get('pauseWhenHidden',True)),performanceMode=bool(p.get('performanceMode',False)),fasterAnimations=bool(p.get('fasterAnimations',False)),skipPackAnimations=bool(p.get('skipPackAnimations',False)),autoPickSingle=bool(p.get('autoPickSingle',True)),spinEffects=bool(p.get('spinEffects',True)),orientation=p.get('orientation') if p.get('orientation') in ('portrait','landscape') else 'auto',autoPlacement=bool(p.get('autoPlacement',False)) if p.get('autoPlacementSet') else True,autoPlacementSet=bool(p.get('autoPlacementSet',False)),explainActions=bool(p.get('explainActions',True)),deckStacks=p.get('deckStacks') if isinstance(p.get('deckStacks'),bool) else None,reduceMotion=bool(p.get('reduceMotion',False)),japaneseNames=bool(p.get('japaneseNames',False)),duelMusic=(lambda v:v if isinstance(v,str) and 0<len(v)<=40 and all(c.isalnum() or c=='-' for c in v) else '')(p.get('duelMusic')),characterMusic=(lambda v:{str(k):t for k,t in list(v.items())[:200] if str(k).isdigit() and isinstance(t,str) and 0<len(t)<=40 and all(c.isalnum() or c=='-' for c in t)} if isinstance(v,dict) else {})(p.get('characterMusic')),opponentMusic=(lambda v:{str(k)[:60]:t for k,t in list(v.items())[:300] if isinstance(t,str) and 0<len(t)<=40 and all(c.isalnum() or c=='-' for c in t)} if isinstance(v,dict) else {})(p.get('opponentMusic')),deckTraitCounts=bool(p.get('deckTraitCounts',False)),deckSplit=bool(p.get('deckSplit',False)) if p.get('deckSplitSet') else True,deckSplitSet=bool(p.get('deckSplitSet',False)),deckColumns=bounded('deckColumns',0,0,20),duelTheme=p.get('duelTheme') if p.get('duelTheme') in ('duel-disk','shadow-realm','clean-tournament','millennium-stone','kaiba-hologram','pixel-art') else '',textSize=bounded('textSize',100,50,150),uiScale=(lambda v:v if v>=50 else 0)(bounded('uiScale',0,0,200)),fpsCap=bounded('fpsCap',120,30,120),simpleBackgrounds=bool(p.get('simpleBackgrounds',False)),notchSpace=bool(p.get('notchSpace',True)),compatibilityMode=None if compatibility is None else bool(compatibility),resolution=resolution,fullscreen=bool(p.get('fullscreen',False)),master=volume('master',100),unmuteMaster=volume('unmuteMaster',100),music=volume('music',40),sound=volume('sound',30),voice=volume('voice',volume('sound',30)),menu=volume('menu',volume('sound',30)),effectsOff=[k for k in (p.get('effectsOff') if isinstance(p.get('effectsOff'),list) else []) if isinstance(k,str)][:32],favoritePacks=list(dict.fromkeys(k for k in (p.get('favoritePacks') if isinstance(p.get('favoritePacks'),list) else []) if isinstance(k,str) and len(k)<=64))[:300],manualResponseWindow=bounded('manualResponseWindow',200,0,2000),cpuDelay=bounded('cpuDelay',0,0,1000),sleeve=sleeve_setting(p.get('sleeve')),sleeveUnlockedFirst=bool(p.get('sleeveUnlockedFirst',False)),characterSettings=character_settings(p.get('characterSettings')),hotkeys=hotkeys_setting(p.get('hotkeys')))


def sleeve_setting(value):
 """A duelist sleeve (character index), a card sleeve id (data/card-sleeves.json) or -1 for the normal back."""
 import re
 if isinstance(value,bool):return -1
 if isinstance(value,int):return value if 0<=value<=999 else -1
 if isinstance(value,str) and re.fullmatch(r'[a-z0-9-]{1,64}',value):return int(value) if value.isdigit() else value
 return -1


def migrate_previous_install():
 """Keep progress when the installer creates a newer versioned folder on D:."""
 app=Path(__file__).parent
 if not app.name.startswith('Shadow Run Playable ') or any((ROOT/n).exists() for n in ('run.json','profile.json','settings.json')):return
 candidates=[]
 for other in app.parent.glob('Shadow Run Playable *'):
  if other==app or not other.is_dir():continue
  try:version=tuple(map(int,(other/'VERSION').read_text().strip().split('.')))
  except (OSError,ValueError):continue
  if (other/'saves/profile.json').exists():candidates.append((version,other/'saves'))
 if not candidates:return
 source=max(candidates,key=lambda row:row[0])[1]
 ROOT.mkdir(exist_ok=True)
 for name in ('run.json','run.bak','run-2.json','run-2.bak','run-3.json','run-3.bak','run-slots.json','run-slots.bak','profile.json','profile.bak','settings.json','settings.bak'):
  candidate=source/name
  if candidate.exists() and read(candidate) is not None and not (ROOT/name).exists():shutil.copy2(candidate,ROOT/name)

migrate_previous_install()


def reset_progress():
 """Called only after the settings screen's two explicit confirmations."""
 fresh={'unlocked':[0,1],'wins':0,'runs':0,'victories':0,'won_as':[],'max_gold':0,'max_bought':0,'max_artifacts':0}
 # Replace both current state and recovery backup so recovery cannot restore it.
 for name,value in [('profile.json',fresh),('registered-cards.json',{'cards':[]}),('run.json',None),('run-2.json',None),('run-3.json',None),('run-slots.json',{'active':1})]:
  write(ROOT/name,value)
  write((ROOT/name).with_suffix('.bak'),value)


def run_path(slot=None):
 slot=active_slot() if slot is None else slot
 if type(slot) is not int or slot not in (1,2,3):raise ValueError('Choose save slot 1, 2 or 3.')
 # Keep the existing save in slot 1 without moving or rewriting it.
 return ROOT/('run.json' if slot==1 else f'run-{slot}.json')

def active_slot():
 value=read(ROOT/'run-slots.json',{})
 slot=value.get('active',1) if isinstance(value,dict) else 1
 return slot if type(slot) is int and slot in (1,2,3) else 1

def select_slot(slot):
 run_path(slot)
 write(ROOT/'run-slots.json',{'active':slot})

def clear_run(slot=None):
 # Replace both copies so recovery can never resurrect a lost run.
 path=run_path(slot)
 write(path,None)
 write(path.with_suffix('.bak'),None)

def run_slots():
 slots=[]
 for slot in (1,2,3):
  run=read(run_path(slot))
  if isinstance(run,dict) and run.get('stage')=='gameover':archive_run(run);clear_run(slot);run=None
  occupied=run_path(slot).exists() or run_path(slot).with_suffix('.bak').exists()
  summary={k:run.get(k) for k in ('character','round','loop','stage','lp','challenge_level','easy','last_played_at','cheated')} if isinstance(run,dict) else None
  if summary and run.get('format'):
   summary.update(format=run['format']['id'],parameters=run['format'].get('parameters',{}))
  slots.append(dict(slot=slot,run=summary,occupied=occupied and run is not None))
 return slots


# Tag save slots (user, 2026-11-29): the host picks one of 3 slots when starting a Tag run, like solo runs. A slot holds
# the whole shared run as TagCampaign.checkpoint() gives it: both players' pools, decks, relics, the team's coins and LP,
# the shop and any duel in progress. Hosting "Resume" loads it into a new room, and whoever joins plays seat 2.
def tag_slot_path(slot):
 if type(slot) is not int or slot not in (1,2,3):raise ValueError('Choose save slot 1, 2 or 3.')
 return ROOT/f'tag-run-{slot}.json'

def tag_run_over(data):
 # A lost run (gameover) or a played final duel cannot continue. A won run ('complete') can still loop.
 return not isinstance(data,dict) or data.get('phase')=='gameover' or (data.get('finale') or {}).get('status')=='finished'

def clear_tag_slot(slot):
 path=tag_slot_path(slot)
 write(path,None);write(path.with_suffix('.bak'),None)

def tag_slot_data(slot):
 data=read(tag_slot_path(slot))
 return None if tag_run_over(data) else data

def tag_slots():
 slots=[]
 for slot in (1,2,3):
  data=read(tag_slot_path(slot))
  if data is not None and tag_run_over(data):clear_tag_slot(slot);data=None
  players=data.get('players') if isinstance(data,dict) else None
  summary=None
  if isinstance(players,list) and len(players)==2:
   shared=data.get('shared') or {}
   summary=dict(characters=[p.get('character') for p in players],round=shared.get('round',players[0].get('round',0)),loop=shared.get('loop',0),lp=shared.get('lp',players[0].get('lp')),challenge_level=players[0].get('challenge_level',0),easy=bool(players[0].get('easy')),phase=data.get('phase'),last_played_at=data.get('saved_at'))
  slots.append(dict(slot=slot,run=summary))
 return slots


def archive_run(run):
 """Compact terminal summary, saved before a lost slot is cleared. Upsert per loop."""
 # Randomized cards (ids 191,000,000-200,999,999) live only in their run save, so history keeps real cards only (Nov 17).
 if not isinstance(run,dict) or run.get('stage') not in ('complete','gameover'):return
 # Beating Angry Grandpa hands the run back (secret_challenge.return_after_win); it is not a finished run (Discord, 2026-11-24).
 if returned_secret(run):return
 stable=run.get('history_id') or hashlib.sha256(encoded([run.get('started_at'),run.get('character'),run.get('_save_slot'),run.get('packs',[])])).hexdigest()[:24]
 run['history_id']=stable;key=stable+':'+str(run.get('loop',0))
 row={k:run.get(k) for k in ('character','challenge_level','round','loop','lp','gold','started_at','finished_at','stats','loss','artifacts','encore_won','unlocks_earned','content_unlocks_earned')}
 row.update(id=key,cursed_artifacts=run.get('cursed_artifacts'),secret_challenge=run.get('secret_challenge'),deck=[cid for cid in (run['pool'][i] for i in run.get('selected',[]) if 0<=i<len(run.get('pool',[]))) if not 191_000_000<=cid<201_000_000],mode=run.get('history_mode','solo'),partner=run.get('history_partner'),result='complete' if run.get('round',0)>=9 or run.get('stage')=='complete' else 'lost',timeline=[x for x in run.get('timeline',[]) if x.get('loop',1)==run.get('loop',0)+1])
 if run.get('format'):row['format']=run['format']
 if run.get('easy'):row['easy']=True
 p=profile();rows=p.setdefault('run_history',[])
 old=next((i for i,x in enumerate(rows) if x.get('id')==key),None)
 if old is not None:
  if rows[old]==row:return
  rows[old]=row
 else:rows.append(row)
 write(ROOT/'profile.json',p)

def returned_secret(row):
 """A won shopkeeper's secret duel: a copy of a run in progress, not a run of its own."""
 return row.get('secret_challenge')=='relicless' and (row.get('stage')=='complete' or row.get('result')=='complete')

def run_history():
 # Recover summaries from any terminal legacy saves still present on this device.
 for slot in (1,2,3):
  run=read(run_path(slot))
  if isinstance(run,dict) and run.get('stage') in ('complete','gameover'):archive_run(run)
 p=profile();rows=p.get('run_history',[])
 # Rows saved by a won secret duel before Nov 24 showed it as a completed LVL -1 run with the copied run's duels.
 if any(isinstance(row,dict) and returned_secret(row) for row in rows):p['run_history']=rows=[row for row in rows if not (isinstance(row,dict) and returned_secret(row))];write(ROOT/'profile.json',p)
 return sorted(rows,key=lambda row:row.get('finished_at') or row.get('started_at') or 0,reverse=True)


def merge_room_profile(incoming, current=None):
 """A Tag/Draft room hands back the profile it snapshotted when the room was made, plus that room's progress. A resumed
 old room must not roll newer progress back: unlocks, clears and counters only ever grow, and anything the room's copy
 lacks is kept (Badaaron, Discord 2026-11-26: Final Message and Challenge Levels had to be unlocked again)."""
 current=profile() if current is None else current
 if not isinstance(incoming,dict):return current
 merged=dict(incoming)
 for key,value in current.items():merged.setdefault(key,value)
 levels=dict(current.get('character_levels') or {})
 for key,value in (incoming.get('character_levels') or {}).items():
  try:levels[key]=max(int(levels.get(key,-1)),int(value))
  except (TypeError,ValueError):pass
 if levels:merged['character_levels']=levels
 for key in ('unlocked','won_as','sleeves_earned','achievements','loadouts_unlocked'):
  a,b=incoming.get(key),current.get(key)
  if isinstance(a,list) and isinstance(b,list):merged[key]=a+[x for x in b if x not in a]
 for key in ('gallery_unlocked','relicless_unlocked','cpu_viewer_unlocked','shadow_betting_unlocked','variants_unlocked','unlock_all'):
  if current.get(key):merged[key]=current[key]
 for key in ('wins','runs','victories'):
  if isinstance(current.get(key),(int,float)) and isinstance(incoming.get(key),(int,float)):merged[key]=max(current[key],incoming[key])
 rows=incoming.get('run_history');old=current.get('run_history')
 if isinstance(rows,list) and isinstance(old,list):
  ids={r.get('id') for r in rows if isinstance(r,dict) and r.get('id')}
  merged['run_history']=rows+[r for r in old if isinstance(r,dict) and r.get('id') and r['id'] not in ids]
 return merged

def merge_desktop_profile(raw, metrics=()):
 """Validate a desktop profile and merge monotonically; never import save slots."""
 if not isinstance(raw,str) or len(raw.encode('utf8'))>8_000_000:
  raise ValueError('Choose a profile.json file smaller than 8 MB.')
 try: incoming=json.loads(raw.lstrip('\ufeff'))
 except (ValueError,TypeError):raise ValueError('This is not a valid JSON profile.')
 if isinstance(incoming,dict) and 'payload' in incoming:
  if incoming.get('schema')!=1 or hashlib.sha256(encoded(incoming['payload'])).hexdigest()!=incoming.get('sha256'):
   raise ValueError('The profile checksum is invalid. Try profile.bak instead.')
  incoming=incoming['payload']
 if not isinstance(incoming,dict) or not {'unlocked','wins','runs','won_as','run_history'} & incoming.keys():
  raise ValueError('Choose profile.json from the desktop saves folder, not a run save.')
 current=profile(); merged=json.loads(json.dumps(current))
 for key in ('unlocked','won_as'):
  values=incoming.get(key,[])
  if not isinstance(values,list) or any(type(x)!=int or x<0 or x>1000 for x in values):raise ValueError('Invalid character unlock data.')
  merged[key]=sorted(set(current.get(key,[]))|set(values))
 keys=set(metrics)|{'best_payout','best_hit','wins','runs','victories','max_gold','max_bought','max_artifacts','decks_bought','packs_variety','relic_variety','singles_bought'}
 for key in keys:
  if key.startswith('won_as:') or key not in incoming:continue
  value=incoming[key]
  if type(value) not in (int,bool) or not 0<=value<=10**12:raise ValueError('Invalid achievement progress.')
  merged[key]=max(current.get(key,0),value)
 for key in ('gallery_unlocked','relicless_unlocked','cpu_viewer_unlocked','shadow_betting_unlocked','unlock_all'):
  if key in incoming:
   if type(incoming[key])!=bool:raise ValueError('Invalid unlock flag.')
   merged[key]=bool(current.get(key)) or incoming[key]
 levels=incoming.get('character_levels',{})
 if not isinstance(levels,dict):raise ValueError('Invalid difficulty unlocks.')
 for key,value in levels.items():
  if not key.isdigit() or type(value)!=int or not -1<=value<=6:raise ValueError('Invalid difficulty unlocks.')
  merged.setdefault('character_levels',{})[key]=max(current.get('character_levels',{}).get(key,-1),value)
 rows=incoming.get('run_history',[])
 if not isinstance(rows,list) or len(rows)>10000:raise ValueError('Invalid run history.')
 def identity(row):return row.get('id') or hashlib.sha256(encoded(row)).hexdigest()
 history=merged.setdefault('run_history',[]);seen={identity(row) for row in history};added=0
 for row in rows:
  if not isinstance(row,dict) or type(row.get('character'))!=int or row.get('result') not in ('complete','lost'):raise ValueError('Invalid run history entry.')
  if 'id' in row and not isinstance(row['id'],str):raise ValueError('Invalid run history ID.')
  for key in ('finished_at','started_at','round','loop','lp','gold','challenge_level'):
   if row.get(key) is not None and (type(row[key]) not in (int,float) or not -1<=row[key]<=10**12):raise ValueError('Invalid run history value.')
  for key in ('artifacts','timeline'):
   if key in row and not isinstance(row[key],list):raise ValueError('Invalid run history details.')
  if any(not isinstance(x,dict) or type(x.get('lp_after_healing')) not in (int,float) for x in row.get('timeline',[])):raise ValueError('Invalid run timeline.')
  if row.get('loss') is not None and not isinstance(row['loss'],dict):raise ValueError('Invalid loss details.')
  if identity(row) not in seen:history.append(row);seen.add(identity(row));added+=1
 # All validation completes before any write; storage.write keeps the old profile as .bak.
 write(ROOT/'profile.json',merged)
 return dict(historyAdded=added,unlocksAdded=len(set(merged['unlocked'])-set(current.get('unlocked',[]))))


_registration_migrated=None
_collection_aliases={int(k):v for k,v in json.loads((Path(__file__).parent/'data/card-aliases.json').read_text(encoding='utf8')).items()}
def register_collection(value):
 """Register owned cards only, never shop offers, opponents, or preview decks."""
 # Easy runs unlock nothing, so their cards stay out of the collection too (easy_mode.py).
 if not isinstance(value,dict) or value.get('easy'):return
 from generations import CUSTOM_CARDS, SKILLS
 def owned(x):return type(x)==int and (0<x<191000000 or x in CUSTOM_CARDS or x in SKILLS)
 ids=set()
 def collect(row):
  if not isinstance(row,dict):return
  for key in ('pool','guaranteed'):
   # Randomized cards (191000000+, random_cards.py) last for their run only and never join the collection.
   ids.update(x for x in row.get(key,[]) if owned(x))
  edition=row.get('format') or {}
  skill=(edition.get('parameters') or {}).get('skill')
  if edition.get('id')=='speed-duel' and type(skill)==int and skill in SKILLS:ids.add(skill)
  for key in ('deck','draftDeck','defeatedDeck'):
   deck=row.get(key)
   if isinstance(deck,dict):
    for zone in ('main','side','extra'):
     ids.update(x for x in deck.get(zone,[]) if owned(x))
 collect(value)
 for row in value.get('duelists',[]):collect(row)
 ids.update(_collection_aliases.get(x,x) for x in list(ids))
 if not ids:return
 path=ROOT/'registered-cards.json';old=read(path,{});known=set(old.get('cards',[]))
 if not ids<=known:write(path,{'cards':sorted(known|ids)})

def registered_cards():
 global _registration_migrated
 if _registration_migrated!=ROOT:
  register_collection({'pool':read(ROOT/'registered-cards.json',{}).get('cards',[])})
  for name in ('run.json','run-2.json','run-3.json','collector.json'):
   register_collection(read(ROOT/name))
  _registration_migrated=ROOT
 return read(ROOT/'registered-cards.json',{}).get('cards',[])
