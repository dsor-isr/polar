import { expect, test } from '@playwright/test';
import type { Locator } from '@playwright/test';
import { installRosFixture } from './rosFixture';

test.beforeEach(async ({ page }) => { await installRosFixture(page); });

test('new telemetry uses free right-hand corners and Arrange restores a non-overlapping layout', async ({ page }) => {
  await page.goto('/');
  const panels: Locator[]=[];
  for(const id of ['medusa01','medusa02','medusa03']){
    await page.getByRole('button',{name:`Select ${id} on map`,exact:true}).click();
    const panel=page.getByRole('region',{name:`Telemetry for ${id}`,exact:true});panels.push(panel);
    await panel.getByRole('button',{name:'Pin vehicle telemetry',exact:true}).click();
  }
  const area=(await page.locator('.window-workspace').boundingBox())!;
  const bounds=await Promise.all(panels.map(async panel=>(await panel.boundingBox())!));
  expect(bounds[0].x+bounds[0].width).toBeCloseTo(area.x+area.width-12,0);
  expect(bounds[0].y).toBeCloseTo(area.y+12,0);
  expect(bounds[1].x).toBe(bounds[0].x);
  expect(bounds[1].y+bounds[1].height).toBeCloseTo(area.y+area.height-12,0);
  expect(bounds[2].x).toBeLessThan(bounds[0].x);
  const overlap=(a:typeof area,b:typeof area)=>a.x<b.x+b.width&&a.x+a.width>b.x&&a.y<b.y+b.height&&a.y+a.height>b.y;
  for(let i=0;i<bounds.length;i++)for(let j=i+1;j<bounds.length;j++)expect(overlap(bounds[i],bounds[j])).toBe(false);
  const handle=(await panels[2].getByRole('button',{name:'Move vehicle telemetry',exact:true}).boundingBox())!;
  await page.mouse.move(handle.x+7,handle.y+7);await page.mouse.down();
  await page.mouse.move(handle.x+7+bounds[0].x-bounds[2].x,handle.y+7+bounds[0].y-bounds[2].y,{steps:6});await page.mouse.up();
  await page.getByRole('button',{name:'Arrange windows',exact:true}).click();
  const arranged=await Promise.all(panels.map(async panel=>(await panel.boundingBox())!));
  for(let i=0;i<arranged.length;i++)for(let j=i+1;j<arranged.length;j++)expect(overlap(arranged[i],arranged[j])).toBe(false);
  const docked=[...arranged].sort((a,b)=>b.x-a.x||a.y-b.y);
  expect(docked[0].x+docked[0].width).toBeCloseTo(area.x+area.width,0);
  expect(docked[0].y).toBeCloseTo(area.y,0);
  expect(docked[0].height).toBeCloseTo(area.height/2,0);
  expect(docked[1].y).toBeCloseTo(area.y+area.height/2,0);
  expect(docked[1].y+docked[1].height).toBeCloseTo(area.y+area.height,0);
  expect(docked[2].x+docked[2].width).toBeCloseTo(docked[0].x,0);
  for(const panel of panels)await expect(panel.getByRole('button',{name:'Pin vehicle telemetry',exact:true})).toHaveAttribute('aria-pressed','true');
  await page.screenshot({path:'/tmp/polar-window-arranged.png'});
  const saved=await panels[0].boundingBox();
  await panels[0].getByRole('button',{name:'Close vehicle telemetry',exact:true}).click();
  await page.getByRole('button',{name:'Select medusa01 on map',exact:true}).click();
  await expect.poll(()=>panels[0].boundingBox()).toEqual(saved);
  for(const panel of panels.slice(1))await panel.getByRole('button',{name:'Close vehicle telemetry',exact:true}).click();
  await page.getByRole('button',{name:'Arrange windows',exact:true}).click();
  const single=(await panels[0].boundingBox())!;
  expect(single.y).toBe(area.y);expect(single.height).toBe(area.height);
});

