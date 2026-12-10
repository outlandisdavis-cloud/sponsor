import { haversineMeters } from '@sponsor/location-core';
import type { LatLng } from '@sponsor/location-core';

export interface Meeting {
  id: string;
  name: string;
  /** 'AA' | 'NA' | 'SMART' | 'CR' | 'Refuge' | ... */
  org: string;
  lat: number;
  lng: number;
  schedule?: string[];
}

export interface MeetingQuery {
  center: LatLng;
  radiusKm: number;
  orgs?: readonly string[];
  limit?: number;
}

export interface MeetingResult extends Meeting {
  distanceM: number;
}

/**
 * Meeting directories are public data. Sync the whole directory and filter
 * on-device; never send exact coordinates to a server to find a meeting.
 */
export function findMeetings(
  meetings: readonly Meeting[],
  query: MeetingQuery,
): MeetingResult[] {
  const radiusM = query.radiusKm * 1_000;
  if (!Number.isFinite(radiusM) || radiusM <= 0) {
    throw new RangeError('radiusKm must be a positive number');
  }
  if (
    !Number.isFinite(query.center.lat) ||
    !Number.isFinite(query.center.lng) ||
    Math.abs(query.center.lat) > 90 ||
    Math.abs(query.center.lng) > 180
  ) {
    throw new RangeError('center must be a valid latitude/longitude');
  }

  const orgs = query.orgs?.map((org) => org.toLowerCase());
  const limit = query.limit ?? 10;

  return meetings
    .filter((meeting) => !orgs || orgs.includes(meeting.org.toLowerCase()))
    .map((meeting) => ({
      ...meeting,
      distanceM: haversineMeters(query.center, { lat: meeting.lat, lng: meeting.lng }),
    }))
    .filter((meeting) => meeting.distanceM <= radiusM)
    .sort((a, b) => a.distanceM - b.distanceM)
    .slice(0, Math.max(0, limit));
}

export function nearestMeeting(
  meetings: readonly Meeting[],
  center: LatLng,
  orgs?: readonly string[],
): MeetingResult | null {
  const results = findMeetings(meetings, { center, radiusKm: 20_000, orgs, limit: 1 });
  return results[0] ?? null;
}
