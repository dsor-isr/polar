import type { Page } from '@playwright/test';
import { testVehicles } from '../fixtures/vehicles';
import type { Vehicle } from '../../src/vehicles/vehicles';

// UI tests receive fixture data through the same WebSocket protocol as real ROS.
export async function installRosFixture(page: Page, vehicles: Vehicle[] = testVehicles) {
  await page.routeWebSocket('ws://127.0.0.1:9090', (socket) => {
    socket.onMessage((raw) => {
      const message = JSON.parse(raw.toString());
      if (message.op === 'call_service') {
        socket.send(JSON.stringify({ op: 'service_response', id: message.id, result: true, values: {
          topics: vehicles.map((vehicle) => `/${vehicle.id}/nav/filter/state`),
          types: vehicles.map(() => 'farol2_interfaces/msg/NavigationState'),
        } }));
      } else if (message.op === 'subscribe') {
        const vehicle = vehicles.find((entry) => `/${entry.id}/nav/filter/state` === message.topic);
        if (vehicle?.navigation) socket.send(JSON.stringify({ op: 'publish', topic: message.topic, msg: vehicle.navigation }));
      }
    });
  });
}
