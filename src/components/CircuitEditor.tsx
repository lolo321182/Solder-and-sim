import React, { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { RotateCw, Trash2, Zap, AlertTriangle, Cpu, Flame, Layers, ZoomIn, ZoomOut, Maximize2, MousePointer, Cable, Eraser, Sparkles } from 'lucide-react';
import { ComponentInstance, WireInstance, PadState, ActiveTool, COMPONENT_REGISTRY, ComponentType } from '../types';
import { GRID_COLS, GRID_ROWS } from '../data';
import ThreeDWorld from './ThreeDWorld';
import SolderCanvas from './SolderCanvas';

interface CircuitEditorProps {
  components: ComponentInstance[];
  wires: WireInstance[];
  pads: Record<string, PadState>;
  onUpdateComponents: (comps: ComponentInstance[]) => void;
  onUpdateWires: (wires: WireInstance[]) => void;
  activeTool: ActiveTool;
  selectedComponentId: string | null;
  onSelectComponent: (id: string | null) => void;
  simulationVoltages?: Record<string, number>;
  componentCurrents?: Record<string, number>;
  activeMCUOutputs?: Record<string, Record<string, boolean>>;
  isShortCircuit: boolean;
  boardSide?: 'front' | 'back';
  onChangePads?: (pads: Record<string, PadState>) => void;
  onSelectTool?: (tool: ActiveTool) => void;
  onClearBoard?: () => void;
}

// Utility to get pin grid coordinates based on component (x, y) and rotation
export function getPinGridPosition(
  compX: number,
  compY: number,
  relX: number,
  relY: number,
  rotation: 0 | 90 | 180 | 270
): { x: number; y: number } {
  let dx = relX;
  let dy = relY;

  if (rotation === 90) {
    dx = -relY;
    dy = relX;
  } else if (rotation === 180) {
    dx = -relX;
    dy = -relY;
  } else if (rotation === 270) {
    dx = relY;
    dy = -relX;
  }

  return {
    x: Math.max(0, Math.min(GRID_COLS - 1, compX + dx)),
    y: Math.max(0, Math.min(GRID_ROWS - 1, compY + dy)),
  };
}

const getResistorColors = (ohms: number): string[] => {
  if (ohms <= 0) return ['#000000', '#000000', '#000000'];
  let digit1 = 0;
  let digit2 = 0;
  let multiplier = 0;
  const exponent = Math.floor(Math.log10(ohms));
  if (exponent < 1) {
    digit1 = ohms;
    digit2 = 0;
    multiplier = -1;
  } else {
    const firstTwo = Math.round(ohms / Math.pow(10, exponent - 1));
    if (firstTwo >= 100) {
      digit1 = 1;
      digit2 = 0;
      multiplier = exponent;
    } else {
      digit1 = Math.floor(firstTwo / 10);
      digit2 = firstTwo % 10;
      multiplier = exponent - 1;
    }
  }
  const colorMapHex = [
    '#000000', // Black
    '#78350f', // Brown
    '#ef4444', // Red
    '#f97316', // Orange
    '#facc15', // Yellow
    '#10b981', // Green
    '#3b82f6', // Blue
    '#a855f7', // Violet
    '#6b7280', // Gray
    '#ffffff', // White
  ];
  return [
    colorMapHex[Math.max(0, Math.min(9, digit1))] || '#78350f',
    colorMapHex[Math.max(0, Math.min(9, digit2))] || '#000000',
    colorMapHex[Math.max(0, Math.min(9, multiplier))] || '#000000',
  ];
};

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  color: string;
  type: 'spark' | 'smoke' | 'fire';
}

