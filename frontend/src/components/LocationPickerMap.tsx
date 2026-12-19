import React, { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { GoogleMapsIcon } from './GoogleMapsIcon';
import { Layers, Crosshair, MapPin, ZoomIn, ZoomOut, Check } from 'lucide-react';

interface LocationPickerMapProps {
  latitude: number;
  longitude: number;
  accuracy?: number | null;
  onLocationChange: (lat: number, lng: number) => void;
  onLocateMe?: () => void;
  isLocating?: boolean;
}

export function LocationPickerMap({
  latitude,
  longitude,
  accuracy,
  onLocationChange,
  onLocateMe,
  isLocating = false,
}: LocationPickerMapProps) {
  const mapContainerRef = useRef<HTMLDivElement>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);
  const markerRef = useRef<L.Marker | null>(null);
  const accuracyCircleRef = useRef<L.Circle | null>(null);

  const [mapStyle, setMapStyle] = useState<'dark' | 'streets' | 'satellite'>('dark');
  const tileLayerRef = useRef<L.TileLayer | null>(null);

  // Tile provider URLs (100% public, no watermarks, no API keys)
  const getTileConfig = (style: 'dark' | 'streets' | 'satellite') => {
    if (style === 'satellite') {
      return {
        url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
        options: {
          maxZoom: 19,
          className: '',
        },
      };
    }
    if (style === 'streets') {
      return {
        url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
        options: {
          maxZoom: 19,
          className: '',
        },
      };
    }
    // Dark mode inverted tiles
    return {
      url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
      options: {
        maxZoom: 19,
        className: 'dark-tiles-filter',
      },
    };
  };

  // Google Maps pin HTML custom icon
  const createGooglePinIcon = () => {
    return L.divIcon({
      className: 'google-maps-custom-marker',
      html: `
        <div style="position: relative; display: flex; align-items: center; justify-content: center; transform: translate(-50%, -100%);">
          <div style="position: absolute; bottom: 2px; width: 14px; height: 14px; border-radius: 9999px; background: rgba(75, 227, 138, 0.4); animation: ping 1.5s cubic-bezier(0, 0, 0.2, 1) infinite;"></div>
          <svg viewBox="0 0 24 24" width="34" height="34" fill="none" xmlns="http://www.w3.org/2000/svg" style="filter: drop-shadow(0 4px 6px rgba(0,0,0,0.45)); cursor: grab;">
            <path d="M12 2C7.58 2 4 5.58 4 10C4 15.25 12 22 12 22C12 22 20 15.25 20 10C20 5.58 16.42 2 12 2Z" fill="#EA4335" />
            <path d="M12 2C16.42 2 20 5.58 20 10C20 12.14 18.73 14.86 17.07 17.47L12 8V2Z" fill="#4285F4" fill-opacity="0.85" />
            <path d="M12 22C12 22 4 15.25 4 10C4 8.78 4.41 7.64 5.12 6.69L12 16V22Z" fill="#34A853" fill-opacity="0.9" />
            <path d="M17.07 17.47C15.5 19.92 13.5 21.6 12 22V16L17.07 17.47Z" fill="#FBBC04" />
            <circle cx="12" cy="9.5" r="3.2" fill="#FFFFFF" />
            <circle cx="12" cy="9.5" r="1.5" fill="#4285F4" />
          </svg>
        </div>
      `,
      iconSize: [0, 0],
    });
  };

  // Initialize Leaflet map
  useEffect(() => {
    if (!mapContainerRef.current) return;

    if (!mapInstanceRef.current) {
      const map = L.map(mapContainerRef.current, {
        center: [latitude, longitude],
        zoom: 15,
        zoomControl: false,
        attributionControl: false,
      });

      const config = getTileConfig(mapStyle);
      const tileLayer = L.tileLayer(config.url, config.options).addTo(map);
      tileLayerRef.current = tileLayer;

      // Draggable marker
      const marker = L.marker([latitude, longitude], {
        icon: createGooglePinIcon(),
        draggable: true,
      }).addTo(map);

      marker.on('dragend', () => {
        const pos = marker.getLatLng();
        onLocationChange(pos.lat, pos.lng);
      });

      // Map click to reposition pin
      map.on('click', (e: L.LeafletMouseEvent) => {
        marker.setLatLng(e.latlng);
        onLocationChange(e.latlng.lat, e.latlng.lng);
      });

      markerRef.current = marker;
      mapInstanceRef.current = map;
    }

    return () => {
      if (mapInstanceRef.current) {
        mapInstanceRef.current.remove();
        mapInstanceRef.current = null;
      }
    };
  }, []);

  // Update Tile Layer when style changes
  useEffect(() => {
    if (!mapInstanceRef.current) return;
    const map = mapInstanceRef.current;

    if (tileLayerRef.current) {
      map.removeLayer(tileLayerRef.current);
    }

    const config = getTileConfig(mapStyle);
    const newLayer = L.tileLayer(config.url, config.options).addTo(map);
    tileLayerRef.current = newLayer;
  }, [mapStyle]);

  // Synchronize pin position & accuracy circle when coords change from parent
  useEffect(() => {
    if (!mapInstanceRef.current || !markerRef.current) return;
    const map = mapInstanceRef.current;
    const marker = markerRef.current;

    const currentLatLng = marker.getLatLng();
    const dist = Math.hypot(currentLatLng.lat - latitude, currentLatLng.lng - longitude);

    if (dist > 0.00005) {
      marker.setLatLng([latitude, longitude]);
      map.flyTo([latitude, longitude], Math.max(map.getZoom(), 15), { duration: 0.7 });
    }

    // Update or create GPS accuracy circle
    if (accuracy && accuracy > 0) {
      if (accuracyCircleRef.current) {
        accuracyCircleRef.current.setLatLng([latitude, longitude]);
        accuracyCircleRef.current.setRadius(accuracy);
      } else {
        accuracyCircleRef.current = L.circle([latitude, longitude], {
          radius: accuracy,
          color: '#4be38a',
          fillColor: '#4be38a',
          fillOpacity: 0.12,
          weight: 1.5,
          dashArray: '4, 4',
        }).addTo(map);
      }
    } else if (accuracyCircleRef.current) {
      map.removeLayer(accuracyCircleRef.current);
      accuracyCircleRef.current = null;
    }
  }, [latitude, longitude, accuracy]);

  return (
    <div
      className="relative w-full rounded-xl overflow-hidden border border-line bg-[#06140f] shadow-inner"
      data-lenis-prevent
    >
      {/* Leaflet Map DOM Container */}
      <div
        ref={mapContainerRef}
        role="application"
        aria-label="Interactive location picker map. Click or drag the marker to set coordinates, or use the manual coordinate fields below."
        className="w-full h-56 sm:h-64 lg:h-72 3xl:h-80 z-0"
      />

      {/* Map Header Floating Overlay */}
      <div className="absolute top-2.5 left-2.5 right-2.5 z-10 flex flex-wrap items-center justify-between gap-1.5 pointer-events-none">
        <div className="px-2.5 py-1 rounded-full bg-[#06140f]/85 backdrop-blur-md border border-line text-[11px] font-mono text-ink flex items-center gap-1.5 shadow-md pointer-events-auto">
          <GoogleMapsIcon className="w-3.5 h-3.5 shrink-0" />
          <span className="hidden xs:inline">Realtime Civic Map</span>
          <span className="w-1.5 h-1.5 rounded-full bg-accent animate-pulse" />
        </div>

        {/* Style Toggle & Locate Me Controls */}
        <div className="flex items-center gap-1.5 pointer-events-auto">
          <button
            type="button"
            onClick={() =>
              setMapStyle((s) => (s === 'dark' ? 'streets' : s === 'streets' ? 'satellite' : 'dark'))
            }
            aria-label={`Switch map style. Current style: ${mapStyle}`}
            className="p-1.5 px-2 rounded-full bg-[#06140f]/85 hover:bg-[#06140f] backdrop-blur-md border border-line text-ink text-xs transition-colors shadow-md flex items-center gap-1"
            title={`Current: ${mapStyle}. Click to switch view`}
          >
            <Layers className="w-3.5 h-3.5 text-muted" aria-hidden="true" />
            <span className="text-[10px] font-mono uppercase">{mapStyle}</span>
          </button>

          {onLocateMe && (
            <button
              type="button"
              onClick={onLocateMe}
              disabled={isLocating}
              aria-label={isLocating ? 'Locating device GPS' : 'Center map on my GPS location'}
              className="p-1.5 px-2.5 rounded-full bg-accent hover:opacity-90 text-[#06140f] font-semibold text-xs transition-all shadow-md flex items-center gap-1.5 disabled:opacity-50"
              title="Snap to device GPS location"
            >
              <Crosshair className={`w-3.5 h-3.5 ${isLocating ? 'motion-safe:animate-spin' : ''}`} aria-hidden="true" />
              <span className="text-[11px]">Center GPS</span>
            </button>
          )}
        </div>
      </div>

      {/* Floating Interactive Instructions footer */}
      <div className="absolute bottom-2.5 left-2.5 right-2.5 z-10 flex items-end justify-between gap-2 pointer-events-none">
        <div className="px-2.5 py-1 rounded-md bg-[#06140f]/80 backdrop-blur-md border border-line/60 text-[10px] text-muted pointer-events-auto max-w-[70%] sm:max-w-none">
          Tap anywhere or drag pin to fine-tune location
        </div>

        {/* Custom Zoom Buttons */}
        <div className="flex items-center gap-1 pointer-events-auto shrink-0">
          <button
            type="button"
            onClick={() => mapInstanceRef.current?.zoomIn()}
            aria-label="Zoom in map"
            className="w-9 h-9 sm:w-7 sm:h-7 rounded-md bg-[#06140f]/85 hover:bg-[#06140f] border border-line text-ink flex items-center justify-center transition-colors shadow-md"
            title="Zoom in"
          >
            <ZoomIn className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => mapInstanceRef.current?.zoomOut()}
            aria-label="Zoom out map"
            className="w-9 h-9 sm:w-7 sm:h-7 rounded-md bg-[#06140f]/85 hover:bg-[#06140f] border border-line text-ink flex items-center justify-center transition-colors shadow-md"
            title="Zoom out"
          >
            <ZoomOut className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
}
