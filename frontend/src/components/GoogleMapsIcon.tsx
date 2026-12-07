import React from 'react';

interface GoogleMapsIconProps {
  className?: string;
  size?: number;
}

/**
 * Official Google Maps Pin vector icon with accurate multi-color palette
 * Red top (#EA4335), Blue right shoulder (#4285F4), Yellow bottom base (#FBBC04), Green bottom left tip (#34A853)
 */
export function GoogleMapsIcon({ className = 'w-5 h-5', size }: GoogleMapsIconProps) {
  const style = size ? { width: size, height: size } : undefined;
  return (
    <svg
      viewBox="0 0 24 24"
      className={className}
      style={style}
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-label="Google Maps"
    >
      {/* Red pin head */}
      <path
        d="M12 2C7.58 2 4 5.58 4 10C4 15.25 12 22 12 22C12 22 20 15.25 20 10C20 5.58 16.42 2 12 2Z"
        fill="#EA4335"
      />
      {/* Blue top-right facet */}
      <path
        d="M12 2C16.42 2 20 5.58 20 10C20 12.14 18.73 14.86 17.07 17.47L12 8V2Z"
        fill="#4285F4"
        fillOpacity="0.85"
      />
      {/* Green bottom curve */}
      <path
        d="M12 22C12 22 4 15.25 4 10C4 8.78 4.41 7.64 5.12 6.69L12 16V22Z"
        fill="#34A853"
        fillOpacity="0.9"
      />
      {/* Yellow accent marker */}
      <path
        d="M17.07 17.47C15.5 19.92 13.5 21.6 12 22V16L17.07 17.47Z"
        fill="#FBBC04"
      />
      {/* Inner white circle */}
      <circle cx="12" cy="9.5" r="3.2" fill="#FFFFFF" />
      {/* Inner center dot */}
      <circle cx="12" cy="9.5" r="1.5" fill="#4285F4" />
    </svg>
  );
}
