// Sync the shared Android/web build before running this smoke test from a clean checkout.
const {chromium}=require('./require-module.cjs').requireModule('playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const root=path.resolve(process.env.GENERATIONS_TEST_WEB_ROOT||path.resolve(__dirname,'../android/web'));
const mime={'.js':'text/javascript','.mjs':'text/javascript','.wasm':'application/wasm','.json':'application/json','.html':'text/html','.css':'text/css','.jpg':'image/jpeg','.png':'image/png','.webp':'image/webp','.woff2':'font/woff2'};
(async()=>{
  const browser=await chromium.launch({headless:true,channel:'chrome',args:['--mute-audio']});
  let page;
  const errors=[];
  try {
    page=await browser.newPage({viewport:{width:390,height:844},serviceWorkers:'block'});
    page.on('pageerror',error=>errors.push(error.message));
    // Run the packaged client against local files in a fresh browser origin.
    await page.route('**/*',async route=>{
      const url=new URL(route.request().url());
      if(url.hostname!=='game.test')return route.abort();
      const resource=path.resolve(root,'.'+decodeURIComponent(url.pathname==='/'?'/index.html':url.pathname));
      if(!resource.startsWith(root+path.sep))return route.abort();
      try {await fs.access(resource)} catch {return route.fulfill({status:404})}
      return route.fulfill({path:resource,contentType:mime[path.extname(resource)]||'application/octet-stream'});
    });
    await page.goto('http://game.test/',{waitUntil:'domcontentloaded'});
    await page.getByRole('button',{name:'Start sooner'}).click({timeout:35000});
    await page.getByRole('button',{name:'Not now',exact:true}).click();
    page.setDefaultTimeout(15000);
    const menu=page.locator('.menu-card',{has:page.getByRole('heading',{name:'New Run',exact:true})});
    await menu.waitFor();
    const version=(await fs.readFile(path.resolve(__dirname,'../VERSION'),'utf8')).trim();
    assert.equal(await page.locator('.title-version').textContent(),`v${version}`);
    if(await menu.getAttribute('data-distance')!=='0')await menu.click();
    await menu.click();
    await page.getByRole('button',{name:'Yes, start my run'}).click();
    await page.getByRole('heading',{name:'Choose a duelist'}).waitFor();
    const metadata=JSON.parse(await fs.readFile(path.join(root,'content.json'),'utf8'));
    const portraits=page.locator('.roster img[src^="assets/generations/duelist-"]');
    assert.equal(await portraits.count(),metadata.generationsDuelists.length);
    const sprites=await portraits.evaluateAll(async elements=>Promise.all(elements.map(async img=>{
      img.loading='eager';
      await img.decode();
      return [img.getAttribute('src'),img.naturalWidth,img.naturalHeight];
    })));
    assert.equal(new Set(sprites.map(([src])=>src)).size,metadata.generationsDuelists.length);
    assert.ok(sprites.every(([,width,height])=>width===512&&height===512));
    if(sprites.length){
      const opponent=metadata.generationsDuelists[0];
      await page.locator(`.roster [data-character="${opponent}"]`).click();
      assert.equal(await page.locator('.duelist-hero img').getAttribute('src'),sprites[0][0]);
    }
    if(await page.locator('.start-run').isDisabled()){
       await page.locator('.roster [data-character]:not(.locked)').first().click();
    }
    await page.locator('.start-run:not(:disabled)').click();
    await page.locator('[data-format="evolution"]').waitFor();
    if(metadata.runFormats.historical){
      for(const mode of ['historical','generation','legacy','world-championship','chaos','draft','endless','daily','weekly']){
        await page.locator(`[data-format="${mode}"]`).waitFor();
      }
      const setup=page.locator('#run-format-option');
      await page.locator('[data-format="historical"]').click();
      await setup.selectOption('1999');
      assert.equal(await setup.inputValue(),'1999');
      const snapshot=page.locator('#run-format-snapshot');
      if(metadata.runFormats.historical.snapshots?.length){
        assert.equal(await snapshot.isVisible(),false);
        await setup.selectOption('2005');
        const region=page.locator('#run-format-region');
        await region.selectOption('TCG');
        await snapshot.selectOption('goat-2005-04-01');
        assert.equal(await snapshot.inputValue(),'goat-2005-04-01');
        await setup.selectOption('2026');
        await region.selectOption('OCG');
        await snapshot.selectOption('ocg-2026-10-01');
        assert.equal(await snapshot.inputValue(),'ocg-2026-10-01');
      }
      await page.locator('[data-do="new-run-format-back"]').click();
      await page.locator('[data-format="generation"]').click();
      await setup.selectOption('5ds');
      assert.equal(await setup.inputValue(),'5ds');
      await page.locator('[data-do="new-run-format-back"]').click();
      await page.locator('[data-format="world-championship"]').click();
      assert.equal(await setup.inputValue(),'2026');
      assert.match(await setup.locator('option:checked').textContent(),/Official cutoff/);
      await page.locator('[data-do="new-run-format-back"]').click();
    }
    if(metadata.generationsCards?.some(card=>card.reference_tile)){
      const card=metadata.generationsCards.find(card=>card.reference_tile);
      const pack=metadata.generationsPacks.find(pack=>pack.catalog_pool && pack.bundled_cover);
      const scanned=metadata.generationsCards.find(card=>!card.reference_tile);
      assert.ok(pack);
      assert.ok(scanned);
      const tiles=await page.evaluate(async ({cardId,scanId,packId})=>{
        const {cardArtSrc,packArtSrc}=await import('/catalog-tiles.js');
        return Promise.all([cardArtSrc(cardId),cardArtSrc(scanId),packArtSrc(packId)].map(async url=>{
          const image=new Image();
          image.src=url;
          await image.decode();
          return [url,image.naturalWidth,image.naturalHeight];
        }));
      },{cardId:card.id,scanId:scanned.id,packId:pack.id});
      assert.match(tiles[0][0],/^data:image\/jpeg;/);
      assert.deepEqual(tiles[0].slice(1),[224,320]);
      assert.equal(tiles[1][0],`assets/cards/${scanned.id}.jpg`);
      assert.equal(tiles[2][0],`assets/packs/${pack.id}.jpg`);
      assert.ok(tiles.slice(1).every(([,width,height])=>width>100&&height>100));
    }
    const mode=process.env.GENERATIONS_TEST_FORMAT||'open-rules';
    const openRules=page.locator(`[data-format="${mode}"]`);
    const openRulesName=await openRules.locator('b').textContent();
    await openRules.click();
    if(mode==='speed-duel'){
      await page.locator('#run-format-option').selectOption('300201001');
      await page.getByRole('button',{name:'Choose save slot',exact:true}).click();
    }
    await page.locator('[data-do="new-slot"][data-slot="1"]').click();
    const reveal=page.locator('.pack-open-all');
    await reveal.click();
    await page.locator('.pack-next').click();
    const next=page.locator('.draft-next');
    await next.waitFor();
    if(await next.getAttribute('data-do')==='deck-fill'){
      await next.click();
      await page.locator('[data-do="deck-fill-confirm"]').click();
    }
    await page.locator('.draft-next[data-do="routes"]').click();
    if(mode==='open-rules')await page.getByText(openRulesName+' · MR5 · Duel 1 / 9', {exact:false}).first().waitFor();
    else await page.getByText(openRulesName,{exact:false}).first().waitFor();
    await page.locator('[data-do="start"][data-opponent]').first().click();
    const board=page.locator(mode==='open-rules'?'.mat.with-extra-zones':'.duel .mat');
    await board.waitFor();
    if(mode==='open-rules'){
      assert.equal(await board.locator('[title="Extra Monster Zone"]').count(),2);
      assert.equal(await board.locator('[title$="Pendulum Zone"]').count(),4);
      assert.deepEqual(await board.locator('[title="Extra Monster Zone"]').evaluateAll(els=>els.map(el=>[el.style.gridColumn,el.style.gridRow])),[['4','3'],['6','3']]);
    }else{
      assert.equal(await board.locator('[title="Extra Monster Zone"]').count(),0);
      assert.equal(await board.locator('.speed-skill').count(),mode==='speed-duel'?2:0);
    }
    assert.deepEqual(errors,[]);
    console.log('PASS browser New Run format picker, draft, route and field',mode);
  } catch(error) {
    const screen=await page?.locator('body').innerText({timeout:1000}).catch(()=>null);
    console.error({errors,screen:screen?.trim().slice(0,1000)});
    throw error;
  } finally {await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
