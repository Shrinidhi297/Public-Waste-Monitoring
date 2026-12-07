import { useRef, useState, useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { BinState, REPORT_STATES, generateDeterministicCity, ORDERED_STATES } from '../lib/constants';
import { useBoardInteraction } from '../hooks/useBoardInteraction';

interface BinsProps {
  forcedState: BinState | null;
  reducedMotion?: boolean;
}

interface SingleBinProps {
  data: {
    id: number;
    angle: number;
    radius: number;
    x: number;
    z: number;
    label: string;
    ward: string;
    initialState: BinState;
  };
  forcedState: BinState | null;
  reducedMotion?: boolean;
}

function SingleBin({ data, forcedState, reducedMotion }: SingleBinProps) {
  const { selectTarget, setHoveredTarget, selectedTarget, getLiveBinState } = useBoardInteraction();
  const [hovered, setHovered] = useState(false);

  const groupRef = useRef<THREE.Group>(null);
  const bodyMaterialRef = useRef<THREE.MeshStandardMaterial>(null);
  const haloRef = useRef<THREE.Mesh>(null);
  const haloMaterialRef = useRef<THREE.MeshBasicMaterial>(null);

  const isSelected = selectedTarget?.type === 'bin' && selectedTarget?.id === data.id;

  const currentColor = useRef<THREE.Color>(new THREE.Color(REPORT_STATES[data.initialState].color));
  const targetColor = useRef<THREE.Color>(new THREE.Color(REPORT_STATES[data.initialState].color));

  useFrame((state, delta) => {
    const time = state.clock.getElapsedTime();

    // Determine current state synchronized directly with HUD telemetry
    const currentState = getLiveBinState(data.id, forcedState);

    // Eased color lerp
    targetColor.current.set(REPORT_STATES[currentState].color);
    currentColor.current.lerp(targetColor.current, Math.min(1, delta * 4.0));

    if (bodyMaterialRef.current) {
      bodyMaterialRef.current.color.copy(currentColor.current);
      bodyMaterialRef.current.emissive.copy(currentColor.current);
      bodyMaterialRef.current.emissiveIntensity = hovered || isSelected ? 0.45 : 0.2;
    }

    // Scale hover highlight: scale 1.18 for bins
    if (groupRef.current) {
      const targetScale = hovered || isSelected ? 1.18 : 1.0;
      groupRef.current.scale.lerp(new THREE.Vector3(targetScale, targetScale, targetScale), 0.18);
    }

    // Verified bins emit an expanding, fading halo ring
    if (haloRef.current && haloMaterialRef.current) {
      if (currentState === 'Verified' && !reducedMotion) {
        haloRef.current.visible = true;
        const pulse = (time * 1.6 + data.id * 0.5) % 1.0;
        const scale = 0.5 + pulse * 1.4;
        haloRef.current.scale.set(scale, scale, 1);
        haloMaterialRef.current.opacity = (1 - pulse) * 0.65;
      } else {
        haloRef.current.visible = false;
      }
    }
  });

  const handleClick = (e: any) => {
    e.stopPropagation();
    const currentState = getLiveBinState(data.id, forcedState);
    selectTarget({
      type: 'bin',
      id: data.id,
      title: data.label,
      position3D: [data.x, 1.1, data.z],
      data: {
        ward: data.ward,
        state: currentState,
      },
    });
  };

  const handlePointerOver = (e: any) => {
    e.stopPropagation();
    document.body.style.cursor = 'pointer';
    setHovered(true);
    setHoveredTarget({
      type: 'bin',
      id: data.id,
      title: data.label,
      position3D: [data.x, 1.1, data.z],
      data: {
        ward: data.ward,
      },
    });
  };

  const handlePointerOut = () => {
    document.body.style.cursor = 'auto';
    setHovered(false);
    setHoveredTarget(null);
  };

  return (
    <group
      position={[data.x, 0, data.z]}
      rotation={[0, -data.angle + Math.PI / 2, 0]}
      onClick={handleClick}
      onPointerOver={handlePointerOver}
      onPointerOut={handlePointerOut}
    >
      {/* Expanding fading halo for Verified bins */}
      <mesh
        ref={haloRef}
        rotation={[-Math.PI / 2, 0, 0]}
        position={[0, 0.02, 0]}
        visible={false}
      >
        <ringGeometry args={[0.35, 0.48, 32]} />
        <meshBasicMaterial
          ref={haloMaterialRef}
          color={REPORT_STATES.Verified.color}
          transparent
          opacity={0}
          depthWrite={false}
        />
      </mesh>

      {/* Wheelie bin body */}
      <group ref={groupRef}>
        {/* Tapered bin body */}
        <mesh castShadow receiveShadow position={[0, 0.36, 0]}>
          <cylinderGeometry args={[0.24, 0.18, 0.68, 16]} />
          <meshStandardMaterial
            ref={bodyMaterialRef}
            roughness={0.45}
            metalness={0.12}
          />
        </mesh>

        {/* Tilted lid */}
        <mesh
          castShadow
          position={[0, 0.72, 0.02]}
          rotation={[0.1, 0, 0]}
        >
          <cylinderGeometry args={[0.26, 0.26, 0.07, 16]} />
          <meshStandardMaterial
            color="#0b241b"
            roughness={0.6}
            metalness={0.15}
          />
        </mesh>

        {/* 2 Wheels at bottom */}
        {[-0.18, 0.18].map((x) => (
          <mesh
            key={x}
            position={[x, 0.08, -0.1]}
            rotation={[0, 0, Math.PI / 2]}
          >
            <cylinderGeometry args={[0.08, 0.08, 0.05, 12]} />
            <meshStandardMaterial color="#05140e" roughness={0.8} />
          </mesh>
        ))}

        {/* Flat halo status disc under bin */}
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.008, 0]}>
          <ringGeometry args={[0.28, 0.32, 24]} />
          <meshBasicMaterial
            color={currentColor.current}
            transparent
            opacity={0.6}
          />
        </mesh>
      </group>
    </group>
  );
}

export function Bins({ forcedState, reducedMotion }: BinsProps) {
  const { deletedBinIds } = useBoardInteraction();
  const { bins } = useMemo(() => generateDeterministicCity(), []);
  const activeBins = useMemo(
    () => bins.filter((b) => !deletedBinIds.includes(b.id)),
    [bins, deletedBinIds]
  );

  return (
    <group>
      {activeBins.map((b) => (
        <SingleBin
          key={b.id}
          data={b}
          forcedState={forcedState}
          reducedMotion={reducedMotion}
        />
      ))}
    </group>
  );
}
