import { useRef, useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';

interface CameraControllerProps {
  reducedMotion?: boolean;
}

export function CameraController({ reducedMotion }: CameraControllerProps) {
  const { camera, size } = useThree();
  const location = useLocation();
  const isMainPage = location.pathname === '/';

  const scrollRef = useRef<number>(0);

  useEffect(() => {
    // If not on the main page, lock scroll progress to 0
    if (!isMainPage) {
      scrollRef.current = 0;
      return;
    }

    const handleScroll = () => {
      const scrollY = window.scrollY;
      const maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
      scrollRef.current = Math.min(1, Math.max(0, scrollY / maxScroll));
    };

    window.addEventListener('scroll', handleScroll, { passive: true });
    handleScroll();

    return () => {
      window.removeEventListener('scroll', handleScroll);
    };
  }, [isMainPage]);

  const currentPos = useRef<THREE.Vector3>(new THREE.Vector3(12, 11, 14));
  const currentLookAt = useRef<THREE.Vector3>(new THREE.Vector3(1.8, 0.4, 0));

  useFrame(() => {
    const isMobile = size.width < 768;
    const isTablet = size.width >= 768 && size.width < 1024;
    const aspect = size.width / Math.max(1, size.height);
    // Camera position follows page scroll with stable perspective, no mouse parallax jitter
    const progress = isMainPage ? scrollRef.current : 0;

    // Camera lookAt focused between left content and right city (X = 1.8 on desktop)
    const targetLookAtX = isMobile ? 0 : isTablet ? 0.8 : 1.8;
    const targetLookAt = new THREE.Vector3(targetLookAtX, 0.4, 0);

    // Stable orbit based strictly on scroll, adapting radius for narrow phones & portrait iPads
    const angle = 0.75 + progress * Math.PI * 1.15;
    const radius = aspect < 0.7 ? 21.5 : isMobile ? 18.5 : isTablet ? 17.5 : 16.5;
    const height = 11.2 - progress * 4.2;

    const targetX = targetLookAtX + Math.cos(angle) * radius;
    const targetZ = Math.sin(angle) * radius;
    const targetPos = new THREE.Vector3(targetX, Math.max(3.8, height), targetZ);

    if (reducedMotion) {
      camera.position.copy(targetPos);
      camera.lookAt(targetLookAt);
    } else {
      currentPos.current.lerp(targetPos, 0.1);
      currentLookAt.current.lerp(targetLookAt, 0.1);
      camera.position.copy(currentPos.current);
      camera.lookAt(currentLookAt.current);
    }
  });

  return null;
}
