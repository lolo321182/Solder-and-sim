import { ComponentInstance, WireInstance, PadState, SimulationState, COMPONENT_REGISTRY } from '../types';

class UnionFind {
  parent: Record<string, string> = {};

  find(id: string): string {
    if (!this.parent[id]) {
      this.parent[id] = id;
    }
    if (this.parent[id] !== id) {
      this.parent[id] = this.find(this.parent[id]);
    }
    return this.parent[id];
  }

  union(id1: string, id2: string) {
    const root1 = this.find(id1);
    const root2 = this.find(id2);
    if (root1 !== root2) {
      this.parent[root1] = root2;
    }
  }
}

interface ComponentConnection {
  componentId: string;
  pinIndex: number;
  pinName: string;
}

export function runSimulation(
  components: ComponentInstance[],
  wires: WireInstance[],
  pads: Record<string, PadState>,
  elapsedTimeMs: number
): SimulationState {
  const uf = new UnionFind();

  // 1. Group pads connected by wires
  for (const wire of wires) {
    uf.union(wire.startPadId, wire.endPadId);
  }

  // 2. Group pads connected by solder bridges
  // Two adjacent pads are bridged if one declares the other in bridgedTo
  for (const padId in pads) {
    const pad = pads[padId];
    if (pad.solderLevel >= 40) {
      for (const neighborId of pad.bridgedTo) {
        const neighbor = pads[neighborId];
        if (neighbor && neighbor.solderLevel >= 40) {
          uf.union(padId, neighborId);
        }
      }
    }
  }

  // 3. Find electrical nodes and map component pins to nodes
  const nodeToPins: Record<string, ComponentConnection[]> = {};
  const pinToNode: Record<string, string> = {}; // "compId_pinIdx" -> nodeRoot

  for (const comp of components) {
    comp.pins.forEach((pin, pinIdx) => {
      const pad = pads[pin.padId];
      // Connection ONLY happens if the pad is soldered (solderLevel >= 25)
      const isSoldered = pad && pad.solderLevel >= 25;
      
      const pinKey = `${comp.id}_${pinIdx}`;
      if (isSoldered) {
        const root = uf.find(pin.padId);
        pinToNode[pinKey] = root;
        if (!nodeToPins[root]) {
          nodeToPins[root] = [];
        }
        nodeToPins[root].push({
          componentId: comp.id,
          pinIndex: pinIdx,
          pinName: pin.name,
        });
      } else {
        // Unsoldered pin is isolated in its own tiny node
        const isolatedNode = `isolated_${pinKey}`;
        pinToNode[pinKey] = isolatedNode;
        nodeToPins[isolatedNode] = [{
          componentId: comp.id,
          pinIndex: pinIdx,
          pinName: pin.name,
        }];
      }
    });
  }

  // 4. Handle Microcontroller (MCU) programming and pins state
  // MCU requires VCC (pin 0) and GND (pin 1) to be powered.
  // Outputs are D1 (pin 2) and D2 (pin 3).
  const mcuStates: Record<string, { d1: boolean; d2: boolean; isPowered: boolean }> = {};
  
  for (const comp of components) {
    if (comp.type === 'microcontroller') {
      const vccNode = pinToNode[`${comp.id}_0`]; // pin 0: VCC
      const gndNode = pinToNode[`${comp.id}_1`]; // pin 1: GND

      mcuStates[comp.id] = { d1: false, d2: false, isPowered: false };

      // We'll estimate if powered during voltage evaluation or just check if they are soldered.
      // Better yet, we will solve voltages first, check VCC voltage, and set outputs.
      // But because outputs define the node voltages, let's do a simple code evaluation.
      // We run the code based on the elapsedTime to toggle pins.
      const program = comp.mcuProgram || 'blink';
      let d1 = false;
      let d2 = false;

      if (program === 'blink') {
        const period = 1000; // 1s cycle
        const phase = (elapsedTimeMs % period) < (period / 2);
        d1 = phase;
        d2 = !phase;
      } else if (program === 'chenillard') {
        // Controlled by potentiometers in the circuit if available, or just speed sequence
        // Let's look for a potentiometer in the component list to control speed
        const pot = components.find(c => c.type === 'potentiometer');
        const speedMultiplier = pot ? (0.1 + pot.potentiometerValue! * 0.9) : 0.5;
        const period = Math.max(100, 1500 * (1 - speedMultiplier));
        const step = Math.floor((elapsedTimeMs / period) % 3);
        d1 = step === 0;
        d2 = step === 1;
      } else if (program === 'night_light') {
        // Controlled by light level on LDR
        const ldr = components.find(c => c.type === 'ldr');
        const light = ldr ? ldr.ldrLightLevel ?? 0.5 : 0.5;
        d1 = light < 0.4; // dark triggers night light
        d2 = false;
      } else if (program === 'custom') {
        // Simple custom rule parser
        // e.g. "D1=HIGH; D2=LOW;" or toggle every 200ms
        const period = 400;
        const phase = (elapsedTimeMs % period) < (period / 2);
        d1 = phase;
        d2 = false;
      }

      mcuStates[comp.id] = { d1, d2, isPowered: false };
    }
  }

  // 5. Electrical Solver Setup (Gauss-Seidel relaxation)
  // We identify Ground (GND) nodes. GND is the node connected to the negative terminal of any battery,
  // or the GND terminal of the MCU (pin 1).
  const gndNodes = new Set<string>();
  const batteryPosNodes: Record<string, { voltage: number; root: string }> = {};

  for (const comp of components) {
    if (comp.type === 'battery' && !comp.isBurnt) {
      const posNode = pinToNode[`${comp.id}_0`];
      const negNode = pinToNode[`${comp.id}_1`];
      if (negNode) gndNodes.add(negNode);
      if (posNode) {
        batteryPosNodes[comp.id] = { voltage: 9.0, root: posNode };
      }
    }
  }

  // Set default GND node if none exists to avoid floating simulation
  if (gndNodes.size === 0) {
    // If no battery neg is connected, look for any unsoldered or loose ground, or just select any node connected to pin 1 of MCU
    for (const comp of components) {
      if (comp.type === 'microcontroller') {
        const mcuGnd = pinToNode[`${comp.id}_1`];
        if (mcuGnd) gndNodes.add(mcuGnd);
      }
    }
  }

  // If we still have no GND node, make a fallback
  const allNodes = Array.from(new Set(Object.values(pinToNode)));
  if (gndNodes.size === 0 && allNodes.length > 0) {
    gndNodes.add(allNodes[0]);
  }

  // Nodes with fixed voltage
  const fixedVoltages: Record<string, number> = {};
  gndNodes.forEach(node => {
    fixedVoltages[node] = 0.0;
  });

  // Battery Positive terminals set fixed voltages if they don't short circuit
  Object.values(batteryPosNodes).forEach(bat => {
    // Only fix voltage if it is not a direct Ground node (which would be a direct short)
    if (!gndNodes.has(bat.root)) {
      fixedVoltages[bat.root] = bat.voltage;
    }
  });

  // Let's create an adjacency list of connections.
  // Connections are represented as resistors between nodes.
  interface ConductanceEdge {
    target: string;
    conductance: number; // 1 / Resistance
    isDiode?: boolean;
    componentId: string;
  }

  const adj: Record<string, ConductanceEdge[]> = {};
  const addEdge = (u: string, v: string, r: number, compId: string, isDiode = false) => {
    if (u === v) return;
    const g = 1.0 / Math.max(0.1, r);
    if (!adj[u]) adj[u] = [];
    if (!adj[v]) adj[v] = [];
    adj[u].push({ target: v, conductance: g, isDiode, componentId: compId });
    // Diodes are directional, we handle them in relaxation. But for simplicity, we add bidirectionally
    // and adjust equivalent resistance.
    adj[v].push({ target: u, conductance: g, isDiode, componentId: compId });
  };

  // Populate resistances for each component
  for (const comp of components) {
    if (comp.isBurnt) continue;

    const u = pinToNode[`${comp.id}_0`];
    const v = pinToNode[`${comp.id}_1`];

    switch (comp.type) {
      case 'resistor_220':
        if (u && v) addEdge(u, v, 220, comp.id);
        break;
      case 'resistor_1k':
        if (u && v) addEdge(u, v, 1000, comp.id);
        break;
      case 'resistor_10k':
        if (u && v) addEdge(u, v, 10000, comp.id);
        break;
      case 'resistor_custom':
        if (u && v) addEdge(u, v, comp.customResistanceValue ?? 1000, comp.id);
        break;
      case 'led':
        // LED connects anode (0) to cathode (1)
        if (u && v) addEdge(u, v, 1000000, comp.id, true); // initially high resistance, diode handled dynamically
        break;
      case 'diode':
        // Diode connects Anode (0) to Cathode (1)
        if (u && v) addEdge(u, v, 1000000, comp.id, true); // initially high resistance, diode handled dynamically
        break;
      case 'capacitor_electrolytic':
      case 'capacitor_ceramic': {
        if (u && v) {
          const q = comp.capacitorChargeVoltage ?? 0;
          const req = q > 0.15 ? 1e6 : 50; // uncharged = low resistance path, charged = high resistance blocks DC
          addEdge(u, v, req, comp.id);
        }
        break;
      }
      case 'transistor_npn': {
        const cNode = pinToNode[`${comp.id}_0`]; // Collector (Pin 0)
        const bNode = pinToNode[`${comp.id}_1`]; // Base (Pin 1)
        const eNode = pinToNode[`${comp.id}_2`]; // Emitter (Pin 2)
        if (cNode && eNode) addEdge(cNode, eNode, 10000000, comp.id); // Collector-Emitter pathway
        if (bNode && eNode) addEdge(bNode, eNode, 10000000, comp.id); // Base-Emitter pathway
        break;
      }
      case 'switch':
        if (u && v) {
          const r = comp.switchClosed ? 0.1 : 1e12; // closed vs open
          addEdge(u, v, r, comp.id);
        }
        break;
      case 'potentiometer': {
        // Pins: 0 (A), 1 (Curseur), 2 (B)
        const w = pinToNode[`${comp.id}_1`];
        const val = comp.potentiometerValue ?? 0.5;
        if (u && w) addEdge(u, w, Math.max(1, 10000 * val), comp.id);
        if (w && v) addEdge(w, v, Math.max(1, 10000 * (1 - val)), comp.id);
        break;
      }
      case 'ldr': {
        if (u && v) {
          const l = comp.ldrLightLevel ?? 0.5;
          const r = 200 + 100000 * Math.pow(1 - l, 2);
          addEdge(u, v, r, comp.id);
        }
        break;
      }
      case 'buzzer':
        if (u && v) addEdge(u, v, 150, comp.id); // Buzzer load 150 ohms
        break;
      case 'motor':
        if (u && v) addEdge(u, v, 80, comp.id); // Motor load 80 ohms
        break;
      case 'microcontroller':
        // MCU acts as a load between VCC (0) and GND (1)
        if (u && v) addEdge(u, v, 500, comp.id); // 500 ohms operating load
        break;
    }
  }

  // 6. Relaxation Solver loop
  const nodeVoltages: Record<string, number> = {};
  // Initial values
  allNodes.forEach(node => {
    nodeVoltages[node] = fixedVoltages[node] !== undefined ? fixedVoltages[node] : 0.0;
  });

  const ITERATIONS = 80;
  let isShortCircuit = false;

  for (let iter = 0; iter < ITERATIONS; iter++) {
    // Dynamic component updating (diode behavior)
    for (const comp of components) {
      if (comp.type === 'led' && !comp.isBurnt) {
        const anode = pinToNode[`${comp.id}_0`];
        const cathode = pinToNode[`${comp.id}_1`];
        if (anode && cathode) {
          const vAnode = nodeVoltages[anode] || 0;
          const vCathode = nodeVoltages[cathode] || 0;
          const vDiff = vAnode - vCathode;

          // LED forward voltage drop curve approximation
          let equivalentR = 1e8; // block state
          if (vDiff > 1.8) {
            // Above forward voltage of ~1.8V, the LED conducts heavily
            equivalentR = Math.max(15, 1000 / Math.pow(vDiff - 1.7, 3));
          }
          
          // Update equivalent resistor conductance in the solver list
          const anodeEdges = adj[anode] || [];
          const cathodeEdges = adj[cathode] || [];

          const aEdge = anodeEdges.find(e => e.componentId === comp.id);
          if (aEdge) aEdge.conductance = 1.0 / equivalentR;

          const cEdge = cathodeEdges.find(e => e.componentId === comp.id);
          if (cEdge) cEdge.conductance = 1.0 / equivalentR;
        }
      }

      if (comp.type === 'diode' && !comp.isBurnt) {
        const anode = pinToNode[`${comp.id}_0`];
        const cathode = pinToNode[`${comp.id}_1`];
        if (anode && cathode) {
          const vAnode = nodeVoltages[anode] || 0;
          const vCathode = nodeVoltages[cathode] || 0;
          const vDiff = vAnode - vCathode;

          let equivalentR = 1e9; // blocking
          if (vDiff > 0.7) {
            equivalentR = Math.max(1.5, 100 / Math.pow(vDiff - 0.6, 2));
          }

          const anodeEdges = adj[anode] || [];
          const cathodeEdges = adj[cathode] || [];

          const aEdge = anodeEdges.find(e => e.componentId === comp.id);
          if (aEdge) aEdge.conductance = 1.0 / equivalentR;

          const cEdge = cathodeEdges.find(e => e.componentId === comp.id);
          if (cEdge) cEdge.conductance = 1.0 / equivalentR;
        }
      }

      if (comp.type === 'transistor_npn' && !comp.isBurnt) {
        const cNode = pinToNode[`${comp.id}_0`];
        const bNode = pinToNode[`${comp.id}_1`];
        const eNode = pinToNode[`${comp.id}_2`];
        if (cNode && bNode && eNode) {
          const vC = nodeVoltages[cNode] || 0;
          const vB = nodeVoltages[bNode] || 0;
          const vE = nodeVoltages[eNode] || 0;

          const vBE = vB - vE;
          let rBE = 1e8; // base emitter resistance
          if (vBE > 0.6) {
            rBE = Math.max(10, 500 / Math.pow(vBE - 0.5, 2));
          }

          // C-E path resistance drops when base emitter is forward biased
          let rCE = 1e9;
          if (vBE > 0.6) {
            rCE = Math.max(1.8, 4000 / Math.pow((vBE - 0.55) * 12, 2));
          }

          const cEdges = adj[cNode] || [];
          const bEdges = adj[bNode] || [];
          const eEdges = adj[eNode] || [];

          // Update Collector-Emitter conductance
          const ceEdge = cEdges.find(e => e.componentId === comp.id && e.target === eNode);
          if (ceEdge) ceEdge.conductance = 1.0 / rCE;
          const ecEdge = eEdges.find(e => e.componentId === comp.id && e.target === cNode);
          if (ecEdge) ecEdge.conductance = 1.0 / rCE;

          // Update Base-Emitter conductance
          const beEdge = bEdges.find(e => e.componentId === comp.id && e.target === eNode);
          if (beEdge) beEdge.conductance = 1.0 / rBE;
          const ebEdge = eEdges.find(e => e.componentId === comp.id && e.target === bNode);
          if (ebEdge) ebEdge.conductance = 1.0 / rBE;
        }
      }
    }

    // Now check if MCU is powered to set D1 & D2 voltages as fixed
    for (const comp of components) {
      if (comp.type === 'microcontroller') {
        const vcc = pinToNode[`${comp.id}_0`];
        const gnd = pinToNode[`${comp.id}_1`];
        const vVcc = nodeVoltages[vcc] || 0;
        const vGnd = nodeVoltages[gnd] || 0;

        const isPowered = (vVcc - vGnd) >= 4.0;
        const state = mcuStates[comp.id];
        if (state) state.isPowered = isPowered;

        if (isPowered && state) {
          const d1Node = pinToNode[`${comp.id}_2`];
          const d2Node = pinToNode[`${comp.id}_3`];

          if (d1Node) fixedVoltages[d1Node] = state.d1 ? 5.0 : 0.0;
          if (d2Node) fixedVoltages[d2Node] = state.d2 ? 5.0 : 0.0;
        } else {
          // Unpowered MCU pins don't supply voltage
          const d1Node = pinToNode[`${comp.id}_2`];
          const d2Node = pinToNode[`${comp.id}_3`];
          if (d1Node) delete fixedVoltages[d1Node];
          if (d2Node) delete fixedVoltages[d2Node];
        }
      }
    }

    // Gauss-Seidel step
    for (const node of allNodes) {
      if (fixedVoltages[node] !== undefined) {
        nodeVoltages[node] = fixedVoltages[node];
        continue;
      }

      const edges = adj[node] || [];
      if (edges.length === 0) continue;

      let sumConductance = 0;
      let sumVoltageConductance = 0;

      for (const edge of edges) {
        sumConductance += edge.conductance;
        sumVoltageConductance += (nodeVoltages[edge.target] || 0) * edge.conductance;
      }

      if (sumConductance > 0) {
        nodeVoltages[node] = sumVoltageConductance / sumConductance;
      }
    }
  }

  // 7. Calculate currents and states
  const componentCurrents: Record<string, number> = {};
  const activeMCUOutputs: Record<string, Record<string, boolean>> = {};

  for (const comp of components) {
    if (comp.isBurnt) {
      componentCurrents[comp.id] = 0;
      continue;
    }

    const u = pinToNode[`${comp.id}_0`];
    const v = pinToNode[`${comp.id}_1`];
    const vU = nodeVoltages[u] || 0;
    const vV = nodeVoltages[v] || 0;
    const vDiff = Math.abs(vU - vV);

    let current = 0;

    switch (comp.type) {
      case 'resistor_220':
        current = vDiff / 220;
        break;
      case 'resistor_1k':
        current = vDiff / 1000;
        break;
      case 'resistor_10k':
        current = vDiff / 10000;
        break;
      case 'led': {
        const ledAnode = pinToNode[`${comp.id}_0`];
        const ledCathode = pinToNode[`${comp.id}_1`];
        const vA = nodeVoltages[ledAnode] || 0;
        const vC = nodeVoltages[ledCathode] || 0;
        if (vA > vC + 1.8) {
          // Simple estimate
          current = (vA - vC - 1.8) / 30;
        } else {
          current = 0;
        }
        
        // Burnt validation
        if (current > 0.038) { // 38mA is limits
          comp.isBurnt = true;
          current = 0;
        }
        break;
      }
      case 'switch':
        current = comp.switchClosed ? vDiff / 0.1 : 0;
        break;
      case 'potentiometer': {
        const w = pinToNode[`${comp.id}_1`];
        const vW = nodeVoltages[w] || 0;
        const val = comp.potentiometerValue ?? 0.5;
        const r1 = Math.max(1, 10000 * val);
        const r2 = Math.max(1, 10000 * (1 - val));
        current = Math.abs(vU - vW) / r1 + Math.abs(vW - vV) / r2;
        break;
      }
      case 'ldr': {
        const l = comp.ldrLightLevel ?? 0.5;
        const r = 200 + 100000 * Math.pow(1 - l, 2);
        current = vDiff / r;
        break;
      }
      case 'buzzer':
        current = vDiff / 150;
        break;
      case 'motor':
        current = vDiff / 80;
        break;
      case 'microcontroller':
        current = vDiff / 500;
        // Collect outputs mapping
        const state = mcuStates[comp.id];
        activeMCUOutputs[comp.id] = {
          D1: state ? state.d1 && state.isPowered : false,
          D2: state ? state.d2 && state.isPowered : false,
        };
        break;
      case 'resistor_custom':
        current = vDiff / (comp.customResistanceValue ?? 1000);
        break;
      case 'diode': {
        const anode = pinToNode[`${comp.id}_0`];
        const cathode = pinToNode[`${comp.id}_1`];
        const vA = nodeVoltages[anode] || 0;
        const vC = nodeVoltages[cathode] || 0;
        if (vA > vC + 0.7) {
          current = (vA - vC - 0.7) / 10; // low internal resistance when conducting
        } else if (vC > vA + 50) {
          // Zener/avalanche breakdown under intense reverse bias!
          comp.isBurnt = true;
          current = 0;
        } else {
          current = 0;
        }

        // Silicon diode current limit burnout
        if (current > 1.2) { // 1.2A is high, 1N4007 limit
          comp.isBurnt = true;
          current = 0;
        }
        break;
      }
      case 'transistor_npn': {
        const cNode = pinToNode[`${comp.id}_0`];
        const bNode = pinToNode[`${comp.id}_1`];
        const eNode = pinToNode[`${comp.id}_2`];
        const vC = nodeVoltages[cNode] || 0;
        const vB = nodeVoltages[bNode] || 0;
        const vE = nodeVoltages[eNode] || 0;

        const vBE = vB - vE;
        const vCE = vC - vE;

        // Base current
        const ib = vBE > 0.6 ? (vBE - 0.6) / 500 : 0;
        // Collector current (beta approx 100)
        let ic = 0;
        if (vCE > 0.1 && vBE > 0.6) {
          ic = vCE / Math.max(1.8, 4000 / Math.pow((vBE - 0.55) * 12, 2));
        }

        current = ib + ic;

        // Burn out transistor if overloaded (> 800mW or > 500mA current)
        if (ic > 0.6 || (ic * vCE) > 0.8) {
          comp.isBurnt = true;
          current = 0;
        }
        break;
      }
      case 'capacitor_electrolytic': {
        const vccPin = pinToNode[`${comp.id}_0`];
        const gndPin = pinToNode[`${comp.id}_1`];
        const vPlus = nodeVoltages[vccPin] || 0;
        const vMinus = nodeVoltages[gndPin] || 0;

        const vDiffElectrolytic = vPlus - vMinus; // positive terminal - negative terminal
        const capValue = comp.capacitorCapacitance ?? 100;
        const vMax = comp.capacitorMaxVoltage ?? 6.3;

        // Charging/discharging logic
        if (vDiffElectrolytic >= -0.25) {
          // Normal charging with proper polarity
          const q = comp.capacitorChargeVoltage ?? 0;
          const rate = 0.05 / (capValue / 100); 
          const target = Math.max(0, vDiffElectrolytic);
          comp.capacitorChargeVoltage = q + (target - q) * rate;

          // Charging current
          current = Math.abs(target - q) / 50;
        } else {
          // REVERSE POLARITY HEATING!
          const reverseV = Math.abs(vDiffElectrolytic);
          comp.capacitorHeat = (comp.capacitorHeat || 0) + reverseV * 1.5;
          comp.capacitorChargeVoltage = Math.max(0, (comp.capacitorChargeVoltage ?? 0) - 0.5);
          current = reverseV / 10; // heavy leakage current
        }

        // Over-voltage stress heating
        if (vDiffElectrolytic > vMax) {
          comp.capacitorHeat = (comp.capacitorHeat || 0) + (vDiffElectrolytic - vMax) * 1.2;
        } else {
          comp.capacitorHeat = Math.max(0, (comp.capacitorHeat || 0) - 0.08);
        }

        // EXPLOSION THRESHOLD CHECK!
        if ((comp.capacitorHeat || 0) > 12.0) {
          comp.isBurnt = true;
          comp.capacitorChargeVoltage = 0;
          current = 0;
        }
        break;
      }
      case 'capacitor_ceramic': {
        const q = comp.capacitorChargeVoltage ?? 0;
        const rate = 0.08 / ((comp.capacitorCapacitance ?? 1) / 1); 
        comp.capacitorChargeVoltage = q + (vDiff - q) * rate;

        current = Math.abs(vDiff - q) / 50;

        // Ceramics are non-polarized but can fail if voltage exceeds rated max (e.g., 50V)
        const vMax = comp.capacitorMaxVoltage ?? 50;
        if (vDiff > vMax) {
          comp.capacitorHeat = (comp.capacitorHeat || 0) + (vDiff - vMax) * 1.8;
        } else {
          comp.capacitorHeat = Math.max(0, (comp.capacitorHeat || 0) - 0.15);
        }

        if ((comp.capacitorHeat || 0) > 12.0) {
          comp.isBurnt = true;
          comp.capacitorChargeVoltage = 0;
          current = 0;
        }
        break;
      }
      case 'battery': {
        // Battery current is total load current. Let's estimate it by adding currents of outgoing pins
        current = 0;
        break;
      }
    }

    componentCurrents[comp.id] = current;
  }

  // Double check Battery currents as sum of connected loads to detect short circuit
  for (const comp of components) {
    if (comp.type === 'battery') {
      const posNode = pinToNode[`${comp.id}_0`];
      const negNode = pinToNode[`${comp.id}_1`];
      if (posNode && negNode) {
        const rootPos = uf.find(posNode);
        const rootNeg = uf.find(negNode);
        if (rootPos === rootNeg && pads[comp.pins[0].padId]?.solderLevel >= 25 && pads[comp.pins[1].padId]?.solderLevel >= 25) {
          isShortCircuit = true;
        }
      }
    }
  }

  return {
    nodeVoltages,
    componentCurrents,
    isShortCircuit,
    activeMCUOutputs,
  };
}
