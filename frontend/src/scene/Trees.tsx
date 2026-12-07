import { useMemo } from 'react';
import { generateDeterministicCity } from '../lib/constants';

export function Trees() {
  const { trees } = useMemo(() => generateDeterministicCity(), []);

  return (
    <group>
      {trees.map((t) => (
        <group key={t.id} position={[t.x, 0, t.z]} scale={[t.scale, t.scale, t.scale]}>
          {/* Wood trunk */}
          <mesh castShadow position={[0, 0.22, 0]}>
            <cylinderGeometry args={[0.06, 0.09, 0.44, 6]} />
            <meshStandardMaterial color="#223326" roughness={0.9} />
          </mesh>

          {/* Low-poly cone foliage tier 1 */}
          <mesh castShadow position={[0, 0.65, 0]}>
            <coneGeometry args={[0.38, 0.65, 6]} />
            <meshStandardMaterial color={t.color} roughness={0.7} />
          </mesh>

          {/* Low-poly cone foliage tier 2 */}
          <mesh castShadow position={[0, 1.05, 0]}>
            <coneGeometry args={[0.26, 0.52, 6]} />
            <meshStandardMaterial color={t.color} roughness={0.7} />
          </mesh>
        </group>
      ))}
    </group>
  );
}
