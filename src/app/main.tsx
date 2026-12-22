import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { syncReducedMotionAttr } from '../styles/motion';
import { applyThemeTokens } from '../styles/tokens';
import '../styles/global.css';
import { App } from './App';

applyThemeTokens('day');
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
