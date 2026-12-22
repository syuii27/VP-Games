import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { syncReducedMotionAttr } from '../styles/motion';
import { initTheme } from '../styles/theme';
import '../styles/global.css';
import { App } from './App';

initTheme();
syncReducedMotionAttr();

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error('Missing #root mount element');
}

createRoot(rootElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
