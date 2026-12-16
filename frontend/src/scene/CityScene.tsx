import React, { Suspense, useState, useEffect } from 'react';
import { useLocation } from 'react-router-dom';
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
import { CityPosterFallback } from './CityPosterFallback';
import { SceneHUD } from './SceneHUD';
import { AnchoredCard } from './AnchoredCard';
import { BinState } from '../lib/constants';
import { useBoardInteraction } from '../hooks/useBoardInteraction';

interface CitySceneProps {
  forcedState?: BinState | null;
}

function checkWebGLSupport(): boolean {
  try {
    const canvas = document.createElement('canvas');
    return !!(
      window.WebGLRenderingContext &&
      (canvas.getContext('webgl') || canvas.getContext('experimental-webgl'))
    );
  } catch {
    return false;
  }
}

function getResponsiveCityOffsetX(width: number): number {
  if (width < 768) return 0;
  if (width < 1024) return 2.8;
  if (width >= 1920) return 6.0;
  return 5.6;
}

function isMobileViewport() {
  if (typeof window === 'undefined') return false;
  return window.matchMedia('(max-width: 767px), (pointer: coarse) and (max-width: 1024px)').matches;
}

function MobileCityBackdrop() {
  return (
    <div
      aria-hidden="true"
      className="fixed inset-0 z-0 pointer-events-none overflow-hidden"
      style={{
        background:
          'radial-gradient(circle at 78% 18%, rgba(75, 227, 138, 0.13), transparent 28%), radial-gradient(circle at 15% 78%, rgba(20, 122, 75, 0.18), transparent 32%), linear-gradient(145deg, #06140f 0%, #071b13 52%, #0d3425 100%)',
      }}
    >
      <div className="absolute -right-24 top-24 h-72 w-72 rounded-full border border-accent/20 opacity-60" />
      <div className="absolute -left-32 bottom-24 h-80 w-80 rounded-full border border-accent/10 opacity-50" />
      <div className="absolute inset-x-0 bottom-0 h-1/3 bg-gradient-to-t from-black/20 to-transparent" />
    </div>
  );
}

export function CityScene({ forcedState = null }: CitySceneProps) {
  const location = useLocation();
  const isLandingPage = location.pathname === '/';

  const [hasWebGL, setHasWebGL] = useState<boolean>(true);
  const [reducedMotion, setReducedMotion] = useState<boolean>(false);
  const { closeCard, getLiveCounts, totalActiveBins } = useBoardInteraction();
  const liveCounts = getLiveCounts(forcedState);

  const [isMobileDevice, setIsMobileDevice] = useState<boolean>(isMobileViewport);

  const [cityOffsetX, setCityOffsetX] = useState<number>(() => {
    if (typeof window === 'undefined') return 0;
    return getResponsiveCityOffsetX(window.innerWidth);
  });

  useEffect(() => {
    setHasWebGL(checkWebGLSupport());

    const handleResize = () => {
      setIsMobileDevice(isMobileViewport());
      setCityOffsetX(getResponsiveCityOffsetX(window.innerWidth));
    };

    const mediaQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    setReducedMotion(mediaQuery.matches);

    const listener = (e: MediaQueryListEvent) => setReducedMotion(e.matches);
    mediaQuery.addEventListener('change', listener);
    window.addEventListener('resize', handleResize);

    return () => {
      mediaQuery.removeEventListener('change', listener);
      window.removeEventListener('resize', handleResize);
    };
  }, []);

  if (isMobileDevice) {
    return (
      <>
        <MobileCityBackdrop />
        <SceneHUD
          counts={liveCounts}
          activeForcedState={forcedState}
          totalActiveBins={totalActiveBins}
        />
      </>
    );
  }

  if (!hasWebGL) {
    return <CityPosterFallback />;
  }

  return (
    <>
      <div
        className={`fixed inset-0 z-0 overflow-hidden transition-opacity duration-500 ${
          isLandingPage ? 'opacity-100' : 'opacity-15 pointer-events-none'
        }`}
        style={{ pointerEvents: isLandingPage ? 'auto' : 'none' }}
        aria-hidden="true"
      >
        <Canvas
          aria-label="3D control board of municipal waste collection ward, bins, trucks and central depot. Objects are interactive."
          dpr={isMobileDevice ? [1, 1.5] : [1, 2]} // Cap pixel ratio for mobile battery & crisp TV/desktop
          shadows={{ type: THREE.PCFSoftShadowMap }}
          camera={{ position: [14, 11, 14], fov: 38 }}
          gl={{
            antialias: true,
            powerPreference: 'high-performance',
            alpha: true,
          }}
          onPointerDown={(e) => {
            // Click on empty board space closes open popup card
            if (e.target === e.currentTarget) {
              closeCard();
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
              shadow-mapSize-width={isMobileDevice ? 512 : 1024}
              shadow-mapSize-height={isMobileDevice ? 512 : 1024}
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

      {/* Screen-Space Anchored Popup Card for Clicked 3D Objects */}
      <AnchoredCard />

      {/* Live Glass HUD at bottom right with real-time telemetry counting */}
      <SceneHUD
        counts={liveCounts}
        activeForcedState={forcedState}
        totalActiveBins={totalActiveBins}
      />
    </>
  );
}
