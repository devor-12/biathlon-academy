import { useEffect, useState } from 'react';
import { api, getToken, setToken } from './api';
import { closeSocket } from './socket';
import { Loading, MetaCtx } from './ui';
import Login from './pages/Login';
import Lobby from './pages/Lobby';
import GamePage from './pages/Game';

export default function App() {
  const [user, setUser] = useState<any>(() => {
    try {
      return JSON.parse(localStorage.getItem('ba_user') || 'null');
    } catch {
      return null;
    }
  });
  const [meta, setMeta] = useState<any>(null);
  const [metaError, setMetaError] = useState('');
  const [view, setView] = useState<{ page: 'lobby' } | { page: 'game'; gameId: string }>(() => {
    const gid = localStorage.getItem('ba_game');
    return gid && localStorage.getItem('ba_token') ? { page: 'game', gameId: gid } : { page: 'lobby' };
  });

  useEffect(() => {
    api('/meta').then(setMeta).catch((e) => setMetaError(e.message));
  }, []);

  useEffect(() => {
    const onUnauth = () => logout();
    window.addEventListener('ba-unauthorized', onUnauth);
    return () => window.removeEventListener('ba-unauthorized', onUnauth);
  }, []);

  useEffect(() => {
    if (getToken() && !user) {
      api('/me').then((r) => { setUser(r.user); localStorage.setItem('ba_user', JSON.stringify(r.user)); }).catch(() => {});
    }
  }, []);

  function logout() {
    setToken(null);
    localStorage.removeItem('ba_user');
    localStorage.removeItem('ba_game');
    closeSocket();
    setUser(null);
    setView({ page: 'lobby' });
  }

  function handleLogin(token: string, u: any) {
    setToken(token);
    localStorage.setItem('ba_user', JSON.stringify(u));
    setUser(u);
    const saved = localStorage.getItem('ba_last_game');
    if (saved) openGame(saved);
    else setView({ page: 'lobby' });
  }

  function openGame(gameId: string) {
    localStorage.setItem('ba_game', gameId);
    localStorage.setItem('ba_last_game', gameId);
    setView({ page: 'game', gameId });
  }

  function backToLobby() {
    localStorage.removeItem('ba_game');
    setView({ page: 'lobby' });
  }

  if (!user) return <Login meta={meta} onLogin={handleLogin} />;
  if (!meta) {
    return (
      <div className="center-screen">
        {metaError ? <div className="fatal">Impossible de joindre le serveur : {metaError}</div> : <Loading text="Chargement de Biathlon Academy…" />}
      </div>
    );
  }

  return (
    <MetaCtx.Provider value={meta}>
      {view.page === 'game' ? (
        <GamePage key={view.gameId} gameId={view.gameId} user={user} onLeave={backToLobby} onLogout={logout} />
      ) : (
        <Lobby user={user} onOpen={openGame} onLogout={logout} />
      )}
    </MetaCtx.Provider>
  );
}
