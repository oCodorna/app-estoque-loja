import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/familjen-grotesk/wght.css';
import '@fontsource-variable/figtree/wght.css';
import './tokens.css';
import './estilos.css';
import { App } from './App';
import { aplicarTema } from './tema';

const raiz = document.getElementById('raiz');
if (!raiz) throw new Error('Elemento #raiz não encontrado.');
aplicarTema();
createRoot(raiz).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