test('opening the sidebar moves covered windows into free space without panning the map', async ({ page }) => {
  await page.goto('/');await page.getByRole('button',{name:'Select medusa02 on map',exact:true}).click();
  const panel=page.getByRole('region',{name:'Telemetry for medusa02',exact:true});
  await panel.getByRole('button',{name:'Pin vehicle telemetry',exact:true}).click();
  const before=(await panel.boundingBox())!,handle=(await panel.getByRole('button',{name:'Move vehicle telemetry',exact:true}).boundingBox())!;
  await page.mouse.move(handle.x+7,handle.y+7);await page.mouse.down();await page.mouse.move(handle.x+7+60-before.x,handle.y+7+35,{steps:6});await page.mouse.up();
  expect((await panel.boundingBox())!.x).toBeCloseTo(60,0);
  const map=page.getByRole('region',{name:/^Interactive map/}),marker=page.getByRole('button',{name:'Select medusa01 on map',exact:true});
  const mapBefore=await map.boundingBox(),markerBefore=await marker.boundingBox();
  await page.getByRole('button',{name:'Open sidebar',exact:true}).click();
  const free=(await page.locator('.window-workspace').boundingBox())!;
  await expect.poll(async()=>(await panel.boundingBox())!.x).toBeGreaterThanOrEqual(free.x);
  const side=(await page.getByRole('complementary',{name:'Workspace sidebar'}).boundingBox())!;
  expect((await panel.boundingBox())!.x).toBeGreaterThanOrEqual(side.x+side.width);
  expect(await map.boundingBox()).toEqual(mapBefore);expect(await marker.boundingBox()).toEqual(markerBefore);
  await page.waitForTimeout(220);
  await page.screenshot({path:'/tmp/polar-window-sidebar-reserved.png'});
  const shifted=await panel.boundingBox();await page.getByRole('button',{name:'Close sidebar',exact:true}).click();
  await expect.poll(()=>panel.boundingBox()).toEqual(shifted);
});

test('compact telemetry resizes from every side, anchors opposite edges and remembers width and height', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button',{name:'Select medusa02 on map',exact:true}).click();
  const panel=page.getByRole('region',{name:'Telemetry for medusa02',exact:true});
  for(const [edge,dx,dy] of [['w',-80,0],['n',0,-8],['e',-30,0],['s',0,-40],['nw',20,15]] as const) {
    const before=(await panel.boundingBox())!;
    const handle=(await panel.locator(`[data-resize-edge="${edge}"]`).boundingBox())!;
    await page.mouse.move(handle.x+handle.width/2,handle.y+handle.height/2);await page.mouse.down();
    await page.mouse.move(handle.x+handle.width/2+dx,handle.y+handle.height/2+dy,{steps:6});await page.mouse.up();
    const after=(await panel.boundingBox())!;
    if(edge.includes('w')){expect(after.x).toBeCloseTo(before.x+dx,0);expect(after.x+after.width).toBeCloseTo(before.x+before.width,0);}
    else expect(after.x).toBe(before.x);
    if(edge.includes('n')){expect(after.y).toBeCloseTo(before.y+dy,0);expect(after.y+after.height).toBeCloseTo(before.y+before.height,0);}
    else expect(after.y).toBe(before.y);
    if(edge==='e')expect(after.width).toBeCloseTo(before.width+dx,0);
    if(edge==='s')expect(after.height).toBeCloseTo(before.height+dy,0);
  }
  const saved=(await panel.boundingBox())!;
  const handle=(await panel.locator('[data-resize-edge="e"]').boundingBox())!;
  await page.mouse.move(handle.x+3,handle.y+40);await page.mouse.down();await page.mouse.move(handle.x+33,handle.y+40,{steps:3});
  await page.keyboard.press('Escape');await page.mouse.up();await expect(panel).toBeVisible();expect(await panel.boundingBox()).toEqual(saved);
  await panel.getByRole('button',{name:'Close vehicle telemetry',exact:true}).click();
  await page.getByRole('button',{name:'Select medusa02 on map',exact:true}).click();
  await expect.poll(()=>panel.boundingBox()).toEqual(saved);
  await page.screenshot({path:'/tmp/polar-window-edge-resize.png'});
});

