import os
import re
import sys
import time
import uuid
import unicodedata
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
from functools import wraps

import jwt
import psycopg2
from dotenv import load_dotenv
from flask import Flask, g, jsonify, request, send_from_directory
from flask_cors import CORS
from psycopg2 import errors
from psycopg2.extras import Json, RealDictCursor
from werkzeug.exceptions import HTTPException
from werkzeug.security import check_password_hash, generate_password_hash

load_dotenv()
DATABASE_URL = os.environ["DATABASE_URL"]
JWT_SECRET = os.environ["JWT_SECRET"]
INVITE_CODE = os.environ.get("INVITE_CODE", "")
METIERS = ("maconnerie", "electricite", "plomberie", "peinture", "carrelage")
POINTS_PAR_ETOILE = 5  # appréciations nettes pour gagner 1 étoile
UPLOAD_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "uploads")
TITRE_FACTURE = "Facture proforma"
MENTION_FACTURE = ("Ce document n'est pas une facture normalisée. "
                   "Il sert uniquement d'accord entre l'artisan et son client.")

app = Flask(__name__)
app.config["MAX_CONTENT_LENGTH"] = 7 * 1024 * 1024
CORS(app, resources={r"/api/*": {"origins": os.environ.get("CORS_ORIGINS", "*").split(",")}})


# ---------- Outils ----------
class Abort(Exception):
    def __init__(self, msg, code=400):
        super().__init__(msg)
        self.msg, self.code = msg, code


def ok(data=None, code=200):
    return jsonify({"status": "success", "data": data}), code


@app.errorhandler(Abort)
def on_abort(e):
    return jsonify({"status": "error", "message": e.msg}), e.code


@app.errorhandler(Exception)
def on_error(e):
    if isinstance(e, HTTPException):
        return jsonify({"status": "error", "message": e.description}), e.code
    app.logger.exception(e)
    return jsonify({"status": "error", "message": "Erreur serveur"}), 500


@contextmanager
def tx():
    """Transaction : commit si tout va bien, rollback si exception (Abort comprise)."""
    con = psycopg2.connect(DATABASE_URL, cursor_factory=RealDictCursor)
    try:
        with con:
            with con.cursor() as cur:
                yield cur
    finally:
        con.close()


def make_token(user_id, role):
    exp = datetime.now(timezone.utc) + timedelta(days=30)
    return jwt.encode({"sub": str(user_id), "role": role, "exp": exp}, JWT_SECRET, algorithm="HS256")


def read_token():
    h = request.headers.get("Authorization", "")
    if not h.startswith("Bearer "):
        return None
    try:
        data = jwt.decode(h[7:], JWT_SECRET, algorithms=["HS256"])
        return int(data["sub"]), data["role"]
    except (jwt.PyJWTError, KeyError, ValueError):
        return None


def auth_required(*roles):
    def deco(fn):
        @wraps(fn)
        def wrapper(*a, **kw):
            t = read_token()
            if not t:
                raise Abort("Connexion requise", 401)
            g.user_id, g.role = t
            if roles and g.role not in roles:
                raise Abort("Accès refusé", 403)
            return fn(*a, **kw)
        return wrapper
    return deco


def clean_phone(v):
    return re.sub(r"\D", "", str(v or ""))


def slugify(s):
    s = unicodedata.normalize("NFKD", str(s)).encode("ascii", "ignore").decode()
    return re.sub(r"[^a-z0-9]+", "-", s.lower()).strip("-")[:80]


def own_chantier(cur, chantier_id):
    cur.execute("SELECT id FROM chantiers WHERE id = %s AND artisan_id = %s", (chantier_id, g.user_id))
    return cur.fetchone()


def mon_fournisseur(cur):
    cur.execute("SELECT id FROM fournisseurs WHERE user_id = %s", (g.user_id,))
    r = cur.fetchone()
    if not r:
        raise Abort("Boutique introuvable", 403)
    return r["id"]


FAILS = {}


def trop_d_essais(key):
    now = time.time()
    FAILS[key] = [t for t in FAILS.get(key, []) if now - t < 900]
    return len(FAILS[key]) >= 5


# ---------- Devis (calculs côté serveur, en Decimal, XOF sans décimales) ----------
def calc_lignes(lignes):
    if not isinstance(lignes, list) or not lignes:
        raise Abort("Au moins une ligne est requise")
    out, total = [], Decimal(0)
    for l in lignes:
        try:
            q = Decimal(str(l["quantite"]))
            p = Decimal(str(l["prix_unitaire"]))
            des = str(l["designation"]).strip()
        except (InvalidOperation, KeyError, TypeError):
            raise Abort("Ligne de devis invalide")
        if not des or not q.is_finite() or not p.is_finite() or q <= 0 or p < 0 or q * p >= 10**12:
            raise Abort("Ligne de devis invalide")
        montant = (q * p).quantize(Decimal(1), rounding=ROUND_HALF_UP)
        out.append({"designation": des, "unite": l.get("unite"), "quantite": float(q),
                    "prix_unitaire": float(p), "montant": int(montant)})
        total += montant
    return out, total


def creer_devis(cur, objet, lignes, artisan_id, client_id=None, client_nom=None,
                demande_id=None, chantier_id=None, statut="brouillon"):
    lignes, total = calc_lignes(lignes)
    cur.execute(
        """INSERT INTO devis (artisan_id, client_id, client_nom, demande_id, chantier_id, objet, lignes, total, statut)
           VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s) RETURNING id""",
        (artisan_id, client_id, client_nom, demande_id, chantier_id, objet, Json(lignes), total, statut))
    did = cur.fetchone()["id"]
    cur.execute(
        """UPDATE devis SET numero = %s WHERE id = %s
           RETURNING id, numero, objet, lignes, total, devise, statut, created_at""",
        (f"DV-{datetime.now().year}-{did:05d}", did))
    return cur.fetchone()


