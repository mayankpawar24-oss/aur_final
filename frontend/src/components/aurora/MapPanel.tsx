import { Maximize2, ZoomIn, ZoomOut, Crosshair, Compass } from "lucide-react";
import { Button } from "@/components/ui/button";
import React, { useState, useEffect } from "react";

// Simple deterministic helpers to keep geometry stable per mine
const hashString = (str: string) => {
  let h = 0;
  for (let i = 0; i < str.length; i++) h = (h << 5) - h + str.charCodeAt(i);
  return h >>> 0;
};

const seededRand = (seed: number, salt: number) => {
  const x = Math.sin(seed + salt) * 10000;
  return x - Math.floor(x);
};

const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));

const degToRad = (d: number) => (d * Math.PI) / 180;

// Convert lat/lng to Web Mercator tile coordinates (z/x/y format for ESRI tiles)
const latlngToTile = (lat: number, lng: number, zoom: number = 8) => {
  const n = Math.pow(2, zoom);
  const xtile = Math.floor(((lng + 180) / 360) * n);
  const ytile = Math.floor(((1 - Math.log(Math.tan(degToRad(lat)) + 1 / Math.cos(degToRad(lat))) / Math.PI) / 2) * n);
  return { z: zoom, x: Math.max(0, Math.min(n - 1, xtile)), y: Math.max(0, Math.min(n - 1, ytile)) };
};

interface MapPanelProps {
  showLegalBoundary?: boolean;
  showNoGoZones?: boolean;
  showExcavation?: boolean;
  selectedMine?: string;
  mines?: any[];
  analysisData?: any;
}

