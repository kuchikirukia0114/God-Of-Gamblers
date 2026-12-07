import * as THREE from 'three';
import {roundedRectShape,layFlatWithNormalizedUv} from '../original-stage/geom.mjs';
import {createCardMaterials} from './card-themes.js';
import {createUnoPortraits,refreshUnoPortraits} from './portrait-cards.js';
import {createStackPenalty} from './stack-penalty.js';

export async function createUnoTable(room,{handPoint=()=>null}={}) {
 const {scene,camera,renderer}=room;
 const roomLayout=room.unoLayout??{center:[-.906,.45,.06],yaw:-Math.PI/2,scale:1,node:'11_Tables_low_TABLES_0',size:[1.198,1.798]};
 const originalTable={node:roomLayout.node,center:roomLayout.center,size:roomLayout.size,cleared:[]};
 const root=new THREE.Group();root.name='uno-cards-on-original-table';root.position.set(roomLayout.center[0],roomLayout.center[1]-.45*roomLayout.scale,roomLayout.center[2]);root.rotation.y=roomLayout.yaw;root.scale.setScalar(roomLayout.scale);scene.add(root);
 const sideDistance=room.sceneId==='private'?.52:.72;
 const oppositeDistance=room.sceneId==='private'?.26:.72;
 const sideForward=room.unoLayout?.sideForward??0,handElevation=room.unoLayout?.handElevation??.28;
 const top=.45,w=.073,h=.113,t=.00055,cr=.009;
 const portraits=await createUnoPortraits(root,room,top,h);
 const lamp=new THREE.SpotLight(0xffe8c2,6.5,4.8,Math.PI*.44,.9,1.8);
 lamp.position.set(roomLayout.center[0],roomLayout.center[1]+1.5,roomLayout.center[2]);
 lamp.target.position.set(...roomLayout.center);
 scene.add(lamp,lamp.target);
  const bodyGeo=new THREE.ExtrudeGeometry(roundedRectShape(w/2,h/2,cr),{depth:t,bevelEnabled:false,curveSegments:24});bodyGeo.rotateX(-Math.PI/2);bodyGeo.translate(0,-t/2,0);
  const faceGeo=layFlatWithNormalizedUv(new THREE.ShapeGeometry(roundedRectShape(w/2,h/2,cr),24),w/2,h/2);
  const deckThickness=t*18;
  const deckBodyGeo=new THREE.ExtrudeGeometry(roundedRectShape(w/2,h/2,cr),{depth:deckThickness,bevelEnabled:false,curveSegments:24});deckBodyGeo.rotateX(-Math.PI/2);deckBodyGeo.translate(0,-deckThickness/2,0);
  const edge=new THREE.MeshStandardMaterial({color:0xd8d0c2,roughness:.78});
  const materials=createCardMaterials(renderer);let theme='classic',back=await materials.get(null,theme);
  const models=new Map(),discardPoses=new Map();let discardLayer=0;let opponentRows=[1,1,1],animation=null,generation=0,previousHands=new Map(),lastAnimated=[];
  const deckPose={x:-.10,y:top+deckThickness/2+.002,z:0,yaw:0,flip:Math.PI,tilt:0};
  function make(card,front){
   const group=new THREE.Group();group.name=`uno-card-${card.id}`;group.userData.card=card;
   const body=new THREE.Mesh(bodyGeo,edge);group.add(body);
   const face=new THREE.Mesh(faceGeo,front);face.name='card-face';face.position.y=t/2+.0003;group.add(face);
   const rear=new THREE.Mesh(faceGeo,back);rear.name='card-back';rear.rotation.z=Math.PI;rear.position.y=-t/2-.0003;group.add(rear);root.add(group);return group;
  }
 function pose(mesh,p){mesh.position.set(p.x,p.y,p.z);mesh.rotation.set(p.tilt??0,p.yaw,p.flip,'YXZ');}
 const deck=new THREE.Group();deck.name='uno-card-deck';deck.userData.card={id:'deck'};
 deck.add(new THREE.Mesh(deckBodyGeo,edge));
 const deckFace=new THREE.Mesh(faceGeo,back);deckFace.name='card-face';deckFace.position.y=deckThickness/2+.0004;deck.add(deckFace);
 const deckBack=new THREE.Mesh(faceGeo,back);deckBack.name='card-back';deckBack.rotation.z=Math.PI;deckBack.position.y=-deckThickness/2-.0004;deck.add(deckBack);
 root.add(deck);pose(deck,{...deckPose,flip:0});
 const discardAnchor=new THREE.Vector3(.03,top+.002,.205);
 const stackPenalty=createStackPenalty(root,room,discardAnchor);
 const ringColors={
  red:{base:0xd92626,emissive:0xff2a2a},
  yellow:{base:0xe5a800,emissive:0xffbb00},
  green:{base:0x1ea84a,emissive:0x1fd655},
  blue:{base:0x1b7fe0,emissive:0x2299ff}
 };
 const rMidRing=.385;
  function make3DArrowGeo(rIn,rOut,rBarbIn,rBarbOut,a0,a1,aTip,notch,cw=false){
   const rMid=(rIn+rOut)/2,steps=20,pts=[];
   for(let i=0;i<=steps;i++){const a=a0+(a1-a0)*(i/steps);pts.push(new THREE.Vector2(Math.cos(a)*rOut,Math.sin(a)*rOut));}
   const wingA=a1-.022;
   pts.push(
    new THREE.Vector2(Math.cos(wingA)*rBarbOut,Math.sin(wingA)*rBarbOut),
    new THREE.Vector2(Math.cos(aTip)*rMid,Math.sin(aTip)*rMid),
    new THREE.Vector2(Math.cos(wingA)*rBarbIn,Math.sin(wingA)*rBarbIn)
   );
   for(let i=steps;i>=0;i--){const a=a0+(a1-a0)*(i/steps);pts.push(new THREE.Vector2(Math.cos(a)*rIn,Math.sin(a)*rIn));}
   pts.push(new THREE.Vector2(Math.cos(a0+notch)*rMid,Math.sin(a0+notch)*rMid));
   const finalPts=cw?pts.map(p=>new THREE.Vector2(p.x,-p.y)).reverse():pts;
   const s=new THREE.Shape(finalPts);
   const depth=.013;
   const g=new THREE.ExtrudeGeometry(s,{depth,bevelEnabled:true,bevelThickness:.0055,bevelSize:.0045,bevelSegments:2,curveSegments:20});
   g.translate(-rMid,0,-depth/2);
   g.rotateX(-Math.PI/2);
   g.computeVertexNormals();
   return g;
  }
  const arrowCwGeo=make3DArrowGeo(.365,.405,.335,.435,-.38,.24,.44,.09,true);
  const arrowCcwGeo=make3DArrowGeo(.365,.405,.335,.435,-.38,.24,.44,.09,false);
  const ringGroup=new THREE.Group();ringGroup.name='uno-direction-ring';ringGroup.position.set(room.sceneId==='private'?0:-.02,top+.014,room.sceneId==='private'?.15:.10);if(room.sceneId==='private')ringGroup.scale.set(1.2,1,1.2);root.add(ringGroup);
  const arrowSegments=Array.from({length:4},(_,i)=>{
   const seg=new THREE.Group();seg.rotation.y=i*Math.PI/2;
   const mat=new THREE.MeshStandardMaterial({
    color:ringColors.red.base,
    emissive:ringColors.red.emissive,
    emissiveIntensity:.42,
    roughness:.14,
    metalness:.04,
    transparent:true,
    opacity:.82
   });
   const mesh=new THREE.Mesh(arrowCwGeo,mat);
   mesh.position.x=rMidRing;
   seg.add(mesh);ringGroup.add(seg);
   return {seg,mesh,mat,index:i};
  });
  let ringColorKey='red',ringDir=1,ringDirProgress=1,ringLastNow=performance.now(),lastRingRender=0;
 const curBaseColor=new THREE.Color(ringColors.red.base),curEmissive=new THREE.Color(ringColors.red.emissive);
 const dstBaseColor=new THREE.Color(ringColors.red.base),dstEmissive=new THREE.Color(ringColors.red.emissive);
 function updateRingState(state){
  const c=ringColors[state.color]||ringColors.red;
  if(ringColorKey!==state.color){ringColorKey=state.color;dstBaseColor.setHex(c.base);dstEmissive.setHex(c.emissive);}
  ringDir=state.direction===-1?-1:1;
 }
 function tickRing(now){
  stackPenalty.tick(now);
  const dt=Math.min(.05,Math.max(.001,(now-ringLastNow)/1000));ringLastNow=now;
  curBaseColor.lerp(dstBaseColor,Math.min(1,dt*5));curEmissive.lerp(dstEmissive,Math.min(1,dt*5));
  if(ringDirProgress!==ringDir){
   const step=dt*3.6;
   ringDirProgress=ringDir>ringDirProgress?Math.min(ringDir,ringDirProgress+step):Math.max(ringDir,ringDirProgress-step);
  }
  const speed=.24*ringDirProgress;
  ringGroup.rotation.y-=speed*dt;
  const breathe=.5+.5*Math.sin(now*.0022);
  const u=Math.abs(ringDirProgress),sz=.06+.94*(u*u*(3-2*u));
  const geo=ringDirProgress>=0?arrowCwGeo:arrowCcwGeo;
  for(const s of arrowSegments){
   const wave=.5+.5*Math.sin(now*.0028-s.index*Math.PI/2);
   if(s.mesh.geometry!==geo)s.mesh.geometry=geo;
   s.mesh.scale.set(1,1,sz);
   s.mesh.position.y=Math.sin(now*.0024-s.index*Math.PI/2)*.0025;
   s.mat.color.copy(curBaseColor);
   s.mat.emissive.copy(curEmissive);
   s.mat.emissiveIntensity=.28+wave*.34+breathe*.10;
  }
   if(!animation&&!document.hidden&&now-lastRingRender>=30){lastRingRender=now;room.requestRender();}
   requestAnimationFrame(tickRing);
 }
 requestAnimationFrame(tickRing);
 function layout(state){
  const result=new Map();
  opponentRows=[1,1,1];
  state.hands.forEach((hand,p)=>{
   if(p===0)return;
   hand.forEach((card,i)=>{
    const maxWidth=.78;
    const columns=Math.max(1,Math.min(12,Math.floor(maxWidth/.065))),rows=Math.ceil(hand.length/columns);opponentRows[p-1]=rows;
    const row=Math.floor(i/columns),col=i%columns,count=Math.min(columns,hand.length-row*columns);
    const spread=w+.005;const along=(col-(count-1)/2)*spread;
    const side=p===1?{x:-sideDistance,z:along+sideForward,yaw:Math.PI/2}:p===2?{x:along,z:-oppositeDistance,yaw:0}:{x:sideDistance,z:along+sideForward,yaw:-Math.PI/2};
    result.set(card.id,{x:side.x,y:top+handElevation+row*.12,z:side.z,yaw:side.yaw,flip:Math.PI,tilt:Math.PI/2});
   });
  });
  const discardSlice=state.discard.slice(-15);
  const visibleDiscard=new Set(discardSlice.map(c=>c.id));
  for(const id of discardPoses.keys())if(!visibleDiscard.has(id))discardPoses.delete(id);
  discardSlice.forEach(card=>{
   if(!discardPoses.has(card.id))discardPoses.set(card.id,{x:.03+(Math.random()-.5)*.065,y:top+.002+discardLayer++*.00038,z:.205+(Math.random()-.5)*.065,yaw:(Math.random()-.5)*1.1,flip:0,tilt:0});
   result.set(card.id,discardPoses.get(card.id));
  });
  const topDiscard=discardSlice.at(-1),topDiscardPose=topDiscard&&discardPoses.get(topDiscard.id);
  if(topDiscardPose)discardAnchor.set(topDiscardPose.x,topDiscardPose.y,topDiscardPose.z);
  return result;
 }
 function fromUI(id,point=handPoint(id)){
  if(!point)return {x:0,y:top+.23,z:.58,yaw:0,flip:0};
  const r=renderer.domElement.getBoundingClientRect(),v=new THREE.Vector3((point.x-r.left)/r.width*2-1,-(point.y-r.top)/r.height*2+1,.5).unproject(camera);
  const dir=v.sub(camera.position).normalize(),world=camera.position.clone().addScaledVector(dir,(top+.23-camera.position.y)/dir.y);root.worldToLocal(world);
  return {x:world.x,y:world.y,z:world.z,yaw:0,flip:0};
 }
 async function sync(state,{initial=false,playedId=null,playedPoint=null,bulkSwap=false,slowDraw=false,actionDelayMs=0}={}){
  const token=++generation;animation?.cancel();
  updateRingState(state);
  stackPenalty.setTotal(state.winner===null?state.pendingPenalty:0);
   if(initial){discardPoses.clear();discardLayer=0;portraits.hideAll?.();}
   const targets=layout(state),discardSlice=state.discard.slice(-15),discardIds=new Set(discardSlice.map(c=>c.id)),live=[...discardSlice,...state.hands.slice(1).flat()],ids=new Set(live.map(c=>c.id));
   const currentSeatById=new Map(state.hands.flatMap((hand,p)=>hand.map(c=>[c.id,p])));
   if(initial){previousHands=new Map();for(const m of models.values())root.remove(m);models.clear();}
   for(const [id,m]of models)if(!ids.has(id)){root.remove(m);models.delete(id);}
    const entries=await Promise.all(live.map(async card=>[card,discardIds.has(card.id)?await materials.get(card,theme):back]));
   if(token!==generation)return;
   portraits.syncHandCounts?.(state.hands.map(h=>h.length),{immediate:initial});
   portraits.forEach(p=>{
    const seat=p.userData.seat;
    const elim=Boolean(state.eliminated?.[seat]);
    p.userData.setEliminated?.(elim);
   });
    const moving=new Map();lastAnimated=[];
  for(const [card,material]of entries){
   let m=models.get(card.id);const fresh=!m;
   const prevSeat=previousHands.get(card.id);
   const curSeat=currentSeatById.get(card.id);
   const seatTransferred=prevSeat!==undefined&&curSeat!==undefined&&prevSeat!==curSeat;
   if(fresh){
    m=make(card,material);models.set(card.id,m);
    const startPose=prevSeat===0?fromUI(card.id,card.id===playedId?playedPoint:handPoint(card.id)):deckPose;
    pose(m,startPose);
   }else{
    // 弃牌洗回牌堆再入手时也必须恢复牌背，不能沿用曾经公开的正面材质。
    const face=m.getObjectByName('card-face');if(face&&face.material!==material)face.material=material;
   }
   const target=targets.get(card.id),start={x:m.position.x,y:m.position.y,z:m.position.z,yaw:m.rotation.y,flip:m.rotation.z,tilt:m.rotation.x};
   // Entering a new zone or transferring between seats gets an arc. Re-spacing within the same seat is flat.
   const arc=fresh||seatTransferred||(previousHands.has(card.id)&&!state.hands.some(hand=>hand.some(c=>c.id===card.id)));
   const isSwapMove=seatTransferred||(bulkSwap&&!discardIds.has(card.id));
   const changed=Object.keys(target).some(k=>Math.abs(target[k]-start[k])>.00001);
   if(changed){moving.set(card.id,{start,target,arc,toDiscard:discardIds.has(card.id),isSwapMove});lastAnimated.push(card.id);}else pose(m,target);
  }
  previousHands=currentSeatById;
  if(!moving.size){room.requestRender();return;}
  let cancelled=false,finish;const done=new Promise(r=>finish=r);
  animation={cancel(){cancelled=true;finish();}};
  const began=performance.now(),stepGap=initial?60:moving.size>1?(slowDraw?260:120):0,dur=initial?520:slowDraw?640:560;
  let discardSeq=0;
  for(const item of moving.values()){
   if(!item.arc){item.delay=0;continue;}
   if(item.toDiscard){item.delay=discardSeq++*70;}
  }
  const playedFinishDelay=!initial&&discardSeq>0?(discardSeq-1)*70+dur:0;
  const baseActionDelay=Math.max(playedFinishDelay,actionDelayMs);
  let drawSeq=0;
  for(const item of moving.values()){
   if(item.arc&&!item.toDiscard){
    item.delay=item.isSwapMove?baseActionDelay:(baseActionDelay+drawSeq++*stepGap);
   }
  }
  function frame(now){
   if(cancelled)return;let complete=true;
   for(const [id,{start,target,arc,delay}]of moving){
    const f=THREE.MathUtils.clamp((now-began-delay)/dur,0,1),e=1-(1-f)**2.2,p={};
    models.get(id).visible=now>began+delay;
    if(f<1)complete=false;for(const k of Object.keys(target))p[k]=THREE.MathUtils.lerp(start[k],target[k],e);
    if(arc)p.y+=Math.sin(f*Math.PI)*.12;pose(models.get(id),p);
   }
   room.requestRender();if(complete){animation=null;finish();}else requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);await done;
 }
  async function changeTheme(next){
   const nextBack=await materials.get(null,next),replacements=await Promise.all([...models.values()].map(async m=>[m,discardPoses.has(m.userData.card.id)?await materials.get(m.userData.card,next):nextBack]));
   theme=next;back=nextBack;
   await portraits.setBackTheme?.(next);
   edge.color.setHex(next==='nomercy'?0x1c1a1c:0xd8d0c2);
   for(const [m,front]of replacements){m.getObjectByName('card-face').material=front;m.getObjectByName('card-back').material=back;}
   deck.getObjectByName('card-face').material=back;deck.getObjectByName('card-back').material=back;room.requestRender();
  }
   function projectDeck(){const p=deck.getWorldPosition(new THREE.Vector3()).project(camera),r=renderer.domElement.getBoundingClientRect();return {x:r.left+(p.x+1)*r.width/2,y:r.top+(1-p.y)*r.height/2};}
   async function explodeSeat(seat,cards=[]){
    if(seat<1||seat>3)return;
    const count=Math.max(25,cards.length);
    const maxWidth=.78,columns=Math.max(1,Math.min(12,Math.floor(maxWidth/.065)));
    const spread=w+.005;
    // Hide existing models of this seat so only the 25 burst cards are visible.
    const seatX=seat===1?-sideDistance:seat===3?sideDistance:null;
    const seatZ=seat===2?-oppositeDistance:null;
    for(const m of models.values()){
     if((seatX!==null&&Math.abs(m.position.x-seatX)<.04)||(seatZ!==null&&Math.abs(m.position.z-seatZ)<.04)){
      m.visible=false;
     }
    }
    const items=[];
    for(let i=0;i<count;i++){
     const c=cards[i]??{id:`burst-${seat}-${i}`,color:'red',value:String(i%10),mercy:theme==='nomercy'};
     const front=await materials.get(c,theme);
     const m=make(c,front);
     const row=Math.floor(i/columns),col=i%columns,rowCount=Math.min(columns,count-row*columns);
     const along=(col-(rowCount-1)/2)*spread;
     const side=seat===1?{x:-sideDistance,z:along+sideForward,yaw:Math.PI/2}:seat===2?{x:along,z:-oppositeDistance,yaw:0}:{x:sideDistance,z:along+sideForward,yaw:-Math.PI/2};
     const start={x:side.x,y:top+handElevation+row*.12,z:side.z,yaw:side.yaw,flip:Math.PI,tilt:Math.PI/2};
     pose(m,start);
     const angle=(i/count)*Math.PI*2+(i%3)*.45;
     const outward=.46+(i%5)*.09;
     const vx=Math.cos(angle)*outward+(seat===1?.28:seat===3?-.28:0);
     const vz=Math.sin(angle)*outward+(seat===2?.28:0);
     const vy=.42+(i%4)*.09;
     const spinYaw=(i%2?1:-1)*(4.6+(i%4)*1.4);
     const spinTilt=(i%3-1)*5.8;
     const spinFlip=(i%2?1:-1)*6.8;
     items.push({m,start,vx,vy,vz,spinYaw,spinTilt,spinFlip});
    }
    room.requestRender();
    // Pause briefly with all 25 cards stacked in 3 rows so the player clearly sees the 25-card overload before it explodes.
    await new Promise(r=>setTimeout(r,260));
    const began=performance.now(),dur=820;
    await new Promise(resolve=>{
     function tick(now){
      const t=THREE.MathUtils.clamp((now-began)/dur,0,1);
      const ease=1-(1-t)**2;
      for(const it of items){
       const x=it.start.x+it.vx*ease;
       const z=it.start.z+it.vz*ease;
       const y=it.start.y+it.vy*t-0.72*t*t;
       it.m.position.set(x,Math.max(top+.01,y),z);
       it.m.rotation.set(it.start.tilt+it.spinTilt*t,it.start.yaw+it.spinYaw*t,it.start.flip+it.spinFlip*t,'YXZ');
       const s=t<.7?1:THREE.MathUtils.lerp(1,0.01,(t-.7)/.3);
       it.m.scale.setScalar(s);
      }
      room.requestRender();
      if(t<1)requestAnimationFrame(tick);
      else{
       for(const it of items)root.remove(it.m);
       room.requestRender();
       resolve();
      }
     }
     requestAnimationFrame(tick);
    });
   }
   return {sync,dropPortraits:()=>portraits.playDropAndFlip?.(),setStackPenalty:stackPenalty.setTotal,setTheme:changeTheme,projectDeck:projectDeck,explodeSeat,refreshPortraits:()=>refreshUnoPortraits(portraits),diagnostics:()=>({stackPenalty:stackPenalty.diagnostics(),portraits:portraits.map(p=>({name:p.name,seat:p.userData.seat,position:p.position.toArray(),yaw:p.userData.baseYaw,flip:p.userData.flipAngle,revealed:p.userData.revealed,animating:p.userData.animating,width:p.userData.width,height:p.userData.height})),theme,cards:models.size,animated:Boolean(animation),animatedIds:lastAnimated,tableTop:top,originalTable,seat:'left',opponentHeight:top+handElevation,opponentRows,opponentAnchors:[[-sideDistance,sideForward],[0,-oppositeDistance],[sideDistance,sideForward]],deckPosition:deck.position.toArray(),discardPoses:[...discardPoses].map(([id,p])=>({id,...p})),worldOrigin:root.position.toArray(),directionRing:{segments:arrowSegments.length,color:ringColorKey,direction:ringDir,rotationY:ringGroup.rotation.y,dirProgress:ringDirProgress,radius:rMidRing*ringGroup.scale.x}})};
}