# ---------- Auth ----------
@app.post("/api/auth/register")
def register():
    d = request.get_json(silent=True) or {}
    role = d.get("role", "artisan")
    nom = str(d.get("nom", "")).strip()
    tel = clean_phone(d.get("telephone"))
    mdp = str(d.get("mot_de_passe", ""))
    if role not in ("artisan", "client", "fournisseur"):
        raise Abort("Rôle invalide")
    if not nom or not 8 <= len(tel) <= 15:
        raise Abort("Nom et téléphone valides requis")
    if len(mdp) < 6:
        raise Abort("Mot de passe : 6 caractères minimum")
    metier = d.get("type_metier") if role == "artisan" else None
    if metier and metier not in METIERS:
        raise Abort("Métier invalide")
    if role == "fournisseur" and (not INVITE_CODE or d.get("code_invitation") != INVITE_CODE):
        raise Abort("Code d'invitation invalide", 403)
    try:
        with tx() as cur:
            origine = None
            slug = d.get("fournisseur_slug")
            if slug and role != "fournisseur":
                cur.execute("SELECT id FROM fournisseurs WHERE slug = %s", (slug,))
                row = cur.fetchone()
                if not row:
                    raise Abort("Fournisseur inconnu", 404)
                origine = row["id"]
            cur.execute(
                """INSERT INTO users (role, nom, telephone, mot_de_passe_hash, type_metier,
                                      zone_intervention, fournisseur_origine_id)
                   VALUES (%s,%s,%s,%s,%s,%s,%s) RETURNING id, role, nom""",
                (role, nom, tel, generate_password_hash(mdp), metier, d.get("zone"), origine))
            user = cur.fetchone()
            if role == "fournisseur":
                b = d.get("boutique") or {}
                cur.execute(
                    "INSERT INTO fournisseurs (user_id, slug, nom, whatsapp, localisation) VALUES (%s,%s,%s,%s,%s)",
                    (user["id"], slugify(b.get("slug") or nom), b.get("nom") or nom,
                     b.get("whatsapp"), b.get("localisation")))
    except errors.UniqueViolation:
        raise Abort("Téléphone ou boutique déjà utilisé", 409)
    return ok({"token": make_token(user["id"], user["role"]), "user": user}, 201)


@app.post("/api/auth/login")
def login():
    d = request.get_json(silent=True) or {}
    tel = clean_phone(d.get("telephone"))
    key = f"{tel}|{request.remote_addr}"
    if trop_d_essais(key):
        raise Abort("Trop de tentatives, réessaie dans 15 minutes", 429)
    with tx() as cur:
        cur.execute("SELECT id, role, nom, mot_de_passe_hash FROM users WHERE telephone = %s", (tel,))
        u = cur.fetchone()
    if not u or not check_password_hash(u["mot_de_passe_hash"], str(d.get("mot_de_passe", ""))):
        FAILS.setdefault(key, []).append(time.time())
        raise Abort("Identifiants incorrects", 401)
    return ok({"token": make_token(u["id"], u["role"]),
               "user": {"id": u["id"], "role": u["role"], "nom": u["nom"]}})


@app.get("/api/me")
@auth_required()
def me():
    with tx() as cur:
        cur.execute(
            """SELECT u.id, u.role, u.nom, u.telephone, u.type_metier, u.zone_intervention,
                      f.slug AS fournisseur_slug, f.nom AS fournisseur_nom,
                      (SELECT slug FROM fournisseurs WHERE user_id = u.id) AS boutique_slug
               FROM users u LEFT JOIN fournisseurs f ON f.id = u.fournisseur_origine_id
               WHERE u.id = %s""", (g.user_id,))
        return ok(cur.fetchone())


# ---------- Public ----------
def photo_ok(u):
    return isinstance(u, str) and re.fullmatch(r"/uploads/[0-9a-f]{32}\.(jpg|png|webp)", u) is not None


QUOTAS = {}


def quota_ok(cle, maxi, fenetre):
    now = time.time()
    liste = [t for t in QUOTAS.get(cle, []) if now - t < fenetre]
    if len(liste) >= maxi:
        QUOTAS[cle] = liste
        return False
    liste.append(now)
    QUOTAS[cle] = liste
    return True