test('map markers select vehicles and display their telemetry', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/');
  await expect(page.getByLabel('Data source', { exact: true })).toHaveCount(0);
  await expect(page.getByRole('complementary', { name: 'Workspace sidebar' })).not.toBeVisible();
  await expect(page.getByRole('button', { name: /Select medusa\d+ on map/ })).toHaveCount(3);

  await page.getByRole('button', { name: 'Select medusa02 on map' }).click();
  await expect(page.getByRole('complementary', { name: 'Workspace sidebar' })).not.toBeVisible();
  const details = page.getByRole('region', { name: 'Telemetry for medusa02', exact: true });
  await expect(details.getByRole('heading', { name: 'medusa02' })).toBeVisible();
  await expect(details).toContainText('38.70000° N');
  await expect(details).toContainText('9.13500° W');
  await expect(details).toContainText('0.90 m/s');
  await expect(details).toContainText('135.0°');
  await expect(page.getByRole('button', { name: 'Select medusa02 on map' })).toHaveAttribute('aria-pressed', 'true');

  await page.getByRole('button', { name: 'Select medusa03 on map' }).click();
  const third = page.getByRole('region', { name: 'Telemetry for medusa03', exact: true });
  await expect(third.getByRole('heading', { name: 'medusa03' })).toBeVisible();
  await expect(third).toContainText('1.80 m/s');
  await expect(third).toContainText('270.0°');
  await expect(details).toContainText('0.90 m/s');
  await expect(page.getByRole('button', { name: 'Select medusa02 on map' })).toHaveAttribute('aria-pressed', 'false');
  expect(errors).toEqual([]);
  await page.screenshot({ path: '/tmp/polar-vehicles-desktop.png' });
});

test('vehicle list supports keyboard selection on small screens', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await page.getByRole('button', { name: 'Open sidebar' }).click();
  const panel = page.getByRole('complementary', { name: 'Workspace sidebar' });
  const button = panel.getByRole('button', { name: /^medusa01\b/ });
  await button.focus();
  await page.keyboard.press('Enter');
  await expect(panel).not.toBeVisible();
  const telemetry = page.getByRole('region', { name: 'Telemetry for medusa01', exact: true });
  await expect(telemetry.getByRole('heading', { name: 'medusa01' })).toBeVisible();
  const speed = telemetry.getByRole('region', { name: 'Overview', exact: true }).getByText('1.40 m/s', { exact: true });
  await expect(speed).toBeVisible();
  const speedBounds = await speed.boundingBox();
  const cardBounds = await telemetry.boundingBox();
  expect(speedBounds!.y + speedBounds!.height).toBeLessThanOrEqual(cardBounds!.y + cardBounds!.height);
  await expect(page.getByRole('button', { name: 'Select medusa01 on map' })).toHaveAttribute('aria-pressed', 'true');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: '/tmp/polar-vehicles-mobile.png' });
});

test('telemetry shows all navigation groups and scrolls without hiding window controls', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Select medusa02 on map' }).click();
  const telemetry = page.getByRole('region', { name: 'Telemetry for medusa02', exact: true });
  for (const name of ['Overview', 'Position & vertical references', 'Velocity over ground · body', 'Velocity through water · body', 'Attitude & angular velocity', 'Current · NED', 'Actuators', 'Message & reception']) {
    await expect(telemetry.getByRole('region', { name, exact: true })).toBeAttached();
  }
  const headerBefore = (await page.getByRole('region', { name: 'Telemetry for medusa02', exact: true }).getByRole('button', { name: 'Move vehicle telemetry' }).boundingBox())!;
  await telemetry.getByText('Stamp · nanoseconds', { exact: true }).scrollIntoViewIfNeeded();
  await expect(telemetry.getByText('medusa02/navigation_ned', { exact: true })).toBeInViewport();
  await expect(page.getByRole('region', { name: 'Telemetry for medusa02', exact: true }).getByRole('button', { name: 'Close vehicle telemetry' })).toBeInViewport();
  expect((await page.getByRole('region', { name: 'Telemetry for medusa02', exact: true }).getByRole('button', { name: 'Move vehicle telemetry' }).boundingBox())!.y).toBe(headerBefore.y);
  await telemetry.getByRole('region', { name: 'Actuators', exact: true }).scrollIntoViewIfNeeded();
  await expect(telemetry.getByText('Thruster 2', { exact: true })).toBeInViewport();
  await expect(telemetry.getByText('Control surface 2 angle', { exact: true })).toBeInViewport();
  await page.screenshot({ path: '/tmp/polar-full-telemetry.png' });
});

