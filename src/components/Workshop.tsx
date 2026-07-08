import React, { useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Search, Heart, Download, Plus, Sparkles, User, Tag, Clock, Share2, AlertTriangle, BookOpen } from 'lucide-react';
import { WorkshopItem, ComponentInstance, WireInstance, PadState } from '../types';

interface WorkshopProps {
  workshopItems: WorkshopItem[];
  onLoadItem: (item: WorkshopItem) => void;
  onPublishItem: (title: string, desc: string, creator: string, diff: 'Débutant' | 'Intermédiaire' | 'Expert') => void;
  activeLabState: {
    components: ComponentInstance[];
    wires: WireInstance[];
    pads: Record<string, PadState>;
  };
}

export default function Workshop({
  workshopItems,
  onLoadItem,
  onPublishItem,
  activeLabState,
}: WorkshopProps) {
  const [search, setSearch] = useState('');
  const [selectedDifficulty, setSelectedDifficulty] = useState<string>('all');
  const [isPublishModalOpen, setIsPublishModalOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [desc, setDesc] = useState('');
  const [creator, setCreator] = useState('');
  const [difficulty, setDifficulty] = useState<'Débutant' | 'Intermédiaire' | 'Expert'>('Débutant');

  const [localItems, setLocalItems] = useState<WorkshopItem[]>(workshopItems);

  // Filter items
  const filteredItems = workshopItems.filter(item => {
    const matchesSearch =
      item.title.toLowerCase().includes(search.toLowerCase()) ||
      item.description.toLowerCase().includes(search.toLowerCase()) ||
      item.creator.toLowerCase().includes(search.toLowerCase());
    const matchesDifficulty = selectedDifficulty === 'all' || item.difficulty === selectedDifficulty;
    return matchesSearch && matchesDifficulty;
  });

  const handlePublishSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title || !desc || !creator) {
      alert('Veuillez remplir tous les champs requis !');
      return;
    }

    onPublishItem(title, desc, creator, difficulty);
    
    // Reset form
    setTitle('');
    setDesc('');
    setCreator('');
    setDifficulty('Débutant');
    setIsPublishModalOpen(false);
    
    alert('🎉 Félicitations ! Votre circuit a été publié sur le Workshop mondial !');
  };

  const handleLikeItem = (itemId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    // Simulate updating likes locally
    alert('Merci pour votre vote ! Circuit mis en favori.');
  };

  return (
    <div className="w-full flex flex-col p-4 sm:p-6 bg-slate-950 min-h-screen text-slate-100 font-sans select-none" id="workshop-tab-panel">
      
      {/* Workshop Header Banner */}
      <div className="mb-6 flex flex-col md:flex-row md:items-center md:justify-between gap-4 bg-gradient-to-r from-purple-950/40 to-slate-900 border border-purple-500/20 p-5 rounded-2xl shadow-xl">
        <div>
          <h2 className="text-xl sm:text-2xl font-bold font-sans tracking-tight text-purple-100 flex items-center gap-2">
            <Sparkles className="w-6 h-6 text-purple-400 animate-pulse" />
            Le Workshop Libre
          </h2>
          <p className="text-xs sm:text-sm text-slate-300 leading-relaxed max-w-xl mt-1">
            Découvrez et téléchargez des dizaines de circuits créés par la communauté, étudiez leur câblage et leur soudure, ou partagez vos propres inventions !
          </p>
        </div>
        <button
          onClick={() => setIsPublishModalOpen(true)}
          disabled={activeLabState.components.length === 0}
          className={`flex items-center gap-2 text-xs sm:text-sm py-2.5 px-4 rounded-xl font-bold border transition-all duration-200 active:scale-95 ${
            activeLabState.components.length > 0
              ? 'bg-purple-600 border-purple-500 hover:bg-purple-500 text-slate-100 cursor-pointer shadow-lg shadow-purple-600/20'
              : 'opacity-40 cursor-not-allowed bg-slate-800 border-slate-700 text-slate-400'
          }`}
        >
          <Plus className="w-4 h-4" />
          Publier ma création
        </button>
      </div>

      {/* Filter and Search Bar */}
      <div className="flex flex-col sm:flex-row gap-3 mb-6">
        <div className="relative flex-1">
          <Search className="absolute left-3.5 top-3 w-4.5 h-4.5 text-slate-400" />
          <input
            type="text"
            placeholder="Rechercher un schéma, créateur, mot-clé..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full bg-slate-900/80 border border-slate-800 focus:border-purple-500 text-slate-200 pl-10 pr-4 py-2 text-sm rounded-xl outline-none transition-all"
          />
        </div>
        
        <div className="flex gap-2">
          {['all', 'Débutant', 'Intermédiaire', 'Expert'].map(diff => (
            <button
              key={diff}
              onClick={() => setSelectedDifficulty(diff)}
              className={`text-xs py-2 px-3.5 rounded-xl border transition-all duration-150 ${
                selectedDifficulty === diff
                  ? 'bg-purple-950 border-purple-500 text-purple-300 font-bold'
                  : 'bg-slate-900 border-slate-800 hover:border-slate-700 text-slate-400'
              }`}
            >
              {diff === 'all' ? 'Toutes Difficultés' : diff}
            </button>
          ))}
        </div>
      </div>

      {/* Creations Card Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5 flex-1">
        {filteredItems.length === 0 ? (
          <div className="col-span-full flex flex-col items-center justify-center p-12 bg-slate-900/20 rounded-2xl border border-dashed border-slate-800">
            <Search className="w-10 h-10 text-slate-500 mb-2" />
            <p className="text-slate-400 text-sm">Aucun schéma ne correspond à vos critères de recherche.</p>
          </div>
        ) : (
          filteredItems.map(item => (
            <div
              key={item.id}
              className="flex flex-col bg-slate-900 border border-slate-800 rounded-2xl hover:border-slate-700 hover:shadow-2xl transition-all duration-200 overflow-hidden group"
            >
              {/* Card Header */}
              <div className="p-4 sm:p-5 flex-1">
                <div className="flex items-center justify-between mb-2">
                  <span className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full border ${
                    item.difficulty === 'Expert'
                      ? 'bg-red-950/50 border-red-800 text-red-400'
                      : item.difficulty === 'Intermédiaire'
                      ? 'bg-amber-950/50 border-amber-800 text-amber-400'
                      : 'bg-emerald-950/50 border-emerald-800 text-emerald-400'
                  }`}>
                    {item.difficulty}
                  </span>
                  
                  <span className="text-[10px] font-mono text-slate-500 flex items-center gap-1">
                    <Clock className="w-3.5 h-3.5" />
                    {new Date(item.createdAt).toLocaleDateString('fr-FR')}
                  </span>
                </div>

                <h3 className="text-base sm:text-lg font-bold text-slate-100 group-hover:text-purple-400 transition-colors">
                  {item.title}
                </h3>

                <div className="text-[11px] font-mono text-slate-400 flex items-center gap-1.5 mt-1.5 mb-3">
                  <User className="w-3.5 h-3.5 text-purple-400" />
                  <span>par <strong className="text-slate-300 font-semibold">{item.creator}</strong></span>
                </div>

                <p className="text-xs sm:text-sm text-slate-300 leading-relaxed line-clamp-3">
                  {item.description}
                </p>
              </div>

              {/* Card Footer controls */}
              <div className="p-3 bg-slate-950 border-t border-slate-800/80 flex items-center justify-between">
                <div className="flex items-center gap-4 text-xs font-mono text-slate-400 pl-2">
                  <button
                    onClick={(e) => handleLikeItem(item.id, e)}
                    className="flex items-center gap-1 hover:text-red-400 transition-colors"
                  >
                    <Heart className="w-4 h-4 text-red-500 fill-red-500" />
                    {item.likes}
                  </button>
                  <span className="flex items-center gap-1">
                    <Download className="w-4 h-4 text-slate-500" />
                    {item.downloads}
                  </span>
                </div>

                <button
                  onClick={() => onLoadItem(item)}
                  className="flex items-center gap-1.5 bg-slate-800 hover:bg-purple-600 text-slate-200 hover:text-slate-100 text-xs font-bold py-1.5 px-3.5 rounded-xl border border-slate-700/80 hover:border-purple-500 active:scale-95 transition-all cursor-pointer"
                >
                  <BookOpen className="w-3.5 h-3.5" />
                  Charger le projet
                </button>
              </div>
            </div>
          ))
        )}
      </div>

      {/* PUBLISH MODAL DIALOG */}
      <AnimatePresence>
        {isPublishModalOpen && (
          <div className="fixed inset-0 bg-black/75 flex items-center justify-center p-4 z-50 backdrop-blur-sm">
            <motion.div
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.9, opacity: 0 }}
              className="bg-slate-900 border border-slate-700 w-full max-w-md rounded-2xl p-6 shadow-2xl"
            >
              <div className="flex items-center justify-between border-b border-slate-800 pb-3 mb-4">
                <h3 className="font-bold text-slate-100 text-base sm:text-lg flex items-center gap-2">
                  <Share2 className="w-5 h-5 text-purple-400 animate-pulse" />
                  Publier sur le Workshop
                </h3>
                <button
                  onClick={() => setIsPublishModalOpen(false)}
                  className="text-slate-400 hover:text-slate-200 text-lg font-mono font-bold"
                >
                  &times;
                </button>
              </div>

              <form onSubmit={handlePublishSubmit} className="flex flex-col gap-4 text-xs sm:text-sm">
                <div>
                  <label className="block text-xs font-bold text-slate-400 uppercase tracking-wider mb-1 font-mono">Nom du Circuit *</label>
                  <input
                    type="text"
                    required
                    placeholder="ex: Gradateur de LED, Alarme d'Intrusion..."
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-800 focus:border-purple-500 text-slate-200 px-3 py-2 rounded-xl outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-400 uppercase tracking-wider mb-1 font-mono">Votre Pseudo *</label>
                  <input
                    type="text"
                    required
                    placeholder="ex: Hacker_Fou, ElectroKid"
                    value={creator}
                    onChange={(e) => setCreator(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-800 focus:border-purple-500 text-slate-200 px-3 py-2 rounded-xl outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-400 uppercase tracking-wider mb-1 font-mono">Difficulté d'Assemblage</label>
                  <div className="grid grid-cols-3 gap-2">
                    {(['Débutant', 'Intermédiaire', 'Expert'] as const).map(diff => (
                      <button
                        key={diff}
                        type="button"
                        onClick={() => setDifficulty(diff)}
                        className={`py-1.5 rounded-lg border text-xs font-bold transition-all ${
                          difficulty === diff
                            ? 'bg-purple-950 border-purple-500 text-purple-300'
                            : 'bg-slate-950 border-slate-850 hover:border-slate-800 text-slate-400'
                        }`}
                      >
                        {diff}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-400 uppercase tracking-wider mb-1 font-mono">Description / Notice technique *</label>
                  <textarea
                    required
                    rows={4}
                    placeholder="Expliquez comment fonctionne votre montage, de quels composants il s'agit et quelles sont les instructions de soudure !"
                    value={desc}
                    onChange={(e) => setDesc(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-800 focus:border-purple-500 text-slate-200 px-3 py-2 rounded-xl outline-none resize-none leading-relaxed"
                  />
                </div>

                <div className="bg-purple-950/30 p-3 rounded-lg border border-purple-800/40 text-[11px] text-purple-300 leading-snug flex gap-2">
                  <AlertTriangle className="w-5 h-5 text-purple-400 flex-shrink-0" />
                  <span>
                    La publication enregistre les <strong>{activeLabState.components.length} composants</strong>, les <strong>{activeLabState.wires.length} câbles</strong>, et l'état exact des soudures de votre plan actuel.
                  </span>
                </div>

                <div className="flex gap-2.5 mt-2 justify-end">
                  <button
                    type="button"
                    onClick={() => setIsPublishModalOpen(false)}
                    className="px-4 py-2 border border-slate-700/80 text-slate-300 rounded-xl hover:bg-slate-800 text-xs font-bold transition-all cursor-pointer"
                  >
                    Annuler
                  </button>
                  <button
                    type="submit"
                    className="px-5 py-2 bg-purple-600 hover:bg-purple-500 text-slate-100 rounded-xl text-xs font-bold shadow-lg shadow-purple-600/20 transition-all cursor-pointer"
                  >
                    Mettre en ligne
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
