import test from 'node:test';import assert from 'node:assert/strict';import {gzipSync} from 'node:zlib';import worker,{validate,MAX_REPLAY_BYTES} from './worker.mjs';import {sendReplayBatch} from '../../android/web/replays.js';
const bytes=gzipSync(JSON.stringify({format:'ygo-replay',version:1,core:'ocgcore-wasm-0.1.2',build:'test',start:[[1],[1],8000,8000,5,123,[],[],'',5,null,null],responses:[],ended:false}));
function setup(){let calls=0,writes=0;const seen=new Set(),env={REPLAYS:{idFromName:n=>n,get:()=>({fetch:async request=>{const id=new URL(request.url).pathname.slice(1);if(!seen.has(id)){seen.add(id);writes++;}return Response.json({ok:true,id})}})}};return {request:async(url,args)=>{calls++;return worker.fetch(new Request(url,args),env)},counts:()=>({calls,writes})};}
test('100 replays use ten requests; retries retain content identities',async()=>{const h=setup();for(let i=0;i<10;i++){const result=await sendReplayBatch(Array.from({length:10},()=>({bytes})),h.request);assert(result.every(r=>r.ok));}assert.equal(h.counts().calls,10);assert.equal(h.counts().writes,1);});
test('invalid replay cannot block valid neighbours and returns actionable error',async()=>{const h=setup(),results=await sendReplayBatch([{bytes:new Uint8Array(21)},{bytes}],h.request);assert(!results[0].ok);assert(results[0].error);assert(results[1].ok);assert.equal(h.counts().writes,1);});
test('bad acknowledgement is never accepted',async()=>{const result=await sendReplayBatch([{bytes}],async()=>Response.json({results:[{ok:true,id:'wrong'}]}));assert(!result[0].ok);});
test('old server fallback preserves original single-replay route',async()=>{const h=setup();const result=await sendReplayBatch([{bytes}],async(url,args)=>url.endsWith('/batch')?new Response('',{status:404}):h.request(url,args));assert(result[0].ok);});
test('bundle size limits and per-replay size limits remain enforced',async()=>{const h=setup();assert.equal((await h.request('https://test/v1/replays/batch',{method:'POST',body:JSON.stringify({replays:Array(11).fill('')})})).status,400);assert.equal((await h.request('https://test/v1/replays/batch',{method:'POST',body:'x'.repeat(280001)})).status,400);await assert.rejects(validate(new Uint8Array(MAX_REPLAY_BYTES)),/100 kB/);});
test('Master Rules 1 through 5 and the legacy replay headers are accepted',async()=>{
 const prefix=[[1],[1],8000,8000,5,123,[],[],'',5,null];
 const make=start=>gzipSync(JSON.stringify({format:'ygo-replay',version:1,core:'ocgcore-wasm-0.1.2',build:'test',start,responses:[],ended:false}));
 assert.equal((await validate(make(prefix))).steps,0);
 for(const rules of [null,1,2,3,4,5])assert.equal((await validate(make([...prefix,rules]))).steps,0);
 for(const invalid of [0,6,3.5,'5',{}])await assert.rejects(validate(make([...prefix,invalid])),/Invalid duel rules/);
});
