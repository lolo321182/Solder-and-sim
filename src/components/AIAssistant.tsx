import React, { useState, useRef, useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Send, Sparkles, AlertCircle, Bot, User, RefreshCw, HelpCircle } from 'lucide-react';
import { ComponentInstance, WireInstance, PadState, SimulationState } from '../types';

interface Message {
  id: string;
  role: 'user' | 'assistant';
  text: string;
}

interface AIAssistantProps {
  components: ComponentInstance[];
  wires: WireInstance[];
  pads: Record<string, PadState>;
  simulation: SimulationState;
}

export default function AIAssistant({
  components,
  wires,
  pads,
  simulation,
}: AIAssistantProps) {
  const [messages, setMessages] = useState<Message[]>([
    {
      id: 'welcome',
      role: 'assistant',
      text: "Bonjour ! Je suis votre Assistant IA d'électronique. ⚡\n\nJe peux analyser votre circuit en temps réel pour détecter les erreurs de soudure, les courts-circuits, ou vous expliquer comment programmer le microcontrôleur. Cliquez sur le bouton ci-dessous pour lancer une analyse ou posez-moi vos questions !",
    },
  ]);
  const [input, setInput] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isLoading]);

  const sendMessage = async (textToSend: string) => {
    if (!textToSend.trim() || isLoading) return;

    const userMessage: Message = {
      id: `msg_${Date.now()}`,
      role: 'user',
      text: textToSend,
    };

    setMessages(prev => [...prev, userMessage]);
    setInput('');
    setIsLoading(true);

    try {
      const response = await fetch('/api/gemini/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          components,
          wires,
          pads,
          simulation,
          messages: [...messages, userMessage].map(m => ({
            role: m.role,
            text: m.text,
          })),
        }),
      });

      if (!response.ok) {
        throw new Error('Erreur de communication avec le serveur IA.');
      }

      const data = await response.json();
      
      setMessages(prev => [
        ...prev,
        {
          id: `reply_${Date.now()}`,
          role: 'assistant',
          text: data.text,
        },
      ]);
    } catch (error: any) {
      setMessages(prev => [
        ...prev,
        {
          id: `err_${Date.now()}`,
          role: 'assistant',
          text: `❌ Erreur : ${error.message || 'Impossible de joindre le service IA. Vérifiez que la clé API Gemini est configurée.'}`,
        },
      ]);
    } finally {
      setIsLoading(false);
    }
  };

  const handleQuickAnalyze = () => {
    sendMessage("Pouvez-vous analyser mon schéma et mes soudures en détail s'il vous plaît ?");
  };

  const quickQuestions = [
    "Pourquoi ma LED ne s'allume pas ?",
    "Comment fonctionne le potentiomètre ?",
    "Explique-moi les soudures froides.",
  ];

  return (
    <div className="flex flex-col h-full bg-slate-900/60 rounded-xl border border-slate-800/80 overflow-hidden" id="ai-assistant-panel">
      {/* Header */}
      <div className="p-3 bg-slate-900/90 border-b border-slate-800 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <div className="w-7 h-7 rounded-lg bg-purple-600 flex items-center justify-center text-white">
            <Bot className="w-4 h-4" />
          </div>
          <div>
            <h3 className="text-xs font-bold text-white font-sans">Lab-Assistant Gemini</h3>
            <p className="text-[9px] text-slate-400 font-mono">Précision IA en temps réel</p>
          </div>
        </div>
        <button
          onClick={handleQuickAnalyze}
          disabled={isLoading}
          className="flex items-center gap-1 text-[10px] bg-purple-950/80 text-purple-300 py-1 px-2.5 rounded-lg border border-purple-500/30 hover:bg-purple-900 transition-colors cursor-pointer disabled:opacity-50"
        >
          <Sparkles className="w-3 h-3 text-purple-400 animate-pulse" />
          Analyser le PCB
        </button>
      </div>

      {/* Messages area */}
      <div className="flex-1 overflow-y-auto p-3 space-y-3 scrollbar-thin scrollbar-thumb-slate-800">
        <AnimatePresence initial={false}>
          {messages.map((msg) => (
            <motion.div
              key={msg.id}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              className={`flex gap-2 max-w-[90%] ${msg.role === 'user' ? 'ml-auto flex-row-reverse' : ''}`}
            >
              <div className={`w-6 h-6 rounded-full flex items-center justify-center flex-shrink-0 text-xs ${
                msg.role === 'user' ? 'bg-slate-800 text-slate-300' : 'bg-purple-950/80 text-purple-300'
              }`}>
                {msg.role === 'user' ? <User className="w-3.5 h-3.5" /> : <Bot className="w-3.5 h-3.5" />}
              </div>
              <div className={`p-2.5 rounded-xl text-xs leading-relaxed whitespace-pre-line shadow-sm border ${
                msg.role === 'user' 
                  ? 'bg-slate-800/40 text-slate-200 border-slate-700/60' 
                  : 'bg-purple-950/20 text-slate-200 border-purple-900/30'
              }`}>
                {msg.text}
              </div>
            </motion.div>
          ))}
        </AnimatePresence>
        
        {isLoading && (
          <div className="flex gap-2 max-w-[90%]">
            <div className="w-6 h-6 rounded-full bg-purple-950/80 text-purple-300 flex items-center justify-center flex-shrink-0">
              <RefreshCw className="w-3.5 h-3.5 animate-spin" />
            </div>
            <div className="p-2.5 rounded-xl text-xs bg-purple-950/20 text-purple-400 border border-purple-900/30 flex items-center gap-1.5">
              <span>Gemini analyse votre montage...</span>
            </div>
          </div>
        )}
        <div ref={messagesEndRef} />
      </div>

      {/* Suggestion tags */}
      {messages.length === 1 && (
        <div className="px-3 pb-2 flex flex-col gap-1.5">
          <p className="text-[9px] text-slate-500 font-bold uppercase tracking-wider font-mono flex items-center gap-1">
            <HelpCircle className="w-3 h-3" />
            Suggestions rapides :
          </p>
          <div className="flex flex-wrap gap-1">
            {quickQuestions.map((q, idx) => (
              <button
                key={idx}
                onClick={() => sendMessage(q)}
                disabled={isLoading}
                className="text-[10px] bg-slate-900/80 hover:bg-slate-800 text-slate-300 py-1 px-2 rounded-lg border border-slate-800 transition-colors text-left cursor-pointer disabled:opacity-50"
              >
                {q}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Input Form */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          sendMessage(input);
        }}
        className="p-2.5 bg-slate-950/60 border-t border-slate-850 flex gap-2"
      >
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Posez une question sur votre circuit..."
          disabled={isLoading}
          className="flex-1 bg-slate-900 border border-slate-800 text-slate-200 text-xs rounded-xl px-3 py-2 focus:ring-1 focus:ring-purple-500 outline-none placeholder:text-slate-500"
        />
        <button
          type="submit"
          disabled={!input.trim() || isLoading}
          className="bg-purple-600 hover:bg-purple-500 disabled:bg-slate-800 disabled:text-slate-600 text-white p-2 rounded-xl transition-all active:scale-95 flex items-center justify-center cursor-pointer"
        >
          <Send className="w-3.5 h-3.5" />
        </button>
      </form>
    </div>
  );
}
