"""Build a registration overlay for the existing Generations WASM test, without modifying game data."""
import argparse, json, sqlite3, sys
from pathlib import Path
from collections import Counter
p=argparse.ArgumentParser(); p.add_argument('recovery',type=Path); p.add_argument('--root',type=Path,default=Path.cwd()); p.add_argument('--out',type=Path,default=Path('temp/generations/recovered-probe')); a=p.parse_args()
root=a.root.resolve(); recovery=a.recovery.resolve(); out=(root/a.out).resolve(); out.mkdir(parents=True,exist_ok=True)
sys.path.insert(0,str(root/'tools'))
from stage_edopro_catalog import web_row, needs_script
read=lambda p:json.loads(p.read_text(encoding='utf-8-sig'))
base=read(root/'android/web/engine-data.json'); ext=read(root/'android/web/generations-engine.json'); base.update(ext['engine_data']); scripts=read(root/'android/web/scripts.json'); scripts.update(ext['scripts'])
manifest=read(recovery/'import_manifest.json'); data=dict(ext['engine_data']); additions=dict(ext['scripts']); cards=[]; skipped=[]
with sqlite3.connect(recovery/'import.cdb') as db:
 for row in db.execute('SELECT id,alias,setcode,type,atk,def,level,race,attribute FROM datas'):
  key=str(row[0]); data.setdefault(key,base.get(key,web_row(row)))
for x in manifest:
 cid=x.get('engine_id'); sid=x.get('script_id'); name=x['name']; key=str(cid)
 if cid is None: skipped.append(dict(x,reason='no database mapping')); continue
 row=data.get(key,base.get(key)); script=f'c{sid}.lua'
 if not row: skipped.append(dict(x,reason='no engine data')); continue
 if script not in scripts and script not in additions and x.get('script'):
  path=recovery/Path(x['script'].replace('\\','/'))
  if path.is_file(): additions[script]=path.read_text(encoding='utf-8-sig')
 if needs_script(row['type']) and script not in scripts and script not in additions and f'c{cid}.lua' not in scripts:
  skipped.append(dict(x,reason='no script')); continue
 if x.get('source')=='cards-skills.cdb':
  skipped.append(dict(x,reason='requires dedicated Skill Card format test')); continue
 cards.append(dict(id=cid,name=name,data=row))
(out/'overlay.json').write_text(json.dumps(dict(cards=cards,engine_data=data,scripts=additions,constant_additions=ext.get('constant_additions',{})),ensure_ascii=False),encoding='utf-8')
(out/'skipped.json').write_text(json.dumps(skipped,indent=2),encoding='utf-8')
print('Registration candidates:',len(cards),'Skipped:',dict(Counter(x['reason'] for x in skipped)),flush=True)
print('Run from repository root: node tools/test_edopro_catalog.mjs --registration',out,flush=True)
