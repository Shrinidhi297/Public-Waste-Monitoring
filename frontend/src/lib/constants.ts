/**
 * Shared constants between 3D Scene and UI design system.
 * Living green city control system palette, state colors, and seeded elements.
 */

export type BinState = 'Reported' | 'Assigned' | 'Proof uploaded' | 'Verified';

export type UserRole = 'citizen' | 'admin';

// Fixed user-facing messages used by the web app and Web2APK wrapper.
export const PREDEFINED_MESSAGES = {
  reportSubmitted:
    'Your report has been submitted successfully. Our municipal team will review it shortly.',
  collectionVerified:
    'Your report has been completed and verified successfully. Thank you for helping keep the city clean.',
} as const;

export interface StateConfig {
  name: BinState;
  color: string;
  badgeBg: string;
  badgeText: string;
  description: string;
  order: number;
}

export const REPORT_STATES: Record<BinState, StateConfig> = {
  Reported: {
    name: 'Reported',
    color: '#ff7a45',
    badgeBg: 'rgba(255, 122, 69, 0.16)',
    badgeText: '#ff7a45',
    description: 'Resident flags an unserviced bin with on-site GPS and photo.',
    order: 1,
  },
  Assigned: {
    name: 'Assigned',
    color: '#3ec6ff',
    badgeBg: 'rgba(62, 198, 255, 0.16)',
    badgeText: '#3ec6ff',
    description: 'Dispatched to a route driver inside this specific municipal ward.',
    order: 2,
  },
  'Proof uploaded': {
    name: 'Proof uploaded',
    color: '#4be38a',
    badgeBg: 'rgba(75, 227, 138, 0.16)',
    badgeText: '#4be38a',
    description: 'Driver submits timestamped photograph of the emptied bin.',
    order: 3,
  },
  Verified: {
    name: 'Verified',
    color: '#e6f24a',
    badgeBg: 'rgba(230, 242, 74, 0.16)',
    badgeText: '#d4e02a',
    description: 'Supervisor audits proof photo against initial report and certifies collection.',
    order: 4,
  },
};

export const ORDERED_STATES: BinState[] = [
  'Reported',
  'Assigned',
  'Proof uploaded',
  'Verified',
];

export const PALETTE = {
  light: {
    bg: '#e4f0e7',
    ink: '#0b2b1f',
    muted: '#41614f',
    accent: '#0b8f4f',
    ground: '#b7dcc1',
    road: '#7ea78d',
    glass: 'rgba(255, 255, 255, 0.55)',
    line: 'rgba(11, 43, 31, 0.2)',
    torus: '#0b8f4f',
    mintLine: '#0b8f4f',
    depotGlass: '#c6e8d2',
  },
  dark: {
    bg: '#06140f',
    ink: '#e6f6ec',
    muted: '#92b8a3',
    accent: '#4be38a',
    ground: '#0d3425',
    road: '#07170f',
    glass: 'rgba(160, 255, 200, 0.08)',
    line: 'rgba(160, 255, 200, 0.24)',
    torus: '#e6f24a',
    mintLine: '#a0ffc8',
    depotGlass: '#194936',
  },
};