test('vehicle list and telemetry open and close independently', async ({ page }) => {
  await page.goto('/');
  const map = page.getByRole('region', { name: /^Interactive map/ });
  const fullWidth = (await map.boundingBox())!.width;
  await page.getByRole('button', { name: 'Select medusa02 on map' }).click();
  const telemetry = page.getByRole('region', { name: 'Telemetry for medusa02', exact: true });
  await expect(telemetry).toContainText('medusa02');
  await expect.poll(async () => (await map.boundingBox())!.width).toBe(fullWidth);
  await expect(page.getByRole('button', { name: 'Open sidebar' })).toHaveAttribute('aria-expanded', 'false');
  await page.getByRole('button', { name: 'Open sidebar' }).click();
  await expect(page.getByRole('button', { name: 'Close sidebar' })).toHaveAttribute('aria-expanded', 'true');
  await expect.poll(async () => (await map.boundingBox())!.width).toBe(fullWidth);

  await page.getByRole('button', { name: 'Close sidebar' }).click();
  await expect(page.getByRole('complementary', { name: 'Workspace sidebar' })).not.toBeVisible();
  await expect.poll(async () => (await map.boundingBox())!.width).toBe(fullWidth);
  await expect(telemetry).toContainText('medusa02');
  await expect(page.getByRole('button', { name: 'Select medusa02 on map' })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Open sidebar' }).click();
  await page.getByRole('region', { name: 'Telemetry for medusa02', exact: true }).getByRole('button', { name: 'Close vehicle telemetry' }).click();
  await expect(telemetry).not.toBeVisible();
  const list = page.getByRole('complementary', { name: 'Workspace sidebar' });
  await expect(list).toBeVisible();
  await expect(list.getByRole('button', { name: /^medusa02\b/ })).toHaveAttribute('aria-pressed', 'true');
  await list.getByRole('button', { name: /^medusa03\b/ }).click();
  const third = page.getByRole('region', { name: 'Telemetry for medusa03', exact: true });
  await expect(third).toContainText('medusa03');
  await expect(list.getByRole('region', { name: /^Telemetry for/ })).toHaveCount(0);
  const listBounds = (await list.boundingBox())!;
  const mapBounds = (await map.boundingBox())!;
  const telemetryBounds = (await third.boundingBox())!;
  expect(listBounds.x).toBe(mapBounds.x);
  expect(listBounds.x + listBounds.width).toBeLessThan(mapBounds.x + mapBounds.width);
  expect(telemetryBounds.x).toBeGreaterThanOrEqual(mapBounds.x);
  expect(telemetryBounds.x + telemetryBounds.width).toBeLessThanOrEqual(mapBounds.x + mapBounds.width);
  expect(listBounds.y).toBe(mapBounds.y);
  expect(telemetryBounds.height).toBeLessThan(mapBounds.height);
  await page.screenshot({ path: '/tmp/polar-separate-panels.png' });
});

test('sidebar reserves window area without moving the map or right-docked windows', async ({ page }) => {
  await page.goto('/');
  const map = page.getByRole('region', { name: /^Interactive map/ });
  const second = page.getByRole('region', { name: 'Telemetry for medusa02', exact: true });
  const third = page.getByRole('region', { name: 'Telemetry for medusa03', exact: true });
  await page.getByRole('button', { name: 'Select medusa02 on map' }).click();
  await second.getByRole('button', { name: 'Pin vehicle telemetry' }).click();
  await page.getByRole('button', { name: 'Select medusa03 on map' }).click();
  await third.getByRole('button', { name: 'Pin vehicle telemetry' }).click();
  const firstMarker = page.getByRole('button', { name: 'Select medusa01 on map' });
  const mapBefore = await map.boundingBox();
  const toggle=(await page.getByRole('button',{name:'Open sidebar',exact:true}).boundingBox())!;
  expect(toggle.y).toBeGreaterThan(mapBefore!.y+mapBefore!.height*.8);
  const markerBefore = await firstMarker.boundingBox();
  const secondBefore = await second.boundingBox();
  const thirdBefore = await third.boundingBox();

  for (let cycle = 0; cycle < 2; cycle++) {
    await page.getByRole('button', { name: 'Open sidebar' }).click();
    await page.waitForTimeout(220);
    const sidebar=page.getByRole('complementary',{name:'Workspace sidebar'});
    await expect(sidebar).toBeVisible();
    const close=(await sidebar.getByRole('button',{name:'Close sidebar',exact:true}).boundingBox())!;
    const settings=(await sidebar.getByRole('button',{name:'Settings',exact:true}).boundingBox())!;
    const side=(await sidebar.boundingBox())!;
    expect(close.x).toBeGreaterThanOrEqual(settings.x+settings.width);
    expect(close.y).toBeCloseTo(settings.y,0);
    expect(close.x+close.width).toBeLessThan(side.x+side.width);
    expect(await map.boundingBox()).toEqual(mapBefore);
    expect(await firstMarker.boundingBox()).toEqual(markerBefore);
    expect(await second.boundingBox()).toEqual(secondBefore);
    expect(await third.boundingBox()).toEqual(thirdBefore);
    await page.getByRole('button', { name: 'Close sidebar' }).click();
    await page.waitForTimeout(220);
    expect(await map.boundingBox()).toEqual(mapBefore);
    expect(await firstMarker.boundingBox()).toEqual(markerBefore);
    expect(await second.boundingBox()).toEqual(secondBefore);
    expect(await third.boundingBox()).toEqual(thirdBefore);
    await expect(page.locator('#workspace-sidebar')).toHaveAttribute('inert', '');
    await expect(page.getByRole('button',{name:'Open sidebar',exact:true})).toBeFocused();
  }
  await page.screenshot({ path: '/tmp/polar-sidebar-hidden.png' });
  await page.getByRole('button', { name: 'Open sidebar' }).click();
  await page.waitForTimeout(220);
  await page.screenshot({ path: '/tmp/polar-sidebar-overlay.png' });
});

test('telemetry drags over the map and stays reachable after resizing', async ({ page }) => {
  await page.goto('/');
  const map = page.getByRole('region', { name: /^Interactive map/ });
  const originalMap = (await map.boundingBox())!;
  await page.getByRole('button', { name: 'Select medusa02 on map' }).click();
  const telemetry = page.getByRole('region', { name: 'Telemetry for medusa02', exact: true });
  const handle = page.getByRole('region', { name: 'Telemetry for medusa02', exact: true }).getByRole('button', { name: 'Move vehicle telemetry' });
  const before = (await telemetry.boundingBox())!;
  const grip = (await handle.boundingBox())!;
  const marker = page.getByRole('button', { name: 'Select medusa01 on map' });
  const markerBefore = (await marker.boundingBox())!;
  await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
  await page.mouse.down();
  await page.mouse.move(grip.x + grip.width / 2 - 200, grip.y + grip.height / 2 + 100, { steps: 10 });
  await page.mouse.up();
  await expect.poll(async () => Math.round((await telemetry.boundingBox())!.x)).toBe(Math.round(before.x - 200));
  await expect.poll(async () => Math.round((await telemetry.boundingBox())!.y)).toBe(Math.round(before.y + 100));
  expect((await marker.boundingBox())!.x).toBe(markerBefore.x);
  expect((await map.boundingBox())!.width).toBe(originalMap.width);

  await handle.focus();
  await page.keyboard.press('ArrowLeft');
  await expect.poll(async () => Math.round((await telemetry.boundingBox())!.x)).toBe(Math.round(before.x - 220));
  await page.getByRole('button', { name: 'Open sidebar' }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(telemetry).not.toBeVisible();
  await page.getByRole('button', { name: 'Close sidebar' }).click();
  await expect.poll(async () => {
    const card = (await telemetry.boundingBox())!;
    const bounds = (await map.boundingBox())!;
    return card.x >= bounds.x && card.y >= bounds.y && card.x + card.width <= bounds.x + bounds.width && card.y + card.height <= bounds.y + bounds.height;
  }).toBe(true);
  await expect(page.getByRole('region', { name: 'Telemetry for medusa02', exact: true }).getByRole('button', { name: 'Close vehicle telemetry' })).toBeInViewport();
  await page.screenshot({ path: '/tmp/polar-floating-telemetry-mobile.png' });
});

test('bottom grip resizes telemetry height without moving it or panning the map', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Select medusa02 on map' }).click();
  const telemetry = page.getByRole('region', { name: 'Telemetry for medusa02', exact: true });
  const grip = page.getByRole('region', { name: 'Telemetry for medusa02', exact: true }).getByRole('button', { name: 'Resize vehicle telemetry height' });
  const marker = page.getByRole('button', { name: 'Select medusa01 on map' });
  const markerBefore = (await marker.boundingBox())!;
  const before = (await telemetry.boundingBox())!;
  const handle = (await grip.boundingBox())!;
  await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
  await page.mouse.down();
  await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2 + 120, { steps: 10 });
  await page.mouse.up();
  await expect.poll(async () => (await telemetry.boundingBox())!.height).toBe(before.height + 120);
  const expanded = (await telemetry.boundingBox())!;
  expect(expanded.x).toBe(before.x);
  expect(expanded.y).toBe(before.y);
  expect(expanded.width).toBe(before.width);
  expect((await marker.boundingBox())!.x).toBe(markerBefore.x);

  await grip.focus();
  await page.keyboard.press('ArrowUp');
  await expect.poll(async () => (await telemetry.boundingBox())!.height).toBe(before.height + 100);
  await page.getByRole('button', { name: 'Select medusa03 on map' }).click();
  await expect.poll(async () => (await telemetry.boundingBox())!.height).toBe(before.height + 100);

  await grip.focus();
  const lowerGrip = (await grip.boundingBox())!;
  await page.mouse.move(lowerGrip.x + lowerGrip.width / 2, lowerGrip.y + 7);
  await page.mouse.down();
  await page.mouse.move(lowerGrip.x + lowerGrip.width / 2, 1500, { steps: 10 });
  await page.mouse.up();
  const map = (await page.getByRole('region', { name: /^Interactive map/ }).boundingBox())!;
  const bounded = (await telemetry.boundingBox())!;
  expect(bounded.y + bounded.height).toBeLessThanOrEqual(map.y + map.height);
  await expect(page.getByRole('region', { name: 'Telemetry for medusa02', exact: true }).getByRole('button', { name: 'Close vehicle telemetry' })).toBeInViewport();
  await page.screenshot({ path: '/tmp/polar-resized-telemetry.png' });
});

