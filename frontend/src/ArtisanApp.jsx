import React, { useState, useEffect } from 'react';
import Veille from './components/Veille';
import Avatar from './components/Avatar';
import PublierVeille from './components/PublierVeille';
import MesChantiers from './components/MesChantiers';
import ChecklistChantier from './components/ChecklistChantier';
import Marketplace from './components/Marketplace';
import DevisInverse from './components/DevisInverse';
import DevisArtisan from './components/DevisArtisan';
import Factures from './components/Factures';
import Profil from './components/Profil';
import { VERSION } from './version';
import Explorer from './components/Explorer';
import PublicView from './components/PublicView';
import AdminPanel from './components/AdminPanel';
import InstallPrompt from './components/InstallPrompt';
import { appel, vocabTerrain } from './util';
import { Rss, Tool, Search, Cart, Plus, Close, Star, User, Inbox, FileText, Pen, Logout, Receipt, Award } from './icons';

function Ligne({ icone: Icone, titre, sous, onClick, badge, rouge }) {
  return (
    <button onClick={onClick} className="w-full flex items-center gap-4 px-4 py-4 active:bg-gray-50 text-left border-b border-gray-100">
      <span className={`p-2 rounded-full ${rouge ? 'bg-red-50 text-red-600' : 'bg-blue-50 text-blue-700'}`}><Icone size={20} /></span>
      <span className="flex-1 min-w-0">
        <span className={`font-semibold block ${rouge ? 'text-red-600' : 'text-gray-900'}`}>{titre}</span>
        {sous && <span className="text-xs text-gray-500">{sous}</span>}
      </span>
      {badge > 0 && <span className="bg-green-500 text-white text-xs font-black px-2.5 py-1 rounded-full">{badge}</span>}
    </button>
  );
}

