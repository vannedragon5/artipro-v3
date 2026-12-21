import React, { useState, useEffect, useCallback } from 'react';
import {
  appel, post, msg, labelMetier, vocabTerrain, fmtDateHeure, envoyerPhoto, imgUrl, listePhotos,
  urlPartage, partagerLien, copierTexte,
} from '../util';
import {
  ArrowLeft, Check, Close, Plus, Users, UserPlus, Share, Globe, Camera,
  Alert, Trash, Copy, FileText, Receipt, Play, MapPin, Clipboard,
} from '../icons';
import { Carrousel, Lightbox } from './Photos';
import PhoneInput from './PhoneInput';

const fmt = (n) => new Intl.NumberFormat('fr-FR').format(Math.round(Number(n) || 0)) + ' FCFA';

const fmtDate = (d) => {
  if (!d) return '—';
  const dt = new Date(d);
  if (Number.isNaN(dt.getTime())) return '—';
  return dt.toLocaleDateString('fr-FR');
};
const fmtDateTime = (d) => {
  if (!d) return '—';
  const dt = new Date(d);
  if (Number.isNaN(dt.getTime())) return '—';
  return dt.toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
};
const dureeLabel = (v, u) => {
  if (!v || !u) return 'Non définie';
  const n = Number(v);
  if (u === 'mois') return `${n} mois`;
  return `${n} jour${n > 1 ? 's' : ''}`;
};
const statutDelaiMeta = (s) => ({
  non_planifie: { label: 'Non planifié', cls: 'bg-gray-100 text-gray-700' },
  dans_les_temps: { label: 'Dans les temps', cls: 'bg-emerald-100 text-emerald-800' },
  a_risque: { label: 'À surveiller', cls: 'bg-amber-100 text-amber-800' },
  en_retard: { label: 'En retard', cls: 'bg-red-100 text-red-700' },
  termine_en_avance: { label: 'Terminé en avance', cls: 'bg-emerald-100 text-emerald-800' },
  termine_a_temps: { label: 'Terminé à temps', cls: 'bg-emerald-100 text-emerald-800' },
  termine_en_retard: { label: 'Terminé en retard', cls: 'bg-red-100 text-red-700' },
  termine: { label: 'Terminé', cls: 'bg-emerald-100 text-emerald-800' },
}[s] || { label: 'Non planifié', cls: 'bg-gray-100 text-gray-700' });

