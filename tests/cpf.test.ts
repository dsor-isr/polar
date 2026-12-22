import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { createCpfCoordinator } from '../server/cpfCoordinator';
import { PathFollowingBuffer } from '../server/pathFollowingBuffer';
import { isCpfRequest } from '../shared/cpf';
const section = { kind: 'line' as const, start: [491900,4290800], end: [491910,4290820], speed: .3 };
function setup() {
 const pf = new PathFollowingBuffer();
 pf.addMissionStatus('red0',{data:0}); pf.addMissionStatus('yellow1',{data:0});
 const calls: {name:string; args:unknown}[]=[];
 let reject='';
 const connection={hasVehicle:()=>true,callService:async(name:string,_type:string,args:unknown)=>{calls.push({name,args});return {success:!name.includes(reject || 'never-match')};}};
 return {pf,calls,run:createCpfCoordinator(()=>connection,pf),reject:(s:string)=>{reject=s;}};
}
test('CPF path preparation swaps UTM axes, preserves speed and never starts PF',async()=>{
 const s=setup();const results=await s.run({generation:s.pf.generationId,action:'upload',members:[{vehicleId:'red0',sections:[section]}]});
 assert.ok(results[0].success);assert.deepEqual(s.calls.map(c=>c.name),['/red0/ResetPath','/red0/SpawnLinePath','/red0/SetConstVdVehicle']);
 assert.deepEqual(s.calls[1].args,{start_point:[4290800,491900,0],end_point:[4290820,491910,0],ref_point:[0,0,0]});
 s.pf.addMissionStatus('red0',{data:6});s.calls.length=0;assert.equal((await s.run({generation:s.pf.generationId,action:'upload',members:[{vehicleId:'red0',sections:[section]}]}))[0].success,false);assert.equal(s.calls.length,0);
});
test('CPF uploads accept Idle and Waypoint and reject active or unknown modes without replacing a path', async () => {
 for (const mode of [0,4,6,3,-1,127,null]) {
  const s=setup();const id=mode===null?'unknown0':'red0';
  if(mode!==null)s.pf.addMissionStatus(id,{data:mode});
  const result=await s.run({generation:s.pf.generationId,action:'upload',members:[{vehicleId:id,sections:[section]}]});
  const allowed=mode===0||mode===4;
  assert.equal(result[0].success,allowed);
  assert.equal(s.calls.length,allowed?3:0);
  assert.equal(s.pf.snapshot(id).missionStatus,mode);
  assert.ok(s.calls.every(call=>!call.name.includes('path_following/')&&!call.name.includes('cpf/')));
 }
});
test('fleet launch waits for PF phase; failures prevent CPF start; stop still attempts both phases',async()=>{
 const s=setup();const request={generation:s.pf.generationId,action:'start-mission' as const,members:[{vehicleId:'red0',sections:[]},{vehicleId:'yellow1',sections:[]}]};
 s.reject('yellow1');const failed=await s.run(request);assert.equal(failed[1].success,false);assert.equal(failed[0].success,false);assert.match(failed[0].message,/CPF start skipped/);assert.equal(s.calls.length,2);
 s.reject('');s.calls.length=0;await s.run(request);assert.deepEqual(s.calls.map(c=>c.name),['/red0/path_following/Start','/yellow1/path_following/Start','/red0/cpf/Start','/yellow1/cpf/Start']);
 s.calls.length=0;s.reject('cpf/Stop');await s.run({...request,action:'stop-mission'});assert.equal(s.calls.length,4);
 await assert.rejects(s.run({...request,generation:'old'}),/source changed/);
});
test('fleet contract rejects duplicate targets, invalid topology and invalid geometry',()=>{
 const request={generation:'source',action:'upload',members:[{vehicleId:'red0',sections:[section]}]};assert.ok(isCpfRequest(request));assert.equal(isCpfRequest({...request,members:[...request.members,...request.members]}),false);assert.equal(isCpfRequest({...request,action:'fleet'}),false);assert.equal(isCpfRequest({...request,members:[{vehicleId:'red0',sections:[{...section,speed:NaN}]}]}),false);
});
test('fleet upload: removed vehicles leave, then every member joins in lane order before any path', async () => {
 const s=setup();s.pf.addMissionStatus('black2',{data:0});
 const fleet={name:'medusas',topology:[0,1,1,0],leave:['black2']};
 const members=[{vehicleId:'yellow1',sections:[section]},{vehicleId:'red0',sections:[section]}];
 const results=await s.run({generation:s.pf.generationId,action:'upload',members,fleet});
 assert.deepEqual(results.map(r=>[r.vehicleId,r.success]),[['yellow1',true],['red0',true],['black2',true]]);
 assert.deepEqual(s.calls.slice(0,3),[
  {name:'/black2/cpf/SetFleet',args:{fleet:'',members:[],adjacency_matrix:[]}},
  {name:'/yellow1/cpf/SetFleet',args:{fleet:'medusas',members:['yellow1','red0'],adjacency_matrix:[0,1,1,0]}},
  {name:'/red0/cpf/SetFleet',args:{fleet:'medusas',members:['yellow1','red0'],adjacency_matrix:[0,1,1,0]}}]);
 assert.equal(s.calls.filter(c=>c.name.endsWith('/ResetPath')).length,2);
 assert.ok(s.calls.slice(3).every(c=>!c.name.endsWith('/cpf/SetFleet')));
});
test('a fleet never changes under a running mission or while a vehicle cannot leave', async () => {
 const fleet={name:'medusas',topology:[0,1,1,0],leave:['black2']};
 const members=[{vehicleId:'red0',sections:[section]},{vehicleId:'yellow1',sections:[section]}];
 let s=setup();s.pf.addMissionStatus('black2',{data:6});
 let results=await s.run({generation:s.pf.generationId,action:'upload',members,fleet});
 assert.ok(results.every(r=>!r.success));assert.match(results[0].message,/Stop the mission on black2/);assert.equal(s.calls.length,0);
 s=setup();s.pf.addMissionStatus('red0',{data:6});
 results=await s.run({generation:s.pf.generationId,action:'upload',members,fleet});
 assert.equal(results[0].success,false);assert.equal(s.calls.length,0);
 s=setup();s.reject('black2/cpf/SetFleet');
 results=await s.run({generation:s.pf.generationId,action:'upload',members,fleet});
 assert.ok(results.every(r=>!r.success));assert.match(results[0].message,/Fleet not changed/);
 assert.deepEqual(s.calls.map(c=>c.name),['/black2/cpf/SetFleet']);
 // Applying a topology needs no idle vehicles: the CPF node accepts it during a mission.
 s=setup();s.pf.addMissionStatus('red0',{data:6});
 results=await s.run({generation:s.pf.generationId,action:'fleet',members:members.map(m=>({...m,sections:[]})),fleet:{...fleet,leave:[]}});
 assert.ok(results.every(r=>r.success));assert.deepEqual(s.calls.map(c=>c.name),['/red0/cpf/SetFleet','/yellow1/cpf/SetFleet']);
});
test('fleet contract needs a topic-safe name, two members, a matching topology and no member leaving',()=>{
 const members=[{vehicleId:'red0',sections:[]},{vehicleId:'yellow1',sections:[]}];
 const request={generation:'source',action:'fleet',members,fleet:{name:'fleet1',topology:[0,1,1,0],leave:['black2']}};
 assert.equal(isCpfRequest(request),true);
 assert.equal(isCpfRequest({...request,action:'upload',members:members.map(m=>({...m,sections:[section]}))}),true);
 for(const fleet of [{name:'1fleet'},{name:'my-fleet'},{name:''},{topology:[0,1,1]},{topology:[1,1,1,0]},{topology:[0,2,1,0]},{leave:['red0']},{leave:['black2','black2']}])
  assert.equal(isCpfRequest({...request,fleet:{...request.fleet,...fleet}}),false,JSON.stringify(fleet));
 assert.equal(isCpfRequest({...request,members:[members[0]],fleet:{...request.fleet,topology:[0]}}),false);
 assert.equal(isCpfRequest({...request,action:'start-cpf'}),false);
});
test('solo Survey path upload, PF start and PF stop work without a cooperative node', async () => {
 const s=setup();
 const request={generation:s.pf.generationId,members:[{vehicleId:'red0',sections:[section]}]};
 for(const action of ['upload','start-pf','stop-pf'] as const){
  assert.equal(isCpfRequest({...request,action}),true);
  assert.equal((await s.run({...request,action}))[0].success,true);
 }
 assert.deepEqual(s.calls.map(call=>call.name),['/red0/ResetPath','/red0/SpawnLinePath','/red0/SetConstVdVehicle','/red0/path_following/Start','/red0/path_following/Stop']);
});


