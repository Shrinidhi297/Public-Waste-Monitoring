import { Suspense } from 'react';
import { Canvas } from '@react-three/fiber';
import * as THREE from 'three';
import { WardPlatform } from './WardPlatform';
import { CentralDepot } from './CentralDepot';
import { Buildings } from './Buildings';
import { Trees } from './Trees';
import { Bins } from './Bins';
import { GarbageTrucks } from './GarbageTrucks';
import { FloatingParticles } from './FloatingParticles';
import { CameraController } from './CameraController';
import { Projector } from './Projector';
import { BinState } from '../lib/constants';

interface CityCanvas3DProps {
  forcedState: BinState | null;
  reducedMotion: boolean;
  cityOffsetX: number;
  isLandingPage: boolean;
  onCloseCard: () => void;
}

export function CityCanvas3D({
  forcedState,
  reducedMotion,
  cityOffsetX,
  isLandingPage,
  onCloseCard,
}: CityCanvas3DProps) {
  return (
    <div
      className={`fixed inset-0 z-0 overflow-hidden transition-opacity duration-500 ${
        isLandingPage ? 'opacity-100' : 'opacity-15 pointer-events-none'
      }`}
      style={{ pointerEvents: isLandingPage ? 'auto' : 'none' }}
      aria-hidden="true"
    >
      <Canvas
        dpr={[1, 2]}
        shadows={{ type: THREE.PCFSoftShadowMap }}
        camera={{ position: [14, 11, 14], fov: 38 }}
        gl={{
          antialias: true,
          powerPreference: 'high-performance',
          alpha: true,
        }}
        onPointerDown={(e) => {
          if (e.target === e.currentTarget) {
            onCloseCard();
          }
        }}
        onCreated={({ gl }) => {
          gl.toneMapping = THREE.ACESFilmicToneMapping;
          gl.toneMappingExposure = 1.05;
        }}
      >
        <Suspense fallback={null}>
          <CameraController reducedMotion={reducedMotion} />
          <Projector cityOffsetX={cityOffsetX} />

          {/* Lighting: Soft directional sunlight + hemisphere fill */}
          <ambientLight intensity={0.5} />
          <hemisphereLight args={['#e4f0e7', '#07170f', 0.65]} />
          <directionalLight
            castShadow
            position={[16 + cityOffsetX, 22, 12]}
            intensity={1.3}
            shadow-mapSize-width={1024}
            shadow-mapSize-height={1024}
            shadow-camera-near={1}
            shadow-camera-far={45}
            shadow-camera-left={-12}
            shadow-camera-right={12}
            shadow-camera-top={12}
            shadow-camera-bottom={-12}
            shadow-bias={-0.0005}
          />

          {/* 3D Living Green City Board Elements */}
          <group position={[cityOffsetX, -0.2, 0]}>
            <WardPlatform reducedMotion={reducedMotion} />
            <CentralDepot reducedMotion={reducedMotion} />
            <Buildings />
            <Trees />
            <Bins forcedState={forcedState} reducedMotion={reducedMotion} />
            <GarbageTrucks reducedMotion={reducedMotion} />
            <FloatingParticles reducedMotion={reducedMotion} />
          </group>
        </Suspense>
      </Canvas>
    </div>
  );
}

export default CityCanvas3D;
