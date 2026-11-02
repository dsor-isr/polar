import { useEffect, useState } from 'react';
import { connectRosbridge } from './rosbridge';
import type { ConnectionStatus } from './rosbridge';
import { vehicleColor } from './vehicles';
import type { Vehicle } from './vehicles';

export function useRosVehicles(url: string, connectionAttempt: number) {
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [status, setStatus] = useState<ConnectionStatus>('disconnected');
  const [warning, setWarning] = useState<string | null>(null);
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    setVehicles([]);
    setWarning(null);
    setStatus('disconnected');
    const clock = setInterval(() => setNow(Date.now()), 1000);
    const disconnect = connectRosbridge(url, {
      onStatus: (nextStatus) => {
        setStatus(nextStatus);
        if (nextStatus !== 'connected') {
          setVehicles((current) => current.map((vehicle) => ({ ...vehicle, isDiscovered: false })));
        }
      },
      onWarning: setWarning,
      onDiscovery: (topics) => {
        setVehicles((current) => {
          const ids = new Set(topics.map(({ id }) => id));
          const next = current.map((vehicle) => ({ ...vehicle, isDiscovered: ids.has(vehicle.id) }));
          for (const { id } of topics) {
            if (!next.some((vehicle) => vehicle.id === id)) {
              next.push({ id, name: id, color: vehicleColor(id), navigation: null, lastReceivedAtMs: null, isDiscovered: true });
            }
          }
          return next;
        });
      },
      onNavigation: (id, navigation) => {
        const receivedAt = Date.now();
        setNow(receivedAt);
        setVehicles((current) => current.map((vehicle) => vehicle.id === id
          ? { ...vehicle, navigation, lastReceivedAtMs: receivedAt, isDiscovered: true }
          : vehicle));
      },
    });
    return () => { clearInterval(clock); disconnect(); };
  }, [url, connectionAttempt]);

  return { vehicles, status, warning, now };
}
