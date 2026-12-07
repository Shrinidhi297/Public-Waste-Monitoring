import { useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { useTheme } from '../hooks/useTheme';
import { PALETTE } from '../lib/constants';
import { useBoardInteraction } from '../hooks/useBoardInteraction';

interface CentralDepotProps {
  reducedMotion?: boolean;
}

export function CentralDepot({ reducedMotion }: CentralDepotProps) {
  const { theme } = useTheme();
  const colors = PALETTE[theme];
  const { selectTarget, setHoveredTarget, selectedTarget } = useBoardInteraction();
  const [hovered, setHovered] = useState(false);
  const ringRef = useRef<THREE.Mesh>(null);
  const groupRef = useRef<THREE.Group>(null);

  const isSelected = selectedTarget?.type === 'depot';

  useFrame((_, delta) => {
    // Spinning lime ring on top
    if (ringRef.current && !reducedMotion) {
      ringRef.current.rotation.z += delta * 1.4;
    }

    // Smooth hover scale: 1.1 when hovered/selected
    if (groupRef.current) {
      const targetScale = hovered || isSelected ? 1.1 : 1.0;
      groupRef.current.scale.lerp(new THREE.Vector3(targetScale, targetScale, targetScale), 0.15);
    }
  });

  const handleClick = (e: any) => {
    e.stopPropagation();
    selectTarget({
      type: 'depot',
      id: 'central-depot',
      title: 'Municipal Central Depot',
      position3D: [0, 2.2, 0],
    });
  };

  const handlePointerOver = (e: any) => {
    e.stopPropagation();
    document.body.style.cursor = 'pointer';
    setHovered(true);
    setHoveredTarget({
      type: 'depot',
      id: 'central-depot',
      title: 'Municipal Central Depot',
      position3D: [0, 2.2, 0],
    });
  };

  const handlePointerOut = () => {
    document.body.style.cursor = 'auto';
    setHovered(false);
    setHoveredTarget(null);
  };

  return (
    <group
      ref={groupRef}
      position={[0, 0, 0]}
      onClick={handleClick}
      onPointerOver={handlePointerOver}
      onPointerOut={handlePointerOut}
    >
      {/* Hexagonal base */}
      <mesh castShadow receiveShadow position={[0, 0.25, 0]}>
        <cylinderGeometry args={[1.1, 1.25, 0.5, 6]} />
        <meshStandardMaterial
          color={colors.road}
          roughness={0.7}
          metalness={0.15}
        />
      </mesh>

      {/* Translucent glass tower */}
      <mesh castShadow receiveShadow position={[0, 1.25, 0]}>
        <cylinderGeometry args={[0.75, 0.9, 1.5, 6]} />
        <meshPhysicalMaterial
          color={colors.depotGlass}
          transmission={0.75}
          opacity={0.85}
          transparent
          roughness={0.18}
          ior={1.4}
        />
      </mesh>

      {/* Hexagonal tower roof */}
      <mesh castShadow position={[0, 2.1, 0]}>
        <cylinderGeometry args={[0.85, 0.75, 0.2, 6]} />
        <meshStandardMaterial
          color={colors.accent}
          roughness={0.4}
          metalness={0.2}
        />
      </mesh>

      {/* Spinning lime ring on top of depot */}
      <mesh
        ref={ringRef}
        rotation={[-Math.PI / 2, 0, 0]}
        position={[0, 2.35, 0]}
      >
        <torusGeometry args={[0.55, 0.05, 16, 32]} />
        <meshStandardMaterial
          color={REPORT_STATES.Verified.color}
          emissive={REPORT_STATES.Verified.color}
          emissiveIntensity={0.8}
        />
      </mesh>

      {/* Signal beacon sphere at center of ring */}
      <mesh position={[0, 2.35, 0]}>
        <sphereGeometry args={[0.12, 16, 16]} />
        <meshBasicMaterial color={REPORT_STATES.Verified.color} />
      </mesh>
    </group>
  );
}

const REPORT_STATES = {
  Verified: { color: '#e6f24a' },
};
