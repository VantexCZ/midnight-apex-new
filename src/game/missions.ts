import type { ActiveMission, MissionType, TrafficMode } from './types';

const ONE_WAY_MISSION_POOL: readonly MissionType[] = [
  'near_miss',
  'high_speed',
  'coins',
  'slingshot',
  'speed_trap',
];

const TWO_WAY_MISSION_POOL: readonly MissionType[] = [
  'oncoming_distance',
  'near_miss',
  'high_speed',
  'coins',
  'slingshot',
  'speed_trap',
];

/**
 * Generates an escalating, readable mid-run Highway Contract tailored to the active
 * traffic mode and the player's tuned top speed.
 */
export function generateMission(
  missionIndex: number,
  trafficMode: TrafficMode,
  effectiveTopSpeedKmh: number,
  rand: () => number,
  previousType?: MissionType | null,
): ActiveMission {
  const tier = Math.min(4, Math.floor(missionIndex / 2));
  const pool = trafficMode === 'two_way' ? TWO_WAY_MISSION_POOL : ONE_WAY_MISSION_POOL;

  let chosenType: MissionType;
  // On the very first mission in Two-Way mode, immediately showcase the signature Oncoming risk contract!
  if (missionIndex === 0 && trafficMode === 'two_way') {
    chosenType = 'oncoming_distance';
  } else {
    const filtered = previousType ? pool.filter((t) => t !== previousType) : pool;
    const idx = Math.floor(rand() * filtered.length) % filtered.length;
    chosenType = filtered[idx];
  }

  const id = missionIndex + 1;
  switch (chosenType) {
    case 'near_miss': {
      const target = 3 + tier;
      return {
        id,
        type: 'near_miss',
        title: `Thread ${target} Near Misses`,
        progress: 0,
        target,
        unit: '',
        coinReward: 35 + tier * 10,
        scoreReward: 2200 + tier * 900,
      };
    }
    case 'high_speed': {
      const speedGoal = Math.min(Math.round(effectiveTopSpeedKmh - 42), 265 + tier * 15);
      const targetSec = 6 + tier * 2;
      return {
        id,
        type: 'high_speed',
        title: `Hold ${speedGoal}+ km/h`,
        progress: 0,
        target: targetSec,
        unit: 's',
        coinReward: 40 + tier * 10,
        scoreReward: 2500 + tier * 1000,
      };
    }
    case 'coins': {
      const target = 8 + tier * 3;
      return {
        id,
        type: 'coins',
        title: `Collect ${target} Road Coins`,
        progress: 0,
        target,
        unit: '',
        coinReward: 35 + tier * 10,
        scoreReward: 2000 + tier * 800,
      };
    }
    case 'slingshot': {
      const target = 1 + Math.min(2, Math.floor(tier / 2));
      return {
        id,
        type: 'slingshot',
        title: target === 1 ? 'Trigger 1 Slingshot' : `Trigger ${target} Slingshots`,
        progress: 0,
        target,
        unit: '',
        coinReward: 45 + tier * 10,
        scoreReward: 2800 + tier * 1000,
      };
    }
    case 'speed_trap': {
      return {
        id,
        type: 'speed_trap',
        title: 'Clear Next Speed Trap',
        progress: 0,
        target: 1,
        unit: '',
        coinReward: 50 + tier * 10,
        scoreReward: 3200 + tier * 1000,
      };
    }
    case 'oncoming_distance': {
      const targetMeters = 350 + tier * 125;
      return {
        id,
        type: 'oncoming_distance',
        title: `Oncoming Risk ${targetMeters}m`,
        progress: 0,
        target: targetMeters,
        unit: 'm',
        coinReward: 55 + tier * 12,
        scoreReward: 3600 + tier * 1200,
      };
    }
  }
}

export function getHighSpeedMissionThreshold(mission: ActiveMission): number {
  const match = mission.title.match(/(\d+)\+\s*km\/h/i);
  if (match) {
    const val = parseInt(match[1], 10);
    if (Number.isFinite(val)) return val;
  }
  return 265;
}

export function advanceMissionProgress(
  mission: ActiveMission,
  delta: number,
): { mission: ActiveMission; completed: boolean } {
  if (delta <= 0) {
    return { mission, completed: false };
  }
  const nextProgress = Math.min(mission.target, mission.progress + delta);
  const completed = nextProgress >= mission.target;
  return {
    mission: {
      ...mission,
      progress: nextProgress,
    },
    completed,
  };
}
