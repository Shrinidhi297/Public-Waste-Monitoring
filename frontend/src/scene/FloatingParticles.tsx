import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { useTheme } from '../hooks/useTheme';
import { createSeededRandom } from '../lib/constants';

interface FloatingParticlesProps {
  reducedMotion?: boolean;
}

export function FloatingParticles({ reducedMotion }: FloatingParticlesProps) {
  const pointsRef = useRef<THREE.Points>(null);
  const count = 240;
  const { theme } = useTheme();

  const [positions, speeds] = useMemo(() => {
    const rng = createSeededRandom(777);
    const pos = new Float32Array(count * 3);
    const spd = new Float32Array(count);

    for (let i = 0; i < count; i++) {
      const angle = rng() * Math.PI * 2;
      const radius = rng() * 8.5;
      pos[i * 3 + 0] = Math.cos(angle) * radius;
      pos[i * 3 + 1] = 0.5 + rng() * 4.5;
      pos[i * 3 + 2] = Math.sin(angle) * radius;
      spd[i] = 0.2 + rng() * 0.4;
    }
    return [pos, spd];
  }, [count]);

  useFrame((_, delta) => {
    if (reducedMotion || !pointsRef.current) return;
    const array = pointsRef.current.geometry.attributes.position.array as Float32Array;

    for (let i = 0; i < count; i++) {
      array[i * 3 + 1] += speeds[i] * delta * 0.25;
      if (array[i * 3 + 1] > 5.2) {
        array[i * 3 + 1] = 0.4;
      }
    }
    pointsRef.current.geometry.attributes.position.needsUpdate = true;
  });

  return (
    <points ref={pointsRef}>
      <bufferGeometry>
        <bufferAttribute
          attach="attributes-position"
          args={[positions, 3]}
        />
      </bufferGeometry>
      <pointsMaterial
        size={0.06}
        color={theme === 'dark' ? '#8fa9b1' : '#46636c'}
        transparent
        opacity={0.4}
        depthWrite={false}
      />
    </points>
  );
}
