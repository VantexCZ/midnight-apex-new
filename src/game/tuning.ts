import type {
  BodyFinish,
  CaliperColor,
  CarId,
  CarSpec,
  CarTuningProfile,
  GarageTuningMap,
  RimFinish,
  UnderglowColor,
  UpgradeCategory,
} from './types';

export const STORAGE_KEY_TUNING = 'midnight_max_tuning_v1';
export const MAX_UPGRADE_LEVEL = 3;

export const UPGRADE_COSTS: readonly [number, number, number] = [250, 650, 1400];

export const ALL_CAR_IDS: readonly CarId[] = [
  'apex_gtr',
  'phantom_hyperion',
  'titan_vulcan',
  'spectre_v12',
  'valkyrie_xr',
];

export const UPGRADE_META: Record<
  UpgradeCategory,
  { label: string; shortDesc: string; statUnit: string; deltaPerLevel: number }
> = {
  engine: {
    label: 'Twin-Turbo ECU',
    shortDesc: '+8 km/h Top Speed',
    statUnit: 'km/h',
    deltaPerLevel: 8,
  },
  acceleration: {
    label: 'Carbon Drivetrain',
    shortDesc: '+0.8 Launch & Surge',
    statUnit: 'pts',
    deltaPerLevel: 0.8,
  },
  handling: {
    label: 'Active Aero Chassis',
    shortDesc: '+0.7 Lateral Grip',
    statUnit: 'pts',
    deltaPerLevel: 0.7,
  },
  nitro: {
    label: 'Cryo-NOS Injectors',
    shortDesc: '+0.8 Boost & Regen',
    statUnit: 'pts',
    deltaPerLevel: 0.8,
  },
};

export const UNDERGLOW_PRESETS: ReadonlyArray<{
  id: UnderglowColor;
  label: string;
  hex: string;
  threeHex: number;
}> = [
  { id: 'none', label: 'Off', hex: '#1e293b', threeHex: 0x000000 },
  { id: 'cyan', label: 'Cyber Cyan', hex: '#38bdf8', threeHex: 0x22d3ee },
  { id: 'crimson', label: 'Apex Red', hex: '#f43f5e', threeHex: 0xf43f5e },
  { id: 'amber', label: 'Solar Amber', hex: '#f59e0b', threeHex: 0xf59e0b },
  { id: 'violet', label: 'Hyper Violet', hex: '#a855f7', threeHex: 0xa855f7 },
  { id: 'emerald', label: 'Nitro Emerald', hex: '#10b981', threeHex: 0x10b981 },
];

export const BODY_FINISH_PRESETS: ReadonlyArray<{
  id: BodyFinish;
  label: string;
  desc: string;
}> = [
  { id: 'gloss', label: 'Liquid Gloss', desc: 'Mirror clearcoat' },
  { id: 'carbon_hood', label: 'Carbon Spec', desc: 'Exposed 2x2 weave' },
  { id: 'stealth_matte', label: 'Stealth Matte', desc: 'Satin anti-glare' },
];

export const RIM_FINISH_PRESETS: ReadonlyArray<{
  id: RimFinish;
  label: string;
  hex: string;
  threeHex: number;
  roughness: number;
  metalness: number;
}> = [
  { id: 'titanium', label: 'Titanium', hex: '#cbd5e1', threeHex: 0xcbd5e4, roughness: 0.14, metalness: 0.96 },
  { id: 'obsidian', label: 'Obsidian', hex: '#1f2937', threeHex: 0x1d232e, roughness: 0.24, metalness: 0.88 },
  { id: 'bronze', label: 'Forged Bronze', hex: '#b47b3d', threeHex: 0xb88142, roughness: 0.20, metalness: 0.92 },
  { id: 'chrome', label: 'Liquid Chrome', hex: '#f8fafc', threeHex: 0xf1f5f9, roughness: 0.06, metalness: 1.0 },
];

export const CALIPER_PRESETS: ReadonlyArray<{
  id: CaliperColor;
  label: string;
  hex: string;
  threeHex: number;
  emissiveHex: number;
}> = [
  { id: 'crimson', label: 'Brembo Red', hex: '#e11d38', threeHex: 0xe11d38, emissiveHex: 0x5c0410 },
  { id: 'gold', label: 'Carbon Gold', hex: '#f59e0b', threeHex: 0xf59e0b, emissiveHex: 0x5c3600 },
  { id: 'cyan', label: 'Electric Cyan', hex: '#38bdf8', threeHex: 0x38bdf8, emissiveHex: 0x0b4a6f },
  { id: 'lime', label: 'Acid Emerald', hex: '#10b981', threeHex: 0x10b981, emissiveHex: 0x054a32 },
];

export function createDefaultCarTuning(carId?: CarId): CarTuningProfile {
  const defaultCaliper: CaliperColor =
    carId === 'spectre_v12'
      ? 'lime'
      : carId === 'titan_vulcan'
        ? 'gold'
        : carId === 'phantom_hyperion'
          ? 'cyan'
          : 'crimson';

  return {
    engine: 0,
    acceleration: 0,
    handling: 0,
    nitro: 0,
    underglow: 'none',
    finish: 'gloss',
    rimFinish: 'titanium',
    caliperColor: defaultCaliper,
  };
}

export function createDefaultGarageTuning(): GarageTuningMap {
  return {
    apex_gtr: createDefaultCarTuning('apex_gtr'),
    phantom_hyperion: createDefaultCarTuning('phantom_hyperion'),
    titan_vulcan: createDefaultCarTuning('titan_vulcan'),
    spectre_v12: createDefaultCarTuning('spectre_v12'),
    valkyrie_xr: createDefaultCarTuning('valkyrie_xr'),
  };
}

