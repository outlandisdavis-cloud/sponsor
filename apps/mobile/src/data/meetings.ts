/**
 * SAMPLE meeting directory for the reference app. Public meeting data is
 * non-sensitive; a production build syncs a real directory and filters it
 * on-device (packages/domain/meetings). Coordinates here are illustrative.
 *
 * The finder never sends the user's coordinates anywhere: filtering happens
 * in this device's memory, by the shared domain package.
 */

import type { Meeting } from '@sponsor/domain';

export const DEMO_CENTER = { lat: 39.7817, lng: -89.6501 };

export const MEETINGS_SAMPLE: readonly Meeting[] = [
  { id: 'm01', name: 'Sunrise Group', org: 'AA', lat: 39.785, lng: -89.644, schedule: ['Daily 07:00', 'Tue 19:00'] },
  { id: 'm02', name: 'New Beginnings', org: 'NA', lat: 39.776, lng: -89.658, schedule: ['Mon 18:30', 'Thu 18:30'] },
  { id: 'm03', name: 'SMART Recovery Toolbox', org: 'SMART', lat: 39.79, lng: -89.64, schedule: ['Wed 17:30'] },
  { id: 'm04', name: 'Celebration Recovery', org: 'CR', lat: 39.77, lng: -89.66, schedule: ['Fri 19:00'] },
  { id: 'm05', name: 'Midday Freedom', org: 'AA', lat: 39.782, lng: -89.652, schedule: ['Mon–Fri 12:00'] },
  { id: 'm06', name: 'Women\'s Wellness', org: 'SMART', lat: 39.795, lng: -89.67, schedule: ['Sat 10:00'] },
  { id: 'm07', name: 'Late Night Light', org: 'NA', lat: 39.768, lng: -89.645, schedule: ['Daily 22:00'] },
  { id: 'm08', name: 'Refuge Recovery', org: 'Refuge', lat: 39.8, lng: -89.63, schedule: ['Sun 18:00'] },
  { id: 'm09', name: 'Riverside Serenity', org: 'AA', lat: 39.755, lng: -89.68, schedule: ['Tue 19:30', 'Sat 09:00'] },
  { id: 'm10', name: 'Secular Sobriety Circle', org: 'SMART', lat: 39.81, lng: -89.66, schedule: ['Thu 19:00'] },
];
