import { useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { useBoardInteraction } from '../hooks/useBoardInteraction';

interface GarbageTrucksProps {
  reducedMotion?: boolean;
}

interface SingleTruckProps {
  id: string;
  name: string;
  driverName: string;
  ward: string;
  route: string;
  direction: 1 | -1; // 1 = clockwise, -1 = counter-clockwise
  startAngle: number;
  color: string;
  reducedMotion?: boolean;
}

function SingleTruck({
  id,
  name,
  driverName,
  ward,
  route,
  direction,
  startAngle,
  color,
  reducedMotion,
}: SingleTruckProps) {
  const { selectTarget, setHoveredTarget, selectedTarget, pausedTrucks } = useBoardInteraction();
  const [hovered, setHovered] = useState(false);

  const truckRef = useRef<THREE.Group>(null);
  const angleRef = useRef<number>(startAngle);
  const roadRadius = 5.8;

  const isPaused = pausedTrucks[id] || false;
  const isSelected = selectedTarget?.type === 'truck' && selectedTarget?.id === id;

  useFrame((_, delta) => {
    if (!truckRef.current) return;

    if (!reducedMotion && !isPaused) {
      // Advance along circular road
      angleRef.current += delta * 0.3 * direction;
    }

    const a = angleRef.current;
    const x = Math.cos(a) * roadRadius;
    const z = Math.sin(a) * roadRadius;

    truckRef.current.position.set(x, 0, z);

    // Tangent heading: if direction is +1, rotY = -a; if -1, rotY = -a + Math.PI
    truckRef.current.rotation.y = direction === 1 ? -a : -a + Math.PI;

    // Scale hover highlight: scale 1.18
    const targetScale = hovered || isSelected ? 1.18 : 1.0;
    truckRef.current.scale.lerp(new THREE.Vector3(targetScale, targetScale, targetScale), 0.18);
  });

  const handleClick = (e: any) => {
    e.stopPropagation();
    const a = angleRef.current;
    const x = Math.cos(a) * roadRadius;
    const z = Math.sin(a) * roadRadius;

    selectTarget({
      type: 'truck',
      id,
      title: `${name} (${id})`,
      position3D: [x, 0.8, z],
      data: {
        driverName,
        ward,
        route,
        isPaused,
      },
    });
  };

  const handlePointerOver = (e: any) => {
    e.stopPropagation();
    document.body.style.cursor = 'pointer';
    setHovered(true);
    setHoveredTarget({
      type: 'truck',
      id,
      title: `${name} (${id})`,
      position3D: [0, 0.8, 0],
      data: { driverName, ward, route },
    });
  };

  const handlePointerOut = () => {
    document.body.style.cursor = 'auto';
    setHovered(false);
    setHoveredTarget(null);
  };

  return (
    <group
      ref={truckRef}
      onClick={handleClick}
      onPointerOver={handlePointerOver}
      onPointerOut={handlePointerOut}
    >
      {/* Truck Chassis */}
      <mesh castShadow position={[0, 0.16, 0]}>
        <boxGeometry args={[0.62, 0.09, 1.35]} />
        <meshStandardMaterial color="#0c231a" roughness={0.7} />
      </mesh>

      {/* Driver Cab (Front, +Z) */}
      <mesh castShadow position={[0, 0.36, 0.42]}>
        <boxGeometry args={[0.58, 0.3, 0.44]} />
        <meshStandardMaterial
          color={color}
          emissive={color}
          emissiveIntensity={hovered || isSelected ? 0.4 : 0.05}
          roughness={0.5}
        />
      </mesh>

      {/* Cab Windshield */}
      <mesh position={[0, 0.4, 0.65]}>
        <boxGeometry args={[0.5, 0.15, 0.04]} />
        <meshStandardMaterial color="#06140f" roughness={0.3} />
      </mesh>

      {/* Cargo Compactor Body */}
      <mesh castShadow position={[0, 0.46, -0.22]}>
        <boxGeometry args={[0.62, 0.48, 0.86]} />
        <meshStandardMaterial color="#d4e8dd" roughness={0.5} />
      </mesh>

      {/* Rear Hopper Loader */}
      <mesh castShadow position={[0, 0.3, -0.7]}>
        <boxGeometry args={[0.56, 0.26, 0.18]} />
        <meshStandardMaterial color="#1a3d2e" roughness={0.7} />
      </mesh>

      {/* 4 Wheels */}
      {[-0.3, 0.3].map((xSide) =>
        [-0.42, 0.42].map((zPos) => (
          <mesh
            key={`${xSide}-${zPos}`}
            position={[xSide, 0.1, zPos]}
            rotation={[0, 0, Math.PI / 2]}
          >
            <cylinderGeometry args={[0.1, 0.1, 0.07, 16]} />
            <meshStandardMaterial color="#040e0a" roughness={0.9} />
          </mesh>
        ))
      )}

      {/* Front Headlights */}
      {[-0.2, 0.2].map((x) => (
        <mesh key={`hl-${x}`} position={[x, 0.28, 0.65]}>
          <boxGeometry args={[0.07, 0.05, 0.03]} />
          <meshBasicMaterial color="#e6f24a" />
        </mesh>
      ))}

      {/* Pause indicator beacon */}
      {isPaused && (
        <mesh position={[0, 0.74, 0.42]}>
          <sphereGeometry args={[0.08, 12, 12]} />
          <meshBasicMaterial color="#ff7a45" />
        </mesh>
      )}
    </group>
  );
}

export function GarbageTrucks({ reducedMotion }: GarbageTrucksProps) {
  return (
    <group>
      {/* Truck 1: Clockwise */}
      <SingleTruck
        id="TRK-01"
        name="Compactor Alpha"
        driverName="Rajesh M."
        ward="Ward 1"
        route="North Promenade Circuit"
        direction={1}
        startAngle={0}
        color="#4be38a"
        reducedMotion={reducedMotion}
      />

      {/* Truck 2: Counter-Clockwise in opposite direction */}
      <SingleTruck
        id="TRK-02"
        name="Compactor Beta"
        driverName="Kiran P."
        ward="Ward 1"
        route="Transit & Pier Line"
        direction={-1}
        startAngle={Math.PI}
        color="#3ec6ff"
        reducedMotion={reducedMotion}
      />
    </group>
  );
}
