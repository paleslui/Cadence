import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import './styles.css';

// On native, ask for notification permission politely on first run so the
// dashboard's "what's next" and the reminders module work out of the box.
import { scheduler } from './services/scheduler.js';
if (scheduler.isNative()) {
  scheduler.permission().then(p => { if (p === 'prompt') scheduler.requestPermission(); });
}

createRoot(document.getElementById('root')).render(
  <React.StrictMode><App /></React.StrictMode>
);
