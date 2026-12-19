import os
import re
import sys
import time
import unicodedata
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
from functools import wraps

import jwt
import psycopg2
from dotenv import load_dotenv
from flask import Flask, g, jsonify, request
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

app = Flask(__name__)
app.config["MAX_CONTENT_LENGTH"] = 2 * 1024 * 1024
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
@app.get("/api/feed")
def feed():
    with tx() as cur:
        cur.execute("SELECT id, titre, contenu, created_at, 'actualite' AS source FROM actualites ORDER BY created_at DESC LIMIT 10")
        a = cur.fetchall()
        cur.execute(
            """SELECT p.id, p.titre, p.description, p.created_at, u.nom AS artisan_nom, 'portfolio' AS source
               FROM portfolio p JOIN users u ON p.artisan_id = u.id
               WHERE p.est_public = TRUE ORDER BY p.created_at DESC LIMIT 15""")
        p = cur.fetchall()
    return ok(sorted(a + p, key=lambda x: x["created_at"], reverse=True))


@app.get("/api/artisans/<int:artisan_id>/reputation")
def reputation(artisan_id):
    with tx() as cur:
        cur.execute("SELECT COALESCE(AVG(note), 0) AS moyenne FROM avis_clients WHERE artisan_id = %s", (artisan_id,))
        moyenne = cur.fetchone()["moyenne"]
        cur.execute("SELECT COUNT(*) AS n FROM chantiers WHERE artisan_id = %s AND statut = 'cloture'", (artisan_id,))
        n = cur.fetchone()["n"]
        cur.execute("SELECT titre, est_verifie FROM certifications WHERE artisan_id = %s", (artisan_id,))
        certs = cur.fetchall()
    indice = float(moyenne) * 10 + min(n * 2, 20) + (30 if any(c["est_verifie"] for c in certs) else 0)
    return ok({"indice_confiance": round(indice, 1), "certifications": certs})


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
    if not titre:
        raise Abort("Titre requis")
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
            (g.user_id, chantier_id, titre, d.get("description"), metier,
             Json(d.get("photos") or []), bool(d.get("est_public", True))))
        return ok(cur.fetchone(), 201)


# ---------- Demandes clients et devis ----------
@app.get("/api/demandes")
@auth_required("artisan", "admin")
def get_demandes():
    with tx() as cur:
        cur.execute(
            """SELECT d.id, d.titre, d.description_audio, d.description, d.localisation, d.created_at,
                      u.nom AS client_nom, u.telephone AS client_tel
               FROM demandes_clients d JOIN users u ON d.client_id = u.id
               WHERE d.statut = 'en_attente' ORDER BY d.created_at DESC""")
        return ok(cur.fetchall())


@app.post("/api/demandes")
@auth_required("client")
def create_demande():
    d = request.get_json(silent=True) or {}
    metier = d.get("type_metier")
    metier_db = metier if metier in METIERS else None
    titre = f"Besoin en {str(metier or 'divers').capitalize()}"
    with tx() as cur:
        cur.execute(
            """INSERT INTO demandes_clients (client_id, titre, description, type_metier, localisation, statut)
               VALUES (%s,%s,%s,%s,%s,'en_attente') RETURNING id, statut""",
            (g.user_id, titre, d.get("description"), metier_db, d.get("localisation")))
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
