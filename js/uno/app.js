import {createGame,playable,play,draw,pass,aiStep,resolveRoulette,COLORS} from './rules.mjs';
import {createUnoRoom} from './room.js';
import {createUnoDebugActions} from './debug-actions.mjs';
import {createUnoTable} from './table3d.js';
import {createHandUI} from './hand-ui.js';
import {getBalance} from '../core/wallet.js';
import {readGameSave,writeGameSave} from '../core/game-save.js';
import {createSettingsModal} from '../settings/settings-modal.js';
import {getUnoPreferences,saveUnoPreferences} from './preferences.js';
import {createUnoAudio} from './audio.js';
import {createUnoCues,CUE_ACTION_DELAY_MS} from './cues.js';
import {getUnoSeatName,getUnoSeatAvatar,getUnoSeatFallbackAvatar,getUnoSeatAgent,escapeCueText} from './players.js';
import {formatUnoInfo,formatUnoLog,setUnoInfoReader} from './info-blocks.js';
import {beginTableRound,bindPublicTableSpeech} from '../core/table-log.mjs';
import {createGameChat} from '../ui/panel.js';
import {mountRoomSeatPreview} from '../ui/seat-preview.js';
import {createModelChat,publishModelMessages} from '../core/model-turn.js';
import {applyUnoAction,requestUnoChat,requestUnoMove} from './model-actions.js';
const $=s=>document.querySelector(s);
const SOUND_ON_D='M11 5L6 9H2v6h4l5 4V5zm4.5 3.5a5 5 0 010 7l1.4 1.4a7 7 0 000-9.8l-1.4 1.4zm2.8-2.8a9 9 0 010 12.6l1.4 1.4a11 11 0 000-15.4l-1.4 1.4z';
const SOUND_OFF_D='M11 5L6 9H2v6h4l5 4V5zm9.7 3.7l-1.4-1.4L16.5 10l-2.8-2.7-1.4 1.4 2.8 2.8-2.8 2.8 1.4 1.4 2.8-2.7 2.8 2.7 1.4-1.4-2.8-2.8 2.8-2.8z';
const RAINBOW_PALETTE=['#ff524f','#ff9429','#ffd426','#5ce346','#29e0b9','#44c4ff','#8278ff','#d268ff','#ff65b3'];
let gameMode=getUnoPreferences().mode,state=createGame(Math.random,{mode:gameMode}),prevHandLengths=[7,7,7,7],prevDiscardTopId=state.discard.at(-1)?.id??null,calloutTimers=[],lastWinner=null,winClosing=false,timer=null,chooseTimer=0,chooseShrinkTimer=0,chooseAppearTimer=0,chooseClosing=false,swapTimer=0,swapShrinkTimer=0,swapClosing=false,pendingCard=null,pendingSwapCard=null,room=null,table=null,hand=null,busy=true,epoch=0,muted=false;
const savedRound=readGameSave('uno','round');
const savedState=savedRound?.state;
const validCard=(card)=>Number.isInteger(card?.id)&&typeof card.value==='string'&&(card.color==null||COLORS.includes(card.color));
const validCards=(cards)=>Array.isArray(cards)&&cards.every(validCard);
const resumed= savedState?.mode===gameMode && validCards(savedState.pile) && validCards(savedState.discard)
 && Array.isArray(savedState.hands) && savedState.hands.length===4 && savedState.hands.every(validCards)
 && Number.isInteger(savedState.turn) && savedState.turn>=0 && savedState.turn<4
 && [-1,1].includes(savedState.direction) && COLORS.includes(savedState.color)
 && (savedState.winner===null || [0,1,2,3].includes(savedState.winner))
 && Array.isArray(savedState.eliminated) && savedState.eliminated.length===4;
