import * as THREE from 'three';

const MERCY_COLOR_MAP={
 '0':'zero','1':'one','2':'two','3':'three','4':'four','5':'five','6':'six','7':'seven-swap','8':'eight','9':'nine',
 skip:'skip',reverse:'reverse',draw2:'two-draw',draw4:'four-draw','skip-everyone':'skip-everyone','discard-all':'discard-all'
};
const MERCY_WILD_MAP={
 'wild-reverse-four':'wild-reverse-four-draw',
 wild6:'wild-draw-six',
 wild10:'wild-ten-draw',
 'wild-roulette':'wild-roulette',
 wild:'wild-roulette',
 wild4:'wild-reverse-four-draw'
};
export function cardUrl(card,theme){
 if(theme==='nomercy'||card?.mercy){
  const base='./assets/uno/no-mercy/';
  if(!card)return base+'card-back.png';
  if(!card.color)return `${base}${MERCY_WILD_MAP[card.value]??'wild-roulette'}.webp`;
  return `${base}${MERCY_COLOR_MAP[card.value]??card.value}-${card.color}.webp`;
 }
 if(theme==='classic'){
  const base='./assets/uno/classic-svg/';
  if(!card)return base+'back.svg';
  const name={draw2:'draw-two',wild4:'draw-four'}[card.value]??card.value;
  return `${base}${card.color??'black'}/${name}.svg`;
 }
 const base='./assets/uno/modern-png/';
 if(!card)return base+'card-back.png';
 const color={red:'R',yellow:'Y',green:'G',blue:'B'}[card.color];
 const name=card.color?`${{skip:'skip',reverse:'_',draw2:'D2'}[card.value]??card.value}${color}`:card.value==='wild4'?'D4W':'W';
 return `${base}cards-front/${name}.png`;
}

// Measure opaque bounds once per URL and normalize every No Mercy card to a uniform 512x768 canvas.
const trimmedDataUrlCache=new Map();
const imageElementCache=new Map();
function loadImageElement(url){
 if(imageElementCache.has(url))return imageElementCache.get(url);
 const p=new THREE.ImageLoader().loadAsync(url);
 imageElementCache.set(url,p);
 return p;
}
function buildNormalizedMercyCanvas(image,isBack=false,clipRounded=true){
 const w=image.width,h=image.height;
 const probe=document.createElement('canvas');
 probe.width=w;probe.height=h;
 const pctx=probe.getContext('2d');
 pctx.drawImage(image,0,0);
 let minX=0,minY=0,maxX=w-1,maxY=h-1;
 if(!isBack){
  const data=pctx.getImageData(0,0,w,h).data;
  minX=w;minY=h;maxX=0;maxY=0;
  for(let y=0;y<h;y++){
   for(let x=0;x<w;x++){
    if(data[(y*w+x)*4+3]>32){
     if(x<minX)minX=x;
     if(x>maxX)maxX=x;
     if(y<minY)minY=y;
     if(y>maxY)maxY=y;
    }
   }
  }
  if(maxX<=minX||maxY<=minY){minX=0;minY=0;maxX=w-1;maxY=h-1;}
 }
 const sw=maxX-minX+1,sh=maxY-minY+1;
 const canvas=document.createElement('canvas');
 canvas.width=512;canvas.height=768;
 const ctx=canvas.getContext('2d');
 ctx.imageSmoothingEnabled=true;
 ctx.imageSmoothingQuality='high';
 ctx.save();
 if(clipRounded){
  ctx.beginPath();
  ctx.roundRect(0,0,512,768,58);
  ctx.clip();
 }
 // Dark base prevents white mipmap fringes on dark No Mercy borders.
 ctx.fillStyle='#100f12';
 ctx.fillRect(0,0,512,768);
 ctx.drawImage(image,minX,minY,sw,sh,-2,-2,516,772);
 ctx.restore();
 return canvas;
}
export async function normalizedCardSrc(card,theme){
 const url=cardUrl(card,theme);
 if(theme!=='nomercy'&&!card?.mercy)return url;
 if(trimmedDataUrlCache.has(url))return trimmedDataUrlCache.get(url);
 const promise=(async()=>{
  const image=await loadImageElement(url);
  const canvas=buildNormalizedMercyCanvas(image,!card,true);
  return canvas.toDataURL('image/png');
 })();
 trimmedDataUrlCache.set(url,promise);
 try{return await promise;}catch(e){trimmedDataUrlCache.delete(url);return url;}
}
export function createCardMaterials(renderer){
 const cache=new Map();
 async function get(card,theme){
  const url=cardUrl(card,theme);
  if(cache.has(url))return cache.get(url);
   const promise=(async()=>{
    const image=await loadImageElement(url);
    let map;
    if(theme==='classic'){
     const canvas=document.createElement('canvas');canvas.width=512;canvas.height=768;
     const ctx=canvas.getContext('2d');
     ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high';
     ctx.fillStyle='#ffffff';
     ctx.fillRect(0,0,512,768);
     ctx.drawImage(image,-2,-2,516,772);
     map=new THREE.CanvasTexture(canvas);
    }else if(theme==='nomercy'||card?.mercy){
     const canvas=buildNormalizedMercyCanvas(image,!card,false);
     map=new THREE.CanvasTexture(canvas);
    }else{
     const canvas=document.createElement('canvas');canvas.width=512;canvas.height=768;
     const ctx=canvas.getContext('2d');
     ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high';
     ctx.fillStyle='#100f12';
     ctx.fillRect(0,0,512,768);
     ctx.drawImage(image,-2,-2,516,772);
     map=new THREE.CanvasTexture(canvas);
    }
    map.colorSpace=THREE.SRGBColorSpace;
    map.generateMipmaps=true;
    map.minFilter=THREE.LinearMipmapLinearFilter;
    map.magFilter=THREE.LinearFilter;
    map.anisotropy=renderer.capabilities.getMaxAnisotropy();
    return new THREE.MeshStandardMaterial({map,color:0xdcd6ca,roughness:.76,metalness:0,envMapIntensity:.35,side:THREE.FrontSide,polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-1});
   })();
  cache.set(url,promise);try{return await promise;}catch(e){cache.delete(url);throw e;}
 }
 return {get};
}
