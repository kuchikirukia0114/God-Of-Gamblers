import assert from 'node:assert/strict';
import {deck,createGame,playable,play,draw,pass,aiStep,COLORS} from '../js/uno/rules.mjs';
assert.equal(deck().length,108);
assert.equal(new Set(deck().map(c=>c.id)).size,108);
assert.equal(deck('nomercy').length,168);
assert.equal(new Set(deck('nomercy').map(c=>c.id)).size,168);
const make=(value,color='red')=>({id:999,color,value});
function fixture(card){const s=createGame();s.hands[0]=[card,make('8','blue')];s.discard=[make('3')];s.color='red';s.turn=0;return s;}
for(const [value,turn,direction] of [['skip',2,1],['reverse',3,-1],['draw2',2,1]]){
 const s=fixture(make(value));const count=s.hands[1].length;assert(play(s,999));assert.equal(s.turn,turn);assert.equal(s.direction,direction);if(value==='draw2')assert.equal(s.hands[1].length,count+2);
}
{const s=fixture(make('wild4',null));s.hands[0].push({id:1000,color:'red',value:'1'});assert(!playable(s,s.hands[0][0]));s.hands[0].pop();assert(play(s,999,'green'));assert.equal(s.color,'green');assert.equal(s.hands[1].length,11);}
{const s=fixture(make('wild',null));assert(!play(s,999,'purple'));assert(play(s,999,'yellow'));}
{const s=fixture(make('8','blue'));s.pile=[{id:1001,color:'red',value:'1'}];assert(draw(s));assert.equal(s.drawn,1001);assert(!playable(s,s.hands[0][0]));assert(pass(s));assert.equal(s.turn,1);}
{const s=fixture(make('draw2'));s.hands[0]=[s.hands[0][0]];assert(play(s,999));assert.equal(s.winner,0);assert.equal(s.hands[1].length,9);}
for(let trial=0;trial<25;trial++){
 const s=createGame();let steps=0;
 while(s.winner===null && steps++<10000){
  if(s.turn!==0){aiStep(s);}else{const card=s.hands[0].find(c=>playable(s,c));if(card)play(s,card.id,COLORS[0]);else if(s.drawn!==null)pass(s);else draw(s);}
  const all=[...s.pile,...s.discard,...s.hands.flat()];assert.equal(all.length,108);assert.equal(new Set(all.map(c=>c.id)).size,108);
 }
 assert.notEqual(s.winner,null,'Simulation should finish');
}
console.log('PASS: deck, matching, actions, wild legality, draw/pass, final penalty, conservation and 25 simulated games');
