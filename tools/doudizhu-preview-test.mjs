import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('../', import.meta.url));
const browserPath = [process.env.CHROME_PATH, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe'].filter(Boolean).find(existsSync);
if (!browserPath) throw new Error('Chrome/Edge not found');
const privateRoom = process.argv.includes('--private');
const saloon = !privateRoom;
const stranger = process.argv.includes('--stranger-props') ? 'stranger-props' : null;
const anySaloon = saloon;
const port = 8907, cdp = 9347;
const userDataDir = resolve(tmpdir(), `ddz-preview-${Date.now()}`);
const server = spawn(process.execPath, ['server.mjs'], {cwd:root,env:{...process.env,CASINO_PORT:String(port),CASINO_NO_OPEN:'1'},stdio:'ignore'});
let browser, ws;
const sleep = ms => new Promise(r=>setTimeout(r,ms));
async function poll(url) { for(let i=0;i<100;i++){try {const r=await fetch(url);if(r.ok)return await r.json();}catch{}await sleep(200);}throw new Error(`Timeout ${url}`); }
try {
  for(let i=0;i<100;i++){try{if((await fetch(`http://127.0.0.1:${port}/doudizhu-preview.html`)).ok)break;}catch{}await sleep(100);}
  browser = spawn(browserPath,['--headless=new',`--remote-debugging-port=${cdp}`,`--user-data-dir=${userDataDir}`,'--no-first-run','--no-default-browser-check','--disable-background-networking','--disable-component-update','--disk-cache-size=1','--enable-unsafe-swiftshader','--use-gl=angle','--window-size=1440,900','about:blank'],{stdio:'ignore'});
  const targets=await poll(`http://127.0.0.1:${cdp}/json`);
  ws=new WebSocket(targets.find(x=>x.type==='page').webSocketDebuggerUrl);
  await new Promise((r,j)=>{ws.addEventListener('open',r,{once:true});ws.addEventListener('error',j,{once:true});});
  let id=0;const pending=new Map();const errors=[];
  ws.addEventListener('message',e=>{const m=JSON.parse(e.data);if(m.id){const p=pending.get(m.id);if(p){pending.delete(m.id);m.error?p.reject(m.error):p.resolve(m.result);}}else if(m.method==='Runtime.exceptionThrown') errors.push(m.params.exceptionDetails);});
  const call=(method,params={})=>new Promise((resolve,reject)=>{const n=++id;pending.set(n,{resolve,reject});ws.send(JSON.stringify({id:n,method,params}));});
  const evaluate=async expression=>(await call('Runtime.evaluate',{expression,returnByValue:true})).result.value;
  await call('Runtime.enable');await call('Page.enable');
  await call('Page.navigate',{url:`http://127.0.0.1:${port}/doudizhu-preview.html${stranger ? '?scene='+stranger : saloon ? '?scene=saloon' : '?scene=private'}`});
  let ready=false;
  for(let i=0;i<180;i++){if(await evaluate('window.__doudizhuError'))throw new Error(await evaluate('window.__doudizhuError'));ready=await evaluate('window.__doudizhuReady === true');if(ready)break;await sleep(300);}
  if(!ready)throw new Error('Scene load timeout');
  console.log(JSON.stringify(await evaluate('({table:window.__doudizhuPreview.table,stools:window.__doudizhuPreview.stools,room:window.__doudizhuPreview.roomSize,stats:window.__doudizhuPreview.stats()})'),null,2));
  if (stranger) {
    const state = await evaluate('({id:window.__doudizhuPreview.sceneId,meshes:window.__doudizhuPreview.meshCount,gameplay:window.__doudizhuPreview.gameplayConnected,lighting:window.__doudizhuPreview.lighting()})');
    if(state.id!==stranger || state.meshes<1 || state.gameplay || !state.lighting.environment || !state.lighting.shadows) throw new Error('Stranger room invalid');
    console.log('Stranger room passed',JSON.stringify(state));
  } else {
  const layout = await evaluate('({table:window.__doudizhuPreview.table,stools:window.__doudizhuPreview.stools,furniture:window.__doudizhuPreview.furniture})');
  if (privateRoom) {
    if (layout.furniture.length !== 4 || layout.table.size.some(n=>!Number.isFinite(n))) throw new Error('New room furniture missing');
    const replacement = await evaluate('window.__doudizhuPreview.replacement');
    if(!replacement.active || replacement.removed.length!==13 || layout.furniture[0].name!=='replacement-table') throw new Error('Table replacement / lamp removal failed');
    if(Math.abs(layout.table.top-1.0371374493671077)>0.002) throw new Error('Replacement tabletop height changed');
    console.log('Replacement table / removed lamp and ashtray / tabletop height passed');
  } else {
    const sceneId = await evaluate('window.__doudizhuPreview.sceneId');
    if(sceneId !== 'saloon' || layout.stools.length !== 3 || layout.table.size.some(n=>!Number.isFinite(n) || n<=0)) throw new Error('Saloon table / seating anchors invalid');
    console.log('Saloon scene / original table and chair anchors passed');
    const lighting = await evaluate('window.__doudizhuPreview.lighting()');
    if(lighting.removed.length!==11 || lighting.remainingBuckets!==0 || lighting.tablewareRemaining===0 || !lighting.environment || !lighting.shadows || lighting.shadowUpdatesAutomatic) throw new Error(`Saloon lighting / bucket removal invalid: ${JSON.stringify(lighting)}`);
    console.log('Saloon bucket removal and lighting passed', JSON.stringify(lighting));
  }
  const checks = await evaluate('({hidden:window.__doudizhuPreview.hiddenProps,materials:window.__doudizhuPreview.materialChecks})');
  if(checks.hidden.length !== 0 || checks.materials.some(m=>(!privateRoom && !anySaloon && m.transparent) || m.transmission > 0)) throw new Error(`Material/cleanup failed: ${JSON.stringify(checks)}`);
  }
  const balanced = await evaluate('window.__doudizhuPreview.stats()');
  await evaluate("document.querySelector('#quality').value='low';document.querySelector('#quality').dispatchEvent(new Event('change'))");
  const low = await evaluate('window.__doudizhuPreview.stats()');
  if(low.width >= balanced.width) throw new Error('Low quality failed to reduce raster width');
  if(anySaloon && await evaluate('window.__doudizhuPreview.lighting().shadows')) throw new Error('Low quality should disable shadows');
  await evaluate("document.querySelector('#quality').value='balanced';document.querySelector('#quality').dispatchEvent(new Event('change'))");
  console.log('Quality checks passed', JSON.stringify({balanced,low}));
  await mkdir(resolve(root,'_shots'),{recursive:true});
  for(const view of (anySaloon ? ['seat','table','room','interior'] : ['seat','table','room'])){
    await evaluate(`window.__doudizhuPreview.setView('${view}')`);await sleep(500);
    const shot=await call('Page.captureScreenshot',{format:'png'});
    await writeFile(resolve(root,`_shots/doudizhu-${stranger ? stranger+'-' : saloon ? 'saloon-' : 'private-'}${view}.png`),Buffer.from(shot.data,'base64'));
  }
  {
    await call('Page.navigate',{url:`http://127.0.0.1:${port}/?game=holdem`});
    let originalReady=false;
    for(let i=0;i<160;i++) {
      originalReady=await evaluate('Boolean(document.querySelector("canvas") && document.querySelector(".poker-actions") && document.querySelector(".game-nav [data-game=holdem].is-on"))');
      if(originalReady)break;
      await sleep(300);
    }
    if(!originalReady)throw new Error('Original holdem entry regression failed');
    console.log('Original holdem entry regression passed');
  }
  if(errors.length)throw new Error(JSON.stringify(errors));
  console.log('PASS: model loaded, original table and stools found, three views captured, no JS exceptions.');
} finally {
  ws?.close();
  browser?.kill();
  server.kill();
  await sleep(200);
  await rm(userDataDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 150 }).catch(() => {});
}
