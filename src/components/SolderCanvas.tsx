import React, { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Flame, Trash2, Wind, ZoomIn, ZoomOut, RefreshCw, Maximize2 } from 'lucide-react';
import { PadState, COMPONENT_REGISTRY, ComponentInstance } from '../types';
import { GRID_COLS, GRID_ROWS } from '../data';

interface SolderCanvasProps {
  pads: Record<string, PadState>;
  components: ComponentInstance[];
  onChangePads: (pads: Record<string, PadState>) => void;
  activeTool: string;
}

export default function SolderCanvas({
  pads,
  components,
  onChangePads,
  activeTool,
}: SolderCanvasProps) {
  const [activePadId, setActivePadId] = useState<string | null>(null);
  const [isHeating, setIsHeating] = useState(false);
  const [smokes, setSmokes] = useState<{ id: number; x: number; y: number }[]>([]);
  
  // Viewport Zoom & Pan State for Mobile touch optimization
  const [zoom, setZoom] = useState(1.1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const activePointers = useRef<Record<number, { clientX: number; clientY: number }>>({});
  const isDragging = useRef(false);
  const dragStart = useRef({ x: 0, y: 0, panX: 0, panY: 0 });
  const startPinchDist = useRef(0);
  const startPinchZoom = useRef(1);
  const pointerIsDownRef = useRef(false);

  const smokeIdCounter = useRef(0);

  // Sound effects using standard Web Audio API
  const playSolderSizzle = () => {
    try {
      const ctx = new (window.AudioContext || (window as any).webkitAudioContext)();
      const bufferSize = ctx.sampleRate * 0.15; // 0.15s sizzle
      const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < bufferSize; i++) {
        data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / bufferSize, 2) * 0.12;
      }
      const noise = ctx.createBufferSource();
      noise.buffer = buffer;
      
      const filter = ctx.createBiquadFilter();
      filter.type = 'highpass';
      filter.frequency.setValueAtTime(1500, ctx.currentTime);

      noise.connect(filter);
      filter.connect(ctx.destination);
      noise.start();
    } catch (e) {
      // Audio context block fallback
    }
  };

  const playPumpClick = () => {
    try {
      const ctx = new (window.AudioContext || (window as any).webkitAudioContext)();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      
      osc.type = 'sine';
      osc.frequency.setValueAtTime(80, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(1, ctx.currentTime + 0.15);
      
      gain.gain.setValueAtTime(0.3, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.15);
      
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.15);
    } catch (e) {}
  };

  // Find component pins sitting on a specific pad
  const getPinsOnPad = (padId: string) => {
    const list: { comp: ComponentInstance; pinName: string; color: string }[] = [];
    components.forEach(comp => {
      comp.pins.forEach(pin => {
        if (pin.padId === padId) {
          const meta = COMPONENT_REGISTRY[comp.type];
          list.push({ comp, pinName: pin.name, color: meta ? meta.color : '#888' });
        }
      });
    });
    return list;
  };

  // Trigger smoke animation on solder action
  const addSmoke = (x: number, y: number) => {
    const id = smokeIdCounter.current++;
    setSmokes(prev => [...prev, { id, x, y }]);
    setTimeout(() => {
      setSmokes(prev => prev.filter(s => s.id !== id));
    }, 1200);
  };

  // Solder heating tick loop
  useEffect(() => {
    if (isHeating && activePadId && activeTool === 'solder_iron') {
      const interval = setInterval(() => {
        const newPads = { ...pads };
        const pad = newPads[activePadId];
        if (!pad) return;

        // Increase heat
        if (pad.heat < 100) {
          pad.heat = Math.min(100, pad.heat + 20);
        }

        // Once hot, apply solder automatically
        if (pad.heat >= 80) {
          if (pad.solderLevel === 0) {
            playSolderSizzle();
            addSmoke(pad.x, pad.y);
          }
          
          pad.solderLevel = Math.min(130, pad.solderLevel + 12);

          // Check for solder bridge if we overflow 100%
          if (pad.solderLevel > 105) {
            // Find adjacent pads
            const adjCoords = [
              { x: pad.x - 1, y: pad.y },
              { x: pad.x + 1, y: pad.y },
              { x: pad.x, y: pad.y - 1 },
              { x: pad.x, y: pad.y + 1 },
            ];

            adjCoords.forEach(c => {
              const neighborId = `pad_${c.x}_y${c.y}`;
              if (newPads[neighborId]) {
                const neighbor = newPads[neighborId];
                // Bridge happens if both have solder
                if (neighbor.solderLevel >= 30) {
                  if (!pad.bridgedTo.includes(neighborId)) {
                    pad.bridgedTo.push(neighborId);
                  }
                  if (!neighbor.bridgedTo.includes(pad.id)) {
                    neighbor.bridgedTo.push(pad.id);
                  }
                }
              }
            });
          }
        }

        onChangePads(newPads);
      }, 100);

      return () => clearInterval(interval);
    } else if (!isHeating && activePadId) {
      // Cool down pads
      const interval = setInterval(() => {
        const newPads = { ...pads };
        let updated = false;
        
        for (const id in newPads) {
          if (newPads[id].heat > 0) {
            newPads[id].heat = Math.max(0, newPads[id].heat - 15);
            updated = true;
          }
        }

        if (updated) {
          onChangePads(newPads);
        } else {
          clearInterval(interval);
        }
      }, 150);

      return () => clearInterval(interval);
    }
  }, [isHeating, activePadId, activeTool, pads]);

  const handlePadInteractionStart = (padId: string) => {
    setActivePadId(padId);
    
    if (activeTool === 'solder_iron') {
      setIsHeating(true);
    } else if (activeTool === 'desolder_pump') {
      // Siphon solder out
      const newPads = { ...pads };
      const pad = newPads[padId];
      if (pad && pad.solderLevel > 0) {
        playPumpClick();
        pad.solderLevel = 0;
        pad.heat = 0;
        
        // Remove all bridges
        pad.bridgedTo.forEach(nid => {
          const neigh = newPads[nid];
          if (neigh) {
            neigh.bridgedTo = neigh.bridgedTo.filter(id => id !== padId);
          }
        });
        pad.bridgedTo = [];
        
        onChangePads(newPads);
        addSmoke(pad.x, pad.y);
      }
    }
  };

  const handlePadInteractionEnd = () => {
    setIsHeating(false);
    setActivePadId(null);
  };

  // MULTI-TOUCH INTUITIVE PAN & ZOOM GESTURE IMPLEMENTATION
  const getPinchDistance = (p1: { clientX: number; clientY: number }, p2: { clientX: number; clientY: number }) => {
    return Math.sqrt(Math.pow(p1.clientX - p2.clientX, 2) + Math.pow(p1.clientY - p2.clientY, 2));
  };

  const handlePointerDown = (e: React.PointerEvent) => {
    activePointers.current[e.pointerId] = { clientX: e.clientX, clientY: e.clientY };
    const numPointers = Object.keys(activePointers.current).length;
    pointerIsDownRef.current = true;

    if (numPointers === 1) {
      // If right click, middle click, shift click, OR if we are just clicking background with iron or pump, we pan
      const isSystemPan = e.button === 1 || e.button === 2 || e.shiftKey;
      
      // On mobile/tablet, single-touch dragging pans if they hit the board background, 
      // or if they are in select mode. If they tap a pad, it will solder.
      const isBackground = (e.target as HTMLElement).tagName === 'svg' || (e.target as HTMLElement).id === 'board-wrapper-div';

      if (isSystemPan || isBackground) {
        isDragging.current = true;
        dragStart.current = {
          x: e.clientX,
          y: e.clientY,
          panX: pan.x,
          panY: pan.y
        };
      } else {
        // Find if they tapped a pad directly
        const element = document.elementFromPoint(e.clientX, e.clientY);
        const padElement = element?.closest('[data-pad-id]');
        if (padElement) {
          const padId = padElement.getAttribute('data-pad-id');
          if (padId) {
            handlePadInteractionStart(padId);
          }
        }
      }
    } else if (numPointers === 2) {
      // Multi-touch pinch-to-zoom init
      isDragging.current = false;
      const ids = Object.keys(activePointers.current).map(Number);
      const p1 = activePointers.current[ids[0]];
      const p2 = activePointers.current[ids[1]];
      startPinchDist.current = getPinchDistance(p1, p2);
      startPinchZoom.current = zoom;

      const midX = (p1.clientX + p2.clientX) / 2;
      const midY = (p1.clientY + p2.clientY) / 2;
      dragStart.current = {
        x: midX,
        y: midY,
        panX: pan.x,
        panY: pan.y
      };
    }

    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!activePointers.current[e.pointerId]) return;
    activePointers.current[e.pointerId] = { clientX: e.clientX, clientY: e.clientY };
    const numPointers = Object.keys(activePointers.current).length;

    if (numPointers === 1) {
      if (isDragging.current) {
        // Drag panning
        const dx = e.clientX - dragStart.current.x;
        const dy = e.clientY - dragStart.current.y;
        setPan({
          x: dragStart.current.panX + dx,
          y: dragStart.current.panY + dy
        });
      } else if (pointerIsDownRef.current && (activeTool === 'solder_iron' || activeTool === 'desolder_pump')) {
        // MOBILE DRAG TO SOLDER GESTURE:
        // Use client coordinates and find the closest copper pad elements dynamically!
        const element = document.elementFromPoint(e.clientX, e.clientY);
        const padElement = element?.closest('[data-pad-id]');
        
        if (padElement) {
          const padId = padElement.getAttribute('data-pad-id');
          if (padId) {
            if (padId !== activePadId) {
              handlePadInteractionStart(padId);
            }
          }
        } else {
          // Off pad, terminate active heating state
          if (activeTool === 'solder_iron') {
            setIsHeating(false);
          }
        }
      }
    } else if (numPointers === 2) {
      // Two fingers pinch zooming & panning simultaneously
      const ids = Object.keys(activePointers.current).map(Number);
      const p1 = activePointers.current[ids[0]];
      const p2 = activePointers.current[ids[1]];

      const dist = getPinchDistance(p1, p2);
      if (startPinchDist.current > 0) {
        const factor = dist / startPinchDist.current;
        const nextZoom = Math.max(0.7, Math.min(3.8, startPinchZoom.current * factor));
        setZoom(nextZoom);
      }

      const midX = (p1.clientX + p2.clientX) / 2;
      const midY = (p1.clientY + p2.clientY) / 2;
      const dx = midX - dragStart.current.x;
      const dy = midY - dragStart.current.y;
      setPan({
        x: dragStart.current.panX + dx,
        y: dragStart.current.panY + dy
      });
    }
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    delete activePointers.current[e.pointerId];
    pointerIsDownRef.current = false;
    
    if (Object.keys(activePointers.current).length < 2) {
      startPinchDist.current = 0;
    }
    if (Object.keys(activePointers.current).length === 0) {
      isDragging.current = false;
      handlePadInteractionEnd();
    }
    
    try {
      (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
    } catch (e) {}
  };

  const handleWheel = (e: React.WheelEvent) => {
    const delta = -e.deltaY * 0.0015;
    const nextZoom = Math.max(0.7, Math.min(3.8, zoom + delta));
    setZoom(nextZoom);
  };

  // Preset utilities for zooming
  const handleZoomIn = () => setZoom(prev => Math.min(3.8, prev + 0.25));
  const handleZoomOut = () => setZoom(prev => Math.max(0.7, prev - 0.25));
  const handleRecenter = () => {
    setZoom(1.1);
    setPan({ x: 0, y: 0 });
  };

  return (
    <div className="relative select-none flex flex-col items-center justify-center p-2 w-full" id="solder-board-container">
      {/* Simulation Info bar */}
      <div className="text-center mb-2.5 flex items-center justify-center gap-2 bg-slate-900/80 py-2 px-4 rounded-xl border border-orange-500/30 shadow-inner w-full max-w-[640px]">
        <Flame className="w-4.5 h-4.5 text-orange-400 animate-pulse flex-shrink-0" />
        <span className="text-xs text-slate-200 font-medium font-sans">
          {activeTool === 'solder_iron'
            ? "Glissez votre doigt / cliquez pour souder. Pincez pour Zoomer, faites glisser 2 doigts pour naviguer."
            : activeTool === 'desolder_pump'
            ? "Tapez sur une soudure ou faites glisser votre outil pour aspirer l'étain."
            : "Sélectionnez un outil de soudure à gauche pour commencer."}
        </span>
      </div>

      {/* Solder PCB Canvas Frame */}
      <div 
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onPointerLeave={handlePointerUp}
        onWheel={handleWheel}
        className="relative w-full max-w-[640px] border-4 border-slate-700 bg-slate-950 p-4 rounded-2xl shadow-2xl overflow-hidden touch-none select-none cursor-grab active:cursor-grabbing"
      >
        {/* Front representation grid of copper pads */}
        <div 
          id="board-wrapper-div"
          className="relative aspect-[12/10] w-full min-w-[320px]"
          style={{
            transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
            transformOrigin: 'center center',
            transition: isDragging.current || Object.keys(activePointers.current).length > 0 ? 'none' : 'transform 0.1s ease-out'
          }}
        >
          <svg
            viewBox={`0 0 ${GRID_COLS * 40} ${GRID_ROWS * 40}`}
            className="w-full h-full pointer-events-auto"
            style={{ backgroundImage: 'radial-gradient(circle, #10412b 10%, #0a2d1d 90%)' }}
          >
            {/* PCB tracks / Grid Lines representing substrate details */}
            <g opacity="0.15" pointerEvents="none">
              {Array.from({ length: GRID_COLS }).map((_, i) => (
                <line
                  key={`v-${i}`}
                  x1={i * 40 + 20}
                  y1={0}
                  x2={i * 40 + 20}
                  y2={GRID_ROWS * 40}
                  stroke="#22c55e"
                  strokeWidth="2"
                />
              ))}
              {Array.from({ length: GRID_ROWS }).map((_, i) => (
                <line
                  key={`h-${i}`}
                  x1={0}
                  y1={i * 40 + 20}
                  x2={GRID_COLS * 40}
                  y2={i * 40 + 20}
                  stroke="#22c55e"
                  strokeWidth="2"
                />
              ))}
            </g>

            {/* Solder bridges / links between pads */}
            {Object.values(pads).map(pad =>
              pad.bridgedTo.map(neighborId => {
                const neighbor = pads[neighborId];
                if (!neighbor || neighbor.id < pad.id) return null; // Avoid drawing duplicate lines
                return (
                  <line
                    key={`bridge-${pad.id}-${neighborId}`}
                    x1={pad.x * 40 + 20}
                    y1={pad.y * 40 + 20}
                    x2={neighbor.x * 40 + 20}
                    y2={neighbor.y * 40 + 20}
                    stroke="url(#solder-metallic)"
                    strokeWidth="14"
                    strokeLinecap="round"
                    className="drop-shadow-lg"
                    pointerEvents="none"
                  />
                );
              })
            )}

            {/* Solder Pads */}
            {Object.values(pads).map(pad => {
              const pins = getPinsOnPad(pad.id);
              const hasPins = pins.length > 0;
              const cx = pad.x * 40 + 20;
              const cy = pad.y * 40 + 20;

              // Compute colors and radius based on Solder state
              const isPristine = pad.solderLevel === 0;
              const isColdJoint = pad.solderLevel > 0 && pad.solderLevel < 25;
              const isGoodJoint = pad.solderLevel >= 25 && pad.solderLevel <= 100;
              const isOverflown = pad.solderLevel > 100;

              return (
                <g
                  key={pad.id}
                  data-pad-id={pad.id}
                  className="cursor-pointer group"
                >
                  {/* Outer touch expansion zone */}
                  <circle
                    cx={cx}
                    cy={cy}
                    r="19"
                    fill="transparent"
                  />

                  {/* Thermal Heat Indicator Ring */}
                  {pad.heat > 0 && (
                    <circle
                      cx={cx}
                      cy={cy}
                      r={14 + pad.heat * 0.06}
                      fill="none"
                      stroke="#ef4444"
                      strokeWidth="2.5"
                      opacity={pad.heat / 100}
                      className="animate-pulse"
                      pointerEvents="none"
                    />
                  )}

                  {/* Copper Base Ring of Perfboard */}
                  <circle
                    cx={cx}
                    cy={cy}
                    r="11"
                    fill="#1e293b"
                    stroke="#e2e8f0"
                    strokeWidth="1"
                    className="group-hover:stroke-teal-400 transition-colors"
                    pointerEvents="none"
                  />
                  <circle
                    cx={cx}
                    cy={cy}
                    r="8"
                    fill="#111827"
                    stroke="#d97706" // copper border
                    strokeWidth="1.5"
                    pointerEvents="none"
                  />

                  {/* Solder blob layer */}
                  {pad.solderLevel > 0 && (
                    <circle
                      cx={cx}
                      cy={cy}
                      r={Math.min(9.5, 4 + pad.solderLevel * 0.065)}
                      fill={isColdJoint ? 'url(#solder-cold)' : 'url(#solder-metallic)'}
                      stroke={isColdJoint ? '#64748b' : '#cbd5e1'}
                      strokeWidth="0.5"
                      className="drop-shadow-md"
                      pointerEvents="none"
                    />
                  )}

                  {/* Component wire pin lead sticking out of board */}
                  {hasPins && (
                    <g pointerEvents="none">
                      {/* Solder lead center stub */}
                      <circle
                        cx={cx}
                        cy={cy}
                        r="2.5"
                        fill="#1f2937"
                        stroke="#94a3b8"
                        strokeWidth="1"
                      />
                      {/* Highlight component origin indicator */}
                      <circle
                        cx={cx}
                        cy={cy}
                        r="1.2"
                        fill={pins[0].color}
                      />
                    </g>
                  )}

                  {/* Hover status popover */}
                  <title>
                    {`Pastille (${pad.x}, ${pad.y})${
                      pad.solderLevel > 0 ? `\nÉtain: ${Math.floor(pad.solderLevel)}%` : '\nNon soudé'
                    }${hasPins ? `\nComposant: ${pins.map(p => `${p.comp.name} (${p.pinName})`).join(', ')}` : ''}`}
                  </title>
                </g>
              );
            })}

            {/* Definitions for gorgeous metallic radial gradients */}
            <defs>
              {/* Perfect, glossy shiny solder joint */}
              <radialGradient id="solder-metallic" cx="35%" cy="35%" r="65%">
                <stop offset="0%" stopColor="#ffffff" />
                <stop offset="25%" stopColor="#cbd5e1" />
                <stop offset="65%" stopColor="#94a3b8" />
                <stop offset="100%" stopColor="#475569" />
              </radialGradient>

              {/* Dull cold joint solder (bad contact!) */}
              <radialGradient id="solder-cold" cx="40%" cy="40%" r="60%">
                <stop offset="0%" stopColor="#cbd5e1" />
                <stop offset="40%" stopColor="#94a3b8" />
                <stop offset="100%" stopColor="#334155" />
              </radialGradient>
            </defs>
          </svg>

          {/* Floating micro puff-smokes for sizzle feedback */}
          <AnimatePresence>
            {smokes.map(smoke => (
              <motion.div
                key={smoke.id}
                initial={{ opacity: 0.8, scale: 0.3, y: smoke.y * 4 - 10, x: smoke.x * 4 }}
                animate={{ opacity: 0, scale: 1.8, y: smoke.y * 4 - 35 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 1.1, ease: 'easeOut' }}
                className="absolute text-slate-300 pointer-events-none flex flex-col items-center"
                style={{
                  left: `${(smoke.x / GRID_COLS) * 100}%`,
                  top: `${(smoke.y / GRID_ROWS) * 100}%`,
                  transform: 'translate(-50%, -50%)',
                }}
              >
                <Wind className="w-5 h-5 opacity-40 blur-[1px]" />
                <span className="text-[9px] font-mono font-bold bg-slate-900/80 px-1 rounded text-orange-400">
                  pssssh !
                </span>
              </motion.div>
            ))}
          </AnimatePresence>
        </div>

        {/* Tactile Viewport control HUD overlay (Zoom / Center) */}
        <div className="absolute bottom-3 right-3 flex items-center gap-1.5 bg-slate-900/90 border border-slate-700 p-1.5 rounded-xl shadow-xl pointer-events-auto backdrop-blur-sm">
          <button
            onClick={handleZoomOut}
            className="w-8 h-8 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 flex items-center justify-center border border-slate-700 active:scale-95 transition-all"
            title="Zoom arrière"
          >
            <ZoomOut className="w-4 h-4" />
          </button>
          <button
            onClick={handleRecenter}
            className="w-8 h-8 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 flex items-center justify-center border border-slate-700 active:scale-95 transition-all text-[11px] font-bold"
            title="Réinitialiser la vue"
          >
            <Maximize2 className="w-4 h-4" />
          </button>
          <button
            onClick={handleZoomIn}
            className="w-8 h-8 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 flex items-center justify-center border border-slate-700 active:scale-95 transition-all"
            title="Zoom avant"
          >
            <ZoomIn className="w-4 h-4" />
          </button>
          <div className="text-[10px] text-slate-400 font-mono px-1.5 select-none min-w-[34px] text-center">
            {Math.round(zoom * 100)}%
          </div>
        </div>
      </div>

      {/* Technical legend for soldering quality */}
      <div className="mt-4 grid grid-cols-2 sm:grid-cols-4 gap-3 bg-slate-900/40 p-3 rounded-lg border border-slate-700 w-full max-w-[640px] text-xs">
        <div className="flex items-center gap-2">
          <div className="w-4 h-4 rounded-full border border-orange-500/50 bg-slate-950" />
          <span className="text-slate-300">Non soudé (Isolé)</span>
        </div>
        <div className="flex items-center gap-2">
          <div className="w-4 h-4 rounded-full bg-[#cbd5e1] border border-slate-500 shadow-inner" />
          <span className="text-slate-300">Soudure froide (&lt;25%)</span>
        </div>
        <div className="flex items-center gap-2">
          <div className="w-4 h-4 rounded-full bg-slate-400 border border-slate-200" style={{ backgroundImage: 'radial-gradient(circle, #fff, #94a3b8)' }} />
          <span className="text-slate-300">Soudure OK (Conducteur)</span>
        </div>
        <div className="flex items-center gap-2">
          <div className="w-5 h-4 rounded-full bg-slate-400 border border-slate-200" style={{ backgroundImage: 'radial-gradient(circle, #fff, #475569)' }} />
          <span className="text-slate-300">Pont d'étain (Court-circuit ?)</span>
        </div>
      </div>
    </div>
  );
}
