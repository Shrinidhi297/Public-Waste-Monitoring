import { useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';

interface GarbageTruckProps {
  reducedMotion?: boolean;
}

export function GarbageTruck({ reducedMotion }: GarbageTruckProps) {
  const truckRef = useRef<THREE.Group>(null);
  const angleRef = useRef<number>(0);
  const roadRadius = 5.8;

  useFrame((_, delta) => {
    if (reducedMotion || !truckRef.current) return;

    // Advance along the circular road in forward direction
    angleRef.current += delta * 0.32; // speed of transit
    const a = angleRef.current;

    const x = Math.cos(a) * roadRadius;
    const z = Math.sin(a) * roadRadius;

    // Ground level is at y=0. Wheels touch road surface at y=0.
    truckRef.current.position.set(x, 0, z);

    // Tangent heading: forward (+Z) points along the velocity direction (-sin(a), cos(a)) -> rotY = -a
    truckRef.current.rotation.y = -a;
  });

  return (
    <group ref={truckRef} position={[roadRadius, 0, 0]}>
      {/* Truck Chassis */}
      <mesh castShadow position={[0, 0.17, 0]}>
        <boxGeometry args={[0.65, 0.1, 1.4]} />
        <meshStandardMaterial color="#223b44" roughness={0.7} />
      </mesh>

      {/* Driver Cab (Front of truck, +Z) */}
      <mesh castShadow position={[0, 0.38, 0.45]}>
        <boxGeometry args={[0.6, 0.32, 0.45]} />
        <meshStandardMaterial color="#e8481b" roughness={0.5} />
      </mesh>

      {/* Cab Windshield */}
      <mesh position={[0, 0.42, 0.68]}>
        <boxGeometry args={[0.52, 0.16, 0.04]} />
        <meshStandardMaterial color="#10303a" roughness={0.3} />
      </mesh>

      {/* Cargo Compactor Body */}
      <mesh castShadow position={[0, 0.48, -0.22]}>
        <boxGeometry args={[0.64, 0.5, 0.9]} />
        <meshStandardMaterial color="#c2d3d8" roughness={0.6} />
      </mesh>

      {/* Rear Hopper Loader */}
      <mesh castShadow position={[0, 0.32, -0.72]}>
        <boxGeometry args={[0.58, 0.28, 0.2]} />
        <meshStandardMaterial color="#36505a" roughness={0.7} />
      </mesh>

      {/* 4 Wheels: center at y=0.11, radius 0.11 -> bottom touches road exactly at y=0 */}
      {[-0.32, 0.32].map((xSide) =>
        [-0.45, 0.45].map((zPos) => (
          <mesh
            key={`${xSide}-${zPos}`}
            position={[xSide, 0.11, zPos]}
            rotation={[0, 0, Math.PI / 2]}
          >
            <cylinderGeometry args={[0.11, 0.11, 0.08, 16]} />
            <meshStandardMaterial color="#111c20" roughness={0.9} />
          </mesh>
        ))
      )}

      {/* Front Headlights */}
      {[-0.22, 0.22].map((x) => (
        <mesh key={`hl-${x}`} position={[x, 0.3, 0.69]}>
          <boxGeometry args={[0.08, 0.06, 0.03]} />
          <meshBasicMaterial color="#ffe899" />
        </mesh>
      ))}
    </group>
  );
}