def etoiles(aime, naime_pas):
    return min(5, max(int(aime) - int(naime_pas), 0) // POINTS_PAR_ETOILE)


def stats_appreciations(cur, artisan_id):
    cur.execute(
        """SELECT COUNT(DISTINCT p.id) AS nb,
                  COUNT(v.valeur) FILTER (WHERE v.valeur = 1) AS aime,
                  COUNT(v.valeur) FILTER (WHERE v.valeur = -1) AS naime_pas
           FROM portfolio p LEFT JOIN portfolio_votes v ON v.portfolio_id = p.id
           WHERE p.artisan_id = %s AND p.est_public""", (artisan_id,))
    r = cur.fetchone()
    return {"nb_realisations": r["nb"], "appreciations": r["aime"],
            "non_appreciations": r["naime_pas"], "etoiles": etoiles(r["aime"], r["naime_pas"])}


@app.get("/api/feed")
def feed():
    with tx() as cur:
        cur.execute(
            """SELECT a.id, a.titre, a.contenu, a.type, a.photo_url, a.created_at, a.auteur_id,
                      u.nom AS auteur_nom, u.type_metier AS auteur_metier, 'actualite' AS source
               FROM actualites a LEFT JOIN users u ON u.id = a.auteur_id
               ORDER BY a.created_at DESC LIMIT 20""")
        a = cur.fetchall()
        cur.execute(
            """SELECT p.id, p.titre, p.description, p.photos, p.created_at, p.artisan_id AS auteur_id,
                      u.nom AS artisan_nom, u.nom AS auteur_nom, u.type_metier AS auteur_metier, p.type_metier, 'portfolio' AS source
               FROM portfolio p JOIN users u ON p.artisan_id = u.id
               WHERE p.est_public = TRUE ORDER BY p.created_at DESC LIMIT 20""")
        p = cur.fetchall()
    return ok(sorted(a + p, key=lambda x: x["created_at"], reverse=True)[:30])


@app.get("/api/artisans/<int:artisan_id>/reputation")
def reputation(artisan_id):
    with tx() as cur:
        cur.execute("SELECT COALESCE(AVG(note), 0) AS moyenne FROM avis_clients WHERE artisan_id = %s", (artisan_id,))
        moyenne = cur.fetchone()["moyenne"]
        cur.execute("SELECT COUNT(*) AS n FROM chantiers WHERE artisan_id = %s AND statut = 'cloture'", (artisan_id,))
        n = cur.fetchone()["n"]
        cur.execute("SELECT titre, est_verifie FROM certifications WHERE artisan_id = %s", (artisan_id,))
        certs = cur.fetchall()
        st = stats_appreciations(cur, artisan_id)
    indice = float(moyenne) * 10 + min(n * 2, 20) + (30 if any(c["est_verifie"] for c in certs) else 0)
    return ok({"indice_confiance": round(indice, 1), "certifications": certs, **st})


@app.get("/api/produits")
def get_produits():
    t = read_token()
    with tx() as cur:
        origine = None
        if t:
            cur.execute("SELECT fournisseur_origine_id FROM users WHERE id = %s", (t[0],))
            r = cur.fetchone()
            origine = r["fournisseur_origine_id"] if r else None
        cur.execute(
            """SELECT p.id, p.nom, p.description, p.prix_unitaire, p.unite, p.categorie, p.en_stock,
                      f.nom AS fournisseur_nom
               FROM produits p LEFT JOIN fournisseurs f ON f.id = p.fournisseur_id
               ORDER BY (p.fournisseur_id = %s) DESC NULLS LAST, p.id DESC""", (origine,))
        return ok(cur.fetchall())


# ---------- Artisan : chantiers, tâches, portfolio ----------
@app.get("/api/artisans/<int:artisan_id>/chantiers")
@auth_required("artisan", "admin")
def get_chantiers(artisan_id):
    if artisan_id != g.user_id and g.role != "admin":
        raise Abort("Accès refusé", 403)
    with tx() as cur:
        cur.execute("SELECT id, titre, statut, localisation, type_metier FROM chantiers WHERE artisan_id = %s ORDER BY created_at DESC", (artisan_id,))
        return ok(cur.fetchall())


@app.post("/api/chantiers")
@auth_required("artisan")
def create_chantier():
    d = request.get_json(silent=True) or {}
    titre = str(d.get("titre", "")).strip()
    if not titre:
        raise Abort("Titre requis")
    with tx() as cur:
        metier = d.get("type_metier")
        if metier not in METIERS:
            cur.execute("SELECT type_metier FROM users WHERE id = %s", (g.user_id,))
            metier = cur.fetchone()["type_metier"]
        if metier not in METIERS:
            raise Abort("Métier requis")
        cur.execute(
            """INSERT INTO chantiers (artisan_id, titre, type_metier, statut, localisation)
               VALUES (%s,%s,%s,'en_cours',%s) RETURNING id, titre, statut, localisation, type_metier""",
            (g.user_id, titre, metier, d.get("localisation")))
        return ok(cur.fetchone(), 201)


@app.get("/api/chantiers/<int:chantier_id>/taches")
@auth_required("artisan")
def get_taches(chantier_id):
    with tx() as cur:
        if not own_chantier(cur, chantier_id):
            raise Abort("Chantier introuvable", 404)
        cur.execute("SELECT id, nom, est_coche FROM taches_chantier WHERE chantier_id = %s ORDER BY id", (chantier_id,))
        return ok(cur.fetchall())


@app.put("/api/taches/<int:tache_id>/toggle")
@auth_required("artisan")
def toggle_tache(tache_id):
    d = request.get_json(silent=True) or {}
    with tx() as cur:
        cur.execute(
            """UPDATE taches_chantier t SET est_coche = %s FROM chantiers c
               WHERE t.id = %s AND t.chantier_id = c.id AND c.artisan_id = %s RETURNING t.id""",
            (bool(d.get("est_coche")), tache_id, g.user_id))
        if not cur.fetchone():
            raise Abort("Tâche introuvable", 404)
    return ok()


@app.route("/api/chantiers/<int:chantier_id>/cloture", methods=["POST", "PUT"])
@auth_required("artisan")
def cloturer(chantier_id):
    with tx() as cur:
        cur.execute("UPDATE chantiers SET statut = 'cloture' WHERE id = %s AND artisan_id = %s RETURNING id",
                    (chantier_id, g.user_id))
        if not cur.fetchone():
            raise Abort("Chantier introuvable", 404)
    return ok({"id": chantier_id, "statut": "cloture"})


@app.post("/api/artisans/<int:artisan_id>/portfolio")
@auth_required("artisan")
def add_portfolio(artisan_id):
    if artisan_id != g.user_id:
        raise Abort("Accès refusé", 403)
    d = request.get_json(silent=True) or {}
    titre = str(d.get("titre", "")).strip()
    if not titre or len(titre) > 255:
        raise Abort("Titre requis (255 caractères maximum)")
    photos = d.get("photos") or []
    if not isinstance(photos, list) or len(photos) > 5 or not all(photo_ok(x) for x in photos):
        raise Abort("Photos invalides (5 maximum, envoyées depuis l'appli)")
    if not quota_ok(f"pf:{g.user_id}", 20, 86400):
        raise Abort("Limite de publications atteinte pour aujourd'hui", 429)
    description = str(d.get("description") or "").strip()[:2000] or None
    with tx() as cur:
        metier = d.get("type_metier")
        if metier not in METIERS:
            cur.execute("SELECT type_metier FROM users WHERE id = %s", (g.user_id,))
            metier = cur.fetchone()["type_metier"]
        if metier not in METIERS:
            raise Abort("Métier requis")
        chantier_id = d.get("chantier_id")
        if chantier_id and not own_chantier(cur, chantier_id):
            raise Abort("Chantier introuvable", 404)
        cur.execute(
            """INSERT INTO portfolio (artisan_id, chantier_id, titre, description, type_metier, photos, est_public)
               VALUES (%s,%s,%s,%s,%s,%s,%s) RETURNING id""",
            (g.user_id, chantier_id, titre, description, metier, Json(photos), bool(d.get("est_public", True))))
        return ok(cur.fetchone(), 201)


@app.put("/api/portfolio/<int:pid>/vote")
@auth_required()
def voter(pid):
    d = request.get_json(silent=True) or {}
    v = d.get("valeur")
    if type(v) is not int or v not in (1, -1, 0):
        raise Abort("Valeur invalide")
    with tx() as cur:
        cur.execute("SELECT artisan_id, est_public, verrouille FROM portfolio WHERE id = %s FOR SHARE", (pid,))
        p = cur.fetchone()
        if not p or not p["est_public"]:
            raise Abort("Réalisation introuvable", 404)
        if p["artisan_id"] == g.user_id:
            raise Abort("Tu ne peux pas apprécier ta propre réalisation", 403)
        if p["verrouille"]:
            raise Abort("Cette réalisation est verrouillée", 423)
        if v == 0:
            cur.execute("DELETE FROM portfolio_votes WHERE portfolio_id = %s AND user_id = %s", (pid, g.user_id))
        else:
            cur.execute(
                """INSERT INTO portfolio_votes (portfolio_id, user_id, valeur) VALUES (%s,%s,%s)
                   ON CONFLICT (portfolio_id, user_id) DO UPDATE SET valeur = EXCLUDED.valeur""",
                (pid, g.user_id, v))
        cur.execute(
            """SELECT COUNT(valeur) FILTER (WHERE valeur = 1) AS aime,
                      COUNT(valeur) FILTER (WHERE valeur = -1) AS naime_pas
               FROM portfolio_votes WHERE portfolio_id = %s""", (pid,))
        r = cur.fetchone()
    return ok({"aime": r["aime"], "naime_pas": r["naime_pas"], "ma_valeur": v or None})


@app.put("/api/portfolio/<int:pid>/verrou")
@auth_required("artisan")
def verrou(pid):
    d = request.get_json(silent=True) or {}
    with tx() as cur:
        cur.execute("UPDATE portfolio SET verrouille = %s WHERE id = %s AND artisan_id = %s RETURNING id, verrouille",
                    (bool(d.get("verrouille", True)), pid, g.user_id))
        r = cur.fetchone()
        if not r:
            raise Abort("Réalisation introuvable", 404)
    return ok(r)


@app.delete("/api/portfolio/<int:pid>")
@auth_required("artisan")
def del_portfolio(pid):
    with tx() as cur:
        cur.execute(
            """DELETE FROM portfolio WHERE id = %s AND artisan_id = %s
               AND NOT EXISTS (SELECT 1 FROM portfolio_votes WHERE portfolio_id = portfolio.id) RETURNING id""",
            (pid, g.user_id))
        if not cur.fetchone():
            raise Abort("Introuvable, ou déjà appréciée (suppression impossible)", 409)
    return ok()


# ---------- Demandes clients et devis ----------
METIERS_DEMANDE = ("plomberie", "electricite", "maconnerie", "menuiserie", "peinture", "carrelage", "couverture", "autre")


@app.get("/api/demandes")
@auth_required("artisan", "admin")
def get_demandes():
    with tx() as cur:
        cur.execute(
            """SELECT d.id, d.titre, d.description, d.localisation, d.created_at,
                      CASE WHEN d.description_audio LIKE '/uploads/%' THEN d.description_audio END AS audio_url,
                      u.nom AS client_nom, COALESCE(d.contact, u.telephone) AS client_tel
               FROM demandes_clients d JOIN users u ON d.client_id = u.id
               WHERE d.statut = 'en_attente' ORDER BY d.created_at DESC""")
        return ok(cur.fetchall())


@app.post("/api/demandes")
@auth_required("client")
def create_demande():
    d = request.get_json(silent=True) or {}
    metier = str(d.get("type_metier") or "").strip()
    if metier not in METIERS_DEMANDE:
        raise Abort("Métier invalide")
    description = str(d.get("description") or "").strip()[:2000] or None
    audio = d.get("audio_url") or None
    if audio and not audio_ok(audio):
        raise Abort("Message vocal invalide")
    if not description and not audio:
        raise Abort("Décris ton besoin : message vocal ou texte")
    localisation = str(d.get("localisation") or "").strip()[:255]
    if not localisation:
        raise Abort("Indique ta localisation")
    contact = clean_phone(d.get("telephone"))
    if contact and not 8 <= len(contact) <= 15:
        raise Abort("Numéro de téléphone invalide")
    if not quota_ok(f"dem:{g.user_id}", 5, 86400):
        raise Abort("Tu as déjà envoyé plusieurs demandes aujourd'hui, réessaie demain", 429)
    titre = "Besoin : autre" if metier == "autre" else f"Besoin en {metier.capitalize()}"
    with tx() as cur:
        cur.execute(
            """INSERT INTO demandes_clients (client_id, titre, description, description_audio, type_metier,
                                             localisation, contact, statut)
               VALUES (%s,%s,%s,%s,%s,%s,%s,'en_attente') RETURNING id, statut""",
            (g.user_id, titre, description, audio, metier if metier in METIERS else None, localisation, contact or None))
        return ok(cur.fetchone(), 201)


@app.post("/api/artisans/<int:artisan_id>/demandes/<int:demande_id>/repondre")
@auth_required("artisan")
def repondre(artisan_id, demande_id):
    if artisan_id != g.user_id:
        raise Abort("Accès refusé", 403)
    d = request.get_json(silent=True) or {}
    lignes = d.get("lignes")
    with tx() as cur:
        cur.execute(
            """UPDATE demandes_clients SET statut = 'repondu', artisan_id = %s
               WHERE id = %s AND statut = 'en_attente'
               RETURNING titre, client_id, type_metier, localisation""", (g.user_id, demande_id))
        dem = cur.fetchone()
        if not dem:
            raise Abort("Demande introuvable ou déjà traitée", 409)
        cur.execute("SELECT type_metier, zone_intervention FROM users WHERE id = %s", (g.user_id,))
        moi = cur.fetchone()
        metier = dem["type_metier"] or moi["type_metier"]
        if not metier:
            raise Abort("Renseigne ton métier avant de répondre", 400)
        if not lignes and d.get("montant"):
            lignes = [{"designation": dem["titre"], "quantite": 1, "prix_unitaire": d["montant"]}]
        cur.execute(
            """INSERT INTO chantiers (artisan_id, client_id, titre, type_metier, statut, localisation)
               VALUES (%s,%s,%s,%s,'en_cours',%s) RETURNING id""",
            (g.user_id, dem["client_id"], dem["titre"], metier, dem["localisation"] or moi["zone_intervention"]))
        chantier_id = cur.fetchone()["id"]
        cur.execute("INSERT INTO taches_chantier (chantier_id, nom) VALUES (%s, 'Prise de contact client'), (%s, 'Achat matériaux')",
                    (chantier_id, chantier_id))
        devis = None
        if lignes:
            devis = creer_devis(cur, dem["titre"], lignes, g.user_id, client_id=dem["client_id"],
                                demande_id=demande_id, chantier_id=chantier_id, statut="envoye")
    return ok({"chantier_id": chantier_id, "devis": devis}, 201)


@app.post("/api/devis")
@auth_required("artisan")
def post_devis():
    d = request.get_json(silent=True) or {}
    objet = str(d.get("objet", "")).strip()
    if not objet:
        raise Abort("Objet requis")
    with tx() as cur:
        chantier_id = d.get("chantier_id")
        if chantier_id and not own_chantier(cur, chantier_id):
            raise Abort("Chantier introuvable", 404)
        devis = creer_devis(cur, objet, d.get("lignes"), g.user_id,
                            client_nom=d.get("client_nom"), chantier_id=chantier_id)
    return ok(devis, 201)


@app.get("/api/devis")
@auth_required("artisan")
def list_devis():
    with tx() as cur:
        cur.execute("SELECT id, numero, objet, client_nom, total, devise, statut, created_at FROM devis WHERE artisan_id = %s ORDER BY created_at DESC LIMIT 100", (g.user_id,))
        return ok(cur.fetchall())


@app.get("/api/devis/<int:devis_id>")
@auth_required()
def get_devis(devis_id):
    with tx() as cur:
        cur.execute(
            """SELECT d.id, d.numero, d.objet, d.client_nom, d.lignes, d.total, d.devise, d.statut, d.created_at, u.nom AS artisan_nom, u.telephone AS artisan_tel, u.zone_intervention AS artisan_zone FROM devis d JOIN users u ON u.id = d.artisan_id
               WHERE d.id = %s AND (d.artisan_id = %s OR (d.client_id = %s AND d.statut <> 'brouillon'))""",
            (devis_id, g.user_id, g.user_id))
        r = cur.fetchone()
        if not r:
            raise Abort("Devis introuvable", 404)
        return ok(r)


@app.put("/api/devis/<int:devis_id>/statut")
@auth_required("artisan", "client")
def statut_devis(devis_id):
    d = request.get_json(silent=True) or {}
    nouveau = d.get("statut")
    permis = {"artisan": {("brouillon", "envoye")},
              "client": {("envoye", "accepte"), ("envoye", "refuse")}}
    col = "artisan_id" if g.role == "artisan" else "client_id"
    with tx() as cur:
        cur.execute("SELECT artisan_id, client_id, statut FROM devis WHERE id = %s FOR UPDATE", (devis_id,))
        dv = cur.fetchone()
        if not dv or dv[col] != g.user_id:
            raise Abort("Devis introuvable", 404)
        if (dv["statut"], nouveau) not in permis[g.role]:
            raise Abort("Changement de statut non autorisé", 409)
        cur.execute("UPDATE devis SET statut = %s WHERE id = %s", (nouveau, devis_id))
    return ok({"id": devis_id, "statut": nouveau})


# ---------- Photos ----------
def type_image(tete):
    if tete.startswith(b"\xff\xd8\xff"):
        return "jpg"
    if tete.startswith(b"\x89PNG\r\n\x1a\n"):
        return "png"
    if tete[:4] == b"RIFF" and tete[8:12] == b"WEBP":
        return "webp"
    return None


@app.post("/api/upload")
@auth_required()
def upload():
    f = request.files.get("photo")
    if not f:
        raise Abort("Photo manquante")
    if not quota_ok(f"up:{g.user_id}", 30, 3600):
        raise Abort("Trop d'envois, réessaie plus tard", 429)
    data = f.read(6 * 1024 * 1024 + 1)
    if len(data) > 6 * 1024 * 1024:
        raise Abort("Photo trop lourde (6 Mo maximum)", 413)
    ext = type_image(data[:12])
    if not ext:
        raise Abort("Format non pris en charge (JPG, PNG ou WebP)")
    os.makedirs(UPLOAD_DIR, exist_ok=True)
    nom = f"{uuid.uuid4().hex}.{ext}"
    with open(os.path.join(UPLOAD_DIR, nom), "wb") as out:
        out.write(data)
    return ok({"url": f"/uploads/{nom}"}, 201)


@app.get("/uploads/<nom>")
def get_upload(nom):
    if not re.fullmatch(r"[0-9a-f]{32}\.(jpg|png|webp|webm|ogg|m4a|wav)", nom):
        raise Abort("Introuvable", 404)
    return send_from_directory(UPLOAD_DIR, nom, max_age=30 * 86400)


def type_audio(t):
    if t.startswith(b"\x1a\x45\xdf\xa3"):
        return "webm"
    if t.startswith(b"OggS"):
        return "ogg"
    if t[4:8] == b"ftyp":
        return "m4a"
    if t[:4] == b"RIFF" and t[8:12] == b"WAVE":
        return "wav"
    return None


def audio_ok(u):
    return isinstance(u, str) and re.fullmatch(r"/uploads/[0-9a-f]{32}\.(webm|ogg|m4a|wav)", u) is not None


@app.post("/api/upload-audio")
@auth_required()
def upload_audio():
    f = request.files.get("audio")
    if not f:
        raise Abort("Enregistrement manquant")
    if not quota_ok(f"up:{g.user_id}", 30, 3600):
        raise Abort("Trop d'envois, réessaie plus tard", 429)
    data = f.read(3 * 1024 * 1024 + 1)
    if len(data) > 3 * 1024 * 1024:
        raise Abort("Message vocal trop lourd", 413)
    ext = type_audio(data[:12])
    if not ext:
        raise Abort("Format audio non pris en charge")
    os.makedirs(UPLOAD_DIR, exist_ok=True)
    nom = f"{uuid.uuid4().hex}.{ext}"
    with open(os.path.join(UPLOAD_DIR, nom), "wb") as out:
        out.write(data)
    return ok({"url": f"/uploads/{nom}"}, 201)


# ---------- Veille sectorielle ----------
@app.post("/api/actualites")
@auth_required("artisan", "fournisseur", "admin")
def post_actu():
    d = request.get_json(silent=True) or {}
    titre = str(d.get("titre", "")).strip()
    contenu = str(d.get("contenu", "")).strip()
    if not titre or len(titre) > 200 or not contenu or len(contenu) > 5000:
        raise Abort("Titre (200 caractères max.) et description (5000 max.) requis")
    typ = d.get("type") if d.get("type") in ("info", "realisation", "alerte") else "info"
    photo = d.get("photo_url") or None
    if photo and not photo_ok(photo):
        raise Abort("Photo invalide")
    if not quota_ok(f"actu:{g.user_id}", 10, 86400):
        raise Abort("Limite de publications atteinte pour aujourd'hui", 429)
    with tx() as cur:
        cur.execute(
            """INSERT INTO actualites (titre, contenu, type, auteur_id, photo_url)
               VALUES (%s,%s,%s,%s,%s) RETURNING id""", (titre, contenu, typ, g.user_id, photo))
        return ok(cur.fetchone(), 201)


@app.delete("/api/actualites/<int:aid>")
@auth_required()
def del_actu(aid):
    with tx() as cur:
        cur.execute("DELETE FROM actualites WHERE id = %s AND (auteur_id = %s OR %s) RETURNING id",
                    (aid, g.user_id, g.role == "admin"))
        if not cur.fetchone():
            raise Abort("Publication introuvable", 404)
    return ok()


# ---------- Recherche et profils ----------
def echapper_like(q):
    return re.sub(r"([\\%_])", r"\\\1", q)


@app.get("/api/users/search")
@auth_required()
def chercher():
    q = (request.args.get("q") or "").strip()[:60]
    if len(q) < 2:
        return ok([])
    like = f"%{echapper_like(q)}%"
    with tx() as cur:
        cur.execute(
            """SELECT id, nom, role, type_metier, zone_intervention, est_verifie FROM users
               WHERE role IN ('artisan', 'fournisseur')
                 AND (nom ILIKE %s OR zone_intervention ILIKE %s OR type_metier::text ILIKE %s)
               ORDER BY nom LIMIT 20""", (like, like, like))
        users = cur.fetchall()
        ids = [u["id"] for u in users]
        nets = {}
        if ids:
            cur.execute(
                """SELECT p.artisan_id, COALESCE(SUM(v.valeur), 0) AS net
                   FROM portfolio p JOIN portfolio_votes v ON v.portfolio_id = p.id
                   WHERE p.est_public AND p.artisan_id = ANY(%s) GROUP BY p.artisan_id""", (ids,))
            nets = {r["artisan_id"]: int(r["net"]) for r in cur.fetchall()}
    for u in users:
        u["etoiles"] = min(5, max(nets.get(u["id"], 0), 0) // POINTS_PAR_ETOILE)
    return ok(users)


@app.get("/api/users/<int:uid>/profil")
@auth_required()
def profil_public(uid):
    with tx() as cur:
        cur.execute(
            """SELECT id, role, nom, type_metier, zone_intervention, bio, est_verifie, created_at
               FROM users WHERE id = %s AND (role IN ('artisan', 'fournisseur') OR id = %s)""", (uid, g.user_id))
        u = cur.fetchone()
        if not u:
            raise Abort("Profil introuvable", 404)
        u["est_moi"] = (uid == g.user_id)
        u["stats"] = stats_appreciations(cur, uid)
        cur.execute("SELECT id, titre, est_verifie FROM certifications WHERE artisan_id = %s ORDER BY id", (uid,))
        u["certifications"] = cur.fetchall()
        cur.execute(
            """SELECT p.id, p.titre, p.description, p.type_metier, p.photos, p.verrouille, p.created_at,
                      COUNT(v.valeur) FILTER (WHERE v.valeur = 1) AS aime,
                      COUNT(v.valeur) FILTER (WHERE v.valeur = -1) AS naime_pas,
                      (SELECT valeur FROM portfolio_votes WHERE portfolio_id = p.id AND user_id = %s) AS ma_valeur
               FROM portfolio p LEFT JOIN portfolio_votes v ON v.portfolio_id = p.id
               WHERE p.artisan_id = %s AND p.est_public
               GROUP BY p.id ORDER BY p.created_at DESC LIMIT 50""", (g.user_id, uid))
        u["realisations"] = cur.fetchall()
    return ok(u)


@app.put("/api/me/profil")
@auth_required()
def maj_profil():
    d = request.get_json(silent=True) or {}
    sets, vals = [], []
    if "nom" in d:
        nom = str(d["nom"]).strip()
        if not nom or len(nom) > 255:
            raise Abort("Nom invalide")
        sets.append("nom = %s"); vals.append(nom)
    if "zone_intervention" in d:
        sets.append("zone_intervention = %s"); vals.append(str(d["zone_intervention"] or "").strip()[:255] or None)
    if "bio" in d:
        sets.append("bio = %s"); vals.append(str(d["bio"] or "").strip()[:500] or None)
    if "type_metier" in d and g.role == "artisan":
        if d["type_metier"] not in METIERS:
            raise Abort("Métier invalide")
        sets.append("type_metier = %s"); vals.append(d["type_metier"])
    if not sets:
        raise Abort("Rien à modifier")
    with tx() as cur:
        cur.execute(f"UPDATE users SET {', '.join(sets)} WHERE id = %s RETURNING id, nom, type_metier, zone_intervention, bio",
                    vals + [g.user_id])
        return ok(cur.fetchone())


@app.post("/api/certifications")
@auth_required("artisan")
def add_certif():
    d = request.get_json(silent=True) or {}
    titre = str(d.get("titre", "")).strip()
    if not titre or len(titre) > 255:
        raise Abort("Intitulé requis")
    with tx() as cur:
        cur.execute("SELECT COUNT(*) AS n FROM certifications WHERE artisan_id = %s", (g.user_id,))
        if cur.fetchone()["n"] >= 20:
            raise Abort("Limite atteinte (20)")
        cur.execute("INSERT INTO certifications (artisan_id, titre, est_verifie) VALUES (%s,%s,FALSE) RETURNING id, titre, est_verifie",
                    (g.user_id, titre))
        return ok(cur.fetchone(), 201)


# ---------- Factures proforma ----------
def lire_facture(cur, fid, uid):
    cur.execute(
        """SELECT f.id, f.numero, f.objet, f.client_nom, f.lignes, f.total, f.deja_paye, f.devise, f.statut,
                  f.created_at, f.chantier_id, u.nom AS artisan_nom, u.telephone AS artisan_tel,
                  u.zone_intervention AS artisan_zone
           FROM factures f JOIN users u ON u.id = f.artisan_id
           WHERE f.id = %s AND (f.artisan_id = %s OR f.client_id = %s)""", (fid, uid, uid))
    r = cur.fetchone()
    if not r:
        raise Abort("Facture introuvable", 404)
    r["total"], r["deja_paye"] = int(r["total"]), int(r["deja_paye"])
    r["reste"] = r["total"] - r["deja_paye"]
    r["titre_document"] = TITRE_FACTURE
    r["mention"] = MENTION_FACTURE
    return r


def montant(v):
    try:
        return Decimal(str(v)).quantize(Decimal(1), rounding=ROUND_HALF_UP)
    except InvalidOperation:
        raise Abort("Montant invalide")


@app.post("/api/factures")
@auth_required("artisan")
def post_facture():
    d = request.get_json(silent=True) or {}
    objet = str(d.get("objet", "")).strip()
    lignes = d.get("lignes")
    client_id = None
    client_nom = str(d.get("client_nom") or "").strip() or None
    chantier_id, devis_id = d.get("chantier_id"), d.get("devis_id")
    for x in (chantier_id, devis_id):
        if x is not None and type(x) is not int:
            raise Abort("Référence invalide")
    with tx() as cur:
        if devis_id:
            cur.execute("SELECT objet, lignes, client_id, client_nom, chantier_id FROM devis WHERE id = %s AND artisan_id = %s",
                        (devis_id, g.user_id))
            dv = cur.fetchone()
            if not dv:
                raise Abort("Devis introuvable", 404)
            objet = objet or dv["objet"]
            lignes = lignes or dv["lignes"]
            client_id = dv["client_id"]
            client_nom = client_nom or dv["client_nom"]
            chantier_id = chantier_id or dv["chantier_id"]
        if chantier_id:
            cur.execute("SELECT client_id, titre FROM chantiers WHERE id = %s AND artisan_id = %s", (chantier_id, g.user_id))
            ch = cur.fetchone()
            if not ch:
                raise Abort("Chantier introuvable", 404)
            client_id = client_id or ch["client_id"]
            objet = objet or ch["titre"]
        if not objet or len(objet) > 255:
            raise Abort("Objet requis")
        if client_id and not client_nom:
            cur.execute("SELECT nom FROM users WHERE id = %s", (client_id,))
            client_nom = cur.fetchone()["nom"]
        lignes, total = calc_lignes(lignes)
        paye = montant(d.get("deja_paye") or 0)
        if paye < 0 or paye > total:
            raise Abort("Le montant déjà payé doit être compris entre 0 et le total")
        cur.execute(
            """INSERT INTO factures (artisan_id, client_id, client_nom, chantier_id, devis_id, objet, lignes, total, deja_paye, statut)
               VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s) RETURNING id""",
            (g.user_id, client_id, client_nom, chantier_id, devis_id, objet, Json(lignes), total, paye,
             "payee" if paye == total else "envoyee"))
        fid = cur.fetchone()["id"]
        cur.execute("UPDATE factures SET numero = %s WHERE id = %s", (f"FP-{datetime.now().year}-{fid:05d}", fid))
        return ok(lire_facture(cur, fid, g.user_id), 201)


@app.get("/api/factures")
@auth_required("artisan", "client")
def liste_factures():
    col = "artisan_id" if g.role == "artisan" else "client_id"
    with tx() as cur:
        cur.execute(
            f"""SELECT id, numero, objet, client_nom, total, deja_paye, devise, statut, created_at
                FROM factures WHERE {col} = %s ORDER BY created_at DESC LIMIT 100""", (g.user_id,))
        rows = cur.fetchall()
    for r in rows:
        r["total"], r["deja_paye"] = int(r["total"]), int(r["deja_paye"])
    return ok(rows)


@app.get("/api/factures/<int:fid>")
@auth_required()
def get_facture(fid):
    with tx() as cur:
        return ok(lire_facture(cur, fid, g.user_id))


@app.put("/api/factures/<int:fid>/paiement")
@auth_required("artisan")
def paiement(fid):
    d = request.get_json(silent=True) or {}
    paye = montant(d.get("deja_paye"))
    with tx() as cur:
        cur.execute("SELECT total FROM factures WHERE id = %s AND artisan_id = %s FOR UPDATE", (fid, g.user_id))
        f = cur.fetchone()
        if not f:
            raise Abort("Facture introuvable", 404)
        if paye < 0 or paye > f["total"]:
            raise Abort("Le montant déjà payé doit être compris entre 0 et le total")
        cur.execute("UPDATE factures SET deja_paye = %s, statut = %s WHERE id = %s",
                    (paye, "payee" if paye == f["total"] else "envoyee", fid))
        return ok(lire_facture(cur, fid, g.user_id))


# ---------- Fournisseur ----------
@app.post("/api/fournisseur/produits")
@auth_required("fournisseur")
def add_produit():
    d = request.get_json(silent=True) or {}
    nom = str(d.get("nom", "")).strip()
    unite = str(d.get("unite", "")).strip()
    try:
        prix = Decimal(str(d.get("prix")))
    except InvalidOperation:
        raise Abort("Prix invalide")
    if not nom or not unite or not prix.is_finite() or prix < 0:
        raise Abort("Nom, prix et unité requis")
    cat = d.get("categorie") or "Divers"
    with tx() as cur:
        fid = mon_fournisseur(cur)
        cur.execute(
            """INSERT INTO produits (fournisseur_id, nom, description, categorie, prix_unitaire, unite, en_stock)
               VALUES (%s,%s,%s,%s,%s,%s,%s)
               RETURNING id, nom, description, categorie, prix_unitaire, unite, en_stock""",
            (fid, nom, d.get("description") or cat, cat, prix, unite, bool(d.get("en_stock", True))))
        return ok(cur.fetchone(), 201)


@app.get("/api/fournisseur/commandes")
@auth_required("fournisseur")
def get_commandes():
    with tx() as cur:
        fid = mon_fournisseur(cur)
        cur.execute(
            """SELECT id, artisan_nom AS artisan, chantier_nom AS chantier, statut, articles,
                      to_char(created_at, 'DD/MM/YYYY HH24:MI') AS date
               FROM commandes_fournisseurs WHERE fournisseur_id = %s ORDER BY created_at DESC""", (fid,))
        return ok(cur.fetchall())


@app.put("/api/commandes/<int:commande_id>/statut")
@auth_required("fournisseur")
def update_statut(commande_id):
    d = request.get_json(silent=True) or {}
    statut = d.get("statut")
    if not isinstance(statut, str) or not 0 < len(statut) <= 50:
        raise Abort("Statut invalide")
    with tx() as cur:
        fid = mon_fournisseur(cur)
        cur.execute("UPDATE commandes_fournisseurs SET statut = %s WHERE id = %s AND fournisseur_id = %s RETURNING statut",
                    (statut, commande_id, fid))
        r = cur.fetchone()
        if not r:
            raise Abort("Commande introuvable", 404)
    return jsonify({"status": "success", "statut": r["statut"]}), 200


if __name__ == "__main__":
    if len(sys.argv) == 4 and sys.argv[1] == "setpw":
        # python app.py setpw <id_utilisateur> <mot_de_passe>
        with tx() as cur:
            cur.execute("UPDATE users SET mot_de_passe_hash = %s WHERE id = %s RETURNING nom, telephone, role",
                        (generate_password_hash(sys.argv[3]), int(sys.argv[2])))
            print(cur.fetchone())
    else:
        app.run(host=os.environ.get("HOST", "127.0.0.1"), port=int(os.environ.get("PORT", "5000")), debug=False)
