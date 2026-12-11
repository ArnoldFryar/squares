import { StrictMode, useCallback, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import './styles.css';
import { api, initRecordMode } from './lib.js';
import { Spinner } from './components.jsx';
import Home from './pages/Home.jsx';
import Landing from './pages/Landing.jsx';
import DemoBoard from './pages/DemoBoard.jsx';
import { AuthForm } from './pages/Auth.jsx';
import Account from './pages/Account.jsx';
import Owner from './pages/Owner.jsx';
import NewPool from './pages/NewPool.jsx';
import ManagePool from './pages/ManagePool.jsx';
import PlayerBoard from './pages/PlayerBoard.jsx';
import TvBoard from './pages/TvBoard.jsx';
import Legal from './pages/Legal.jsx';

function App() {
  const [config, setConfig] = useState(null);
  const refresh = useCallback(
    () => api('/api/config').then(setConfig).catch(() => setConfig({ leagues: [], billing: {}, user: null })),
    [],
  );
  useEffect(() => {
    refresh();
  }, [refresh]);

  if (!config) return <Spinner />;
  const user = config.user;
  const authed = (el) => (user ? el : <Navigate to="/login" replace />);
  const guest = (el) => (user ? <Navigate to="/" replace /> : el);

  return (
    <Routes>
      <Route path="/" element={user ? <Home config={config} /> : <Landing config={config} />} />
      <Route path="/demo" element={<DemoBoard config={config} />} />
      <Route path="/login" element={guest(<AuthForm mode="login" onDone={refresh} />)} />
      <Route path="/signup" element={guest(<AuthForm mode="signup" onDone={refresh} />)} />
      <Route path="/account" element={authed(<Account config={config} refresh={refresh} />)} />
      <Route path="/owner" element={authed(user?.isOwner ? <Owner /> : <Navigate to="/" replace />)} />
      <Route path="/admin/new" element={authed(<NewPool config={config} refresh={refresh} />)} />
      <Route path="/admin/p/:slug" element={authed(<ManagePool config={config} refresh={refresh} />)} />
      <Route path="/terms" element={<Legal config={config} />} />
      <Route path="/privacy" element={<Legal config={config} />} />
      <Route path="/refunds" element={<Legal config={config} />} />
      <Route path="/p/:slug" element={<PlayerBoard />} />
      <Route path="/p/:slug/tv" element={<TvBoard />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

initRecordMode();

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </StrictMode>,
);