export default function ChecklistChantier({ chantier, user, onBack, onOpenDevis, onOpenFactures }) {
  const [detail, setDetail] = useState(null);
  const [loading, setLoading] = useState(true);
  const [onglet, setOnglet] = useState('checklists');
  const [equipeFiltre, setEquipeFiltre] = useState('');
  const [err, setErr] = useState('');
  const [toast, setToast] = useState('');
  const [busy, setBusy] = useState(false);

  // Ajouter étape
  const [nouvelleEtape, setNouvelleEtape] = useState('');
  const [etapeEquipeId, setEtapeEquipeId] = useState('');
  const [etapePriorite, setEtapePriorite] = useState('normale');
  const [etapeDesc, setEtapeDesc] = useState('');
  const [etapePhotos, setEtapePhotos] = useState([]);
  const [showAddEtape, setShowAddEtape] = useState(false);

  // Ajouter équipe
  const [nouvelleEquipeNom, setNouvelleEquipeNom] = useState('');
  const [nouvelleEquipeSpec, setNouvelleEquipeSpec] = useState('');
  const [showAddEquipe, setShowAddEquipe] = useState(false);

  // Invitation technicien / travailleur
  const [showInvite, setShowInvite] = useState(false);
  const [invNom, setInvNom] = useState('');
  const [invTel, setInvTel] = useState('');
  const [invEquipeId, setInvEquipeId] = useState('');
  const [invRole, setInvRole] = useState('technicien');
  const [invLancer, setInvLancer] = useState(true);
  const [dernierLienInvite, setDernierLienInvite] = useState('');

  // Note / photos multiples sur étape
  const [tacheNote, setTacheNote] = useState(null);
  const [noteTxt, setNoteTxt] = useState('');
  const [notePhotos, setNotePhotos] = useState([]);
  const [lightboxState, setLightboxState] = useState(null);
  const [uploading, setUploading] = useState(false);

  // Journal terrain / signalement
  const [sigType, setSigType] = useState('avancement');
  const [sigTitre, setSigTitre] = useState('');
  const [sigDesc, setSigDesc] = useState('');
  const [sigEquipeId, setSigEquipeId] = useState('');
  const [sigPhotos, setSigPhotos] = useState([]);
  const [sigVeille, setSigVeille] = useState(true);

  // Planning
  const [editMarge, setEditMarge] = useState('0');
  const [editEquipePlan, setEditEquipePlan] = useState(null); // {id, nom, specialite, duree_valeur, duree_unite}

  // Modal clôture
  const [showCloture, setShowCloture] = useState(false);
  const [clotureTitre, setClotureTitre] = useState('');
  const [clotureDesc, setClotureDesc] = useState('');
  const [cloturePhotos, setCloturePhotos] = useState([]);
  const [nePasPartagerVeille, setNePasPartagerVeille] = useState(false);

  const notifier = (t) => {
    setToast(t);
    setTimeout(() => setToast(''), 3200);
  };

  const charger = useCallback(async () => {
    setErr('');
    try {
      const d = await appel(`/api/chantiers/${chantier.id}`);
      setDetail(d);
      setEditMarge(String(d.marge_imprevu_jours ?? 0));
      setClotureTitre((prev) => prev || `Réalisation : ${d.titre}`);
      setClotureDesc((prev) => prev || d.description || '');
      if (d.equipes && d.equipes.length > 0) {
        setInvEquipeId((prev) => prev || String(d.equipes[0].id));
      }
      // Un responsable ne peut ajouter d'étapes qu'à sa propre équipe : il faut
      // pré-sélectionner la sienne, pas la première équipe du chantier.
      if (d.mon_role === 'responsable' && d.mon_equipe_id) {
        setEtapeEquipeId(String(d.mon_equipe_id));
      } else if (d.equipes && d.equipes.length > 0) {
        setEtapeEquipeId((prev) => prev || String(d.equipes[0].id));
      }
      if (!['chef', 'co_chef'].includes(d.mon_role) && d.mon_equipe_id) {
        setEquipeFiltre((prev) => (prev === '' ? String(d.mon_equipe_id) : prev));
      }
    } catch (e) {
      setErr(msg(e));
    }
    setLoading(false);
  }, [chantier.id]);

  useEffect(() => { charger(); }, [charger]);

  const estChef = detail?.mon_role === 'chef';
  const estCoChef = detail?.mon_role === 'co_chef';
  // Gestion (étapes, membres, invitations, planning) : chef ou co-chef.
  const estGestion = estChef || estCoChef;
  const estResponsable = detail?.mon_role === 'responsable';
  const peutGererEtapes = estGestion || estResponsable;
  const roleChantierLabel = (r) =>
    r === 'co_chef' ? "Co-chef d'équipe" : r === 'responsable' ? "Responsable d'équipe" : 'Technicien';
  const estCloture = detail?.statut === 'cloture';
  const v = vocabTerrain(detail ? { type_metier: detail.type_metier, role_personnalise: detail.chef_role_personnalise || user?.role_personnalise } : user);

  const toggleTache = async (t) => {
    if (estCloture) return;
    setErr('');
    const next = !t.est_coche;
    try {
      await post(`/api/taches/${t.id}/toggle`, { est_coche: next }, 'PUT');
      await charger();
    } catch (e) {
      setErr(msg(e));
    }
  };

  const ajouterEtape = async (e) => {
    e.preventDefault();
    if (!nouvelleEtape.trim() || busy) return;
    if (estResponsable && !detail.mon_equipe_id) {
      return setErr("Tu n'es rattaché à aucune équipe sur ce chantier. Demande au chef de t'assigner une équipe.");
    }
    setBusy(true);
    setErr('');
    try {
      await post(`/api/chantiers/${detail.id}/taches`, {
        nom: nouvelleEtape.trim(),
        description: etapeDesc.trim() || null,
        // Sécurité doublée côté client : un responsable ne cible jamais une autre équipe.
        equipe_id: estResponsable ? detail.mon_equipe_id : (etapeEquipeId ? Number(etapeEquipeId) : null),
        priorite: etapePriorite,
        photos: etapePhotos,
      });
      setNouvelleEtape('');
      setEtapeDesc('');
      setEtapePhotos([]);
      setShowAddEtape(false);
      if (!etapeEquipeId) setEquipeFiltre('general');
      await charger();
      notifier('Étape ajoutée à la checklist');
    } catch (e2) {
      setErr(msg(e2));
    }
    setBusy(false);
  };

  const supprimerEtape = async (id) => {
    if (!window.confirm('Supprimer cette étape ?')) return;
    try {
      await appel(`/api/taches/${id}`, { method: 'DELETE' });
      await charger();
    } catch (e) {
      setErr(msg(e));
    }
  };

  const ajouterEquipe = async (e) => {
    e.preventDefault();
    if (!nouvelleEquipeNom.trim() || busy) return;
    setBusy(true);
    setErr('');
    try {
      const eq = await post(`/api/chantiers/${detail.id}/equipes`, {
        nom: nouvelleEquipeNom.trim(),
        specialite: nouvelleEquipeSpec.trim() || null,
      });
      setNouvelleEquipeNom('');
      setNouvelleEquipeSpec('');
      setShowAddEquipe(false);
      setEtapeEquipeId(String(eq.id));
      setInvEquipeId(String(eq.id));
      await charger();
      notifier(`Équipe « ${eq.nom} » créée`);
    } catch (e2) {
      setErr(msg(e2));
    }
    setBusy(false);
  };

  const inviter = async (e, sansNumero = false) => {
    if (e) e.preventDefault();
    if (busy) return;
    if (!sansNumero && !invTel.trim()) return setErr('Indique le numéro ou génère un lien direct.');
    setBusy(true);
    setErr('');
    try {
      const res = await post(`/api/chantiers/${detail.id}/inviter`, {
        nom: invNom.trim() || null,
        telephone: sansNumero ? '' : invTel.trim(),
        equipe_id: invEquipeId ? Number(invEquipeId) : null,
        role_chantier: invRole,
        generer_lien: sansNumero,
        lancer_execution: invLancer,
      });
      const lien = urlPartage({ invite: res.invite_token });
      setDernierLienInvite(lien);
      setInvNom('');
      setInvTel('');
      await charger();
      notifier(res.statut === 'actif' ? 'Membre ajouté au chantier' : 'Invitation créée ! Partage le lien');
    } catch (e2) {
      setErr(msg(e2));
    }
    setBusy(false);
  };

  const changerRoleMembre = async (membreId, role) => {
    try {
      await post(`/api/chantiers/${detail.id}/membres/${membreId}`, { role_chantier: role }, 'PUT');
      await charger();
      notifier(`Rôle mis à jour : ${roleChantierLabel(role)}`);
    } catch (e) {
      setErr(msg(e));
    }
  };

  const changerEquipeMembre = async (membreId, equipeId) => {
    try {
      await post(`/api/chantiers/${detail.id}/membres/${membreId}`, {
        equipe_id: equipeId ? Number(equipeId) : null,
      }, 'PUT');
      await charger();
    } catch (e) {
      setErr(msg(e));
    }
  };

  const retirerMembre = async (membreId) => {
    if (!window.confirm('Retirer ce membre du chantier ?')) return;
    try {
      await appel(`/api/chantiers/${detail.id}/membres/${membreId}`, { method: 'DELETE' });
      await charger();
    } catch (e) {
      setErr(msg(e));
    }
  };

  const lancerChantier = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await post(`/api/chantiers/${detail.id}/lancer`, {});
      await charger();
      notifier('Exécution du chantier lancée !');
    } catch (e) {
      setErr(msg(e));
    }
    setBusy(false);
  };

  const togglePublic = async () => {
    try {
      const res = await post(`/api/chantiers/${detail.id}/partage`, { est_public: !detail.est_public }, 'PUT');
      setDetail((d) => ({ ...d, est_public: res.est_public, share_code: res.share_code }));
      notifier(res.est_public ? 'Chantier ouvert au partage public' : 'Chantier passé en privé');
    } catch (e) {
      setErr(msg(e));
    }
  };

  const partagerChantier = async () => {
    try {
      let code = detail.share_code;
      if (!detail.est_public && estChef) {
        const res = await post(`/api/chantiers/${detail.id}/partage`, { est_public: true }, 'PUT');
        code = res.share_code;
        setDetail((d) => ({ ...d, est_public: true, share_code: code }));
      }
      const r = await partagerLien({
        titre: detail.titre,
        texte: `${v.Projet} « ${detail.titre} » (${detail.pourcentage}% accompli) sur ArtiPro`,
        url: urlPartage({ chantier: code || detail.id }),
      });
      if (r === 'copie') notifier(`Lien public ${v.duProjet} copié`);
    } catch (e) {
      setErr(msg(e));
    }
  };

  const uploadImages = async (files, setter, max = 5, current = []) => {
    const arr = Array.from(files || []).slice(0, max - current.length);
    if (!arr.length) return;
    setUploading(true);
    setErr('');
    try {
      const urls = [];
      for (const f of arr) urls.push(await envoyerPhoto(f));
      setter((p) => [...p, ...urls]);
    } catch (e) {
      setErr(msg(e));
    }
    setUploading(false);
  };

  const sauverNoteTache = async (e) => {
    e.preventDefault();
    if (!tacheNote || busy) return;
    setBusy(true);
    try {
      await post(`/api/taches/${tacheNote.id}/toggle`, {
        est_coche: tacheNote.est_coche,
        note_terrain: noteTxt,
        photos: notePhotos,
      }, 'PUT');
      setTacheNote(null);
      setNoteTxt('');
      setNotePhotos([]);
      await charger();
      notifier('Note et photos enregistrées');
    } catch (e2) {
      setErr(msg(e2));
    }
    setBusy(false);
  };

  const publierSignalement = async (e) => {
    e.preventDefault();
    if (!sigTitre.trim() || busy) return;
    setBusy(true);
    setErr('');
    try {
      await post(`/api/chantiers/${detail.id}/signalements`, {
        type: sigType,
        titre: sigTitre.trim(),
        description: sigDesc.trim() || null,
        equipe_id: sigEquipeId ? Number(sigEquipeId) : null,
        photos: sigPhotos,
        publier_veille: sigVeille,
      });
      setSigTitre('');
      setSigDesc('');
      setSigPhotos([]);
      await charger();
      notifier(sigVeille ? 'Publié sur le chantier et la veille sectorielle' : 'Journal terrain mis à jour');
    } catch (e2) {
      setErr(msg(e2));
    }
    setBusy(false);
  };

  const toggleResolu = async (s) => {
    try {
      await post(`/api/signalements/${s.id}/resoudre`, { resolu: !s.resolu }, 'PUT');
      await charger();
    } catch (e) {
      setErr(msg(e));
    }
  };

  const sauverMarge = async (e) => {
    e.preventDefault();
    if (!estGestion || busy) return;
    setBusy(true);
    setErr('');
    try {
      await post(`/api/chantiers/${detail.id}`, { marge_imprevu_jours: Math.max(0, parseInt(editMarge || '0', 10) || 0) }, 'PUT');
      await charger();
      notifier('Marge imprévus mise à jour');
    } catch (e2) {
      setErr(msg(e2));
    }
    setBusy(false);
  };

  const supprimerEquipe = async (eq) => {
    if (!window.confirm(`Supprimer l'équipe « ${eq.nom} » ?\n\nSes étapes seront conservées dans « Général » et ses membres deviendront sans équipe.`)) return;
    try {
      await appel(`/api/equipes/${eq.id}`, { method: 'DELETE' });
      if (String(equipeFiltre) === String(eq.id)) setEquipeFiltre('');
      await charger();
      notifier(`Équipe « ${eq.nom} » supprimée`);
    } catch (e) {
      setErr(msg(e));
    }
  };

  const ouvrirEditionPlanningEquipe = (eq) => {
    setEditEquipePlan({
      id: eq.id,
      nom: eq.nom || '',
      specialite: eq.specialite || '',
      duree_valeur: eq.duree_prevue_valeur ?? '',
      duree_unite: eq.duree_prevue_unite || 'jours',
    });
  };

  const sauverPlanningEquipe = async (e) => {
    e.preventDefault();
    if (!editEquipePlan || busy) return;
    setBusy(true);
    setErr('');
    try {
      const dureeValeur = editEquipePlan.duree_valeur === '' ? null : Math.max(1, parseInt(editEquipePlan.duree_valeur, 10) || 0);
      await post(`/api/equipes/${editEquipePlan.id}`, {
        nom: editEquipePlan.nom.trim(),
        specialite: editEquipePlan.specialite.trim() || null,
        duree_valeur: dureeValeur,
        duree_unite: dureeValeur ? (editEquipePlan.duree_unite || 'jours') : null,
      }, 'PUT');
      setEditEquipePlan(null);
      await charger();
      notifier('Planning équipe mis à jour');
    } catch (e2) {
      setErr(msg(e2));
    }
    setBusy(false);
  };

  const ouvrirModalCloture = () => {
    setCloturePhotos(listePhotos(detail.photos).slice(0, 5));
    setNePasPartagerVeille(false);
    setShowCloture(true);
  };

  const validerCloture = async () => {
    if (busy) return;
    setBusy(true);
    setErr('');
    try {
      await post(`/api/chantiers/${detail.id}/cloture`, {
        titre: clotureTitre.trim() || `Réalisation : ${detail.titre}`,
        description: clotureDesc.trim() || 'Chantier achevé avec succès.',
        photos: cloturePhotos,
        ne_pas_partager_veille: nePasPartagerVeille,
        est_public: true,
      });
      setShowCloture(false);
      onBack();
    } catch (e) {
      setErr(msg(e));
    }
    setBusy(false);
  };

  if (loading || !detail) {
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col">
        <header className="bg-slate-900 text-white px-4 py-3 flex items-center gap-3">
          <button onClick={onBack} className="p-1"><ArrowLeft size={22} /></button>
          <span className="font-bold">Chantier</span>
        </header>
        <p className="text-center text-gray-500 py-12">{err || 'Chargement du mode terrain...'}</p>
      </div>
    );
  }

  const pct = estCloture ? 100 : Math.min(99, detail.pourcentage);
  const equipes = detail.equipes || [];
  // Une seule équipe à la fois : on choisit d'abord l'équipe, puis on voit ses étapes.
  const tachesAffichees = [];
  if (equipeFiltre === 'general') {
    (detail.taches_sans_equipe || []).forEach((t) => tachesAffichees.push({ ...t, equipe_nom: 'Général' }));
  } else if (equipeFiltre) {
    equipes.forEach((eq) => {
      if (String(equipeFiltre) === String(eq.id)) {
        eq.taches.forEach((t) => tachesAffichees.push({ ...t, equipe_nom: eq.nom }));
      }
    });
  }

  const inp = 'w-full border border-gray-300 rounded-xl px-3 py-2.5 text-sm bg-white focus:outline-none focus:border-blue-600';

  return (
    <div className="min-h-screen bg-slate-50 pb-24">
      {/* Header immersif terrain */}
      <header className="bg-slate-900 text-white sticky top-0 z-20 shadow-md">
        <div className="max-w-xl mx-auto px-4 py-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <button onClick={onBack} className="p-1.5 rounded-full hover:bg-white/10 shrink-0" aria-label="Retour">
              <ArrowLeft size={22} />
            </button>
            <div className="min-w-0">
              <h1 className="font-extrabold text-base leading-tight truncate">{detail.titre}</h1>
              <p className="text-xs text-slate-300 flex items-center gap-2 truncate">
                <span>{labelMetier(detail.type_metier)}</span>
                {detail.localisation && <span className="inline-flex items-center gap-0.5"><MapPin size={11} /> {detail.localisation}</span>}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {(estChef || detail.est_public) && (
              <button
                onClick={partagerChantier}
                className="bg-white/10 hover:bg-white/20 text-white px-2.5 py-1.5 rounded-xl text-xs font-bold inline-flex items-center gap-1"
              >
                <Share size={14} /> Partager
              </button>
            )}
          </div>
        </div>

        {/* Barre de progression globale */}
        <div className="bg-slate-800/80 px-4 py-2.5 border-t border-white/10">
          <div className="max-w-xl mx-auto space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <div className="flex items-center gap-2">
                <span className={`font-bold px-2 py-0.5 rounded-full ${
                  estCloture ? 'bg-emerald-500/20 text-emerald-300' : detail.statut === 'en_preparation' ? 'bg-amber-500/20 text-amber-300' : 'bg-blue-500/20 text-blue-200'
                }`}>
                  {estCloture ? 'Terminé' : detail.statut === 'en_preparation' ? 'En préparation' : 'En cours'}
                </span>
                <span className="text-slate-300 font-medium">
                  {detail.taches_faites}/{detail.total_taches} étapes
                </span>
              </div>
              <span className="font-black text-sm text-amber-300">{pct}%</span>
            </div>
            <div className="w-full bg-slate-700 rounded-full h-2 overflow-hidden">
              <div className={`h-2 rounded-full transition-all duration-300 ${estCloture ? 'bg-emerald-400' : 'bg-amber-400'}`} style={{ width: `${pct}%` }} />
            </div>
            {detail.a_cloturer && (
              <div className="flex items-center justify-between text-[11px] text-slate-300 pt-0.5">
                <span>Toutes les étapes sont faites.</span>
                <span className="font-bold px-1.5 py-0.5 rounded bg-amber-100 text-amber-900">À clôturer par le chef</span>
              </div>
            )}
            {detail.planning?.date_fin_prevue && (
              <div className="flex items-center justify-between text-[11px] text-slate-300 pt-0.5">
                <span>Livraison prévue : <span className="font-semibold text-white">{fmtDate(detail.planning.date_fin_prevue)}</span>{detail.planning.marge_imprevu_jours ? ` (dont ${detail.planning.marge_imprevu_jours}j imprévus)` : ''}</span>
                <span className={`font-bold px-1.5 py-0.5 rounded ${statutDelaiMeta(detail.planning.statut_delai).cls}`}>{statutDelaiMeta(detail.planning.statut_delai).label}</span>
              </div>
            )}
          </div>
        </div>

        {/* Onglets */}
        <div className="bg-white text-gray-600 border-b border-gray-200">
          <div className="max-w-xl mx-auto flex">
            {[
              ['checklists', 'Checklists'],
              ['terrain', `Terrain (${detail.signalements.length})`],
              ['equipes', `Équipes (${equipes.length})`],
              ['journal', `Récap (${(detail.journal || []).length})`],
              ['docs', `Docs (${detail.devis.length + detail.factures.length})`],
            ].map(([id, label]) => (
              <button
                key={id}
                onClick={() => setOnglet(id)}
                className={`flex-1 py-2.5 text-xs font-extrabold border-b-2 transition-colors ${
                  onglet === id ? 'border-blue-700 text-blue-800 bg-blue-50/40' : 'border-transparent text-gray-500'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </header>

      <main className="max-w-xl mx-auto p-4 space-y-3">
        {toast && <div className="bg-emerald-600 text-white text-xs font-bold px-3.5 py-2.5 rounded-xl flex items-center gap-2"><Check size={16} /> {toast}</div>}
        {err && <p className="text-sm text-red-600 font-medium bg-red-50 px-3 py-2 rounded-xl">{err}</p>}

        {/* Bannière action chef si préparation ou partage */}
        {estGestion && detail.statut === 'en_preparation' && (
          <div className="bg-amber-50 border border-amber-200 rounded-2xl p-3.5 flex items-center justify-between gap-3">
            <div>
              <p className="font-bold text-amber-950 text-sm">Chantier en préparation</p>
              <p className="text-xs text-amber-800">Définis les étapes et invite ton équipe pour lancer l'exécution.</p>
            </div>
            <button onClick={lancerChantier} disabled={busy} className="shrink-0 bg-amber-500 text-slate-950 font-extrabold text-xs px-3.5 py-2 rounded-xl inline-flex items-center gap-1">
              <Play size={14} /> Lancer
            </button>
          </div>
        )}

        {/* ONGLET 1 : CHECKLISTS PAR ÉQUIPE */}
        {onglet === 'checklists' && (
          <div className="space-y-3">
            {/* Sélecteur d'équipe */}
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
              {equipes.map((eq) => (
                <button
                  key={eq.id}
                  onClick={() => {
                    setEquipeFiltre(String(eq.id));
                    // Un responsable garde son équipe dans le formulaire d'étape, même
                    // s'il consulte la checklist d'une autre équipe.
                    if (!estResponsable) setEtapeEquipeId(String(eq.id));
                  }}
                  className={`px-3 py-1.5 rounded-full text-xs font-bold whitespace-nowrap ${
                    String(equipeFiltre) === String(eq.id)
                      ? 'bg-blue-700 text-white'
                      : detail.mon_equipe_id === eq.id
                        ? 'bg-blue-50 border border-blue-300 text-blue-800'
                        : 'bg-white border border-gray-200 text-gray-700'
                  }`}
                >
                  {eq.nom} · {eq.pourcentage}%
                </button>
              ))}
              {(detail.taches_sans_equipe || []).length > 0 && (
                <button
                  onClick={() => setEquipeFiltre('general')}
                  className={`px-3 py-1.5 rounded-full text-xs font-bold whitespace-nowrap ${
                    equipeFiltre === 'general' ? 'bg-slate-900 text-white' : 'bg-white border border-gray-200 text-gray-700'
                  }`}
                >
                  Général ({(detail.taches_sans_equipe || []).length})
                </button>
              )}
            </div>

            {!equipeFiltre && (
              <div className="bg-white border border-gray-200 rounded-2xl p-6 text-center text-sm text-gray-500">
                Choisis d'abord une équipe ci-dessus pour voir ses étapes.
              </div>
            )}

            {peutGererEtapes && !estCloture && (
              <div className="flex gap-2">
                <button
                  onClick={() => setShowAddEtape(!showAddEtape)}
                  className="flex-1 bg-blue-700 text-white font-bold text-xs py-2.5 px-3 rounded-xl inline-flex items-center justify-center gap-1.5"
                >
                  <Plus size={15} /> Nouvelle étape
                </button>
                <button
                  onClick={() => { setShowInvite(true); setOnglet('equipes'); }}
                  className="bg-white border border-gray-300 text-gray-800 font-bold text-xs py-2.5 px-3 rounded-xl inline-flex items-center justify-center gap-1.5"
                >
                  <UserPlus size={15} /> Inviter
                </button>
              </div>
            )}

            {showAddEtape && peutGererEtapes && (
              <form onSubmit={ajouterEtape} className="bg-white border border-blue-200 rounded-2xl p-4 space-y-2.5 shadow-sm">
                <p className="text-xs font-extrabold uppercase tracking-wider text-blue-800">Définir une étape de travail</p>
            <input className={inp} placeholder={`Nom de l'étape (ex : ${v.exempleEtape})`} value={nouvelleEtape} onChange={(e) => setNouvelleEtape(e.target.value)} required />
                <div className="grid grid-cols-2 gap-2">
                  <select className={inp} value={etapeEquipeId} onChange={(e) => setEtapeEquipeId(e.target.value)}>
                    {estGestion && <option value="">Général (aucune équipe)</option>}
                    {equipes
                      .filter((eq) => estGestion || (estResponsable && eq.id === detail.mon_equipe_id))
                      .map((eq) => <option key={eq.id} value={eq.id}>{eq.nom}</option>)}
                  </select>
                  <select className={inp} value={etapePriorite} onChange={(e) => setEtapePriorite(e.target.value)}>
                    <option value="normale">Priorité normale</option>
                    <option value="urgente">Urgente</option>
                    <option value="basse">Secondaire</option>
                  </select>
                </div>
                <textarea className={inp} rows={2} placeholder="Consigne technique (facultatif)" value={etapeDesc} onChange={(e) => setEtapeDesc(e.target.value)} />
                <div className="flex flex-wrap gap-2">
                  {etapePhotos.map((u, idx) => (
                    <div key={u} className="relative">
                      <img src={imgUrl(u)} alt="" className="w-16 h-16 object-cover rounded-xl" />
                      <button type="button" onClick={() => setEtapePhotos(etapePhotos.filter((_, j) => j !== idx))} className="absolute -top-1 -right-1 bg-black text-white rounded-full w-5 h-5 flex items-center justify-center"><Close size={12} /></button>
                    </div>
                  ))}
                  {etapePhotos.length < 10 && (
                    <label className="w-16 h-16 border-2 border-dashed border-blue-300 rounded-xl flex flex-col items-center justify-center text-blue-700 text-[10px] font-bold cursor-pointer">
                      <Camera size={16} />
                      <span>{uploading ? '...' : 'Photos'}</span>
                      <input type="file" accept="image/*" multiple className="hidden" onChange={(e) => { uploadImages(e.target.files, setEtapePhotos, 10, etapePhotos); e.target.value = ''; }} disabled={uploading} />
                    </label>
                  )}
                </div>
                <div className="flex gap-2">
                  <button type="button" onClick={() => setShowAddEtape(false)} className="px-4 py-2 rounded-xl bg-gray-100 text-gray-700 text-xs font-bold">Annuler</button>
                  <button type="submit" disabled={busy || uploading} className="flex-1 py-2 rounded-xl bg-blue-700 text-white text-xs font-bold">Ajouter à la checklist</button>
                </div>
              </form>
            )}

            {equipeFiltre && !tachesAffichees.length && (
              <div className="bg-white border border-gray-200 rounded-2xl p-6 text-center text-sm text-gray-500">
                Aucune étape dans cette équipe pour le moment.
              </div>
            )}

            <div className="space-y-2">
              {tachesAffichees.map((t) => {
                const photosTache = listePhotos(t.photos && t.photos.length ? t.photos : (t.photo_url ? [t.photo_url] : []));
                // Seule l'équipe concernée (ou le chef) peut valider/décocher une étape.
                const bloque = !estGestion && t.equipe_id && detail.mon_equipe_id && detail.mon_equipe_id !== t.equipe_id;
                return (
                <div key={t.id} className={`bg-white border rounded-2xl p-3.5 transition-colors ${t.est_coche ? 'border-emerald-200 bg-emerald-50/30' : 'border-gray-200'}`}>
                  <div className="flex items-start gap-3">
                    <button
                      type="button"
                      disabled={estCloture || bloque}
                      onClick={() => toggleTache(t)}
                      title={bloque ? "Cette étape appartient à la checklist d'une autre équipe" : undefined}
                      className={`mt-0.5 w-7 h-7 shrink-0 rounded-lg border-2 flex items-center justify-center transition-colors ${
                        bloque ? 'opacity-40 cursor-not-allowed border-gray-200 bg-gray-50' :
                        t.est_coche
                          ? 'bg-emerald-600 border-emerald-600 text-white'
                          : 'border-gray-300 bg-white active:border-blue-600'
                      }`}
                      aria-label={t.est_coche ? 'Décocher étape' : 'Valider étape'}
                    >
                      {t.est_coche && <Check size={16} />}
                    </button>

                    <div className="flex-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5 mb-0.5">
                        <span className="text-[11px] font-bold px-2 py-0.5 rounded bg-slate-100 text-slate-700">{t.equipe_nom}</span>
                        {t.priorite === 'urgente' && <span className="text-[11px] font-bold px-2 py-0.5 rounded bg-red-100 text-red-700">Urgent</span>}
                        {photosTache.length > 0 && (
                          <span className="text-[11px] font-bold px-2 py-0.5 rounded bg-blue-50 text-blue-700">
                            {photosTache.length} photo{photosTache.length > 1 ? 's' : ''}
                          </span>
                        )}
                      </div>
                      <p className={`font-bold text-sm ${t.est_coche ? 'line-through text-gray-400' : 'text-gray-900'}`}>{t.nom}</p>
                      {t.description && <p className="text-xs text-gray-600 mt-0.5">{t.description}</p>}
                      {t.note_terrain && (
                        <p className="text-xs text-blue-900 bg-blue-50 rounded-lg px-2.5 py-1.5 mt-1.5">
                          Note terrain : {t.note_terrain}
                        </p>
                      )}
                      {photosTache.length > 0 && (
                        <div className="mt-2 flex gap-2 overflow-x-auto pb-1">
                          {photosTache.map((u, idx) => (
                            <img
                              key={`${u}-${idx}`}
                              src={imgUrl(u)}
                              alt=""
                              onClick={() => setLightboxState({ photos: photosTache, debut: idx })}
                              className="h-24 w-28 shrink-0 object-cover rounded-xl border border-gray-200 cursor-pointer"
                            />
                          ))}
                        </div>
                      )}
                      {t.est_coche && t.complete_par_nom && (
                        <p className="text-[11px] text-emerald-700 mt-1 font-medium">
                          Validé par {t.complete_par_nom}{t.complete_at ? ` · ${fmtDateHeure(t.complete_at)}` : ''}
                        </p>
                      )}
                    </div>

                    <div className="flex flex-col gap-1 shrink-0">
                      {!estCloture && (
                        <button
                          onClick={() => { setTacheNote(t); setNoteTxt(t.note_terrain || ''); setNotePhotos(photosTache); }}
                          className="p-1.5 rounded-lg text-gray-400 hover:text-blue-700 hover:bg-blue-50"
                          title="Ajouter note / photos terrain"
                          aria-label="Note et photos terrain"
                        >
                          <Camera size={16} />
                        </button>
                      )}
                      {estGestion && !estCloture && (
                        <button
                          onClick={() => supprimerEtape(t.id)}
                          className="p-1.5 rounded-lg text-gray-400 hover:text-red-600 hover:bg-red-50"
                          aria-label="Supprimer étape"
                        >
                          <Trash size={15} />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
                );
              })}
            </div>

            {estChef && !estCloture && (
              <div className="pt-2 space-y-2">
                <button
                  onClick={ouvrirModalCloture}
                  className="w-full bg-emerald-600 text-white font-extrabold py-3.5 rounded-xl shadow-sm active:bg-emerald-700"
                >
                  Valider et terminer {v.ceProjet}
                </button>
                <div className="flex items-center justify-between bg-white border border-gray-200 rounded-xl px-3.5 py-2.5">
                  <div>
                    <p className="text-xs font-bold text-gray-800">Visibilité publique {v.duProjet}</p>
                    <p className="text-[11px] text-gray-500">Partager le lien pendant {v.leProjet} & recevoir des étoiles</p>
                  </div>
                  <button
                    onClick={togglePublic}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold ${detail.est_public ? 'bg-indigo-100 text-indigo-800' : 'bg-gray-100 text-gray-700'}`}
                  >
                    {detail.est_public ? 'Public' : 'Privé'}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* ONGLET 2 : JOURNAL TERRAIN & SIGNALEMENTS */}
        {onglet === 'terrain' && (
          <div className="space-y-4">
            <form onSubmit={publierSignalement} className="bg-white border border-gray-200 rounded-2xl p-4 space-y-3 shadow-sm">
              <h3 className="font-extrabold text-gray-900 text-sm">Publier ce que tu fais sur le terrain</h3>
              <div className="grid grid-cols-3 gap-1.5">
                {[
                  ['avancement', 'Avancement'],
                  ['probleme', 'Problème'],
                  ['materiel', 'Matériel'],
                ].map(([v, l]) => (
                  <button
                    key={v}
                    type="button"
                    onClick={() => setSigType(v)}
                    className={`py-2 rounded-xl text-xs font-bold border ${
                      sigType === v ? 'bg-slate-900 text-white border-slate-900' : 'bg-gray-50 text-gray-700 border-gray-200'
                    }`}
                  >
                    {l}
                  </button>
                ))}
              </div>
              <input className={inp} placeholder={`Titre (ex : ${v.exempleSignalement})`} value={sigTitre} onChange={(e) => setSigTitre(e.target.value)} required />
              <textarea className={inp} rows={2} placeholder="Détails, observations, avancement..." value={sigDesc} onChange={(e) => setSigDesc(e.target.value)} />
              {equipes.length > 0 && (
                <select className={inp} value={sigEquipeId} onChange={(e) => setSigEquipeId(e.target.value)}>
                  <option value="">Équipe concernée (facultatif)</option>
                  {equipes.map((eq) => <option key={eq.id} value={eq.id}>{eq.nom}</option>)}
                </select>
              )}

              <div className="flex flex-wrap gap-2">
                {sigPhotos.map((u, idx) => (
                  <div key={u} className="relative">
                    <img src={imgUrl(u)} alt="" className="w-16 h-16 object-cover rounded-xl" />
                    <button type="button" onClick={() => setSigPhotos(sigPhotos.filter((_, j) => j !== idx))} className="absolute -top-1 -right-1 bg-black text-white rounded-full w-5 h-5 flex items-center justify-center">
                      <Close size={12} />
                    </button>
                  </div>
                ))}
                {sigPhotos.length < 5 && (
                  <label className="w-16 h-16 border-2 border-dashed border-blue-300 rounded-xl flex flex-col items-center justify-center text-blue-700 text-[10px] font-bold cursor-pointer">
                    <Camera size={18} />
                    <span>{uploading ? '...' : 'Photo'}</span>
                    <input type="file" accept="image/*" multiple className="hidden" onChange={(e) => { uploadImages(e.target.files, setSigPhotos, 5, sigPhotos); e.target.value = ''; }} disabled={uploading} />
                  </label>
                )}
              </div>

              <label className="flex items-center gap-2 text-xs font-semibold text-gray-700">
                <input type="checkbox" checked={sigVeille} onChange={(e) => setSigVeille(e.target.checked)} className="w-4 h-4 accent-blue-700" />
                Publier aussi dans la veille sectorielle
              </label>

              <button type="submit" disabled={busy || uploading} className="w-full bg-blue-700 text-white font-bold py-2.5 rounded-xl text-sm disabled:opacity-60">
                {busy ? 'Publication...' : 'Publier'}
              </button>
            </form>

            {detail.signalements.map((s) => (
              <div key={s.id} className="bg-white border border-gray-200 rounded-2xl overflow-hidden shadow-sm">
                <div className="p-3.5 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${
                      s.type === 'probleme' ? (s.resolu ? 'bg-emerald-100 text-emerald-700' : 'bg-red-100 text-red-700')
                        : s.type === 'materiel' ? 'bg-amber-100 text-amber-800' : 'bg-blue-100 text-blue-800'
                    }`}>
                      {s.type === 'probleme' ? (s.resolu ? 'Problème résolu' : 'Problème') : s.type === 'materiel' ? 'Matériel' : 'Avancement'}
                    </span>
                    <span className="text-xs text-gray-500">{fmtDateHeure(s.created_at)}</span>
                  </div>
                  <h4 className="font-bold text-gray-900 text-sm">{s.titre}</h4>
                  {s.description && <p className="text-sm text-gray-700 whitespace-pre-line">{s.description}</p>}
                  <p className="text-xs text-gray-500">
                    Par {s.auteur_nom}{s.equipe_nom ? ` · ${s.equipe_nom}` : ''}
                  </p>
                  {s.type === 'probleme' && (estChef || s.auteur_id === user?.id) && (
                    <button onClick={() => toggleResolu(s)} className="text-xs font-bold text-blue-700">
                      {s.resolu ? 'Rouvrir le problème' : 'Marquer comme résolu'}
                    </button>
                  )}
                </div>
                <Carrousel photos={listePhotos(s.photos)} />
              </div>
            ))}
          </div>
        )}

        {/* ONGLET 3 : ÉQUIPES & INVITATIONS */}
        {onglet === 'equipes' && (
          <div className="space-y-4">
            {(estGestion || estChef) && !estCloture && (
              <div className="flex gap-2">
                {estGestion && (
                  <button
                    onClick={() => setShowInvite(!showInvite)}
                    className="flex-1 bg-blue-700 text-white font-bold text-xs py-2.5 px-3 rounded-xl inline-flex items-center justify-center gap-1.5"
                  >
                    <UserPlus size={15} /> Inviter un travailleur
                  </button>
                )}
                {estChef && (
                  <button
                    onClick={() => setShowAddEquipe(!showAddEquipe)}
                    className="bg-white border border-gray-300 text-gray-800 font-bold text-xs py-2.5 px-3 rounded-xl inline-flex items-center justify-center gap-1.5"
                  >
                    <Plus size={15} /> Créer une équipe
                  </button>
                )}
              </div>
            )}

            {showAddEquipe && estChef && (
              <form onSubmit={ajouterEquipe} className="bg-white border border-gray-200 rounded-2xl p-4 space-y-2.5">
                <p className="text-xs font-extrabold uppercase tracking-wider text-gray-500">Nouvelle équipe sur {v.ceProjet}</p>
                <input className={inp} placeholder="Nom de l'équipe (ex : Équipe Électricité)" value={nouvelleEquipeNom} onChange={(e) => setNouvelleEquipeNom(e.target.value)} required />
                <input className={inp} placeholder="Spécialité (ex : Câblage & tableaux)" value={nouvelleEquipeSpec} onChange={(e) => setNouvelleEquipeSpec(e.target.value)} />
                <button type="submit" disabled={busy} className="w-full bg-slate-900 text-white font-bold py-2.5 rounded-xl text-xs">Créer l'équipe</button>
              </form>
            )}

            {showInvite && estGestion && (
              <form onSubmit={(e) => inviter(e, false)} className="bg-white border border-blue-200 rounded-2xl p-4 space-y-2.5 shadow-sm">
                <p className="text-xs font-extrabold uppercase tracking-wider text-blue-800">Inviter un technicien / travailleur</p>
                <input className={inp} placeholder="Nom du technicien (facultatif)" value={invNom} onChange={(e) => setInvNom(e.target.value)} />
                <PhoneInput value={invTel} onChange={setInvTel} placeholder="Téléphone (ex : 01 90 11 22 33)" />
                <div className="grid grid-cols-2 gap-2">
                  <select className={inp} value={invEquipeId} onChange={(e) => setInvEquipeId(e.target.value)}>
                    <option value="">Sans équipe précise</option>
                    {equipes.map((eq) => <option key={eq.id} value={eq.id}>{eq.nom}</option>)}
                  </select>
                  <select className={inp} value={invRole} onChange={(e) => setInvRole(e.target.value)}>
                    <option value="technicien">Technicien</option>
                    <option value="responsable">Responsable d'équipe</option>
                    <option value="co_chef">Co-chef d'équipe</option>
                  </select>
                </div>
                {detail.statut === 'en_preparation' && (
                  <label className="flex items-center gap-2 text-xs font-semibold text-gray-700">
                    <input type="checkbox" checked={invLancer} onChange={(e) => setInvLancer(e.target.checked)} className="w-4 h-4 accent-blue-700" />
                    Lancer l'exécution {v.duProjet} en même temps
                  </label>
                )}
                <div className="flex gap-2">
                  <button type="submit" disabled={busy} className="flex-1 bg-blue-700 text-white font-bold py-2.5 rounded-xl text-xs">
                    Inviter par numéro
                  </button>
                  <button type="button" disabled={busy} onClick={() => inviter(null, true)} className="bg-amber-400 text-slate-950 font-extrabold px-3 py-2.5 rounded-xl text-xs">
                    Lien direct
                  </button>
                </div>
                {dernierLienInvite && (
                  <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-3 space-y-2">
                    <p className="text-xs font-bold text-emerald-900">Lien d'invitation prêt :</p>
                    <p className="text-[11px] text-emerald-800 break-all font-mono">{dernierLienInvite}</p>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={async () => { await copierTexte(dernierLienInvite); notifier('Lien d\'invitation copié'); }}
                        className="flex-1 bg-white border border-emerald-300 text-emerald-800 font-bold text-xs py-1.5 rounded-lg inline-flex items-center justify-center gap-1"
                      >
                        <Copy size={13} /> Copier
                      </button>
                      <button
                        type="button"
                        onClick={() => window.open(`https://wa.me/?text=${encodeURIComponent(`Rejoins ${v.leProjet} « ${detail.titre} » sur ArtiPro : ${dernierLienInvite}`)}`, '_blank')}
                        className="flex-1 bg-emerald-600 text-white font-bold text-xs py-1.5 rounded-lg"
                      >
                        WhatsApp
                      </button>
                    </div>
                  </div>
                )}
              </form>
            )}

            <div className="bg-white border border-gray-200 rounded-2xl p-4">
              <p className="text-xs font-bold uppercase tracking-wider text-gray-500 mb-1">Responsable {v.duProjet}</p>
              <p className="font-bold text-gray-900">{detail.chef_nom} · <span className="text-blue-700">Chef d'équipe</span></p>
            </div>

            {equipes.map((eq) => {
              const meta = statutDelaiMeta(eq.statut_delai);
              return (
              <div key={eq.id} className="bg-white border border-gray-200 rounded-2xl p-4 space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <h4 className="font-extrabold text-gray-900">{eq.nom}</h4>
                      <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${meta.cls}`}>{meta.label}</span>
                    </div>
                    <p className="text-xs text-gray-500">{eq.specialite || 'Équipe chantier'} · {eq.taches_faites}/{eq.total_taches} étapes ({eq.pourcentage}%)</p>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      onClick={() => { setEquipeFiltre(String(eq.id)); setOnglet('checklists'); }}
                      className="text-xs font-bold text-blue-700 bg-blue-50 px-2.5 py-1.5 rounded-lg inline-flex items-center gap-1"
                    >
                      <Clipboard size={13} /> Checklist
                    </button>
                    {estChef && !estCloture && (
                      <button
                        onClick={() => supprimerEquipe(eq)}
                        className="p-1.5 text-red-500 bg-red-50 rounded-lg"
                        aria-label="Supprimer l'équipe"
                        title="Supprimer l'équipe"
                      >
                        <Trash size={14} />
                      </button>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2 text-[11px]">
                  <div className="bg-gray-50 rounded-lg p-2">
                    <p className="text-gray-500">Durée prévue</p>
                    <p className="font-semibold text-gray-900">{dureeLabel(eq.duree_prevue_valeur, eq.duree_prevue_unite)}</p>
                  </div>
                  <div className="bg-gray-50 rounded-lg p-2">
                    <p className="text-gray-500">Fin prévue</p>
                    <p className="font-semibold text-gray-900">{fmtDate(eq.date_fin_prevue)}</p>
                  </div>
                  <div className="bg-gray-50 rounded-lg p-2">
                    <p className="text-gray-500">Fin réelle</p>
                    <p className="font-semibold text-gray-900">{fmtDateTime(eq.date_fin_reelle)}</p>
                  </div>
                  <div className="bg-gray-50 rounded-lg p-2">
                    <p className="text-gray-500">Durée réelle</p>
                    <p className="font-semibold text-gray-900">{eq.duree_reelle_jours != null ? `${eq.duree_reelle_jours} jour(s)` : '—'}</p>
                  </div>
                </div>
                {estGestion && !estCloture && (
                  <button type="button" onClick={() => ouvrirEditionPlanningEquipe(eq)} className="text-xs font-bold text-blue-700">
                    Définir / modifier la durée prévue
                  </button>
                )}

                {eq.membres.length === 0 ? (
                  <p className="text-xs text-gray-400 italic">Aucun travailleur assigné à cette équipe.</p>
                ) : (
                  <div className="space-y-2">
                    {eq.membres.map((m) => (
                      <div key={m.id} className="flex items-center justify-between gap-2 bg-gray-50 rounded-xl px-3 py-2">
                        <div className="min-w-0">
                          <p className="text-sm font-bold text-gray-900 truncate">{m.nom || 'Invité'}</p>
                          <p className="text-[11px] text-gray-500">
                            {roleChantierLabel(m.role_chantier)} · {m.statut === 'actif' ? 'Actif' : 'Invitation en attente'}
                            {m.telephone ? ` · ${m.telephone}` : ''}
                          </p>
                        </div>
                        {estGestion && (
                          <div className="flex items-center gap-1 shrink-0">
                            {m.statut === 'invite' && m.invite_token && (
                              <button
                                onClick={async () => { await copierTexte(urlPartage({ invite: m.invite_token })); notifier('Lien copié'); }}
                                className="p-1.5 text-blue-700 bg-blue-50 rounded-lg"
                                title="Copier le lien d'invitation"
                              >
                                <Copy size={14} />
                              </button>
                            )}
                            <select
                              className="border border-gray-300 rounded-lg text-xs px-1.5 py-1 bg-white"
                              value={m.role_chantier}
                              onChange={(e) => changerRoleMembre(m.id, e.target.value)}
                              aria-label="Rôle du participant"
                            >
                              <option value="technicien">Technicien</option>
                              <option value="responsable">Responsable</option>
                              <option value="co_chef">Co-chef</option>
                            </select>
                            <button onClick={() => retirerMembre(m.id)} className="p-1.5 text-red-500" aria-label="Retirer">
                              <Trash size={14} />
                            </button>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
              );
            })}

            {(detail.membres_sans_equipe || []).length > 0 && (
              <div className="bg-white border border-gray-200 rounded-2xl p-4 space-y-2">
                <h4 className="font-bold text-gray-900 text-sm">Membres sans équipe assignée</h4>
                {detail.membres_sans_equipe.map((m) => (
                  <div key={m.id} className="flex items-center justify-between gap-2 bg-gray-50 rounded-xl px-3 py-2">
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-gray-900 truncate">{m.nom}</p>
                      <p className="text-[11px] text-gray-500">{m.statut === 'actif' ? 'Actif' : 'En attente'}</p>
                    </div>
                    {estGestion && equipes.length > 0 && (
                      <select
                        className="border border-gray-300 rounded-lg text-xs px-2 py-1 bg-white"
                        defaultValue=""
                        onChange={(e) => changerEquipeMembre(m.id, e.target.value)}
                      >
                        <option value="">Assigner équipe...</option>
                        {equipes.map((eq) => <option key={eq.id} value={eq.id}>{eq.nom}</option>)}
                      </select>
                    )}
                    {estGestion && (
                      <select
                        className="border border-gray-300 rounded-lg text-xs px-2 py-1 bg-white"
                        value={m.role_chantier}
                        onChange={(e) => changerRoleMembre(m.id, e.target.value)}
                      >
                        <option value="technicien">Technicien</option>
                        <option value="responsable">Responsable d'équipe</option>
                        <option value="co_chef">Co-chef d'équipe</option>
                      </select>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* ONGLET 4 : RÉCAP / JOURNAL + PLANNING */}
        {onglet === 'journal' && (
          <div className="space-y-4">
            <div className="bg-white border border-gray-200 rounded-2xl p-4 space-y-3 shadow-sm">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="font-extrabold text-gray-900 text-sm">Planning du chantier</h3>
                  <p className="text-[11px] text-gray-500">Calcul automatique (jours calendrier) + marge imprévus définie par le chef.</p>
                </div>
                {detail.planning && (
                  <span className={`text-[11px] font-bold px-2 py-1 rounded-full ${statutDelaiMeta(detail.planning.statut_delai).cls}`}>
                    {statutDelaiMeta(detail.planning.statut_delai).label}
                  </span>
                )}
              </div>

              <div className="grid grid-cols-2 gap-2 text-xs">
                <div className="bg-slate-50 rounded-xl p-2.5 border border-slate-100">
                  <p className="text-slate-500">Début prévu</p>
                  <p className="font-bold text-slate-900">{fmtDate(detail.planning?.date_debut_prevue || detail.date_lancement || detail.created_at)}</p>
                </div>
                <div className="bg-slate-50 rounded-xl p-2.5 border border-slate-100">
                  <p className="text-slate-500">Fin prévue (équipes)</p>
                  <p className="font-bold text-slate-900">{fmtDate(detail.planning?.date_fin_prevue_equipes)}</p>
                </div>
                <div className="bg-amber-50 rounded-xl p-2.5 border border-amber-100">
                  <p className="text-amber-700">Marge imprévus</p>
                  <p className="font-bold text-amber-950">{Number(detail.planning?.marge_imprevu_jours || 0)} jour(s)</p>
                </div>
                <div className="bg-blue-50 rounded-xl p-2.5 border border-blue-100">
                  <p className="text-blue-700">Livraison prévue</p>
                  <p className="font-bold text-blue-950">{fmtDate(detail.planning?.date_fin_prevue)}</p>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2 text-xs">
                <div className="bg-white rounded-xl p-2.5 border border-gray-200">
                  <p className="text-gray-500">Fin réelle</p>
                  <p className="font-bold text-gray-900">{fmtDate(detail.planning?.date_fin_reelle || detail.date_cloture)}</p>
                </div>
                <div className="bg-white rounded-xl p-2.5 border border-gray-200">
                  <p className="text-gray-500">Durée réelle</p>
                  <p className="font-bold text-gray-900">{detail.planning?.duree_reelle_jours != null ? `${detail.planning.duree_reelle_jours} jour(s)` : '—'}</p>
                </div>
              </div>

              {estGestion && !estCloture && (
                <form onSubmit={sauverMarge} className="flex items-end gap-2 pt-1">
                  <label className="flex-1">
                    <span className="block text-[11px] font-bold text-gray-600 mb-1">Marge imprévus (jours calendrier)</span>
                    <input className={inp} type="number" min="0" step="1" value={editMarge} onChange={(e) => setEditMarge(e.target.value)} />
                  </label>
                  <button type="submit" disabled={busy} className="px-3 py-2.5 rounded-xl bg-slate-900 text-white text-xs font-bold">Enregistrer</button>
                </form>
              )}
            </div>

            <div className="space-y-2">
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-gray-500">Délai par équipe</h3>
              {equipes.map((eq) => {
                const meta = statutDelaiMeta(eq.statut_delai);
                return (
                  <div key={eq.id} className="bg-white border border-gray-200 rounded-2xl p-3.5 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-bold text-gray-900 text-sm">{eq.nom}</p>
                        <p className="text-[11px] text-gray-500">{eq.specialite || 'Équipe'} · {eq.taches_faites}/{eq.total_taches} étapes</p>
                      </div>
                      <span className={`text-[10px] font-bold px-2 py-1 rounded-full ${meta.cls}`}>{meta.label}</span>
                    </div>
                    <div className="grid grid-cols-2 gap-2 text-[11px]">
                      <div className="bg-gray-50 rounded-lg p-2">
                        <p className="text-gray-500">Durée prévue</p>
                        <p className="font-semibold text-gray-900">{dureeLabel(eq.duree_prevue_valeur, eq.duree_prevue_unite)}</p>
                      </div>
                      <div className="bg-gray-50 rounded-lg p-2">
                        <p className="text-gray-500">Fin prévue</p>
                        <p className="font-semibold text-gray-900">{fmtDate(eq.date_fin_prevue)}</p>
                      </div>
                      <div className="bg-gray-50 rounded-lg p-2">
                        <p className="text-gray-500">Fin réelle</p>
                        <p className="font-semibold text-gray-900">{fmtDate(eq.date_fin_reelle)}</p>
                      </div>
                      <div className="bg-gray-50 rounded-lg p-2">
                        <p className="text-gray-500">Durée réelle</p>
                        <p className="font-semibold text-gray-900">{eq.duree_reelle_jours != null ? `${eq.duree_reelle_jours} jour(s)` : '—'}</p>
                      </div>
                    </div>
                    {estGestion && !estCloture && (
                      <button type="button" onClick={() => ouvrirEditionPlanningEquipe(eq)} className="text-xs font-bold text-blue-700">
                        Définir / modifier la durée prévue
                      </button>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="space-y-2">
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-gray-500">Journal total du chantier</h3>
              {!detail.journal?.length && <p className="text-xs text-gray-500 bg-white border border-gray-200 rounded-xl p-4">Aucune activité enregistrée pour le moment.</p>}
              {detail.journal?.map((ev, idx) => (
                <div key={`${ev.date}-${idx}`} className="bg-white border border-gray-200 rounded-xl p-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-gray-900">{ev.titre}</p>
                      {ev.detail && <p className="text-xs text-gray-600 mt-0.5 whitespace-pre-line">{ev.detail}</p>}
                      <p className="text-[11px] text-gray-500 mt-1">
                        {[ev.equipe, ev.auteur].filter(Boolean).join(' · ')}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="text-[10px] font-bold uppercase tracking-wide text-slate-500">{ev.type}</p>
                      <p className="text-[11px] text-gray-500">{fmtDateTime(ev.date)}</p>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* ONGLET 5 : DEVIS & FACTURES RATTACHÉS */}
        {onglet === 'docs' && (
          <div className="space-y-4">
            {estGestion && (
              <div className="grid grid-cols-2 gap-2">
                <button
                  onClick={() => onOpenDevis && onOpenDevis(detail.id)}
                  className="bg-blue-700 text-white font-bold text-xs py-3 rounded-xl inline-flex items-center justify-center gap-1.5"
                >
                  <FileText size={15} /> + Devis chantier
                </button>
                <button
                  onClick={() => onOpenFactures && onOpenFactures(detail.id)}
                  className="bg-emerald-600 text-white font-bold text-xs py-3 rounded-xl inline-flex items-center justify-center gap-1.5"
                >
                  <Receipt size={15} /> + Facture proforma
                </button>
              </div>
            )}

            <div className="space-y-2">
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-gray-500">Devis rattachés ({detail.devis.length})</h3>
              {!detail.devis.length && <p className="text-xs text-gray-500 bg-white border border-gray-200 rounded-xl p-4">Aucun devis rattaché à ce chantier.</p>}
              {detail.devis.map((d) => (
                <button
                  key={d.id}
                  onClick={() => onOpenDevis && onOpenDevis(detail.id, d.id)}
                  className="w-full bg-white border border-gray-200 rounded-xl p-3 text-left flex justify-between items-center"
                >
                  <div>
                    <p className="text-xs text-gray-500 font-semibold">{d.numero} · {d.statut}</p>
                    <p className="font-bold text-gray-900 text-sm">{d.objet}</p>
                  </div>
                  <span className="font-black text-blue-900 text-sm">{fmt(d.total)}</span>
                </button>
              ))}
            </div>

            <div className="space-y-2">
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-gray-500">Factures proforma rattachées ({detail.factures.length})</h3>
              {!detail.factures.length && <p className="text-xs text-gray-500 bg-white border border-gray-200 rounded-xl p-4">Aucune facture rattachée à ce chantier.</p>}
              {detail.factures.map((f) => (
                <button
                  key={f.id}
                  onClick={() => onOpenFactures && onOpenFactures(detail.id, f.id)}
                  className="w-full bg-white border border-gray-200 rounded-xl p-3 text-left flex justify-between items-center"
                >
                  <div>
                    <p className="text-xs text-gray-500 font-semibold">{f.numero} · {f.statut === 'payee' ? 'Payée' : `Payé ${fmt(f.deja_paye)}`}</p>
                    <p className="font-bold text-gray-900 text-sm">{f.objet}</p>
                  </div>
                  <span className="font-black text-gray-900 text-sm">{fmt(f.total)}</span>
                </button>
              ))}
            </div>
          </div>
        )}
      </main>

      {/* Modal note / photos multiples sur une étape */}
      {tacheNote && (
        <div className="fixed inset-0 bg-slate-900/60 z-50 flex items-center justify-center p-4" onClick={() => setTacheNote(null)}>
          <form onSubmit={sauverNoteTache} className="bg-white rounded-2xl w-full max-w-md p-5 space-y-3 shadow-2xl max-h-[90vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
            <h3 className="font-extrabold text-gray-900">Note & Photos : {tacheNote.nom}</h3>
            <textarea className={inp} rows={3} placeholder="Observation, mesure, matériau utilisé..." value={noteTxt} onChange={(e) => setNoteTxt(e.target.value)} />
            <div>
              <p className="text-xs font-bold text-gray-600 mb-1.5">Photos terrain ({notePhotos.length}/10)</p>
              <div className="grid grid-cols-3 gap-2">
                {notePhotos.map((u, idx) => (
                  <div key={`${u}-${idx}`} className="relative">
                    <img src={imgUrl(u)} alt="" className="w-full h-24 object-cover rounded-xl border border-gray-200" />
                    <button type="button" onClick={() => setNotePhotos(notePhotos.filter((_, j) => j !== idx))} className="absolute top-1 right-1 bg-black/70 text-white rounded-full p-1" aria-label="Retirer">
                      <Close size={12} />
                    </button>
                  </div>
                ))}
                {notePhotos.length < 10 && (
                  <label className="h-24 border-2 border-dashed border-blue-300 rounded-xl flex flex-col items-center justify-center gap-1 text-blue-700 text-xs font-bold cursor-pointer text-center px-1">
                    <Camera size={20} />
                    <span>{uploading ? 'Envoi...' : '+ Photos'}</span>
                    <input
                      type="file"
                      accept="image/*"
                      multiple
                      className="hidden"
                      disabled={uploading}
                      onChange={(e) => { uploadImages(e.target.files, setNotePhotos, 10, notePhotos); e.target.value = ''; }}
                    />
                  </label>
                )}
              </div>
            </div>
            <div className="flex gap-2 pt-1">
              <button type="button" onClick={() => setTacheNote(null)} className="flex-1 py-2.5 bg-gray-100 rounded-xl text-sm font-bold text-gray-700">Annuler</button>
              <button type="submit" disabled={busy || uploading} className="flex-1 py-2.5 bg-blue-700 text-white rounded-xl text-sm font-bold">Enregistrer</button>
            </div>
          </form>
        </div>
      )}

      {lightboxState && (
        <Lightbox photos={lightboxState.photos} debut={lightboxState.debut} onClose={() => setLightboxState(null)} />
      )}

      {/* Modal planning équipe */}
      {editEquipePlan && (
        <div className="fixed inset-0 bg-slate-900/60 z-50 flex items-center justify-center p-4" onClick={() => setEditEquipePlan(null)}>
          <form onSubmit={sauverPlanningEquipe} className="bg-white rounded-2xl w-full max-w-md p-5 space-y-3 shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <h3 className="font-extrabold text-gray-900">Durée prévue de l'équipe</h3>
            <p className="text-xs text-gray-600">Définis la durée prévue (jours ou mois, calendrier). L’application calcule la date de fin prévue et le statut.</p>
            <input className={inp} placeholder="Nom de l'équipe" value={editEquipePlan.nom} onChange={(e) => setEditEquipePlan({ ...editEquipePlan, nom: e.target.value })} required />
            <input className={inp} placeholder="Spécialité" value={editEquipePlan.specialite} onChange={(e) => setEditEquipePlan({ ...editEquipePlan, specialite: e.target.value })} />
            <div className="grid grid-cols-2 gap-2">
              <input className={inp} type="number" min="1" step="1" placeholder="Durée prévue" value={editEquipePlan.duree_valeur} onChange={(e) => setEditEquipePlan({ ...editEquipePlan, duree_valeur: e.target.value })} />
              <select className={inp} value={editEquipePlan.duree_unite} onChange={(e) => setEditEquipePlan({ ...editEquipePlan, duree_unite: e.target.value })}>
                <option value="jours">Jours (calendrier)</option>
                <option value="mois">Mois (calendrier)</option>
              </select>
            </div>
            <p className="text-[11px] text-gray-500">Laisse la durée vide pour retirer la planification de cette équipe.</p>
            <div className="flex gap-2 pt-1">
              <button type="button" onClick={() => setEditEquipePlan(null)} className="flex-1 py-2.5 bg-gray-100 rounded-xl text-sm font-bold text-gray-700">Annuler</button>
              <button type="submit" disabled={busy} className="flex-1 py-2.5 bg-blue-700 text-white rounded-xl text-sm font-bold">Enregistrer</button>
            </div>
          </form>
        </div>
      )}

      {/* Modal de clôture avec toute petite case à cocher pour ne pas partager sur la veille */}
      {showCloture && (
        <div className="fixed inset-0 bg-slate-900/60 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl w-full max-w-md p-5 shadow-2xl space-y-3 max-h-[90vh] overflow-y-auto">
            <h3 className="font-extrabold text-gray-900 text-lg">Clôturer et valider {v.leProjet}</h3>
            <p className="text-xs text-gray-600">
              Cette réalisation sera ajoutée à ton portfolio professionnel et alimente la veille sectorielle pour valoriser ton savoir-faire.
            </p>

            <input className={inp} placeholder="Titre de la réalisation" value={clotureTitre} onChange={(e) => setClotureTitre(e.target.value)} />
            <textarea className={inp} rows={3} placeholder="Résumé du travail accompli..." value={clotureDesc} onChange={(e) => setClotureDesc(e.target.value)} />

            <div>
              <p className="text-xs font-bold text-gray-600 mb-1.5">Photos de la réalisation ({cloturePhotos.length}/5)</p>
              <div className="flex flex-wrap gap-2">
                {cloturePhotos.map((u, idx) => (
                  <div key={u} className="relative">
                    <img src={imgUrl(u)} alt="" className="w-16 h-16 object-cover rounded-xl" />
                    <button type="button" onClick={() => setCloturePhotos(cloturePhotos.filter((_, j) => j !== idx))} className="absolute -top-1 -right-1 bg-black text-white rounded-full w-5 h-5 flex items-center justify-center">
                      <Close size={12} />
                    </button>
                  </div>
                ))}
                {cloturePhotos.length < 5 && (
                  <label className="w-16 h-16 border-2 border-dashed border-blue-300 rounded-xl flex flex-col items-center justify-center text-blue-700 text-[10px] font-bold cursor-pointer">
                    <Camera size={18} />
                    <span>{uploading ? '...' : 'Photo'}</span>
                    <input type="file" accept="image/*" multiple className="hidden" onChange={(e) => { uploadImages(e.target.files, setCloturePhotos, 5, cloturePhotos); e.target.value = ''; }} disabled={uploading} />
                  </label>
                )}
              </div>
            </div>

            <div className="flex gap-2 pt-1">
              <button onClick={() => setShowCloture(false)} className="flex-1 py-3 bg-gray-100 text-gray-700 font-bold rounded-xl text-sm">Annuler</button>
              <button onClick={validerCloture} disabled={busy || uploading} className="flex-1 py-3 bg-emerald-600 text-white font-bold rounded-xl text-sm disabled:opacity-50">
                {busy ? 'Validation...' : 'Valider la fin'}
              </button>
            </div>

            <label className="flex items-center gap-1.5 pt-1 text-[11px] text-gray-500 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={nePasPartagerVeille}
                onChange={(e) => setNePasPartagerVeille(e.target.checked)}
                className="w-3 h-3 accent-gray-600"
              />
              <span>Ne pas partager sur la veille sectorielle</span>
            </label>
          </div>
        </div>
      )}
    </div>
  );
}
