import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import {
  ComponentInstance,
  WireInstance,
  PadState,
  ActiveTool,
  COMPONENT_REGISTRY,
  ComponentType,
} from '../types';
import { GRID_COLS, GRID_ROWS } from '../data';
import { getPinGridPosition } from './CircuitEditor';
import { Zap, HelpCircle, Activity, Bot, Maximize2, Compass, Rotate3d } from 'lucide-react';

function getResistorBands3D(ohms: number): number[] {
  if (ohms <= 0) return [0x000000, 0x000000, 0x000000];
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
  
  const colorMap = [
    0x000000, // Black
    0x78350f, // Brown
    0xef4444, // Red
    0xf97316, // Orange
    0xfacc15, // Yellow
    0x22c55e, // Green
    0x3b82f6, // Blue
    0xa855f7, // Violet
    0x6b7280, // Gray
    0xffffff, // White
  ];
  
  const c1 = colorMap[Math.max(0, Math.min(9, digit1))] ?? 0x78350f;
  const c2 = colorMap[Math.max(0, Math.min(9, digit2))] ?? 0x000000;
  const c3 = colorMap[Math.max(0, Math.min(9, multiplier))] ?? 0x000000;
  
  return [c1, c2, c3];
}

interface ThreeDWorldProps {
  components: ComponentInstance[];
  wires: WireInstance[];
  pads: Record<string, PadState>;
  onUpdateComponents: (comps: ComponentInstance[]) => void;
  onUpdateWires: (wires: WireInstance[]) => void;
  onChangePads: (pads: Record<string, PadState>) => void;
  activeTool: ActiveTool;
  selectedComponentId: string | null;
  onSelectComponent: (id: string | null) => void;
  simulationVoltages: Record<string, number>;
  componentCurrents: Record<string, number>;
  isShortCircuit: boolean;
  boardSide: 'front' | 'back';
}

interface Particle3D {
  mesh: THREE.Object3D;
  velocity: THREE.Vector3;
  life: number;
  maxLife: number;
  type: 'spark' | 'smoke' | 'fire' | 'debris';
  baseScale: number;
}