if(resumed){
 state={...savedState,rng:Math.random,burstQueue:[],cueQueue:[],tableLog:Array.isArray(savedState.tableLog)?savedState.tableLog:[]};
 pendingCard=state.turn===0&&state.hands[0].some(c=>c.id===savedRound.pendingCard)?savedRound.pendingCard:null;
 pendingSwapCard=state.turn===0&&state.hands[0].some(c=>c.id===savedRound.pendingSwapCard)?savedRound.pendingSwapCard:null;
}
let roundNumber=0;
function saveUnoRound(){
 if(!roundNumber)return;
 const {rng,burstQueue,cueQueue,...data}=state;
 writeGameSave('uno','round',{state:data,number:roundNumber,pendingCard,pendingSwapCard});
}
bindPublicTableSpeech('uno', () => table ? state : null);
let saveQueued=false;
window.addEventListener('casino2d-table-info-changed',()=>{
 if(!roundNumber||saveQueued)return;
 saveQueued=true;
 queueMicrotask(()=>{saveQueued=false;saveUnoRound();});
});
setUnoInfoReader((kind, { agentId, preview = false } = {}) => {
  if (!table || (!agentId && !preview)) return;
  const viewer = preview && kind === 'log' ? 0 : [1, 2, 3].find((seat) => getUnoSeatAgent(seat)?.id === agentId);
  if (viewer === undefined) return;
  return formatUnoInfo(kind, state, viewer, [0, 1, 2, 3].map(getUnoSeatName));
});
let modelRequest=null;

async function runUnoNpc(token){
 const seat=state.turn, roundState=state;
 const current=()=>epoch===token&&state===roundState&&state.turn===seat&&seat!==0&&state.winner===null;
 if(!current()||modelRequest||busy)return;
 const controller=new AbortController();
 modelRequest=controller;
 busy=true;controls();
 let reply=null;
 try{
  reply=await requestUnoMove(roundState,seat,[0,1,2,3].map(getUnoSeatName),current,controller.signal);
 }catch(error){
  console.warn('[uno] 无法请求模型动作：',error.message);
 }finally{
  if(modelRequest===controller)modelRequest=null;
 }
 if(!current())return;
 if(reply&&applyUnoAction(roundState,seat,reply.action)){
  showModelChat(roundState,reply);
 }else{
  aiStep(roundState);
 }
 await update();
}

const unoAudio=createUnoAudio({getMuted:()=>muted});
function showModelChat(roundState,reply){
 for(const {seat,text} of publishModelMessages(roundState,reply)){
  chatPanel.say({name:getUnoSeatName(seat),avatar:getUnoSeatAvatar(seat),text});
 }
}
const modelChat=createModelChat({
 request:(text,isCurrent,signal)=>table && requestUnoChat(state,[0,1,2,3].map(getUnoSeatName),text,isCurrent,signal),
 publish:(reply)=>showModelChat(state,reply),
});
const chatPanel=createGameChat(document.body,'uno',{play:()=>unoAudio.playBubbleSingle()},modelChat.ask);
const unoCues=createUnoCues({audio:unoAudio,setStackPenalty:total=>table?.setStackPenalty(total)});
function activeTheme(){return gameMode==='nomercy'?'nomercy':getUnoPreferences().theme;}
function syncWallet(){
 const el=$('#wallet-val');
 if(!el)return;
 const num=Number(getBalance('self'));
 el.textContent=String(Number.isFinite(num)?Math.max(0,Math.round(num)):2000);
}
syncWallet();
window.addEventListener('casino2d-wallet-changed',syncWallet);
function bindJellyPress(btn,role='default',{upSound=true}={}){
 if(!btn)return;
 let pressTimer=0,bounceTimer=0;
 btn.addEventListener('pointerdown',e=>{
  if(e.button!==0||btn.disabled)return;
  clearTimeout(pressTimer);
  clearTimeout(bounceTimer);
  btn.classList.remove('is-bouncing');
  btn.classList.add('is-pressed');
  unoAudio.buttonDown(role,1,role==='sound');
  const release=()=>{
   window.removeEventListener('pointerup',release);
   window.removeEventListener('pointercancel',release);
   pressTimer=setTimeout(()=>{
    btn.classList.remove('is-pressed');
    btn.classList.add('is-bouncing');
    if(upSound)unoAudio.buttonUp(role,1,role==='sound');
    bounceTimer=setTimeout(()=>btn.classList.remove('is-bouncing'),260);
   },95);
  };
  window.addEventListener('pointerup',release,{once:true});
  window.addEventListener('pointercancel',release,{once:true});
 });
}
bindJellyPress($('#draw'),'draw');
bindJellyPress($('#pass'),'pass');
bindJellyPress($('#restart'),'restart');
bindJellyPress($('#sound-toggle'),'sound');
bindJellyPress($('#settings-toggle'),'settings');
bindJellyPress($('#help-toggle'),'help',{upSound:false});
bindJellyPress($('#next-round'),'next-round');
document.querySelectorAll('#swap-opponents .swap-btn').forEach(btn=>bindJellyPress(btn,`swap-${btn.dataset.seat||'1'}`,{upSound:false}));

