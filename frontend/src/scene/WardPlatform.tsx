import { useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { useTheme } from '../hooks/useTheme';
import { PALETTE } from '../lib/constants';

interface WardPlatformProps {
  reducedMotion?: boolean;
}

export function WardPlatform({ reducedMotion }: WardPlatformProps) {
  const { theme } = useTheme();
  const colors = PALETTE[theme];
  const scanRingRef = useRef<THREE.Mesh>(null);
  const scanMaterialRef = useRef<THREE.MeshBasicMaterial>(null);

  useFrame((state) => {
    if (reducedMotion || !scanRingRef.current || !scanMaterialRef.current) return;
    const time = state.clock.getElapsedTime();
    // Scan ring expands from depot (r = 0 to 9.2) and fades every 4 seconds
    const cycle = (time % 4.0) / 4.0; // 0 to 1
    const currentRadius = 0.4 + cycle * 8.8;
    scanRingRef.current.scale.set(currentRadius, currentRadius, 1);
    scanMaterialRef.current.opacity = Math.sin((1 - cycle) * Math.PI) * 0.45;
  });

  return (
    <group position={[0, 0, 0]}>
      {/* Main circular grass-green ground platform (radius 9) */}
      <mesh receiveShadow position={[0, -0.2, 0]}>
        <cylinderGeometry args={[9.0, 9.2, 0.4, 64]} />
        <meshStandardMaterial
          color={colors.ground}
          roughness={0.75}
          metalness={0.08}
        />
      </mesh>

      {/* Ring road for collection compaction vehicles (radius 5.1 to 6.5) */}
      <mesh receiveShadow rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.004, 0]}>
        <ringGeometry args={[5.1, 6.5, 64]} />
        <meshStandardMaterial
          color={colors.road}
          roughness={0.92}
          metalness={0.05}
        />
      </mesh>

      {/* Mint dashed lane line along road center at radius 5.8 */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.007, 0]}>
        <ringGeometry args={[5.78, 5.82, 64]} />
        <meshBasicMaterial
          color={colors.mintLine}
          transparent
          opacity={0.45}
        />
      </mesh>

      {/* Glowing lime ward-boundary torus (radius 9.02) */}
      <mesh position={[0, 0.03, 0]}>
        <torusGeometry args={[9.02, 0.04, 16, 120]} />
        <meshStandardMaterial
          color={colors.torus}
          emissive={colors.torus}
          emissiveIntensity={0.8}
          roughness={0.25}
        />
      </mesh>

      {/* Expanding scan radar ring that pulses from depot every 4s */}
      <mesh
        ref={scanRingRef}
        rotation={[-Math.PI / 2, 0, 0]}
        position={[0, 0.012, 0]}
        scale={[1, 1, 1]}
      >
        <ringGeometry args={[0.98, 1.05, 64]} />
        <meshBasicMaterial
          ref={scanMaterialRef}
          color={colors.mintLine}
          transparent
          opacity={0.3}
          depthWrite={false}
        />
      </mesh>
    </group>
  );
}
