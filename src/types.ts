export type ComponentType =
  | 'battery'
  | 'resistor_220'
  | 'resistor_1k'
  | 'resistor_10k'
  | 'resistor_custom'
  | 'led'
  | 'switch'
  | 'potentiometer'
  | 'ldr' // Light dependent resistor
  | 'buzzer'
  | 'motor'
  | 'microcontroller'
  | 'capacitor_electrolytic'
  | 'capacitor_ceramic'
  | 'diode'
  | 'transistor_npn';

export interface PinDefinition {
  name: string;
  relativeX: number; // grid relative coordinate
  relativeY: number;
}

export interface ComponentMetadata {
  type: ComponentType;
  name: string;
  label: string;
  description: string;
  pins: PinDefinition[];
  color: string;
}

export const COMPONENT_REGISTRY: Record<ComponentType, ComponentMetadata> = {
  battery: {
    type: 'battery',
    name: 'Pile 9V',
    label: '9V',
    description: 'Source d\'alimentation principale du circuit (9 Volts).',
    pins: [
      { name: '+', relativeX: 0, relativeY: 0 },
      { name: '-', relativeX: 2, relativeY: 0 },
    ],
    color: '#3b82f6',
  },
  resistor_220: {
    type: 'resistor_220',
    name: 'Résistance 220Ω',
    label: '220Ω',
    description: 'Limite le courant. Idéal pour protéger une LED sous 9V.',
    pins: [
      { name: 'A', relativeX: 0, relativeY: 0 },
      { name: 'B', relativeX: 2, relativeY: 0 },
    ],
    color: '#f59e0b',
  },
  resistor_1k: {
    type: 'resistor_1k',
    name: 'Résistance 1kΩ',
    label: '1kΩ',
    description: 'Résistance moyenne pour diviser la tension ou limiter le courant.',
    pins: [
      { name: 'A', relativeX: 0, relativeY: 0 },
      { name: 'B', relativeX: 2, relativeY: 0 },
    ],
    color: '#d97706',
  },
  resistor_10k: {
    type: 'resistor_10k',
    name: 'Résistance 10kΩ',
    label: '10kΩ',
    description: 'Forte résistance, idéale pour les circuits avec capteur de lumière (LDR).',
    pins: [
      { name: 'A', relativeX: 0, relativeY: 0 },
      { name: 'B', relativeX: 2, relativeY: 0 },
    ],
    color: '#b45309',
  },
  led: {
    type: 'led',
    name: 'LED Brillante',
    label: 'LED',
    description: 'Diode Électroluminescente. Brûle s\'il y a trop de courant (>30mA) !',
    pins: [
      { name: 'Anode (+)', relativeX: 0, relativeY: 0 },
      { name: 'Cathode (-)', relativeX: 1, relativeY: 0 },
    ],
    color: '#ef4444',
  },
  switch: {
    type: 'switch',
    name: 'Interrupteur',
    label: 'SW',
    description: 'Interrupteur à glissière pour ouvrir ou fermer le circuit.',
    pins: [
      { name: 'Entrée', relativeX: 0, relativeY: 0 },
      { name: 'Sortie', relativeX: 1, relativeY: 0 },
    ],
    color: '#10b981',
  },
  potentiometer: {
    type: 'potentiometer',
    name: 'Potentiomètre 10kΩ',
    label: 'POT',
    description: 'Résistance variable réglable manuellement pour varier l\'intensité ou la fréquence.',
    pins: [
      { name: 'A', relativeX: 0, relativeY: 0 },
      { name: 'Curseur', relativeX: 1, relativeY: 1 },
      { name: 'B', relativeX: 2, relativeY: 0 },
    ],
    color: '#8b5cf6',
  },
  ldr: {
    type: 'ldr',
    name: 'Capteur LDR',
    label: 'LDR',
    description: 'Photorésistance dont la valeur diminue quand la lumière augmente.',
    pins: [
      { name: 'A', relativeX: 0, relativeY: 0 },
      { name: 'B', relativeX: 1, relativeY: 0 },
    ],
    color: '#06b6d4',
  },
  buzzer: {
    type: 'buzzer',
    name: 'Buzzer Actif',
    label: 'BUZZ',
    description: 'Émet un son aigu proportionnel à la tension reçue.',
    pins: [
      { name: '+', relativeX: 0, relativeY: 0 },
      { name: '-', relativeX: 1, relativeY: 0 },
    ],
    color: '#ec4899',
  },
  motor: {
    type: 'motor',
    name: 'Moteur DC',
    label: 'MOT',
    description: 'Moteur électrique qui tourne plus ou moins vite selon le courant.',
    pins: [
      { name: '+', relativeX: 0, relativeY: 0 },
      { name: '-', relativeX: 1, relativeY: 1 },
    ],
    color: '#14b8a6',
  },
  microcontroller: {
    type: 'microcontroller',
    name: 'Microcontrôleur',
    label: 'MCU',
    description: 'Puce programmable avec sorties D1, D2 alimentées par programme.',
    pins: [
      { name: 'VCC (5V)', relativeX: 0, relativeY: 0 },
      { name: 'GND', relativeX: 3, relativeY: 0 },
      { name: 'D1 (Out)', relativeX: 1, relativeY: 1 },
      { name: 'D2 (Out)', relativeX: 2, relativeY: 1 },
    ],
    color: '#6366f1',
  },
  resistor_custom: {
    type: 'resistor_custom',
    name: 'Résistance Réglable',
    label: 'R-ADJ',
    description: 'Résistance universelle dont vous pouvez ajuster la valeur de 10Ω à 100kΩ.',
    pins: [
      { name: 'A', relativeX: 0, relativeY: 0 },
      { name: 'B', relativeX: 2, relativeY: 0 },
    ],
    color: '#fbbf24',
  },
  capacitor_electrolytic: {
    type: 'capacitor_electrolytic',
    name: 'Condensateur Électrolytique',
    label: 'CAP-E',
    description: 'Condensateur chimique polarisé. Stocke l\'énergie. EXPLOSE EN 3D en cas de tension inverse ou de surtension !',
    pins: [
      { name: '+', relativeX: 0, relativeY: 0 },
      { name: '-', relativeX: 1, relativeY: 0 },
    ],
    color: '#0284c7',
  },
  capacitor_ceramic: {
    type: 'capacitor_ceramic',
    name: 'Condensateur Céramique',
    label: 'CAP-C',
    description: 'Condensateur à disque non polarisé. Filtre le bruit de tension. Sécurisé jusqu\'à 50V.',
    pins: [
      { name: 'A', relativeX: 0, relativeY: 0 },
      { name: 'B', relativeX: 1, relativeY: 0 },
    ],
    color: '#ea580c',
  },
  diode: {
    type: 'diode',
    name: 'Diode Silicium (1N4007)',
    label: 'DIODE',
    description: 'Laisse circuler le courant uniquement dans le sens direct Anode (+) vers Cathode (-). Déclenche un seuil de 0.7V.',
    pins: [
      { name: 'Anode (+)', relativeX: 0, relativeY: 0 },
      { name: 'Cathode (-)', relativeX: 1, relativeY: 0 },
    ],
    color: '#475569',
  },
  transistor_npn: {
    type: 'transistor_npn',
    name: 'Transistor NPN (2N2222)',
    label: 'NPN',
    description: 'Transistor bipolaire servant d\'interrupteur commandé. Un courant injecté sur la Base (B) ouvre le passage Collecteur (C) -> Émetteur (E).',
    pins: [
      { name: 'C', relativeX: 0, relativeY: 0 },
      { name: 'B', relativeX: 1, relativeY: 1 },
      { name: 'E', relativeX: 2, relativeY: 0 },
    ],
    color: '#1e293b',
  },
};

