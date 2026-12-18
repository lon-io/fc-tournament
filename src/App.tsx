import { HashRouter, Link, Navigate, Route, Routes } from 'react-router-dom'
import { AuthProvider, useAuth } from './lib/auth'
import { configured, supabase } from './lib/supabase'
import { HomePage } from './pages/HomePage'
import { LoginPage } from './pages/LoginPage'
import { NewTournamentPage } from './pages/NewTournamentPage'
import { TournamentPage } from './pages/TournamentPage'
import { JoinPage } from './pages/JoinPage'

// GitHub Pages serves static files only, so routes live after the # (HashRouter).
export function App() {
  if (!configured) return <NotConfigured />
  return (
    <AuthProvider>
      <HashRouter>
        <Header />
        <main className="container">
          <Routes>
            <Route path="/" element={<HomePage />} />
            <Route path="/login" element={<LoginPage />} />
            <Route path="/new" element={<NewTournamentPage />} />
            <Route path="/t/:id" element={<TournamentPage />} />
            <Route path="/join/:id/:code" element={<JoinPage />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </main>
      </HashRouter>
    </AuthProvider>
  )
}

function Header() {
  const { session } = useAuth()
  return (
    <header className="topbar">
      <Link to="/" className="brand">
        <span className="ball">⚽</span> FC Tournament
      </Link>
      <nav>
        {session ? (
          <>
            <span className="muted small hide-sm">{session.user.email}</span>
            <button className="ghost" onClick={() => supabase.auth.signOut()}>
              Log out
            </button>
          </>
        ) : (
          <Link className="button ghost" to="/login">
            Log in
          </Link>
        )}
      </nav>
    </header>
  )
}

function NotConfigured() {
  return (
    <main className="container">
      <div className="card">
        <h1>Supabase is not configured</h1>
        <p>
          Set <code>VITE_SUPABASE_URL</code> and <code>VITE_SUPABASE_ANON_KEY</code> in <code>.env.local</code> (local) or as
          GitHub repository variables (deploy). See the README.
        </p>
      </div>
    </main>
  )
}