test('CPF gains use atomic ROS double parameter updates while PF is active, with no mission commands',async()=>{
 const pf = new PathFollowingBuffer();pf.addMissionStatus('red0',{data:6});
 const calls: {name:string;type:string;args:unknown}[]=[];
 let response:unknown={result:{successful:true,reason:''}};
 const connection={hasVehicle:()=>true,callService:async(name:string,type:string,args:unknown)=>{calls.push({name,type,args});return response;}};
 const run=createCpfCoordinator(()=>connection,pf);
 const request={generation:pf.generationId,action:'gains' as const,members:[{vehicleId:'red0',sections:[]}],gains:{k_epsilon:.02}};
 assert.equal((await run(request))[0].success,true);
 assert.deepEqual(calls,[{name:'/red0/cpf/set_parameters_atomically',type:'rcl_interfaces/srv/SetParametersAtomically',args:{parameters:[{name:'gains.event_triggered.k_epsilon',value:{type:3,double_value:.02}}]}}]);
 response={result:{successful:false,reason:'Gain rejected'}};assert.match((await run(request))[0].message,/Gain rejected/);
 response={};assert.match((await run(request))[0].message,/may have executed/);
 assert.equal(pf.snapshot('red0').missionStatus,6);
 assert.equal(calls.length,3);
});
test('CPF gain patch contract accepts only edited, nonnegative finite known gains',()=>{
 const request={generation:'test',action:'gains',members:[{vehicleId:'red0',sections:[]}],gains:{k_epsilon:.02}};
 assert.equal(isCpfRequest(request),true);
 assert.equal(isCpfRequest({...request,gains:{c0:0,alpha:0}}),true);
 for(const gains of [{},{k_epsilon:-1},{alpha:Infinity},{c1:'0.1'},{local_timeout:3}])assert.equal(isCpfRequest({...request,gains}),false);
});