// Seeded pseudo-random generator (LCG)
export function createSeededRandom(seed: number = 42) {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

export interface BuildingData {
  id: number;
  x: number;
  z: number;
  width: number;
  depth: number;
  height: number;
  rotationY: number;
  nearestBinId: number;
}

export interface BinData {
  id: number;
  angle: number;
  radius: number;
  x: number;
  z: number;
  label: string;
  ward: string;
  initialState: BinState;
}

export interface TreeData {
  id: number;
  x: number;
  z: number;
  scale: number;
  color: string;
}

export interface InteractiveTarget {
  type: 'bin' | 'truck' | 'depot' | 'home';
  id: string | number;
  title: string;
  position3D: [number, number, number];
  data?: any;
}

// Generate deterministic city with 46 glass buildings, 70 trees, central depot, and 12 bins
export function generateDeterministicCity(): {
  buildings: BuildingData[];
  bins: BinData[];
  trees: TreeData[];
} {
  const rng = createSeededRandom(2026);
  const buildings: BuildingData[] = [];
  const trees: TreeData[] = [];

  // 12 outer bins at radius 8.15
  const bins: BinData[] = [];
  const binRadius = 8.15;
  const initialStates: BinState[] = [
    'Reported', 'Assigned', 'Proof uploaded', 'Verified',
    'Reported', 'Assigned', 'Proof uploaded', 'Verified',
    'Reported', 'Assigned', 'Proof uploaded', 'Verified'
  ];

  for (let i = 0; i < 12; i++) {
    const angle = (i / 12) * Math.PI * 2;
    const x = Math.cos(angle) * binRadius;
    const z = Math.sin(angle) * binRadius;
    bins.push({
      id: i + 1,
      angle,
      radius: binRadius,
      x,
      z,
      label: `BIN-${(i + 1).toString().padStart(2, '0')}`,
      ward: `Ward ${(i % 3) + 1}`,
      initialState: initialStates[i],
    });
  }

  // 46 translucent glass buildings (kept away from central depot radius < 1.4 and road radius 5.0 to 6.6)
  // Inner cluster (radius 1.6 to 4.2)
  for (let i = 0; i < 30; i++) {
    const angle = rng() * Math.PI * 2;
    const r = 1.6 + Math.sqrt(rng()) * 2.6;
    const x = Math.cos(angle) * r;
    const z = Math.sin(angle) * r;
    const w = 0.5 + rng() * 0.6;
    const d = 0.5 + rng() * 0.6;
    const h = 0.9 + rng() * 2.6;

    // Find nearest bin
    let nearestBin = 1;
    let minDist = 999;
    bins.forEach((b) => {
      const dist = Math.hypot(b.x - x, b.z - z);
      if (dist < minDist) {
        minDist = dist;
        nearestBin = b.id;
      }
    });

    buildings.push({
      id: i + 1,
      x,
      z,
      width: w,
      depth: d,
      height: h,
      rotationY: rng() * Math.PI,
      nearestBinId: nearestBin,
    });
  }

  // Outer cluster (radius 6.9 to 7.4, between road and bins)
  for (let i = 30; i < 46; i++) {
    const angle = rng() * Math.PI * 2;
    const r = 6.95 + rng() * 0.35;
    const x = Math.cos(angle) * r;
    const z = Math.sin(angle) * r;
    const w = 0.45 + rng() * 0.4;
    const d = 0.45 + rng() * 0.4;
    const h = 0.7 + rng() * 1.4;

    let nearestBin = 1;
    let minDist = 999;
    bins.forEach((b) => {
      const dist = Math.hypot(b.x - x, b.z - z);
      if (dist < minDist) {
        minDist = dist;
        nearestBin = b.id;
      }
    });

    buildings.push({
      id: i + 1,
      x,
      z,
      width: w,
      depth: d,
      height: h,
      rotationY: rng() * Math.PI,
      nearestBinId: nearestBin,
    });
  }

  // 70 low-poly trees scattered inside & outside away from road
  const treeShades = ['#1b5e39', '#26814c', '#3db86e'];
  let treeId = 1;
  while (trees.length < 70) {
    const angle = rng() * Math.PI * 2;
    const r = 0.6 + rng() * 8.0;
    // Disallow road area (radius 4.9 to 6.7) and depot base (< 1.2)
    if ((r >= 4.9 && r <= 6.7) || r < 1.2) continue;

    const x = Math.cos(angle) * r;
    const z = Math.sin(angle) * r;
    const color = treeShades[Math.floor(rng() * treeShades.length)];
    trees.push({
      id: treeId++,
      x,
      z,
      scale: 0.65 + rng() * 0.5,
      color,
    });
  }

  return { buildings, bins, trees };
}