export default function ThreeDWorld({
  components,
  wires,
  pads,
  onUpdateComponents,
  onUpdateWires,
  onChangePads,
  activeTool,
  selectedComponentId,
  onSelectComponent,
  simulationVoltages,
  componentCurrents,
  isShortCircuit,
  boardSide,
}: ThreeDWorldProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);

  // Interaction State Refs (avoid stale React state inside the high-frequency animation loops)
  const stateRef = useRef({
    components,
    wires,
    pads,
    activeTool,
    selectedComponentId,
    simulationVoltages,
    componentCurrents,
    isShortCircuit,
    boardSide,
  });

  useEffect(() => {
    stateRef.current = {
      components,
      wires,
      pads,
      activeTool,
      selectedComponentId,
      simulationVoltages,
      componentCurrents,
      isShortCircuit,
      boardSide,
    };
  }, [components, wires, pads, activeTool, selectedComponentId, simulationVoltages, componentCurrents, isShortCircuit, boardSide]);

  // Orbit Mechanics (mouse dragging to orbit board)
  const cameraOrbit = useRef({
    theta: Math.PI / 4, // Horizontal orbit angle
    phi: Math.PI / 3,   // Vertical orbit angle (0 = top-down, PI/2 = flat)
    radius: 14,         // Distance to center of board
    target: new THREE.Vector3((GRID_COLS * 0.8) / 2, 0, (GRID_ROWS * 0.8) / 2),
    // Target parameters for smooth lerp transitions
    targetTheta: Math.PI / 4,
    targetPhi: Math.PI / 3,
    targetRadius: 14,
    targetLookAt: new THREE.Vector3((GRID_COLS * 0.8) / 2, 0, (GRID_ROWS * 0.8) / 2),
    startPinchDistance: 0,
    startPinchRadius: 14,
    isDragging: false,
    startX: 0,
    startY: 0,
    startTheta: 0,
    startPhi: 0,
    isPanning: false,
    startPanX: 0,
    startPanY: 0,
    startTarget: new THREE.Vector3(),
  });

  // Track active pointer IDs and coordinates for mobile multitouch gestures
  const activePointers = useRef<Record<number, { clientX: number; clientY: number }>>({});

  // Hot Solder heat intervals
  const solderingPadRef = useRef<{ id: string; startTime: number } | null>(null);

  // References to meshes for animations in render loop
  const animateComponentsRef = useRef<{ id: string; type: ComponentType; mesh: THREE.Group }[]>([]);
  const animatedWiresRef = useRef<{ id: string; mesh: THREE.Line | THREE.Mesh; curve: THREE.CatmullRomCurve3; electrons: THREE.Mesh[] }[]>([]);
  const solderMeshesRef = useRef<Record<string, THREE.Mesh>>({});
  const padContactMeshesRef = useRef<Record<string, THREE.Mesh>>({});

  // Particles Array
  const particlesRef = useRef<Particle3D[]>([]);

  // Sound effects
  const playSound = (type: 'sizzle' | 'explosion' | 'pump') => {
    try {
      const ctx = new (window.AudioContext || (window as any).webkitAudioContext)();
      if (type === 'sizzle') {
        const bufferSize = ctx.sampleRate * 0.12;
        const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
        const data = buffer.getChannelData(0);
        for (let i = 0; i < bufferSize; i++) {
          data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / bufferSize, 2) * 0.08;
        }
        const source = ctx.createBufferSource();
        source.buffer = buffer;
        const filter = ctx.createBiquadFilter();
        filter.type = 'highpass';
        filter.frequency.setValueAtTime(1400, ctx.currentTime);
        source.connect(filter);
        filter.connect(ctx.destination);
        source.start();
      } else if (type === 'pump') {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.frequency.setValueAtTime(90, ctx.currentTime);
        osc.frequency.exponentialRampToValueAtTime(1, ctx.currentTime + 0.12);
        gain.gain.setValueAtTime(0.2, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.12);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start();
        osc.stop(ctx.currentTime + 0.12);
      } else if (type === 'explosion') {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(120, ctx.currentTime);
        osc.frequency.exponentialRampToValueAtTime(5, ctx.currentTime + 0.5);
        gain.gain.setValueAtTime(0.3, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.5);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start();
        osc.stop(ctx.currentTime + 0.5);

        const bufferSize = ctx.sampleRate * 0.35;
        const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
        const data = buffer.getChannelData(0);
        for (let i = 0; i < bufferSize; i++) {
          data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / bufferSize, 3) * 0.2;
        }
        const noise = ctx.createBufferSource();
        noise.buffer = buffer;
        noise.connect(ctx.destination);
        noise.start();
      }
    } catch (e) {}
  };

  // Convert Grid Coords to 3D Board Coordinates
  const get3DCoords = (gridX: number, gridY: number, height = 0) => {
    // 1 grid block = 0.8 units in 3D
    const size = 0.8;
    return new THREE.Vector3(gridX * size, height, gridY * size);
  };

  // Build a beautiful 3D model for components
  const buildComponent3D = (comp: ComponentInstance): THREE.Group => {
    const group = new THREE.Group();
    group.name = comp.id;

    const size = 0.8;
    const px = comp.x * size;
    const pz = comp.y * size;

    // Position component at grid origin
    group.position.set(px, 0.05, pz);

    // Set rotation based on angle (in radians)
    group.rotation.y = -(comp.rotation * Math.PI) / 180;

    // Color indicators
    const isBurnt = comp.isBurnt;
    const voltage = Math.max(...comp.pins.map(p => stateRef.current.simulationVoltages[p.padId] || 0));
    const current = stateRef.current.componentCurrents[comp.id] || 0;
    const isPowered = voltage > 1.2 && current > 0.001 && !isBurnt;

    // Real-time thermal limit and material glow calculations (fonte de matériaux)
    let tempRatio = 0;
    if (comp.type === 'resistor_custom') {
      const ohms = comp.customResistanceValue ?? 1000;
      const power = current * current * ohms;
      if (power > 0.25) tempRatio = Math.min(1.0, (power - 0.25) / 1.5);
    } else if (comp.type === 'capacitor_electrolytic' || comp.type === 'capacitor_ceramic') {
      tempRatio = Math.min(1.0, (comp.capacitorHeat ?? 0) / 12.0);
    } else if (comp.type === 'diode') {
      if (current > 1.0) tempRatio = Math.min(1.0, (current - 1.0) / 0.5);
    } else if (comp.type === 'transistor_npn') {
      if (current > 0.4) tempRatio = Math.min(1.0, (current - 0.4) / 0.3);
    } else if (comp.type.startsWith('resistor_')) {
      let ohms = 1000;
      if (comp.type === 'resistor_220') ohms = 220;
      if (comp.type === 'resistor_10k') ohms = 10000;
      const power = current * current * ohms;
      if (power > 0.25) tempRatio = Math.min(1.0, (power - 0.25) / 1.5);
    }

    // Material with thermal glow overlay
    const getOverheatMaterial = (color: number, roughness = 0.5) => {
      return new THREE.MeshStandardMaterial({
        color: isBurnt ? 0x27272a : color,
        roughness: roughness,
        metalness: 0.1,
        emissive: 0xef4444,
        emissiveIntensity: tempRatio * 1.8,
      });
    };

    const baseMaterial = getOverheatMaterial(0x1e293b, 0.7);

    const leadMaterial = new THREE.MeshStandardMaterial({
      color: 0x94a3b8,
      metalness: 0.9,
      roughness: 0.2,
    });

    switch (comp.type) {
      case 'battery': {
        // Battery block
        const bodyGeo = new THREE.BoxGeometry(1.6, 0.5, 0.8);
        const bodyMat = getOverheatMaterial(0x111827, 0.5);
        bodyMat.metalness = 0.3;
        const body = new THREE.Mesh(bodyGeo, bodyMat);
        body.position.set(0.8, 0.25, 0);
        body.castShadow = true;
        body.receiveShadow = true;
        group.add(body);

        // Terminal gold anode
        const posGeo = new THREE.CylinderGeometry(0.12, 0.12, 0.15, 8);
        const posMat = new THREE.MeshStandardMaterial({ color: 0xeab308, metalness: 0.9 });
        const posTerm = new THREE.Mesh(posGeo, posMat);
        posTerm.position.set(0, 0.075, 0);
        group.add(posTerm);

        // Terminal silver cathode
        const negGeo = new THREE.CylinderGeometry(0.12, 0.12, 0.15, 8);
        const negMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.9 });
        const negTerm = new THREE.Mesh(negGeo, negMat);
        negTerm.position.set(1.6, 0.075, 0);
        group.add(negTerm);

        // Label decal
        const labelGeo = new THREE.BoxGeometry(0.8, 0.01, 0.5);
        const labelMat = new THREE.MeshStandardMaterial({ color: 0xef4444 });
        const label = new THREE.Mesh(labelGeo, labelMat);
        label.position.set(0.8, 0.51, 0);
        group.add(label);
        break;
      }

      case 'resistor_220':
      case 'resistor_1k':
      case 'resistor_10k': {
        // Wire leads snaking out
        const wireGeo = new THREE.CylinderGeometry(0.02, 0.02, 1.6, 6);
        const wire = new THREE.Mesh(wireGeo, leadMaterial);
        wire.rotation.z = Math.PI / 2;
        wire.position.set(0.8, 0.05, 0);
        group.add(wire);

        // Resistor main cylinder
        const bodyGeo = new THREE.CylinderGeometry(0.14, 0.14, 0.8, 12);
        const resBodyColor = isBurnt ? 0x3f3f46 : 0xfef08a;
        const bodyMat = getOverheatMaterial(resBodyColor, 0.6);
        const body = new THREE.Mesh(bodyGeo, bodyMat);
        body.rotation.z = Math.PI / 2;
        body.position.set(0.8, 0.14, 0);
        body.castShadow = true;
        group.add(body);

        // Color Bands rings on the resistor body
        const bandColors = {
          resistor_220: [0xef4444, 0xef4444, 0x78350f], // Red, Red, Brown
          resistor_1k: [0x78350f, 0x000000, 0xef4444],  // Brown, Black, Red
          resistor_10k: [0x78350f, 0x000000, 0xf59e0b], // Brown, Black, Orange
        };

        const colors = bandColors[comp.type] || [0x000000, 0x000000, 0x000000];
        colors.forEach((col, idx) => {
          const bandGeo = new THREE.CylinderGeometry(0.145, 0.145, 0.06, 12);
          const bandMat = new THREE.MeshStandardMaterial({ color: isBurnt ? 0x27272a : col, roughness: 0.5 });
          const band = new THREE.Mesh(bandGeo, bandMat);
          band.rotation.z = Math.PI / 2;
          band.position.set(0.6 + idx * 0.15, 0.14, 0);
          group.add(band);
        });

        // Tolerance Gold band
        const goldGeo = new THREE.CylinderGeometry(0.145, 0.145, 0.06, 12);
        const goldMat = new THREE.MeshStandardMaterial({ color: isBurnt ? 0x18181b : 0xfacc15, metalness: 0.8 });
        const goldBand = new THREE.Mesh(goldGeo, goldMat);
        goldBand.rotation.z = Math.PI / 2;
        goldBand.position.set(1.05, 0.14, 0);
        group.add(goldBand);
        break;
      }

      case 'led': {
        // Anode/Cathode pin lines
        const pin1Geo = new THREE.CylinderGeometry(0.015, 0.015, 0.3, 6);
        const pin1 = new THREE.Mesh(pin1Geo, leadMaterial);
        pin1.position.set(0, 0.1, 0);
        group.add(pin1);

        const pin2 = pin1.clone();
        pin2.position.set(0.8, 0.1, 0);
        group.add(pin2);

        // LED plastic dome body
        const ledBulbGeo = new THREE.CylinderGeometry(0.2, 0.2, 0.35, 16);
        const domeGeo = new THREE.SphereGeometry(0.2, 16, 16, 0, Math.PI * 2, 0, Math.PI / 2);

        let ledColor = 0xef4444; // standard red
        let emissiveIntensity = 0.0;
        let emColor = 0xef4444;

        if (isBurnt) {
          ledColor = 0x27272a;
        } else if (isPowered) {
          ledColor = 0xff6666;
          emissiveIntensity = 2.5;
          emColor = 0xff0000;
        } else if (tempRatio > 0) {
          ledColor = 0xef4444;
          emissiveIntensity = tempRatio * 1.8;
          emColor = 0xff3300;
        }

        const ledMat = new THREE.MeshStandardMaterial({
          color: ledColor,
          emissive: emColor,
          emissiveIntensity: emissiveIntensity,
          transparent: true,
          opacity: isBurnt ? 0.95 : 0.8,
          roughness: 0.1,
          metalness: 0.1,
        });

        const cylinderMesh = new THREE.Mesh(ledBulbGeo, ledMat);
        cylinderMesh.position.set(0.4, 0.25, 0);
        cylinderMesh.castShadow = true;
        group.add(cylinderMesh);

        const domeMesh = new THREE.Mesh(domeGeo, ledMat);
        domeMesh.position.set(0.4, 0.42, 0);
        group.add(domeMesh);

        // Inside metal cup leads
        const cupGeo = new THREE.BoxGeometry(0.08, 0.12, 0.08);
        const cup = new THREE.Mesh(cupGeo, leadMaterial);
        cup.position.set(0.35, 0.22, 0);
        group.add(cup);

        // Burnt cracked outline if charred
        if (isBurnt) {
          const crackGeo = new THREE.TorusGeometry(0.18, 0.02, 8, 16);
          const crackMat = new THREE.MeshBasicMaterial({ color: 0x71717a });
          const crack = new THREE.Mesh(crackGeo, crackMat);
          crack.rotation.x = Math.PI / 2;
          crack.position.set(0.4, 0.35, 0);
          group.add(crack);
        }

        // Add physical point light if powered!
        if (isPowered) {
          const light = new THREE.PointLight(0xff0000, 1.8, 4);
          light.position.set(0.4, 0.45, 0);
          light.castShadow = true;
          group.add(light);
        }
        break;
      }

      case 'switch': {
        // Switch casing
        const bodyGeo = new THREE.BoxGeometry(0.7, 0.25, 0.4);
        const body = new THREE.Mesh(bodyGeo, baseMaterial);
        body.position.set(0.4, 0.125, 0);
        body.castShadow = true;
        group.add(body);

        // Metal top plate
        const plateGeo = new THREE.BoxGeometry(0.72, 0.02, 0.42);
        const plate = new THREE.Mesh(plateGeo, leadMaterial);
        plate.position.set(0.4, 0.25, 0);
        group.add(plate);

        // Toggle lever slider
        const leverGeo = new THREE.BoxGeometry(0.12, 0.2, 0.12);
        const leverMat = new THREE.MeshStandardMaterial({
          color: isBurnt ? 0x1e293b : 0xd1d5db,
          roughness: 0.3,
          metalness: 0.7,
        });
        const lever = new THREE.Mesh(leverGeo, leverMat);
        // Toggle position
        const leverOffset = comp.switchClosed ? 0.22 : -0.22;
        lever.position.set(0.4 + leverOffset, 0.33, 0);
        lever.castShadow = true;
        group.add(lever);
        break;
      }

      case 'potentiometer': {
        // Side connectors
        const connectorGeo = new THREE.CylinderGeometry(0.015, 0.015, 0.4, 6);
        const c1 = new THREE.Mesh(connectorGeo, leadMaterial);
        c1.position.set(0, 0.15, 0);
        group.add(c1);

        const c2 = c1.clone();
        c2.position.set(0.8, 0.15, 0.4);
        group.add(c2);

        const c3 = c1.clone();
        c3.position.set(1.6, 0.15, 0);
        group.add(c3);

        // Dial outer base
        const baseGeo = new THREE.CylinderGeometry(0.45, 0.45, 0.35, 16);
        const dialBaseMat = getOverheatMaterial(0x1d4ed8, 0.4);
        const dialBase = new THREE.Mesh(baseGeo, dialBaseMat);
        dialBase.position.set(0.8, 0.175, 0.2);
        dialBase.castShadow = true;
        group.add(dialBase);

        // Potentiometer adjustable center knob dial
        const knobGeo = new THREE.CylinderGeometry(0.35, 0.35, 0.15, 16);
        const knobMat = new THREE.MeshStandardMaterial({
          color: isBurnt ? 0x3f3f46 : 0x3b82f6,
          roughness: 0.3,
        });
        const knob = new THREE.Mesh(knobGeo, knobMat);
        knob.position.set(0.8, 0.32, 0.2);
        knob.castShadow = true;
        
        // Rotate dial knob based on potentiometer value
        const val = comp.potentiometerValue ?? 0.5;
        knob.rotation.y = (val * 270 - 135) * (Math.PI / 180);
        group.add(knob);

        // Marker indicator notch on knob
        const notchGeo = new THREE.BoxGeometry(0.05, 0.16, 0.2);
        const notchMat = new THREE.MeshStandardMaterial({ color: 0xffffff });
        const notch = new THREE.Mesh(notchGeo, notchMat);
        notch.position.set(0, 0.04, -0.22);
        knob.add(notch);
        break;
      }

      case 'ldr': {
        // Side pin legs
        const l1 = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.25, 6), leadMaterial);
        l1.position.set(0, 0.1, 0);
        group.add(l1);

        const l2 = l1.clone();
        l2.position.set(0.8, 0.1, 0);
        group.add(l2);

        // LDR flat base disc
        const ldrBaseGeo = new THREE.CylinderGeometry(0.3, 0.3, 0.12, 16);
        const ldrBaseMat = getOverheatMaterial(0xea580c, 0.6);
        const ldrBase = new THREE.Mesh(ldrBaseGeo, ldrBaseMat);
        ldrBase.position.set(0.4, 0.185, 0);
        ldrBase.castShadow = true;
        group.add(ldrBase);

        // Serpentine squiggle CdS photoresistor pattern
        const trackGeo = new THREE.BoxGeometry(0.45, 0.015, 0.45);
        const trackMat = new THREE.MeshStandardMaterial({
          color: isBurnt ? 0x3f3f46 : 0xfef08a,
          roughness: 0.1,
          metalness: 0.5,
        });
        const track = new THREE.Mesh(trackGeo, trackMat);
        track.position.set(0.4, 0.25, 0);
        group.add(track);

        // Ambient sun light response cylinder
        if (isPowered) {
          const glowRingGeo = new THREE.TorusGeometry(0.28, 0.015, 8, 16);
          const glowRingMat = new THREE.MeshBasicMaterial({ color: 0xfacc15, transparent: true, opacity: 0.6 });
          const glow = new THREE.Mesh(glowRingGeo, glowRingMat);
          glow.rotation.x = Math.PI / 2;
          glow.position.set(0.4, 0.26, 0);
          group.add(glow);
        }
        break;
      }

      case 'buzzer': {
        // Connection leads
        const b1 = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.3, 6), leadMaterial);
        b1.position.set(0, 0.1, 0);
        group.add(b1);

        const b2 = b1.clone();
        b2.position.set(0.8, 0.1, 0);
        group.add(b2);

        // Large high cylindrical body for acoustic cavity
        const buzzBodyGeo = new THREE.CylinderGeometry(0.4, 0.4, 0.6, 20);
        const buzzBodyMat = new THREE.MeshStandardMaterial({
          color: isBurnt ? 0x1e293b : 0x111827,
          roughness: 0.4,
          metalness: 0.2,
        });
        const buzzBody = new THREE.Mesh(buzzBodyGeo, buzzBodyMat);
        buzzBody.position.set(0.4, 0.35, 0);
        buzzBody.castShadow = true;
        group.add(buzzBody);

        // Top sound vent hole
        const holeGeo = new THREE.CylinderGeometry(0.12, 0.12, 0.01, 12);
        const holeMat = new THREE.MeshStandardMaterial({ color: 0x030712, roughness: 0.9 });
        const hole = new THREE.Mesh(holeGeo, holeMat);
        hole.position.set(0.4, 0.655, 0);
        group.add(hole);
        break;
      }

      case 'motor': {
        // Connection leads
        const m1 = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.4, 6), leadMaterial);
        m1.position.set(0, 0.1, 0);
        group.add(m1);

        const m2 = m1.clone();
        m2.position.set(0.8, 0.1, 0.8);
        group.add(m2);

        // Metallic DC Motor body
        const motBodyGeo = new THREE.CylinderGeometry(0.35, 0.35, 0.75, 16);
        const motBodyMat = new THREE.MeshStandardMaterial({
          color: isBurnt ? 0x3f3f46 : 0x64748b,
          metalness: 0.9,
          roughness: 0.25,
        });
        const motBody = new THREE.Mesh(motBodyGeo, motBodyMat);
        motBody.rotation.z = Math.PI / 2;
        motBody.position.set(0.4, 0.4, 0.4);
        motBody.castShadow = true;
        group.add(motBody);

        // Shaft axle spinning rod
        const shaftGeo = new THREE.CylinderGeometry(0.04, 0.04, 0.3, 8);
        const shaftMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, metalness: 0.95 });
        const shaft = new THREE.Mesh(shaftGeo, shaftMat);
        shaft.rotation.z = Math.PI / 2;
        shaft.position.set(1.0, 0.4, 0.4);
        group.add(shaft);

        // Plastic Propeller
        const propGroup = new THREE.Group();
        propGroup.name = 'propeller';
        propGroup.position.set(1.15, 0.4, 0.4);

        const bladeGeo = new THREE.BoxGeometry(0.04, 0.8, 0.08);
        const bladeMat = new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.3 });
        const blade1 = new THREE.Mesh(bladeGeo, bladeMat);
        propGroup.add(blade1);

        const blade2 = blade1.clone();
        blade2.rotation.x = Math.PI / 2;
        propGroup.add(blade2);

        const centerCapGeo = new THREE.CylinderGeometry(0.08, 0.08, 0.05, 8);
        centerCapGeo.rotateZ(Math.PI / 2);
        const centerCap = new THREE.Mesh(centerCapGeo, leadMaterial);
        propGroup.add(centerCap);

        group.add(propGroup);
        break;
      }

      case 'microcontroller': {
        // DIP high pin IC body
        const chipGeo = new THREE.BoxGeometry(2.6, 0.28, 0.9);
        const chipMat = getOverheatMaterial(0x312e81, 0.45);
        const chip = new THREE.Mesh(chipGeo, chipMat);
        chip.position.set(1.2, 0.22, 0.4);
        chip.castShadow = true;
        group.add(chip);

        // 8 Metallic IC bend pin legs (4 on each side)
        for (let i = 0; i < 4; i++) {
          const legGeo = new THREE.BoxGeometry(0.08, 0.25, 0.1);
          
          // Side 1 (z = -0.05)
          const leg1 = new THREE.Mesh(legGeo, leadMaterial);
          leg1.position.set(0.3 + i * 0.6, 0.125, -0.05);
          group.add(leg1);

          // Side 2 (z = 0.85)
          const leg2 = new THREE.Mesh(legGeo, leadMaterial);
          leg2.position.set(0.3 + i * 0.6, 0.125, 0.85);
          group.add(leg2);
        }

        // Notch cylinder on the left side
        const notchGeo = new THREE.CylinderGeometry(0.12, 0.12, 0.2, 8, 1, false, 0, Math.PI);
        const notchMat = new THREE.MeshStandardMaterial({ color: 0x1e1b4b, roughness: 0.8 });
        const notch = new THREE.Mesh(notchGeo, notchMat);
        notch.position.set(-0.1, 0.22, 0.4);
        notch.rotation.z = Math.PI / 2;
        group.add(notch);

        // Mini Green Power LED
        const pwrLedGeo = new THREE.CylinderGeometry(0.03, 0.03, 0.05, 8);
        const pwrLedMat = new THREE.MeshStandardMaterial({
          color: isPowered ? 0x10b981 : 0x065f46,
          emissive: isPowered ? 0x10b981 : 0x000000,
          emissiveIntensity: isPowered ? 1.5 : 0.0,
          roughness: 0.2,
        });
        const pwrLed = new THREE.Mesh(pwrLedGeo, pwrLedMat);
        pwrLed.position.set(2.2, 0.365, 0.15);
        group.add(pwrLed);

        // Point light for power
        if (isPowered) {
          const miniLight = new THREE.PointLight(0x10b981, 0.6, 2);
          miniLight.position.set(2.2, 0.45, 0.15);
          group.add(miniLight);
        }
        break;
      }

      case 'resistor_custom': {
        // Wire leads snaking out
        const wireGeo = new THREE.CylinderGeometry(0.02, 0.02, 1.6, 6);
        const wire = new THREE.Mesh(wireGeo, leadMaterial);
        wire.rotation.z = Math.PI / 2;
        wire.position.set(0.8, 0.05, 0);
        group.add(wire);

        // Resistor main cylinder
        const bodyGeo = new THREE.CylinderGeometry(0.14, 0.14, 0.8, 12);
        const resBodyColor = isBurnt ? 0x3f3f46 : 0xfef08a;
        const bodyMat = getOverheatMaterial(resBodyColor, 0.6);
        const body = new THREE.Mesh(bodyGeo, bodyMat);
        body.rotation.z = Math.PI / 2;
        body.position.set(0.8, 0.14, 0);
        body.castShadow = true;
        group.add(body);

        // Color bands from custom resistance value
        const ohms = comp.customResistanceValue ?? 1000;
        const colors = getResistorBands3D(ohms);
        colors.forEach((col, idx) => {
          const bandGeo = new THREE.CylinderGeometry(0.145, 0.145, 0.06, 12);
          const bandMat = new THREE.MeshStandardMaterial({ color: isBurnt ? 0x27272a : col, roughness: 0.5 });
          const band = new THREE.Mesh(bandGeo, bandMat);
          band.rotation.z = Math.PI / 2;
          band.position.set(0.6 + idx * 0.15, 0.14, 0);
          group.add(band);
        });

        // Tolerance Gold band
        const goldGeo = new THREE.CylinderGeometry(0.145, 0.145, 0.06, 12);
        const goldMat = new THREE.MeshStandardMaterial({ color: isBurnt ? 0x18181b : 0xfacc15, metalness: 0.8 });
        const goldBand = new THREE.Mesh(goldGeo, goldMat);
        goldBand.rotation.z = Math.PI / 2;
        goldBand.position.set(1.05, 0.14, 0);
        group.add(goldBand);
        break;
      }

      case 'capacitor_electrolytic': {
        // Pin leads
        const l1 = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.2, 6), leadMaterial);
        l1.position.set(0, 0.1, 0);
        group.add(l1);

        const l2 = l1.clone();
        l2.position.set(0.8, 0.1, 0);
        group.add(l2);

        const capBodyMat = getOverheatMaterial(0x0284c7, 0.35);

        if (isBurnt) {
          // SPECTACULAR VOLUMETRIC BLOWN CANISTER PETALS
          for (let i = 0; i < 4; i++) {
            const angle = i * Math.PI / 2;
            const petalGeo = new THREE.BoxGeometry(0.12, 0.35, 0.02);
            const petal = new THREE.Mesh(petalGeo, capBodyMat);
            
            // Pivot at upper base
            petal.position.set(
              0.4 + Math.sin(angle) * 0.12,
              0.45,
              Math.cos(angle) * 0.12
            );
            petal.rotation.y = angle;
            petal.rotation.x = Math.sin(angle) * 0.8;
            petal.rotation.z = Math.cos(angle) * -0.8;
            petal.castShadow = true;
            group.add(petal);
          }

          // Fluffy burnt electrolyte foam bursting out!
          const fluffGeo = new THREE.DodecahedronGeometry(0.18, 1);
          const fluffMat = new THREE.MeshStandardMaterial({ color: 0x3f3f46, roughness: 0.95 });
          const fluff = new THREE.Mesh(fluffGeo, fluffMat);
          fluff.position.set(0.4, 0.42, 0);
          fluff.scale.set(1.2, 1.6, 1.2);
          fluff.castShadow = true;
          group.add(fluff);
          
          // Bottom segment of metal can
          const baseCyl = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.22, 16), capBodyMat);
          baseCyl.position.set(0.4, 0.21, 0);
          group.add(baseCyl);
        } else {
          // Normal standing canister
          const bodyGeo = new THREE.CylinderGeometry(0.2, 0.2, 0.48, 16);
          const body = new THREE.Mesh(bodyGeo, capBodyMat);
          body.position.set(0.4, 0.34, 0);
          body.castShadow = true;
          group.add(body);

          // Silver stripe on cathode (-) side
          const stripGeo = new THREE.CylinderGeometry(0.205, 0.205, 0.48, 12, 1, false, -Math.PI / 6, Math.PI / 3);
          const stripMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.5 });
          const strip = new THREE.Mesh(stripGeo, stripMat);
          strip.position.set(0.4, 0.34, 0);
          group.add(strip);

          // Black rubber base seal
          const rubberGeo = new THREE.CylinderGeometry(0.18, 0.18, 0.05, 12);
          const rubberMat = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.9 });
          const rubber = new THREE.Mesh(rubberGeo, rubberMat);
          rubber.position.set(0.4, 0.115, 0);
          group.add(rubber);
        }
        break;
      }

      case 'capacitor_ceramic': {
        const l1 = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.25, 6), leadMaterial);
        l1.position.set(0, 0.1, 0);
        group.add(l1);

        const l2 = l1.clone();
        l2.position.set(0.8, 0.1, 0);
        group.add(l2);

        const capColor = isBurnt ? 0x27272a : 0xea580c; // ceramic tan/orange
        const discGeo = new THREE.CylinderGeometry(0.22, 0.22, 0.08, 12);
        discGeo.rotateX(Math.PI / 2);
        const discMat = getOverheatMaterial(0xea580c, 0.7);
        const disc = new THREE.Mesh(discGeo, discMat);
        disc.position.set(0.4, 0.3, 0);
        disc.castShadow = true;
        group.add(disc);

        if (isBurnt) {
          const crackGeo = new THREE.BoxGeometry(0.02, 0.28, 0.1);
          const crackMat = new THREE.MeshStandardMaterial({ color: 0x18181b, roughness: 0.9 });
          const crack = new THREE.Mesh(crackGeo, crackMat);
          crack.position.set(0.4, 0.3, 0.01);
          crack.rotation.z = Math.PI / 4;
          group.add(crack);
        }
        break;
      }

      case 'diode': {
        const wireGeo = new THREE.CylinderGeometry(0.018, 0.018, 0.8, 6);
        const wire = new THREE.Mesh(wireGeo, leadMaterial);
        wire.rotation.z = Math.PI / 2;
        wire.position.set(0.4, 0.05, 0);
        group.add(wire);

        const bodyGeo = new THREE.CylinderGeometry(0.1, 0.1, 0.44, 12);
        bodyGeo.rotateZ(Math.PI / 2);
        const bodyMat = getOverheatMaterial(0x1e293b, 0.4);
        const body = new THREE.Mesh(bodyGeo, bodyMat);
        body.position.set(0.4, 0.1, 0);
        body.castShadow = true;
        group.add(body);

        const bandGeo = new THREE.CylinderGeometry(0.105, 0.105, 0.07, 12);
        bandGeo.rotateZ(Math.PI / 2);
        const bandMat = new THREE.MeshStandardMaterial({
          color: isBurnt ? 0x3f3f46 : 0xd1d5db,
          roughness: 0.3,
        });
        const band = new THREE.Mesh(bandGeo, bandMat);
        band.position.set(0.53, 0.1, 0);
        group.add(band);
        break;
      }

      case 'transistor_npn': {
        const leg1 = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.18, 6), leadMaterial);
        leg1.position.set(0, 0.09, 0);
        group.add(leg1);

        const leg2 = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.18, 6), leadMaterial);
        leg2.position.set(0.4, 0.09, 0.15); // middle leg slightly curved out
        group.add(leg2);

        const leg3 = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.18, 6), leadMaterial);
        leg3.position.set(0.8, 0.09, 0);
        group.add(leg3);

        const bodyGeo = new THREE.CylinderGeometry(0.18, 0.18, 0.35, 12, 1, false, 0, Math.PI);
        bodyGeo.rotateY(-Math.PI / 2);
        const bodyMat = getOverheatMaterial(0x0f172a, 0.5);
        const body = new THREE.Mesh(bodyGeo, bodyMat);
        body.position.set(0.4, 0.28, 0.07);
        body.castShadow = true;
        group.add(body);

        const plateGeo = new THREE.BoxGeometry(0.36, 0.35, 0.02);
        const plate = new THREE.Mesh(plateGeo, bodyMat);
        plate.position.set(0.4, 0.28, 0.07);
        group.add(plate);

        if (isBurnt) {
          const holeGeo = new THREE.SphereGeometry(0.07, 6, 6);
          const holeMat = new THREE.MeshStandardMaterial({ color: 0x1c1917, roughness: 0.95 });
          const blowhole = new THREE.Mesh(holeGeo, holeMat);
          blowhole.position.set(0.35, 0.28, 0.15);
          group.add(blowhole);
        }
        break;
      }
    }

    return group;
  };

  // Build a beautiful 3D snake-curve Wire tube between pads
  const buildWire3D = (wire: WireInstance): THREE.Object3D => {
    const pad1 = stateRef.current.pads[wire.startPadId];
    const pad2 = stateRef.current.pads[wire.endPadId];
    if (!pad1 || !pad2) return new THREE.Group();

    const p1 = get3DCoords(pad1.x, pad1.y, 0.05);
    const p2 = get3DCoords(pad2.x, pad2.y, 0.05);

    // Calculate a beautiful bezier 3D curve rising dynamically in space
    const distance = p1.distanceTo(p2);
    const midPoint = new THREE.Vector3().addVectors(p1, p2).multiplyScalar(0.5);
    // Wire height increases proportional to the length to avoid flat lines
    const height = Math.min(1.8, 0.25 + distance * 0.22);
    midPoint.y += height;

    const curve = new THREE.CatmullRomCurve3([p1, midPoint, p2]);
    
    const tubeGeo = new THREE.TubeGeometry(curve, 32, 0.038, 8, false);

    const vStart = stateRef.current.simulationVoltages[wire.startPadId] || 0;
    const vEnd = stateRef.current.simulationVoltages[wire.endPadId] || 0;
    const isCableOverheating = stateRef.current.isShortCircuit && Math.abs(vStart - vEnd) > 1.5;

    const wireColorHex = isCableOverheating ? 0xef4444 : parseInt(wire.color.replace('#', '0x'));
    const wireMat = new THREE.MeshStandardMaterial({
      color: wireColorHex,
      roughness: 0.4,
      metalness: 0.2,
      emissive: isCableOverheating ? 0xef4444 : 0x000000,
      emissiveIntensity: isCableOverheating ? 1.5 : 0.0,
    });

    const wireMesh = new THREE.Mesh(tubeGeo, wireMat);
    wireMesh.castShadow = true;
    wireMesh.name = wire.id;

    // Attach curve reference for animate loop
    const group = new THREE.Group();
    group.add(wireMesh);

    // Create small glowing spheres inside cables to represent electrical flow
    const electrons: THREE.Mesh[] = [];
    const isPowered = Math.abs(vStart - vEnd) > 0.05;
    if (isPowered && !isCableOverheating) {
      const elecCount = Math.max(2, Math.floor(distance * 1.5));
      const elecGeo = new THREE.SphereGeometry(0.045, 6, 6);
      const elecMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
      
      for (let i = 0; i < elecCount; i++) {
        const elec = new THREE.Mesh(elecGeo, elecMat);
        group.add(elec);
        electrons.push(elec);
      }
    }

    // Keep track of the wire mesh and its electron flowing points
    animatedWiresRef.current.push({
      id: wire.id,
      mesh: wireMesh,
      curve,
      electrons,
    });

    return group;
  };

  // Setup Three.js scene
  useEffect(() => {
    if (!containerRef.current) return;

    // 1. Scene setup
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0f172a); // Slate-900 background matches page theme
    sceneRef.current = scene;

    // 2. Camera setup
    const width = containerRef.current.clientWidth;
    const height = containerRef.current.clientHeight;
    const camera = new THREE.PerspectiveCamera(38, width / height, 0.1, 100);
    cameraRef.current = camera;

    // 3. WebGL Renderer
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    containerRef.current.appendChild(renderer.domElement);
    rendererRef.current = renderer;

    // 4. Lights
    const ambientLight = new THREE.AmbientLight(0xffffff, 0.45);
    scene.add(ambientLight);

    const dirLight = new THREE.DirectionalLight(0xffffff, 0.8);
    dirLight.position.set(10, 15, 12);
    dirLight.castShadow = true;
    dirLight.shadow.mapSize.width = 1024;
    dirLight.shadow.mapSize.height = 1024;
    dirLight.shadow.camera.near = 0.5;
    dirLight.shadow.camera.far = 40;
    const d = 12;
    dirLight.shadow.camera.left = -d;
    dirLight.shadow.camera.right = d;
    dirLight.shadow.camera.top = d;
    dirLight.shadow.camera.bottom = -d;
    scene.add(dirLight);

    // Warm auxiliary highlight light from bottom/side
    const auxLight = new THREE.PointLight(0xa78bfa, 0.35, 20);
    auxLight.position.set(-10, 3, -10);
    scene.add(auxLight);

    // 5. Board PCB base grid
    const size = 0.8;
    const boardWidth = GRID_COLS * size;
    const boardDepth = GRID_ROWS * size;
    const boardHeight = 0.1;

    // Build realistic PCB board mesh with green/indigo gloss plastic texture
    const boardGeo = new THREE.BoxGeometry(boardWidth, boardHeight, boardDepth);
    const boardMat = new THREE.MeshStandardMaterial({
      color: 0x1e3a8a, // Professional blue PCB resin mask
      roughness: 0.18,
      metalness: 0.4,
    });
    const boardMesh = new THREE.Mesh(boardGeo, boardMat);
    // Center the board coordinates around grid layout
    boardMesh.position.set((boardWidth - size) / 2, -boardHeight / 2, (boardDepth - size) / 2);
    boardMesh.receiveShadow = true;
    scene.add(boardMesh);

    // Golden grid pads outline drawing
    const padGroup = new THREE.Group();
    scene.add(padGroup);

    // Gold metallic solder pad circles on board surface
    const padGeo = new THREE.CylinderGeometry(0.12, 0.12, 0.005, 12);
    const padMat = new THREE.MeshStandardMaterial({
      color: 0xd97706, // metallic copper gold
      metalness: 0.9,
      roughness: 0.15,
    });

    Object.values(pads).forEach(pad => {
      const padMesh = new THREE.Mesh(padGeo, padMat);
      const coord = get3DCoords(pad.x, pad.y, 0.003);
      padMesh.position.copy(coord);
      padMesh.name = `boardpad_${pad.id}`;
      padGroup.add(padMesh);
      padContactMeshesRef.current[pad.id] = padMesh;
    });

    // Dark board chassis side frames
    const frameMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.8 });
    const f1 = new THREE.Mesh(new THREE.BoxGeometry(boardWidth + 0.1, 0.15, 0.08), frameMat);
    f1.position.set((boardWidth - size) / 2, -0.05, -size / 2 - 0.04);
    scene.add(f1);

    const f2 = f1.clone();
    f2.position.z = boardDepth - size / 2 + 0.04;
    scene.add(f2);

    const f3 = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.15, boardDepth + 0.1), frameMat);
    f3.position.set(-size / 2 - 0.04, -0.05, (boardDepth - size) / 2);
    scene.add(f3);

    const f4 = f3.clone();
    f4.position.x = boardWidth - size / 2 + 0.04;
    scene.add(f4);

    // Helper Grid lines on board to align components
    const gridHelper = new THREE.GridHelper(GRID_COLS * size, GRID_COLS, 0x475569, 0x334155);
    gridHelper.position.set((boardWidth - size) / 2, 0.001, (boardDepth - size) / 2);
    gridHelper.material.opacity = 0.25;
    gridHelper.material.transparent = true;
    scene.add(gridHelper);

    // 6. Camera Position & orientation initialize
    const updateCameraOrbit = () => {
      if (cameraRef.current) {
        const lerpFactor = 0.15;

        // Safely wrap and interpolate horizontal orbit angle
        let diffTheta = cameraOrbit.current.targetTheta - cameraOrbit.current.theta;
        diffTheta = Math.atan2(Math.sin(diffTheta), Math.cos(diffTheta));
        cameraOrbit.current.theta += diffTheta * lerpFactor;

        // Interpolate remaining variables smoothly
        cameraOrbit.current.phi += (cameraOrbit.current.targetPhi - cameraOrbit.current.phi) * lerpFactor;
        cameraOrbit.current.radius += (cameraOrbit.current.targetRadius - cameraOrbit.current.radius) * lerpFactor;
        cameraOrbit.current.target.lerp(cameraOrbit.current.targetLookAt, lerpFactor);

        const theta = cameraOrbit.current.theta;
        const isBack = stateRef.current.boardSide === 'back';

        // Enforce boundary limits dynamically based on board side
        const phiMin = isBack ? Math.PI / 2 + 0.05 : 0.05;
        const phiMax = isBack ? Math.PI - 0.05 : Math.PI / 2 - 0.05;
        const phi = Math.max(phiMin, Math.min(phiMax, cameraOrbit.current.phi));

        const radius = cameraOrbit.current.radius;
        const target = cameraOrbit.current.target;

        const x = target.x + radius * Math.sin(phi) * Math.cos(theta);
        const y = target.y + radius * Math.cos(phi);
        const z = target.z + radius * Math.sin(phi) * Math.sin(theta);

        cameraRef.current.position.set(x, y, z);
        cameraRef.current.lookAt(target);
      }
    };

    updateCameraOrbit();

    // 7. Interactive Hover Cursor Ring
    const cursorGeo = new THREE.RingGeometry(0.18, 0.22, 16);
    const cursorMat = new THREE.MeshBasicMaterial({ color: 0x8b5cf6, side: THREE.DoubleSide });
    const cursorRing = new THREE.Mesh(cursorGeo, cursorMat);
    cursorRing.rotation.x = Math.PI / 2;
    cursorRing.position.set(0, -10, 0); // Hide at start
    scene.add(cursorRing);

    // 8. Ghost Component Placement preview helper group
    const ghostGroup = new THREE.Group();
    ghostGroup.visible = false;
    scene.add(ghostGroup);

    // Animation Render Loop
    let lastTime = 0;
    const clock = new THREE.Clock();

    const animate = (time: number) => {
      const delta = clock.getDelta();
      const state = stateRef.current;

      // Update camera smooth orbit damping if target is animated (Optional)
      updateCameraOrbit();

      // Rotate motor propellers inside the 3D world
      animateComponentsRef.current.forEach(cRef => {
        const comp = state.components.find(c => c.id === cRef.id);
        if (!comp) return;

        const currentVal = state.componentCurrents[comp.id] || 0;
        const voltageVal = Math.max(...comp.pins.map(p => state.simulationVoltages[p.padId] || 0));
        const isPowered = voltageVal > 1.2 && currentVal > 0.001 && !comp.isBurnt;

        if (cRef.type === 'motor') {
          const prop = cRef.mesh.getObjectByName('propeller');
          if (prop && isPowered) {
            prop.rotation.y += delta * Math.min(60, 4.0 + currentVal * 150);
          }
        } else if (cRef.type === 'buzzer' && isPowered) {
          // Acoustic vibration scale physical feedback
          const scaleOffset = 1.0 + Math.sin(time * 0.08) * 0.035;
          cRef.mesh.scale.set(1.0, scaleOffset, 1.0);
        } else if (cRef.type === 'buzzer') {
          cRef.mesh.scale.set(1.0, 1.0, 1.0);
        }
      });

      // Animate flowing electrons along powered wire paths
      animatedWiresRef.current.forEach(wRef => {
        const wire = state.wires.find(w => w.id === wRef.id);
        if (!wire || wRef.electrons.length === 0) return;

        const vStart = state.simulationVoltages[wire.startPadId] || 0;
        const vEnd = state.simulationVoltages[wire.endPadId] || 0;
        const direction = vStart > vEnd ? 1 : -1;

        wRef.electrons.forEach((elec, idx) => {
          // Speed scales with voltage difference
          const speedFactor = 0.55 + Math.abs(vStart - vEnd) * 0.15;
          const offsetTime = (time * 0.001 * speedFactor + (idx / wRef.electrons.length)) % 1.0;
          
          const t = direction === 1 ? offsetTime : 1.0 - offsetTime;
          const pos = wRef.curve.getPointAt(t);
          elec.position.copy(pos);
        });
      });

      // Continuous Short-Circuit Sparks and Fire spawning inside the WebGL world
      if (state.isShortCircuit && Math.random() < 0.35) {
        // Spark on Battery Positive terminal position
        const bat = state.components.find(c => c.type === 'battery');
        if (bat) {
          const bat3DPos = get3DCoords(bat.x, bat.y, 0.3);
          spawnSpark3D(bat3DPos);
        }

        // Spark along some random wires
        if (state.wires.length > 0 && Math.random() < 0.2) {
          const rWire = state.wires[Math.floor(Math.random() * state.wires.length)];
          const wMeshRef = animatedWiresRef.current.find(w => w.id === rWire.id);
          if (wMeshRef) {
            const curvePoint = wMeshRef.curve.getPointAt(Math.random());
            spawnSpark3D(curvePoint);
            spawnFire3D(curvePoint);
          }
        }
      }

      // Continuous Smoke spawning from burnt chips and sizzling overheating components
      state.components.forEach(c => {
        if (c.isBurnt && Math.random() < 0.15) {
          const smokePos = get3DCoords(c.x, c.y, 0.15);
          spawnSmoke3D(smokePos);
        } else {
          // Check if overheating in real time!
          const current = state.componentCurrents[c.id] || 0;
          let tempRatio = 0;
          if (c.type === 'resistor_custom') {
            const ohms = c.customResistanceValue ?? 1000;
            const power = current * current * ohms;
            if (power > 0.25) tempRatio = Math.min(1.0, (power - 0.25) / 1.5);
          } else if (c.type === 'capacitor_electrolytic' || c.type === 'capacitor_ceramic') {
            tempRatio = Math.min(1.0, (c.capacitorHeat ?? 0) / 12.0);
          } else if (c.type === 'diode' && current > 1.0) {
            tempRatio = Math.min(1.0, (current - 1.0) / 0.5);
          } else if (c.type === 'transistor_npn' && current > 0.4) {
            tempRatio = Math.min(1.0, (current - 0.4) / 0.3);
          } else if (c.type.startsWith('resistor_')) {
            let ohms = 1000;
            if (c.type === 'resistor_220') ohms = 220;
            if (c.type === 'resistor_10k') ohms = 10000;
            const power = current * current * ohms;
            if (power > 0.25) tempRatio = Math.min(1.0, (power - 0.25) / 1.5);
          }

          if (tempRatio > 0.25) {
            const sizzlePos = get3DCoords(c.x, c.y, 0.1 + Math.random() * 0.08);
            if (Math.random() < tempRatio * 0.35) {
              spawnSmoke3D(sizzlePos); // rising sizzle smoke!
            }
            if (Math.random() < tempRatio * 0.18) {
              spawnSpark3D(sizzlePos); // sizzle micro sparks!
              playSound('sizzle');
            }
          }
        }
      });

      // Update and Filter 3D Particles
      particlesRef.current.forEach((p, idx) => {
        p.life += delta;
        p.mesh.position.addScaledVector(p.velocity, delta * 3);

        if (p.type === 'spark') {
          // Gravity physics
          p.velocity.y -= 0.18 * delta * 5;

          // Motion blur streaking: scale and rotate cylinder along velocity!
          const speedVal = p.velocity.length();
          p.mesh.scale.set(1.0, Math.max(1.0, speedVal * 0.5), 1.0);
          
          if (speedVal > 0.001) {
            const dir = p.velocity.clone().normalize();
            const up = new THREE.Vector3(0, 1, 0);
            const quaternion = new THREE.Quaternion().setFromUnitVectors(up, dir);
            p.mesh.setRotationFromQuaternion(quaternion);
          }

          // Bounce on board surface
          if (p.mesh.position.y < 0.01) {
            p.mesh.position.y = 0.01;
            p.velocity.y = -p.velocity.y * 0.45; // damp rebound
            p.velocity.x *= 0.8;
            p.velocity.z *= 0.8;
          }
        } else if (p.type === 'debris') {
          // Gravity physics
          p.velocity.y -= 0.18 * delta * 5;

          // Tumble rotation
          p.mesh.rotation.x += p.velocity.y * 0.1;
          p.mesh.rotation.z += p.velocity.x * 0.1;

          // Bounce on board surface
          if (p.mesh.position.y < 0.01) {
            p.mesh.position.y = 0.01;
            p.velocity.y = -p.velocity.y * 0.25; // low bounce rebound
            p.velocity.x *= 0.65; // friction
            p.velocity.z *= 0.65; // friction
          }
        } else if (p.type === 'smoke') {
          // Expand puff and float upwards
          p.velocity.y += 0.02 * delta;
          const scale = p.baseScale * (1.0 + (p.life / p.maxLife) * 1.5);
          p.mesh.scale.setScalar(scale);
        } else if (p.type === 'fire') {
          p.velocity.y += 0.05 * delta;
          p.velocity.x += Math.sin(time * 0.05 + idx) * 0.01; // float wobble wind
          const scale = p.baseScale * Math.max(0.1, 1.0 - p.life / p.maxLife);
          p.mesh.scale.setScalar(scale);
        }

        // Fade transparency
        const opacity = Math.max(0, 1 - p.life / p.maxLife);
        const mat = (p.mesh as THREE.Mesh).material as THREE.Material;
        if (mat) {
          mat.opacity = opacity;
        }
      });

      // Remove expired particles
      particlesRef.current = particlesRef.current.filter(p => {
        if (p.life >= p.maxLife) {
          scene.remove(p.mesh);
          return false;
        }
        return true;
      });

      // Render the scene!
      renderer.render(scene, camera);

      lastTime = time;
      requestAnimationFrame(animate);
    };

    requestAnimationFrame(animate);

    // Raycast handling for Grid Hovers and Component placement
    const raycaster = new THREE.Raycaster();
    const mouse = new THREE.Vector2();
    const tempPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0); // Flat board plane

    const handlePointerMove = (e: PointerEvent) => {
      const state = stateRef.current;
      const rect = renderer.domElement.getBoundingClientRect();
      // Normalized coordinates
      mouse.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      mouse.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

      // Cast ray to find grid position
      if (cameraRef.current) {
        raycaster.setFromCamera(mouse, cameraRef.current);
        const intersectionPoint = new THREE.Vector3();
        if (raycaster.ray.intersectPlane(tempPlane, intersectionPoint)) {
          
          // Map to nearest grid coordinates
          const gX = Math.round(intersectionPoint.x / size);
          const gZ = Math.round(intersectionPoint.z / size);

          if (gX >= 0 && gX < GRID_COLS && gZ >= 0 && gZ < GRID_ROWS) {
            cursorRing.position.set(gX * size, 0.015, gZ * size);
            cursorRing.visible = true;

            const targetPadId = `pad_${gX}_y${gZ}`;

            // Handle ghost placement preview for components
            const isComponentTool = COMPONENT_REGISTRY[state.activeTool as ComponentType];
            if (isComponentTool && state.boardSide === 'front') {
              ghostGroup.visible = true;
              ghostGroup.position.set(gX * size, 0.08, gZ * size);
              ghostGroup.rotation.y = 0; // Rotate can be supported later
            } else {
              ghostGroup.visible = false;
            }
          } else {
            cursorRing.visible = false;
            ghostGroup.visible = false;
          }
        }
      }
    };

    renderer.domElement.addEventListener('pointermove', handlePointerMove);

    // Auto cleanup
    const resizeObserver = new ResizeObserver(() => {
      window.requestAnimationFrame(() => {
        if (!containerRef.current || !rendererRef.current || !cameraRef.current) return;
        const w = containerRef.current.clientWidth;
        const h = containerRef.current.clientHeight;
        cameraRef.current.aspect = w / h;
        cameraRef.current.updateProjectionMatrix();
        rendererRef.current.setSize(w, h);
      });
    });
    resizeObserver.observe(containerRef.current);

    return () => {
      resizeObserver.disconnect();
      if (rendererRef.current && containerRef.current) {
        rendererRef.current.domElement.removeEventListener('pointermove', handlePointerMove);
        try {
          containerRef.current.removeChild(rendererRef.current.domElement);
        } catch (err) {}
      }
    };
  }, []);

  // Spawn 3D Sparks in Three.js Scene (4K Cinematic Streak Cylinder Sparks)
  const spawnSpark3D = (pos: THREE.Vector3) => {
    if (!sceneRef.current) return;
    // Cylinder pointing vertically at first, will be oriented along velocity
    const sparkGeo = new THREE.CylinderGeometry(0.015, 0.015, 0.12, 4);
    const sparkMat = new THREE.MeshBasicMaterial({
      color: 0xfacc15,
      transparent: true,
      opacity: 1.0,
    });
    const spark = new THREE.Mesh(sparkGeo, sparkMat);
    spark.position.copy(pos);
    sceneRef.current.add(spark);

    const angle = Math.random() * Math.PI * 2;
    const speed = 2.0 + Math.random() * 5.0; // Higher speed for dynamic blast
    const velocity = new THREE.Vector3(
      Math.cos(angle) * speed,
      2.5 + Math.random() * 4.0,
      Math.sin(angle) * speed
    );

    particlesRef.current.push({
      mesh: spark,
      velocity,
      life: 0,
      maxLife: 0.3 + Math.random() * 0.4,
      type: 'spark',
      baseScale: 1.0,
    });
  };

  // Spawn 3D Physical Charred Debris Fragments on Overload Explosion
  const spawnDebris3D = (pos: THREE.Vector3) => {
    if (!sceneRef.current) return;
    const size = 0.03 + Math.random() * 0.05;
    const debrisGeo = Math.random() < 0.5
      ? new THREE.BoxGeometry(size, size, size)
      : new THREE.DodecahedronGeometry(size, 0);

    const debrisMat = new THREE.MeshStandardMaterial({
      color: Math.random() < 0.35 ? 0x78350f : 0x27272a, // copper-colored wire chunks or charcoal plastic
      roughness: 0.85,
      metalness: 0.2,
    });
    const debris = new THREE.Mesh(debrisGeo, debrisMat);
    debris.position.copy(pos);
    sceneRef.current.add(debris);

    const angle = Math.random() * Math.PI * 2;
    const speed = 1.2 + Math.random() * 2.8;
    const velocity = new THREE.Vector3(
      Math.cos(angle) * speed,
      1.8 + Math.random() * 2.5,
      Math.sin(angle) * speed
    );

    particlesRef.current.push({
      mesh: debris,
      velocity,
      life: 0,
      maxLife: 3.5 + Math.random() * 2.5, // persists longer on the PCB board surface
      type: 'debris',
      baseScale: 1.0,
    });
  };

  // Spawn 3D Smoke Puff in Scene
  const spawnSmoke3D = (pos: THREE.Vector3) => {
    if (!sceneRef.current) return;
    const smokeGeo = new THREE.SphereGeometry(0.06, 6, 6);
    const smokeMat = new THREE.MeshStandardMaterial({
      color: 0x6b7280,
      transparent: true,
      opacity: 0.65,
      roughness: 0.9,
    });
    const smoke = new THREE.Mesh(smokeGeo, smokeMat);
    smoke.position.copy(pos);
    sceneRef.current.add(smoke);

    const velocity = new THREE.Vector3(
      Math.random() * 0.4 - 0.2,
      0.8 + Math.random() * 0.8,
      Math.random() * 0.4 - 0.2
    );

    particlesRef.current.push({
      mesh: smoke,
      velocity,
      life: 0,
      maxLife: 1.2 + Math.random() * 1.5,
      type: 'smoke',
      baseScale: 1.0,
    });
  };

  // Spawn 3D Fire particles
  const spawnFire3D = (pos: THREE.Vector3) => {
    if (!sceneRef.current) return;
    const fireGeo = new THREE.SphereGeometry(0.08, 6, 6);
    const r = Math.random();
    const fireColor = r < 0.35 ? 0xef4444 : r < 0.7 ? 0xf97316 : 0xfacc15;
    const fireMat = new THREE.MeshBasicMaterial({
      color: fireColor,
      transparent: true,
      opacity: 0.9,
    });
    const fire = new THREE.Mesh(fireGeo, fireMat);
    fire.position.copy(pos);
    sceneRef.current.add(fire);

    const velocity = new THREE.Vector3(
      Math.random() * 0.2 - 0.1,
      1.5 + Math.random() * 1.5,
      Math.random() * 0.2 - 0.1
    );

    particlesRef.current.push({
      mesh: fire,
      velocity,
      life: 0,
      maxLife: 0.4 + Math.random() * 0.3,
      type: 'fire',
      baseScale: 1.0,
    });
  };

  // Redraw Components and Wires inside the 3D Scene when react props update
  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene) return;

    // Clear old elements from animation references
    animateComponentsRef.current = [];
    animatedWiresRef.current = [];

    // Remove existing interactive component meshes
    const objectsToRemove: THREE.Object3D[] = [];
    scene.traverse(obj => {
      // Components start with comp_ prefix, wires start with wire_
      if (obj.name.startsWith('comp_') || obj.name.startsWith('wire_')) {
        objectsToRemove.push(obj);
      }
    });
    objectsToRemove.forEach(obj => scene.remove(obj));

    // Remove old solder meshes
    for (const key in solderMeshesRef.current) {
      scene.remove(solderMeshesRef.current[key]);
      delete solderMeshesRef.current[key];
    }

    const size = 0.8;

    // 1. Render Wires if front side is shown
    if (boardSide === 'front') {
      wires.forEach(wire => {
        const wire3DGroup = buildWire3D(wire);
        scene.add(wire3DGroup);
      });
    }

    // 2. Render Components on Front
    if (boardSide === 'front') {
      components.forEach(comp => {
        const comp3DGroup = buildComponent3D(comp);
        scene.add(comp3DGroup);
        animateComponentsRef.current.push({
          id: comp.id,
          type: comp.type,
          mesh: comp3DGroup,
        });
      });
    }

    // 3. Render Solder Joints (Back side or front pin joints)
    const solderGeo = new THREE.SphereGeometry(0.12, 16, 12, 0, Math.PI * 2, 0, Math.PI / 2);
    solderGeo.translate(0, 0, 0);

    const silverMat = new THREE.MeshStandardMaterial({
      color: 0xb0b3b8,
      metalness: 1.0,
      roughness: 0.1,
    });

    const hotSolderMat = new THREE.MeshStandardMaterial({
      color: 0xef4444,
      emissive: 0xef4444,
      emissiveIntensity: 1.5,
      metalness: 0.8,
      roughness: 0.2,
    });

    Object.values(pads).forEach(pad => {
      if (pad.solderLevel > 0) {
        const levelFactor = pad.solderLevel / 100;
        const radius = Math.min(0.24, 0.08 + levelFactor * 0.12);

        const sphereGeo = new THREE.SphereGeometry(radius, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2);
        const currentMat = pad.heat > 50 ? hotSolderMat : silverMat;
        const solderBlob = new THREE.Mesh(sphereGeo, currentMat);

        // Place on front or back side depending on board side
        if (boardSide === 'front') {
          // Inside board pins joint flat dome
          const coord = get3DCoords(pad.x, pad.y, 0.01);
          solderBlob.position.copy(coord);
          scene.add(solderBlob);
          solderMeshesRef.current[pad.id] = solderBlob;
        } else {
          // Solder side (rendered upside down on the back face of the board!)
          const coord = get3DCoords(pad.x, pad.y, -0.01);
          solderBlob.position.copy(coord);
          solderBlob.rotation.x = Math.PI; // Flip dome downwards
          scene.add(solderBlob);
          solderMeshesRef.current[pad.id] = solderBlob;
        }
      }
    });

    // 4. Update Board gold pad rings color if heated!
    for (const key in padContactMeshesRef.current) {
      const padMesh = padContactMeshesRef.current[key];
      if (padMesh) {
        const pad = pads[key];
        if (pad && pad.heat > 20) {
          // heated copper goes orange/red
          (padMesh.material as THREE.MeshStandardMaterial).color.setHex(0xef4444);
        } else {
          // cool golden copper
          (padMesh.material as THREE.MeshStandardMaterial).color.setHex(0xd97706);
        }
      }
    }

  }, [components, wires, pads, boardSide, simulationVoltages, componentCurrents, isShortCircuit]);

  // Adjust Camera Orbit View depending on Board Flip (Smooth transition target setup)
  useEffect(() => {
    if (boardSide === 'front') {
      // Look from front top
      cameraOrbit.current.targetTheta = Math.PI / 4;
      cameraOrbit.current.targetPhi = Math.PI / 3;
      cameraOrbit.current.targetRadius = 14;
      cameraOrbit.current.targetLookAt.set((GRID_COLS * 0.8) / 2, 0, (GRID_ROWS * 0.8) / 2);
    } else {
      // Look from back bottom! (Upside down, flip theta and tilt phi)
      cameraOrbit.current.targetTheta = Math.PI / 4;
      cameraOrbit.current.targetPhi = Math.PI - Math.PI / 3.5;
      cameraOrbit.current.targetRadius = 14;
      cameraOrbit.current.targetLookAt.set((GRID_COLS * 0.8) / 2, -0.1, (GRID_ROWS * 0.8) / 2);
    }
  }, [boardSide]);

  // Trigger dramatic 3D Explosion sparks if a component burns out
  const prevBurntIds = useRef<Set<string>>(new Set(components.filter(c => c.isBurnt).map(c => c.id)));
  useEffect(() => {
    components.forEach(c => {
      if (c.isBurnt && !prevBurntIds.current.has(c.id)) {
        playSound('explosion');
        const blastPos = get3DCoords(c.x, c.y, 0.2);
        for (let i = 0; i < 45; i++) {
          spawnSpark3D(blastPos);
        }
        for (let i = 0; i < 15; i++) {
          spawnSmoke3D(blastPos);
          spawnFire3D(blastPos);
          spawnDebris3D(blastPos);
        }
      }
    });
    prevBurntIds.current = new Set(components.filter(c => c.isBurnt).map(c => c.id));
  }, [components]);

  // Handle pointer triggers (Click pad, Place Component, Solder) - Robust Mobile & Desktop compatible
  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!rendererRef.current || !cameraRef.current) return;
    
    // Track contact point
    activePointers.current[e.pointerId] = { clientX: e.clientX, clientY: e.clientY };
    const pointerCount = Object.keys(activePointers.current).length;

    if (pointerCount === 1) {
      // Single touch / mouse interaction
      const isPan = e.button === 2 || e.shiftKey;

      if (isPan) {
        cameraOrbit.current.isPanning = true;
        cameraOrbit.current.startPanX = e.clientX;
        cameraOrbit.current.startPanY = e.clientY;
        cameraOrbit.current.startTarget.copy(cameraOrbit.current.target);
      } else {
        cameraOrbit.current.isDragging = true;
        cameraOrbit.current.startX = e.clientX;
        cameraOrbit.current.startY = e.clientY;
        cameraOrbit.current.startTheta = cameraOrbit.current.theta;
        cameraOrbit.current.startPhi = cameraOrbit.current.phi;
      }
    } else if (pointerCount === 2) {
      // Two touch points (Initiate Mobile Multi-Touch Pinch Zoom & Pan)
      cameraOrbit.current.isDragging = false;
      
      const ids = Object.keys(activePointers.current).map(Number);
      const p1 = activePointers.current[ids[0]];
      const p2 = activePointers.current[ids[1]];

      // Pinch zoom initiation
      const dist = Math.sqrt(Math.pow(p1.clientX - p2.clientX, 2) + Math.pow(p1.clientY - p2.clientY, 2));
      cameraOrbit.current.startPinchDistance = dist;
      cameraOrbit.current.startPinchRadius = cameraOrbit.current.radius;

      // Two-finger Pan initiation
      const midX = (p1.clientX + p2.clientX) / 2;
      const midY = (p1.clientY + p2.clientY) / 2;
      cameraOrbit.current.isPanning = true;
      cameraOrbit.current.startPanX = midX;
      cameraOrbit.current.startPanY = midY;
      cameraOrbit.current.startTarget.copy(cameraOrbit.current.target);
    }

    containerRef.current?.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (activePointers.current[e.pointerId]) {
      activePointers.current[e.pointerId] = { clientX: e.clientX, clientY: e.clientY };
    }

    const pointerCount = Object.keys(activePointers.current).length;

    if (pointerCount === 1) {
      if (cameraOrbit.current.isPanning) {
        const dx = e.clientX - cameraOrbit.current.startPanX;
        const dy = e.clientY - cameraOrbit.current.startPanY;
        
        const factor = 0.015;
        const panVec = new THREE.Vector3(
          -dx * factor * Math.cos(cameraOrbit.current.theta),
          dy * factor,
          -dx * factor * Math.sin(cameraOrbit.current.theta)
        );

        cameraOrbit.current.targetLookAt.addVectors(cameraOrbit.current.startTarget, panVec);
      } else if (cameraOrbit.current.isDragging) {
        const dx = e.clientX - cameraOrbit.current.startX;
        const dy = e.clientY - cameraOrbit.current.startY;

        cameraOrbit.current.targetTheta = cameraOrbit.current.startTheta - dx * 0.0075;
        cameraOrbit.current.targetPhi = cameraOrbit.current.startPhi - dy * 0.0075;
      }
    } else if (pointerCount === 2) {
      // Two fingers dragging
      const ids = Object.keys(activePointers.current).map(Number);
      const p1 = activePointers.current[ids[0]];
      const p2 = activePointers.current[ids[1]];

      // 1. Zoom
      const dist = Math.sqrt(Math.pow(p1.clientX - p2.clientX, 2) + Math.pow(p1.clientY - p2.clientY, 2));
      if (cameraOrbit.current.startPinchDistance > 0 && dist > 5) {
        const ratio = cameraOrbit.current.startPinchDistance / dist;
        cameraOrbit.current.targetRadius = Math.max(5, Math.min(22, cameraOrbit.current.startPinchRadius * ratio));
      }

      // 2. Pan
      const midX = (p1.clientX + p2.clientX) / 2;
      const midY = (p1.clientY + p2.clientY) / 2;
      
      const dx = midX - cameraOrbit.current.startPanX;
      const dy = midY - cameraOrbit.current.startPanY;
      const factor = 0.018;
      const panVec = new THREE.Vector3(
        -dx * factor * Math.cos(cameraOrbit.current.theta),
        dy * factor,
        -dx * factor * Math.sin(cameraOrbit.current.theta)
      );

      cameraOrbit.current.targetLookAt.addVectors(cameraOrbit.current.startTarget, panVec);
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    containerRef.current?.releasePointerCapture(e.pointerId);

    const wasPanning = cameraOrbit.current.isPanning;
    const wasDragging = cameraOrbit.current.isDragging;

    // Remove tracking coordinate
    delete activePointers.current[e.pointerId];
    const pointerCount = Object.keys(activePointers.current).length;

    if (pointerCount < 2) {
      cameraOrbit.current.startPinchDistance = 0;
    }

    if (pointerCount === 0) {
      cameraOrbit.current.isPanning = false;
      cameraOrbit.current.isDragging = false;

      // Handle simple click if they didn't drag far
      const dragDistance = Math.sqrt(
        Math.pow(e.clientX - cameraOrbit.current.startX, 2) +
        Math.pow(e.clientY - cameraOrbit.current.startY, 2)
      );

      if (dragDistance < 15 && !wasPanning) {
        triggerGridClick(e);
      }
    }
  };

  const handlePointerCancel = (e: React.PointerEvent<HTMLDivElement>) => {
    delete activePointers.current[e.pointerId];
    if (Object.keys(activePointers.current).length === 0) {
      cameraOrbit.current.isPanning = false;
      cameraOrbit.current.isDragging = false;
    }
  };

  // Wheel Zoom (sets lerping targetRadius)
  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    cameraOrbit.current.targetRadius = Math.max(5, Math.min(22, cameraOrbit.current.targetRadius + e.deltaY * 0.008));
  };

  const triggerGridClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!rendererRef.current || !cameraRef.current) return;
    const rect = rendererRef.current.domElement.getBoundingClientRect();
    const mouseX = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    const mouseY = -((e.clientY - rect.top) / rect.height) * 2 + 1;

    const raycaster = new THREE.Raycaster();
    raycaster.setFromCamera(new THREE.Vector2(mouseX, mouseY), cameraRef.current);
    const tempPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

    const intersectionPoint = new THREE.Vector3();
    if (raycaster.ray.intersectPlane(tempPlane, intersectionPoint)) {
      const size = 0.8;
      const gX = Math.round(intersectionPoint.x / size);
      const gZ = Math.round(intersectionPoint.z / size);

      if (gX >= 0 && gX < GRID_COLS && gZ >= 0 && gZ < GRID_ROWS) {
        const padId = `pad_${gX}_y${gZ}`;
        
        // Handle soldering back side interaction inside 3D!
        if (boardSide === 'back') {
          handleBackSolderClick(padId);
        } else {
          // Front Side click handles placing components/wires
          handleFrontBoardClick(padId);
        }
      }
    }
  };

  const handleFrontBoardClick = (padId: string) => {
    const pad = pads[padId];
    if (!pad) return;

    // 1. Eraser Mode
    if (activeTool === 'eraser') {
      const wireToErase = wires.find(w => w.startPadId === padId || w.endPadId === padId);
      if (wireToErase) {
        onUpdateWires(wires.filter(w => w.id !== wireToErase.id));
        return;
      }
      const compToErase = components.find(c => c.pins.some(p => p.padId === padId));
      if (compToErase) {
        onUpdateComponents(components.filter(c => c.id !== compToErase.id));
        if (selectedComponentId === compToErase.id) onSelectComponent(null);
        return;
      }
      return;
    }

    // 2. Wire Tool
    if (activeTool === 'wire') {
      // Simple clicking logic for wires in 3D
      const firstPadSelected = containerRef.current?.getAttribute('data-wire-start');
      if (!firstPadSelected) {
        containerRef.current?.setAttribute('data-wire-start', padId);
        playSound('pump');
      } else {
        if (firstPadSelected !== padId) {
          const exists = wires.some(
            w => (w.startPadId === firstPadSelected && w.endPadId === padId) ||
                 (w.startPadId === padId && w.endPadId === firstPadSelected)
          );
          if (!exists) {
            const newWire: WireInstance = {
              id: `wire_${Date.now()}`,
              startPadId: firstPadSelected,
              endPadId: padId,
              color: '#3b82f6', // blue
            };
            onUpdateWires([...wires, newWire]);
            playSound('pump');
          }
        }
        containerRef.current?.removeAttribute('data-wire-start');
      }
      return;
    }

    // 3. Selection
    if (activeTool === 'select') {
      const comp = components.find(c => c.pins.some(p => p.padId === padId));
      if (comp) {
        onSelectComponent(comp.id);
        playSound('pump');
      } else {
        onSelectComponent(null);
      }
      return;
    }

    // 4. Component Placement
    const isComponentTool = COMPONENT_REGISTRY[activeTool as ComponentType];
    if (isComponentTool) {
      const meta = COMPONENT_REGISTRY[activeTool as ComponentType];
      
      const pinsPlacement = meta.pins.map(pin => {
        const pinPos = getPinGridPosition(pad.x, pad.y, pin.relativeX, pin.relativeY, 0);
        return {
          name: pin.name,
          padId: `pad_${pinPos.x}_y${pinPos.y}`,
          gridX: pinPos.x,
          gridY: pinPos.y,
        };
      });

      const isOutOfBounds = pinsPlacement.some(p => p.gridX >= GRID_COLS || p.gridY >= GRID_ROWS);
      const isOverlapped = pinsPlacement.some(p =>
        components.some(c => c.pins.some(pi => pi.padId === p.padId))
      );

      if (!isOutOfBounds && !isOverlapped) {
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
        playSound('pump');
      }
    }
  };

  const handleBackSolderClick = (padId: string) => {
    const pad = pads[padId];
    if (!pad) return;

    const newPads = { ...pads };

    if (activeTool === 'solder_iron') {
      // Solder in 3D: clicking a pad instantly heats and applies solder!
      playSound('sizzle');
      const coord = get3DCoords(pad.x, pad.y, -0.05);
      spawnSmoke3D(coord);

      newPads[padId].heat = 100;
      newPads[padId].solderLevel = Math.min(130, pad.solderLevel + 35);

      // Solder bridges check
      if (newPads[padId].solderLevel > 105) {
        const adjCoords = [
          { x: pad.x - 1, y: pad.y },
          { x: pad.x + 1, y: pad.y },
          { x: pad.x, y: pad.y - 1 },
          { x: pad.x, y: pad.y + 1 },
        ];
        adjCoords.forEach(c => {
          const neighborId = `pad_${c.x}_y${c.y}`;
          if (newPads[neighborId] && newPads[neighborId].solderLevel >= 30) {
            if (!newPads[padId].bridgedTo.includes(neighborId)) {
              newPads[padId].bridgedTo.push(neighborId);
            }
            if (!newPads[neighborId].bridgedTo.includes(padId)) {
              newPads[neighborId].bridgedTo.push(padId);
            }
          }
        });
      }
      onChangePads(newPads);

      // Auto-cooldown countdown
      setTimeout(() => {
        const cooldownPads = { ...stateRef.current.pads };
        if (cooldownPads[padId]) {
          cooldownPads[padId].heat = 0;
          onChangePads(cooldownPads);
        }
      }, 800);

    } else if (activeTool === 'desolder_pump') {
      // Siphon solder in 3D
      if (pad.solderLevel > 0) {
        playSound('pump');
        newPads[padId].solderLevel = 0;
        newPads[padId].heat = 0;
        newPads[padId].bridgedTo.forEach(nid => {
          if (newPads[nid]) {
            newPads[nid].bridgedTo = newPads[nid].bridgedTo.filter(id => id !== padId);
          }
        });
        newPads[padId].bridgedTo = [];
        onChangePads(newPads);
        const coord = get3DCoords(pad.x, pad.y, -0.05);
        spawnSmoke3D(coord);
      }
    }
  };

  return (
    <div className="relative w-full h-[520px] rounded-xl overflow-hidden border-2 border-slate-700/80 shadow-2xl bg-slate-950 flex flex-col group">
      {/* 3D Game HUD overlay */}
      <div className="absolute top-3 left-3 right-3 z-20 pointer-events-none flex justify-between items-start">
        <div className="bg-slate-900/90 border border-slate-700/80 px-3 py-1.5 rounded-lg flex flex-col gap-0.5 shadow-lg max-w-[240px]">
          <div className="flex items-center gap-1.5">
            <Activity className="w-3.5 h-3.5 text-purple-400 animate-pulse" />
            <span className="text-[10px] font-bold text-slate-300 font-mono uppercase tracking-wider">LABORATOIRE 3D TEMPS RÉEL</span>
          </div>
          <span className="text-[9px] text-slate-500 font-mono leading-none">
            {boardSide === 'front' ? 'Face avant : Pose et raccord' : 'Face arrière : Soudure & Étain'}
          </span>
        </div>

        {/* 3D camera controls hint banner */}
        <div className="bg-slate-900/95 border border-purple-500/30 px-3 py-1.5 rounded-lg text-[9px] text-slate-400 font-mono max-w-[280px] leading-tight text-right shadow-lg">
          <p className="text-purple-300 font-bold uppercase mb-0.5">Contrôles du jeu 3D :</p>
          <p className="md:block hidden">🖱️ Clic gauche + Drag : Orbiter la carte</p>
          <p className="md:block hidden">📜 Molette souris : Zoomer / Dézoomer</p>
          <p className="md:block hidden">🖱️ Shift + Clic + Drag : Déplacer la caméra (Pan)</p>
          <p className="md:hidden block">📱 Un doigt + Drag : Orbiter la carte</p>
          <p className="md:hidden block">📱 Pinch (Pincer) : Zoomer / Dézoomer</p>
          <p className="md:hidden block">📱 Deux doigts + Drag : Déplacer la caméra (Pan)</p>
          <p className="text-purple-400">🎯 Touchez les plots de cuivre pour interagir</p>
        </div>
      </div>

      {/* 3D Camera Quick Presets HUD - Fully Mobile Responsive */}
      <div className="absolute right-3 bottom-14 z-20 flex flex-col gap-1.5 bg-slate-950/90 border border-slate-800 p-2 rounded-xl shadow-2xl backdrop-blur-md pointer-events-auto">
        <span className="text-[9px] font-bold text-slate-500 font-mono uppercase tracking-wider text-center mb-0.5">Caméra 3D</span>
        
        <button
          onClick={() => {
            if (boardSide === 'front') {
              cameraOrbit.current.targetTheta = Math.PI / 4;
              cameraOrbit.current.targetPhi = Math.PI / 3;
              cameraOrbit.current.targetRadius = 14;
              cameraOrbit.current.targetLookAt.set((GRID_COLS * 0.8) / 2, 0, (GRID_ROWS * 0.8) / 2);
            } else {
              cameraOrbit.current.targetTheta = Math.PI / 4;
              cameraOrbit.current.targetPhi = Math.PI - Math.PI / 3.5;
              cameraOrbit.current.targetRadius = 14;
              cameraOrbit.current.targetLookAt.set((GRID_COLS * 0.8) / 2, -0.1, (GRID_ROWS * 0.8) / 2);
            }
            playSound('pump');
          }}
          className="flex items-center gap-1.5 bg-slate-900 hover:bg-slate-800 active:bg-slate-950 text-slate-200 border border-slate-800 hover:border-slate-700 rounded-lg px-2.5 py-1 text-[10px] font-mono transition cursor-pointer select-none"
          title="Réinitialiser la vue au centre"
        >
          <Maximize2 className="w-3.5 h-3.5 text-purple-400" />
          <span>Centrer</span>
        </button>

        <button
          onClick={() => {
            if (boardSide === 'front') {
              cameraOrbit.current.targetTheta = Math.PI / 2;
              cameraOrbit.current.targetPhi = 0.05;
              cameraOrbit.current.targetRadius = 10;
              cameraOrbit.current.targetLookAt.set((GRID_COLS * 0.8) / 2, 0, (GRID_ROWS * 0.8) / 2);
            } else {
              cameraOrbit.current.targetTheta = Math.PI / 2;
              cameraOrbit.current.targetPhi = Math.PI - 0.05;
              cameraOrbit.current.targetRadius = 10;
              cameraOrbit.current.targetLookAt.set((GRID_COLS * 0.8) / 2, -0.1, (GRID_ROWS * 0.8) / 2);
            }
            playSound('pump');
          }}
          className="flex items-center gap-1.5 bg-slate-900 hover:bg-slate-800 active:bg-slate-950 text-slate-200 border border-slate-800 hover:border-slate-700 rounded-lg px-2.5 py-1 text-[10px] font-mono transition cursor-pointer select-none"
          title="Vue de dessus"
        >
          <Compass className="w-3.5 h-3.5 text-blue-400" />
          <span>Dessus</span>
        </button>

        <button
          onClick={() => {
            if (boardSide === 'front') {
              cameraOrbit.current.targetTheta = -Math.PI / 6;
              cameraOrbit.current.targetPhi = Math.PI / 4;
              cameraOrbit.current.targetRadius = 13;
              cameraOrbit.current.targetLookAt.set((GRID_COLS * 0.8) / 2, 0, (GRID_ROWS * 0.8) / 2);
            } else {
              cameraOrbit.current.targetTheta = -Math.PI / 6;
              cameraOrbit.current.targetPhi = Math.PI - Math.PI / 4;
              cameraOrbit.current.targetRadius = 13;
              cameraOrbit.current.targetLookAt.set((GRID_COLS * 0.8) / 2, -0.1, (GRID_ROWS * 0.8) / 2);
            }
            playSound('pump');
          }}
          className="flex items-center gap-1.5 bg-slate-900 hover:bg-slate-800 active:bg-slate-950 text-slate-200 border border-slate-800 hover:border-slate-700 rounded-lg px-2.5 py-1 text-[10px] font-mono transition cursor-pointer select-none"
          title="Vue oblique"
        >
          <Rotate3d className="w-3.5 h-3.5 text-emerald-400" />
          <span>Oblique</span>
        </button>
      </div>

      {/* Main WebGL canvas render viewport container */}
      <div
        ref={containerRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerCancel}
        onPointerLeave={handlePointerCancel}
        onWheel={handleWheel}
        onContextMenu={(e) => e.preventDefault()}
        className="w-full flex-1 cursor-grab active:cursor-grabbing outline-none"
      />

      {/* Glowing Status footer bar */}
      <div className="bg-slate-900/90 border-t border-slate-800 p-2.5 px-4 flex justify-between items-center text-xs text-slate-400 font-mono select-none">
        <div className="flex items-center gap-2">
          <div className={`w-2.5 h-2.5 rounded-full ${isShortCircuit ? 'bg-red-500 animate-ping' : 'bg-green-500'}`} />
          <span>Statut : {isShortCircuit ? 'DANGER COURT-CIRCUIT 💥' : 'Circuit OK ✅'}</span>
        </div>
        <div className="text-[10px] text-slate-500 flex items-center gap-1">
          <span>Three.js Engine v160</span>
        </div>
      </div>
    </div>
  );
}
