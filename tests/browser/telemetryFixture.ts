import { test as base } from '@playwright/test';
import { telemetryServer, waitFor } from '../fixtures/telemetryServer';
import { loopStatusFixture } from '../fixtures/telemetry';
import { testVehicles } from '../fixtures/vehicles';

type TestTelemetry = Awaited<ReturnType<typeof telemetryServer>> & { pause: () => void };
export const test = base.extend<{ telemetry: TestTelemetry; pathFollowing: boolean }>({
  pathFollowing: [false, { option: true }],
  telemetry: [async ({ context, pathFollowing }, use) => {
    const harness = await telemetryServer({ pathFollowing });
    await waitFor(() => harness.subscribed().size === (pathFollowing ? 9 : 7));
    let tick = 0;
    const timer = setInterval(() => {
      harness.publish('/medusa02/inner_loop/status', loopStatusFixture);
      const base = testVehicles[1].navigation!;
      harness.publish('/medusa02/nav/filter/state', { ...base, depth: 2 + Math.sin(tick / 9) * .12,
        header: { ...base.header, stamp: { sec: Math.floor(tick / 10), nanosec: tick % 10 * 1e8 } },
        velocity_through_water: { x: 1 + Math.sin(tick / 9) * .12, y: .3, z: .1 } });
      harness.publish('/medusa02/inner_loop/ref/velocity', { x: 1, y: .3, z: .1 });
      harness.publish('/medusa02/inner_loop/ref/attitude', { x: 0, y: 0, z: 135 });
      harness.publish('/medusa02/inner_loop/ref/angular_velocity', { x: 0, y: 0, z: 0 });
      harness.publish('/medusa02/inner_loop/ref/depth', { data: 2 });
      harness.publish('/medusa02/inner_loop/ref/altitude', { data: 5 });
      const pf = harness.pfState();
      if (pathFollowing && pf.mission === 6) harness.publish('/medusa02/path_following/debug', {
        algorithm: pf.method, cross_track_error: Math.sin(tick / 9), along_track_error: Math.cos(tick / 12) * .5,
        yaw: Math.PI / 2 + Math.sin(tick / 15) * .1, psi: Math.PI / 2, gamma: tick / 100,
      });
      tick++;
    }, 100);
    // Both browsers use the actual shared GCS API/collector, with an isolated ROS peer.
    await context.route('**/api/telemetry/**', async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      const response = await route.fetch({ url: harness.origin + url.pathname + url.search, headers: { ...request.headers(), origin: harness.origin, host: new URL(harness.origin).host } });
      await route.fulfill({ response });
    });
    try { await use({ ...harness, pause: () => clearInterval(timer) }); }
    finally {
      clearInterval(timer);
      await Promise.all(context.pages().map((page) => page.close()));
      await harness.close();
    }
  }, { auto: true }],
});
