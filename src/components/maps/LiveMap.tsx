import React, { useEffect, useRef, useState } from 'react';
import L from 'leaflet';

export interface MapMarkerPoint {
  lat: number;
  lng: number;
  label: string;
  color: string;
}

interface LiveMapProps {
  center: { lat: number; lng: number };
  markers: MapMarkerPoint[];
  trail?: Array<{ lat: number; lng: number }>;
  heightClass?: string;
}

export const LiveMap: React.FC<LiveMapProps> = ({
  center,
  markers,
  trail = [],
  heightClass = 'h-64',
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);
  const [tileError, setTileError] = useState(false);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const map = L.map(containerRef.current, {
      zoomControl: true,
      attributionControl: true,
    }).setView([center.lat, center.lng], 14);

    let failedTiles = 0;
    const tiles = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap',
    });
    tiles.on('tileerror', () => {
      failedTiles += 1;
      if (failedTiles >= 2) setTileError(true);
    });
    tiles.on('tileload', () => {
      failedTiles = 0;
      setTileError(false);
    });
    tiles.addTo(map);

    layerGroupRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
      layerGroupRef.current = null;
    };
    // Initialize map once
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const group = layerGroupRef.current;
    if (!map || !group) return;

    group.clearLayers();

    if (trail.length > 1) {
      L.polyline(
        trail.map((p) => [p.lat, p.lng] as [number, number]),
        { color: '#ef4444', weight: 4, opacity: 0.85 }
      ).addTo(group);
    }

    markers.forEach((m) => {
      const icon = L.divIcon({
        className: 'vp-map-pin',
        html: `<div style="width:18px;height:18px;border-radius:9999px;background:${m.color};border:3px solid #fff;box-shadow:0 4px 12px rgba(0,0,0,0.4);"></div>`,
        iconSize: [18, 18],
        iconAnchor: [9, 9],
      });
      L.marker([m.lat, m.lng], { icon }).bindTooltip(m.label).addTo(group);
    });

    if (markers.length > 0) {
      const bounds = L.latLngBounds(markers.map((m) => [m.lat, m.lng] as [number, number]));
      if (markers.length === 1) {
        map.setView([markers[0].lat, markers[0].lng], 15, { animate: true });
      } else {
        map.fitBounds(bounds.pad(0.25), { maxZoom: 16 });
      }
    } else {
      map.setView([center.lat, center.lng], 13);
    }
  }, [center.lat, center.lng, markers, trail]);

  return (
    <div className="relative w-full">
      <div
        ref={containerRef}
        className={`w-full ${heightClass} rounded-[24px] overflow-hidden border border-white/25 shadow-inner bg-slate-900/40`}
        aria-label="Interactive OpenStreetMap location view"
      />
      {tileError && (
        <div
          role="status"
          className="absolute inset-x-3 bottom-3 z-[400] rounded-2xl bg-slate-950/80 backdrop-blur-md border border-white/20 px-3 py-2 text-[11px] font-semibold text-amber-200 flex items-center justify-between gap-2"
        >
          <span>Map tiles unavailable offline — pins &amp; live GPS coordinates remain active.</span>
        </div>
      )}
    </div>
  );
};