const MapPanel = ({ 
  showLegalBoundary = true, 
  showNoGoZones = true, 
  showExcavation = true,
  selectedMine = "m1",
  mines = [],
  analysisData
}: MapPanelProps) => {
  // Find the selected mine's coordinates
  const selectedMineData = mines.find(mine => mine.id === selectedMine);
  const lat = selectedMineData?.lat || 0;
  const lng = selectedMineData?.lng || 0;
  const mineName = selectedMineData?.name || "Unknown Mine";
  const region = selectedMineData?.region || "Unknown Region";
  
  // Map interaction state
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [showOverlays, setShowOverlays] = useState(true);
  const [inspectMode, setInspectMode] = useState(false);
  const [inspectCoords, setInspectCoords] = useState<{ x: number; y: number; feature: string } | null>(null);
  const [locationChangeNotice, setLocationChangeNotice] = useState<string | null>(null);
  const [overlayFadeOut, setOverlayFadeOut] = useState(false);
  const [prevMine, setPrevMine] = useState(selectedMine);
  
  // Region-aware default zoom: slightly different per region for visual distinction
  const getDefaultZoom = (mineId: string) => {
    const zoomVariation = (hashString(mineId) % 5) * 0.04;
    return 0.95 + zoomVariation;
  };
  
  const DEFAULT_ZOOM = getDefaultZoom(selectedMine || "m1");
  const DEFAULT_PAN = { x: 0, y: 0 };
  
  // Satellite tile sample (ESRI World Imagery) - updated based on region coordinates
  const basemapTileUrl = (() => {
    if (!lat || !lng) {
      return 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/8/95/165';
    }
    // Convert current region coordinates to tile coordinates
    const tile = latlngToTile(lat, lng, 8);
    return `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${tile.z}/${tile.x}/${tile.y}`;
  })();

  // Fallback gradient for basemap if tile fails to load
  const basemapFallback = `
    linear-gradient(135deg, hsl(100 8% 20%) 0%, hsl(80 12% 18%) 25%, hsl(90 10% 16%) 50%, hsl(85 9% 14%) 75%, hsl(95 11% 12%) 100%)
  `;

  // Derive stable seed from mine id for consistent shapes
  const seed = hashString(selectedMine || "m1");
  const dominantDir = analysisData?.enhanced_metrics?.expansion_vector?.direction || "East";
  const angleMap: Record<string, number> = {
    "North": 0,
    "Northeast": 45,
    "East": 90,
    "Southeast": 135,
    "South": 180,
    "Southwest": 225,
    "West": 270,
    "Northwest": 315,
    "Stable": 90,
  };
  const expansionAngle = angleMap[dominantDir] ?? 90;

  // Generic point transform with scale, rotation, and jitter to keep shapes plausible
  const transformPoint = (
    x: number,
    y: number,
    opts: { scale: number; center: { x: number; y: number }; rotate?: number; jitter?: number; anisotropic?: { sx: number; sy: number }; translate?: { dx: number; dy: number } }
  ) => {
    const { scale, center, rotate = 0, jitter = 0, anisotropic, translate } = opts;
    // Shift to origin
    let px = x - center.x;
    let py = y - center.y;

    // Rotation (pre-anisotropic to align axes)
    const r = degToRad(rotate);
    const cosR = Math.cos(r);
    const sinR = Math.sin(r);
    let rx = px * cosR - py * sinR;
    let ry = px * sinR + py * cosR;

    // Anisotropic scaling for directional excavation
    if (anisotropic) {
      rx *= anisotropic.sx;
      ry *= anisotropic.sy;
    }

    // Uniform scaling
    rx *= scale;
    ry *= scale;

    // Reverse rotation
    const irx = rx * cosR + ry * sinR * -1;
    const iry = rx * sinR + ry * cosR;

    // Apply jitter
    const jx = jitter ? (seededRand(seed, x + y) - 0.5) * jitter : 0;
    const jy = jitter ? (seededRand(seed, x - y) - 0.5) * jitter : 0;

    // Translate back to center and optional offset
    const tx = irx + center.x + (translate?.dx || 0) + jx;
    const ty = iry + center.y + (translate?.dy || 0) + jy;

    return { x: clamp(tx, 2, 98), y: clamp(ty, 2, 98) };
  };

  // Helper to compute centroid of polygon
  const getCentroid = (coords: number[][]) => {
    const valid = coords.filter(c => Array.isArray(c) && c.length >= 2);
    if (!valid.length) return { x: 50, y: 50 };
    const sum = valid.reduce((acc, [vx, vy]) => ({ x: acc.x + vx, y: acc.y + vy }), { x: 0, y: 0 });
    return { x: sum.x / valid.length, y: sum.y / valid.length };
  };
  
  // Handle zoom
  const handleZoomIn = () => setZoom(prev => Math.min(prev + 0.2, 2.5));
  const handleZoomOut = () => setZoom(prev => Math.max(prev - 0.2, 0.5));
  
  // Handle reset view
  const handleResetView = () => {
    setZoom(DEFAULT_ZOOM);
    setPan(DEFAULT_PAN);
  };
  
  // Handle layer toggle
  const handleToggleLayers = () => setShowOverlays(prev => !prev);
  
  // Handle inspect mode
  const handleInspectClick = (e: React.MouseEvent<SVGSVGElement>) => {
    if (!inspectMode) return;
    
    const svg = e.currentTarget;
    const rect = svg.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * 100;
    const y = ((e.clientY - rect.top) / rect.height) * 100;
    
    // Determine feature type
    let feature = "Background";
    if (analysisData?.map_layers?.excavation_mask) {
      feature = "Excavation Area";
    }
    if (analysisData?.map_layers?.no_go_zone) {
      feature = "No-Go Zone";
    }
    if (analysisData?.map_layers?.legal_boundary) {
      feature = "Legal Boundary";
    }
    
    setInspectCoords({ x, y, feature });
  };
  
  // Reset inspect coords when mode is toggled off
  useEffect(() => {
    if (!inspectMode) setInspectCoords(null);
  }, [inspectMode]);

  // Smooth camera transition on region change: slight zoom-out, pan, then zoom-in
  useEffect(() => {
    if (!lat || !lng) return;

    const timeouts: number[] = [];
    const isRegionChange = prevMine !== selectedMine;

    if (isRegionChange) {
      // Show location change notice
      setLocationChangeNotice(`${mineName} • ${region}`);
      timeouts.push(window.setTimeout(() => {
        setLocationChangeNotice(null);
      }, 2800));

      // Fade out overlays temporarily for visual transition
      setOverlayFadeOut(true);
      setPrevMine(selectedMine);
    }

    // Derive a subtle target pan based on lat/lng to keep motion plausible but minimal
    const targetPan = {
      x: (lng % 1 - 0.5) * 8,
      y: (lat % 1 - 0.5) * 8,
    };

    // Step 1: zoom out slightly
    setZoom(prev => Math.max(0.82, prev - 0.2));

    // Step 2: pan towards new region center
    timeouts.push(window.setTimeout(() => {
      setPan(targetPan);
    }, 160));

    // Step 3: zoom back in to target level
    timeouts.push(window.setTimeout(() => {
      setZoom(DEFAULT_ZOOM);
      if (isRegionChange) {
        setOverlayFadeOut(false);
      }
    }, 420));

    // Cleanup timers
    return () => {
      timeouts.forEach(t => window.clearTimeout(t));
    };
  }, [lat, lng, selectedMine, DEFAULT_ZOOM, mineName, region]);
  
  const viewportTransform = {
    transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
    transformOrigin: 'center center',
    transition: 'transform 0.25s ease-out',
  } as const;
  
  return (
    <div className="w-full h-full relative bg-aurora-charcoal overflow-hidden">
      {/* Map viewport: basemap + overlays share the same transform to stay aligned */}
      <div className="absolute inset-0" style={viewportTransform}>
        {/* Real Satellite Basemap Layer - with fallback */}
        <div 
          className="absolute inset-0 w-full h-full"
          style={{
            backgroundImage: `url('${basemapTileUrl}'), ${basemapFallback}`,
            backgroundSize: 'cover, cover',
            backgroundPosition: 'center, center',
            backgroundColor: 'hsl(95 11% 14%)',
            opacity: 0.78,
            filter: 'brightness(0.82) contrast(1.15) saturate(0.9)',
            zIndex: 1,
          }}
        />
        
        {/* Satellite texture overlay for realism */}
        <div 
          className="absolute inset-0 w-full h-full"
          style={{
            background: `
              radial-gradient(ellipse at 55% 35%, hsl(80 12% 16% / 0.18) 0%, transparent 45%),
              radial-gradient(ellipse at 25% 65%, hsl(35 18% 14% / 0.14) 0%, transparent 35%),
              radial-gradient(ellipse at 75% 75%, hsl(25 12% 11% / 0.18) 0%, transparent 30%),
              linear-gradient(180deg, hsl(220 15% 9% / 0.1) 0%, hsl(220 12% 7% / 0.16) 100%)
            `,
            zIndex: 2,
            pointerEvents: 'none',
          }}
        />
        
        {/* Subtle grid overlay */}
        <div 
          className="absolute inset-0 w-full h-full opacity-[0.06]"
          style={{
            backgroundImage: `
              linear-gradient(hsl(var(--foreground)) 1px, transparent 1px),
              linear-gradient(90deg, hsl(var(--foreground)) 1px, transparent 1px)
            `,
            backgroundSize: '60px 60px',
            zIndex: 3,
            pointerEvents: 'none',
          }}
        />
        
        {/* Scan line animation */}
        <div className="absolute inset-0 overflow-hidden pointer-events-none" style={{ zIndex: 4 }}>
          <div 
            className="absolute left-0 right-0 h-[2px] bg-gradient-to-r from-transparent via-primary/20 to-transparent"
            style={{
              animation: 'scan 8s linear infinite',
              top: '0%',
            }}
          />
        </div>

        {/* Map features SVG */}
        <svg 
          className="absolute inset-0 w-full h-full" 
          viewBox="0 0 100 100" 
          preserveAspectRatio="none"
          style={{
            cursor: inspectMode ? 'crosshair' : 'default',
            opacity: overlayFadeOut ? 0.4 : 1,
            transition: 'opacity 0.2s ease-in-out',
            zIndex: 5,
          }}
          onClick={handleInspectClick}
        >
        <defs>
          <filter id="glow">
            <feGaussianBlur stdDeviation="0.5" result="coloredBlur"/>
            <feMerge>
              <feMergeNode in="coloredBlur"/>
              <feMergeNode in="SourceGraphic"/>
            </feMerge>
          </filter>
        </defs>

        {/* Dynamic Legal boundary from analysisData */}
        {showLegalBoundary && analysisData?.map_layers?.legal_boundary && analysisData.map_layers.legal_boundary.geometry?.coordinates && (() => {
          try {
            const coords = analysisData.map_layers.legal_boundary.geometry.coordinates[0];
            if (!Array.isArray(coords)) return null;
            const centroid = getCentroid(coords);
            const transformed = coords
              .map((coord: any, idx: number) => {
                if (Array.isArray(coord) && coord.length >= 2 && typeof coord[0] === 'number' && typeof coord[1] === 'number') {
                  const { x, y } = transformPoint(coord[0], coord[1], {
                    scale: 0.55,
                    center: centroid,
                    jitter: 1.4,
                  });
                  return `${x},${y}`;
                }
                return '';
              })
              .filter(Boolean)
              .join(' ');

            if (!transformed) return null;

            return (
              <polygon
                points={transformed}
                fill="none"
                stroke="hsl(var(--legal-boundary))"
                strokeWidth="0.4"
                strokeDasharray="3,1.5"
                opacity="0.9"
                filter="url(#glow)"
              />
            );
          } catch (error) {
            console.warn('Error processing legal boundary coordinates:', error);
            return null;
          }
        })()}
        
        {/* Dynamic No-go zones from analysisData */}
        {showNoGoZones && analysisData?.map_layers?.no_go_zone && analysisData.map_layers.no_go_zone.features && (() => {
          try {
            return (
              <>
                {analysisData.map_layers.no_go_zone.features
                  .filter((feature: any) => feature?.geometry?.coordinates?.[0])
                  .map((feature: any, index: number) => {
                    try {
                      const coords = feature.geometry.coordinates[0];
                      if (!Array.isArray(coords)) return null;
                      const centroid = getCentroid(coords);
                      const edgePush = {
                        dx: (centroid.x - 50) * 0.12,
                        dy: (centroid.y - 50) * 0.12,
                      };
                      const points = coords
                        .map((coord: any) => {
                          if (Array.isArray(coord) && coord.length >= 2 && typeof coord[0] === 'number' && typeof coord[1] === 'number') {
                            const { x, y } = transformPoint(coord[0], coord[1], {
                              scale: 0.38,
                              center: centroid,
                              jitter: 1.0,
                              translate: edgePush,
                            });
                            return `${x},${y}`;
                          }
                          return '';
                        })
                        .filter(Boolean)
                        .join(' ');

                      if (!points) return null;

                      return (
                        <polygon
                          key={index}
                          points={points}
                          fill="hsl(var(--no-go-zone))"
                          fillOpacity="0.18"
                          stroke="hsl(var(--no-go-zone))"
                          strokeWidth="0.35"
                          opacity="0.95"
                        />
                      );
                    } catch (error) {
                      console.warn('Error processing no-go zone coordinates:', error);
                      return null;
                    }
                  })}
              </>
            );
          } catch (error) {
            console.warn('Error processing no-go zones:', error);
            return null;
          }
        })()}
        
        {/* Dynamic Excavation areas from analysisData */}
        {showOverlays && showExcavation && analysisData?.map_layers?.excavation_mask && analysisData.map_layers.excavation_mask.geometry?.coordinates && (() => {
          try {
            const coords = analysisData.map_layers.excavation_mask.geometry.coordinates[0];
            if (!Array.isArray(coords)) return null;
            const centroid = getCentroid(coords);
            const translateAlongDir = {
              dx: Math.cos(degToRad(expansionAngle)) * 2.5,
              dy: Math.sin(degToRad(expansionAngle)) * 2.5,
            };
            const points = coords
              .map((coord: any) => {
                if (Array.isArray(coord) && coord.length >= 2 && typeof coord[0] === 'number' && typeof coord[1] === 'number') {
                  const { x, y } = transformPoint(coord[0], coord[1], {
                    scale: 0.32,
                    center: centroid,
                    rotate: expansionAngle,
                    anisotropic: { sx: 1.35, sy: 0.55 },
                    translate: translateAlongDir,
                    jitter: 0.8,
                  });
                  return `${x},${y}`;
                }
                return '';
              })
              .filter(Boolean)
              .join(' ');
            
            if (!points) return null;
            
            return (
              <polygon
                points={points}
                fill="hsl(var(--excavation-area))"
                fillOpacity="0.28"
                stroke="hsl(var(--excavation-area))"
                strokeWidth="0.3"
              />
            );
          } catch (error) {
            console.warn('Error processing excavation coordinates:', error);
            return null;
          }
        })()}
        
        {/* Violation markers from analysisData */}
        {showOverlays && showNoGoZones && analysisData?.violations && analysisData.violations.map((violation: any, index: number) => {
          const centroid = { x: violation.x ?? 50, y: violation.y ?? 50 };
          const shifted = transformPoint(centroid.x, centroid.y, {
            scale: 0.4,
            center: getCentroid([[centroid.x, centroid.y]]),
            jitter: 0.6,
            translate: { dx: -1.5, dy: -1.5 },
          });
          return (
            <circle 
              key={index}
              cx={shifted.x} 
              cy={shifted.y} 
              r="0.9" 
              fill="hsl(var(--status-warning))" 
              opacity="0.9"
            >
              <animate attributeName="r" values="0.9;1.3;0.9" dur="2s" repeatCount="indefinite" />
            </circle>
          );
        })}
      </svg>

      </div> {/* end viewport transform container */}

      {/* Basemap attribution label */}
      <div className="absolute top-4 left-1/2 transform -translate-x-1/2 px-3 py-1.5 bg-card/90 backdrop-blur-sm rounded-md border border-border">
        <p className="text-[10px] text-muted-foreground font-medium">
          🛰️ Basemap: Satellite Imagery
        </p>
      </div>

      {/* Location change notice */}
      {locationChangeNotice && (
        <div className="absolute top-14 left-1/2 transform -translate-x-1/2 px-4 py-2 bg-primary/95 text-primary-foreground backdrop-blur-sm rounded-lg border border-primary/50 shadow-lg animate-in fade-in zoom-in-75 duration-200">
          <p className="text-sm font-semibold">{locationChangeNotice}</p>
        </div>
      )}

      {/* Map controls */}
      <div className="absolute top-4 right-4 flex flex-col gap-1.5">
        <Button 
          variant="secondary" 
          size="icon" 
          className="w-9 h-9 bg-card/95 backdrop-blur-sm border border-border hover:bg-muted hover:border-primary/30 transition-all"
          onClick={handleZoomIn}
          aria-label="Zoom in"
        >
          <ZoomIn className="w-4 h-4" />
        </Button>
        <Button 
          variant="secondary" 
          size="icon" 
          className="w-9 h-9 bg-card/95 backdrop-blur-sm border border-border hover:bg-muted hover:border-primary/30 transition-all"
          onClick={handleZoomOut}
          aria-label="Zoom out"
        >
          <ZoomOut className="w-4 h-4" />
        </Button>
        <Button 
          variant="secondary" 
          size="icon" 
          className={`w-9 h-9 bg-card/95 backdrop-blur-sm border ${showOverlays ? 'border-border' : 'border-primary/40'} hover:bg-muted hover:border-primary/30 transition-all`}
          onClick={handleToggleLayers}
          aria-label="Toggle overlays"
        >
          <Crosshair className="w-4 h-4" />
        </Button>
        <Button 
          variant="secondary" 
          size="icon" 
          className="w-9 h-9 bg-card/95 backdrop-blur-sm border border-border hover:bg-muted hover:border-primary/30 transition-all"
          onClick={handleResetView}
          aria-label="Reset view"
        >
          <Compass className="w-4 h-4" />
        </Button>
        <Button 
          variant="secondary" 
          size="icon" 
          className={`w-9 h-9 bg-card/95 backdrop-blur-sm border ${inspectMode ? 'border-primary/50' : 'border-border'} hover:bg-muted hover:border-primary/30 transition-all`}
          onClick={() => setInspectMode(prev => !prev)}
          aria-label="Inspect mode"
        >
          <Maximize2 className="w-4 h-4" />
        </Button>
      </div>

      {/* Legend */}
      <div className="absolute top-4 left-4 p-4 bg-card/95 backdrop-blur-sm rounded-lg border border-border">
        <p className="text-[10px] text-muted-foreground uppercase tracking-wider mb-3 font-semibold">Legend</p>
        <div className="space-y-2.5">
          <div className="flex items-center gap-3">
            <div className="w-6 h-[3px] border border-dashed border-legal rounded-sm" />
            <span className="text-xs text-foreground">Legal Boundary</span>
          </div>
          <div className="flex items-center gap-3">
            <div className="w-6 h-4 bg-nogozone/25 border border-nogozone/60 rounded-sm" />
            <span className="text-xs text-foreground">No-Go Zone</span>
          </div>
          <div className="flex items-center gap-3">
            <div className="w-6 h-4 bg-excavation/35 rounded-full" />
            <span className="text-xs text-foreground">Excavation</span>
          </div>
          <div className="flex items-center gap-3">
            <div className="w-3 h-3 bg-status-warning rounded-full animate-pulse" />
            <span className="text-xs text-foreground">Violation</span>
          </div>
        </div>
      </div>

      {/* Scale bar */}
      <div className="absolute bottom-4 left-4 flex items-center gap-2">
        <div className="flex">
          <div className="w-10 h-1.5 bg-foreground/70 rounded-l-sm" />
          <div className="w-10 h-1.5 bg-foreground/30 rounded-r-sm" />
        </div>
        <span className="text-xs font-mono text-muted-foreground">500m</span>
      </div>

      {/* Coordinates */}
      <div className="absolute bottom-4 right-4 px-3 py-2 bg-card/95 backdrop-blur-sm rounded-lg border border-border space-y-1">
        <p className="text-xs font-mono text-foreground">
          {lat !== 0 && lng !== 0 ? `${lat.toFixed(4)}°N, ${lng.toFixed(4)}°E` : 'No coordinates available'}
        </p>
        <p className="text-[10px] text-muted-foreground">{mineName}, {region}</p>
        {inspectMode && (
          <div className="text-[10px] text-primary font-mono">
            {inspectCoords
              ? `Inspect: ${inspectCoords.x.toFixed(1)}, ${inspectCoords.y.toFixed(1)} • ${inspectCoords.feature}`
              : 'Inspect: click map to probe'}
          </div>
        )}
      </div>

      {/* Subtle vignette overlay */}
      <div 
        className="absolute inset-0 pointer-events-none"
        style={{
          background: 'radial-gradient(ellipse at center, transparent 40%, hsl(220 15% 5% / 0.4) 100%)',
        }}
      />

      <style>{`
        @keyframes scan {
          0% { top: 0%; opacity: 0; }
          10% { opacity: 1; }
          90% { opacity: 1; }
          100% { top: 100%; opacity: 0; }
        }
      `}</style>
    </div>
  );
};

export default MapPanel;
