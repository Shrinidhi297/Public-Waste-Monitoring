import { useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { useBoardInteraction } from '../hooks/useBoardInteraction';

interface ProjectorProps {
  cityOffsetX: number;
}

export function Projector({ cityOffsetX }: ProjectorProps) {
  const { camera } = useThree();
  const { selectedTarget, setScreenCoords } = useBoardInteraction();
  const tempVec = useRef(new THREE.Vector3());

  useFrame(() => {
    if (!selectedTarget) {
      setScreenCoords(null);
      return;
    }

    const pos = selectedTarget.position3D;
    tempVec.current.set(pos[0] + cityOffsetX, pos[1], pos[2]);
    tempVec.current.project(camera);

    // Convert normalized device coordinates (-1 to +1) to screen pixels
    const x = (tempVec.current.x * 0.5 + 0.5) * window.innerWidth;
    const y = (-tempVec.current.y * 0.5 + 0.5) * window.innerHeight;

    setScreenCoords({ x, y });
  });

  return null;
}
