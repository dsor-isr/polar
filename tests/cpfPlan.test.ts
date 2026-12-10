import { webcrypto } from 'node:crypto';
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import type { Mission } from '../src/missions/missions';
import { changePreset, distance, missionStats, regenerate, rotate } from '../src/missions/missions';
import { cpfMemberFromMission } from '../src/cpf/cpfClient';
import { generateCpfFleet, newCpfReference, offsetCpfPath, placeReferenceStart } from '../src/cpf/cpfPlan';
import { isCpfRequest } from '../shared/cpf';

Object.defineProperty(globalThis, 'crypto', { value: webcrypto, configurable: true });
const reference: Mission = {
 id: 'reference', name: 'U turn', vehicleId: '', origin: [491900,4290800], zone: 29, north: true, preset: 'custom', width: 60, height: 130, rotation: 0, speed: .3, count: 2, formation: [],
 segments: [
  {kind:'line',start:[0,0],end:[0,100],speed:.3,vehicle:-1},
  {kind:'arc',start:[0,100],center:[30,100],end:[60,100],direction:-1,speed:.3,vehicle:-1},
  {kind:'line',start:[60,100],end:[60,0],speed:.3,vehicle:-1},
 ],
};
const near = (a:number,b:number) => assert.ok(Math.abs(a-b)<1e-7, `${a} should equal ${b}`);
test('lateral offsets produce parallel legs and concentric U-turns with equal travel time',()=>{
 const outer=offsetCpfPath(reference,10,'outer'); const inner=offsetCpfPath(reference,-10,'inner');
 assert.deepEqual(outer.segments[0],{kind:'line',start:[-10,0],end:[-10,100],speed:.3,vehicle:-1});
 const arc=outer.segments[1];assert.equal(arc.kind,'arc');if(arc.kind!=='arc')return;
 assert.deepEqual(arc.center,[30,100]);assert.deepEqual(arc.start,[-10,100]);assert.deepEqual(arc.end,[70,100]);near(arc.speed,.4);
 const innerArc=inner.segments[1];if(innerArc.kind!=='arc')throw Error('Missing arc');near(innerArc.speed,.2);near(distance(innerArc.center,innerArc.start),20);
 near(missionStats(outer).seconds,missionStats(reference).seconds);near(missionStats(inner).seconds,missionStats(reference).seconds);
 assert.deepEqual(reference.segments[0].start,[0,0]); // Original saved geometry is immutable.
});
test('fleet generation keeps corresponding sections, continuity and nominal progress for every supported preset and heading',()=>{
 const base = newCpfReference(-9.1,38.7);
 for(const preset of ['lawnmower','lawnmower-inverted','racetrack','circle','eight'] as const){
  const mission=regenerate({...changePreset({...base,width:100,height:300,count:3},preset),rotation:57});
  const paths=generateCpfFleet({reference:mission,vehicleIds:['red0','yellow1','black2'],spacingM:10});
  assert.deepEqual(paths.map(p=>p.offsetM),[-10,0,10]);
  for(const {mission:path} of paths){
   assert.equal(path.segments.length,mission.segments.length);near(missionStats(path).seconds,missionStats(mission).seconds);
   for(let i=1;i<path.segments.length;i++){
    const a=path.segments[i-1],b=path.segments[i];if(a.kind==='point'||b.kind==='point')throw Error('Unexpected task');near(distance(a.end,b.start),0);
   }
  }
 }
 const rotated:Mission={...reference,segments:reference.segments.map(s=>s.kind==='point'?s:{...s,start:rotate(s.start,38),end:rotate(s.end,38),...(s.kind==='arc'?{center:rotate(s.center,38)}:{})})};
 const path=offsetCpfPath(rotated,10,'red0');const first=path.segments[0];if(first.kind==='point')throw Error('Unexpected task');near(distance(first.start,rotate([-10,0],38)),0);
});
test('invalid spacing and sharp/disconnected routes are rejected before creating upload geometry',()=>{
 assert.throws(()=>generateCpfFleet({reference,vehicleIds:['a','b','c'],spacingM:30}),/spacing is too large/);
 for(const spacingM of [0,-1,NaN,Infinity]) assert.throws(()=>generateCpfFleet({reference,vehicleIds:['a','b'],spacingM}),/positive/);
 const sharp:Mission={...reference,segments:[{kind:'line',start:[0,0],end:[10,0],speed:.3,vehicle:-1},{kind:'line',start:[10,0],end:[10,10],speed:.3,vehicle:-1}]};
 assert.throws(()=>offsetCpfPath(sharp,5,'a'),/smooth turns/);
 assert.throws(()=>generateCpfFleet({reference,vehicleIds:['a','a'],spacingM:10}),/different vehicles/);
});
test('generated missions upload exact absolute offsets and preserve per-turn speed profiles',()=>{
 const plan={reference:placeReferenceStart(reference,[500000,4200000]),vehicleIds:['a','b','c'],spacingM:10};
 const members=generateCpfFleet(plan).map(({mission})=>cpfMemberFromMission(mission));
 assert.ok(isCpfRequest({generation:'test',action:'upload',members}));
 assert.deepEqual(members[0].sections[0].start,[500010,4200000]);assert.deepEqual(members[2].sections[0].start,[499990,4200000]);
 near(members[0].sections[1].speed,.2);near(members[2].sections[1].speed,.4);
});
