import type { NavigationState } from '../vehicles/navigation';

export type TrailPoint = {
  longitude: number;
  latitude: number;
  depthM: number;
  altitudeWgs84M: number;
  localAltitudeM: number;
  localDatum: string;
  frameId: string;
  stamp: { sec: number; nanosec: number };
  receivedAtMs: number;
  startsSegment: boolean;
};

export type Trail = {
  points: TrailPoint[];
  hidden: boolean;
  discardedPoints: number;
  pendingBreak: boolean;
  lastMessageAtMs: number | null;
  lastStampMs: number | null;
  resetCandidateMs: number | null;
};

export function emptyTrail(): Trail {
  return { points: [], hidden: false, discardedPoints: 0, pendingBreak: true, lastMessageAtMs: null, lastStampMs: null, resetCandidateMs: null };
}

export function appendTrail(trail: Trail, navigation: NavigationState, receivedAtMs: number, limit: number): Trail {
  if (!Number.isFinite(navigation.global_position.longitude) || !Number.isFinite(navigation.global_position.latitude)) {
    return { ...trail, pendingBreak: true };
  }
  const stamp = navigation.header.stamp;
  const stampMs = stamp.sec * 1000 + stamp.nanosec / 1_000_000;
  const hasStamp = stamp.sec !== 0 || stamp.nanosec !== 0;
  let clockReset = false;
  if (hasStamp && trail.lastStampMs !== null && stampMs < trail.lastStampMs) {
    // Confirm a substantial clock reset with two increasing messages in the older
    // epoch. A single delayed packet must not add a spurious historical point.
    clockReset = trail.lastStampMs - stampMs > 1000 && trail.resetCandidateMs !== null && stampMs > trail.resetCandidateMs;
    if (!clockReset) return { ...trail, resetCandidateMs: trail.lastStampMs - stampMs > 1000 ? stampMs : null };
  }
  const last = trail.points.at(-1);
  const startsSegment = trail.pendingBreak || clockReset
    || (trail.lastMessageAtMs !== null && receivedAtMs - trail.lastMessageAtMs > 5000)
    || !!last && (last.frameId !== navigation.header.frame_id
      || last.localDatum !== navigation.altitude_local_datum.altitude_local_datum_reference
      || Math.abs(last.longitude - navigation.global_position.longitude) > 180);
  const next = { ...trail, pendingBreak: startsSegment, lastMessageAtMs: receivedAtMs, lastStampMs: hasStamp ? stampMs : trail.lastStampMs, resetCandidateMs: null };
  const point: TrailPoint = {
    longitude: navigation.global_position.longitude, latitude: navigation.global_position.latitude,
    depthM: navigation.depth, altitudeWgs84M: navigation.altitude_wgs84,
    localAltitudeM: navigation.altitude_local_datum.altitude,
    localDatum: navigation.altitude_local_datum.altitude_local_datum_reference,
    frameId: navigation.header.frame_id, stamp: { ...stamp }, receivedAtMs, startsSegment,
  };
  const identical = last && last.longitude === point.longitude && last.latitude === point.latitude
    && Object.is(last.depthM, point.depthM) && Object.is(last.altitudeWgs84M, point.altitudeWgs84M) && Object.is(last.localAltitudeM, point.localAltitudeM);
  if (!startsSegment && (receivedAtMs - last!.receivedAtMs < 500 || identical)) return next;
  const points = [...trail.points, point];
  const discarded = Math.max(0, points.length - limit);
  return { ...next, points: discarded ? points.slice(discarded) : points, discardedPoints: trail.discardedPoints + discarded, pendingBreak: false };
}

export function trailSegments(points: TrailPoint[]): TrailPoint[][] {
  const segments: TrailPoint[][] = [];
  for (const point of points) {
    if (point.startsSegment || segments.length === 0) segments.push([]);
    segments[segments.length - 1].push(point);
  }
  return segments;
}
