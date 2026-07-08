import React from 'react';
import { MousePointer, Cable, Flame, Eraser, CircleHelp, Package, Cpu } from 'lucide-react';
import { ActiveTool, COMPONENT_REGISTRY, ComponentType } from '../types';

interface ComponentPaletteProps {
  activeTool: ActiveTool;
  onSelectTool: (tool: ActiveTool) => void;
  onClearBoard: () => void;
  hasComponents: boolean;
}

export default function ComponentPalette({
  activeTool,
  onSelectTool,
  onClearBoard,
  hasComponents,
}: ComponentPaletteProps) {
  
  const handleClearClick = () => {
    if (confirm('Voulez-vous vraiment vider tout le plan de travail actuel ?')) {
      onClearBoard();
    }
  };

  return (
    <div className="w-full flex flex-col bg-slate-900 border-r border-slate-700/80 h-full p-4 select-none text-slate-100" id="component-palette-sidebar">
      
      {/* SECTION 1: SYSTEM TOOLS */}
      <div className="mb-5">
        <h3 className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-2.5 flex items-center gap-1.5 font-mono">
          <MousePointer className="w-3.5 h-3.5 text-teal-400" />
          Outils d'Édition
        </h3>
        <div className="grid grid-cols-2 gap-2">
          <button
            onClick={() => onSelectTool('select')}
            className={`flex flex-col items-center justify-center p-2 rounded-xl border text-xs font-medium transition-all duration-200 active:scale-95 ${
              activeTool === 'select'
                ? 'bg-teal-500 border-teal-400 text-slate-950 shadow-lg shadow-teal-500/20'
                : 'bg-slate-800 border-slate-700 hover:bg-slate-700/80 text-slate-200'
            }`}
          >
            <MousePointer className="w-4 h-4 mb-1" />
            Sélection
          </button>
          
          <button
            onClick={() => onSelectTool('wire')}
            className={`flex flex-col items-center justify-center p-2 rounded-xl border text-xs font-medium transition-all duration-200 active:scale-95 ${
              activeTool === 'wire'
                ? 'bg-blue-500 border-blue-400 text-slate-950 shadow-lg shadow-blue-500/20'
                : 'bg-slate-800 border-slate-700 hover:bg-slate-700/80 text-slate-200'
            }`}
          >
            <Cable className="w-4 h-4 mb-1" />
            Câble
          </button>

          <button
            onClick={() => onSelectTool('eraser')}
            className={`flex flex-col items-center justify-center p-2 rounded-xl border text-xs font-medium transition-all duration-200 active:scale-95 ${
              activeTool === 'eraser'
                ? 'bg-red-500 border-red-400 text-slate-950 shadow-lg shadow-red-500/20'
                : 'bg-slate-800 border-slate-700 hover:bg-slate-700/80 text-slate-200'
            }`}
          >
            <Eraser className="w-4 h-4 mb-1" />
            Gomme
          </button>

          <button
            onClick={handleClearClick}
            disabled={!hasComponents}
            className={`flex flex-col items-center justify-center p-2 rounded-xl border text-xs font-medium transition-all duration-200 active:scale-95 ${
              hasComponents
                ? 'bg-slate-800 border-red-900/40 hover:bg-red-950/30 hover:text-red-400 text-slate-300'
                : 'opacity-40 cursor-not-allowed text-slate-500 border-slate-800'
            }`}
          >
            <Trash2Icon className="w-4 h-4 mb-1" />
            Vider
          </button>
        </div>
      </div>

      {/* SECTION 2: SOLDER LAB TOOLS */}
      <div className="mb-5">
        <h3 className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-2.5 flex items-center gap-1.5 font-mono">
          <Flame className="w-3.5 h-3.5 text-orange-400" />
          Poste de Soudure
        </h3>
        <div className="grid grid-cols-2 gap-2">
          <button
            onClick={() => onSelectTool('solder_iron')}
            className={`flex flex-col items-center justify-center p-2.5 rounded-xl border text-xs font-medium transition-all duration-200 active:scale-95 ${
              activeTool === 'solder_iron'
                ? 'bg-orange-500 border-orange-400 text-slate-950 shadow-lg shadow-orange-500/20'
                : 'bg-slate-800 border-slate-700 hover:bg-slate-700/80 text-slate-200'
            }`}
          >
            <Flame className="w-4.5 h-4.5 mb-1 text-orange-950" />
            Fer à souder
          </button>

          <button
            onClick={() => onSelectTool('desolder_pump')}
            className={`flex flex-col items-center justify-center p-2.5 rounded-xl border text-xs font-medium transition-all duration-200 active:scale-95 ${
              activeTool === 'desolder_pump'
                ? 'bg-slate-400 border-slate-300 text-slate-950 shadow-lg shadow-slate-400/20'
                : 'bg-slate-800 border-slate-700 hover:bg-slate-700/80 text-slate-200'
            }`}
          >
            <Wind className="w-4.5 h-4.5 mb-1 text-slate-950" />
            Aspirateur
          </button>
        </div>
      </div>

      {/* SECTION 3: COMPONENT PALETTE */}
      <div className="flex-1 overflow-y-auto pr-1">
        <h3 className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-2.5 flex items-center gap-1.5 font-mono sticky top-0 bg-slate-900 py-1">
          <Package className="w-3.5 h-3.5 text-purple-400" />
          Composants Électroniques
        </h3>
        
        <div className="flex flex-col gap-2.5 pb-4">
          {Object.values(COMPONENT_REGISTRY).map(meta => {
            const isSelected = activeTool === meta.type;
            
            return (
              <button
                key={meta.type}
                onClick={() => onSelectTool(meta.type)}
                className={`flex items-start text-left p-2.5 rounded-xl border transition-all duration-200 group relative ${
                  isSelected
                    ? 'bg-purple-950/85 border-purple-500 text-purple-100 shadow-md shadow-purple-500/10'
                    : 'bg-slate-800/60 border-slate-700/60 hover:bg-slate-800 hover:border-slate-600 text-slate-200'
                }`}
              >
                {/* Visual marker color block */}
                <div
                  className="w-2.5 h-2.5 rounded-full mt-1.5 mr-2.5 flex-shrink-0 animate-pulse"
                  style={{ backgroundColor: meta.color }}
                />

                <div className="flex-1">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold font-sans group-hover:text-purple-400 transition-colors">
                      {meta.name}
                    </span>
                    <span className="text-[9px] font-mono font-extrabold bg-slate-950 text-slate-400 px-1.5 py-0.5 rounded">
                      {meta.label}
                    </span>
                  </div>
                  <p className="text-[10.5px] text-slate-400 leading-tight mt-1 line-clamp-2">
                    {meta.description}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

// Inline fallback icon components
function Trash2Icon(props: React.SVGProps<SVGSVGElement>) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width="24"
      height="24"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      {...props}
    >
      <path d="M3 6h18" />
      <path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6" />
      <path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" />
    </svg>
  );
}

function Wind(props: React.SVGProps<SVGSVGElement>) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width="24"
      height="24"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      {...props}
    >
      <path d="M12.8 18a2.5 2.5 0 0 1-2.5-2.5c0-1.5 1.2-2.5 2.5-2.5H18" />
      <path d="M5.1 11a2.5 2.5 0 0 0 2.5 2.5H18" />
      <path d="M10.3 5A2.5 2.5 0 0 1 12.8 7.5c0 1.5-1.2 2.5-2.5 2.5H4" />
    </svg>
  );
}