export interface ComponentInstance {
  id: string;
  type: ComponentType;
  name: string;
  x: number; // grid position
  y: number;
  rotation: 0 | 90 | 180 | 270;
  pins: {
    name: string;
    padId: string; // which pad it sits on
    gridX: number; // actual absolute x on board grid
    gridY: number; // actual absolute y on board grid
  }[];
  isBurnt?: boolean; // Has it exploded due to high current?
  potentiometerValue?: number; // 0.0 to 1.0 (for pot)
  ldrLightLevel?: number; // 0.0 (dark) to 1.0 (bright)
  switchClosed?: boolean; // for toggle switch
  mcuProgram?: string; // MCU firmware code or selection
  customResistanceValue?: number; // in ohms, for resistor_custom
  capacitorCapacitance?: number; // in uF, for capacitors
  capacitorMaxVoltage?: number; // in volts, for capacitors
  capacitorChargeVoltage?: number; // internal charge level
  capacitorHeat?: number; // accumulated thermal load for explosions
}

export interface WireInstance {
  id: string;
  startPadId: string;
  endPadId: string;
  color: string;
}

export interface PadState {
  id: string; // "pad_x_y"
  x: number;
  y: number;
  solderLevel: number; // 0 to 100
  heat: number; // 0 to 100 for interactive heating
  bridgedTo: string[]; // adjacent pads that have been merged by excess solder (>75%)
}

export interface WorkshopItem {
  id: string;
  title: string;
  description: string;
  creator: string;
  componentsCount: number;
  likes: number;
  downloads: number;
  createdAt: string;
  data: {
    components: ComponentInstance[];
    wires: WireInstance[];
    pads: Record<string, PadState>;
  };
  difficulty: 'Débutant' | 'Intermédiaire' | 'Expert';
}

export type ActiveTool =
  | 'select'
  | 'wire'
  | 'solder_iron'
  | 'desolder_pump'
  | 'eraser'
  | ComponentType;

export interface SimulationState {
  nodeVoltages: Record<string, number>; // node identifier -> voltage
  componentCurrents: Record<string, number>; // componentId -> current in Amps
  isShortCircuit: boolean;
  activeMCUOutputs: Record<string, Record<string, boolean>>; // compId -> {D1: bool, D2: bool}
}