export default function ArtisanApp({ user, onLogout, initialTab = 'accueil', initialChantierId = null }) {
  const v = vocabTerrain(user);
  const ONGLETS = [
    ['accueil', Rss, 'Veille'],
    ['chantiers', Tool, v.Projets],
    ['recherche', Search, 'Recherche'],
    ['marketplace', Cart, 'Marketplace'],
  ];
  const [tab, setTab] = useState(initialTab);
  const [chantierActif, setChantierActif] = useState(initialChantierId ? { id: initialChantierId } : null);
  const [vue, setVue] = useState(null);
  const [docContext, setDocContext] = useState({ chantierId: null, docId: null });
  const [profilId, setProfilId] = useState(null);
  const [publicChantierCode, setPublicChantierCode] = useState(null);
  const [menu, setMenu] = useState(false);
  const [refresh, setRefresh] = useState(0);
  // Version fraîche de l'utilisateur (photo de profil mise à jour après édition).
  const [moi, setMoi] = useState(user);
  useEffect(() => {
    let annule = false;
    appel('/api/me').then((m) => { if (!annule && m) setMoi(m); }).catch(() => {});
    return () => { annule = true; };
  }, [refresh]);
  const [nbDemandes, setNbDemandes] = useState(0);
  const [rep, setRep] = useState(null);

  useEffect(() => {
    appel(`/api/artisans/${user.id}/reputation`).then(setRep).catch(() => {});
  }, [user.id, refresh, profilId]);

  useEffect(() => {
    appel('/api/demandes').then((d) => setNbDemandes(d.length)).catch(() => {});
  }, [refresh, vue]);

  if (publicChantierCode) {
    return (
      <PublicView
        mode="chantier"
        targetId={publicChantierCode}
        user={user}
        onBackApp={() => setPublicChantierCode(null)}
        onSwitchMode={(m, id) => {
          setPublicChantierCode(null);
          if (m === 'profil' || m === 'portfolio') setProfilId(id);
        }}
      />
    );
  }
  if (profilId) {
    return (
      <Profil
        userId={profilId}
        moiId={user.id}
        onBack={() => { setProfilId(null); setRefresh((n) => n + 1); }}
        onOpenChantierPublic={(code) => setPublicChantierCode(code)}
      />
    );
  }
  if (vue === 'devis') {
    return (
      <DevisArtisan
        user={user}
        defaultChantierId={docContext.chantierId}
        initialDevisId={docContext.docId}
        onClose={() => { setVue(null); setDocContext({ chantierId: null, docId: null }); }}
      />
    );
  }
  if (vue === 'factures') {
    return (
      <Factures
        role="artisan"
        user={user}
        defaultChantierId={docContext.chantierId}
        initialFactureId={docContext.docId}
        onClose={() => { setVue(null); setDocContext({ chantierId: null, docId: null }); }}
      />
    );
  }
  if (chantierActif) {
    return (
      <ChecklistChantier
        chantier={chantierActif}
        user={user}
        onBack={() => { setChantierActif(null); setRefresh((n) => n + 1); }}
        onOpenDevis={(cid, did = null) => { setDocContext({ chantierId: cid, docId: did }); setVue('devis'); }}
        onOpenFactures={(cid, fid = null) => { setDocContext({ chantierId: cid, docId: fid }); setVue('factures'); }}
      />
    );
  }
  if (vue === 'admin' && user.est_privilegie) {
    return (
      <AdminPanel
        user={user}
        onClose={() => { setVue(null); setRefresh((n) => n + 1); }}
        onOpenProfil={(id) => { setVue(null); setProfilId(id); }}
        onOpenChantier={(c) => { setVue(null); setChantierActif(c); }}
      />
    );
  }
  if (vue === 'publier') {
    return <PublierVeille user={user} onClose={() => setVue(null)} onSaved={() => { setVue(null); setTab('accueil'); setRefresh((n) => n + 1); }} />;
  }
  if (vue === 'demandes') {
    return (
      <DevisInverse
        artisanId={user.id}
        onClose={() => setVue(null)}
        onSuccess={() => { setVue(null); setRefresh((n) => n + 1); setTab('chantiers'); }}
      />
    );
  }

  const ouvrir = (fn) => () => { setMenu(false); fn(); };

  return (
    <div className="bg-slate-50 min-h-screen pb-16 font-sans relative">
      <header className="bg-slate-900 text-white px-4 py-3 sticky top-0 z-10 flex justify-between items-center shadow-md">
        <div className="flex items-center gap-2">
          <img src="/logo-artipro.jpg" alt="ArtiPro" className="w-8 h-8 rounded-lg object-cover shadow-sm" />
          <h1 className="text-xl font-black tracking-wide">ARTI<span className="text-amber-400">PRO</span></h1>
          <span className="text-[10px] font-bold uppercase tracking-wider bg-white/10 text-blue-200 px-2 py-0.5 rounded-full">{v.badgeMode}</span>
          {user.est_privilegie && (
            <button
              onClick={() => setVue('admin')}
              className="text-[10px] font-extrabold uppercase tracking-wider bg-amber-400 text-slate-950 px-2 py-0.5 rounded-full"
            >
              Admin
            </button>
          )}
        </div>
        <div className="flex items-center gap-2.5">
          <button
            onClick={() => setProfilId(user.id)}
            className="bg-white/10 px-2.5 py-1 rounded-full text-xs font-bold inline-flex items-center gap-1"
            aria-label="Mes étoiles"
          >
            <Star size={13} filled className="text-amber-400" /> {rep ? rep.etoiles : '...'}
          </button>
          <button
            onClick={() => setProfilId(user.id)}
            className="rounded-full border-2 border-white/80 shadow-sm active:scale-95 transition-transform"
            aria-label="Mon profil"
          >
            <Avatar user={moi} size={36} />
          </button>
        </div>
      </header>

      <main className="w-full">
        <InstallPrompt />
        {tab === 'accueil' && (
          <Veille
            key={refresh}
            user={moi}
            onOpenProfil={setProfilId}
            onOpenChantierPublic={setPublicChantierCode}
            onPublier={() => setVue('publier')}
          />
        )}
        {tab === 'chantiers' && <MesChantiers key={refresh} artisanId={user.id} user={user} onSelectChantier={setChantierActif} />}
        {tab === 'recherche' && <Explorer onOpenProfil={setProfilId} />}
        {tab === 'marketplace' && <Marketplace />}
      </main>

      <button onClick={() => setMenu(true)} className="fixed bottom-20 right-4 bg-blue-700 text-white w-14 h-14 rounded-full active:bg-blue-800 z-30 shadow-xl flex items-center justify-center" aria-label="Actions">
        <Plus size={26} />
        {nbDemandes > 0 && <span className="absolute top-0 right-0 w-3.5 h-3.5 bg-red-500 border-2 border-white rounded-full" />}
      </button>

      {menu && (
        <div className="fixed inset-0 bg-slate-900/50 z-50 flex items-end justify-center" onClick={() => setMenu(false)}>
          <div className="bg-white w-full max-w-xl rounded-t-3xl max-h-[85vh] overflow-y-auto shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="p-4 border-b border-gray-100 flex justify-between items-center sticky top-0 bg-white">
              <h3 className="font-extrabold text-gray-900">Actions rapides</h3>
              <button onClick={() => setMenu(false)} className="text-gray-400 p-1" aria-label="Fermer"><Close size={22} /></button>
            </div>
            <div className="pb-8">
              <Ligne icone={Pen} titre="Publier ce que je fais" sous="Photo terrain, avancement, astuce, alerte" onClick={ouvrir(() => setVue('publier'))} />
              <Ligne icone={User} titre="Mon profil et portfolio" sous={user.role_personnalise || 'Réalisations, étoiles, liens de partage'} onClick={ouvrir(() => setProfilId(user.id))} />
              {user.est_privilegie && (
                <Ligne icone={Award} titre="Administration & Privilèges" sous="Vérifier comptes, certifications, modérer la veille" onClick={ouvrir(() => setVue('admin'))} />
              )}
              <Ligne icone={Inbox} titre="Nouvelles demandes" sous="Répondre aux clients" badge={nbDemandes} onClick={ouvrir(() => setVue('demandes'))} />
              <Ligne icone={FileText} titre="Mes devis" sous={`${v.Projet} ou travail individuel`} onClick={ouvrir(() => { setDocContext({ chantierId: null, docId: null }); setVue('devis'); })} />
              <Ligne icone={Receipt} titre="Mes factures proforma" sous={`${v.Projet}, travail individuel, paiements`} onClick={ouvrir(() => { setDocContext({ chantierId: null, docId: null }); setVue('factures'); })} />
              <Ligne icone={Logout} titre="Se déconnecter" rouge onClick={onLogout} />
              <p className="text-center text-[11px] text-gray-400 pt-3">Version {VERSION}</p>
            </div>
          </div>
        </div>
      )}

      <nav className="fixed bottom-0 w-full bg-white border-t border-gray-200 flex justify-around z-20">
        {ONGLETS.map(([id, Icone, label]) => (
          <button key={id} onClick={() => setTab(id)} className={`flex-1 py-2 text-xs font-bold flex flex-col items-center gap-1 relative ${tab === id ? 'text-blue-700' : 'text-gray-400'}`}>
            <Icone size={21} />
            {id === 'chantiers' && Number(user.nb_invitations) > 0 && (
              <span className="absolute top-1.5 right-1/3 w-2.5 h-2.5 bg-amber-500 rounded-full border border-white" />
            )}
            <span>{label}</span>
          </button>
        ))}
      </nav>
    </div>
  );
}
