import React, { useState, useEffect, useCallback, useRef } from 'react';
import Auth from './components/Auth';
import ArtisanApp from './ArtisanApp';
import ClientDemande from './components/ClientDemande';
import FournisseurDashboard from './components/FournisseurDashboard';
import Factures from './components/Factures';
import MesDemandes from './components/MesDemandes';
import PublicView from './components/PublicView';
import Explorer from './components/Explorer';
import Profil from './components/Profil';
import { appel, post } from './util';
import { Mic, Inbox, Receipt, Logout, Users, MapPin, Search } from './icons';

const API = 'http://localhost:5000';

function lireLienInitial() {
  const sp = new URLSearchParams(window.location.search);
  if (sp.get('publication') || sp.get('pub')) return { type: 'publication', id: sp.get('publication') || sp.get('pub') };
  if (sp.get('profil')) return { type: 'profil', id: sp.get('profil') };
  if (sp.get('portfolio')) return { type: 'portfolio', id: sp.get('portfolio') };
  if (sp.get('chantier')) return { type: 'chantier', id: sp.get('chantier') };
  if (sp.get('invite')) return { type: 'invite', token: sp.get('invite') };
  return null;
}

function nettoyerUrl() {
  if (window.location.search) {
    window.history.replaceState({}, '', window.location.pathname);
  }
}

function Entree({ icone: Icone, titre, sous, onClick, badge }) {
  return (
    <button onClick={onClick} className="w-full bg-white border border-gray-200 rounded-xl p-4 flex items-center gap-4 text-left active:bg-gray-50">
      <span className="p-2.5 rounded-full bg-blue-50 text-blue-700"><Icone size={22} /></span>
      <span className="flex-1 min-w-0">
        <span className="block font-semibold text-gray-900">{titre}</span>
        <span className="block text-xs text-gray-500">{sous}</span>
      </span>
      {badge > 0 && <span className="bg-red-500 text-white text-xs font-black px-2.5 py-1 rounded-full">{badge}</span>}
    </button>
  );
}

function ClientApp({ user, onLogout }) {
  const [vue, setVue] = useState(null);
  const [profilId, setProfilId] = useState(null);
  const [nbAction, setNbAction] = useState(0);

  useEffect(() => {
    if (vue) return;
    appel('/api/mes-demandes')
      .then((l) => setNbAction(l.filter((d) => Number(d.devis_en_attente) > 0).length))
      .catch(() => {});
  }, [vue]);

  if (profilId) {
    return <Profil userId={profilId} moiId={user.id} viewer={user} onBack={() => setProfilId(null)} />;
  }
  if (vue === 'explorer') return <Explorer onOpenProfil={(id) => { setVue(null); setProfilId(id); }} />;
  if (vue === 'nouvelle') return <ClientDemande onClose={() => setVue(null)} />;
  if (vue === 'demandes') return <MesDemandes moiId={user.id} onClose={() => setVue(null)} onNouvelle={() => setVue('nouvelle')} />;
  if (vue === 'factures') return <Factures role="client" user={user} onClose={() => setVue(null)} />;

  return (
    <div className="min-h-screen bg-gray-50 font-sans">
      <header className="bg-slate-900 text-white px-4 py-3 flex justify-between items-center shadow-md">
        <h1 className="text-xl font-black tracking-wide flex items-center gap-2"><img src="/logo-artipro.jpg" alt="ArtiPro" className="w-8 h-8 rounded-lg object-cover shadow-sm" />ARTI<span className="text-amber-400">PRO</span></h1>
        <button onClick={onLogout} className="inline-flex items-center gap-1.5 text-sm text-blue-200 font-semibold"><Logout size={16} /> Déconnexion</button>
      </header>
      <main className="p-4 max-w-xl mx-auto space-y-3">
        <h2 className="text-lg font-bold text-gray-900">Bonjour {user.nom}</h2>
        <p className="text-sm text-gray-600">Décris ton besoin : les artisans te répondent avec un devis.</p>
        <Entree icone={Mic} titre="Nouvelle demande" sous="Message vocal ou texte" onClick={() => setVue('nouvelle')} />
        <Entree icone={Search} titre="Trouver un artisan" sous="Recherche, réalisations et avis" onClick={() => setVue('explorer')} />
        <Entree icone={Inbox} titre="Mes demandes" sous={nbAction > 0 ? 'Des devis attendent ta réponse' : 'Suivre mes demandes et mes devis'} badge={nbAction} onClick={() => setVue('demandes')} />
        <Entree icone={Receipt} titre="Mes factures" sous="Factures reçues de mes artisans" onClick={() => setVue('factures')} />
      </main>
    </div>
  );
}

