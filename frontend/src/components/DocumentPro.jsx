// src/components/DocumentPro.jsx
import React, { useCallback, useEffect, useRef } from "react";

const ACCENT = "#0f766e"; // couleur ArtiPro : à changer ici seulement

const fcfa = (n) =>
  new Intl.NumberFormat("fr-FR").format(Math.round(n || 0)) + " FCFA";

const dateFR = (d) =>
  d ? new Date(d).toLocaleDateString("fr-FR", { day: "2-digit", month: "long", year: "numeric" }) : "—";

export default function DocumentPro({ type = "devis", data }) {
  const isFacture = type === "facture";
  const {
    numero, date, validiteJours = 30, echeance,
    artisan, client, chantier, lignes = [],
    remisePct = 0, tvaPct = 0, acompte = 0, statut, totalAffiche,
    paiement = "Espèces, Mobile Money (MTN / Moov) ou virement",
    conditions = [],
  } = data;

  const sousTotal = lignes.reduce((s, l) => s + l.qte * l.pu, 0);
  const remise = (sousTotal * remisePct) / 100;
  const baseHT = sousTotal - remise;
  const tva = (baseHT * tvaPct) / 100;
  // totalAffiche permet d'imprimer exactement le total enregistré côté serveur.
  const total = totalAffiche != null ? Number(totalAffiche) : baseHT + tva;
  const reste = total - acompte;

  // Nom du document = nom du client + date de génération (nom du PDF imprimé).
  const nomDocument = `${client?.nom || "Client"} - ${dateFR(date)}`.replace(/[\\/:*?"<>|]/g, "-");
  const titreAvant = useRef(null);
  const poserTitre = useCallback(() => {
    if (titreAvant.current == null) titreAvant.current = document.title;
    document.title = nomDocument;
  }, [nomDocument]);
  const rendreTitre = useCallback(() => {
    if (titreAvant.current != null) {
      document.title = titreAvant.current;
      titreAvant.current = null;
    }
  }, []);
  useEffect(() => {
    window.addEventListener("beforeprint", poserTitre);
    window.addEventListener("afterprint", rendreTitre);
    return () => {
      window.removeEventListener("beforeprint", poserTitre);
      window.removeEventListener("afterprint", rendreTitre);
      rendreTitre();
    };
  }, [poserTitre, rendreTitre]);
  const imprimer = () => {
    poserTitre();
    window.print();
  };

  return (
    <div className="bg-gray-100 py-6 print:bg-white print:py-0">
      <div className="mx-auto mb-4 flex max-w-[210mm] justify-end px-2 print:hidden">
        <button
          onClick={imprimer}
          className="rounded-lg px-4 py-2 text-sm font-medium text-white"
          style={{ background: ACCENT }}
        >
          Imprimer / PDF
        </button>
      </div>

      <article className="relative mx-auto min-h-[297mm] w-full max-w-[210mm] overflow-hidden bg-white p-10 text-[13px] leading-relaxed text-slate-800 shadow-lg print:shadow-none">
        {/* Bandeau */}
        <div className="absolute inset-x-0 top-0 h-2" style={{ background: ACCENT }} />

        {/* En-tête */}
        <header className="mt-2 flex items-start justify-between gap-6">
          <div className="flex items-center gap-3">
            {artisan.logo ? (
              <img src={artisan.logo} alt="" className="h-14 w-14 rounded-lg object-cover" />
            ) : (
              <div
                className="flex h-14 w-14 items-center justify-center rounded-lg text-xl font-bold text-white"
                style={{ background: ACCENT }}
              >
                {artisan.nom?.[0] || "A"}
              </div>
            )}
            <div>
              <h1 className="text-lg font-bold text-slate-900">{artisan.nom}</h1>
              <p className="text-slate-500">{artisan.metier}</p>
            </div>
          </div>

          <div className="text-right">
            <p className="text-3xl font-extrabold uppercase tracking-wide" style={{ color: ACCENT }}>
              {isFacture ? "Facture" : "Devis"}
            </p>
            <p className="mt-1 font-semibold text-slate-900">N° {numero}</p>
            <p className="text-slate-500">Émis le {dateFR(date)}</p>
            {isFacture ? (
              echeance ? <p className="text-slate-500">Échéance : {dateFR(echeance)}</p> : null
            ) : (
              <p className="text-slate-500">Valable {validiteJours} jours</p>
            )}
          </div>
        </header>

        {/* Parties */}
        <section className="mt-8 grid grid-cols-2 gap-6">
          <div className="rounded-lg border border-slate-200 p-4">
            <p className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400">De</p>
            <p className="font-semibold text-slate-900">{artisan.nom}</p>
            {artisan.adresse && <p>{artisan.adresse}</p>}
            {artisan.tel && <p>Tél : {artisan.tel}</p>}
            {artisan.email && <p>{artisan.email}</p>}
            {artisan.ifu && <p>IFU : {artisan.ifu}</p>}
          </div>
          <div className="rounded-lg border border-slate-200 p-4">
            <p className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400">Pour</p>
            <p className="font-semibold text-slate-900">{client.nom}</p>
            {client.adresse && <p>{client.adresse}</p>}
            {client.tel && <p>Tél : {client.tel}</p>}
            {client.email && <p>{client.email}</p>}
          </div>
        </section>

        {/* Chantier */}
        {chantier && (
          <section className="mt-5 rounded-lg px-4 py-3" style={{ background: ACCENT + "14" }}>
            <p className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: ACCENT }}>
              Objet / Chantier
            </p>
            <p className="font-semibold text-slate-900">{chantier.titre}</p>
            {chantier.lieu && <p className="text-slate-600">Lieu : {chantier.lieu}</p>}
          </section>
        )}

        {/* Lignes */}
        <table className="mt-6 w-full border-collapse">
          <thead>
            <tr className="text-left text-[11px] uppercase tracking-wider text-white" style={{ background: ACCENT }}>
              <th className="rounded-tl-lg px-3 py-2">Désignation</th>
              <th className="px-3 py-2 text-center">Qté</th>
              <th className="px-3 py-2 text-center">Unité</th>
              <th className="px-3 py-2 text-right">P.U.</th>
              <th className="rounded-tr-lg px-3 py-2 text-right">Montant</th>
            </tr>
          </thead>
          <tbody>
            {lignes.map((l, i) => (
              <tr key={i} className={i % 2 ? "bg-slate-50" : ""}>
                <td className="px-3 py-2">
                  <p className="font-medium text-slate-900">{l.designation}</p>
                  {l.detail && <p className="text-[12px] text-slate-500">{l.detail}</p>}
                </td>
                <td className="px-3 py-2 text-center">{l.qte}</td>
                <td className="px-3 py-2 text-center">{l.unite || "u"}</td>
                <td className="px-3 py-2 text-right">{fcfa(l.pu)}</td>
                <td className="px-3 py-2 text-right font-medium">{fcfa(l.qte * l.pu)}</td>
              </tr>
            ))}
          </tbody>
        </table>

        {/* Totaux */}
        <section className="mt-5 flex justify-end">
          <div className="w-72 space-y-1">
            <Row label="Sous-total" value={fcfa(sousTotal)} />
            {remisePct > 0 && <Row label={`Remise (${remisePct} %)`} value={"− " + fcfa(remise)} />}
            {tvaPct > 0 && <Row label={`TVA (${tvaPct} %)`} value={fcfa(tva)} />}
            <div
              className="mt-2 flex items-center justify-between rounded-lg px-4 py-3 text-base font-bold text-white"
              style={{ background: ACCENT }}
            >
              <span>TOTAL</span>
              <span>{fcfa(total)}</span>
            </div>
            {acompte > 0 && (
              <>
                <Row label="Acompte reçu" value={"− " + fcfa(acompte)} />
                <Row label="Reste à payer" value={fcfa(reste)} bold />
              </>
            )}
          </div>
        </section>

        {/* Paiement / conditions */}
        <section className="mt-8 grid grid-cols-2 gap-6">
          <div>
            <p className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Modalités de paiement
            </p>
            <p>{paiement}</p>
            {conditions.length > 0 && (
              <ul className="mt-3 list-disc space-y-0.5 pl-4 text-slate-600">
                {conditions.map((c, i) => <li key={i}>{c}</li>)}
              </ul>
            )}
          </div>

          {isFacture ? (
            <div className="flex items-end justify-end">
              {statut === "payee" ? (
                <div className="rotate-[-8deg] rounded-lg border-4 border-emerald-600 px-6 py-2 text-2xl font-extrabold uppercase tracking-widest text-emerald-600">
                  Payée
                </div>
              ) : (
                <p className="text-right text-slate-500">Merci de votre confiance.</p>
              )}
            </div>
          ) : (
            <div>
              <p className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Bon pour accord
              </p>
              <div className="grid h-28 grid-cols-2 gap-3">
                <div className="rounded-lg border border-dashed border-slate-300 p-2 text-[11px] text-slate-400">
                  Signature de l'artisan
                </div>
                <div className="rounded-lg border border-dashed border-slate-300 p-2 text-[11px] text-slate-400">
                  Signature du client<br />(précédée de « Bon pour accord »)
                </div>
              </div>
            </div>
          )}
        </section>

        {/* Pied de page */}
        <footer className="absolute inset-x-10 bottom-8 border-t border-slate-200 pt-3 text-center text-[11px] text-slate-400">
          Ce document n'est pas une facture normalisée : il constitue un accord entre l'artisan et son client.
          <br />
          Généré via <span className="font-semibold" style={{ color: ACCENT }}>ArtiPro</span>
        </footer>
      </article>
    </div>
  );
}

