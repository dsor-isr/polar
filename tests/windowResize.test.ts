import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { resizeWindow } from '../src/windows/windowResize';
import type { ResizeEdge } from '../src/windows/windowResize';

const edges: ResizeEdge[] = ['n','ne','e','se','s','sw','w','nw'];
const rect = { x: 100, y: 80, width: 400, height: 300 };
const bounds = { width: 1000, height: 800, minWidth: 200, minHeight: 150, padding: 8 };
test('all eight window handles move only their own edges and anchor the opposite side', () => {
 for (const edge of edges) {
  const next=resizeWindow(rect,edge,-40,-30,bounds);
  assert.equal(next.x,edge.includes('w')?60:100);
  assert.equal(next.y,edge.includes('n')?50:80);
  assert.equal(next.x+next.width,edge.includes('e')?460:500);
  assert.equal(next.y+next.height,edge.includes('s')?350:380);
 }
});
test('resizing never flips a window, crosses workspace bounds or violates achievable minimum dimensions', () => {
 for(const edge of edges)for(const delta of [-10000,10000]) {
  const next=resizeWindow(rect,edge,delta,delta,bounds);
  assert.ok(next.x>=8&&next.y>=8);
  assert.ok(next.x+next.width<=992&&next.y+next.height<=792);
  assert.ok(next.width>=200&&next.height>=150);
  if(edge.includes('w'))assert.equal(next.x+next.width,rect.x+rect.width);
  if(edge.includes('n'))assert.equal(next.y+next.height,rect.y+rect.height);
  if(edge.includes('e'))assert.equal(next.x,rect.x);
  if(edge.includes('s'))assert.equal(next.y,rect.y);
 }
});
test('small workspaces remain usable when the normal window minimum does not fit', () => {
 const small={x:8,y:8,width:220,height:180};
 for(const edge of edges) {
  const next=resizeWindow(small,edge,1000,1000,{width:236,height:196,minWidth:640,minHeight:300,padding:8});
  assert.deepEqual(next,small);
 }
});