export default function CircuitEditor({
  components,
  wires,
  pads,
  onUpdateComponents,
  onUpdateWires,
  activeTool,
  selectedComponentId,
  onSelectComponent,
  simulationVoltages = {},
  componentCurrents = {},
  activeMCUOutputs = {},
  isShortCircuit,
  boardSide = 'front',
  onChangePads = () => {},
  onSelectTool,
  onClearBoard,
}: CircuitEditorProps) {
  const [wireStartPadId, setWireStartPadId] = useState<string | null>(null);
  const [wireColor, setWireColor] = useState<string>('#3b82f6'); // default blue wire
  const [hoveredPadId, setHoveredPadId] = useState<string | null>(null);

  // 2D Viewport Zoom & Pan State for Mobile touch optimization
  const [zoom, setZoom] = useState(1.1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const activePointers = useRef<Record<number, { clientX: number; clientY: number }>>({});
  const isDragging = useRef(false);
  const dragStart = useRef({ x: 0, y: 0, panX: 0, panY: 0 });
  const startPinchDist = useRef(0);
  const startPinchZoom = useRef(1);
  const pointerIsDownRef = useRef(false);

  // 3D Perspective Tilt State
  const [is3D, setIs3D] = useState<boolean>(true);
  const [tilt, setTilt] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const boardRef = useRef<HTMLDivElement>(null);

  // MULTI-TOUCH INTUITIVE PAN & ZOOM GESTURE IMPLEMENTATION
  const getPinchDistance = (p1: { clientX: number; clientY: number }, p2: { clientX: number; clientY: number }) => {
    return Math.sqrt(Math.pow(p1.clientX - p2.clientX, 2) + Math.pow(p1.clientY - p2.clientY, 2));
  };

  const handlePointerDown = (e: React.PointerEvent) => {
    if (is3D) return; // Only apply 2D pan/zoom in 2D mode
    activePointers.current[e.pointerId] = { clientX: e.clientX, clientY: e.clientY };
    const numPointers = Object.keys(activePointers.current).length;
    pointerIsDownRef.current = true;

    if (numPointers === 1) {
      const isSystemPan = e.button === 1 || e.button === 2 || e.shiftKey || activeTool === 'select';
      const isBackground = (e.target as HTMLElement).tagName === 'svg' || (e.target as HTMLElement).id === 'board-wrapper-2d';

      if (isSystemPan || isBackground) {
        isDragging.current = true;
        dragStart.current = {
          x: e.clientX,
          y: e.clientY,
          panX: pan.x,
          panY: pan.y
        };
      } else {
        // If they tapped a pad, handle wire drawing start or component placing
        const element = document.elementFromPoint(e.clientX, e.clientY);
        const padElement = element?.closest('[data-pad-id]');
        if (padElement) {
          const padId = padElement.getAttribute('data-pad-id');
          if (padId) {
            // Check if wire mode to trigger wire start pad
            if (activeTool === 'wire') {
              setWireStartPadId(padId);
            } else {
              handlePadClick(padId);
            }
          }
        }
      }
    } else if (numPointers === 2) {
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

    try {
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    } catch (err) {}
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (is3D) return;
    if (!activePointers.current[e.pointerId]) return;
    activePointers.current[e.pointerId] = { clientX: e.clientX, clientY: e.clientY };
    const numPointers = Object.keys(activePointers.current).length;

    if (numPointers === 1) {
      if (isDragging.current) {
        const dx = e.clientX - dragStart.current.x;
        const dy = e.clientY - dragStart.current.y;
        setPan({
          x: dragStart.current.panX + dx,
          y: dragStart.current.panY + dy
        });
      } else if (pointerIsDownRef.current) {
        // 1. MOBILE SWIPE-TO-WIRE / DRAG-TO-WIRE GESTURE
        if (activeTool === 'wire' && wireStartPadId) {
          const element = document.elementFromPoint(e.clientX, e.clientY);
          const padElement = element?.closest('[data-pad-id]');
          if (padElement) {
            const padId = padElement.getAttribute('data-pad-id');
            if (padId) {
              setHoveredPadId(padId);
            }
          } else {
            setHoveredPadId(null);
          }
        }
        
        // 2. SWIPE-TO-ERASE GESTURE on components or wires
        if (activeTool === 'eraser') {
          const element = document.elementFromPoint(e.clientX, e.clientY);
          
          // Check wires
          const wireElement = element?.closest('[data-wire-id]');
          if (wireElement) {
            const wireId = wireElement.getAttribute('data-wire-id');
            if (wireId) {
              onUpdateWires(wires.filter(w => w.id !== wireId));
              return;
            }
          }

          // Check components
          const compElement = element?.closest('[data-component-id]');
          if (compElement) {
            const compId = compElement.getAttribute('data-component-id');
            if (compId) {
              handleDeleteComponent(compId);
              return;
            }
          }
        }
      }
    } else if (numPointers === 2) {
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
    if (is3D) return;
    delete activePointers.current[e.pointerId];
    pointerIsDownRef.current = false;

    if (Object.keys(activePointers.current).length < 2) {
      startPinchDist.current = 0;
    }
    if (Object.keys(activePointers.current).length === 0) {
      isDragging.current = false;
      
      // Complete swipe-to-wire connection on pointerup!
      if (activeTool === 'wire' && wireStartPadId) {
        const element = document.elementFromPoint(e.clientX, e.clientY);
        const padElement = element?.closest('[data-pad-id]');
        if (padElement) {
          const padId = padElement.getAttribute('data-pad-id');
          if (padId && padId !== wireStartPadId) {
            // Prevent duplicates
            const exists = wires.some(
              w => (w.startPadId === wireStartPadId && w.endPadId === padId) ||
                   (w.startPadId === padId && w.endPadId === wireStartPadId)
            );
            if (!exists) {
              const newWire: WireInstance = {
                id: `wire_${Date.now()}`,
                startPadId: wireStartPadId,
                endPadId: padId,
                color: wireColor,
              };
              onUpdateWires([...wires, newWire]);
            }
          }
        }
        setWireStartPadId(null);
        setHoveredPadId(null);
      }
    }

    try {
      (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
    } catch (err) {}
  };

  const handleWheel = (e: React.WheelEvent) => {
    if (is3D) return;
    const delta = -e.deltaY * 0.0015;
    const nextZoom = Math.max(0.7, Math.min(3.8, zoom + delta));
    setZoom(nextZoom);
  };

  const handleZoomIn = () => setZoom(prev => Math.min(3.8, prev + 0.25));
  const handleZoomOut = () => setZoom(prev => Math.max(0.7, prev - 0.25));
  const handleRecenter = () => {
    setZoom(1.1);
    setPan({ x: 0, y: 0 });
  };

  // Particles Canvas Refs
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const particlesRef = useRef<Particle[]>([]);
  const requestRef = useRef<number | null>(null);

  // Track burnt components to trigger dramatic explosions
  const prevBurntRef = useRef<Record<string, boolean>>({});

  const selectedComp = components.find(c => c.id === selectedComponentId);

  // Wire drawing coordinates for preview
  const getPadCenter = (padId: string) => {
    const pad = pads[padId];
    if (!pad) return { x: 0, y: 0 };
    return { x: pad.x * 40 + 20, y: pad.y * 40 + 20 };
  };

  // Check if a pad already has a component pin plugged in
  const isPadOccupied = (padId: string, ignoreComponentId?: string) => {
    return components.some(c =>
      c.id !== ignoreComponentId && c.pins.some(p => p.padId === padId)
    );
  };

  // Helper to place a new component
  const handlePadClick = (padId: string) => {
    const pad = pads[padId];
    if (!pad) return;

    // 1. Eraser mode
    if (activeTool === 'eraser') {
      // Find and erase wire on this pad
      const wireToErase = wires.find(w => w.startPadId === padId || w.endPadId === padId);
      if (wireToErase) {
        onUpdateWires(wires.filter(w => w.id !== wireToErase.id));
        return;
      }
      // Find and erase component on this pad
      const compToErase = components.find(c => c.pins.some(p => p.padId === padId));
      if (compToErase) {
        onUpdateComponents(components.filter(c => c.id !== compToErase.id));
        if (selectedComponentId === compToErase.id) onSelectComponent(null);
        return;
      }
      return;
    }

    // 2. Wire drawing mode
    if (activeTool === 'wire') {
      if (!wireStartPadId) {
        setWireStartPadId(padId);
      } else {
        if (wireStartPadId !== padId) {
          // Prevent duplicates
          const exists = wires.some(
            w => (w.startPadId === wireStartPadId && w.endPadId === padId) ||
                 (w.startPadId === padId && w.endPadId === wireStartPadId)
          );
          if (!exists) {
            const newWire: WireInstance = {
              id: `wire_${Date.now()}`,
              startPadId: wireStartPadId,
              endPadId: padId,
              color: wireColor,
            };
            onUpdateWires([...wires, newWire]);
          }
        }
        setWireStartPadId(null);
      }
      return;
    }

    // 3. Selection mode
    if (activeTool === 'select') {
      const comp = components.find(c => c.pins.some(p => p.padId === padId));
      if (comp) {
        onSelectComponent(comp.id);
      } else {
        onSelectComponent(null);
      }
      return;
    }

    // 4. Component placement mode
    const isComponentTool = COMPONENT_REGISTRY[activeTool as ComponentType];
    if (isComponentTool) {
      const meta = COMPONENT_REGISTRY[activeTool as ComponentType];
      
      // Calculate pins absolute coordinates based on click at rotation 0
      const pinsPlacement = meta.pins.map((pin, idx) => {
        const pinPos = getPinGridPosition(pad.x, pad.y, pin.relativeX, pin.relativeY, 0);
        const targetPadId = `pad_${pinPos.x}_y${pinPos.y}`;
        return {
          name: pin.name,
          padId: targetPadId,
          gridX: pinPos.x,
          gridY: pinPos.y,
        };
      });

      // Check if pins overflow the board
      const isOutOfBounds = pinsPlacement.some(p => p.gridX >= GRID_COLS || p.gridY >= GRID_ROWS);
      if (isOutOfBounds) {
        return; // Silent cancellation
      }

      // Check if any of these target pads are already occupied
      const isOverlapped = pinsPlacement.some(p => isPadOccupied(p.padId));
      if (isOverlapped) {
        return; // Overlapped
      }

      const newComp: ComponentInstance = {
        id: `comp_${Date.now()}`,
        type: activeTool as ComponentType,
        name: `${meta.name} #${components.length + 1}`,
        x: pad.x,
        y: pad.y,
        rotation: 0,
        pins: pinsPlacement,
        potentiometerValue: activeTool === 'potentiometer' ? 0.5 : undefined,
        ldrLightLevel: activeTool === 'ldr' ? 0.5 : undefined,
        switchClosed: activeTool === 'switch' ? false : undefined,
        mcuProgram: activeTool === 'microcontroller' ? 'blink' : undefined,
      };

      onUpdateComponents([...components, newComp]);
      onSelectComponent(newComp.id);
    }
  };

  // Rotate a component
  const handleRotateComponent = (compId: string) => {
    const comp = components.find(c => c.id === compId);
    if (!comp) return;

    const meta = COMPONENT_REGISTRY[comp.type];
    const rotations: (0 | 90 | 180 | 270)[] = [0, 90, 180, 270];
    const nextRotation = rotations[(rotations.indexOf(comp.rotation) + 1) % 4];

    // Re-calculate pins coordinates for new rotation
    const newPins = meta.pins.map(pin => {
      const pinPos = getPinGridPosition(comp.x, comp.y, pin.relativeX, pin.relativeY, nextRotation);
      return {
        name: pin.name,
        padId: `pad_${pinPos.x}_y${pinPos.y}`,
        gridX: pinPos.x,
        gridY: pinPos.y,
      };
    });

    // Check overlaps (ignoring this component's pins themselves)
    const isOverlapped = newPins.some(p => isPadOccupied(p.padId, compId));
    if (isOverlapped) {
      return; // overlapping, block rotation
    }

    const updated = components.map(c =>
      c.id === compId ? { ...c, rotation: nextRotation, pins: newPins } : c
    );
    onUpdateComponents(updated);
  };

  // Delete a component
  const handleDeleteComponent = (compId: string) => {
    onUpdateComponents(components.filter(c => c.id !== compId));
    onUpdateWires(wires.filter(w => !components.find(c => c.id === compId)?.pins.some(p => p.padId === w.startPadId || p.padId === w.endPadId)));
    onSelectComponent(null);
  };

  // Procedural Web Audio explosion sound
  const playExplosionSound = () => {
    try {
      const ctx = new (window.AudioContext || (window as any).webkitAudioContext)();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(140, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(10, ctx.currentTime + 0.6);
      
      gain.gain.setValueAtTime(0.4, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.6);
      
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.6);

      // Noise buffer for the crunch/explosion crackle
      const bufferSize = ctx.sampleRate * 0.4;
      const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < bufferSize; i++) {
        data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / bufferSize, 3) * 0.25;
      }
      const noise = ctx.createBufferSource();
      noise.buffer = buffer;
      noise.connect(ctx.destination);
      noise.start();
    } catch (e) {}
  };

  // Spawn explosion particles
  const triggerExplosionAt = (x: number, y: number) => {
    playExplosionSound();
    
    // Spawn sparks
    for (let i = 0; i < 40; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = 2 + Math.random() * 7;
      particlesRef.current.push({
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - (1 + Math.random() * 3),
        life: 0,
        maxLife: 30 + Math.random() * 40,
        size: 1.5 + Math.random() * 2.5,
        color: `hsl(${15 + Math.random() * 35}, 100%, ${60 + Math.random() * 40}%)`,
        type: 'spark',
      });
    }

    // Spawn heavy smoke
    for (let i = 0; i < 15; i++) {
      particlesRef.current.push({
        x: x + (Math.random() * 20 - 10),
        y: y + (Math.random() * 20 - 10),
        vx: Math.random() * 1.5 - 0.75,
        vy: -(0.5 + Math.random() * 1.5),
        life: 0,
        maxLife: 50 + Math.random() * 60,
        size: 8 + Math.random() * 12,
        color: `rgba(${80 + Math.random() * 40}, ${80 + Math.random() * 40}, ${80 + Math.random() * 40}, 0.55)`,
        type: 'smoke',
      });
    }
  };

  // Interactive 3D tilt tracking
  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!is3D || !boardRef.current) return;
    const rect = boardRef.current.getBoundingClientRect();
    const centerX = rect.left + rect.width / 2;
    const centerY = rect.top + rect.height / 2;
    const x = e.clientX - centerX;
    const y = e.clientY - centerY;
    
    // Smooth responsive factor
    setTilt({
      x: (x / rect.width) * 15, // tilt up to 15 degrees
      y: -(y / rect.height) * 15,
    });
  };

  const handleMouseLeave = () => {
    setTilt({ x: 0, y: 0 });
  };

  // Particle Physics and Canvas Rendering Loop
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const resizeCanvas = () => {
      const rect = canvas.getBoundingClientRect();
      canvas.width = rect.width;
      canvas.height = rect.height;
    };

    resizeCanvas();
    window.addEventListener('resize', resizeCanvas);

    const updateAndDraw = () => {
      ctx.clearRect(0, 0, canvas.width, canvas.height);

      const scaleX = canvas.width / (GRID_COLS * 40);
      const scaleY = canvas.height / (GRID_ROWS * 40);

      // Handle continuous short circuit sparkles
      if (isShortCircuit) {
        // Spawn sparks on the battery positive terminal pins
        const batteries = components.filter(c => c.type === 'battery');
        batteries.forEach(bat => {
          const px = bat.x * 40 + 20;
          const py = bat.y * 40 + 20;
          
          if (Math.random() < 0.35) {
            // Spark from terminals
            particlesRef.current.push({
              x: px + (Math.random() * 40 - 20),
              y: py + (Math.random() * 20 - 10),
              vx: (Math.random() * 5 - 2.5),
              vy: -(Math.random() * 4 + 1),
              life: 0,
              maxLife: 20 + Math.random() * 20,
              size: 1 + Math.random() * 2,
              color: '#facc15',
              type: 'spark',
            });
          }
        });

        // Spawn a few fires along high-current wires
        wires.forEach(w => {
          const start = getPadCenter(w.startPadId);
          const end = getPadCenter(w.endPadId);
          if (Math.random() < 0.08) {
            const ratio = Math.random();
            const px = start.x + (end.x - start.x) * ratio;
            const py = start.y + (end.y - start.y) * ratio;
            particlesRef.current.push({
              x: px,
              y: py,
              vx: Math.random() * 1 - 0.5,
              vy: -Math.random() * 1.5,
              life: 0,
              maxLife: 15 + Math.random() * 20,
              size: 4 + Math.random() * 6,
              color: 'rgba(239, 68, 68, 0.75)',
              type: 'fire',
            });
            // Little sparks from cables
            particlesRef.current.push({
              x: px,
              y: py,
              vx: (Math.random() * 3 - 1.5),
              vy: -(Math.random() * 3 + 0.5),
              life: 0,
              maxLife: 15 + Math.random() * 15,
              size: 1 + Math.random() * 1.5,
              color: '#eab308',
              type: 'spark',
            });
          }
        });
      }

      // Check for newly burnt components to blow them up
      const currentBurnt: Record<string, boolean> = {};
      components.forEach(c => {
        if (c.isBurnt) {
          currentBurnt[c.id] = true;
          // If it was not previously registered as burnt, explode!
          if (!prevBurntRef.current[c.id]) {
            triggerExplosionAt(c.x * 40 + 20, c.y * 40 + 20);
          }
          
          // Continuously spawn smoke from burnt components
          if (Math.random() < 0.12) {
            particlesRef.current.push({
              x: c.x * 40 + 20 + (Math.random() * 12 - 6),
              y: c.y * 40 + 20 + (Math.random() * 12 - 6),
              vx: Math.random() * 0.8 - 0.4,
              vy: -(0.3 + Math.random() * 0.8),
              life: 0,
              maxLife: 40 + Math.random() * 30,
              size: 3 + Math.random() * 5,
              color: 'rgba(100, 116, 139, 0.45)',
              type: 'smoke',
            });
          }
        }
      });
      prevBurntRef.current = currentBurnt;

      // Update and Draw Particles
      particlesRef.current.forEach((p, idx) => {
        p.life++;
        p.x += p.vx;
        p.y += p.vy;

        // Apply physics
        if (p.type === 'spark') {
          p.vy += 0.14; // gravity
          p.vx *= 0.98; // friction
        } else if (p.type === 'smoke') {
          p.vy -= 0.02; // anti-gravity
          p.vx *= 0.95;
          p.size += 0.12; // expand smoke
        } else if (p.type === 'fire') {
          p.vy -= 0.05;
          p.vx += Math.sin(p.life * 0.25) * 0.1; // flicker wind
        }

        const screenX = p.x * scaleX;
        const screenY = p.y * scaleY;
        const size = p.size * Math.max(scaleX, scaleY);

        ctx.save();
        if (p.type === 'spark') {
          ctx.beginPath();
          ctx.strokeStyle = p.color;
          ctx.lineWidth = size;
          ctx.lineCap = 'round';
          ctx.moveTo(screenX - p.vx * 1.5, screenY - p.vy * 1.5);
          ctx.lineTo(screenX, screenY);
          ctx.stroke();
        } else if (p.type === 'smoke') {
          ctx.beginPath();
          const opacity = Math.max(0, 1 - p.life / p.maxLife);
          ctx.fillStyle = p.color.replace('0.55', (opacity * 0.55).toString());
          ctx.arc(screenX, screenY, size, 0, Math.PI * 2);
          ctx.fill();
        } else if (p.type === 'fire') {
          ctx.beginPath();
          const opacity = Math.max(0, 1 - p.life / p.maxLife);
          const r = Math.random();
          ctx.fillStyle = r < 0.3 ? '#f97316' : r < 0.65 ? '#ef4444' : '#fbbf24';
          ctx.globalAlpha = opacity * 0.9;
          ctx.arc(screenX, screenY, size, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      });

      // Filter dead particles
      particlesRef.current = particlesRef.current.filter(p => p.life < p.maxLife);

      requestRef.current = requestAnimationFrame(updateAndDraw);
    };

    requestRef.current = requestAnimationFrame(updateAndDraw);

    return () => {
      window.removeEventListener('resize', resizeCanvas);
      if (requestRef.current) cancelAnimationFrame(requestRef.current);
    };
  }, [isShortCircuit, components, wires]);

  return (
    <div className="flex flex-col items-center justify-center p-3 w-full" id="board-editor-workspace">
      {/* Short Circuit Alert Banner */}
      {isShortCircuit && (
        <div className="w-full max-w-[640px] mb-3 flex items-center justify-between bg-red-950/90 border-2 border-red-500 p-2.5 rounded-xl shadow-lg animate-bounce text-red-100 text-xs sm:text-sm">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-5 h-5 text-red-500 animate-pulse" />
            <div>
              <p className="font-bold uppercase tracking-wider">COURT-CIRCUIT DIRECT DETECTE ! 💥</p>
              <p className="text-[11px] text-red-300">Vos câbles raccordent la pile directement au GND ! Des étincelles jaillissent ! Retirez les câbles fautifs.</p>
            </div>
          </div>
        </div>
      )}

      {/* Editor Instructions & 3D Toggle */}
      <div className="w-full max-w-[640px] mb-2 flex items-center justify-between text-xs text-slate-400 bg-slate-900/40 py-1.5 px-3 rounded-md border border-slate-700/60 font-mono">
        <span className="truncate">Outil : {activeTool === 'select' ? 'Sélection' : activeTool === 'wire' ? 'Pose Câble' : activeTool === 'eraser' ? 'Gomme' : 'Composant'}</span>
        
        <div className="flex items-center gap-3">
          {activeTool === 'wire' && (
            <div className="flex items-center gap-1.5 border-r border-slate-800 pr-3 mr-1">
              {['#ef4444', '#1f2937', '#3b82f6', '#eab308', '#10b981'].map(c => (
                <button
                  key={c}
                  onClick={() => setWireColor(c)}
                  className={`w-3.5 h-3.5 rounded-full border transition-all ${
                    wireColor === c ? 'scale-125 border-white' : 'border-transparent'
                  }`}
                  style={{ backgroundColor: c }}
                />
              ))}
            </div>
          )}

          {/* 3D Render Toggle Mode */}
          <button
            onClick={() => setIs3D(!is3D)}
            className={`flex items-center gap-1.5 py-1 px-2.5 rounded-md border transition-all text-[10.5px] font-bold uppercase cursor-pointer ${
              is3D 
                ? 'bg-purple-950/80 border-purple-500/40 text-purple-300 shadow shadow-purple-500/20' 
                : 'bg-slate-950/60 border-slate-800 text-slate-500'
            }`}
          >
            <Layers className={`w-3.5 h-3.5 ${is3D ? 'animate-pulse text-purple-400' : ''}`} />
            {is3D ? 'Rendu 3D' : 'Mode 2D'}
          </button>
        </div>
      </div>

      {/* Grid PCB frame - renders ThreeDWorld WebGL view if is3D is active, otherwise falls back to 2D components/soldering canvases */}
      {is3D ? (
        <ThreeDWorld
          components={components}
          wires={wires}
          pads={pads}
          onUpdateComponents={onUpdateComponents}
          onUpdateWires={onUpdateWires}
          onChangePads={onChangePads}
          activeTool={activeTool}
          selectedComponentId={selectedComponentId}
          onSelectComponent={onSelectComponent}
          simulationVoltages={simulationVoltages}
          componentCurrents={componentCurrents}
          isShortCircuit={isShortCircuit}
          boardSide={boardSide}
        />
      ) : boardSide === 'back' ? (
        <SolderCanvas
          pads={pads}
          components={components}
          onChangePads={onChangePads}
          activeTool={activeTool}
        />
      ) : (
        <div 
          ref={boardRef}
          onMouseMove={handleMouseMove}
          onMouseLeave={handleMouseLeave}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onPointerLeave={handlePointerUp}
          onWheel={handleWheel}
          className="relative w-full max-w-[640px] border-4 border-slate-700 bg-amber-50 rounded-2xl shadow-2xl p-4 overflow-hidden touch-none select-none"
        >
          <div 
            id="board-wrapper-2d"
            className="relative aspect-[12/10] w-full min-w-[320px]"
            style={{
              transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
              transformOrigin: 'center center',
              transition: isDragging.current || Object.keys(activePointers.current).length > 0 ? 'none' : 'transform 0.1s ease-out'
            }}
          >
          {/* High-performance particles overlay canvas */}
          <canvas 
            ref={canvasRef}
            className="absolute inset-0 pointer-events-none z-50 w-full h-full"
          />

          <svg
            viewBox={`0 0 ${GRID_COLS * 40} ${GRID_ROWS * 40}`}
            className="w-full h-full"
            style={{
              backgroundImage: 'radial-gradient(circle, #f5e6d3 12%, #e5d3bd 90%)',
            }}
          >
            {/* Board breadboard strips or grid markings */}
            <g opacity="0.45">
              {Array.from({ length: GRID_COLS }).map((_, i) => (
                <line
                  key={`v-${i}`}
                  x1={i * 40 + 20}
                  y1={0}
                  x2={i * 40 + 20}
                  y2={GRID_ROWS * 40}
                  stroke="#a78bfa"
                  strokeWidth="0.5"
                  strokeDasharray="4 4"
                />
              ))}
              {Array.from({ length: GRID_ROWS }).map((_, i) => (
                <line
                  key={`h-${i}`}
                  x1={0}
                  y1={i * 40 + 20}
                  x2={GRID_COLS * 40}
                  y2={i * 40 + 20}
                  stroke="#a78bfa"
                  strokeWidth="0.5"
                  strokeDasharray="4 4"
                />
              ))}
            </g>

            {/* Render perfboard drill holes with enlarged invisible touch targets */}
            {Object.values(pads).map(pad => (
              <g key={`hole-group-${pad.id}`} data-pad-id={pad.id}>
                {/* Large invisible circle for touch target expansion */}
                <circle
                  cx={pad.x * 40 + 20}
                  cy={pad.y * 40 + 20}
                  r="17"
                  fill="transparent"
                  className="cursor-pointer"
                  onMouseEnter={() => setHoveredPadId(pad.id)}
                  onMouseLeave={() => setHoveredPadId(null)}
                  onClick={() => handlePadClick(pad.id)}
                />
                {/* Visible small drill hole */}
                <circle
                  cx={pad.x * 40 + 20}
                  cy={pad.y * 40 + 20}
                  r="3.5"
                  fill="#1f2937"
                  opacity={hoveredPadId === pad.id ? 0.8 : 0.3}
                  pointerEvents="none"
                  className="transition-all duration-150"
                />
              </g>
            ))}

            {/* Wire lines on front side */}
            {wires.map(wire => {
              const start = getPadCenter(wire.startPadId);
              const end = getPadCenter(wire.endPadId);
              if (!start || !end) return null;

              // Draw beautiful curved cables using bezier path
              const dx = end.x - start.x;
              const dy = end.y - start.y;
              const mx = (start.x + end.x) / 2;
              const my = (start.y + end.y) / 2 - Math.min(60, Math.sqrt(dx * dx + dy * dy) * 0.25);

              const pathString = `M ${start.x} ${start.y} Q ${mx} ${my} ${end.x} ${end.y}`;

              const vStart = simulationVoltages[wire.startPadId] || 0;
              const vEnd = simulationVoltages[wire.endPadId] || 0;
              const isCableOverheating = isShortCircuit && Math.abs(vStart - vEnd) > 1.5;

              return (
                <g key={wire.id} className="group">
                  {/* Thick shadow underneath for 3D depth */}
                  {is3D && (
                    <path
                      d={pathString}
                      fill="none"
                      stroke="rgba(15, 23, 42, 0.35)"
                      strokeWidth="5"
                      strokeLinecap="round"
                      transform="translate(1, 4)"
                    />
                  )}

                  {/* Core cable path with data-wire-id for eraser swipe detection */}
                  <path
                    d={pathString}
                    data-wire-id={wire.id}
                    fill="none"
                    stroke={isCableOverheating ? '#ef4444' : wire.color}
                    strokeWidth="4"
                    strokeLinecap="round"
                    className="drop-shadow-md cursor-pointer group-hover:stroke-teal-400"
                    style={{
                      transition: 'stroke 0.2s',
                    }}
                    onClick={(e) => {
                      if (activeTool === 'eraser') {
                        e.stopPropagation();
                        onUpdateWires(wires.filter(w => w.id !== wire.id));
                      }
                    }}
                  />

                  {/* Overheating glowing core overlay */}
                  {isCableOverheating && (
                    <path
                      d={pathString}
                      fill="none"
                      stroke="#facc15"
                      strokeWidth="1.8"
                      strokeLinecap="round"
                      className="animate-pulse"
                    />
                  )}

                  {/* Current flow animations inside cables if powered */}
                  {simulationVoltages[wire.startPadId] !== undefined &&
                   simulationVoltages[wire.endPadId] !== undefined &&
                   Math.abs(simulationVoltages[wire.startPadId] - simulationVoltages[wire.endPadId]) > 0.05 && !isCableOverheating && (
                    <path
                      d={pathString}
                      fill="none"
                      stroke="#ffffff"
                      strokeWidth="1.5"
                      strokeDasharray="4 8"
                      strokeLinecap="round"
                      className="animate-[dash_1.5s_linear_infinite]"
                      style={{
                        animationDirection: simulationVoltages[wire.startPadId] > simulationVoltages[wire.endPadId] ? 'normal' : 'reverse'
                      }}
                    />
                  )}
                </g>
              );
            })}

            {/* Ghost Component Preview when placing */}
            {hoveredPadId && COMPONENT_REGISTRY[activeTool as ComponentType] && (
              (() => {
                const pad = pads[hoveredPadId];
                const meta = COMPONENT_REGISTRY[activeTool as ComponentType];
                if (!pad || !meta) return null;
                
                return (
                  <g opacity="0.45" pointerEvents="none">
                    {meta.pins.map((pin, i) => {
                      const pos = getPinGridPosition(pad.x, pad.y, pin.relativeX, pin.relativeY, 0);
                      return (
                        <g key={`ghost-pin-${i}`}>
                          <circle
                            cx={pos.x * 40 + 20}
                            cy={pos.y * 40 + 20}
                            r="9"
                            fill="none"
                            stroke="#10b981"
                            strokeWidth="2"
                            strokeDasharray="2 2"
                          />
                          <text
                            x={pos.x * 40 + 20}
                            y={pos.y * 40 + 25}
                            fontSize="9"
                            fill="#047857"
                            textAnchor="middle"
                            fontWeight="bold"
                          >
                            {pin.name[0]}
                          </text>
                        </g>
                      );
                    })}
                  </g>
                );
              })()
            )}

            {/* Render placing wire preview */}
            {wireStartPadId && hoveredPadId && (
              (() => {
                const start = getPadCenter(wireStartPadId);
                const end = getPadCenter(hoveredPadId);
                return (
                  <line
                    x1={start.x}
                    y1={start.y}
                    x2={end.x}
                    y2={end.y}
                    stroke={wireColor}
                    strokeWidth="3.5"
                    strokeDasharray="5 5"
                    pointerEvents="none"
                  />
                );
              })()
            )}

            {/* Components Layer */}
            {components.map(comp => {
              const meta = COMPONENT_REGISTRY[comp.type];
              if (!meta) return null;

              const px = comp.x * 40 + 20;
              const py = comp.y * 40 + 20;
              const angle = comp.rotation;

              // Extract voltage readings for UI glow or indicators
              const pinVoltages = comp.pins.map(p => simulationVoltages[p.padId] || 0);
              const maxVolt = Math.max(...pinVoltages, 0);
              const compCurrent = componentCurrents[comp.id] || 0;
              const isPowered = maxVolt > 1.2 && compCurrent > 0.001;

              return (
                <g
                  key={comp.id}
                  data-component-id={comp.id}
                  transform={`translate(${px}, ${py}) rotate(${angle})`}
                  className="cursor-pointer group select-none"
                  onClick={(e) => {
                    e.stopPropagation();
                    if (activeTool === 'eraser') {
                      handleDeleteComponent(comp.id);
                    } else if (activeTool === 'select') {
                      onSelectComponent(comp.id);
                    }
                  }}
                >
                  {/* Selected Highlight box */}
                  {selectedComponentId === comp.id && (
                    <rect
                      x="-18"
                      y="-18"
                      width="50"
                      height="50"
                      fill="none"
                      stroke="#8b5cf6"
                      strokeWidth="2"
                      strokeDasharray="4 2"
                      className="animate-pulse"
                    />
                  )}

                  {/* 3D Layered projection shadows under component icons */}
                  {is3D && (
                    <g opacity="0.3" transform="translate(1, 3.5)">
                      {comp.type === 'battery' && (
                        <rect x="-10" y="-12" width="100" height="44" rx="4" fill="#020617" />
                      )}
                      {comp.type.startsWith('resistor') && (
                        <rect x="15" y="-8" width="50" height="16" rx="4" fill="#020617" />
                      )}
                      {comp.type === 'led' && (
                        <circle cx="15" cy="0" r="14" fill="#020617" />
                      )}
                      {comp.type === 'switch' && (
                        <rect x="-5" y="-10" width="50" height="20" rx="3" fill="#020617" />
                      )}
                      {comp.type === 'potentiometer' && (
                        <circle cx="40" cy="15" r="18" fill="#020617" />
                      )}
                      {comp.type === 'microcontroller' && (
                        <rect x="-10" y="-10" width="140" height="55" rx="4" fill="#020617" />
                      )}
                    </g>
                  )}

                  {/* VECTORS FOR COMPONENT STYLING */}
                  {comp.type === 'battery' && (
                    <g>
                      {/* 9V Battery Block body */}
                      <rect
                        x="-10"
                        y="-12"
                        width="100"
                        height="44"
                        rx="4"
                        fill="#1e293b"
                        stroke="#0f172a"
                        strokeWidth="2.5"
                        className="drop-shadow-lg"
                      />
                      {/* Positive Cap and negative terminal strip */}
                      <rect x="75" y="-6" width="10" height="12" fill="#d97706" rx="1" />
                      <rect x="75" y="14" width="10" height="12" fill="#94a3b8" rx="1" />
                      {/* Labels */}
                      <text x="5" y="16" fill="#f8fafc" fontSize="12" fontWeight="bold">9V</text>
                      <text x="65" y="3" fill="#fbbf24" fontSize="10" fontWeight="bold">+</text>
                      <text x="65" y="24" fill="#94a3b8" fontSize="11" fontWeight="bold">-</text>

                      {/* Connection leads inside board */}
                      <circle cx="0" cy="0" r="4.5" fill="#10b981" />
                      <circle cx="80" cy="0" r="4.5" fill="#ef4444" />
                    </g>
                  )}

                  {comp.type.startsWith('resistor') && (
                    <g>
                      {/* Leads wires */}
                      <line x1="0" y1="0" x2="80" y2="0" stroke="#94a3b8" strokeWidth="2.5" />
                      {/* Resistor Body */}
                      <rect
                        x="15"
                        y="-8"
                        width="50"
                        height="16"
                        rx="4"
                        fill={comp.isBurnt ? '#4b5563' : '#fef08a'}
                        stroke={comp.isBurnt ? '#1e293b' : '#ca8a04'}
                        strokeWidth="1.5"
                      />
                      {/* Strip bands depending on Resistance Type */}
                      {comp.type === 'resistor_220' && (
                        <>
                          <rect x="25" y="-8" width="4" height="16" fill="#ef4444" />
                          <rect x="33" y="-8" width="4" height="16" fill="#ef4444" />
                          <rect x="41" y="-8" width="4" height="16" fill="#78350f" />
                        </>
                      )}
                      {comp.type === 'resistor_1k' && (
                        <>
                          <rect x="25" y="-8" width="4" height="16" fill="#78350f" />
                          <rect x="33" y="-8" width="4" height="16" fill="#000000" />
                          <rect x="41" y="-8" width="4" height="16" fill="#ef4444" />
                        </>
                      )}
                      {comp.type === 'resistor_10k' && (
                        <>
                          <rect x="25" y="-8" width="4" height="16" fill="#78350f" />
                          <rect x="33" y="-8" width="4" height="16" fill="#000000" />
                          <rect x="41" y="-8" width="4" height="16" fill="#f59e0b" />
                        </>
                      )}
                      {comp.type === 'resistor_custom' && (
                        (() => {
                          const bands = getResistorColors(comp.customResistanceValue ?? 1000);
                          return (
                            <>
                              <rect x="25" y="-8" width="4" height="16" fill={comp.isBurnt ? '#374151' : bands[0]} />
                              <rect x="33" y="-8" width="4" height="16" fill={comp.isBurnt ? '#374151' : bands[1]} />
                              <rect x="41" y="-8" width="4" height="16" fill={comp.isBurnt ? '#374151' : bands[2]} />
                            </>
                          );
                        })()
                      )}
                      {/* Tolerance band (Gold) */}
                      <rect x="53" y="-8" width="4" height="16" fill={comp.isBurnt ? '#1f2937' : '#fbbf24'} />
                      <text x="40" y="3" fill="#1e293b" fontSize="7" fontWeight="bold" textAnchor="middle">
                        {comp.type === 'resistor_custom' ? `${comp.customResistanceValue ?? 1000}Ω` : meta.label}
                      </text>
                    </g>
                  )}

                  {comp.type === 'capacitor_electrolytic' && (
                    <g>
                      <line x1="0" y1="0" x2="80" y2="0" stroke="#94a3b8" strokeWidth="2.5" />
                      <rect
                        x="20"
                        y="-12"
                        width="40"
                        height="24"
                        rx="3"
                        fill={comp.isBurnt ? '#374151' : '#0284c7'}
                        stroke={comp.isBurnt ? '#111827' : '#0369a1'}
                        strokeWidth="1.5"
                      />
                      {/* Cathode strip (-) */}
                      <rect x="48" y="-12" width="8" height="24" fill="#cbd5e1" opacity="0.8" />
                      <text x="52" y="3" fill="#334155" fontSize="10" fontWeight="bold" textAnchor="middle">-</text>
                      
                      <text x="34" y="3" fill="#ffffff" fontSize="7" fontWeight="bold" textAnchor="middle">
                        {comp.capacitorCapacitance ?? 100}uF
                      </text>
                      {comp.isBurnt && (
                        <g>
                          <text x="40" y="-15" fontSize="8" fill="#ef4444" fontWeight="bold" textAnchor="middle">💥 BOUM !</text>
                          <line x1="25" y1="-8" x2="55" y2="8" stroke="#ef4444" strokeWidth="2" />
                          <line x1="25" y1="8" x2="55" y2="-8" stroke="#ef4444" strokeWidth="2" />
                        </g>
                      )}
                    </g>
                  )}

                  {comp.type === 'capacitor_ceramic' && (
                    <g>
                      <line x1="0" y1="0" x2="80" y2="0" stroke="#94a3b8" strokeWidth="2.5" />
                      <circle
                        cx="40"
                        cy="0"
                        r="12"
                        fill={comp.isBurnt ? '#374151' : '#f97316'}
                        stroke={comp.isBurnt ? '#111827' : '#c2410c'}
                        strokeWidth="1.5"
                      />
                      <text x="40" y="3" fill={comp.isBurnt ? '#94a3b8' : '#ffffff'} fontSize="7" fontWeight="bold" textAnchor="middle">
                        {comp.capacitorCapacitance ?? 1}uF
                      </text>
                      {comp.isBurnt && (
                        <g>
                          <line x1="32" y1="-8" x2="48" y2="8" stroke="#ef4444" strokeWidth="2" />
                          <line x1="32" y1="8" x2="48" y2="-8" stroke="#ef4444" strokeWidth="2" />
                        </g>
                      )}
                    </g>
                  )}

                  {comp.type === 'diode' && (
                    <g>
                      <line x1="0" y1="0" x2="40" y2="0" stroke="#94a3b8" strokeWidth="2" />
                      <rect
                        x="10"
                        y="-7"
                        width="20"
                        height="14"
                        fill={comp.isBurnt ? '#374151' : '#1e293b'}
                        stroke="#0f172a"
                        strokeWidth="1"
                      />
                      <rect x="25" y="-7" width="3" height="14" fill="#cbd5e1" />
                      <polygon points="14,-4 14,4 20,0" fill="#f8fafc" opacity="0.3" />
                      <line x1="20" y1="-4" x2="20" y2="4" stroke="#f8fafc" strokeWidth="1" opacity="0.3" />
                      {comp.isBurnt && (
                        <g>
                          <line x1="12" y1="-5" x2="28" y2="5" stroke="#ef4444" strokeWidth="1.5" />
                          <line x1="12" y1="5" x2="28" y2="-5" stroke="#ef4444" strokeWidth="1.5" />
                        </g>
                      )}
                    </g>
                  )}

                  {comp.type === 'transistor_npn' && (
                    <g>
                      <line x1="0" y1="0" x2="40" y2="20" stroke="#94a3b8" strokeWidth="1.5" />
                      <line x1="40" y1="40" x2="40" y2="20" stroke="#94a3b8" strokeWidth="1.5" />
                      <line x1="80" y1="0" x2="40" y2="20" stroke="#94a3b8" strokeWidth="1.5" />
                      <circle
                        cx="40"
                        cy="20"
                        r="12"
                        fill={comp.isBurnt ? '#374151' : '#0f172a'}
                        stroke="#334155"
                        strokeWidth="1.5"
                      />
                      <text x="40" y="23" fill="#ffffff" fontSize="8" fontWeight="bold" textAnchor="middle">NPN</text>
                      {comp.isBurnt && (
                        <g>
                          <line x1="32" y1="12" x2="48" y2="28" stroke="#ef4444" strokeWidth="2" />
                          <line x1="32" y1="28" x2="48" y2="12" stroke="#ef4444" strokeWidth="2" />
                        </g>
                      )}
                    </g>
                  )}

                  {comp.type === 'led' && (
                    <g>
                      {/* LED Anode / Cathode links */}
                      <line x1="0" y1="0" x2="40" y2="0" stroke="#64748b" strokeWidth="2" />
                      
                      {/* LED body bulb */}
                      <circle
                        cx="15"
                        cy="0"
                        r="14"
                        fill={comp.isBurnt ? '#475569' : isPowered ? 'url(#led-glowing-red)' : '#f87171'}
                        stroke={comp.isBurnt ? '#1e293b' : '#ef4444'}
                        strokeWidth="1.5"
                        className="transition-all duration-300"
                        filter={isPowered && !comp.isBurnt ? 'url(#glow-filter)' : undefined}
                      />

                      {/* Small anode lead inside bulb */}
                      <rect x="7" y="-5" width="2" height="10" fill="#fca5a5" />
                      <polygon points="12,-4 20,0 12,4" fill="#ef4444" opacity={comp.isBurnt ? 0.2 : 0.8} />

                      {/* Burnt overlay */}
                      {comp.isBurnt && (
                        <>
                          <circle cx="15" cy="0" r="14" fill="rgba(0,0,0,0.7)" />
                          <path d="M 8 -8 L 22 8 M 8 8 L 22 -8" stroke="#ef4444" strokeWidth="2.5" />
                          <text x="15" y="-18" fontSize="9" fill="#ef4444" fontWeight="bold" textAnchor="middle">GRILLEE ! 💥</text>
                        </>
                      )}
                    </g>
                  )}

                  {comp.type === 'switch' && (
                    <g>
                      <line x1="0" y1="0" x2="40" y2="0" stroke="#64748b" strokeWidth="2" />
                      {/* Switch Body */}
                      <rect x="-5" y="-10" width="50" height="20" rx="3" fill="#475569" stroke="#1e293b" />
                      {/* Switch toggle handle slider */}
                      <rect
                        x={comp.switchClosed ? "22" : "3"}
                        y="-7"
                        width="15"
                        height="14"
                        rx="1.5"
                        fill="#f8fafc"
                        stroke="#0f172a"
                        strokeWidth="1"
                        className="transition-all"
                        onClick={(e) => {
                          e.stopPropagation();
                          if (activeTool === 'select') {
                            const updated = components.map(c =>
                              c.id === comp.id ? { ...c, switchClosed: !c.switchClosed } : c
                            );
                            onUpdateComponents(updated);
                          }
                        }}
                      />
                    </g>
                  )}

                  {comp.type === 'potentiometer' && (
                    <g>
                      {/* Links */}
                      <line x1="0" y1="0" x2="80" y2="0" stroke="#94a3b8" strokeWidth="2" />
                      <line x1="40" y1="0" x2="40" y2="40" stroke="#94a3b8" strokeWidth="2" />

                      {/* Potentiometer body */}
                      <circle cx="40" cy="15" r="18" fill="#1e3a8a" stroke="#1d4ed8" strokeWidth="2" />
                      
                      {/* Inner dial rotatable indicator */}
                      <circle
                        cx="40"
                        cy="15"
                        r="14"
                        fill="#3b82f6"
                        className="cursor-grab active:cursor-grabbing"
                        onClick={(e) => {
                          e.stopPropagation();
                          if (activeTool === 'select') {
                            const current = comp.potentiometerValue ?? 0.5;
                            const next = (current + 0.2) > 1.05 ? 0.0 : current + 0.2;
                            const updated = components.map(c =>
                              c.id === comp.id ? { ...c, potentiometerValue: parseFloat(next.toFixed(1)) } : c
                            );
                            onUpdateComponents(updated);
                          }
                        }}
                      />
                      {/* Dial knob line */}
                      <line
                        x1="40"
                        y1="15"
                        x2={40 + 13 * Math.cos(((comp.potentiometerValue ?? 0.5) * 270 - 225) * Math.PI / 180)}
                        y2={15 + 13 * Math.sin(((comp.potentiometerValue ?? 0.5) * 270 - 225) * Math.PI / 180)}
                        stroke="#f8fafc"
                        strokeWidth="3.5"
                        strokeLinecap="round"
                      />
                      <text x="40" y="39" fill="#1e3a8a" fontSize="8" fontWeight="bold" textAnchor="middle">POT</text>
                    </g>
                  )}

                  {comp.type === 'ldr' && (
                    <g>
                      <line x1="0" y1="0" x2="40" y2="0" stroke="#64748b" strokeWidth="2" />
                      {/* LDR body */}
                      <circle cx="20" cy="0" r="12" fill="#ea580c" stroke="#9a3412" strokeWidth="1.5" />
                      {/* Serpentines CdS sensor trace */}
                      <path
                        d="M 12 -6 Q 16 -4 20 -6 Q 24 -4 28 -6 M 12 -2 Q 16 0 20 -2 Q 24 0 28 -2 M 12 2 Q 16 4 20 2 Q 24 4 28 2 M 12 6 Q 16 8 20 6 Q 24 8 28 6"
                        fill="none"
                        stroke="#fef08a"
                        strokeWidth="1.8"
                      />
                      {/* Sun indicator */}
                      <circle
                        cx="20"
                        cy="0"
                        r={3 + (comp.ldrLightLevel ?? 0.5) * 4}
                        fill="rgba(254, 240, 138, 0.4)"
                        pointerEvents="none"
                      />
                    </g>
                  )}

                  {comp.type === 'buzzer' && (
                    <g>
                      <line x1="0" y1="0" x2="40" y2="0" stroke="#64748b" strokeWidth="2" />
                      {/* Buzzer circular package */}
                      <circle
                        cx="20"
                        cy="0"
                        r="18"
                        fill="#111827"
                        stroke="#374151"
                        strokeWidth="2.5"
                      />
                      {/* Sound hole */}
                      <circle cx="20" cy="0" r="4.5" fill="#1f2937" />
                      <text x="20" y="2" fill="#6b7280" fontSize="7" fontWeight="bold" textAnchor="middle">BUZZ</text>

                      {/* Sound Vibration Waves */}
                      {isPowered && (
                        <g className="animate-ping" opacity="0.4">
                          <circle cx="20" cy="0" r="24" fill="none" stroke="#f472b6" strokeWidth="1.5" />
                        </g>
                      )}
                    </g>
                  )}

                  {comp.type === 'motor' && (
                    <g>
                      <line x1="0" y1="0" x2="40" y2="40" stroke="#64748b" strokeWidth="2" />
                      {/* Motor Body */}
                      <rect x="-10" y="-12" width="60" height="34" rx="6" fill="#475569" stroke="#334155" strokeWidth="1.5" />
                      <circle cx="20" cy="5" r="14" fill="#64748b" />
                      
                      {/* Spin axle */}
                      <line x1="50" y1="5" x2="68" y2="5" stroke="#cbd5e1" strokeWidth="4.5" />
                      
                      {/* Propeller animation */}
                      <g transform={`translate(68, 5)`}>
                        <motion.g
                          animate={isPowered ? { rotate: 360 } : {}}
                          transition={
                            isPowered
                              ? { repeat: Infinity, duration: Math.max(0.08, 1.0 - (compCurrent * 12)), ease: 'linear' }
                              : {}
                          }
                        >
                          <line x1="-12" y1="0" x2="12" y2="0" stroke="#f97316" strokeWidth="3" strokeLinecap="round" />
                          <line x1="0" y1="-12" x2="0" y2="12" stroke="#f97316" strokeWidth="3" strokeLinecap="round" />
                          <circle cx="0" cy="0" r="3" fill="#cbd5e1" />
                        </motion.g>
                      </g>
                    </g>
                  )}

                  {comp.type === 'microcontroller' && (
                    <g>
                      {/* DIP IC Body */}
                      <rect
                        x="-10"
                        y="-10"
                        width="140"
                        height="55"
                        rx="4"
                        fill="#312e81"
                        stroke="#1e1b4b"
                        strokeWidth="2.5"
                        className="drop-shadow-lg"
                      />
                      
                      {/* IC Pins legs */}
                      {Array.from({ length: 4 }).map((_, idx) => (
                        <g key={`leg-${idx}`}>
                          <rect x={idx * 30 + 10} y="-14" width="8" height="4" fill="#94a3b8" />
                          <rect x={idx * 30 + 10} y="45" width="8" height="4" fill="#94a3b8" />
                        </g>
                      ))}

                      {/* Notch */}
                      <path d="M -10 12 A 5 5 0 0 1 -10 22" fill="#1e1b4b" />

                      {/* LED PWR */}
                      <circle
                        cx="115"
                        cy="3"
                        r="3"
                        fill={isPowered ? '#10b981' : '#1e1b4b'}
                        filter={isPowered ? 'url(#glow-filter-green)' : undefined}
                      />
                      <text x="115" y="14" fill="#a5b4fc" fontSize="5" fontWeight="bold" textAnchor="middle">PWR</text>

                      {/* Labels */}
                      <text x="5" y="10" fill="#a5b4fc" fontSize="7" fontWeight="bold">VCC</text>
                      <text x="110" y="10" fill="#a5b4fc" fontSize="7" fontWeight="bold">GND</text>
                      <text x="40" y="32" fill="#facc15" fontSize="7" fontWeight="bold">D1</text>
                      <text x="80" y="32" fill="#facc15" fontSize="7" fontWeight="bold">D2</text>

                      <text x="60" y="20" fill="#ffffff" fontSize="9" fontWeight="bold" textAnchor="middle">NANO-MCU</text>
                    </g>
                  )}
                </g>
              );
            })}
          </svg>

          {/* Gradients & Filters */}
          <svg className="absolute w-0 h-0">
            <defs>
              <radialGradient id="led-glowing-red" cx="40%" cy="40%" r="60%">
                <stop offset="0%" stopColor="#ff9999" />
                <stop offset="60%" stopColor="#ef4444" />
                <stop offset="100%" stopColor="#991b1b" />
              </radialGradient>
              <filter id="glow-filter" x="-20%" y="-20%" width="140%" height="140%">
                <feGaussianBlur stdDeviation="5" result="blur" />
                <feComposite in="SourceGraphic" in2="blur" operator="over" />
              </filter>
              <filter id="glow-filter-green" x="-20%" y="-20%" width="140%" height="140%">
                <feGaussianBlur stdDeviation="3" result="blur" />
                <feComposite in="SourceGraphic" in2="blur" operator="over" />
              </filter>
            </defs>
          </svg>

          {/* Tactile Zoom Overlay HUD */}
          <div className="absolute bottom-3 right-3 flex items-center gap-1.5 bg-slate-900/90 border border-slate-700 p-1.5 rounded-xl shadow-xl pointer-events-auto backdrop-blur-sm z-50">
            <button
              onClick={handleZoomOut}
              className="w-8 h-8 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 flex items-center justify-center border border-slate-700 active:scale-95 transition-all cursor-pointer"
              title="Zoom arrière"
            >
              <ZoomOut className="w-4 h-4" />
            </button>
            <button
              onClick={handleRecenter}
              className="w-8 h-8 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 flex items-center justify-center border border-slate-700 active:scale-95 transition-all cursor-pointer"
              title="Réinitialiser la vue"
            >
              <Maximize2 className="w-4 h-4" />
            </button>
            <button
              onClick={handleZoomIn}
              className="w-8 h-8 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 flex items-center justify-center border border-slate-700 active:scale-95 transition-all cursor-pointer"
              title="Zoom avant"
            >
              <ZoomIn className="w-4 h-4" />
            </button>
            <div className="text-[10px] text-slate-400 font-mono px-1.5 select-none min-w-[34px] text-center">
              {Math.round(zoom * 100)}%
            </div>
          </div>
        </div>
      </div>
      )}

      {/* MOBILE QUICK TOOLBAR AND PALETTE */}
      {!is3D && boardSide === 'front' && onSelectTool && (
        <div className="block md:hidden w-full max-w-[640px] mt-3 bg-slate-900 border border-slate-800 p-3 rounded-2xl shadow-xl">
          {/* Row 1: Editing Actions */}
          <div className="flex items-center justify-between gap-1.5 mb-2.5">
            <span className="text-[11px] font-bold font-mono text-slate-400 uppercase tracking-wider">Outils :</span>
            <div className="flex items-center gap-1.5">
              <button
                onClick={() => onSelectTool('select')}
                className={`p-2 rounded-xl border text-xs font-semibold flex items-center gap-1 transition-all ${
                  activeTool === 'select'
                    ? 'bg-teal-500 border-teal-400 text-slate-950 shadow-md shadow-teal-500/10'
                    : 'bg-slate-800 border-slate-700 text-slate-300'
                }`}
              >
                <MousePointer className="w-3.5 h-3.5" />
                Sélect
              </button>
              <button
                onClick={() => onSelectTool('wire')}
                className={`p-2 rounded-xl border text-xs font-semibold flex items-center gap-1 transition-all ${
                  activeTool === 'wire'
                    ? 'bg-blue-500 border-blue-400 text-slate-950 shadow-md shadow-blue-500/10'
                    : 'bg-slate-800 border-slate-700 text-slate-300'
                }`}
              >
                <Cable className="w-3.5 h-3.5" />
                Câble
              </button>
              <button
                onClick={() => onSelectTool('eraser')}
                className={`p-2 rounded-xl border text-xs font-semibold flex items-center gap-1 transition-all ${
                  activeTool === 'eraser'
                    ? 'bg-red-500 border-red-400 text-slate-950 shadow-md shadow-red-500/10'
                    : 'bg-slate-800 border-slate-700 text-slate-300'
                }`}
              >
                <Eraser className="w-3.5 h-3.5" />
                Gomme
              </button>
              {onClearBoard && (
                <button
                  onClick={() => {
                    if (confirm('Voulez-vous vraiment vider tout le plan de travail actuel ?')) {
                      onClearBoard();
                    }
                  }}
                  className="p-2 rounded-xl border border-slate-800 bg-slate-950/40 text-slate-400 hover:text-red-400 text-xs font-semibold"
                >
                  Vider
                </button>
              )}
            </div>
          </div>

          {/* Row 2: Scrollable components tray */}
          <div className="border-t border-slate-800/80 pt-2.5">
            <div className="flex items-center gap-1 mb-1.5 justify-between">
              <span className="text-[11px] font-bold font-mono text-slate-400 uppercase tracking-wider flex items-center gap-1">
                <Sparkles className="w-3 h-3 text-purple-400" />
                Poser Composant :
              </span>
              <span className="text-[9px] text-slate-500 font-mono">Défiler →</span>
            </div>
            <div className="flex items-center gap-2 overflow-x-auto pb-1 scrollbar-none">
              {Object.values(COMPONENT_REGISTRY).map(meta => {
                const isSelected = activeTool === meta.type;
                return (
                  <button
                    key={meta.type}
                    onClick={() => onSelectTool(meta.type)}
                    className={`flex-shrink-0 flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-medium transition-all ${
                      isSelected
                        ? 'bg-purple-950 border-purple-500 text-purple-100 shadow-md shadow-purple-500/15'
                        : 'bg-slate-800/70 border-slate-700/60 text-slate-300'
                    }`}
                  >
                    <div
                      className="w-2.5 h-2.5 rounded-full animate-pulse"
                      style={{ backgroundColor: meta.color }}
                    />
                    <span>{meta.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Floating Parameters Menu for Selected Component */}
      {selectedComp && (
        <div className="w-full max-w-[640px] mt-4 p-4 bg-slate-900 border border-slate-700 rounded-xl shadow-xl flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Cpu className="w-5 h-5 text-purple-400" />
              <div>
                <h3 className="font-bold text-slate-200 text-sm">{selectedComp.name}</h3>
                <p className="text-xs text-slate-400 font-mono">{COMPONENT_REGISTRY[selectedComp.type]?.name}</p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={() => handleRotateComponent(selectedComp.id)}
                className="flex items-center gap-1 bg-slate-800 hover:bg-slate-700 text-slate-300 py-1 px-2.5 rounded-lg text-xs border border-slate-700 active:scale-95 transition-all cursor-pointer"
              >
                <RotateCw className="w-3.5 h-3.5" />
                Tourner (90°)
              </button>
              <button
                onClick={() => handleDeleteComponent(selectedComp.id)}
                className="flex items-center gap-1 bg-red-950/40 hover:bg-red-900/60 text-red-400 py-1 px-2.5 rounded-lg text-xs border border-red-800/40 active:scale-95 transition-all cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Supprimer
              </button>
            </div>
          </div>

          <p className="text-xs text-slate-300 leading-relaxed bg-slate-950/50 p-2 rounded-lg border border-slate-800/80">
            {COMPONENT_REGISTRY[selectedComp.type]?.description}
          </p>

          {/* Potentiometer adjust */}
          {selectedComp.type === 'potentiometer' && (
            <div className="flex flex-col gap-1.5 mt-1 bg-slate-950/60 p-3 rounded-lg border border-slate-800">
              <div className="flex justify-between text-xs font-mono text-slate-400">
                <span>Résistance du Curseur:</span>
                <span className="text-purple-400 font-bold">
                  {Math.round((selectedComp.potentiometerValue ?? 0.5) * 10000)} Ω ({(selectedComp.potentiometerValue ?? 0.5) * 100}%)
                </span>
              </div>
              <input
                type="range"
                min="0"
                max="1.0"
                step="0.05"
                value={selectedComp.potentiometerValue ?? 0.5}
                onChange={(e) => {
                  const val = parseFloat(e.target.value);
                  onUpdateComponents(components.map(c =>
                    c.id === selectedComp.id ? { ...c, potentiometerValue: val } : c
                  ));
                }}
                className="w-full h-1.5 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-purple-500"
              />
            </div>
          )}

          {/* LDR light adjust */}
          {selectedComp.type === 'ldr' && (
            <div className="flex flex-col gap-1.5 mt-1 bg-slate-950/60 p-3 rounded-lg border border-slate-800">
              <div className="flex justify-between text-xs font-mono text-slate-400">
                <span>Intensité Lumineuse:</span>
                <span className="text-cyan-400 font-bold">
                  {Math.round((selectedComp.ldrLightLevel ?? 0.5) * 100)} %
                </span>
              </div>
              <input
                type="range"
                min="0"
                max="1.0"
                step="0.05"
                value={selectedComp.ldrLightLevel ?? 0.5}
                onChange={(e) => {
                  const val = parseFloat(e.target.value);
                  onUpdateComponents(components.map(c =>
                    c.id === selectedComp.id ? { ...c, ldrLightLevel: val } : c
                  ));
                }}
                className="w-full h-1.5 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-cyan-500"
              />
            </div>
          )}

          {/* MCU code adjust */}
          {selectedComp.type === 'microcontroller' && (
            <div className="flex flex-col gap-1.5 mt-1 bg-slate-950/60 p-3 rounded-lg border border-slate-800">
              <div className="flex justify-between text-xs font-mono text-slate-400">
                <span>Programme Embarqué (Firmware) :</span>
              </div>
              <select
                value={selectedComp.mcuProgram ?? 'blink'}
                onChange={(e) => {
                  const val = e.target.value;
                  onUpdateComponents(components.map(c =>
                    c.id === selectedComp.id ? { ...c, mcuProgram: val } : c
                  ));
                }}
                className="w-full bg-slate-900 border border-slate-700 text-slate-200 text-xs rounded-lg p-2 focus:ring-1 focus:ring-purple-500 outline-none"
              >
                <option value="blink">🔄 Clignoteur alternatif (D1 & D2 alternent)</option>
                <option value="chenillard">⚡ Chenillard synchronisé sur Potentiomètre</option>
                <option value="night_light">🌙 Contrôle crépusculaire (D1 s'allume s'il fait noir)</option>
              </select>
              <div className="text-[10px] text-purple-400 font-mono mt-1 flex items-center gap-1">
                <Zap className="w-3 h-3 animate-pulse" />
                <span>Sorties D1: {activeMCUOutputs[selectedComp.id]?.D1 ? 'HAUT (5V)' : 'BAS (0V)'} | D2: {activeMCUOutputs[selectedComp.id]?.D2 ? 'HAUT (5V)' : 'BAS (0V)'}</span>
              </div>
            </div>
          )}

          {/* Custom Resistor adjustment */}
          {selectedComp.type === 'resistor_custom' && (
            <div className="flex flex-col gap-2 mt-1 bg-slate-950/60 p-3 rounded-lg border border-slate-800">
              <div className="flex justify-between text-xs font-mono text-slate-400">
                <span>Résistance Ajustable:</span>
                <span className="text-yellow-400 font-bold">
                  {selectedComp.customResistanceValue ?? 1000} Ω
                </span>
              </div>
              <input
                type="range"
                min="10"
                max="100000"
                step="10"
                value={selectedComp.customResistanceValue ?? 1000}
                onChange={(e) => {
                  const val = parseInt(e.target.value);
                  onUpdateComponents(components.map(c =>
                    c.id === selectedComp.id ? { ...c, customResistanceValue: val } : c
                  ));
                }}
                className="w-full h-1.5 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-yellow-500"
              />
              <div className="flex flex-wrap gap-1.5 mt-1">
                {[220, 1000, 4700, 10000, 100000].map(val => (
                  <button
                    key={val}
                    onClick={() => {
                      onUpdateComponents(components.map(c =>
                        c.id === selectedComp.id ? { ...c, customResistanceValue: val } : c
                      ));
                    }}
                    className="bg-slate-800 hover:bg-slate-700 text-[10px] text-slate-300 px-2 py-1 rounded border border-slate-700 transition cursor-pointer"
                  >
                    {val >= 1000 ? `${val / 1000}k Ω` : `${val} Ω`}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Custom Capacitors adjustments */}
          {(selectedComp.type === 'capacitor_electrolytic' || selectedComp.type === 'capacitor_ceramic') && (
            <div className="flex flex-col gap-2.5 mt-1 bg-slate-950/60 p-3 rounded-lg border border-slate-800">
              <div className="flex flex-col gap-1">
                <div className="flex justify-between text-xs font-mono text-slate-400">
                  <span>Capacité:</span>
                  <span className="text-sky-400 font-bold">
                    {selectedComp.capacitorCapacitance ?? (selectedComp.type === 'capacitor_electrolytic' ? 100 : 1)} µF
                  </span>
                </div>
                <input
                  type="range"
                  min={selectedComp.type === 'capacitor_electrolytic' ? "10" : "0.1"}
                  max={selectedComp.type === 'capacitor_electrolytic' ? "2200" : "10"}
                  step={selectedComp.type === 'capacitor_electrolytic' ? "10" : "0.1"}
                  value={selectedComp.capacitorCapacitance ?? (selectedComp.type === 'capacitor_electrolytic' ? 100 : 1)}
                  onChange={(e) => {
                    const val = parseFloat(e.target.value);
                    onUpdateComponents(components.map(c =>
                      c.id === selectedComp.id ? { ...c, capacitorCapacitance: val } : c
                    ));
                  }}
                  className="w-full h-1.5 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-sky-500"
                />
              </div>

              <div className="flex flex-col gap-1">
                <span className="text-xs font-mono text-slate-400">Tension Nominale Limite:</span>
                <div className="flex gap-2 mt-1">
                  {[6.3, 10, 16, 25, 50].map(vLimit => (
                    <button
                      key={vLimit}
                      onClick={() => {
                        onUpdateComponents(components.map(c =>
                          c.id === selectedComp.id ? { ...c, capacitorMaxVoltage: vLimit } : c
                        ));
                      }}
                      className={`flex-1 py-1 rounded text-xs border font-mono transition cursor-pointer ${
                        (selectedComp.capacitorMaxVoltage ?? 16) === vLimit
                          ? 'bg-sky-950 border-sky-500 text-sky-400 font-bold'
                          : 'bg-slate-900 border-slate-800 text-slate-400 hover:bg-slate-800'
                      }`}
                    >
                      {vLimit} V
                    </button>
                  ))}
                </div>
                <p className="text-[10px] text-amber-500 font-mono leading-normal mt-1">
                  ⚠️ Dépasser cette tension nominale provoquera une surchauffe accélérée et une explosion dynamique !
                </p>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