test('each vehicle remembers its own telemetry layout across closing and page reload', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Open sidebar' }).click();
  const list = page.getByRole('complementary', { name: 'Workspace sidebar' });
  const first = page.getByRole('region', { name: 'Telemetry for medusa02', exact: true });
  const second = page.getByRole('region', { name: 'Telemetry for medusa03', exact: true });
  await list.getByRole('button', { name: /^medusa02\b/ }).click();
  const firstHeight = (await first.boundingBox())!.height;
  await first.getByRole('button', { name: 'Move vehicle telemetry' }).focus();
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowDown');
  await first.getByRole('button', { name: 'Resize vehicle telemetry height' }).focus();
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('ArrowUp');
  await expect.poll(async () => (await first.boundingBox())!.height).toBe(firstHeight - 40);
  const firstLayout = (await first.boundingBox())!;
  await expect.poll(async () => page.evaluate(() => JSON.parse(localStorage.getItem('polar.telemetry-window.v2:medusa02')!).height)).toBe(firstHeight - 40);
  await first.getByRole('button', { name: 'Close vehicle telemetry' }).click();

  await list.getByRole('button', { name: /^medusa03\b/ }).click();
  const secondHeight = (await second.boundingBox())!.height;
  await second.getByRole('button', { name: 'Resize vehicle telemetry height' }).focus();
  await page.keyboard.press('ArrowUp');
  await expect.poll(async () => (await second.boundingBox())!.height).toBe(secondHeight - 20);
  const secondLayout = (await second.boundingBox())!;
  await second.getByRole('button', { name: 'Close vehicle telemetry' }).click();
  await list.getByRole('button', { name: /^medusa02\b/ }).click();
  await expect.poll(async () => await first.boundingBox()).toEqual(firstLayout);

  await page.reload();
  await page.getByRole('button', { name: 'Open sidebar' }).click();
  await list.getByRole('button', { name: /^medusa03\b/ }).click();
  await expect.poll(async () => await second.boundingBox()).toEqual(secondLayout);
  await page.screenshot({ path: '/tmp/polar-remembered-telemetry.png' });
});