function Row({ label, value, bold }) {
  return (
    <div className={`flex justify-between px-1 ${bold ? "font-bold text-slate-900" : "text-slate-600"}`}>
      <span>{label}</span>
      <span>{value}</span>
    </div>
  );
}

/* ---------- Données d'exemple (à remplacer par les vraies données) ---------- */
export const exemple = {
  numero: "DEV-2026-0042",
  date: "2026-12-19",
  validiteJours: 30,
  echeance: "2027-01-18",
  statut: "en_attente", // "payee" pour le tampon
  artisan: {
    nom: "Atelier Koffi Menuiserie",
    metier: "Menuiserie & agencement",
    adresse: "Abomey-Calavi, Bénin",
    tel: "+229 01 00 00 00 00",
    email: "contact@exemple.bj",
    ifu: "0000000000000",
  },
  client: {
    nom: "M. Adjovi Sènami",
    adresse: "Cotonou, Bénin",
    tel: "+229 01 11 11 11 11",
  },
  chantier: { titre: "Taf de M. Adjovi : portes et placards", lieu: "Cotonou, Fidjrossè" },
  lignes: [
    { designation: "Porte intérieure en bois massif", detail: "Pose et finition comprises", qte: 3, unite: "u", pu: 85000 },
    { designation: "Placard mural sur mesure", detail: "Panneaux mélaminés, 2 portes coulissantes", qte: 1, unite: "u", pu: 240000 },
    { designation: "Main-d'œuvre", qte: 5, unite: "jour", pu: 15000 },
  ],
  remisePct: 5,
  tvaPct: 0,
  acompte: 150000,
  conditions: [
    "Acompte de 50 % à la commande.",
    "Délai d'exécution : 2 semaines après acompte.",
    "Tout travail supplémentaire fera l'objet d'un avenant.",
  ],
};
