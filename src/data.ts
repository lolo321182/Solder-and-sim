import { WorkshopItem, PadState, ComponentInstance, WireInstance } from './types';

// Let's configure a standard 12x10 grid size for our Board
export const GRID_COLS = 12;
export const GRID_ROWS = 10;

// Utility to generate empty pads
export function generateEmptyPads(): Record<string, PadState> {
  const pads: Record<string, PadState> = {};
  for (let y = 0; y < GRID_ROWS; y++) {
    for (let x = 0; x < GRID_COLS; x++) {
      const id = `pad_${x}_y${y}`;
      pads[id] = {
        id,
        x,
        y,
        solderLevel: 0,
        heat: 0,
        bridgedTo: [],
      };
    }
  }
  return pads;
}

// Pre-configured projects for the Workshop in French
export const PREBAKED_WORKSHOP_ITEMS: WorkshopItem[] = [
  {
    id: 'led_protege_blink',
    title: 'Clignoteur de poche intelligent',
    description: 'Un montage classique pour apprendre à programmer et à souder. Le microcontrôleur fait clignoter une LED rouge de manière autonome. ATTENTION : La LED est connectée en série avec une résistance de 220Ω pour éviter qu\'elle ne brûle !',
    creator: 'ElectronLibre_99',
    componentsCount: 3,
    likes: 142,
    downloads: 389,
    createdAt: '2026-06-15T10:00:00Z',
    difficulty: 'Débutant',
    data: {
      components: [
        {
          id: 'bat_1',
          type: 'battery',
          name: 'Pile 9V',
          x: 1,
          y: 2,
          rotation: 0,
          pins: [
            { name: '+', padId: 'pad_1_y2', gridX: 1, gridY: 2 },
            { name: '-', padId: 'pad_3_y2', gridX: 3, gridY: 2 },
          ],
        },
        {
          id: 'mcu_1',
          type: 'microcontroller',
          name: 'Microcontrôleur',
          x: 5,
          y: 2,
          rotation: 0,
          pins: [
            { name: 'VCC (5V)', padId: 'pad_5_y2', gridX: 5, gridY: 2 },
            { name: 'GND', padId: 'pad_8_y2', gridX: 8, gridY: 2 },
            { name: 'D1 (Out)', padId: 'pad_6_y3', gridX: 6, gridY: 3 },
            { name: 'D2 (Out)', padId: 'pad_7_y3', gridX: 7, gridY: 3 },
          ],
          mcuProgram: 'blink',
        },
        {
          id: 'res_1',
          type: 'resistor_220',
          name: 'Résistance 220Ω',
          x: 6,
          y: 6,
          rotation: 0,
          pins: [
            { name: 'A', padId: 'pad_6_y6', gridX: 6, gridY: 6 },
            { name: 'B', padId: 'pad_8_y6', gridX: 8, gridY: 6 },
          ],
        },
        {
          id: 'led_1',
          type: 'led',
          name: 'LED Rouge',
          x: 8,
          y: 4,
          rotation: 0,
          pins: [
            { name: 'Anode (+)', padId: 'pad_8_y4', gridX: 8, gridY: 4 },
            { name: 'Cathode (-)', padId: 'pad_9_y4', gridX: 9, gridY: 4 },
          ],
        },
      ],
      wires: [
        // Power the MCU from the battery
        { id: 'w_1', startPadId: 'pad_1_y2', endPadId: 'pad_5_y2', color: '#ef4444' }, // Bat+ to MCU VCC
        { id: 'w_2', startPadId: 'pad_3_y2', endPadId: 'pad_8_y2', color: '#1f2937' }, // Bat- to MCU GND
        // Connect pin D1 of MCU to resistor
        { id: 'w_3', startPadId: 'pad_6_y3', endPadId: 'pad_6_y6', color: '#eab308' },
        // Connect resistor B to LED anode
        { id: 'w_4', startPadId: 'pad_8_y6', endPadId: 'pad_8_y4', color: '#10b981' },
        // Connect LED cathode to MCU GND (to complete circuit)
        { id: 'w_5', startPadId: 'pad_9_y4', gridX: 9, gridY: 4, endPadId: 'pad_8_y2', color: '#1f2937' } as any,
      ],
      pads: (() => {
        const pads = generateEmptyPads();
        // Pre-solder all pads for this item to make it work instantly when downloaded
        const padsToSolder = [
          'pad_1_y2', 'pad_3_y2', // Battery
          'pad_5_y2', 'pad_8_y2', 'pad_6_y3', 'pad_7_y3', // MCU
          'pad_6_y6', 'pad_8_y6', // Resistor
          'pad_8_y4', 'pad_9_y4', // LED
        ];
        padsToSolder.forEach(id => {
          if (pads[id]) pads[id].solderLevel = 85; // Perfect solder joint
        });
        return pads;
      })(),
    },
  },
  {
    id: 'moteur_variateur',
    title: 'Variateur de ventilateur USB',
    description: 'Contrôlez la vitesse de rotation d\'un moteur de ventilateur en ajustant la résistance d\'un potentiomètre. Glissez le curseur du potentiomètre sur l\'écran pour voir le moteur tourner plus ou moins vite en temps réel !',
    creator: 'Dr_Volt',
    componentsCount: 3,
    likes: 95,
    downloads: 241,
    createdAt: '2026-06-20T14:30:00Z',
    difficulty: 'Débutant',
    data: {
      components: [
        {
          id: 'bat_1',
          type: 'battery',
          name: 'Pile 9V',
          x: 1,
          y: 2,
          rotation: 0,
          pins: [
            { name: '+', padId: 'pad_1_y2', gridX: 1, gridY: 2 },
            { name: '-', padId: 'pad_3_y2', gridX: 3, gridY: 2 },
          ],
        },
        {
          id: 'pot_1',
          type: 'potentiometer',
          name: 'Potentiomètre',
          x: 5,
          y: 4,
          rotation: 0,
          pins: [
            { name: 'A', padId: 'pad_5_y4', gridX: 5, gridY: 4 },
            { name: 'Curseur', padId: 'pad_6_y5', gridX: 6, gridY: 5 },
            { name: 'B', padId: 'pad_7_y4', gridX: 7, gridY: 4 },
          ],
          potentiometerValue: 0.5,
        },
        {
          id: 'mot_1',
          type: 'motor',
          name: 'Moteur DC',
          x: 9,
          y: 4,
          rotation: 0,
          pins: [
            { name: '+', padId: 'pad_9_y4', gridX: 9, gridY: 4 },
            { name: '-', padId: 'pad_10_y5', gridX: 10, gridY: 5 },
          ],
        },
      ],
      wires: [
        // Battery + to Potentiometer A
        { id: 'w_1', startPadId: 'pad_1_y2', endPadId: 'pad_5_y4', color: '#ef4444' },
        // Potentiometer Curseur to Motor +
        { id: 'w_2', startPadId: 'pad_6_y5', endPadId: 'pad_9_y4', color: '#8b5cf6' },
        // Motor - to Battery -
        { id: 'w_3', startPadId: 'pad_10_y5', endPadId: 'pad_3_y2', color: '#1f2937' },
      ],
      pads: (() => {
        const pads = generateEmptyPads();
        const padsToSolder = [
          'pad_1_y2', 'pad_3_y2',
          'pad_5_y4', 'pad_6_y5', 'pad_7_y4',
          'pad_9_y4', 'pad_10_y5',
        ];
        padsToSolder.forEach(id => {
          if (pads[id]) pads[id].solderLevel = 90;
        });
        return pads;
      })(),
    },
  },
  {
    id: 'detecteur_lumineux',
    title: 'Alarme crépusculaire (Sifflet)',
    description: 'Une alarme analogique sensible à la lumière utilisant un capteur LDR. Plus vous éclairez la LDR sur l\'écran, plus la résistance baisse et plus le buzzer siffle fort ! Idéal pour les alarmes antivol de tiroir.',
    creator: 'Marie_Curie_Amateur',
    componentsCount: 3,
    likes: 188,
    downloads: 512,
    createdAt: '2026-06-25T18:15:00Z',
    difficulty: 'Intermédiaire',
    data: {
      components: [
        {
          id: 'bat_1',
          type: 'battery',
          name: 'Pile 9V',
          x: 1,
          y: 1,
          rotation: 0,
          pins: [
            { name: '+', padId: 'pad_1_y1', gridX: 1, gridY: 1 },
            { name: '-', padId: 'pad_3_y1', gridX: 3, gridY: 1 },
          ],
        },
        {
          id: 'ldr_1',
          type: 'ldr',
          name: 'Photorésistance',
          x: 5,
          y: 3,
          rotation: 0,
          pins: [
            { name: 'A', padId: 'pad_5_y3', gridX: 5, gridY: 3 },
            { name: 'B', padId: 'pad_6_y3', gridX: 6, gridY: 3 },
          ],
          ldrLightLevel: 0.6,
        },
        {
          id: 'buzz_1',
          type: 'buzzer',
          name: 'Buzzer Actif',
          x: 9,
          y: 3,
          rotation: 0,
          pins: [
            { name: '+', padId: 'pad_9_y3', gridX: 9, gridY: 3 },
            { name: '-', padId: 'pad_10_y3', gridX: 10, gridY: 3 },
          ],
        },
      ],
      wires: [
        // Bat+ to LDR A
        { id: 'w_1', startPadId: 'pad_1_y1', endPadId: 'pad_5_y3', color: '#ef4444' },
        // LDR B to Buzzer +
        { id: 'w_2', startPadId: 'pad_6_y3', endPadId: 'pad_9_y3', color: '#06b6d4' },
        // Buzzer - to Bat-
        { id: 'w_3', startPadId: 'pad_10_y3', endPadId: 'pad_3_y1', color: '#1f2937' },
      ],
      pads: (() => {
        const pads = generateEmptyPads();
        const padsToSolder = [
          'pad_1_y1', 'pad_3_y1',
          'pad_5_y3', 'pad_6_y3',
          'pad_9_y3', 'pad_10_y3',
        ];
        padsToSolder.forEach(id => {
          if (pads[id]) pads[id].solderLevel = 88;
        });
        return pads;
      })(),
    },
  },
  {
    id: 'circuit_danger_led',
    title: 'Pourquoi la résistance est vitale ? (Démo)',
    description: 'Ce circuit d\'apprentissage démontre de manière spectaculaire pourquoi il faut TOUJOURS une résistance avec une LED. La LED est directement connectée à la pile 9V. Dès que vous branchez le circuit, la LED brûle et grille à cause du surcourant !',
    creator: 'SecuElec_Lab',
    componentsCount: 2,
    likes: 210,
    downloads: 720,
    createdAt: '2026-06-29T21:00:00Z',
    difficulty: 'Débutant',
    data: {
      components: [
        {
          id: 'bat_1',
          type: 'battery',
          name: 'Pile 9V',
          x: 1,
          y: 3,
          rotation: 0,
          pins: [
            { name: '+', padId: 'pad_1_y3', gridX: 1, gridY: 3 },
            { name: '-', padId: 'pad_3_y3', gridX: 3, gridY: 3 },
          ],
        },
        {
          id: 'led_danger',
          type: 'led',
          name: 'LED sans résistance',
          x: 7,
          y: 3,
          rotation: 0,
          pins: [
            { name: 'Anode (+)', padId: 'pad_7_y3', gridX: 7, gridY: 3 },
            { name: 'Cathode (-)', padId: 'pad_8_y3', gridX: 8, gridY: 3 },
          ],
          isBurnt: false,
        },
      ],
      wires: [
        // Directly hook LED anode to Battery +
        { id: 'w_1', startPadId: 'pad_1_y3', endPadId: 'pad_7_y3', color: '#ef4444' },
        // Directly hook LED cathode to Battery -
        { id: 'w_2', startPadId: 'pad_8_y3', endPadId: 'pad_3_y3', color: '#1f2937' },
      ],
      pads: (() => {
        const pads = generateEmptyPads();
        const padsToSolder = [
          'pad_1_y3', 'pad_3_y3',
          'pad_7_y3', 'pad_8_y3',
        ];
        padsToSolder.forEach(id => {
          if (pads[id]) pads[id].solderLevel = 95;
        });
        return pads;
      })(),
    },
  },
];
