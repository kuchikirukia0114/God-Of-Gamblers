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
const port = 8908, cdp = 9348;
const userDataDir = resolve(tmpdir(), `uno-test-${Date.now()}`);
const server = spawn(process.execPath, ['server.mjs'], {cwd:root,env:{...process.env,CASINO_PORT:String(port),CASINO_NO_OPEN:'1'},stdio:'ignore'});
let browser, ws;
const sleep = ms => new Promise(r=>setTimeout(r,ms));
async function poll(url) { for(let i=0;i<100;i++){try {const r=await fetch(url);if(r.ok)return await r.json();}catch{}await sleep(200);}throw new Error(`Timeout ${url}`); }
try {
  for(let i=0;i<100;i++){try{if((await fetch(`http://127.0.0.1:${port}/uno.html`)).ok)break;}catch{}await sleep(100);}
  browser = spawn(browserPath,['--headless=new',`--remote-debugging-port=${cdp}`,`--user-data-dir=${userDataDir}`,'--no-first-run','--no-default-browser-check','--disable-background-networking','--disable-component-update','--disk-cache-size=1','--enable-unsafe-swiftshader','--use-gl=angle','--window-size=1440,900','about:blank'],{stdio:'ignore'});
  const targets=await poll(`http://127.0.0.1:${cdp}/json`);
  ws=new WebSocket(targets.find(x=>x.type==='page').webSocketDebuggerUrl);
  await new Promise((r,j)=>{ws.addEventListener('open',r,{once:true});ws.addEventListener('error',j,{once:true});});
  let id=0;const pending=new Map();const errors=[];
  ws.addEventListener('message',e=>{const m=JSON.parse(e.data);if(m.id){const p=pending.get(m.id);if(p){pending.delete(m.id);m.error?p.reject(m.error):p.resolve(m.result);}}else if(m.method==='Runtime.exceptionThrown') errors.push(m.params.exceptionDetails);});
  const call=(method,params={})=>new Promise((resolve,reject)=>{const n=++id;pending.set(n,{resolve,reject});ws.send(JSON.stringify({id:n,method,params}));});
  const evaluate=async expression=>(await call('Runtime.evaluate',{expression,returnByValue:true})).result.value;
  await call('Runtime.enable');await call('Page.enable');
  if (privateRoom) await call('Page.addScriptToEvaluateOnNewDocument',{source: `if(!localStorage.getItem('uno-room-test-seeded')){localStorage.setItem('Casino2d.uno.display',JSON.stringify({scene:'private'}));localStorage.setItem('uno-room-test-seeded','1');}`});
  await call('Page.navigate',{url:`http://127.0.0.1:${port}/uno.html`});
  let ready=false;
  for(let i=0;i<180;i++){const error=await evaluate('window.__unoError');if(error)throw new Error(error);ready=await evaluate('window.__unoReady===true');if(ready)break;await sleep(300);}
  if(!ready)throw new Error('UNO load timeout: '+JSON.stringify(errors)+' '+await evaluate('document.body.innerText.slice(-600)'));
  if(await evaluate('window.__unoRoom.sceneId')!==(privateRoom?'private':'stranger-props'))throw new Error('UNO scene preference not applied');
  if(!await evaluate('Boolean(window.__unoRoom?.gameplayConnected) && !("__doudizhuPreview" in window) && !("__doudizhuReady" in window)'))throw new Error('UNO room still depends on 斗地主 globals');
  async function settle(){for(let i=0;i<160;i++){if(await evaluate('!window.__uno.snapshot().busy && window.__uno.snapshot().turn===0'))return;await sleep(100);}throw new Error('UNO failed to settle');}
  await settle();
   if(await evaluate('document.querySelector("#status")===null && document.querySelector("#credit")===null && document.querySelector("#message")===null')){}else throw new Error('Status overlays remain');
   if(await evaluate('document.querySelector("#add-cards")===null && document.querySelector("#add-opponent-cards")===null && document.querySelector("#test-choose")===null && document.querySelector("[data-view=seat]").hidden')){}else throw new Error('Test/reset-view buttons were not removed');
   if(!await evaluate('document.querySelector("#temp-debug-bar, [id^=debug-]")===null && document.querySelector("#toolbar #mercy-toggle")===null'))throw new Error('Temporary debug buttons or top toolbar mode button remain');
   if(!await evaluate('["setMode","triggerBurst","openRoulettePreview","openSwapPreview","addCards","addOpponentCards"].every(key=>typeof window.__uno[key]==="function")'))throw new Error('UNO test actions missing');
   if(!await evaluate('document.querySelector("#pass").hidden'))throw new Error('PASS must be hidden before drawing');
   await evaluate('window.__uno.addCards(1)');
   await sleep(60);
   const pendingHand=await evaluate(`({moving:document.querySelector('#hand').getAnimations({subtree:true}).filter(a=>a.playState==='running').length})`);
   if(pendingHand.moving<2)throw new Error('Hand cards not dealt in burst');
   await settle();
   if(await evaluate('window.__uno.snapshot().hands[0]')!==12)throw new Error('Add cards failed');
   if(await evaluate('document.querySelectorAll("#hand .hand-card").length')!==12)throw new Error('Multi-card UI failed');
   if(await evaluate('typeof window.__uno.addOpponentCards==="function"')){}else throw new Error('Opponent add API missing');
   await evaluate('window.__uno.addOpponentCards(1)');await settle();
   const opponentAfter=await evaluate('window.__uno.snapshot().hands[1]');
   const rowsAfter=await evaluate('window.__uno.table().opponentRows[0]');
   if(opponentAfter!==12||rowsAfter<1)throw new Error('Opponent add cards failed');
   for(let n=0;n<6;n++){await evaluate('window.__uno.addOpponentCards(1)');await settle();}
   if(await evaluate('Math.max(...window.__uno.table().opponentRows)')<2)throw new Error('Opponent cards did not gain height');

   if((await evaluate('window.__uno.table().cards'))<27)throw new Error('Opponent/table cards missing');
   if(await evaluate('window.__uno.table().originalTable.cleared.length')!==0)throw new Error('Room props were cleared');
   if(await evaluate('window.__uno.table().seat')!=='left')throw new Error('Wrong seat');
   if(!await evaluate('window.__uno.table().discardPoses.every(p=>p.z>=.155 && p.z<=.285)'))throw new Error('Discard not closer to player');
   const discardBeforeDraw=await evaluate('JSON.stringify(window.__uno.table().discardPoses)');
   if(await evaluate('window.__uno.table().opponentHeight')<(privateRoom?.58:.65))throw new Error('Opponent cards not floating');
   if(await evaluate('Math.abs(window.__uno.table().deckPosition[2])')>0.01)throw new Error('Deck not centered');
   if(!await evaluate(`(()=>{const b=getComputedStyle(document.querySelector('.hand-card'));return b.backgroundColor==='rgba(0, 0, 0, 0)'&&b.borderTopWidth==='0px';})()`))throw new Error('UI hand has extra border/background');
   await evaluate('document.querySelector("#draw").click()');
   for(let i=0;i<100;i++){if(await evaluate('!window.__uno.snapshot().busy'))break;await sleep(40);}
   if(await evaluate('window.__uno.hand().animatedIds.length')!==1)throw new Error('Drawing replayed existing hand animations');
   if(await evaluate('window.__uno.table().animatedIds.length')!==0)throw new Error('Drawing moved static table cards');
   if(await evaluate('JSON.stringify(window.__uno.table().discardPoses)')!==discardBeforeDraw)throw new Error('Existing discard poses changed on draw');
   if(await evaluate('window.__uno.snapshot().hands[0]')!==13)throw new Error('Draw failed');
   await evaluate('document.querySelector("#restart").click()');await settle();
  const table = await evaluate('window.__uno.table()');
  if(!privateRoom && (table.originalTable?.node!=='11_Tables_low_TABLES_0' || table.tableTop!==0.45 || Math.abs(table.worldOrigin[0]+0.906)>0.001))throw new Error('UNO not using original coffee table');
  if(privateRoom && (table.originalTable?.node!=='replacement-table' || Math.abs(table.originalTable.center[1]-1.0371374493671077)>.002))throw new Error('UNO not on private tabletop');
  if(privateRoom && !await evaluate(`(()=>{const r=window.__unoRoom,c=r.unoLayout.center,p=r.camera.position;return p.x>c[0] && Math.abs(p.z-c[2])<.001 && Math.abs(p.y-c[1]-.44)<.001 && Math.abs(r.unoLayout.yaw-Math.PI/2)<.001;})()`))throw new Error('Private camera must sit centered opposite the left table edge at seated height');
  let legal=await evaluate('window.__uno.legal()');
  if(!legal.length){await evaluate('document.querySelector("#draw").click()');await settle();legal=await evaluate('window.__uno.legal()');}
  if(legal.length){
    const p=await evaluate(`window.__uno.project(${legal[0]})`);
    await call('Input.dispatchMouseEvent',{type:'mouseMoved',x:p.x,y:p.y});
    await call('Input.dispatchMouseEvent',{type:'mousePressed',x:p.x,y:p.y,button:'left',clickCount:1});
    await call('Input.dispatchMouseEvent',{type:'mouseReleased',x:p.x,y:p.y,button:'left',clickCount:1});
    await sleep(200);
    await evaluate('document.querySelector("#choose").open && document.querySelector("#colors button").click()');
  }
  await settle();
  const ring0=await evaluate('window.__uno.table().directionRing');
  if(!ring0||ring0.segments!==4||ring0.color!==await evaluate('window.__uno.snapshot().color'))throw new Error('Direction ring state mismatch');
  const frames=await evaluate('window.__uno.roomFrames()');
  await sleep(400);
  const ring1=await evaluate('window.__uno.table().directionRing');
  if(Math.abs(ring1.rotationY-ring0.rotationY)<.03)throw new Error('Direction ring did not rotate');
  await call('Input.dispatchMouseEvent',{type:'mousePressed',x:650,y:200,button:'left',clickCount:1});
  for(let i=1;i<=8;i++)await call('Input.dispatchMouseEvent',{type:'mouseMoved',x:650+i*10,y:200,button:'left',buttons:1});
  await call('Input.dispatchMouseEvent',{type:'mouseReleased',x:730,y:200,button:'left',clickCount:1});
  const turned=await evaluate('window.__uno.roomFrames()');
  if(turned<=frames)throw new Error('Head turning failed');
  await evaluate('document.querySelector("#restart").click();document.querySelector("#restart").click()');
  await settle();
  if((await evaluate('window.__uno.snapshot().hands[0]'))!==7)throw new Error('Restart failed');
  await evaluate('document.querySelector("[data-view=seat]").click()');
  await mkdir(resolve(root,'_shots'),{recursive:true});
  const beforeTheme=await evaluate('JSON.stringify(window.__uno.snapshot())');
  for(const theme of ['classic','modern']){
    await evaluate(`document.querySelector('#card-theme').value='${theme}';document.querySelector('#card-theme').dispatchEvent(new Event('change'))`);
    await settle();
    if(await evaluate('JSON.stringify(window.__uno.snapshot())')!==beforeTheme)throw new Error('Theme changed gameplay');
    if(await evaluate('window.__uno.table().theme')!==theme)throw new Error('Theme switch failed');
    const hoverPt=await evaluate(`(()=>{const b=document.querySelector('.hand-card.legal')||document.querySelector('.hand-card:not(:disabled)');if(!b)return null;const r=b.getBoundingClientRect();return {x:r.left+r.width/2,y:r.bottom-4};})()`);
    if(hoverPt){
      await call('Input.dispatchMouseEvent',{type:'mouseMoved',x:hoverPt.x,y:hoverPt.y});
      await sleep(220);
      const lifted=await evaluate(`(()=>{const b=document.querySelector('.hand-card:hover img');if(!b)return false;const m=getComputedStyle(b).transform;return m&&m!=='none';})()`);
      if(!lifted)throw new Error('Hover at original card bottom area failed to lift card');
    }
    const shot=await call('Page.captureScreenshot',{format:'png'});
    await writeFile(resolve(root,`_shots/uno-${privateRoom?"private-":""}${theme}.png`),Buffer.from(shot.data,'base64'));
  }
  const finalUnoState = await evaluate('window.__uno.snapshot()');
  await evaluate('document.querySelector("#settings-toggle").click()');
  if(!await evaluate(`!document.querySelector('.casino-settings-host').hidden && !document.querySelector('[data-settings-panel="general"]').hidden && Boolean(document.querySelector('[data-uno-scene]')) && !document.querySelector('[data-settings-section="uno"]')`))throw new Error('UNO full settings failed to open');
  if(!await evaluate(`Boolean(document.querySelector('[data-uno-scene] [data-uno-mode-toggle].jelly-btn.jelly-mercy')) && document.querySelector('[data-uno-mode-label]').textContent==='STANDARD'`))throw new Error('UNO settings mode jelly button missing');
  await evaluate(`document.querySelector('[data-uno-mode-toggle]').click()`);
  await sleep(100);
  if(!await evaluate(`window.__uno.snapshot().mode==='standard' && window.__uno.table().theme!=='nomercy' && !document.querySelector('[data-uno-mode-toggle]').classList.contains('is-off') && document.querySelector('[data-uno-mode-label]').textContent==='NO MERCY'`))throw new Error('UNO settings mode toggle must stay staged before Save');
  await evaluate(`document.querySelector('[data-general-save]').click()`);
  await settle();
  if(!await evaluate(`window.__uno.snapshot().mode==='nomercy' && window.__uno.table().theme==='nomercy' && !document.querySelector('[data-uno-mode-toggle]').classList.contains('is-off') && document.querySelector('[data-uno-mode-label]').textContent==='NO MERCY'`))throw new Error('UNO settings mode Save to No Mercy failed');
  await evaluate(`document.querySelector('[data-uno-mode-toggle]').click()`);
  await sleep(100);
  if(!await evaluate(`window.__uno.snapshot().mode==='nomercy' && document.querySelector('[data-uno-mode-toggle]').classList.contains('is-off') && document.querySelector('[data-uno-mode-label]').textContent==='STANDARD'`))throw new Error('UNO settings mode toggle back must stay staged before Save');
  await evaluate(`document.querySelector('[data-general-save]').click()`);
  await settle();
  if(!await evaluate(`window.__uno.snapshot().mode==='standard' && document.querySelector('[data-uno-mode-toggle]').classList.contains('is-off') && document.querySelector('[data-uno-mode-label]').textContent==='STANDARD'`))throw new Error('UNO settings mode Save back to Standard failed');
  await evaluate(`document.querySelector('[data-general-select="unoQuality"]').click()`);
  if(!await evaluate(`Boolean(document.querySelector('.cs-dropdown-portal .cs-dropdown-option'))`))throw new Error('UNO shared dropdown missing');
  await evaluate(`document.querySelector('[data-general-opt="high"]').click();const r=document.querySelector('[data-uno-exposure]');r.value='0.66';r.dispatchEvent(new Event('input',{bubbles:true}));`);
  await evaluate(`document.querySelector('[data-general-select="unoTheme"]').click();document.querySelector('[data-general-opt="classic"]').click()`);
  await settle();
  if(await evaluate('window.__uno.table().theme')!=='classic')throw new Error('UNO shared theme dropdown not applied');
  await evaluate(`document.querySelector('[data-general-select="unoTheme"]').click();document.querySelector('[data-general-opt="modern"]').click()`);
  await settle();
  const savedDisplay=await evaluate('JSON.parse(localStorage.getItem("Casino2d.uno.display"))');
  if(savedDisplay.quality!=='high'||Math.abs(savedDisplay.exposure-.66)>.02)throw new Error('UNO settings not saved');
  const settingsShot=await call('Page.captureScreenshot',{format:'png'});
  await writeFile(resolve(root,'_shots/uno-settings.png'),Buffer.from(settingsShot.data,'base64'));
  await call('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
  if(!await evaluate('document.querySelector(".casino-settings-host").hidden'))throw new Error('Settings Escape close failed');
  if(await evaluate('getComputedStyle(document.querySelector(".jelly-wallet-text")).filter')!=='none')throw new Error('Wallet text still uses blur filter');
  for(const game of ['blackjack','holdem','mahjong']) {
    await call('Page.navigate',{url:`http://127.0.0.1:${port}/?game=${game}`});
    let navReady=false;
    for(let i=0;i<150;i++) {
      navReady=await evaluate(`Boolean(document.querySelector('.game-nav__item[data-game="${game}"][aria-current="page"]') && document.querySelector('.game-nav__item[data-game="uno"]'))`);
      if(navReady)break;
      await sleep(200);
    }
    if(!navReady)throw new Error(`${game}: UNO navigation missing`);
    if(!await evaluate('Boolean(document.querySelector(\'[data-settings-panel="general"] [data-uno-scene]\')) && !document.querySelector(\'[data-settings-section="uno"]\')'))throw new Error(`${game}: UNO settings section missing`);
    const link=await evaluate(`(()=>{const a=document.querySelector('.game-nav__item[data-game="uno"]');const r=a.getBoundingClientRect();return {url:a.href,text:a.textContent,visible:r.width>0&&r.height>0&&r.left>=0&&r.right<=innerWidth};})()`);
    if(link.url!==`http://127.0.0.1:${port}/uno.html`||link.text!=='UNO'||!link.visible)throw new Error(`${game}: invalid UNO link ${JSON.stringify(link)}`);
    await call('Page.captureScreenshot',{format:'png'}).then(shot=>writeFile(resolve(root,`_shots/nav-${game}.png`),Buffer.from(shot.data,'base64')));
  }
  await evaluate('document.querySelector(\'.game-nav__item[data-game="uno"]\').click()');
  let returned=false;
  for(let i=0;i<180;i++){returned=await evaluate('location.pathname.endsWith("/uno.html") && window.__unoReady===true');if(returned)break;await sleep(300);}
  if(!returned)throw new Error('Navigation back to UNO failed');
  if(!await evaluate('document.querySelector("#quality").value==="high" && Number(document.querySelector("#exposure").value)===.66 && window.__uno.table().theme==="modern"'))throw new Error('UNO preferences not restored on return');
  await evaluate('document.querySelector("#settings-toggle").click();document.querySelector("[data-general-reset]").click()');
  await settle();
  if(!await evaluate('document.querySelector("#quality").value==="balanced" && Number(document.querySelector("#exposure").value)===.48 && JSON.parse(localStorage.getItem("Casino2d.uno.display")).exposure===.48 && JSON.parse(localStorage.getItem("Casino2d.uno.display")).mode==="standard"'))throw new Error('UNO reset defaults failed');
   console.log('PASS settings: general UNO scene, shared dropdowns, live theme, save, Escape, restore and defaults');
   await evaluate('document.querySelector("#settings-toggle").click();window.__uno.openRoulettePreview()');
   if(!await evaluate('document.querySelector("#choose").open && document.querySelector("#colors").classList.contains("is-roulette")'))throw new Error('Roulette preview API failed');
   await evaluate('document.querySelector("#choose").close();window.__uno.openSwapPreview()');
   if(!await evaluate('document.querySelector("#swap-dialog").open'))throw new Error('Swap preview API failed');
   await evaluate('document.querySelector("#swap-dialog").close();window.__uno.setMode("nomercy")');
   await settle();
   if(await evaluate('window.__uno.snapshot().mode')!=='nomercy')throw new Error('Debug mode switch failed');
   await evaluate('window.__uno.triggerBurst(1)');
   await settle();
   if(!await evaluate('window.__uno.snapshot().eliminated[1] && window.__uno.snapshot().hands[1]===0'))throw new Error('Debug burst API failed');
   await evaluate('window.__uno.setMode("standard")');
   await settle();
   if(!await evaluate('window.__uno.snapshot().mode==="standard" && window.__uno.snapshot().hands.every(n=>n===7) && document.querySelector("#pass").hidden'))throw new Error('Debug reset failed');
   console.log('PASS debug cleanup: no temporary buttons, preview APIs, No Mercy burst and standard restart');
   // Cue labels must use the current UNO roster, including HTML-sensitive names.
   await evaluate(`window.__unoRosterBackup=window.Casino2dSettings.store.get();window.Casino2dSettings.store.update(s=>{s.userProfile.name='测试玩家';for(const a of s.unoAgents){if(a.seat==='3')a.name='自定<&角色';}});window.__uno.triggerCue({type:'skip',seat:3})`);
   if(!await evaluate(`window.__uno.cues().text.includes('自定<&角色') && !window.__uno.cues().text.includes('德拉科')`))throw new Error('SKIP still uses a hardcoded name');
   await evaluate(`window.__uno.openSwapPreview()`);
   if(!await evaluate(`document.querySelector('.swap-btn[data-seat="3"]').textContent==='自定<&角色'`))throw new Error('Swap picker ignored configured name');
   await evaluate(`document.querySelector('#swap-dialog').close();window.__uno.triggerCue({type:'pass-all',alive:[0,2,3],direction:1})`);
   if(!await evaluate(`window.__uno.cues().text.includes('测试玩家') && window.__uno.cues().text.includes('自定<&角色')`))throw new Error('PASS ALL ignored configured names');
   await evaluate(`window.__uno.triggerCue({type:'stack',total:16})`);
   await sleep(2200);
   if(!await evaluate(`window.__uno.table().stackPenalty.total===16 && window.__uno.table().stackPenalty.visible && window.__uno.table().stackPenalty.space==='world' && !window.__uno.cues().active && !document.querySelector('#uno-cue-overlay').textContent.includes('STACK')`))throw new Error('Stack must persist in 3D, not HUD');
   if(!await evaluate(`(()=>{const t=window.__uno.table(),s=t.stackPenalty,p=t.discardPoses.at(-1);return s.anchor==='discard' && Math.abs(s.position[0]-p.x)<.0001 && Math.abs(s.position[2]-p.z)<.0001 && s.position[1]>p.y+.14 && s.scale[0]>.58;})()`))throw new Error('Stack must float above the discard top card and be enlarged');
   const stackShot=await call('Page.captureScreenshot',{format:'png'});
   await writeFile(resolve(root,`_shots/uno-stack-world-${privateRoom?'private':'stranger'}.png`),Buffer.from(stackShot.data,'base64'));
   await evaluate(`window.__uno.triggerCue({type:'settle-penalty',seat:3,total:16})`);
   if(!await evaluate(`!window.__uno.table().stackPenalty.visible && window.__uno.cues().text.includes('自定<&角色')`))throw new Error('Settlement did not clear world stack / use configured name');
   await evaluate(`window.Casino2dSettings.store.set(window.__unoRosterBackup);delete window.__unoRosterBackup;window.__uno.setMode('standard')`);
   await settle();
   if(!await evaluate(`window.__uno.table().stackPenalty.total===0 && !window.__uno.table().stackPenalty.visible`))throw new Error('Restart left stale stack');
   console.log('PASS cues: configured names, escaped text, persistent world-space stack, settlement and restart cleanup');
   // Verify ? help button, single-layer jelly frame modal, background-free × close button and card guide.
   await evaluate(`document.querySelector('#help-toggle').click()`);
   await sleep(250);
   if(!await evaluate(`(()=>{const dlg=document.querySelector('#help-dialog'),shell=dlg?.querySelector('.help-jelly-shell'),x=document.querySelector('#help-close'),cs=getComputedStyle(x),ss=getComputedStyle(shell);return Boolean(dlg?.open && !dlg.querySelector('.help-jelly-inner') && ss.boxShadow==='none' && dlg.querySelectorAll('.help-card-item').length===8 && cs.backgroundColor==='rgba(0, 0, 0, 0)' && cs.borderTopStyle==='none');})()`))throw new Error('Help modal or background-free close X failed');
   const helpShot=await call('Page.captureScreenshot',{format:'png'});
   await writeFile(resolve(root,`_shots/uno-help-modal-${privateRoom?'private':'stranger'}.png`),Buffer.from(helpShot.data,'base64'));
   await evaluate(`document.querySelector('#help-close').click()`);
   for(let i=0;i<30;i++){if(!await evaluate(`document.querySelector('#help-dialog').open`))break;await sleep(50);}
   if(await evaluate(`document.querySelector('#help-dialog').open`))throw new Error('Help modal close failed');
   // Exercise staging, cancel/reopen, saving and reloading in both directions.
  for (const target of [privateRoom ? 'stranger-props' : 'private', privateRoom ? 'private' : 'stranger-props']) {
    await evaluate(`document.querySelector('#settings-toggle').click()`);
    const current = await evaluate('window.__unoRoom.sceneId');
    await evaluate(`document.querySelector('[data-general-select="unoScene"]').click();document.querySelector('[data-general-opt="${target}"]').click()`);
    if (await evaluate('window.__unoRoom.sceneId') !== current || await evaluate(`JSON.parse(localStorage.getItem('Casino2d.uno.display')).scene`) !== current) throw new Error('Scene selection applied before Save');
    await call('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
    await evaluate(`document.querySelector('#settings-toggle').click()`);
    if (await evaluate(`document.querySelector('[data-general-select="unoScene"]').dataset.value`) !== current) throw new Error('Unsaved scene selection persisted');
    await evaluate(`document.querySelector('[data-general-select="unoScene"]').click();document.querySelector('[data-general-opt="${target}"]').click();document.querySelector('[data-general-save]').click()`);
    let switched = false;
    for(let i=0;i<180;i++){switched=await evaluate(`window.__unoReady===true && window.__unoRoom?.sceneId==='${target}'`);if(switched)break;await sleep(300);}
    if(!switched)throw new Error('Saved scene failed to reload: '+target);
    await settle();
  }
  console.log('PASS room selection: staged, discarded on close, saved, reloaded and switched both ways');
  if(errors.length)throw new Error(JSON.stringify(errors));
  console.log('PASS navigation: blackjack, holdem, mahjong UNO links, return to UNO and crisp wallet text');
  console.log('PASS UNO: UI hand input, single-card draw, retained props, left seat, idle stop, restart and head turning',JSON.stringify({frames,turned,state:finalUnoState}));
} finally {
  ws?.close();
  browser?.kill();
  server.kill();
  await sleep(200);
  await rm(userDataDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 150 }).catch(() => {});
}