function InviteConfirm({ inviteInfo, currentUser, onJoin, onSwitch, onCancel, busy, err }) {
  return (
    <div className="min-h-screen bg-gradient-to-b from-slate-900 via-blue-950 to-blue-900 flex flex-col justify-center px-5 py-8">
      <div className="max-w-md w-full mx-auto space-y-5">
        <div className="text-center">
          <img src="/logo-artipro.jpg" alt="ArtiPro" className="w-20 h-20 rounded-2xl object-cover mx-auto shadow-lg" />
          <h1 className="mt-3 text-3xl font-black text-white tracking-wide">ARTI<span className="text-amber-400">PRO</span></h1>
          <p className="text-blue-200 text-xs mt-1 font-medium uppercase tracking-widest">Invitation chantier</p>
        </div>
        <div className="bg-white rounded-2xl p-5 shadow-2xl space-y-4">
          <div className="bg-amber-50 border border-amber-300 rounded-2xl p-4 space-y-1">
            <p className="text-xs font-extrabold uppercase tracking-wider text-amber-800 inline-flex items-center gap-1.5">
              <Users size={14} /> Invitation sur chantier
            </p>
            <p className="font-bold text-gray-900">{inviteInfo?.chantier_titre || 'Chantier'}</p>
            <p className="text-xs text-gray-700">
              Chef : <span className="font-semibold">{inviteInfo?.chef_nom || '—'}</span>
              {inviteInfo?.equipe_nom ? ` · Équipe : ${inviteInfo.equipe_nom}` : ''}
            </p>
            {inviteInfo?.localisation && (
              <p className="text-xs text-gray-600 inline-flex items-center gap-1">
                <MapPin size={12} /> {inviteInfo.localisation}
              </p>
            )}
          </div>

          <div className="bg-blue-50 border border-blue-200 rounded-xl p-3">
            <p className="text-xs text-blue-800">Vous êtes actuellement connecté en tant que :</p>
            <p className="font-bold text-blue-950">{currentUser?.nom}</p>
            <p className="text-xs text-blue-700">{currentUser?.telephone ? `+${String(currentUser.telephone).replace(/\D/g, '')}` : ''}</p>
          </div>

          {err && <p className="text-sm text-red-600 font-medium bg-red-50 px-3 py-2 rounded-lg">{err}</p>}

          <button
            type="button"
            disabled={busy}
            onClick={onJoin}
            className="w-full bg-blue-700 text-white font-bold py-3.5 rounded-xl active:bg-blue-800 disabled:opacity-60 shadow-sm"
          >
            {busy ? 'Traitement...' : 'Rejoindre avec ce compte'}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={onSwitch}
            className="w-full bg-white border border-gray-300 text-gray-800 font-semibold py-3 rounded-xl active:bg-gray-50 disabled:opacity-60"
          >
            Ce n'est pas moi — changer de compte
          </button>
          <button type="button" disabled={busy} onClick={onCancel} className="w-full text-xs text-gray-500 font-medium py-1">
            Annuler l'invitation
          </button>
        </div>
      </div>
    </div>
  );
}