function clampUpgradeLevel(v: unknown): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) return 0;
  return Math.max(0, Math.min(MAX_UPGRADE_LEVEL, Math.floor(v)));
}

function sanitizeProfile(raw: unknown, carId: CarId): CarTuningProfile {
  const def = createDefaultCarTuning(carId);
  if (!raw || typeof raw !== 'object') return def;
  const obj = raw as Partial<CarTuningProfile>;

  const validUnderglow = UNDERGLOW_PRESETS.some((p) => p.id === obj.underglow);
  const validFinish = BODY_FINISH_PRESETS.some((p) => p.id === obj.finish);
  const validRim = RIM_FINISH_PRESETS.some((p) => p.id === obj.rimFinish);
  const validCaliper = CALIPER_PRESETS.some((p) => p.id === obj.caliperColor);

  return {
    engine: clampUpgradeLevel(obj.engine),
    acceleration: clampUpgradeLevel(obj.acceleration),
    handling: clampUpgradeLevel(obj.handling),
    nitro: clampUpgradeLevel(obj.nitro),
    underglow: validUnderglow ? (obj.underglow as UnderglowColor) : def.underglow,
    finish: validFinish ? (obj.finish as BodyFinish) : def.finish,
    rimFinish: validRim ? (obj.rimFinish as RimFinish) : def.rimFinish,
    caliperColor: validCaliper ? (obj.caliperColor as CaliperColor) : def.caliperColor,
  };
}

export function loadGarageTuning(storage?: Pick<Storage, 'getItem'> | null): GarageTuningMap {
  const fallback = createDefaultGarageTuning();
  try {
    const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : null);
    if (!store) return fallback;
    const raw = store.getItem(STORAGE_KEY_TUNING);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<Record<CarId, unknown>>;
    if (!parsed || typeof parsed !== 'object') return fallback;

    const map = createDefaultGarageTuning();
    for (const carId of ALL_CAR_IDS) {
      map[carId] = sanitizeProfile(parsed[carId], carId);
    }
    return map;
  } catch {
    return fallback;
  }
}

export function saveGarageTuning(
  tuning: GarageTuningMap,
  storage?: Pick<Storage, 'setItem'> | null,
): boolean {
  try {
    const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : null);
    if (!store) return false;
    store.setItem(STORAGE_KEY_TUNING, JSON.stringify(tuning));
    return true;
  } catch {
    return false;
  }
}

export function getUpgradeCost(currentLevel: number): number | null {
  if (currentLevel < 0 || currentLevel >= MAX_UPGRADE_LEVEL) return null;
  return UPGRADE_COSTS[currentLevel];
}

export function computeEffectiveCarSpec(base: CarSpec, profile?: CarTuningProfile | null): CarSpec {
  if (!profile) return base;
  const eng = clampUpgradeLevel(profile.engine);
  const acc = clampUpgradeLevel(profile.acceleration);
  const hnd = clampUpgradeLevel(profile.handling);
  const nos = clampUpgradeLevel(profile.nitro);

  return {
    ...base,
    topSpeedKmh: Math.round(base.topSpeedKmh + eng * 8),
    acceleration: Number((base.acceleration + acc * 0.8).toFixed(1)),
    handling: Number((base.handling + hnd * 0.7).toFixed(1)),
    nitroPower: Number((base.nitroPower + nos * 0.8).toFixed(1)),
  };
}

export function getTotalUpgradeCount(profile?: CarTuningProfile | null): number {
  if (!profile) return 0;
  return (
    clampUpgradeLevel(profile.engine) +
    clampUpgradeLevel(profile.acceleration) +
    clampUpgradeLevel(profile.handling) +
    clampUpgradeLevel(profile.nitro)
  );
}

export type VisualTuningPatch = Partial<
  Pick<CarTuningProfile, 'underglow' | 'finish' | 'rimFinish' | 'caliperColor'>
>;

export function applyVisualTuningPatch(
  carId: CarId,
  patch: VisualTuningPatch,
  storage?: (Pick<Storage, 'getItem'> & Pick<Storage, 'setItem'>) | null,
): GarageTuningMap {
  const current = loadGarageTuning(storage);
  const updated: GarageTuningMap = {
    ...current,
    [carId]: sanitizeProfile({ ...current[carId], ...patch }, carId),
  };
  saveGarageTuning(updated, storage);
  return updated;
}

export function purchaseUpgradeWithCoins(
  carId: CarId,
  category: UpgradeCategory,
  currentCoins: number,
  saveCoins: (remaining: number) => void | boolean,
  storage?: (Pick<Storage, 'getItem'> & Pick<Storage, 'setItem'>) | null,
): { success: boolean; coinsRemaining: number; tuning: GarageTuningMap } {
  const tuning = loadGarageTuning(storage);
  const profile = tuning[carId];
  const currentLevel = clampUpgradeLevel(profile[category]);
  const cost = getUpgradeCost(currentLevel);

  if (cost === null || currentCoins < cost) {
    return { success: false, coinsRemaining: currentCoins, tuning };
  }

  const remaining = currentCoins - cost;
  const updated: GarageTuningMap = {
    ...tuning,
    [carId]: {
      ...profile,
      [category]: currentLevel + 1,
    },
  };
  if (!saveGarageTuning(updated, storage)) {
    return { success: false, coinsRemaining: currentCoins, tuning };
  }
  if (saveCoins(remaining) === false) {
    saveGarageTuning(tuning, storage);
    return { success: false, coinsRemaining: currentCoins, tuning };
  }
  return { success: true, coinsRemaining: remaining, tuning: updated };
}
