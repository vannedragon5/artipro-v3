// src/components/DocumentPro.jsx
import React, { useCallback, useEffect, useRef, useState } from "react";
import { partagerPdf } from "../pdf";
import { Share } from "../icons";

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

  // Partage du document en PDF (WhatsApp via la feuille de partage du téléphone).
  const articleRef = useRef(null);
  const [envoi, setEnvoi] = useState(false);
  const [erreurPdf, setErreurPdf] = useState("");
  const envoyerWhatsApp = async () => {
    if (envoi || !articleRef.current) return;
    setEnvoi(true);
    setErreurPdf("");
    try {
      const r = await partagerPdf(
        articleRef.current,
        nomDocument,
        `${isFacture ? "Facture" : "Devis"} ${numero} - ${artisan?.nom || ""}`,
      );
      if (r === "telecharge") {
        setErreurPdf("PDF téléchargé : joins-le à WhatsApp manuellement sur ordinateur.");
      }
    } catch (e) {
      if (e?.name !== "AbortError") {
        setErreurPdf("Impossible de créer le PDF. Utilise « Imprimer / PDF ».");
      }
    }
    setEnvoi(false);
  };

  return (
    <div className="bg-gray-100 py-6 print:bg-white print:py-0">
      <div className="mx-auto mb-4 flex max-w-[210mm] flex-col items-end gap-1 px-2 print:hidden">
        <div className="flex gap-2">
          <button
            onClick={envoyerWhatsApp}
            disabled={envoi}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-60"
          >
            <Share size={15} /> {envoi ? "Création du PDF..." : "Envoyer par WhatsApp"}
          </button>
          <button
            onClick={imprimer}
            className="rounded-lg px-4 py-2 text-sm font-medium text-white"
            style={{ background: ACCENT }}
          >
            Imprimer / PDF
          </button>
        </div>
        {erreurPdf && <p className="text-[11px] font-medium text-amber-700">{erreurPdf}</p>}
      </div>

      <article ref={articleRef} className="relative mx-auto min-h-[297mm] w-full max-w-[210mm] overflow-hidden bg-white p-10 text-[13px] leading-relaxed text-slate-800 shadow-lg print:shadow-none">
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