export default function App() {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(!!localStorage.getItem('artipro_token'));
  const [lien] = useState(() => lireLienInitial());
  const [publicTarget, setPublicTarget] = useState(() =>
    lien && lien.type !== 'invite' ? { mode: lien.type, id: lien.id } : null);
  const [inviteToken, setInviteToken] = useState(() => (lien && lien.type === 'invite' ? lien.token : null));
  const [showAuthForPublic, setShowAuthForPublic] = useState(false);
  const [joinedChantierId, setJoinedChantierId] = useState(null);

  // Invite flow safety: never auto-accept an invite on an existing session.
  const [invitePreview, setInvitePreview] = useState(null);
  const [inviteConfirmPending, setInviteConfirmPending] = useState(false);
  const [inviteBusy, setInviteBusy] = useState(false);
  const [inviteErr, setInviteErr] = useState('');

  const clearInvite = useCallback(() => {
    setInviteToken(null);
    setInvitePreview(null);
    setInviteConfirmPending(false);
    setInviteErr('');
    nettoyerUrl();
  }, []);

  const charger = useCallback(async () => {
    const hasToken = !!localStorage.getItem('artipro_token');
    if (!hasToken) {
      setUser(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const res = await fetch(`${API}/api/me`);
      const json = await res.json();
      if (res.ok && json.status === 'success') {
        const me = json.data;
        setUser(me);
        // SECURITY: if an invite link was opened while a session exists,
        // do NOT auto-accept it. Show explicit confirmation instead.
        if (inviteToken && !inviteConfirmPending && !invitePreview) {
          try {
            const preview = await appel(`/api/invitations/${encodeURIComponent(inviteToken)}`);
            setInvitePreview(preview);
            setInviteConfirmPending(true);
          } catch {
            // invalid/expired invite: drop it silently
            clearInvite();
          }
        }
      } else {
        // Invalid/stale token: clear it so we never act on a wrong session.
        localStorage.removeItem('artipro_token');
        setUser(null);
      }
    } catch {
      // Network error: don't keep stale user assumptions; show auth fallback.
      setUser(null);
    }
    setLoading(false);
  }, [inviteToken, inviteConfirmPending, invitePreview, clearInvite]);

  useEffect(() => { charger(); }, [charger]);

  const logout = () => {
    localStorage.removeItem('artipro_token');
    setUser(null);
  };

  const handleJoinInvite = async () => {
    if (!inviteToken || inviteBusy) return;
    setInviteBusy(true);
    setInviteErr('');
    try {
      const acc = await post(`/api/invitations/${encodeURIComponent(inviteToken)}/accepter`, {});
      if (acc?.chantier_id) setJoinedChantierId(acc.chantier_id);
      clearInvite();
    } catch (e) {
      setInviteErr(e?.message || "Impossible de rejoindre le chantier.");
    } finally {
      setInviteBusy(false);
    }
  };

  const handleSwitchAccountForInvite = () => {
    // Log out the current (wrong) account but keep the invite token so the
    // user can log in / register into the correct account.
    localStorage.removeItem('artipro_token');
    setUser(null);
    setInviteConfirmPending(false);
    setInvitePreview(null);
    setInviteErr('');
  };

  const handleCancelInvite = () => {
    clearInvite();
  };

  const handleAuthSuccess = async () => {
    // If we came from an invite link with no prior session, the backend already
    // accepted the invite during login/register (invite_token sent). We still
    // call accept once (idempotent) to recover chantier_id for navigation, then
    // clear the invite state. This is only the explicit login/register path.
    setShowAuthForPublic(false);
    const pendingInvite = inviteToken;
    if (pendingInvite) {
      try {
        const acc = await post(`/api/invitations/${encodeURIComponent(pendingInvite)}/accepter`, {});
        if (acc?.chantier_id) setJoinedChantierId(acc.chantier_id);
      } catch {
        // ignore: invite may already have been accepted server-side during auth
      }
      // Clear invite state explicitly (don't rely on stale closure).
      setInviteToken(null);
      setInvitePreview(null);
      setInviteConfirmPending(false);
      setInviteErr('');
      nettoyerUrl();
    }
    // Fetch user directly to avoid stale-closure issues with charger().
    setLoading(true);
    try {
      const res = await fetch(`${API}/api/me`);
      const json = await res.json();
      if (res.ok && json.status === 'success' && json.data) {
        setUser(json.data);
      } else {
        localStorage.removeItem('artipro_token');
        setUser(null);
      }
    } catch {
      setUser(null);
    }
    setLoading(false);
  };

  if (loading) return <div className="min-h-screen flex items-center justify-center text-gray-500">Chargement...</div>;

  // If an invite link was opened while someone is logged in, require explicit confirmation.
  if (inviteToken && user && inviteConfirmPending && invitePreview) {
    return (
      <InviteConfirm
        inviteInfo={invitePreview}
        currentUser={user}
        onJoin={handleJoinInvite}
        onSwitch={handleSwitchAccountForInvite}
        onCancel={handleCancelInvite}
        busy={inviteBusy}
        err={inviteErr}
      />
    );
  }

  if (publicTarget && !showAuthForPublic) {
    return (
      <PublicView
        mode={publicTarget.mode}
        targetId={publicTarget.id}
        user={user}
        onLoginClick={() => setShowAuthForPublic(true)}
        onBackApp={user ? () => { setPublicTarget(null); nettoyerUrl(); } : null}
        onSwitchMode={(m, id) => setPublicTarget({ mode: m, id: String(id) })}
      />
    );
  }

  if (!user) {
    return (
      <Auth
        inviteToken={inviteToken}
        onCancelPublic={publicTarget ? () => setShowAuthForPublic(false) : null}
        onSuccess={handleAuthSuccess}
      />
    );
  }

  if (user.role === 'artisan' || user.role === 'technicien') {
    return (
      <ArtisanApp
        key={user.id}
        user={user}
        onLogout={logout}
        initialTab={joinedChantierId ? 'chantiers' : 'accueil'}
        initialChantierId={joinedChantierId}
      />
    );
  }
  if (user.role === 'client') return <ClientApp user={user} onLogout={logout} />;
  if (user.role === 'fournisseur') return <FournisseurDashboard onClose={logout} />;
  return (
    <div className="min-h-screen flex flex-col items-center justify-center gap-4 p-6 text-center">
      <p className="text-gray-700">L'espace administrateur n'est pas encore disponible dans l'appli.</p>
      <button onClick={logout} className="text-blue-700 font-semibold">Se déconnecter</button>
    </div>
  );
}