function stopUnoCallout(){
 calloutTimers.forEach(clearTimeout);
 calloutTimers=[];
 const root=$('#uno-callout');
 if(!root)return;
 root.classList.remove('is-entering','is-holding','is-leaving');
 root.setAttribute('aria-hidden','true');
}
function playUnoCallout(seat=1){
 const root=$('#uno-callout'),img=$('#uno-callout-img');
 if(!root||!img)return;
 stopUnoCallout();
 unoAudio.playUnoCalloutVoice();
 root.dataset.seat=String(seat);
 delete img.dataset.fallbackApplied;
 img.src=getUnoSeatAvatar(seat);
 root.setAttribute('aria-hidden','false');
 void root.offsetWidth;
 root.classList.add('is-entering');
 calloutTimers.push(setTimeout(()=>{
  root.classList.remove('is-entering');
  root.classList.add('is-holding');
 },330));
 calloutTimers.push(setTimeout(()=>{
  root.classList.remove('is-holding');
  void root.offsetWidth;
  root.classList.add('is-leaving');
 },1260));
 calloutTimers.push(setTimeout(()=>{
  root.classList.remove('is-leaving');
  root.setAttribute('aria-hidden','true');
 },1460));
}
$('#sound-toggle').onclick=()=>{
 muted=!muted;
 const btn=$('#sound-toggle');
 btn.classList.toggle('jelly-green',!muted);
 btn.classList.toggle('jelly-red',muted);
 btn.title=muted?'开启音效':'关闭音效';
 btn.setAttribute('aria-label',btn.title);
 btn.setAttribute('aria-pressed',String(muted));
 $('#sound-icon-path').setAttribute('d',muted?SOUND_OFF_D:SOUND_ON_D);
};
/* 角色头像被删除或路径写错时，退回该座位的默认立绘，不显示破图 */
$('#uno-callout-img')?.addEventListener('error',e=>{
 const img=e.currentTarget;
 if(img.dataset.fallbackApplied)return;
 img.dataset.fallbackApplied='1';
 img.src=getUnoSeatFallbackAvatar(Number($('#uno-callout')?.dataset.seat)||1);
});
const displayBridge=document.createElement('div');
displayBridge.hidden=true;
displayBridge.innerHTML='<select id="card-theme"><option value="classic">经典矢量</option><option value="modern">现代 PNG</option></select><select id="quality"><option value="low">流畅</option><option value="balanced">均衡</option><option value="high">清晰</option></select><input id="exposure" type="range" min="0.25" max="1" step="0.01">';
document.body.append(displayBridge);
const settings = createSettingsModal({trigger:$('#settings-toggle'),triggerSound:false});
$('#settings-toggle').addEventListener('click',()=>{
 settings.switchTo('general');
 if(!settings.element.hidden)settings.element.querySelector('[data-uno-scene]').scrollIntoView({block:'nearest'});
});
const loadedScene=getUnoPreferences().scene;
function syncDisplayPreferences(){
 const value=getUnoPreferences();
 if(value.scene!==loadedScene){location.reload();return;}
 $('#quality').value=value.quality;
 $('#quality').dispatchEvent(new Event('change'));
 $('#exposure').value=String(value.exposure);
 $('#exposure').dispatchEvent(new Event('input'));
 $('#card-theme').value=value.theme;
 if(table&&!busy){
  if(value.mode!==gameMode){busy=true;controls();startNewGame(value.mode);return;}
  if(table.diagnostics().theme!==activeTheme())applyTheme();
 }
}
 window.addEventListener('casino2d-settings-changed',()=>{syncSwapOpponentButtons();lastWinner=null;renderWinBanner(state.winner);table?.refreshPortraits?.();});
