import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { fitWindow, freeWindowSpace, placeWindow, tileTelemetryWindows, windowsOverlap } from '../src/windows/windowLayout';
import type { WindowRect } from '../src/windows/windowResize';

const area={x:32,y:0,width:1408,height:758};
const minimum={width:370,height:180};
test('new telemetry fills right-hand corners and further columns without overlap',()=>{
 const occupied:WindowRect[]=[];
 for(let i=0;i<6;i++){
  const next=placeWindow({width:370,height:340},area,occupied,minimum,'right');
  assert.ok(next);assert.ok(occupied.every(other=>!windowsOverlap(next,other)));
  assert.deepEqual({width:next.width,height:next.height},{width:370,height:340});occupied.push(next);
 }
 assert.equal(occupied[0].x+occupied[0].width,area.x+area.width-12);assert.equal(occupied[0].y,12);
 assert.equal(occupied[1].x,occupied[0].x);assert.equal(occupied[1].y+occupied[1].height,area.height-12);
 assert.ok(occupied[2].x<occupied[1].x);
});
test('saved positions are respected when free and collisions use another gap',()=>{
 const preferred={x:400,y:100},size={width:370,height:340};
 const first=placeWindow(size,area,[],minimum,'right',preferred);assert.deepEqual(first,{...preferred,...size});
 const second=placeWindow(size,area,[first!],minimum,'right',preferred);assert.ok(second);assert.equal(windowsOverlap(first!,second),false);
});
test('sidebar reservations clamp covered windows and leave already fitting windows unchanged',()=>{
 const reserved={x:280,y:0,width:1160,height:758};
 const left={x:44,y:12,width:370,height:340},right={...left,x:1058};
 const moved=fitWindow(left,reserved,minimum);assert.equal(moved.x,292);
 assert.deepEqual(fitWindow(right,reserved,minimum),right);
 const placed=placeWindow(left,reserved,[moved],minimum,'right',left);assert.ok(placed);assert.equal(windowsOverlap(placed,moved),false);
});
test('Arrange docks three telemetry windows in two right-hand columns using the whole available height',()=>{
 const area={x:32,y:0,width:1810,height:864};
 const tiles=tileTelemetryWindows(3,area,[]);assert.ok(tiles);
 assert.deepEqual(tiles,[
  {x:1472,y:0,width:370,height:432},
  {x:1472,y:432,width:370,height:432},
  {x:1102,y:0,width:370,height:432},
 ]);
 // Closing and reopening a docked tile keeps its saved size and zero-gap edges.
 assert.deepEqual(placeWindow(tiles[0],area,tiles.slice(1),minimum,'right',tiles[0]),tiles[0]);
});
test('Arrange fits phone columns, other floating windows and minimum-size limits',()=>{
 const planner={x:44,y:12,width:390,height:700};
 const tiles=tileTelemetryWindows(3,area,[planner]);assert.ok(tiles);
 for(const tile of tiles)assert.equal(windowsOverlap(tile,planner),false);
 const phone={x:32,y:0,width:358,height:650};
 const mobile=tileTelemetryWindows(3,phone,[]);assert.ok(mobile);
 assert.equal(mobile[0].width,358);assert.equal(mobile[0].height,650/3);
 assert.equal(mobile.at(-1)!.y+mobile.at(-1)!.height,650);
 assert.equal(tileTelemetryWindows(5,phone,[]),null);
 assert.equal(tileTelemetryWindows(1,{...phone,height:0},[]),null);
});
test('free rectangles avoid planners, partial overlap and obstacles crossing workspace edges',()=>{
 const occupied=[{x:44,y:12,width:390,height:700},{x:1058,y:12,width:370,height:340}];
 for(const rect of freeWindowSpace(area,occupied)){
  assert.ok(rect.x>=area.x+12&&rect.y>=12&&rect.x+rect.width<=area.x+area.width-12&&rect.y+rect.height<=area.height-12);
  assert.ok(occupied.every(other=>!windowsOverlap(rect,other)));
 }
 const next=placeWindow({width:370,height:340},area,occupied,minimum,'right');assert.ok(next);assert.equal(next.x,1058);assert.ok(next.y>352);
});
test('small workspaces and expanded windows fit achievable dimensions without off-screen controls',()=>{
 const phone={x:32,y:0,width:358,height:650};
 const next=placeWindow({width:1160,height:740},phone,[],{width:640,height:300},'center');assert.ok(next);
 assert.ok(next.x>=32&&next.x+next.width<=390&&next.y>=0&&next.y+next.height<=650);
 assert.equal(placeWindow({width:370,height:340},area,[{...area}],minimum,'right'),null);
});