test('CPF parameter API serializes atomic updates, reads back actual gains and never replays after disconnect',async()=>{
 const { telemetryServer,waitFor }=await import('./fixtures/telemetryServer');
 const peer=await telemetryServer({pathFollowing:true});
 try {
  await waitFor(()=>peer.subscribed().size===9);
  peer.publish('/medusa02/mission_status',{data:6});
  const metadata=()=>fetch(`${peer.origin}/api/telemetry/vehicles/medusa02/path-following?metadata=1`).then(r=>r.json());
  await waitFor(async()=>(await metadata()).missionStatus===6);
  const state=await metadata();
  const body={generation:state.generation,action:'gains',members:[{vehicleId:'medusa02',sections:[]}],gains:{k_epsilon:.02}};
  const post=(value:unknown=body,origin=peer.origin)=>fetch(`${peer.origin}/api/telemetry/cpf`,{method:'POST',headers:{'Content-Type':'application/json',origin},body:JSON.stringify(value)});
  const calls=()=>peer.requests.filter(r=>r.service==='/medusa02/cpf/set_parameters_atomically');
  assert.equal((await post(body,'http://other.example')).status,403);
  assert.equal((await post({...body,gains:{local_timeout:3}})).status,400);
  const stale=await post({...body,generation:'old-source'});assert.notEqual(stale.status,200);assert.equal(calls().length,0);
  peer.setCpfGainResponse('hold');const first=post();await waitFor(()=>calls().length===1);
  assert.notEqual((await post()).status,200);assert.equal(calls().length,1);peer.releaseTune();
  const result=await first;assert.equal((await result.json()).results[0].success,true);
  assert.deepEqual(calls()[0].args,{parameters:[{name:'gains.event_triggered.k_epsilon',value:{type:3,double_value:.02}}]});
  const read=await fetch(`${peer.origin}/api/telemetry/cpf?vehicle=medusa02`).then(r=>r.json());
  assert.equal(read.parameters.values[0].double_value,.02);assert.equal(read.parameters.values[1].double_value,.001);
  assert.equal((await metadata()).missionStatus,6);
  peer.setCpfGainResponse('reject');const rejected=await post({...body,gains:{k_epsilon:.03}});
  const rejection=await rejected.json();assert.equal(rejection.results[0].success,false);assert.match(rejection.results[0].message,/Gain rejected/);
  peer.setCpfGainResponse('disconnect');const lost=await post({...body,gains:{k_epsilon:.04}});
  const uncertain=await lost.json();assert.equal(uncertain.results[0].success,false);assert.match(uncertain.results[0].message,/may have executed.*not be retried/);
  await waitFor(()=>peer.connections()===2 && peer.subscribed().size===9);
  assert.equal(calls().length,3);
 } finally {await peer.close();}
});
