import { StrictMode, useCallback, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import './styles.css';
import { api } from './lib.js';
import { Spinner } from './components.jsx';
import Home, { Login } from './pages/Home.jsx';
import NewPool from './pages/NewPool.jsx';
import ManagePool from './pages/ManagePool.jsx';
import PlayerBoard from './pages/PlayerBoard.jsx';
import TvBoard from './pages/TvBoard.jsx';

function AdminGate({ config, refresh, children }) {
  const loc = useLocation();
  if (!config) return <Spinner />;
  if (!config.admin) return <Login key={loc.pathname} onLogin={refresh} />;
  return children;
}

function App() {
  const [config, setConfig] = useState(null);
  const refresh = useCallback(() => api('/api/config').then(setConfig).catch(() => setConfig({ leagues: [], admin: false })), []);
  useEffect(() => {
    refresh();
  }, [refresh]);
  const gate = (el) => <AdminGate config={config} refresh={refresh}>{el}</AdminGate>;
  return (
    <Routes>
      <Route path="/" element={gate(<Home onLogout={refresh} />)} />
      <Route path="/admin/new" element={gate(<NewPool leagues={config?.leagues || []} liveScores={!!config?.liveScores} />)} />
      <Route path="/admin/p/:slug" element={gate(<ManagePool />)} />
      <Route path="/p/:slug" element={<PlayerBoard />} />
      <Route path="/p/:slug/tv" element={<TvBoard />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </StrictMode>,
);
