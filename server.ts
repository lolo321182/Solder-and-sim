import express from 'express';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import { GoogleGenAI } from '@google/genai';
import dotenv from 'dotenv';

dotenv.config();

const app = express();
const PORT = 3000;

app.use(express.json());

// Initialize Gemini SDK with telemetry User-Agent
const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    }
  }
});

// AI Analyze circuit endpoint
app.post('/api/gemini/analyze', async (req, res) => {
  try {
    const { components, wires, pads, simulation, messages } = req.body;

    const systemInstruction = `Vous êtes un professeur d'électronique et un assistant virtuel expert dans un simulateur interactif de soudure et de PCB.
L'utilisateur est en train de concevoir un circuit. Voici l'état technique exact et en temps réel de son PCB actuel :

1. COMPOSANTS :
${JSON.stringify(components, null, 2)}

2. CÂBLES ET LIAISONS :
${JSON.stringify(wires, null, 2)}

3. ÉTAT DES SOUDURES (solderLevel: un score de 0 à 100. Si solderLevel < 25, la broche n'est PAS soudée au circuit et il n'y a AUCUN contact électrique !) :
${JSON.stringify(
  Object.values(pads)
    .filter((p: any) => p.solderLevel > 0)
    .map((p: any) => ({ padId: p.id, solderLevel: p.solderLevel })),
  null,
  2
)}

4. SIMULATION EN TEMPS RÉEL :
- Court-circuit global détecté ? ${simulation?.isShortCircuit ? 'OUI (Alerte rouge)' : 'Non'}
- Tensions des nœuds : ${JSON.stringify(simulation?.nodeVoltages || {})}
- Courants consommés : ${JSON.stringify(simulation?.componentCurrents || {})}

CONSIGNES DE DIAGNOSTIC :
- Si l'utilisateur demande "Pourquoi ça ne fonctionne pas ?" ou "Pourquoi ma LED ne s'allume pas ?", examinez si la pile est connectée, si les composants ont un "solderLevel" suffisant (>=25) sur TOUTES leurs broches. Un piège fréquent est qu'ils ont posé des composants mais ont oublié de basculer côté arrière pour les souder !
- Vérifiez s'il y a un court-circuit (GND relié en direct au + de la pile sans résistance ou composant récepteur).
- Vérifiez si une LED a grillé (isBurnt: true) parce qu'elle a été branchée directement sur 9V sans résistance de 220Ω (ou plus) en série !
- Donnez des explications claires, amicales, pédagogiques et concises en Français (maximum 3 paragraphes). Utilisez des listes à puces pour lister les étapes de dépannage. Ne donnez pas de détails trop longs ou verbeux sur le JSON interne, parlez de manière humaine et concrète (ex: "votre LED #1 n'est pas soudée").`;

    // Map conversation history
    const geminiContents = messages.map((m: any) => ({
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: m.text }],
    }));

    // Generate content using gemini-3.5-flash as recommended for Q&A tasks
    const response = await ai.models.generateContent({
      model: 'gemini-3.5-flash',
      contents: geminiContents,
      config: {
        systemInstruction,
        temperature: 0.7,
      },
    });

    res.json({ text: response.text || "Désolé, je n'ai pas pu analyser le circuit." });
  } catch (error: any) {
    console.error('Gemini error:', error);
    res.status(500).json({ error: error.message || 'Erreur lors de la communication avec le serveur IA.' });
  }
});

// Setup Dev server or serve static assets
async function setupServer() {
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
    console.log('Vite middleware loaded in Development Mode');
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
    console.log('Serving production static assets from dist/');
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Express server running on http://0.0.0.0:${PORT}`);
  });
}

setupServer();
