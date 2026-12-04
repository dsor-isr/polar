import { useEffect, useRef, useState } from 'react';
import { connectRosbridge } from './rosbridge';
import { exportMissionText } from '../missions/missionFiles';
import type { Mission } from '../missions/missions';
import { waypointTarget } from '../vehicles/vehicleCommands';
import { isRecord } from '../vehicles/navigation';
import { vehicleStatus } from '../vehicles/vehicles';
import type { RosbridgeConnection } from './rosbridge';
import type { ConnectionStatus } from './rosbridge';
import { vehicleColor } from '../vehicles/vehicles';
import type { Vehicle } from '../vehicles/vehicles';
import { appendTrail, emptyTrail } from '../trails/trails';
import type { Trail } from '../trails/trails';
import { loadTrail, saveTrail } from '../trails/trailStorage';

export function useRosVehicles(url: string, connectionAttempt: number, trailPointLimit: number) {
  const limitRef = useRef(trailPointLimit);
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [status, setStatus] = useState<ConnectionStatus>('disconnected');
  const [warning, setWarning] = useState<string | null>(null);
  const [now, setNow] = useState(Date.now());
  const [trailWarning, setTrailWarning] = useState<string | null>(null);
  const connectionRef = useRef<RosbridgeConnection | null>(null);
  const lastMissionSentRef = useRef(0);
  const commandPendingRef = useRef(false);
  const commandGenerationRef = useRef(0);
  const waypointGenerationRef = useRef(0);
  const [waypoints, setWaypoints] = useState<Record<string, { longitude: number; latitude: number }>>({});
  const [commandPending, setCommandPending] = useState(false);
  const [commandNotice, setCommandNotice] = useState<{ text: string; error: boolean } | null>(null);
  const controlsRef = useRef<{ toggle: (id: string) => void; clear: (id: string) => void; clearAll: (removed: Set<string>) => void; resize: (limit: number) => void } | null>(null);

  useEffect(() => {
    if (!commandNotice || commandPending) return;
    const timer = setTimeout(() => setCommandNotice(null), 5000);
    return () => clearTimeout(timer);
  }, [commandNotice, commandPending]);

  useEffect(() => {
    commandGenerationRef.current++;
    commandPendingRef.current = false;
    setCommandPending(false);
    setCommandNotice(null);
    setWaypoints({});
    setVehicles([]);
    setWarning(null);
    setStatus('disconnected');
    setTrailWarning(null);
    let active = true;
    const histories = new Map<string, Trail>();
    const loading = new Set<string>();
    const ready = new Set<string>();
    const dirty = new Set<string>();
    const clearVersions = new Map<string, number>();
    const visibilityTouched = new Set<string>();
    const dismissed = new Set<string>();
    const flush = () => {
      for (const id of dirty) {
        if (!ready.has(id)) continue;
        const trail = histories.get(id);
        if (!trail) continue;
        dirty.delete(id);
        void saveTrail(url, id, trail).catch(() => {
          if (active) {
            dirty.add(id);
            setTrailWarning('Could not save trail history. New points remain in memory; browser persistence is unavailable.');
          }
        });
      }
    };
    const publishTrail = (id: string, trail: Trail) => {
      histories.set(id, trail);
      dirty.add(id);
      setVehicles((current) => current.map((vehicle) => vehicle.id === id ? { ...vehicle, trail } : vehicle));
    };
    const clearHistory = (id: string) => {
      const previous = histories.get(id);
      clearVersions.set(id, (clearVersions.get(id) ?? 0) + 1);
      // An explicit clear may overwrite history even if its earlier restore failed.
      ready.add(id);
      publishTrail(id, { ...emptyTrail(), hidden: previous?.hidden ?? false });
    };
    controlsRef.current = {
      resize: (limit) => {
        for (const [id, trail] of histories) {
          const discarded = Math.max(0, trail.points.length - limit);
          if (discarded) publishTrail(id, { ...trail, points: trail.points.slice(-limit), discardedPoints: trail.discardedPoints + discarded });
        }
        flush();
      },
      toggle: (id) => {
        const trail = histories.get(id);
        if (trail) { visibilityTouched.add(id); publishTrail(id, { ...trail, hidden: !trail.hidden }); flush(); }
      },
      clear: (id) => {
        clearHistory(id);
        flush();
      },
      clearAll: (removed) => {
        for (const id of removed) dismissed.add(id);
        for (const id of histories.keys()) clearHistory(id);
        flush();
      },
    };
    const restore = (id: string) => {
      if (loading.has(id)) return;
      loading.add(id);
      const version = clearVersions.get(id) ?? 0;
      void loadTrail(url, id, limitRef.current).then((saved) => {
        if (!active) return;
        const live = histories.get(id) ?? emptyTrail();
        ready.add(id);
        if ((clearVersions.get(id) ?? 0) !== version) { flush(); return; }
        const combined = [...saved.points, ...live.points];
        const discarded = Math.max(0, combined.length - limitRef.current);
        publishTrail(id, { ...live, points: combined.slice(-limitRef.current), hidden: visibilityTouched.has(id) ? live.hidden : saved.hidden,
          discardedPoints: saved.discardedPoints + live.discardedPoints + discarded });
      }).catch(() => {
        if (active) setTrailWarning('Could not restore trail history. New points remain in memory; saved history has not been overwritten.');
      });
    };
    const clock = setInterval(() => setNow(Date.now()), 1000);
    const saveTimer = setInterval(flush, 2000);
    const saveWhenHidden = () => { if (document.visibilityState === 'hidden') flush(); };
    document.addEventListener('visibilitychange', saveWhenHidden);
    window.addEventListener('pagehide', flush);
    const connection = connectRosbridge(url, {
      onStatus: (nextStatus) => {
        setStatus(nextStatus);
        if (nextStatus !== 'connected') {
          for (const [id, trail] of histories) histories.set(id, { ...trail, pendingBreak: true });
          setVehicles((current) => current.map((vehicle) => ({ ...vehicle, isDiscovered: false })));
        }
      },
      onWarning: setWarning,
      onDiscovery: (topics) => {
        const ids = new Set(topics.map(({ id }) => id));
        for (const [id, trail] of histories) {
          if (!ids.has(id)) histories.set(id, { ...trail, pendingBreak: true });
        }
        for (const { id } of topics) {
          if (!histories.has(id)) histories.set(id, emptyTrail());
        }
        setVehicles((current) => {
          const next = current.map((vehicle) => ({ ...vehicle, isDiscovered: ids.has(vehicle.id) }));
          for (const { id } of topics) {
            if (!dismissed.has(id) && !next.some((vehicle) => vehicle.id === id)) {
              next.push({ id, name: id, color: vehicleColor(id), navigation: null, lastReceivedAtMs: null, isDiscovered: true, trail: histories.get(id)! });
            }
          }
          return next;
        });
        for (const { id } of topics) if (!dismissed.has(id)) restore(id);
      },
      onNavigation: (id, navigation) => {
        const receivedAt = Date.now();
        const previous = histories.get(id) ?? emptyTrail();
        const trail = appendTrail(previous, navigation, receivedAt, limitRef.current);
        histories.set(id, trail);
        if (trail.points !== previous.points) dirty.add(id);
        const stampMs = navigation.header.stamp.sec * 1000 + navigation.header.stamp.nanosec / 1_000_000;
        if (stampMs !== 0 && trail.lastStampMs !== stampMs) return;
        const returning = dismissed.delete(id);
        setNow(receivedAt);
        setVehicles((current) => {
          if (returning && !current.some((vehicle) => vehicle.id === id)) {
            return [...current, { id, name: id, color: vehicleColor(id), navigation, lastReceivedAtMs: receivedAt, isDiscovered: true, trail }];
          }
          return current.map((vehicle) => vehicle.id === id ? { ...vehicle, navigation, lastReceivedAtMs: receivedAt, isDiscovered: true, trail } : vehicle);
        });
      },
    });
    connectionRef.current = connection;
    return () => {
      commandGenerationRef.current++;
      connectionRef.current = null;
      flush(); active = false; controlsRef.current = null;
      clearInterval(clock); clearInterval(saveTimer); connection.disconnect();
      document.removeEventListener('visibilitychange', saveWhenHidden);
      window.removeEventListener('pagehide', flush);
    };
  }, [url, connectionAttempt]);

  useEffect(() => {
    limitRef.current = trailPointLimit;
    controlsRef.current?.resize(trailPointLimit);
  }, [trailPointLimit]);

  const goHere = async (id: string, longitude: number, latitude: number) => {
    if (commandPendingRef.current) return;
    const vehicle = vehicles.find((entry) => entry.id === id);
    const generation = commandGenerationRef.current;
    const waypointGeneration = waypointGenerationRef.current;
    try {
      if (!vehicle?.navigation || vehicleStatus(vehicle, status === 'connected', Date.now()) !== 'Live') {
        throw new Error('Vehicle needs a connected ROS bridge and fresh navigation; command was not sent.');
      }
      const args = waypointTarget(vehicle.navigation, longitude, latitude);
      const connection = connectionRef.current;
      if (!connection) throw new Error('ROS is disconnected; command was not sent.');
      commandPendingRef.current = true;
      setCommandPending(true);
      setCommandNotice({ text: `${id}: sending waypoint…`, error: false });
      const values = await connection.callService(`/${id}/waypoint/send_wp_standard`, 'farol2_waypoint/srv/SendWpType1', args);
      if (generation !== commandGenerationRef.current) return;
      if (!isRecord(values) || typeof values.success !== 'boolean' || typeof values.message !== 'string') {
        throw new Error('Invalid service acknowledgement; waypoint acceptance is unknown.');
      }
      if (!values.success) throw new Error(values.message || 'Waypoint service rejected the command.');
      if (waypointGeneration === waypointGenerationRef.current) setWaypoints((current) => ({ ...current, [id]: { longitude, latitude } }));
      setCommandNotice({ text: `${id}: waypoint accepted.${values.message ? ` ${values.message}` : ''}`, error: false });
    } catch (error) {
      if (generation === commandGenerationRef.current) setCommandNotice({ text: `${id}: ${error instanceof Error ? error.message : 'Waypoint command failed.'}`, error: true });
    } finally {
      if (generation === commandGenerationRef.current) { commandPendingRef.current = false; setCommandPending(false); }
    }
  };

  const uploadMission = (mission: Mission) => {
    const id = mission.vehicleId;
    try {
      const vehicle = vehicles.find((v) => v.id === id);
      if (!vehicle?.navigation || vehicleStatus(vehicle, status === 'connected', Date.now()) !== 'Live') throw new Error('Select a connected vehicle with fresh navigation. Mission was not sent.');
      if (mission.zone !== vehicle.navigation.utm_position.utm_zone || mission.north !== vehicle.navigation.utm_position.northp) throw new Error('Mission and vehicle use different UTM frames. Mission was not sent.');
      if (mission.formation.length || mission.segments.some((s) => s.vehicle !== -1 || s.kind === 'point')) throw new Error('Upload currently supports nominal line/arc paths only. Export legacy formations, vehicle-specific records, or POINT tasks to a file.');
      if (commandPendingRef.current) throw new Error('Wait for the pending vehicle command before uploading a mission.');
      if (Date.now() - lastMissionSentRef.current < 1000) return;
      const text = exportMissionText(mission);
      const connection = connectionRef.current;
      if (!connection) throw new Error('ROS is disconnected. Mission was not sent.');
      connection.publishMission(id, text);
      lastMissionSentRef.current = Date.now();
      setCommandNotice({ text: `${id}: mission sent to rosbridge for upload and start. Vehicle execution is unconfirmed.`, error: false });
    } catch (error) { setCommandNotice({ text: error instanceof Error ? error.message : 'Mission upload failed.', error: true }); }
  };

  const clearAll = () => {
    const removed = new Set(vehicles.filter((vehicle) => ['Stale', 'Unavailable'].includes(vehicleStatus(vehicle, status === 'connected', Date.now()))).map((vehicle) => vehicle.id));
    controlsRef.current?.clearAll(removed);
    setVehicles((current) => current.filter((vehicle) => !removed.has(vehicle.id)));
    waypointGenerationRef.current++;
    setWaypoints({});
    setCommandNotice(null);
    return removed;
  };

  return { clearAll, uploadMission, waypoints, goHere, commandPending, commandNotice, dismissCommandNotice: () => setCommandNotice(null), vehicles, status, warning, now, trailWarning, trailPointLimit,
    toggleTrail: (id: string) => controlsRef.current?.toggle(id),
    clearTrail: (id: string) => controlsRef.current?.clear(id) };
}
