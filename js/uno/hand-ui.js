import {cardUrl,normalizedCardSrc} from './card-themes.js';
export function createHandUI(onSelect){
 const root=document.querySelector('#hand'),buttons=new Map();let theme='classic',motions=[],revision=0,lastAnimated=[],savedRects=null;
 const label=card=>`${({red:'红色',green:'绿色',blue:'蓝色',yellow:'黄色'})[card.color]??'万能'} ${card.value}`;
  function layoutHand(){const count=buttons.size,size=74,gap=4,maxColumns=15,columns=Math.min(count||1,maxColumns),rows=Math.max(1,Math.ceil((count||1)/maxColumns));root.style.setProperty('--hand-width',`${size}px`);root.style.setProperty('--hand-columns',columns);root.style.setProperty('--hand-rows',rows);root.style.minHeight=`${Math.max(122,rows*size*1.5+(rows-1)*4+18)}px`; }
  function project(id){const r=buttons.get(id)?.getBoundingClientRect();return r?{x:r.x+r.width/2,y:r.y+r.height/2}:null;}
  function applyRows(cards){const columns=Number(getComputedStyle(root).getPropertyValue('--hand-columns'))||1;const rows=Math.max(1,Math.ceil(cards.length/columns));cards.forEach((card,i)=>{const b=buttons.get(card.id);if(!b)return;b.style.gridColumn=String((i%columns)+1);b.style.gridRow=String(rows-Math.floor(i/columns));});}

 async function sync(cards,{legal=[],initial=false,origin=null,simultaneous=false,slowDraw=false,actionDelayMs=0}={}){
  const token=++revision;motions.forEach(a=>a.cancel());motions=[];lastAnimated=[];
  const prevRects=savedRects??new Map([...buttons].map(([id,b])=>[id,b.getBoundingClientRect()]));
  savedRects=null;
  const ids=new Set(cards.map(c=>c.id));
  for(const [id,b]of buttons)if(!ids.has(id)){b.remove();buttons.delete(id);prevRects.delete(id);}
  const added=[];
   const srcList=await Promise.all(cards.map(c=>normalizedCardSrc(c,theme)));
   if(token!==revision)return;
   for(let idx=0;idx<cards.length;idx++){
    const card=cards[idx];
    let b=buttons.get(card.id);
    if(!b){
     b=document.createElement('button');b.className='hand-card';b.dataset.cardId=card.id;b.setAttribute('aria-label',label(card));
     const img=document.createElement('img');img.draggable=false;img.alt=label(card);b.append(img);
     b.onclick=()=>onSelect(card.id);buttons.set(card.id,b);root.append(b);added.push(b);
    }
    b.firstChild.src=srcList[idx];b.firstChild.dataset.rawUrl=cardUrl(card,theme);b.disabled=true;b.classList.toggle('legal',legal.includes(card.id));
   }
  root.style.setProperty('--count',Math.max(1,cards.length));layoutHand();applyRows(cards);
  for(const [id,oldRect]of prevRects){
   const b=buttons.get(id);if(!b)continue;
   const newRect=b.getBoundingClientRect(),dx=oldRect.left-newRect.left,dy=oldRect.top-newRect.top;
   if(Math.abs(dx)>.5||Math.abs(dy)>.5){
    const a=b.animate([{transform:`translate(${dx}px,${dy}px)`},{transform:'translate(0,0)'}],{duration:360,delay:actionDelayMs,easing:'cubic-bezier(.25,.8,.25,1)',fill:'backwards'});
    motions.push(a);
   }
  }
  const stepGap=initial?75:simultaneous?0:added.length>1?(slowDraw?260:115):0,dur=initial?520:simultaneous?620:slowDraw?640:500;
  const dealPromises=added.map((b,i)=>{
   const r=b.getBoundingClientRect(),from=origin??{x:innerWidth/2,y:innerHeight/2};
   const a=b.animate(
    [{transform:`translate(${from.x-r.x-r.width/2}px,${from.y-r.y-r.height/2}px) scale(.28)`,opacity:0},{transform:'translate(0,0) scale(1)',opacity:1}],
    {duration:dur,delay:actionDelayMs+i*stepGap,easing:'cubic-bezier(.25,.85,.35,1)',fill:'backwards'}
   );
   motions.push(a);
   const rawId=b.dataset.cardId;
   lastAnimated.push(Number.isNaN(Number(rawId))?rawId:Number(rawId));
   return a.finished.catch(()=>{});
  });
  await Promise.all(dealPromises);
  if(token!==revision)return;
  motions=[];
  for(const [id,b]of buttons)b.disabled=!legal.includes(id);
 }
 function setTheme(next){theme=next;}
 function remove(id){
  const b=buttons.get(id);if(!b)return null;
  const r=b.getBoundingClientRect(),point={x:r.x+r.width/2,y:r.y+r.height/2};
  savedRects=new Map();
  for(const [otherId,otherBtn]of buttons)if(otherId!==id)savedRects.set(otherId,otherBtn.getBoundingClientRect());
  b.remove();buttons.delete(id);return point;
 }
  async function explode(cards=[]){
   await sync(cards,{legal:[],initial:false});
   await new Promise(r=>setTimeout(r,140));
   const list=[...buttons.values()];
   const anims=list.map((b,i)=>{
    const angle=((i/Math.max(1,list.length))-.5)*Math.PI*1.35+((i%3)-1)*.25;
    const dist=260+(i%5)*65;
    const dx=Math.sin(angle)*dist;
    const dy=-Math.abs(Math.cos(angle))*dist-110+(i%4)*35;
    const rot=(i%2?1:-1)*(140+(i%5)*55);
    return b.animate([
     {transform:'translate(0,0) rotate(0deg) scale(1)',opacity:1},
     {transform:`translate(${dx*.65}px,${dy*.75}px) rotate(${rot*.6}deg) scale(1.06)`,opacity:1,offset:.38},
     {transform:`translate(${dx}px,${dy+160}px) rotate(${rot}deg) scale(.12)`,opacity:0}
    ],{duration:760,easing:'cubic-bezier(.22,.8,.32,1)',fill:'forwards'}).finished.catch(()=>{});
   });
   await Promise.all(anims);
   await sync([]);
  }
  return {sync,remove,project,setTheme,explode,diagnostics:()=>({cards:buttons.size,animatedIds:lastAnimated})};
}

