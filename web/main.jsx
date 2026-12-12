import { Party } from './Games.jsx';
import { StrictMode, useCallback, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Routes, Route, Navigate, useParams } from 'react-router-dom';
import './styles.css';
import './games.css';
import { api, initRecordMode } from './lib.js';
import { Spinner } from './components.jsx';
import Home from './pages/Home.jsx';
import Landing from './pages/Landing.jsx';
import GameDemo from './pages/GameDemo.jsx';
import DemoBoard from './pages/DemoBoard.jsx';
import Showcase from './pages/Showcase.jsx';
import { AuthForm, ForgotPassword, ResetPassword } from './pages/Auth.jsx';
import Account from './pages/Account.jsx';
import Owner from './pages/Owner.jsx';
import NewPool from './pages/NewPool.jsx';
import ManagePool from './pages/ManagePool.jsx';
import PlayerBoard from './pages/PlayerBoard.jsx';
import TvBoard from './pages/TvBoard.jsx';
import Legal from './pages/Legal.jsx';
import { Unsubscribe } from './announcements.jsx';

const loadConfig = () => api('/api/config').catch(() => ({ leagues: [], billing: {}, user: null }));

// Changing boards through a party link must discard the previous guest's selections.
function BoardRoute({ page: Page, ...props }) {
  const { slug } = useParams();
  return <Page key={slug} {...props} />;
}

function App({ initialConfig }) {
  const [config, setConfig] = useState(initialConfig);
  const refresh = useCallback(() => loadConfig().then(setConfig), []);

  if (!config) return <Spinner />;
  const user = config.user;
  const authed = (el) => (user ? el : <Navigate to="/login" replace />);
  const guest = (el) => (user ? <Navigate to="/" replace /> : el);

  return (
    <Routes>
      <Route path="/" element={user ? <Home config={config} /> : <Landing config={config} />} />
      <Route path="/demo/:type" element={<GameDemo config={config} />} />
      <Route path="/demo" element={<DemoBoard config={config} />} />
      <Route path="/showcase" element={<Showcase />} />
      <Route path="/login" element={guest(<AuthForm mode="login" onDone={refresh} />)} />
      <Route path="/signup" element={guest(<AuthForm mode="signup" onDone={refresh} />)} />
      <Route path="/forgot" element={guest(<ForgotPassword config={config} />)} />
      <Route path="/reset" element={<ResetPassword onDone={refresh} />} />
      <Route path="/account" element={authed(<Account config={config} refresh={refresh} />)} />
      <Route path="/owner" element={authed(user?.isOwner ? <Owner /> : <Navigate to="/" replace />)} />
      <Route path="/admin/new" element={authed(<NewPool config={config} refresh={refresh} />)} />
      <Route path="/admin/p/:slug" element={authed(<BoardRoute page={ManagePool} config={config} refresh={refresh} />)} />
      <Route path="/terms" element={<Legal config={config} />} />
      <Route path="/privacy" element={<Legal config={config} />} />
      <Route path="/refunds" element={<Legal config={config} />} />
      <Route path="/g/:slug" element={<Party />} />
      <Route path="/p/:slug" element={<BoardRoute page={PlayerBoard} />} />
      <Route path="/p/:slug/tv" element={<TvBoard />} />
      <Route path="/p/:slug/unsubscribe" element={<Unsubscribe />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

initRecordMode();

// Load the config before mounting: the homepage arrives server-rendered, and mounting first would
// swap it for a spinner.
loadConfig().then((initialConfig) => {
  createRoot(document.getElementById('root')).render(
    <StrictMode>
      <BrowserRouter>
        <App initialConfig={initialConfig} />
      </BrowserRouter>
    </StrictMode>,
  );
});
