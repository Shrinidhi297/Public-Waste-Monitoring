import { useMemo } from 'react';
import * as THREE from 'three';
import { useTheme } from '../hooks/useTheme';
import { PALETTE, generateDeterministicCity } from '../lib/constants';

export function Buildings() {
  const { theme } = useTheme();
  const colors = PALETTE[theme];
  const { buildings } = useMemo(() => generateDeterministicCity(), []);

  return (
    <group>
      {buildings.map((b) => {
        const boxGeo = new THREE.BoxGeometry(b.width, b.height, b.depth);
        const edgesGeo = new THREE.EdgesGeometry(boxGeo);

        return (
          <group
            key={b.id}
            position={[b.x, b.height / 2, b.z]}
            rotation={[0, b.rotationY, 0]}
          >
            {/* Translucent Glass Building Body - Passive visual backdrop, no raycast interception */}
            <mesh castShadow receiveShadow geometry={boxGeo}>
              <meshPhysicalMaterial
                color={colors.depotGlass}
                transmission={0.7}
                opacity={0.32}
                transparent
                roughness={0.12}
                ior={1.35}
              />
            </mesh>

            {/* Glowing Mint Edge Lines */}
            <lineSegments geometry={edgesGeo}>
              <lineBasicMaterial
                color={colors.mintLine}
                transparent
                opacity={0.42}
                linewidth={1.5}
              />
            </lineSegments>

            {/* Interior floor plates */}
            {b.height > 1.4 && (
              <mesh position={[0, 0, 0]}>
                <boxGeometry args={[b.width * 0.9, 0.04, b.depth * 0.9]} />
                <meshBasicMaterial
                  color={colors.mintLine}
                  transparent
                  opacity={0.15}
                />
              </mesh>
            )}
          </group>
        );
      })}
    </group>
  );
}
