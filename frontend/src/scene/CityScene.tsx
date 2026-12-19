import { Suspense, lazy, useState, useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { CityPosterFallback } from './CityPosterFallback';
import { SceneHUD } from './SceneHUD';
import { AnchoredCard } from './AnchoredCard';
import { BinState } from '../lib/constants';
import { useBoardInteraction } from '../hooks/useBoardInteraction';

const LazyCityCanvas3D = lazy(() => import('./CityCanvas3D'));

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
      {isLandingPage && (
        <Suspense fallback={<CityPosterFallback />}>
          <LazyCityCanvas3D
            forcedState={forcedState}
            reducedMotion={reducedMotion}
            cityOffsetX={cityOffsetX}
            isLandingPage={isLandingPage}
            onCloseCard={closeCard}
          />
        </Suspense>
      )}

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
