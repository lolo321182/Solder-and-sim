import React, { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  Sparkles,
  Layers,
  Wrench,
  Activity,
  Trash2,
  Share2,
  FolderOpen,
  Volume2,
  VolumeX,
  Play,
  Moon,
  Sun,
  Info,
  Bot,
  Brain
} from 'lucide-react';
import {
  ComponentInstance,
  WireInstance,
  PadState,
  ActiveTool,
  WorkshopItem,
  SimulationState
} from './types';
import {
  generateEmptyPads,
  PREBAKED_WORKSHOP_ITEMS,
  GRID_COLS,
  GRID_ROWS
} from './data';
import { runSimulation } from './utils/simulation';

import ComponentPalette from './components/ComponentPalette';
import CircuitEditor from './components/CircuitEditor';
import SolderCanvas from './components/SolderCanvas';
import Oscilloscope from './components/Oscilloscope';
import Workshop from './components/Workshop';
import AIAssistant from './components/AIAssistant';

export default function App() {
  // Navigation / Views
  const [activeView, setActiveView] = useState<'lab' | 'workshop'>('lab');
  const [boardSide, setBoardSide] = useState<'front' | 'back'>('front'); // front = components, back = soldering
  
  // Mobile layout tabs inside Lab View
  const [mobileLabTab, setMobileLabTab] = useState<'board' | 'palette' | 'scope' | 'ai'>('board');
  const [rightSidebarTab, setRightSidebarTab] = useState<'scope' | 'ai'>('scope');

  // Application State
  const [components, setComponents] = useState<ComponentInstance[]>([]);
  const [wires, setWires] = useState<WireInstance[]>([]);
  const [pads, setPads] = useState<Record<string, PadState>>(generateEmptyPads());
  const [activeTool, setActiveTool] = useState<ActiveTool>('select');
  const [selectedComponentId, setSelectedComponentId] = useState<string | null>(null);

  // Workshop state
  const [workshopItems, setWorkshopItems] = useState<WorkshopItem[]>([]);

  // Sound Controls
  const [isMuted, setIsMuted] = useState(false);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const buzzerOscRef = useRef<OscillatorNode | null>(null);
  const buzzerGainRef = useRef<GainNode | null>(null);

  // Simulation Clock variables
  const [elapsedTimeMs, setElapsedTimeMs] = useState(0);
  const [simState, setSimState] = useState<SimulationState>({
    nodeVoltages: {},
    componentCurrents: {},
    isShortCircuit: false,
    activeMCUOutputs: {},
  });

  // Load workshop items from localStorage on mount
  useEffect(() => {
    const saved = localStorage.getItem('soudure_workshop_items');
    if (saved) {
      try {
        setWorkshopItems(JSON.parse(saved));
      } catch (e) {
        setWorkshopItems(PREBAKED_WORKSHOP_ITEMS);
      }
    } else {
      setWorkshopItems(PREBAKED_WORKSHOP_ITEMS);
      localStorage.setItem('soudure_workshop_items', JSON.stringify(PREBAKED_WORKSHOP_ITEMS));
    }
  }, []);

  // Sync state to localstorage when workshop items are modified
  const saveWorkshopItems = (items: WorkshopItem[]) => {
    setWorkshopItems(items);
    localStorage.setItem('soudure_workshop_items', JSON.stringify(items));
  };

  // 15 FPS Simulation ticking loop
  useEffect(() => {
    const interval = setInterval(() => {
      setElapsedTimeMs(prev => prev + 66); // add 66ms (approx 15Hz)
    }, 66);
    return () => clearInterval(interval);
  }, []);

  // Recalculate simulation state when elapsed time, components, wires or pads update
  useEffect(() => {
    const result = runSimulation(components, wires, pads, elapsedTimeMs);
    setSimState(result);
  }, [elapsedTimeMs, components, wires, pads]);

  // Web Audio Synth management for powered Buzzers
  useEffect(() => {
    // Look for active buzzer components in circuit
    const activeBuzzers = components.filter(c => c.type === 'buzzer' && !c.isBurnt);
    let highestBuzzerVolt = 0;

    activeBuzzers.forEach(buzz => {
      // Get anode/cathode voltages
      const anodeV = simState.nodeVoltages[buzz.pins[0].padId] || 0;
      const cathodeV = simState.nodeVoltages[buzz.pins[1].padId] || 0;
      const diff = Math.abs(anodeV - cathodeV);
      if (diff > highestBuzzerVolt) {
        highestBuzzerVolt = diff;
      }
    });

    const isBuzzing = highestBuzzerVolt > 1.2 && !simState.isShortCircuit && !isMuted;

    if (isBuzzing) {
      try {
        // Lazily initialize audio context on first noise
        if (!audioCtxRef.current) {
          audioCtxRef.current = new (window.AudioContext || (window as any).webkitAudioContext)();
        }
        
        const ctx = audioCtxRef.current;
        if (ctx.state === 'suspended') {
          ctx.resume();
        }

        // Setup oscillator and gain nodes if they don't exist yet
        if (!buzzerOscRef.current) {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          
          osc.type = 'triangle'; // pleasant synth buzzer tone
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start();

          buzzerOscRef.current = osc;
          buzzerGainRef.current = gain;
        }

        // Adjust buzzer pitch & volume dynamically based on voltage difference!
        const freq = 350 + highestBuzzerVolt * 140; // Pitch increases with voltage!
        const vol = Math.min(0.2, (highestBuzzerVolt / 9.0) * 0.15); // Loudness increases with voltage!

        buzzerOscRef.current.frequency.setValueAtTime(freq, ctx.currentTime);
        buzzerGainRef.current.gain.setValueAtTime(vol, ctx.currentTime);

      } catch (e) {
        console.warn('Web Audio blocked or not supported yet');
      }
    } else {
      // Disconnect oscillator if not buzzing anymore
      if (buzzerOscRef.current && buzzerGainRef.current) {
        try {
          buzzerOscRef.current.stop();
        } catch (e) {}
        buzzerOscRef.current.disconnect();
        buzzerGainRef.current.disconnect();
        buzzerOscRef.current = null;
        buzzerGainRef.current = null;
      }
    }

    return () => {
      // Cleanup audio refs on unmount
    };
  }, [simState, components, isMuted]);

  // Clear workspace completely
  const handleClearBoard = () => {
    setComponents([]);
    setWires([]);
    setPads(generateEmptyPads());
    setSelectedComponentId(null);
  };

  // Workshop loading: import a published circuit mod
  const handleLoadWorkshopItem = (item: WorkshopItem) => {
    // Perform copy of nested objects to avoid references sharing
    const componentsCopy = JSON.parse(JSON.stringify(item.data.components));
    const wiresCopy = JSON.parse(JSON.stringify(item.data.wires));
    const padsCopy = JSON.parse(JSON.stringify(item.data.pads));

    setComponents(componentsCopy);
    setWires(wiresCopy);
    setPads(padsCopy);
    setSelectedComponentId(null);
    setActiveTool('select');
    setBoardSide('front');
    setActiveView('lab'); // switch back to Lab layout
    alert(`📥 Project "${item.title}" chargé avec succès dans votre laboratoire !`);
  };

  // Workshop publishing: upload current sandbox design
  const handlePublishWorkshopItem = (
    title: string,
    desc: string,
    creator: string,
    difficulty: 'Débutant' | 'Intermédiaire' | 'Expert'
  ) => {
    const newItem: WorkshopItem = {
      id: `user_mod_${Date.now()}`,
      title,
      description: desc,
      creator,
      componentsCount: components.length,
      likes: 1, // Author automatic like
      downloads: 0,
      createdAt: new Date().toISOString(),
      difficulty,
      data: {
        components,
        wires,
        pads,
      },
    };

    saveWorkshopItems([newItem, ...workshopItems]);
  };

  return (
    <div className="flex flex-col min-h-screen bg-slate-950 text-slate-100 font-sans antialiased overflow-hidden selection:bg-purple-600 selection:text-white" id="main-application-frame">
      
      {/* 1. PRIMARY SYSTEM HEADER */}
      <header className="flex-shrink-0 bg-slate-900 border-b border-slate-800 px-4 py-3 shadow-md flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          {/* Logo brand */}
          <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-purple-500 to-indigo-600 flex items-center justify-center shadow-lg shadow-purple-500/20">
            <Sparkles className="w-5 h-5 text-white animate-pulse" />
          </div>
          <div>
            <h1 className="text-base sm:text-lg font-extrabold font-sans tracking-tight text-white flex items-center gap-1.5">
              Soudure & Circuits Lab
              <span className="text-[9px] font-mono font-bold bg-slate-800 text-teal-400 px-2 py-0.5 rounded border border-teal-500/20">v1.1</span>
            </h1>
            <p className="text-[10px] sm:text-xs text-slate-400 font-medium">Création de circuits & simulation de soudure 100% libre</p>
          </div>
        </div>

        {/* Tab Switching controls */}
        <div className="flex items-center gap-2">
          {/* Audio toggle button */}
          <button
            onClick={() => setIsMuted(!isMuted)}
            className="p-2 bg-slate-800 hover:bg-slate-700/80 rounded-lg text-slate-300 border border-slate-700 transition-colors cursor-pointer"
            title={isMuted ? "Activer le son du buzzer" : "Couper le son"}
          >
            {isMuted ? <VolumeX className="w-4.5 h-4.5" /> : <Volume2 className="w-4.5 h-4.5 text-teal-400" />}
          </button>

          {/* Nav buttons */}
          <div className="bg-slate-950 p-1 rounded-xl border border-slate-800 flex gap-1">
            <button
              onClick={() => setActiveView('lab')}
              className={`text-xs font-bold py-1.5 px-3 sm:px-4 rounded-lg transition-all duration-150 flex items-center gap-1.5 cursor-pointer ${
                activeView === 'lab'
                  ? 'bg-purple-600 text-white shadow-md shadow-purple-600/20'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Wrench className="w-3.5 h-3.5" />
              Laboratoire
            </button>
            <button
              onClick={() => setActiveView('workshop')}
              className={`text-xs font-bold py-1.5 px-3 sm:px-4 rounded-lg transition-all duration-150 flex items-center gap-1.5 cursor-pointer ${
                activeView === 'workshop'
                  ? 'bg-purple-600 text-white shadow-md shadow-purple-600/20'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Share2 className="w-3.5 h-3.5" />
              Workshop (Mods)
            </button>
          </div>
        </div>
      </header>

      {/* 2. MAIN WORKSPACE */}
      <main className="flex-1 overflow-hidden relative flex flex-col">
        <AnimatePresence mode="wait">
          {activeView === 'workshop' ? (
            // WORKSHOP SCREEN
            <motion.div
              key="workshop-view"
              initial={{ opacity: 0, y: 15 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -15 }}
              transition={{ duration: 0.2 }}
              className="absolute inset-0 overflow-y-auto"
            >
              <Workshop
                workshopItems={workshopItems}
                onLoadItem={handleLoadWorkshopItem}
                onPublishItem={handlePublishWorkshopItem}
                activeLabState={{ components, wires, pads }}
              />
            </motion.div>
          ) : (
            // LABORATORY SCREEN
            <motion.div
              key="lab-view"
              initial={{ opacity: 0, y: 15 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -15 }}
              transition={{ duration: 0.2 }}
              className="absolute inset-0 flex flex-col md:grid md:grid-cols-[250px_1fr_280px] h-full"
            >
              {/* DESKTOP SIDE PANEL (LEFT): Component Inventory palette */}
              <div className="hidden md:block h-full border-r border-slate-800">
                <ComponentPalette
                  activeTool={activeTool}
                  onSelectTool={setActiveTool}
                  onClearBoard={handleClearBoard}
                  hasComponents={components.length > 0}
                />
              </div>

              {/* CENTER WORKSPACE SECTION */}
              <div className="flex-1 flex flex-col overflow-y-auto h-full bg-slate-950 p-4 relative" id="lab-workbench-canvas-frame">
                
                {/* Board face flipper selectors */}
                <div className="flex items-center justify-between mb-4 bg-slate-900/60 p-2 rounded-xl border border-slate-800/80 w-full max-w-[640px] mx-auto">
                  <div className="flex items-center gap-1.5">
                    <Layers className="w-4.5 h-4.5 text-purple-400" />
                    <span className="text-xs font-bold text-slate-300 font-mono">Face du Circuit :</span>
                  </div>
                  
                  <div className="bg-slate-950 p-0.5 rounded-lg border border-slate-800 flex gap-0.5">
                    <button
                      onClick={() => {
                        setBoardSide('front');
                        // Reset welding tools if flipping to front
                        if (activeTool === 'solder_iron' || activeTool === 'desolder_pump') {
                          setActiveTool('select');
                        }
                      }}
                      className={`text-[10.5px] font-bold py-1 px-3 rounded-md transition-all cursor-pointer ${
                        boardSide === 'front'
                          ? 'bg-teal-500 text-slate-950 shadow'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      CÔTÉ COMPOSANTS (Face Avant)
                    </button>
                    <button
                      onClick={() => {
                        setBoardSide('back');
                        // Select soldering iron by default when flipping to back
                        setActiveTool('solder_iron');
                      }}
                      className={`text-[10.5px] font-bold py-1 px-3 rounded-md transition-all cursor-pointer ${
                        boardSide === 'back'
                          ? 'bg-orange-500 text-slate-950 shadow'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      CÔTÉ SOUDURE (Face Arrière)
                    </button>
                  </div>
                </div>

                {/* MOBILE LAB SUBPANELS TOGGLE */}
                <div className="md:hidden flex bg-slate-900 border border-slate-800 p-1 rounded-xl gap-1 mb-3">
                  <button
                    onClick={() => setMobileLabTab('board')}
                    className={`flex-1 text-center py-1.5 text-xs font-bold rounded-lg transition-all ${
                      mobileLabTab === 'board' ? 'bg-purple-600 text-white' : 'text-slate-400'
                    }`}
                  >
                    1. Plan (Circuit)
                  </button>
                  <button
                    onClick={() => setMobileLabTab('palette')}
                    className={`flex-1 text-center py-1.5 text-xs font-bold rounded-lg transition-all ${
                      mobileLabTab === 'palette' ? 'bg-purple-600 text-white' : 'text-slate-400'
                    }`}
                  >
                    2. Outils
                  </button>
                  <button
                    onClick={() => setMobileLabTab('scope')}
                    className={`flex-1 text-center py-1.5 text-xs font-bold rounded-lg transition-all ${
                      mobileLabTab === 'scope' ? 'bg-purple-600 text-white' : 'text-slate-400'
                    }`}
                  >
                    3. Oscilloscope
                  </button>
                  <button
                    onClick={() => setMobileLabTab('ai')}
                    className={`flex-1 text-center py-1.5 text-xs font-bold rounded-lg transition-all ${
                      mobileLabTab === 'ai' ? 'bg-purple-600 text-white' : 'text-slate-400'
                    }`}
                  >
                    4. Assistant IA
                  </button>
                </div>

                {/* RESPONSIVE SUBPANEL CONTENT */}
                <div className="flex-1 flex flex-col justify-center items-center">
                  {/* Panel A: The Board view */}
                  <div className={`${mobileLabTab === 'board' ? 'block' : 'hidden'} md:block w-full`}>
                    <CircuitEditor
                      components={components}
                      wires={wires}
                      pads={pads}
                      onUpdateComponents={setComponents}
                      onUpdateWires={setWires}
                      onChangePads={setPads}
                      activeTool={activeTool}
                      selectedComponentId={selectedComponentId}
                      onSelectComponent={setSelectedComponentId}
                      simulationVoltages={simState.nodeVoltages}
                      componentCurrents={simState.componentCurrents}
                      activeMCUOutputs={simState.activeMCUOutputs}
                      isShortCircuit={simState.isShortCircuit}
                      boardSide={boardSide}
                      onSelectTool={setActiveTool}
                      onClearBoard={handleClearBoard}
                    />
                  </div>

                  {/* Panel B: Mobile Palette View */}
                  <div className={`${mobileLabTab === 'palette' ? 'block' : 'hidden'} md:hidden w-full h-[520px] bg-slate-900 rounded-xl overflow-hidden`}>
                    <ComponentPalette
                      activeTool={activeTool}
                      onSelectTool={(tool) => {
                        setActiveTool(tool);
                        setMobileLabTab('board'); // auto switch back to board when tool chosen
                      }}
                      onClearBoard={handleClearBoard}
                      hasComponents={components.length > 0}
                    />
                  </div>

                  {/* Panel C: Mobile Oscilloscope View */}
                  <div className={`${mobileLabTab === 'scope' ? 'block' : 'hidden'} md:hidden w-full`}>
                    <Oscilloscope
                      nodeVoltages={simState.nodeVoltages}
                      componentCurrents={simState.componentCurrents}
                      isShortCircuit={simState.isShortCircuit}
                      componentsCount={components.length}
                    />
                  </div>

                  {/* Panel D: Mobile AI View */}
                  <div className={`${mobileLabTab === 'ai' ? 'block' : 'hidden'} md:hidden w-full h-[520px] bg-slate-900 rounded-xl overflow-hidden`}>
                    <AIAssistant
                      components={components}
                      wires={wires}
                      pads={pads}
                      simulation={simState}
                    />
                  </div>
                </div>

                {/* Educational Info notice (Fixed bottom) */}
                <div className="w-full max-w-[640px] mx-auto mt-4 p-3 bg-slate-900/40 rounded-xl border border-slate-800/80 text-[11px] leading-relaxed text-slate-400 flex gap-2.5">
                  <Info className="w-4 h-4 text-purple-400 flex-shrink-0 mt-0.5" />
                  <div>
                    <p className="font-semibold text-slate-300">Règle de soudure en laboratoire :</p>
                    <p>Pour faire fonctionner le circuit, posez des composants sur le <strong>Côté Composants</strong>, puis basculez sur le <strong>Côté Soudure</strong> pour souder leurs broches. Un composant non soudé (pastille verte/noire) n'établit pas de contact électrique !</p>
                  </div>
                </div>
              </div>

              {/* DESKTOP SIDE PANEL (RIGHT): Oscilloscope monitor & metrics OR AI assistant */}
              <div className="hidden md:flex md:flex-col h-full border-l border-slate-800 p-4 overflow-y-auto">
                <div className="flex bg-slate-950 p-1 rounded-xl border border-slate-800/80 mb-4 gap-1 flex-shrink-0">
                  <button
                    onClick={() => setRightSidebarTab('scope')}
                    className={`flex-1 text-center py-1.5 text-xs font-bold rounded-lg transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                      rightSidebarTab === 'scope' 
                        ? 'bg-purple-600 text-white shadow shadow-purple-600/10' 
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <Activity className="w-3.5 h-3.5" />
                    Télémesure
                  </button>
                  <button
                    onClick={() => setRightSidebarTab('ai')}
                    className={`flex-1 text-center py-1.5 text-xs font-bold rounded-lg transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                      rightSidebarTab === 'ai' 
                        ? 'bg-purple-600 text-white shadow shadow-purple-600/10' 
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <Bot className="w-3.5 h-3.5" />
                    Assistant IA
                  </button>
                </div>

                <div className="flex-1 overflow-y-auto min-h-0">
                  {rightSidebarTab === 'scope' ? (
                    <Oscilloscope
                      nodeVoltages={simState.nodeVoltages}
                      componentCurrents={simState.componentCurrents}
                      isShortCircuit={simState.isShortCircuit}
                      componentsCount={components.length}
                    />
                  ) : (
                    <AIAssistant
                      components={components}
                      wires={wires}
                      pads={pads}
                      simulation={simState}
                    />
                  )}
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </main>
    </div>
  );
}