test('invalid saved telemetry layout falls back to a reachable window', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('polar.telemetry-window.v2:medusa02', 'invalid JSON'));
  await page.goto('/');
  await page.getByRole('button', { name: 'Select medusa02 on map' }).click();
  await expect(page.getByRole('region', { name: 'Telemetry for medusa02', exact: true }).getByRole('button', { name: 'Close vehicle telemetry' })).toBeInViewport();
  await expect(page.getByRole('region', { name: 'Telemetry for medusa02', exact: true })).toContainText('medusa02');
});

test('pinned windows stay open while empty map clicks dismiss unpinned windows', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Select medusa02 on map' }).click();
  const second = page.getByRole('region', { name: 'Telemetry for medusa02', exact: true });
  await second.getByRole('button', { name: 'Pin vehicle telemetry' }).click();
  await expect(second.getByRole('button', { name: 'Pin vehicle telemetry' })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Select medusa03 on map' }).click();
  const third = page.getByRole('region', { name: 'Telemetry for medusa03', exact: true });
  await expect(second).toBeVisible();
  await expect(third).toBeVisible();
  await page.getByRole('button', { name: 'Select medusa02 on map' }).click();
  await expect(second).toHaveCount(1);
  expect(Number(await second.evaluate((element) => getComputedStyle(element).zIndex))).toBeGreaterThan(Number(await third.evaluate((element) => getComputedStyle(element).zIndex)));

  const map = page.getByRole('region', { name: /^Interactive map/ });
  const bounds = (await map.boundingBox())!;
  const markerBeforeDismiss = (await page.getByRole('button', { name: 'Select medusa02 on map' }).boundingBox())!;
  await page.mouse.click(bounds.x + 40, bounds.y + 40);
  await expect(third).toHaveCount(0);
  await expect(second).toBeVisible();
  await page.waitForTimeout(300);
  expect((await page.getByRole('button', { name: 'Select medusa02 on map' }).boundingBox())!.x).toBe(markerBeforeDismiss.x);
  await second.getByRole('button', { name: 'Pin vehicle telemetry' }).click();
  await expect(second.getByRole('button', { name: 'Pin vehicle telemetry' })).toHaveAttribute('aria-pressed', 'false');
  await page.waitForTimeout(300); // A second single click, not the map's double-click zoom gesture.
  await page.mouse.click(bounds.x + 40, bounds.y + 40);
  await expect(second).toHaveCount(0);

  await page.getByRole('button', { name: 'Select medusa02 on map' }).click();
  await page.getByRole('button', { name: 'Select medusa03 on map' }).click();
  await page.mouse.move(bounds.x + 40, bounds.y + 60);
  await page.mouse.down();
  await page.mouse.move(bounds.x + 140, bounds.y + 100, { steps: 10 });
  await page.mouse.up();
  await page.waitForTimeout(300);
  await expect(second).toBeVisible();
  await expect(third).toBeVisible();
  await page.mouse.wheel(0, -200);
  await page.waitForTimeout(400);
  await expect(second).toBeVisible();
  await expect(third).toBeVisible();
  await third.getByRole('button', { name: 'Pin vehicle telemetry' }).click();
  await second.getByRole('button', { name: 'Move vehicle telemetry' }).focus();
  for (let step = 0; step < 20; step++) await page.keyboard.press('ArrowLeft');
  await page.screenshot({ path: '/tmp/polar-multiple-telemetry.png' });
  await second.getByRole('button', { name: 'Close vehicle telemetry' }).click();
  await expect(second).toHaveCount(0);
  await expect(third).toBeVisible();
});