window.addEventListener('casino2d-uno-display-changed',syncDisplayPreferences);
syncDisplayPreferences();
function resetChooseAnim(){
 clearTimeout(chooseTimer);
 clearTimeout(chooseShrinkTimer);
 clearTimeout(chooseAppearTimer);
 chooseClosing=false;
 const colorsEl=$('#colors'),titleEl=$('#choose-title');
 delete colorsEl.dataset.dye;
 colorsEl.classList.remove('is-shrinking','is-appearing');
 titleEl?.classList.remove('is-dropping','is-exiting');
 colorsEl.querySelectorAll('.jelly-cube').forEach(el=>el.classList.remove('is-clicked','is-pressed'));
}
function openChooseModal(roulette=false){
 resetChooseAnim();
 const colorsEl=$('#colors'),titleEl=$('#choose-title');
 colorsEl.classList.toggle('is-roulette',roulette);
 if(titleEl)titleEl.hidden=!roulette;
 if(!$('#choose').open)$('#choose').showModal();
 void colorsEl.offsetWidth;
 if(roulette&&titleEl)titleEl.classList.add('is-dropping');
 colorsEl.classList.add('is-appearing');
 unoAudio.playChooseOpen(roulette);
 chooseAppearTimer=setTimeout(()=>colorsEl.classList.remove('is-appearing'),380);
}
function resetSwapAnim(){
 clearTimeout(swapTimer);
 clearTimeout(swapShrinkTimer);
 swapClosing=false;
 const grid=$('#swap-opponents'),titleEl=$('#swap-title');
 grid?.classList.remove('is-appearing','is-shrinking');
 titleEl?.classList.remove('is-dropping','is-exiting');
 grid?.querySelectorAll('.swap-btn').forEach(btn=>btn.classList.remove('is-clicked','is-picked','is-pressed'));
}
function syncSwapOpponentButtons(){
 const grid=$('#swap-opponents');
 if(!grid)return [];
 const elim=state.eliminated??[false,false,false,false];
 const aliveOpponents=[];
 grid.querySelectorAll('.swap-btn').forEach(btn=>{
  const seat=Number(btn.dataset.seat);
   const isOut=Boolean(elim[seat]);
   const label=btn.querySelector('.jelly-label');
   if(label)label.textContent=getUnoSeatName(seat);
   else btn.textContent=getUnoSeatName(seat);
   btn.hidden=isOut;
  btn.disabled=isOut;
  if(!isOut)aliveOpponents.push(seat);
 });
 return aliveOpponents;
}
function openSwapModal(){
 resetSwapAnim();
 syncSwapOpponentButtons();
 const dlg=$('#swap-dialog'),grid=$('#swap-opponents'),titleEl=$('#swap-title');
 if(!dlg.open)dlg.showModal();
 void grid.offsetWidth;
 titleEl.classList.add('is-dropping');
 grid.classList.add('is-appearing');
 unoAudio.playSwapOpen();
}
function playSwapCloseAnim(btn,done){
 swapClosing=true;
 const grid=$('#swap-opponents'),titleEl=$('#swap-title');
 titleEl.classList.remove('is-dropping');
 grid.classList.remove('is-appearing');
 btn.classList.add('is-clicked','is-picked');
 unoAudio.playSwapPick(Number(btn.dataset.seat)||1);
 swapShrinkTimer=setTimeout(()=>{
  titleEl.classList.add('is-exiting');
  grid.classList.add('is-shrinking');
 },240);
 swapTimer=setTimeout(()=>{
  if($('#swap-dialog').open)$('#swap-dialog').close();
  resetSwapAnim();
  done?.();
 },470);
}
function renderWinBanner(winner){
 const turnEl=$('#turn'),wordsEl=$('#turn-words');
 if(!turnEl||!wordsEl)return;
 if(winner===null){
  turnEl.hidden=true;
  turnEl.classList.remove('is-closing');
  winClosing=false;
  lastWinner=null;
  return;
 }
 const text=`${getUnoSeatName(winner)} WIN!`;
  if(lastWinner!==winner||!wordsEl.children.length){
   lastWinner=winner;
   turnEl.classList.remove('is-closing');
   wordsEl.classList.toggle('is-long',text.replace(/\s+/g,'').length>=6);
   let colorIdx=0;
   wordsEl.innerHTML=[...text].map(ch=>{
    if(ch===' ')return '<span class="win-space"> </span>';
    const color=RAINBOW_PALETTE[colorIdx%RAINBOW_PALETTE.length];
    const delay=colorIdx*55;
    colorIdx++;
    return `<span class="win-char" style="color:${color};animation-delay:${delay}ms">${escapeCueText(ch)}</span>`;
   }).join('');
   unoAudio.playWinBanner(winner);
  }
 turnEl.hidden=false;
}
function controls(){
 const win=state.winner!==null;
 renderWinBanner(state.winner);
 $('#draw').disabled=busy||state.turn!==0||win||state.drawn!==null||state.awaitingRoulette||state.pendingPenalty>0;
 $('#card-theme').disabled=busy||state.turn!==0||win;
 $('#restart').disabled=busy;
 $('#pass').hidden=busy||state.turn!==0||state.drawn===null||win;
}
async function update(initial=false,removedId=null,removedPoint=null){
 const token=epoch;clearTimeout(timer);busy=true;controls();
 saveUnoRound();
 const pendingCues=state.cueQueue?.splice(0,state.cueQueue.length)??[];
 const nonKoCues=pendingCues.filter(c=>c.type!=='knockout');
 const primaryCue=!initial&&nonKoCues.length?unoCues.flushQueue(nonKoCues):null;
 const isSwapOrPass=primaryCue&&(primaryCue.type==='swap'||primaryCue.type==='pass-all');
 const isSlowPenaltyDraw=primaryCue&&(primaryCue.type==='settle-penalty'||primaryCue.type==='roulette');
 const actionDelayMs=primaryCue&&(isSwapOrPass||isSlowPenaltyDraw)?CUE_ACTION_DELAY_MS:0;
 const pendingBursts=state.burstQueue?.splice(0,state.burstQueue.length)??[];
 for(const evt of pendingBursts){
  unoAudio.playBurstOverload();
  unoCues.playCue({type:'knockout',seat:evt.seat,count:evt.cards?.length||25});
  if(evt.seat===0)await hand.explode(evt.cards);
  else await table.explodeSeat(evt.seat,evt.cards);
  if(token!==epoch)return;
 }
 const legal=state.turn===0&&state.winner===null?state.hands[0].filter(c=>playable(state,c)).map(c=>c.id):[];
 document.querySelectorAll('.hand-card').forEach(b=>b.disabled=true);
 const curTopId=state.discard.at(-1)?.id??null;
 const discardChanged=!initial&&curTopId!==prevDiscardTopId;
 prevDiscardTopId=curTopId;
 if(discardChanged&&!primaryCue)unoAudio.playCardThrow(state.color);
 let playerGainedCards=false;
 if(initial){
  prevHandLengths=state.hands.map(h=>h.length);
  await hand.sync([]);
 }else{
  const curLengths=state.hands.map(h=>h.length);
  playerGainedCards=curLengths[0]>prevHandLengths[0];
  for(let p=0;p<4;p++){
   if(curLengths[p]===1&&prevHandLengths[p]>1){
    playUnoCallout(p);
    break;
   }
  }
  prevHandLengths=curLengths;
 }
 if(discardChanged&&playerGainedCards&&!isSwapOrPass){
  await table.sync(state,{initial,playedPoint:removedPoint,playedId:removedId,bulkSwap:isSwapOrPass,slowDraw:isSlowPenaltyDraw,actionDelayMs});
  if(token!==epoch)return;
  await hand.sync(state.hands[0],{initial,legal,origin:table.projectDeck(),simultaneous:isSwapOrPass,slowDraw:isSlowPenaltyDraw,actionDelayMs});
 }else{
  await Promise.all([
   table.sync(state,{initial,playedPoint:removedPoint,playedId:removedId,bulkSwap:isSwapOrPass,slowDraw:isSlowPenaltyDraw,actionDelayMs}),
   hand.sync(state.hands[0],{initial,legal,origin:table.projectDeck(),simultaneous:isSwapOrPass,slowDraw:isSlowPenaltyDraw,actionDelayMs})
  ]);
 }
 if(token!==epoch)return;
 if(initial){
  void table.dropPortraits?.();
 }

 busy=false;controls();
 const prefMode=getUnoPreferences().mode;
 if(prefMode!==gameMode){busy=true;controls();await startNewGame(prefMode);return;}
 if(table.diagnostics().theme!==activeTheme())await applyTheme();
 if(state.turn===0&&state.winner===null&&state.awaitingRoulette){
  openChooseModal(true);
  return;
 }
 if(initial&&state.turn===0&&state.winner===null){
  if(pendingSwapCard!=null){openSwapModal();return;}
  if(pendingCard!=null){openChooseModal(false);return;}
 }
 if(state.turn!==0&&state.winner===null)timer=setTimeout(()=>{void runUnoNpc(token);},650);
}
function select(id){
 if(busy||state.turn!==0||state.awaitingRoulette)return;
 const card=state.hands[0].find(c=>c.id===id);
 if(!playable(state,card))return;
 if(state.mode==='nomercy'&&card.value==='7'&&state.hands[0].length>1){
  const aliveOpponents=[1,2,3].filter(p=>!state.eliminated?.[p]);
  if(aliveOpponents.length===1){
   const point=hand.remove(id);
   if(play(state,id,null,aliveOpponents[0]))update(false,id,point);
   return;
  }
  if(aliveOpponents.length>1){
   pendingSwapCard=id;
   saveUnoRound();
   openSwapModal();
   return;
  }
 }
 if(!card.color&&card.value!=='wild-roulette'){
  pendingCard=id;
  saveUnoRound();
  openChooseModal(false);
  return;
 }
 const point=hand.remove(id);
 if(play(state,id))update(false,id,point);
}
function makeCubeSvg(color){
 return `<svg viewBox="0 0 108 118" aria-hidden="true">
  <defs>
   <filter id="cb-${color}" x="-20%" y="-20%" width="140%" height="145%">
    <feDropShadow dx="0" dy="7" stdDeviation="4.5" flood-color="#000000" flood-opacity="0.46"/>
   </filter>
   <!-- 圆角正方体统一外轮廓遮罩：消除粗描边溢出，让三面阴影与转角100%精准对齐 -->
   <mask id="cm-${color}">
    <path d="M 50 11 L 96 41 L 94 68 L 54 104 L 14 72 L 12 45 Z" fill="#ffffff" stroke="#ffffff" stroke-width="11" stroke-linejoin="round" stroke-linecap="round"/>
   </mask>
  </defs>
  <g filter="url(#cb-${color})">
   <g mask="url(#cm-${color})">
    <!-- 左前立面（精准交汇于左角、中心角 (54,75) 与底角 (54,111)） -->
    <path class="cube-left" d="M 4 39.3 L 54 75 L 54 111 L 4 75 Z" stroke-width="0.8" stroke-linejoin="round"/>
    <!-- 右前立面（阴影面，精准从中心角 x=54 垂直向下到底角 x=54） -->
    <path class="cube-right" d="M 54 75 L 104 34.5 L 104 74 L 54 111 Z" stroke-width="0.8" stroke-linejoin="round"/>
    <!-- 顶面（带微圆角前顶点，顶点正中严格对齐 x=54 阴影分界线） -->
    <path class="cube-top" d="M 50 2 L 104 34.5 L 57.5 72.2 Q 54 75 50.5 72.5 L 4 39.3 Z" stroke-width="0.8" stroke-linejoin="round"/>
   </g>
   <!-- 果冻按钮同款右上沿一长一短双胶囊白高光 -->
   <line x1="59" y1="20.5" x2="78" y2="32.9" stroke="#ffffff" stroke-width="4.2" stroke-linecap="round"/>
   <line x1="84" y1="36.8" x2="86.8" y2="38.6" stroke="#ffffff" stroke-width="4.2" stroke-linecap="round"/>
  </g>
 </svg>`;
}
function playChooseCloseAnim(btn,color){
 clearTimeout(chooseAppearTimer);
 const colorsEl=$('#colors'),titleEl=$('#choose-title');
 colorsEl.classList.remove('is-appearing');
 titleEl?.classList.remove('is-dropping');
 chooseClosing=true;
 btn.classList.add('is-clicked');
 colorsEl.dataset.dye=color;
 unoAudio.playChoosePick(color);
 chooseShrinkTimer=setTimeout(()=>{
  if(titleEl&&!titleEl.hidden)titleEl.classList.add('is-exiting');
  colorsEl.classList.add('is-shrinking');
 },250);
 chooseTimer=setTimeout(()=>{
  if($('#choose').open)$('#choose').close();
  resetChooseAnim();
 },460);
}
for(const color of COLORS){
 const b=document.createElement('button');
 b.className=`jelly-cube cube-${color}`;
 b.setAttribute('aria-label',color);
 b.innerHTML=makeCubeSvg(color);
 bindJellyPress(b,`cube-${color}`,{upSound:false});
 b.onclick=()=>{
  if(busy||chooseClosing)return;
  if(state.awaitingRoulette&&state.turn===0){
   if(resolveRoulette(state,color)){
    playChooseCloseAnim(b,color);
    update();
   }
   return;
  }
  if(pendingCard!==null){
   const id=pendingCard,point=hand.remove(id);
   if(play(state,id,color)){
    pendingCard=null;
    playChooseCloseAnim(b,color);
    update(false,id,point);
   }
  }else{
   state.color=color;
   playChooseCloseAnim(b,color);
   table?.sync(state);
  }
 };
 $('#colors').append(b);
}
document.querySelectorAll('#swap-opponents .swap-btn').forEach(btn=>{
 btn.onclick=()=>{
  if(busy||swapClosing)return;
  const target=Number(btn.dataset.seat);
  if(state.eliminated?.[target])return;
  if(pendingSwapCard===null){
   playSwapCloseAnim(btn);
   return;
  }
  const id=pendingSwapCard,point=hand.remove(id);
  pendingSwapCard=null;
  playSwapCloseAnim(btn,()=>{
   if(play(state,id,null,target))update(false,id,point);
  });
 };
});
$('#choose').addEventListener('cancel',e=>{if(chooseClosing||state.awaitingRoulette){e.preventDefault();return;}pendingCard=null;saveUnoRound();resetChooseAnim();});
$('#choose').addEventListener('click',e=>{if(!chooseClosing&&!state.awaitingRoulette&&e.target===$('#choose')){pendingCard=null;saveUnoRound();$('#choose').close();resetChooseAnim();}});
$('#swap-dialog').addEventListener('cancel',e=>{if(swapClosing){e.preventDefault();return;}pendingSwapCard=null;saveUnoRound();resetSwapAnim();});
$('#swap-dialog').addEventListener('click',e=>{if(!swapClosing&&e.target===$('#swap-dialog')){pendingSwapCard=null;saveUnoRound();$('#swap-dialog').close();resetSwapAnim();}});
let helpCloseTimer=0;
function openHelpModal(){
 const dlg=$('#help-dialog'),btn=$('#help-toggle');
 if(!dlg)return;
 clearTimeout(helpCloseTimer);
 dlg.classList.remove('is-closing');
 if(!dlg.open)dlg.showModal();
 btn?.setAttribute('aria-expanded','true');
 unoAudio.playBubbleSingle();
}
function closeHelpModal(){
 const dlg=$('#help-dialog'),btn=$('#help-toggle');
 if(!dlg||!dlg.open||dlg.classList.contains('is-closing'))return;
 dlg.classList.add('is-closing');
 btn?.setAttribute('aria-expanded','false');
 unoAudio.buttonUp('help',1,false);
 clearTimeout(helpCloseTimer);
 helpCloseTimer=setTimeout(()=>{
  dlg.classList.remove('is-closing');
  if(dlg.open)dlg.close();
 },190);
}
$('#help-toggle')?.addEventListener('click',()=>{
 const dlg=$('#help-dialog');
 if(dlg?.open)closeHelpModal();
 else openHelpModal();
});
$('#help-close')?.addEventListener('click',closeHelpModal);
$('#help-dialog')?.addEventListener('cancel',e=>{e.preventDefault();closeHelpModal();});
$('#help-dialog')?.addEventListener('click',e=>{if(e.target===$('#help-dialog'))closeHelpModal();});
$('#draw').onclick=()=>{if(!busy&&state.turn===0&&draw(state))update();};
$('#pass').onclick=()=>{if(!busy&&state.turn===0&&pass(state))update();};
function beginUnoRound(number){
 roundNumber=beginTableRound('uno',state,{getNames:()=>[0,1,2,3].map(getUnoSeatName),isFinished:(round)=>round.winner!=null,format:formatUnoLog,number});
 saveUnoRound();
}
async function startNewGame(nextMode=gameMode){
 if(!table)return;
 epoch++;clearTimeout(timer);pendingCard=null;pendingSwapCard=null;
 modelRequest?.abort();modelRequest=null;
 modelChat.cancel();
 chatPanel.clear();
 resetChooseAnim();resetSwapAnim();unoCues.clearAll();table.setStackPenalty(0);
 if($('#choose').open)$('#choose').close();
 if($('#swap-dialog')?.open)$('#swap-dialog').close();
 gameMode=nextMode==='nomercy'?'nomercy':'standard';
 if(getUnoPreferences().mode!==gameMode)saveUnoPreferences({mode:gameMode});
 state=createGame(Math.random,{mode:gameMode});
 beginUnoRound();
 debug.reset();
 const theme=activeTheme();
 await table.setTheme(theme);
 hand.setTheme(theme);
 await update(true);
}
$('#restart').onclick=()=>{if(!table)return;busy=true;controls();startNewGame(gameMode);};
if($('#next-round'))$('#next-round').onclick=()=>{
 if(!table||winClosing)return;
 winClosing=true;
 const btn=$('#next-round'),turnEl=$('#turn');
 btn.classList.remove('is-bouncing');
 btn.classList.add('is-pressed');
 setTimeout(()=>{
  btn.classList.remove('is-pressed');
  btn.classList.add('is-bouncing');
  turnEl?.classList.add('is-closing');
 },95);
 setTimeout(()=>{
  btn.classList.remove('is-bouncing');
  winClosing=false;
  busy=true;
  controls();
  startNewGame(gameMode);
 },420);
};
async function applyTheme(){if(!table||busy)return;busy=true;controls();try{const theme=activeTheme();await table.setTheme(theme);hand.setTheme(theme);await hand.sync(state.hands[0],{legal:legalCards()});}catch(error){console.error('牌面加载失败',error);return;}finally{busy=false;controls();}if(table.diagnostics().theme!==activeTheme())await applyTheme();}
$('#card-theme').onchange=()=>{saveUnoPreferences({theme:$('#card-theme').value});};
function legalCards(){return state.turn===0?state.hands[0].filter(c=>playable(state,c)).map(c=>c.id):[];}
const debug=createUnoDebugActions({
 getContext:()=>({state,gameMode,busy,tableReady:Boolean(table)}),
 update,startNewGame,refreshControls:controls,
 beginUpdate:()=>{busy=true;controls();},
 openRoulettePreview:()=>openChooseModal(true),
 openSwapPreview:()=>openSwapModal(),
});
controls();
window.__uno={
 snapshot:()=>({mode:state.mode,turn:state.turn,winner:state.winner,hands:state.hands.map(h=>h.length),eliminated:state.eliminated?.slice()??[false,false,false,false],drawn:state.drawn,color:state.color,pendingPenalty:state.pendingPenalty,awaitingRoulette:state.awaitingRoulette,busy}),
 roomFrames:()=>room?.renderCount()??0,
 legal:legalCards,
 project:id=>hand?.project(id),
  table:()=>table?.diagnostics(),
  hand:()=>hand?.diagnostics(),
  cues:()=>unoCues.diagnostics(),
  triggerCue:cue=>unoCues.playCue(cue),
  ...debug.actions,
 };
try{room=await createUnoRoom();$('#exposure').value=String(getUnoPreferences().exposure);$('#exposure').dispatchEvent(new Event('input',{bubbles:true}));hand=createHandUI(select);table=await createUnoTable(room,{handPoint:id=>hand.project(id)});const theme=activeTheme();await table.setTheme(theme);hand.setTheme(theme);document.title=room.sceneId==='private'?'3D UNO · 小包间':'3D UNO · 怪奇物语之夜';beginUnoRound(resumed?savedRound.number:undefined);await update(true);mountRoomSeatPreview($('#sound-toggle'),room,'uno');window.__unoReady=true;}catch(error){console.error(error);window.__unoError=error.message;}
