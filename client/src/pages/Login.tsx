import { useState } from 'react';
import { api } from '../api';

export default function Login({ meta, onLogin }: { meta: any; onLogin: (token: string, user: any) => void }) {
  const [name, setName] = useState(localStorage.getItem('ba_last_name') || '');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await api('/auth/login', { method: 'POST', body: { name, password } });
      localStorage.setItem('ba_last_name', name.trim());
      onLogin(res.token, res.user);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="login-page">
      <div className="login-glow" />
      <div className="login-grid">
        <div className="login-hero">
          <div className="brand-big">
            <span className="brand-icon">🎿</span>
            <div>
              <h1>Biathlon Academy</h1>
              <p className="tagline">Le manager de biathlon où les clubs règnent sur la neige.</p>
            </div>
          </div>
          <div className="hero-features">
            <div className="hero-feature">
              <span className="hf-icon">🏟️</span>
              <div>
                <strong>3 pays · 3 divisions · 20 clubs</strong>
                <p>Montées, descentes et une limite de 2 coureurs étrangers par club.</p>
              </div>
            </div>
            <div className="hero-feature">
              <span className="hf-icon">⛷️</span>
              <div>
                <strong>Courses 3D en direct</strong>
                <p>Sprint, poursuite, individuel, mass start et relais. Pente, vent, énergie, aspiration et contrôle d’effort.</p>
              </div>
            </div>
            <div className="hero-feature">
              <span className="hf-icon">💼</span>
              <div>
                <strong>Manager complet</strong>
                <p>Sponsors, transferts à l’intersaison, salaires mensuels, infrastructures et academy de jeunes.</p>
              </div>
            </div>
            <div className="hero-feature">
              <span className="hf-icon">🌍</span>
              <div>
                <strong>Multijoueur</strong>
                <p>Créez une partie, partagez le code, ajoutez des managers ou des IA.</p>
              </div>
            </div>
          </div>
          {meta && (
            <div className="hero-countries">
              {meta.countries.map((c: any) => (
                <span key={c.code} className="country-chip">
                  {c.flag} {c.name}
                </span>
              ))}
            </div>
          )}
        </div>

        <form className="login-card" onSubmit={submit}>
          <h2>Connexion</h2>
          <p className="muted">L’accès se fait avec le mot de passe maître du serveur, puis votre nom de manager.</p>
          <label className="field">
            <span>Nom de manager</span>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ex. : Martin"
              autoFocus
              maxLength={24}
              required
            />
          </label>
          <label className="field">
            <span>Mot de passe maître</span>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              required
            />
          </label>
          {error && <div className="alert alert-error">{error}</div>}
          <button className="btn btn-primary btn-block btn-lg" type="submit" disabled={loading}>
            {loading ? 'Connexion…' : 'Entrer dans la compétition'}
          </button>
          <p className="login-foot">
            Le même nom + mot de passe maître permet de retrouver vos parties. Le mot de passe maître se configure via la variable
            d’environnement <code>MASTER_PASSWORD</code>.
          </p>
        </form>
      </div>
    </div>
  );
}
