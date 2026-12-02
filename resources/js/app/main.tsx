import './app.css';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { registerWorker } from './sw-register';

createRoot(document.getElementById('app')!).render(<App />);
registerWorker();
