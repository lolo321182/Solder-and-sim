import React, { useEffect, useRef, useState } from 'react';
import { Activity, Radio, Gauge, ZapOff, Sparkles } from 'lucide-react';

interface OscilloscopeProps {
  nodeVoltages: Record<string, number>;
  componentCurrents: Record<string, number>;
  isShortCircuit: boolean;
  componentsCount: number;
}

export default function Oscilloscope({
  nodeVoltages,
  componentCurrents,
  isShortCircuit,
  componentsCount,
}: OscilloscopeProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const dataPoints = useRef<number[]>([]);
  const animationRef = useRef<number | null>(null);

  // Read highest voltage & total current
  const voltagesList = Object.values(nodeVoltages);
  const maxVoltage = voltagesList.length > 0 ? Math.max(...voltagesList) : 0;
  
  const totalCurrentDraw = Object.values(componentCurrents).reduce((sum, curr) => sum + curr, 0);

  // Render loop for scrolling oscilloscope
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let localPoints = [...dataPoints.current];

    const draw = () => {
      // Clear with dark grid look
      ctx.fillStyle = '#020617';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      // Draw grid lines
      ctx.strokeStyle = 'rgba(16, 185, 129, 0.1)';
      ctx.lineWidth = 1;
      
      // Vertical grid
      for (let x = 0; x < canvas.width; x += 30) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, canvas.height);
        ctx.stroke();
      }
      
      // Horizontal grid
      for (let y = 0; y < canvas.height; y += 25) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(canvas.width, y);
        ctx.stroke();
      }

      // Add new data point (highest voltage with a bit of thermal noise)
      let currentSample = maxVoltage;
      if (isShortCircuit) {
        currentSample = Math.random() * 0.4; // unstable glitching near 0
      } else if (currentSample > 0) {
        currentSample += (Math.random() * 2 - 1) * 0.08; // small analog noise
      }
      
      localPoints.push(currentSample);
      if (localPoints.length > canvas.width) {
        localPoints.shift();
      }
      dataPoints.current = localPoints;

      // Draw horizontal center line
      ctx.strokeStyle = 'rgba(239, 68, 68, 0.2)';
      ctx.beginPath();
      ctx.moveTo(0, canvas.height / 2);
      ctx.lineTo(canvas.width, canvas.height / 2);
      ctx.stroke();

      // Draw voltage waveform
      ctx.strokeStyle = isShortCircuit ? '#ef4444' : '#10b981';
      ctx.lineWidth = 2.5;
      ctx.beginPath();

      for (let i = 0; i < localPoints.length; i++) {
        const x = i;
        // Map 0V-10V to canvas height (from bottom)
        const voltage = localPoints[i];
        const y = canvas.height - 15 - (voltage / 10.0) * (canvas.height - 30);
        
        if (i === 0) {
          ctx.moveTo(x, y);
        } else {
          ctx.lineTo(x, y);
        }
      }
      ctx.stroke();

      // Draw glow under waveform
      if (localPoints.length > 1) {
        ctx.lineTo(localPoints.length - 1, canvas.height);
        ctx.lineTo(0, canvas.height);
        ctx.fillStyle = isShortCircuit ? 'rgba(239, 68, 68, 0.04)' : 'rgba(16, 185, 129, 0.05)';
        ctx.fill();
      }

      // Text Overlay Info inside screen
      ctx.fillStyle = '#10b981';
      ctx.font = '10px monospace';
      ctx.fillText(`CH1: ${maxVoltage.toFixed(2)}V`, 10, 18);
      ctx.fillText(`TIME: 50ms/div`, canvas.width - 95, 18);

      animationRef.current = requestAnimationFrame(draw);
    };

    draw();

    return () => {
      if (animationRef.current) cancelAnimationFrame(animationRef.current);
    };
  }, [maxVoltage, isShortCircuit]);

  return (
    <div className="w-full bg-slate-900 border border-slate-700/80 p-4 rounded-xl shadow-xl flex flex-col gap-3 text-slate-200" id="oscilloscope-widget">
      
      {/* Widget Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Activity className="w-4.5 h-4.5 text-teal-400 animate-pulse" />
          <h3 className="text-xs font-bold font-mono text-slate-300 uppercase tracking-wide">
            Analyseur Analogique
          </h3>
        </div>
        <span className="flex items-center gap-1 text-[9px] font-mono text-emerald-400 bg-emerald-950 px-2 py-0.5 rounded-full border border-emerald-900/50">
          <Radio className="w-3 h-3 animate-ping" />
          EN DIRECT
        </span>
      </div>

      {/* Actual CRT-style Screen Canvas */}
      <div className="relative border-2 border-slate-700 rounded-lg overflow-hidden bg-slate-950">
        <canvas
          ref={canvasRef}
          width="320"
          height="120"
          className="w-full h-[110px]"
        />
        {/* Anti-glare scanlines layer */}
        <div className="absolute inset-0 pointer-events-none bg-[linear-gradient(rgba(18,16,16,0)_50%,rgba(0,0,0,0.12)_50%)] bg-[length:100%_4px]" />
      </div>

      {/* Real-time Telemetry Grid */}
      <div className="grid grid-cols-3 gap-2 text-center">
        <div className="bg-slate-950/60 p-2 rounded-lg border border-slate-800">
          <div className="text-[10px] text-slate-400 font-mono flex items-center justify-center gap-1">
            <Gauge className="w-3 h-3 text-emerald-400" />
            V-max
          </div>
          <p className="text-sm font-mono font-extrabold text-slate-100 mt-0.5">
            {maxVoltage.toFixed(2)} V
          </p>
        </div>

        <div className="bg-slate-950/60 p-2 rounded-lg border border-slate-800">
          <div className="text-[10px] text-slate-400 font-mono flex items-center justify-center gap-1">
            <Gauge className="w-3 h-3 text-teal-400" />
            Courant
          </div>
          <p className="text-sm font-mono font-extrabold text-teal-400 mt-0.5">
            {isShortCircuit ? '⚡ SHORT' : `${Math.round(totalCurrentDraw * 1000)} mA`}
          </p>
        </div>

        <div className="bg-slate-950/60 p-2 rounded-lg border border-slate-800">
          <div className="text-[10px] text-slate-400 font-mono flex items-center justify-center gap-1">
            <Gauge className="w-3 h-3 text-purple-400" />
            Éléments
          </div>
          <p className="text-sm font-mono font-extrabold text-purple-400 mt-0.5">
            {componentsCount}
          </p>
        </div>
      </div>

      {/* Diagnostic Helper box */}
      <div className="text-[10px] text-slate-400 leading-snug font-mono bg-slate-950/30 p-2.5 rounded-lg border border-slate-800/60 mt-1">
        {isShortCircuit ? (
          <p className="text-red-400 flex items-center gap-1 font-bold">
            <ZapOff className="w-3.5 h-3.5 animate-pulse" />
            Alerte : Court-circuit détecté ! Supprimez les câbles directs de + à -.
          </p>
        ) : componentsCount === 0 ? (
          <p className="text-slate-400">
            Le plan est vide. Choisissez des composants à gauche pour démarrer.
          </p>
        ) : totalCurrentDraw > 0 ? (
          <p className="text-emerald-400 flex items-center gap-1">
            <Sparkles className="w-3.5 h-3.5" />
            Circuit fonctionnel ! Le courant circule dans les composants soudés.
          </p>
        ) : (
          <p className="text-slate-400">
            Courant nul (0mA). Vérifiez que vos composants sont reliés ET soudés (fer à souder) !
          </p>
        )}
      </div>
    </div>
  );
}
