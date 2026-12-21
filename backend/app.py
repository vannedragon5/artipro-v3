import os
import re
import subprocess
import sys
import time
import uuid
import unicodedata
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
from functools import wraps
import calendar

import jwt
import psycopg2
from dotenv import load_dotenv
from flask import Flask, g, jsonify, request, send_from_directory
from flask_cors import CORS
from psycopg2 import errors
from psycopg2.extras import Json, RealDictCursor
from werkzeug.exceptions import HTTPException
from werkzeug.security import check_password_hash, generate_password_hash

load_dotenv(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".env"))
DATABASE_URL = os.environ["DATABASE_URL"]
JWT_SECRET = os.environ["JWT_SECRET"]
INVITE_CODE = os.environ.get("INVITE_CODE", "")
IA_VEILLE_API_KEY = os.environ.get("IA_VEILLE_API_KEY", "")
METIERS = (
    "technicien_general",
    "maconnerie",
    "electricite",
    "plomberie",
    "peinture",
    "carrelage",
    "menuiserie",
    "charpente_couverture",
    "soudure_ferronnerie",
    "vitrerie_aluminium",
    "staff_placo",
    "etancheite_isolation",
    "climatisation_froid",
    "energie_solaire",
    "informatique_reseaux",
    "telecoms_fibre",
    "securite_videosurveillance",
    "domotique_automatisme",
    "electromecanique",
    "maintenance_industrielle",
    "genie_civil",
    "amenagement_paysager",
    "chef_projet_travaux",
    "autre",
)
ROLES_TERRAIN = ("artisan", "technicien")
TYPES_ACTU = ("info", "realisation", "alerte", "avancement", "astuce")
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


def read_visitor():
    v = (request.headers.get("X-Visitor-Id") or "").strip()
    if re.fullmatch(r"[a-zA-Z0-9_-]{8,64}", v):
        return v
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


def ia_required():
    """Authentifie un service IA externe via clé API (X-IA-Key).

    Échoue fermé : si aucune clé n'est configurée côté serveur, l'endpoint est
    désactivé plutôt que d'être laissé ouvert.
    """
    def deco(fn):
        @wraps(fn)
        def wrapper(*a, **kw):
            if not IA_VEILLE_API_KEY:
                raise Abort("Publication IA non configurée sur le serveur", 503)
            cle = (request.headers.get("X-IA-Key") or "").strip()
            if not cle or cle != IA_VEILLE_API_KEY:
                raise Abort("Clé API IA invalide", 401)
            return fn(*a, **kw)
        return wrapper
    return deco


def clean_phone(v):
    return re.sub(r"\D", "", str(v or ""))


def est_privilegie(cur, uid=None):
    target = g.user_id if uid is None else uid
    if not target:
        return False
    cur.execute("SELECT est_privilegie FROM users WHERE id = %s", (target,))
    r = cur.fetchone()
    return bool(r and r["est_privilegie"])


def slugify(s):
    s = unicodedata.normalize("NFKD", str(s)).encode("ascii", "ignore").decode()
    return re.sub(r"[^a-z0-9]+", "-", s.lower()).strip("-")[:80]


def photo_ok(u):
    return isinstance(u, str) and re.fullmatch(r"/uploads/[0-9a-f]{32}\.(jpg|png|webp)", u) is not None


def clean_photos(photos, maxi=5):
    if not photos:
        return []
    if not isinstance(photos, list) or len(photos) > maxi or not all(photo_ok(x) for x in photos):
        raise Abort(f"Photos invalides ({maxi} maximum, envoyées depuis l'appli)")
    return photos


def clean_external_photos(photos, maxi=5):
    """Photos externes (URLs http/https) pour les publications IA."""
    if not photos:
        return []
    if not isinstance(photos, list) or len(photos) > maxi:
        raise Abort(f"Photos invalides ({maxi} maximum)")
    out = []
    for p in photos:
        if not isinstance(p, str):
            raise Abort("Photo invalide")
        p = p.strip()
        if not re.fullmatch(r"https?://[^\s]{8,500}", p):
            raise Abort("URL de photo invalide (http/https requis)")
        out.append(p)
    # dedupe keep order
    seen = set()
    uniq = []
    for p in out:
        if p not in seen:
            seen.add(p)
            uniq.append(p)
    return uniq


def clean_external_url(url):
    if url is None or str(url).strip() == "":
        return None
    url = str(url).strip()
    if not re.fullmatch(r"https?://[^\s]{8,500}", url):
        raise Abort("Lien source invalide")
    return url


def clean_tags(tags, maxi=10):
    if tags is None:
        return []
    if not isinstance(tags, list) or len(tags) > maxi:
        raise Abort(f"Étiquettes invalides ({maxi} maximum)")
    out = []
    for t in tags:
        if not isinstance(t, str):
            raise Abort("Étiquette invalide")
        t = t.strip()[:40]
        if t and t not in out:
            out.append(t)
    return out


def get_chantier_access(cur, chantier_id, user_id=None, user_role=None):
    """Retourne (chantier, role_sur_chantier).

    role_sur_chantier vaut : 'chef' (créateur du chantier / admin),
    'co_chef' (gère les équipes et l'avancement), 'responsable' (responsable
    d'une équipe), 'technicien' (membre) ou None (aucun accès).
    """
    uid = user_id if user_id is not None else getattr(g, "user_id", None)
    urole = user_role if user_role is not None else getattr(g, "role", None)
    cur.execute(
        """SELECT id, artisan_id, client_id, titre, description, type_metier, statut,
                  localisation, est_public, share_code, photos, date_lancement, date_cloture, created_at,
                  date_debut_prevue, marge_imprevu_jours
           FROM chantiers WHERE id = %s""", (chantier_id,))
    ch = cur.fetchone()
    if not ch:
        return None, None
    if urole == "admin" or ch["artisan_id"] == uid:
        return ch, "chef"
    if uid is not None and est_privilegie(cur, uid):
        return ch, "chef"
    if uid is not None:
        cur.execute(
            """SELECT role_chantier, equipe_id FROM chantier_membres
               WHERE chantier_id = %s AND user_id = %s AND statut = 'actif'""", (chantier_id, uid))
        m = cur.fetchone()
        if m:
            role = m["role_chantier"]
            if role == "chef":          # ancienne valeur = co-chef
                role = "co_chef"
            elif role not in ("co_chef", "responsable"):
                role = "technicien"
            return ch, role
    return ch, None


def require_chantier_member(cur, chantier_id):
    ch, role = get_chantier_access(cur, chantier_id)
    if not ch:
        raise Abort("Chantier introuvable", 404)
    if not role:
        raise Abort("Accès refusé à ce chantier", 403)
    return ch, role


def require_chantier_chef(cur, chantier_id):
    ch, role = require_chantier_member(cur, chantier_id)
    if role != "chef":
        raise Abort("Action réservée au chef d'équipe", 403)
    return ch


def require_chantier_gestion(cur, chantier_id):
    """Chef du chantier ou co-chef d'équipe : gestion opérationnelle
    (étapes, membres, invitations, infos du chantier, planning des équipes)."""
    ch, role = require_chantier_member(cur, chantier_id)
    if role not in ("chef", "co_chef"):
        raise Abort("Action réservée au chef ou au co-chef d'équipe", 403)
    return ch


def own_chantier(cur, chantier_id):
    ch, role = get_chantier_access(cur, chantier_id)
    return ch if role == "chef" else None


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


def link_pending_phone_invites(cur, user_id, phone):
    if not phone:
        return
    cur.execute(
        """SELECT id, chantier_id FROM chantier_membres
           WHERE telephone_invite = %s AND user_id IS NULL AND statut = 'invite'""", (phone,))
    for inv in cur.fetchall():
        cur.execute("SELECT id FROM chantier_membres WHERE chantier_id = %s AND user_id = %s",
                    (inv["chantier_id"], user_id))
        if cur.fetchone():
            cur.execute("DELETE FROM chantier_membres WHERE id = %s", (inv["id"],))
        else:
            cur.execute("UPDATE chantier_membres SET user_id = %s WHERE id = %s", (user_id, inv["id"]))


def accept_invite_by_token(cur, token, user_id):
    token = str(token or "").strip()
    if not token:
        return None
    cur.execute("SELECT id, chantier_id, equipe_id, user_id, statut FROM chantier_membres WHERE invite_token = %s FOR UPDATE",
                (token,))
    inv = cur.fetchone()
    if not inv:
        raise Abort("Lien d'invitation introuvable ou expiré", 404)
    cur.execute("SELECT artisan_id FROM chantiers WHERE id = %s", (inv["chantier_id"],))
    ch = cur.fetchone()
    if ch and ch["artisan_id"] == user_id:
        return {"chantier_id": inv["chantier_id"], "equipe_id": inv["equipe_id"]}
    # If the invite is already bound to a different user account, do not allow
    # another logged-in account to claim it (prevents account mix-ups).
    if inv["user_id"] is not None and int(inv["user_id"]) != int(user_id):
        raise Abort("Cette invitation est destinée à un autre compte. Connecte-toi avec le bon numéro.", 403)
    cur.execute("SELECT id, equipe_id FROM chantier_membres WHERE chantier_id = %s AND user_id = %s",
                (inv["chantier_id"], user_id))
    ex = cur.fetchone()
    if ex:
        cur.execute("UPDATE chantier_membres SET statut = 'actif', joined_at = COALESCE(joined_at, now()) WHERE id = %s",
                    (ex["id"],))
        if inv["id"] != ex["id"] and inv["user_id"] is None:
            cur.execute("DELETE FROM chantier_membres WHERE id = %s", (inv["id"],))
        return {"chantier_id": inv["chantier_id"], "equipe_id": ex["equipe_id"]}
    cur.execute(
        """UPDATE chantier_membres SET user_id = %s, statut = 'actif', joined_at = now()
           WHERE id = %s""", (user_id, inv["id"]))
    return {"chantier_id": inv["chantier_id"], "equipe_id": inv["equipe_id"]}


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
           RETURNING id, numero, objet, lignes, total, devise, statut, chantier_id, created_at""",
        (f"DV-{datetime.now().year}-{did:05d}", did))
    return cur.fetchone()


# ---------- Planning (jours calendrier) ----------
def parse_iso_dt(val):
    if not val:
        return None
    if isinstance(val, datetime):
        dt = val
    else:
        s = str(val).strip()
        if not s:
            return None
        # accept date-only or full ISO
        try:
            if len(s) <= 10:
                dt = datetime.fromisoformat(s + "T00:00:00+00:00")
            else:
                dt = datetime.fromisoformat(s.replace("Z", "+00:00"))
        except ValueError:
            return None
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def add_calendar_duration(start, valeur, unite):
    """Ajoute une durée en jours calendrier (mois = mois calendaire)."""
    if not start or not valeur or not unite:
        return None
    valeur = int(valeur)
    if valeur <= 0:
        return None
    if unite == "jours":
        return start + timedelta(days=valeur)
    if unite == "mois":
        month_index = start.month - 1 + valeur
        year = start.year + month_index // 12
        month = month_index % 12 + 1
        day = min(start.day, calendar.monthrange(year, month)[1])
        return start.replace(year=year, month=month, day=day)
    return None


def human_duree(valeur, unite):
    if not valeur or not unite:
        return None
    v = int(valeur)
    if unite == "jours":
        return f"{v} jour" + ("s" if v > 1 else "")
    if unite == "mois":
        return f"{v} mois"
    return None


def planning_equipe(eq, chantier, now=None):
    now = now or datetime.now(timezone.utc)
    debut = parse_iso_dt(eq.get("date_debut_prevue")) or parse_iso_dt(chantier.get("date_debut_prevue")) or parse_iso_dt(chantier.get("date_lancement")) or parse_iso_dt(chantier.get("created_at"))
    duree_valeur = eq.get("duree_valeur")
    duree_unite = eq.get("duree_unite")
    fin_prevue = add_calendar_duration(debut, duree_valeur, duree_unite) if debut and duree_valeur and duree_unite else None

    total = int(eq.get("total_taches") or 0)
    done = int(eq.get("taches_faites") or 0)
    termine = total > 0 and done >= total
    fin_reelle = parse_iso_dt(eq.get("derniere_action_at")) if termine else None
    ref_fin = fin_reelle or now

    statut = "non_planifie"
    ecart_jours = None
    if fin_prevue:
        delta = (fin_prevue.date() - ref_fin.date()).days
        ecart_jours = delta
        if termine:
            if delta > 0:
                statut = "termine_en_avance"
            elif delta < 0:
                statut = "termine_en_retard"
            else:
                statut = "termine_a_temps"
        else:
            if delta < 0:
                statut = "en_retard"
            elif delta <= 2:
                statut = "a_risque"
            else:
                statut = "dans_les_temps"
    elif termine:
        statut = "termine"

    duree_reelle_jours = None
    if debut and fin_reelle:
        duree_reelle_jours = max(0, (fin_reelle.date() - debut.date()).days)

    return {
        "date_debut_prevue": debut.isoformat() if debut else None,
        "date_fin_prevue": fin_prevue.isoformat() if fin_prevue else None,
        "date_fin_reelle": fin_reelle.isoformat() if fin_reelle else None,
        "duree_prevue_valeur": duree_valeur,
        "duree_prevue_unite": duree_unite,
        "duree_prevue_label": human_duree(duree_valeur, duree_unite),
        "duree_reelle_jours": duree_reelle_jours,
        "statut_delai": statut,
        "ecart_jours": ecart_jours,
        "termine": termine,
    }


def planning_chantier(ch, equipes, now=None):
    now = now or datetime.now(timezone.utc)
    marge = int(ch.get("marge_imprevu_jours") or 0)
    fins_prevues = [parse_iso_dt(e.get("date_fin_prevue")) for e in equipes if e.get("date_fin_prevue")]
    fin_equipes = max(fins_prevues) if fins_prevues else None
    fin_prevue = (fin_equipes + timedelta(days=marge)) if fin_equipes else None

    # Un chantier n'est « terminé » que lorsqu'il est clôturé par le chef :
    # la fin d'une équipe (même la seule) ne suffit jamais à clore le chantier.
    cloture = bool(ch.get("date_cloture")) or ch.get("statut") == "cloture"
    fins_reelles = []
    for e in equipes:
        if e.get("termine") and e.get("date_fin_reelle"):
            fins_reelles.append(parse_iso_dt(e.get("date_fin_reelle")))
    toutes_equipes_finies = fins_reelles and all(
        e.get("termine") for e in equipes if int(e.get("total_taches") or 0) > 0)
    fin_reelle = max(fins_reelles) if (cloture and toutes_equipes_finies) else None
    ref_fin = fin_reelle or now
    statut = "non_planifie"
    ecart_jours = None
    if fin_prevue:
        ecart_jours = (fin_prevue.date() - ref_fin.date()).days
        if fin_reelle:
            if ecart_jours > 0:
                statut = "termine_en_avance"
            elif ecart_jours < 0:
                statut = "termine_en_retard"
            else:
                statut = "termine_a_temps"
        else:
            if ecart_jours < 0:
                statut = "en_retard"
            elif ecart_jours <= 2:
                statut = "a_risque"
            else:
                statut = "dans_les_temps"
    elif fin_reelle:
        statut = "termine"

    duree_reelle_jours = None
    debut_ref = parse_iso_dt(ch.get("date_lancement")) or parse_iso_dt(ch.get("date_debut_prevue")) or parse_iso_dt(ch.get("created_at"))
    if debut_ref and fin_reelle:
        duree_reelle_jours = max(0, (fin_reelle.date() - debut_ref.date()).days)

    return {
        "marge_imprevu_jours": marge,
        "date_debut_prevue": (parse_iso_dt(ch.get("date_debut_prevue")) or parse_iso_dt(ch.get("date_lancement")) or parse_iso_dt(ch.get("created_at"))).isoformat() if (parse_iso_dt(ch.get("date_debut_prevue")) or parse_iso_dt(ch.get("date_lancement")) or parse_iso_dt(ch.get("created_at"))) else None,
        "date_fin_prevue_equipes": fin_equipes.isoformat() if fin_equipes else None,
        "date_fin_prevue": fin_prevue.isoformat() if fin_prevue else None,
        "date_fin_reelle": fin_reelle.isoformat() if fin_reelle else None,
        "duree_reelle_jours": duree_reelle_jours,
        "statut_delai": statut,
        "ecart_jours": ecart_jours,
    }


# ---------- Auth ----------
@app.post("/api/auth/register")
def register():
    d = request.get_json(silent=True) or {}
    role = d.get("role", "artisan")
    nom = str(d.get("nom", "")).strip()
    tel = clean_phone(d.get("telephone"))
    mdp = str(d.get("mot_de_passe", ""))
    if role not in ("artisan", "client", "fournisseur", "technicien"):
        raise Abort("Rôle invalide")
    if not nom or not 8 <= len(tel) <= 15:
        raise Abort("Nom et téléphone valides requis")
    if len(mdp) < 6:
        raise Abort("Mot de passe : 6 caractères minimum")
    metier = d.get("type_metier") if role in ROLES_TERRAIN else None
    if metier and metier not in METIERS:
        raise Abort("Métier invalide")
    specialite = str(d.get("specialite") or "").strip()[:120] or None
    if role == "fournisseur" and (not INVITE_CODE or d.get("code_invitation") != INVITE_CODE):
        raise Abort("Code d'invitation invalide", 403)
    invite_token = d.get("invite_token")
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
                                      specialite, zone_intervention, fournisseur_origine_id)
                   VALUES (%s,%s,%s,%s,%s,%s,%s,%s) RETURNING id, role, nom, photo_url, logo_url""",
                (role, nom, tel, generate_password_hash(mdp), metier, specialite, d.get("zone"), origine))
            user = cur.fetchone()
            if role == "fournisseur":
                b = d.get("boutique") or {}
                cur.execute(
                    "INSERT INTO fournisseurs (user_id, slug, nom, whatsapp, localisation) VALUES (%s,%s,%s,%s,%s)",
                    (user["id"], slugify(b.get("slug") or nom), b.get("nom") or nom,
                     b.get("whatsapp"), b.get("localisation")))
            link_pending_phone_invites(cur, user["id"], tel)
            if invite_token:
                accept_invite_by_token(cur, invite_token, user["id"])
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
        cur.execute("SELECT id, role, nom, mot_de_passe_hash, photo_url, logo_url FROM users WHERE telephone = %s", (tel,))
        u = cur.fetchone()
        if not u and tel.startswith("229") and len(tel) > 10:
            cur.execute("SELECT id, role, nom, mot_de_passe_hash, photo_url, logo_url FROM users WHERE telephone = %s", (tel[3:],))
            u = cur.fetchone()
        if not u or not check_password_hash(u["mot_de_passe_hash"], str(d.get("mot_de_passe", ""))):
            FAILS.setdefault(key, []).append(time.time())
            raise Abort("Identifiants incorrects", 401)
        link_pending_phone_invites(cur, u["id"], tel)
        if d.get("invite_token"):
            accept_invite_by_token(cur, d.get("invite_token"), u["id"])
    return ok({"token": make_token(u["id"], u["role"]),
               "user": {"id": u["id"], "role": u["role"], "nom": u["nom"],
                        "photo_url": u["photo_url"], "logo_url": u["logo_url"]}})


@app.get("/api/me")
@auth_required()
def me():
    with tx() as cur:
        cur.execute(
            """SELECT u.id, u.role, u.nom, u.telephone, u.type_metier, u.specialite,
                      u.zone_intervention, u.bio, u.role_personnalise, u.est_privilegie, u.est_verifie,
                      u.photo_url, u.logo_url,
                      f.slug AS fournisseur_slug, f.nom AS fournisseur_nom,
                      (SELECT slug FROM fournisseurs WHERE user_id = u.id) AS boutique_slug
               FROM users u LEFT JOIN fournisseurs f ON f.id = u.fournisseur_origine_id
               WHERE u.id = %s""", (g.user_id,))
        u = cur.fetchone()
        if u:
            link_pending_phone_invites(cur, u["id"], u["telephone"])
            cur.execute(
                "SELECT COUNT(*) AS n FROM chantier_membres WHERE user_id = %s AND statut = 'invite'",
                (g.user_id,))
            u["nb_invitations"] = cur.fetchone()["n"]
        return ok(u)


# ---------- Étoiles & Appréciations ----------
def etoiles(aime, naime_pas):
    net = int(aime) - int(naime_pas)
    if net <= 0:
        return 0
    return min(5, (net + POINTS_PAR_ETOILE - 1) // POINTS_PAR_ETOILE)


def stats_appreciations(cur, artisan_id):
    cur.execute(
        """SELECT COUNT(DISTINCT p.id) AS nb,
                  COALESCE((SELECT COUNT(*) FROM portfolio_votes v JOIN portfolio p2 ON p2.id = v.portfolio_id
                            WHERE p2.artisan_id = %s AND p2.est_public AND v.valeur = 1), 0)
                  + COALESCE((SELECT COUNT(*) FROM portfolio_votes_publics vp JOIN portfolio p3 ON p3.id = vp.portfolio_id
                              WHERE p3.artisan_id = %s AND p3.est_public AND vp.valeur = 1), 0)
                  + COALESCE((SELECT COUNT(*) FROM chantier_votes cv JOIN chantiers c1 ON c1.id = cv.chantier_id
                              WHERE c1.artisan_id = %s AND c1.est_public AND cv.valeur = 1), 0) AS aime,
                  COALESCE((SELECT COUNT(*) FROM portfolio_votes v JOIN portfolio p4 ON p4.id = v.portfolio_id
                            WHERE p4.artisan_id = %s AND p4.est_public AND v.valeur = -1), 0)
                  + COALESCE((SELECT COUNT(*) FROM portfolio_votes_publics vp JOIN portfolio p5 ON p5.id = vp.portfolio_id
                              WHERE p5.artisan_id = %s AND p5.est_public AND vp.valeur = -1), 0)
                  + COALESCE((SELECT COUNT(*) FROM chantier_votes cv JOIN chantiers c2 ON c2.id = cv.chantier_id
                              WHERE c2.artisan_id = %s AND c2.est_public AND cv.valeur = -1), 0) AS naime_pas
           FROM portfolio p WHERE p.artisan_id = %s AND p.est_public""",
        (artisan_id, artisan_id, artisan_id, artisan_id, artisan_id, artisan_id, artisan_id))
    r = cur.fetchone()
    cur.execute("SELECT COUNT(*) AS n FROM chantiers WHERE artisan_id = %s AND statut = 'cloture'", (artisan_id,))
    nb_clotures = cur.fetchone()["n"]
    cur.execute("SELECT COUNT(*) AS n FROM chantiers WHERE artisan_id = %s AND est_public = TRUE", (artisan_id,))
    nb_ch_pub = cur.fetchone()["n"]
    return {
        "nb_realisations": r["nb"],
        "nb_chantiers_termines": nb_clotures,
        "nb_chantiers_publics": nb_ch_pub,
        "appreciations": int(r["aime"]),
        "non_appreciations": int(r["naime_pas"]),
        "etoiles": etoiles(r["aime"], r["naime_pas"]),
    }


def batch_etoiles(cur, ids):
    if not ids:
        return {}
    cur.execute(
        """WITH votes AS (
             SELECT p.artisan_id, v.valeur FROM portfolio p JOIN portfolio_votes v ON v.portfolio_id = p.id
             WHERE p.est_public AND p.artisan_id = ANY(%s)
             UNION ALL
             SELECT p.artisan_id, vp.valeur FROM portfolio p JOIN portfolio_votes_publics vp ON vp.portfolio_id = p.id
             WHERE p.est_public AND p.artisan_id = ANY(%s)
             UNION ALL
             SELECT c.artisan_id, cv.valeur FROM chantiers c JOIN chantier_votes cv ON cv.chantier_id = c.id
             WHERE c.est_public AND c.artisan_id = ANY(%s)
           )
           SELECT artisan_id,
                  COUNT(*) FILTER (WHERE valeur = 1) AS aime,
                  COUNT(*) FILTER (WHERE valeur = -1) AS naime_pas
           FROM votes GROUP BY artisan_id""", (ids, ids, ids))
    return {r["artisan_id"]: etoiles(r["aime"], r["naime_pas"]) for r in cur.fetchall()}


# ---------- Public : Veille & Produits ----------
@app.get("/api/feed")
def feed():
    t = read_token()
    uid = t[0] if t else None
    vid = read_visitor()
    with tx() as cur:
        cur.execute(
            """SELECT a.id, a.titre, a.contenu, a.type, a.photo_url, a.photos, a.chantier_id, a.created_at, a.auteur_id,
                      a.source_nom, a.source_url, a.est_ia, a.statut, a.tags,
                      c.titre AS chantier_titre, c.share_code AS chantier_share_code, c.est_public AS chantier_est_public,
                      u.nom AS auteur_nom, u.type_metier AS auteur_metier, u.role AS auteur_role,
                      u.role_personnalise AS auteur_role_personnalise, u.est_privilegie AS auteur_privilegie,
                      u.est_verifie AS auteur_verifie, u.photo_url AS auteur_photo, 'actualite' AS source
               FROM actualites a
               LEFT JOIN users u ON u.id = a.auteur_id
               LEFT JOIN chantiers c ON c.id = a.chantier_id
               WHERE a.statut = 'publie'
               ORDER BY a.created_at DESC LIMIT 30""")
        a = cur.fetchall()
        for it in a:
            if not it["photos"] and it["photo_url"]:
                it["photos"] = [it["photo_url"]]
        cur.execute(
            """SELECT p.id, p.titre, p.description, p.photos, p.created_at, p.artisan_id AS auteur_id,
                      p.chantier_id, p.verrouille,
                      u.nom AS artisan_nom, u.nom AS auteur_nom, u.type_metier AS auteur_metier,
                      u.role_personnalise AS auteur_role_personnalise, u.est_privilegie AS auteur_privilegie,
                      u.est_verifie AS auteur_verifie, u.photo_url AS auteur_photo, p.type_metier,
                      'portfolio' AS source,
                      ((SELECT COUNT(*) FROM portfolio_votes v WHERE v.portfolio_id = p.id AND v.valeur = 1)
                       + (SELECT COUNT(*) FROM portfolio_votes_publics vp WHERE vp.portfolio_id = p.id AND vp.valeur = 1)) AS aime,
                      ((SELECT COUNT(*) FROM portfolio_votes v WHERE v.portfolio_id = p.id AND v.valeur = -1)
                       + (SELECT COUNT(*) FROM portfolio_votes_publics vp WHERE vp.portfolio_id = p.id AND vp.valeur = -1)) AS naime_pas
               FROM portfolio p JOIN users u ON p.artisan_id = u.id
               WHERE p.est_public = TRUE AND p.partage_veille = TRUE
               ORDER BY p.created_at DESC LIMIT 30""")
        p = cur.fetchall()
        if p and (uid is not None or vid is not None):
            pids = [it["id"] for it in p]
            votes_map = {}
            if uid is not None:
                cur.execute("SELECT portfolio_id, valeur FROM portfolio_votes WHERE user_id = %s AND portfolio_id = ANY(%s)",
                            (uid, pids))
                votes_map = {r["portfolio_id"]: r["valeur"] for r in cur.fetchall()}
            elif vid is not None:
                cur.execute("SELECT portfolio_id, valeur FROM portfolio_votes_publics WHERE visitor_id = %s AND portfolio_id = ANY(%s)",
                            (vid, pids))
                votes_map = {r["portfolio_id"]: r["valeur"] for r in cur.fetchall()}
            for it in p:
                it["ma_valeur"] = votes_map.get(it["id"])
        all_items = sorted(a + p, key=lambda x: x["created_at"], reverse=True)[:40]
        auteur_ids = list({it["auteur_id"] for it in all_items if it.get("auteur_id")})
        stars = batch_etoiles(cur, auteur_ids)
        for it in all_items:
            it["auteur_etoiles"] = stars.get(it.get("auteur_id"), 0)
    return ok(all_items)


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


# ---------- Avis laissés sur un artisan / technicien ----------
@app.get("/api/artisans/<int:artisan_id>/avis")
def get_avis(artisan_id):
    t = read_token()
    uid = t[0] if t else None
    with tx() as cur:
        cur.execute("SELECT id, nom FROM users WHERE id = %s AND role IN ('artisan', 'technicien')", (artisan_id,))
        if not cur.fetchone():
            raise Abort("Artisan introuvable", 404)
        cur.execute(
            """SELECT a.id, a.note, a.commentaire, a.created_at, a.client_id,
                      u.nom AS client_nom, u.photo_url AS client_photo
               FROM avis_clients a LEFT JOIN users u ON u.id = a.client_id
               WHERE a.artisan_id = %s ORDER BY a.created_at DESC LIMIT 100""", (artisan_id,))
        avis = cur.fetchall()
    moyenne = round(sum(x["note"] or 0 for x in avis) / len(avis), 1) if avis else 0
    ma = next((x for x in avis if uid is not None and x["client_id"] == uid), None)
    return ok({
        "moyenne": moyenne,
        "nb": len(avis),
        "ma_note": ma["note"] if ma else None,
        "mon_commentaire": ma["commentaire"] if ma else None,
        "avis": [{k: x[k] for k in ("id", "note", "commentaire", "created_at", "client_nom", "client_photo")} for x in avis],
    })


@app.post("/api/artisans/<int:artisan_id>/avis")
@auth_required()
def post_avis(artisan_id):
    d = request.get_json(silent=True) or {}
    if artisan_id == g.user_id:
        raise Abort("On ne peut pas se donner un avis à soi-même")
    try:
        note = int(d.get("note"))
    except (TypeError, ValueError):
        raise Abort("Note invalide (1 à 5)")
    if note < 1 or note > 5:
        raise Abort("Note invalide (1 à 5)")
    commentaire = str(d.get("commentaire") or "").strip()[:1000] or None
    if not quota_ok(f"avis:{g.user_id}", 30, 86400):
        raise Abort("Trop d'avis envoyés aujourd'hui", 429)
    with tx() as cur:
        cur.execute("SELECT id FROM users WHERE id = %s AND role IN ('artisan', 'technicien')", (artisan_id,))
        if not cur.fetchone():
            raise Abort("Artisan introuvable", 404)
        cur.execute("SELECT id FROM avis_clients WHERE artisan_id = %s AND client_id = %s", (artisan_id, g.user_id))
        ex = cur.fetchone()
        if ex:
            cur.execute("UPDATE avis_clients SET note = %s, commentaire = %s, created_at = now() WHERE id = %s RETURNING id",
                        (note, commentaire, ex["id"]))
        else:
            cur.execute(
                """INSERT INTO avis_clients (artisan_id, client_id, note, commentaire)
                   VALUES (%s,%s,%s,%s) RETURNING id""", (artisan_id, g.user_id, note, commentaire))
        return ok(cur.fetchone(), 201)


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


# ---------- Artisan / Chef d'équipe / Technicien : Chantiers, Équipes & Checklists ----------
def list_chantiers_pour_user(cur, uid):
    cur.execute(
        """SELECT c.id, c.artisan_id, c.titre, c.description, c.statut, c.localisation, c.type_metier,
                  c.est_public, c.share_code, c.photos, c.date_lancement, c.date_cloture, c.created_at,
                  c.date_debut_prevue, c.marge_imprevu_jours,
                  u.nom AS chef_nom,
                  CASE WHEN c.artisan_id = %s THEN 'chef'
                       ELSE COALESCE((SELECT m.role_chantier FROM chantier_membres m
                                      WHERE m.chantier_id = c.id AND m.user_id = %s AND m.statut = 'actif'), 'technicien')
                  END AS mon_role,
                  (SELECT COUNT(*) FROM taches_chantier t WHERE t.chantier_id = c.id) AS total_taches,
                  (SELECT COUNT(*) FROM taches_chantier t WHERE t.chantier_id = c.id AND t.est_coche) AS taches_faites,
                  (SELECT COUNT(*) FROM equipes_chantier e WHERE e.chantier_id = c.id) AS nb_equipes,
                  (SELECT COUNT(*) FROM chantier_membres m WHERE m.chantier_id = c.id AND m.statut = 'actif') AS nb_membres,
                  (SELECT COUNT(*) FROM chantier_signalements s WHERE s.chantier_id = c.id AND s.type = 'probleme' AND NOT s.resolu) AS nb_problemes,
                  (SELECT COUNT(*) FROM chantier_votes cv WHERE cv.chantier_id = c.id AND cv.valeur = 1) AS aime,
                  (SELECT COUNT(*) FROM chantier_votes cv WHERE cv.chantier_id = c.id AND cv.valeur = -1) AS naime_pas
           FROM chantiers c
           JOIN users u ON u.id = c.artisan_id
           WHERE c.artisan_id = %s
              OR EXISTS (SELECT 1 FROM chantier_membres m
                         WHERE m.chantier_id = c.id AND m.user_id = %s AND m.statut = 'actif')
           ORDER BY CASE c.statut WHEN 'en_cours' THEN 0 WHEN 'en_preparation' THEN 1 ELSE 2 END, c.created_at DESC""",
        (uid, uid, uid, uid))
    rows = cur.fetchall()
    if rows:
        cids = [r["id"] for r in rows]
        cur.execute(
            """SELECT e.id, e.chantier_id, e.nom, e.specialite,
                      e.duree_valeur, e.duree_unite, e.date_debut_prevue,
                      COUNT(t.id) AS total_taches,
                      COUNT(t.id) FILTER (WHERE t.est_coche) AS taches_faites,
                      MAX(t.complete_at) FILTER (WHERE t.est_coche) AS derniere_action_at
               FROM equipes_chantier e
               LEFT JOIN taches_chantier t ON t.equipe_id = e.id
               WHERE e.chantier_id = ANY(%s)
               GROUP BY e.id ORDER BY e.ordre, e.id""", (cids,))
        by_c = {}
        now = datetime.now(timezone.utc)
        for eq in cur.fetchall():
            cid = eq["chantier_id"]
            by_c.setdefault(cid, []).append(eq)
        for r in rows:
            tot = int(r["total_taches"] or 0)
            done = int(r["taches_faites"] or 0)
            r["pourcentage"] = round(done * 100 / tot) if tot else 0
            equipes = []
            for eq in by_c.get(r["id"], []):
                eq_pl = planning_equipe(eq, r, now=now)
                equipes.append({
                    "id": eq["id"], "nom": eq["nom"], "specialite": eq["specialite"],
                    "total_taches": int(eq["total_taches"] or 0),
                    "taches_faites": int(eq["taches_faites"] or 0),
                    **eq_pl,
                })
            r["equipes_resume"] = equipes
            r["planning"] = planning_chantier(r, equipes, now=now)
    return rows


@app.get("/api/artisans/<int:artisan_id>/chantiers")
@auth_required("artisan", "technicien", "admin")
def get_chantiers(artisan_id):
    if artisan_id != g.user_id and g.role != "admin":
        raise Abort("Accès refusé", 403)
    with tx() as cur:
        return ok(list_chantiers_pour_user(cur, artisan_id))


def _parse_duree_fields(d):
    duree_valeur = d.get("duree_valeur")
    duree_unite = d.get("duree_unite")
    if duree_valeur in ("", None):
        duree_valeur = None
    else:
        try:
            duree_valeur = int(duree_valeur)
        except (TypeError, ValueError):
            raise Abort("Durée prévue invalide")
        if duree_valeur <= 0 or duree_valeur > 3650:
            raise Abort("Durée prévue invalide")
    if duree_unite in ("", None):
        duree_unite = None
    if duree_unite not in (None, "jours", "mois"):
        raise Abort("Unité de durée invalide (jours ou mois)")
    if (duree_valeur is None) != (duree_unite is None):
        raise Abort("Indique la durée et l'unité (jours ou mois)")
    return duree_valeur, duree_unite


def _parse_marge(v):
    if v in ("", None):
        return 0
    try:
        m = int(v)
    except (TypeError, ValueError):
        raise Abort("Marge imprévus invalide")
    if m < 0 or m > 3650:
        raise Abort("Marge imprévus invalide")
    return m


@app.post("/api/chantiers")
@auth_required("artisan", "technicien")
def create_chantier():
    d = request.get_json(silent=True) or {}
    titre = str(d.get("titre", "")).strip()
    if not titre or len(titre) > 255:
        raise Abort("Titre requis (255 caractères max.)")
    description = str(d.get("description") or "").strip()[:3000] or None
    localisation = str(d.get("localisation") or "").strip()[:255] or None
    photos = clean_photos(d.get("photos") or [])
    statut = d.get("statut") if d.get("statut") in ("en_preparation", "en_cours") else "en_cours"
    est_public = bool(d.get("est_public", False))
    share_code = uuid.uuid4().hex[:12]
    marge_imprevu_jours = _parse_marge(d.get("marge_imprevu_jours"))
    date_debut_prevue = parse_iso_dt(d.get("date_debut_prevue"))
    with tx() as cur:
        metier = d.get("type_metier")
        if metier not in METIERS:
            cur.execute("SELECT type_metier FROM users WHERE id = %s", (g.user_id,))
            metier = cur.fetchone()["type_metier"]
        if metier not in METIERS:
            metier = "maconnerie"
        cur.execute(
            """INSERT INTO chantiers (artisan_id, titre, description, type_metier, statut, localisation,
                                      est_public, share_code, photos, date_lancement, date_debut_prevue, marge_imprevu_jours)
               VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)
               RETURNING id, titre, description, statut, localisation, type_metier, est_public, share_code, photos, created_at,
                         date_lancement, date_debut_prevue, marge_imprevu_jours""",
            (g.user_id, titre, description, metier, statut, localisation, est_public, share_code,
             Json(photos), datetime.now(timezone.utc) if statut == "en_cours" else None,
             date_debut_prevue, marge_imprevu_jours))
        ch = cur.fetchone()
        cid = ch["id"]
        equipes_in = d.get("equipes")
        if isinstance(equipes_in, list) and equipes_in:
            for idx, eq in enumerate(equipes_in[:20]):
                enom = str((eq or {}).get("nom", "")).strip()
                if not enom:
                    continue
                duree_valeur, duree_unite = _parse_duree_fields(eq or {})
                eq_debut = parse_iso_dt((eq or {}).get("date_debut_prevue"))
                cur.execute(
                    """INSERT INTO equipes_chantier (chantier_id, nom, specialite, ordre, duree_valeur, duree_unite, date_debut_prevue)
                       VALUES (%s,%s,%s,%s,%s,%s,%s) RETURNING id""",
                    (cid, enom[:120], str(eq.get("specialite") or "").strip()[:80] or None, idx, duree_valeur, duree_unite, eq_debut))
                eid = cur.fetchone()["id"]
                for tidx, t_item in enumerate((eq.get("taches") or [])[:50]):
                    tnom = str(t_item.get("nom") if isinstance(t_item, dict) else t_item).strip()
                    if tnom:
                        cur.execute(
                            "INSERT INTO taches_chantier (chantier_id, equipe_id, nom, ordre) VALUES (%s,%s,%s,%s)",
                            (cid, eid, tnom[:255], tidx))
        else:
            cur.execute(
                "INSERT INTO equipes_chantier (chantier_id, nom, specialite, ordre) VALUES (%s,%s,%s,%s) RETURNING id",
                (cid, "Équipe principale", metier, 0))
            eid = cur.fetchone()["id"]
            taches_in = d.get("taches") or []
            if isinstance(taches_in, list):
                for tidx, t_item in enumerate(taches_in[:50]):
                    tnom = str(t_item.get("nom") if isinstance(t_item, dict) else t_item).strip()
                    if tnom:
                        cur.execute(
                            "INSERT INTO taches_chantier (chantier_id, equipe_id, nom, ordre) VALUES (%s,%s,%s,%s)",
                            (cid, eid, tnom[:255], tidx))
        return ok(ch, 201)


def charger_chantier_detail(cur, ch, mon_role, uid=None, vid=None):
    cid = ch["id"]
    now = datetime.now(timezone.utc)
    cur.execute("SELECT nom, telephone, type_metier, zone_intervention, role_personnalise, est_privilegie FROM users WHERE id = %s", (ch["artisan_id"],))
    chef = cur.fetchone()
    cur.execute(
        """SELECT id, chantier_id, nom, specialite, chef_equipe_id, ordre, created_at,
                  duree_valeur, duree_unite, date_debut_prevue
           FROM equipes_chantier WHERE chantier_id = %s ORDER BY ordre, id""", (cid,))
    equipes = cur.fetchall()
    cur.execute(
        """SELECT t.id, t.chantier_id, t.equipe_id, t.nom, t.description, t.est_coche, t.ordre, t.priorite,
                  t.complete_par, t.complete_at, t.photo_url, t.photos, t.note_terrain, u.nom AS complete_par_nom
           FROM taches_chantier t LEFT JOIN users u ON u.id = t.complete_par
           WHERE t.chantier_id = %s ORDER BY t.ordre, t.id""", (cid,))
    taches = cur.fetchall()
    for t in taches:
        if not t["photos"] and t["photo_url"]:
            t["photos"] = [t["photo_url"]]
    cur.execute(
        """SELECT m.id, m.chantier_id, m.equipe_id, m.user_id, m.role_chantier, m.nom_invite,
                  m.telephone_invite, m.statut, m.invite_token, m.created_at, m.joined_at,
                  COALESCE(u.nom, m.nom_invite) AS nom,
                  COALESCE(u.telephone, m.telephone_invite) AS telephone,
                  u.type_metier, u.specialite
           FROM chantier_membres m LEFT JOIN users u ON u.id = m.user_id
           WHERE m.chantier_id = %s ORDER BY m.created_at, m.id""", (cid,))
    membres = cur.fetchall()

    t_by_eq = {}
    t_sans = []
    for t in taches:
        if t["equipe_id"] is None:
            t_sans.append(t)
        else:
            t_by_eq.setdefault(t["equipe_id"], []).append(t)

    m_by_eq = {}
    m_sans = []
    for m in membres:
        if m["equipe_id"] is None:
            m_sans.append(m)
        else:
            m_by_eq.setdefault(m["equipe_id"], []).append(m)

    for eq in equipes:
        ts = t_by_eq.get(eq["id"], [])
        done = sum(1 for x in ts if x["est_coche"])
        eq["taches"] = ts
        eq["membres"] = m_by_eq.get(eq["id"], [])
        eq["total_taches"] = len(ts)
        eq["taches_faites"] = done
        eq["pourcentage"] = round(done * 100 / len(ts)) if ts else 0
        derniere = None
        for it in ts:
            ca = parse_iso_dt(it.get("complete_at"))
            if ca and (derniere is None or ca > derniere):
                derniere = ca
        eq["derniere_action_at"] = derniere.isoformat() if derniere else None
        eq.update(planning_equipe(eq, ch, now=now))

    cur.execute(
        """SELECT s.id, s.chantier_id, s.equipe_id, s.auteur_id, s.type, s.titre, s.description,
                  s.photos, s.resolu, s.created_at, u.nom AS auteur_nom, e.nom AS equipe_nom
           FROM chantier_signalements s
           JOIN users u ON u.id = s.auteur_id
           LEFT JOIN equipes_chantier e ON e.id = s.equipe_id
           WHERE s.chantier_id = %s ORDER BY s.created_at DESC LIMIT 50""", (cid,))
    signalements = cur.fetchall()

    cur.execute(
        """SELECT id, numero, objet, client_nom, total, devise, statut, created_at
           FROM devis WHERE chantier_id = %s ORDER BY created_at DESC""", (cid,))
    devis = cur.fetchall()
    for d in devis:
        d["total"] = int(d["total"])

    cur.execute(
        """SELECT id, numero, objet, client_nom, total, deja_paye, devise, statut, created_at
           FROM factures WHERE chantier_id = %s ORDER BY created_at DESC""", (cid,))
    factures = cur.fetchall()
    for f in factures:
        f["total"], f["deja_paye"] = int(f["total"]), int(f["deja_paye"])

    cur.execute(
        """SELECT COUNT(*) FILTER (WHERE valeur = 1) AS aime,
                  COUNT(*) FILTER (WHERE valeur = -1) AS naime_pas
           FROM chantier_votes WHERE chantier_id = %s""", (cid,))
    votes = cur.fetchone()
    ma_valeur = None
    if uid is not None:
        cur.execute("SELECT valeur FROM chantier_votes WHERE chantier_id = %s AND user_id = %s", (cid, uid))
        vr = cur.fetchone()
        ma_valeur = vr["valeur"] if vr else None
    elif vid is not None:
        cur.execute("SELECT valeur FROM chantier_votes WHERE chantier_id = %s AND visitor_id = %s", (cid, vid))
        vr = cur.fetchone()
        ma_valeur = vr["valeur"] if vr else None

    tot_all = len(taches)
    done_all = sum(1 for x in taches if x["est_coche"])
    mon_equipe_id = None
    if uid is not None:
        for m in membres:
            if m["user_id"] == uid and m["statut"] == "actif":
                mon_equipe_id = m["equipe_id"]
                break

    # Journal / récapitulatif complet (chronologie)
    journal = []
    def jpush(date, type_ev, titre, detail=None, auteur=None, equipe=None, meta=None):
        dt = parse_iso_dt(date)
        if not dt:
            return
        journal.append({
            "date": dt.isoformat(),
            "type": type_ev,
            "titre": titre,
            "detail": detail,
            "auteur": auteur,
            "equipe": equipe,
            "meta": meta or {},
        })

    jpush(ch.get("created_at"), "creation", "Chantier créé", ch.get("titre"), chef["nom"] if chef else None)
    if ch.get("date_lancement"):
        jpush(ch.get("date_lancement"), "lancement", "Chantier lancé", None, chef["nom"] if chef else None)
    for eq in equipes:
        if eq.get("created_at"):
            jpush(eq.get("created_at"), "equipe", f"Équipe créée : {eq.get('nom')}", eq.get("specialite"))
    for m in membres:
        if m.get("joined_at"):
            jpush(m.get("joined_at"), "membre", f"{m.get('nom') or 'Membre'} a rejoint le chantier", m.get("role_chantier"))
        elif m.get("created_at") and m.get("statut") == "invite":
            jpush(m.get("created_at"), "invitation", f"Invitation envoyée à {m.get('nom') or m.get('telephone_invite') or 'un membre'}")
    for t in taches:
        eq_nom = None
        for eq in equipes:
            if eq["id"] == t.get("equipe_id"):
                eq_nom = eq.get("nom")
                break
        if t.get("complete_at") and t.get("est_coche"):
            jpush(
                t.get("complete_at"), "etape", f"Étape terminée : {t.get('nom')}",
                t.get("note_terrain"), t.get("complete_par_nom"), eq_nom,
                {"tache_id": t.get("id"), "photos": t.get("photos") or []},
            )
    for s in signalements:
        jpush(
            s.get("created_at"), s.get("type") or "signalement",
            s.get("titre"), s.get("description"), s.get("auteur_nom"), s.get("equipe_nom"),
            {"resolu": s.get("resolu"), "photos": s.get("photos") or []},
        )
    if ch.get("date_cloture") or ch.get("statut") == "cloture":
        jpush(ch.get("date_cloture") or ch.get("created_at"), "cloture", "Chantier clôturé", None, chef["nom"] if chef else None)

    journal.sort(key=lambda x: x["date"], reverse=True)

    planning = planning_chantier(ch, equipes, now=now)

    return {
        **ch,
        "chef_nom": chef["nom"] if chef else None,
        "chef_tel": chef["telephone"] if chef else None,
        "chef_metier": chef["type_metier"] if chef else None,
        "chef_role_personnalise": chef["role_personnalise"] if chef else None,
        "chef_privilegie": chef["est_privilegie"] if chef else False,
        "mon_role": mon_role,
        "mon_equipe_id": mon_equipe_id,
        "total_taches": tot_all,
        "taches_faites": done_all,
        "pourcentage": round(done_all * 100 / tot_all) if tot_all else 0,
        # Toutes les étapes faites mais chantier pas encore clôturé par le chef.
        "a_cloturer": bool(tot_all and done_all == tot_all and ch.get("statut") != "cloture"),
        "equipes": equipes,
        "membres": membres,
        "membres_sans_equipe": m_sans,
        "taches_sans_equipe": t_sans,
        "signalements": signalements,
        "journal": journal,
        "planning": planning,
        "devis": devis,
        "factures": factures,
        "votes": {"aime": int(votes["aime"]), "naime_pas": int(votes["naime_pas"]), "ma_valeur": ma_valeur},
    }


@app.get("/api/chantiers/<int:chantier_id>")
@auth_required()
def get_chantier_detail(chantier_id):
    with tx() as cur:
        ch, role = require_chantier_member(cur, chantier_id)
        return ok(charger_chantier_detail(cur, ch, role, uid=g.user_id))


@app.put("/api/chantiers/<int:chantier_id>")
@auth_required("artisan", "technicien")
def update_chantier(chantier_id):
    d = request.get_json(silent=True) or {}
    with tx() as cur:
        require_chantier_gestion(cur, chantier_id)
        sets, vals = [], []
        if "titre" in d:
            t = str(d["titre"]).strip()
            if not t or len(t) > 255:
                raise Abort("Titre invalide")
            sets.append("titre = %s"); vals.append(t)
        if "description" in d:
            sets.append("description = %s"); vals.append(str(d["description"] or "").strip()[:3000] or None)
        if "localisation" in d:
            sets.append("localisation = %s"); vals.append(str(d["localisation"] or "").strip()[:255] or None)
        if "type_metier" in d:
            if d["type_metier"] not in METIERS:
                raise Abort("Métier invalide")
            sets.append("type_metier = %s"); vals.append(d["type_metier"])
        if "photos" in d:
            sets.append("photos = %s"); vals.append(Json(clean_photos(d["photos"], maxi=10)))
        if "est_public" in d:
            sets.append("est_public = %s"); vals.append(bool(d["est_public"]))
        if "marge_imprevu_jours" in d:
            sets.append("marge_imprevu_jours = %s"); vals.append(_parse_marge(d.get("marge_imprevu_jours")))
        if "date_debut_prevue" in d:
            sets.append("date_debut_prevue = %s"); vals.append(parse_iso_dt(d.get("date_debut_prevue")))
        if not sets:
            raise Abort("Rien à modifier")
        cur.execute(f"""UPDATE chantiers SET {', '.join(sets)} WHERE id = %s
                       RETURNING id, titre, description, localisation, type_metier, est_public, share_code, photos, statut,
                                 date_debut_prevue, marge_imprevu_jours""",
                    vals + [chantier_id])
        return ok(cur.fetchone())


@app.post("/api/chantiers/<int:chantier_id>/lancer")
@auth_required("artisan", "technicien")
def lancer_chantier(chantier_id):
    with tx() as cur:
        ch = require_chantier_gestion(cur, chantier_id)
        if ch["statut"] == "cloture":
            raise Abort("Ce chantier est déjà clôturé", 409)
        cur.execute(
            """UPDATE chantiers SET statut = 'en_cours', date_lancement = COALESCE(date_lancement, now())
               WHERE id = %s RETURNING id, statut, date_lancement""", (chantier_id,))
        return ok(cur.fetchone())


@app.put("/api/chantiers/<int:chantier_id>/partage")
@auth_required("artisan", "technicien")
def partage_chantier(chantier_id):
    d = request.get_json(silent=True) or {}
    with tx() as cur:
        ch = require_chantier_chef(cur, chantier_id)
        code = ch["share_code"] or uuid.uuid4().hex[:12]
        pub = bool(d.get("est_public", not ch["est_public"]))
        cur.execute("UPDATE chantiers SET est_public = %s, share_code = %s WHERE id = %s RETURNING id, est_public, share_code",
                    (pub, code, chantier_id))
        return ok(cur.fetchone())


# ---------- Équipes ----------
@app.post("/api/chantiers/<int:chantier_id>/equipes")
@auth_required("artisan", "technicien")
def create_equipe(chantier_id):
    d = request.get_json(silent=True) or {}
    nom = str(d.get("nom", "")).strip()
    if not nom or len(nom) > 120:
        raise Abort("Nom d'équipe requis")
    spec = str(d.get("specialite") or "").strip()[:80] or None
    duree_valeur, duree_unite = _parse_duree_fields(d)
    date_debut_prevue = parse_iso_dt(d.get("date_debut_prevue"))
    with tx() as cur:
        require_chantier_chef(cur, chantier_id)
        cur.execute("SELECT COALESCE(MAX(ordre), -1) + 1 AS o FROM equipes_chantier WHERE chantier_id = %s", (chantier_id,))
        ordre = cur.fetchone()["o"]
        cur.execute(
            """INSERT INTO equipes_chantier (chantier_id, nom, specialite, ordre, duree_valeur, duree_unite, date_debut_prevue)
               VALUES (%s,%s,%s,%s,%s,%s,%s)
               RETURNING id, chantier_id, nom, specialite, ordre, created_at, duree_valeur, duree_unite, date_debut_prevue""",
            (chantier_id, nom, spec, ordre, duree_valeur, duree_unite, date_debut_prevue))
        eq = cur.fetchone()
        for tidx, t_item in enumerate((d.get("taches") or [])[:50]):
            tnom = str(t_item.get("nom") if isinstance(t_item, dict) else t_item).strip()
            if tnom:
                cur.execute("INSERT INTO taches_chantier (chantier_id, equipe_id, nom, ordre) VALUES (%s,%s,%s,%s)",
                            (chantier_id, eq["id"], tnom[:255], tidx))
        return ok(eq, 201)


@app.put("/api/equipes/<int:equipe_id>")
@auth_required("artisan", "technicien")
def update_equipe(equipe_id):
    d = request.get_json(silent=True) or {}
    with tx() as cur:
        cur.execute("SELECT chantier_id, nom, specialite, duree_valeur, duree_unite, date_debut_prevue FROM equipes_chantier WHERE id = %s", (equipe_id,))
        eq = cur.fetchone()
        if not eq:
            raise Abort("Équipe introuvable", 404)
        require_chantier_gestion(cur, eq["chantier_id"])
        nom = str(d.get("nom", eq["nom"])).strip()
        if not nom or len(nom) > 120:
            raise Abort("Nom d'équipe invalide")
        spec = str(d.get("specialite") if "specialite" in d else (eq["specialite"] or "")).strip()[:80] or None

        sets = ["nom = %s", "specialite = %s"]
        vals = [nom, spec]
        if "duree_valeur" in d or "duree_unite" in d:
            duree_valeur, duree_unite = _parse_duree_fields({
                "duree_valeur": d.get("duree_valeur", eq["duree_valeur"]),
                "duree_unite": d.get("duree_unite", eq["duree_unite"]),
            })
            sets += ["duree_valeur = %s", "duree_unite = %s"]
            vals += [duree_valeur, duree_unite]
        if "date_debut_prevue" in d:
            sets.append("date_debut_prevue = %s")
            vals.append(parse_iso_dt(d.get("date_debut_prevue")))

        cur.execute(
            f"""UPDATE equipes_chantier SET {', '.join(sets)} WHERE id = %s
                 RETURNING id, nom, specialite, duree_valeur, duree_unite, date_debut_prevue""",
            vals + [equipe_id])
        return ok(cur.fetchone())


@app.delete("/api/equipes/<int:equipe_id>")
@auth_required("artisan", "technicien")
def delete_equipe(equipe_id):
    with tx() as cur:
        cur.execute("SELECT chantier_id FROM equipes_chantier WHERE id = %s", (equipe_id,))
        eq = cur.fetchone()
        if not eq:
            raise Abort("Équipe introuvable", 404)
        require_chantier_chef(cur, eq["chantier_id"])
        # Ne détruit pas le travail : les étapes de l'équipe repassent en
        # « Général » (equipe_id NULL) et les membres deviennent sans équipe
        # (ON DELETE SET NULL). La suppression en cascade des tâches est évitée.
        cur.execute("UPDATE taches_chantier SET equipe_id = NULL WHERE equipe_id = %s", (equipe_id,))
        cur.execute("DELETE FROM equipes_chantier WHERE id = %s", (equipe_id,))
        return ok()


# ---------- Invitations & Membres ----------
@app.post("/api/chantiers/<int:chantier_id>/inviter")
@auth_required("artisan", "technicien")
def inviter_membre(chantier_id):
    d = request.get_json(silent=True) or {}
    tel = clean_phone(d.get("telephone"))
    nom_invite = str(d.get("nom") or "").strip()[:255] or None
    equipe_id = d.get("equipe_id")
    role_ch = d.get("role_chantier") if d.get("role_chantier") in ("chef", "co_chef", "responsable", "technicien") else "technicien"
    if role_ch == "chef":            # ancien nom du co-chef
        role_ch = "co_chef"
    if role_ch == "responsable" and equipe_id is None:
        raise Abort("Un responsable d'équipe doit être rattaché à une équipe")
    generer_lien = bool(d.get("generer_lien", False))
    if not generer_lien and not tel:
        raise Abort("Indique le numéro de téléphone ou génère un lien d'invitation")
    if tel and not 8 <= len(tel) <= 15:
        raise Abort("Numéro de téléphone invalide")
    with tx() as cur:
        ch = require_chantier_gestion(cur, chantier_id)
        if equipe_id is not None:
            cur.execute("SELECT id FROM equipes_chantier WHERE id = %s AND chantier_id = %s", (equipe_id, chantier_id))
            if not cur.fetchone():
                raise Abort("Équipe introuvable sur ce chantier", 404)
        u = None
        if tel:
            cur.execute("SELECT id, nom, telephone, type_metier FROM users WHERE telephone = %s", (tel,))
            u = cur.fetchone()
            if u and u["id"] == ch["artisan_id"]:
                raise Abort("Tu es déjà le chef de ce chantier")
        token = uuid.uuid4().hex[:16]
        if u:
            cur.execute("SELECT id FROM chantier_membres WHERE chantier_id = %s AND user_id = %s",
                        (chantier_id, u["id"]))
            ex = cur.fetchone()
            if ex:
                cur.execute(
                    """UPDATE chantier_membres SET equipe_id = %s, role_chantier = %s, statut = 'actif',
                              joined_at = COALESCE(joined_at, now())
                       WHERE id = %s RETURNING id, chantier_id, equipe_id, user_id, role_chantier, statut, invite_token""",
                    (equipe_id, role_ch, ex["id"]))
            else:
                cur.execute(
                    """INSERT INTO chantier_membres (chantier_id, equipe_id, user_id, role_chantier, nom_invite,
                                                     telephone_invite, statut, invite_token, invite_par, joined_at)
                       VALUES (%s,%s,%s,%s,%s,%s,'actif',%s,%s,now())
                       RETURNING id, chantier_id, equipe_id, user_id, role_chantier, statut, invite_token""",
                    (chantier_id, equipe_id, u["id"], role_ch, u["nom"], u["telephone"], token, g.user_id))
            row = cur.fetchone()
            row["nom"] = u["nom"]
            row["telephone"] = u["telephone"]
        else:
            cur.execute(
                """INSERT INTO chantier_membres (chantier_id, equipe_id, role_chantier, nom_invite,
                                                 telephone_invite, statut, invite_token, invite_par)
                   VALUES (%s,%s,%s,%s,%s,'invite',%s,%s)
                   RETURNING id, chantier_id, equipe_id, user_id, role_chantier, nom_invite, telephone_invite, statut, invite_token""",
                (chantier_id, equipe_id, role_ch, nom_invite or "Technicien invité", tel or None, token, g.user_id))
            row = cur.fetchone()
            row["nom"] = row["nom_invite"]
            row["telephone"] = row["telephone_invite"]
        if d.get("lancer_execution") and ch["statut"] == "en_preparation":
            cur.execute("UPDATE chantiers SET statut = 'en_cours', date_lancement = COALESCE(date_lancement, now()) WHERE id = %s",
                        (chantier_id,))
        return ok(row, 201)


@app.get("/api/invitations/mes-invitations")
@auth_required()
def mes_invitations():
    with tx() as cur:
        cur.execute("SELECT telephone FROM users WHERE id = %s", (g.user_id,))
        u = cur.fetchone()
        if u and u["telephone"]:
            link_pending_phone_invites(cur, g.user_id, u["telephone"])
        cur.execute(
            """SELECT m.id, m.chantier_id, m.equipe_id, m.role_chantier, m.invite_token, m.created_at,
                      c.titre AS chantier_titre, c.localisation, c.type_metier, c.statut AS chantier_statut,
                      e.nom AS equipe_nom, chef.nom AS chef_nom
               FROM chantier_membres m
               JOIN chantiers c ON c.id = m.chantier_id
               JOIN users chef ON chef.id = c.artisan_id
               LEFT JOIN equipes_chantier e ON e.id = m.equipe_id
               WHERE m.user_id = %s AND m.statut = 'invite'
               ORDER BY m.created_at DESC""", (g.user_id,))
        return ok(cur.fetchall())


@app.get("/api/invitations/<token>")
def preview_invitation(token):
    with tx() as cur:
        cur.execute(
            """SELECT m.id, m.chantier_id, m.equipe_id, m.role_chantier, m.nom_invite, m.statut,
                      c.titre AS chantier_titre, c.localisation, c.type_metier, c.statut AS chantier_statut,
                      e.nom AS equipe_nom, chef.nom AS chef_nom
               FROM chantier_membres m
               JOIN chantiers c ON c.id = m.chantier_id
               JOIN users chef ON chef.id = c.artisan_id
               LEFT JOIN equipes_chantier e ON e.id = m.equipe_id
               WHERE m.invite_token = %s""", (token,))
        inv = cur.fetchone()
        if not inv:
            raise Abort("Invitation introuvable ou expirée", 404)
        return ok(inv)


@app.post("/api/invitations/<token>/accepter")
@auth_required()
def accepter_invitation(token):
    with tx() as cur:
        res = accept_invite_by_token(cur, token, g.user_id)
        return ok(res)


@app.put("/api/chantiers/<int:chantier_id>/membres/<int:membre_id>")
@auth_required("artisan", "technicien")
def update_membre(chantier_id, membre_id):
    d = request.get_json(silent=True) or {}
    with tx() as cur:
        require_chantier_gestion(cur, chantier_id)
        equipe_id = d.get("equipe_id")
        if equipe_id is not None:
            cur.execute("SELECT id FROM equipes_chantier WHERE id = %s AND chantier_id = %s", (equipe_id, chantier_id))
            if not cur.fetchone():
                raise Abort("Équipe introuvable", 404)
        role_ch = d.get("role_chantier") if d.get("role_chantier") in ("chef", "co_chef", "responsable", "technicien") else None
        if role_ch == "chef":            # ancien nom du co-chef
            role_ch = "co_chef"
        if role_ch == "responsable":
            cible_equipe = equipe_id if "equipe_id" in d else None
            if cible_equipe is None:
                cur.execute("SELECT equipe_id FROM chantier_membres WHERE id = %s AND chantier_id = %s", (membre_id, chantier_id))
                mrow = cur.fetchone()
                cible_equipe = mrow["equipe_id"] if mrow else None
            if cible_equipe is None:
                raise Abort("Un responsable d'équipe doit être rattaché à une équipe")
        sets, vals = [], []
        if "equipe_id" in d:
            sets.append("equipe_id = %s"); vals.append(equipe_id)
        if role_ch:
            sets.append("role_chantier = %s"); vals.append(role_ch)
        if not sets:
            raise Abort("Rien à modifier")
        cur.execute(f"UPDATE chantier_membres SET {', '.join(sets)} WHERE id = %s AND chantier_id = %s RETURNING id, equipe_id, role_chantier",
                    vals + [membre_id, chantier_id])
        r = cur.fetchone()
        if not r:
            raise Abort("Membre introuvable", 404)
        return ok(r)


@app.delete("/api/chantiers/<int:chantier_id>/membres/<int:membre_id>")
@auth_required("artisan", "technicien")
def delete_membre(chantier_id, membre_id):
    with tx() as cur:
        ch = require_chantier_gestion(cur, chantier_id)
        cur.execute("SELECT user_id FROM chantier_membres WHERE id = %s AND chantier_id = %s", (membre_id, chantier_id))
        cible = cur.fetchone()
        if cible and cible["user_id"] == ch["artisan_id"]:
            raise Abort("Le chef du chantier ne peut pas être retiré", 403)
        cur.execute("DELETE FROM chantier_membres WHERE id = %s AND chantier_id = %s RETURNING id", (membre_id, chantier_id))
        if not cur.fetchone():
            raise Abort("Membre introuvable", 404)
        return ok()


# ---------- Étapes / Checklists ----------
@app.get("/api/chantiers/<int:chantier_id>/taches")
@auth_required()
def get_taches(chantier_id):
    with tx() as cur:
        require_chantier_member(cur, chantier_id)
        cur.execute(
            """SELECT id, nom, description, est_coche, equipe_id, ordre, priorite,
                      complete_par, complete_at, photo_url, photos, note_terrain
               FROM taches_chantier WHERE chantier_id = %s ORDER BY ordre, id""", (chantier_id,))
        rows = cur.fetchall()
        for t in rows:
            if not t["photos"] and t["photo_url"]:
                t["photos"] = [t["photo_url"]]
        return ok(rows)


@app.post("/api/chantiers/<int:chantier_id>/taches")
@auth_required("artisan", "technicien")
def add_tache(chantier_id):
    d = request.get_json(silent=True) or {}
    nom = str(d.get("nom", "")).strip()
    if not nom or len(nom) > 255:
        raise Abort("Nom de l'étape requis")
    desc = str(d.get("description") or "").strip()[:1000] or None
    prio = d.get("priorite") if d.get("priorite") in ("basse", "normale", "urgente") else "normale"
    equipe_id = d.get("equipe_id")
    photos = clean_photos(d.get("photos") or [], maxi=10)
    with tx() as cur:
        ch, role = require_chantier_member(cur, chantier_id)
        if role not in ("chef", "co_chef"):
            # Le responsable d'équipe peut ajouter des étapes à sa propre équipe.
            if role != "responsable":
                raise Abort("Action réservée au chef ou au co-chef d'équipe", 403)
            cur.execute("SELECT equipe_id FROM chantier_membres WHERE chantier_id = %s AND user_id = %s AND statut = 'actif'",
                        (chantier_id, g.user_id))
            m = cur.fetchone()
            if not m or not m["equipe_id"]:
                raise Abort("Tu n'es rattaché à aucune équipe sur ce chantier. Demande au chef de t'assigner une équipe.", 403)
            if equipe_id != m["equipe_id"]:
                cur.execute("SELECT nom FROM equipes_chantier WHERE id = %s", (m["equipe_id"],))
                eq = cur.fetchone()
                raise Abort(
                    f"Un responsable ne peut ajouter que des étapes à son équipe ({eq['nom'] if eq else 'inconnue'})",
                    403)
        if equipe_id is not None:
            cur.execute("SELECT id FROM equipes_chantier WHERE id = %s AND chantier_id = %s", (equipe_id, chantier_id))
            if not cur.fetchone():
                raise Abort("Équipe introuvable sur ce chantier", 404)
        cur.execute("SELECT COALESCE(MAX(ordre), -1) + 1 AS o FROM taches_chantier WHERE chantier_id = %s", (chantier_id,))
        ordre = cur.fetchone()["o"]
        cur.execute(
            """INSERT INTO taches_chantier (chantier_id, equipe_id, nom, description, ordre, priorite, photo_url, photos)
               VALUES (%s,%s,%s,%s,%s,%s,%s,%s)
               RETURNING id, chantier_id, equipe_id, nom, description, est_coche, ordre, priorite, photo_url, photos""",
            (chantier_id, equipe_id, nom, desc, ordre, prio, photos[0] if photos else None, Json(photos)))
        return ok(cur.fetchone(), 201)


@app.put("/api/taches/<int:tache_id>")
@auth_required("artisan", "technicien")
def update_tache(tache_id):
    d = request.get_json(silent=True) or {}
    with tx() as cur:
        cur.execute("SELECT chantier_id FROM taches_chantier WHERE id = %s", (tache_id,))
        t = cur.fetchone()
        if not t:
            raise Abort("Étape introuvable", 404)
        require_chantier_gestion(cur, t["chantier_id"])
        sets, vals = [], []
        if "nom" in d:
            nom = str(d["nom"]).strip()
            if not nom or len(nom) > 255:
                raise Abort("Nom invalide")
            sets.append("nom = %s"); vals.append(nom)
        if "description" in d:
            sets.append("description = %s"); vals.append(str(d["description"] or "").strip()[:1000] or None)
        if "equipe_id" in d:
            eid = d["equipe_id"]
            if eid is not None:
                cur.execute("SELECT id FROM equipes_chantier WHERE id = %s AND chantier_id = %s", (eid, t["chantier_id"]))
                if not cur.fetchone():
                    raise Abort("Équipe introuvable", 404)
            sets.append("equipe_id = %s"); vals.append(eid)
        if "priorite" in d and d["priorite"] in ("basse", "normale", "urgente"):
            sets.append("priorite = %s"); vals.append(d["priorite"])
        if "photos" in d:
            photos = clean_photos(d.get("photos") or [], maxi=10)
            sets.append("photos = %s"); vals.append(Json(photos))
            sets.append("photo_url = %s"); vals.append(photos[0] if photos else None)
        if not sets:
            raise Abort("Rien à modifier")
        cur.execute(f"UPDATE taches_chantier SET {', '.join(sets)} WHERE id = %s RETURNING id, equipe_id, nom, description, priorite, est_coche, photo_url, photos",
                    vals + [tache_id])
        return ok(cur.fetchone())


@app.delete("/api/taches/<int:tache_id>")
@auth_required("artisan", "technicien")
def delete_tache(tache_id):
    with tx() as cur:
        cur.execute("SELECT chantier_id FROM taches_chantier WHERE id = %s", (tache_id,))
        t = cur.fetchone()
        if not t:
            raise Abort("Étape introuvable", 404)
        require_chantier_gestion(cur, t["chantier_id"])
        cur.execute("DELETE FROM taches_chantier WHERE id = %s", (tache_id,))
        return ok()


@app.put("/api/taches/<int:tache_id>/toggle")
@auth_required("artisan", "technicien")
def toggle_tache(tache_id):
    d = request.get_json(silent=True) or {}
    with tx() as cur:
        cur.execute("SELECT id, chantier_id, equipe_id FROM taches_chantier WHERE id = %s", (tache_id,))
        t = cur.fetchone()
        if not t:
            raise Abort("Tâche introuvable", 404)
        ch, role = require_chantier_member(cur, t["chantier_id"])
        if ch["statut"] == "cloture":
            raise Abort("Ce chantier est clôturé", 409)
        if role not in ("chef", "co_chef") and t["equipe_id"] is not None:
            cur.execute("SELECT equipe_id FROM chantier_membres WHERE chantier_id = %s AND user_id = %s AND statut = 'actif'",
                        (t["chantier_id"], g.user_id))
            m = cur.fetchone()
            if m and m["equipe_id"] is not None and m["equipe_id"] != t["equipe_id"]:
                raise Abort("Cette étape appartient à la checklist d'une autre équipe", 403)
        coche = bool(d.get("est_coche"))
        note = d.get("note_terrain")
        sets = ["est_coche = %s", "complete_par = %s", "complete_at = %s"]
        vals = [coche, g.user_id if coche else None, datetime.now(timezone.utc) if coche else None]
        if note is not None:
            sets.append("note_terrain = %s"); vals.append(str(note).strip()[:500] or None)
        if "photos" in d:
            photos = clean_photos(d.get("photos") or [], maxi=10)
            sets.append("photos = %s"); vals.append(Json(photos))
            sets.append("photo_url = %s"); vals.append(photos[0] if photos else None)
        elif "photo_url" in d:
            photo = d.get("photo_url")
            if photo and not photo_ok(photo):
                raise Abort("Photo invalide")
            photos = [photo] if photo else []
            sets.append("photo_url = %s"); vals.append(photo or None)
            sets.append("photos = %s"); vals.append(Json(photos))
        cur.execute(f"UPDATE taches_chantier SET {', '.join(sets)} WHERE id = %s RETURNING id, est_coche, complete_par, complete_at, note_terrain, photo_url, photos",
                    vals + [tache_id])
        return ok(cur.fetchone())


# ---------- Signalements & Journal terrain ----------
@app.post("/api/chantiers/<int:chantier_id>/signalements")
@auth_required("artisan", "technicien")
def add_signalement(chantier_id):
    d = request.get_json(silent=True) or {}
    titre = str(d.get("titre", "")).strip()
    if not titre or len(titre) > 255:
        raise Abort("Titre requis (255 caractères max.)")
    typ = d.get("type") if d.get("type") in ("avancement", "probleme", "materiel") else "avancement"
    desc = str(d.get("description") or "").strip()[:2000] or None
    photos = clean_photos(d.get("photos") or [])
    equipe_id = d.get("equipe_id")
    with tx() as cur:
        ch, _ = require_chantier_member(cur, chantier_id)
        if equipe_id is not None:
            cur.execute("SELECT id FROM equipes_chantier WHERE id = %s AND chantier_id = %s", (equipe_id, chantier_id))
            if not cur.fetchone():
                raise Abort("Équipe introuvable", 404)
        cur.execute(
            """INSERT INTO chantier_signalements (chantier_id, equipe_id, auteur_id, type, titre, description, photos)
               VALUES (%s,%s,%s,%s,%s,%s,%s)
               RETURNING id, chantier_id, equipe_id, auteur_id, type, titre, description, photos, resolu, created_at""",
            (chantier_id, equipe_id, g.user_id, typ, titre, desc, Json(photos)))
        sig = cur.fetchone()
        if photos:
            ex_photos = ch["photos"] if isinstance(ch["photos"], list) else []
            merged = (ex_photos + [p for p in photos if p not in ex_photos])[:12]
            cur.execute("UPDATE chantiers SET photos = %s WHERE id = %s", (Json(merged), chantier_id))
        if d.get("publier_veille"):
            actu_type = "alerte" if typ == "probleme" else "avancement"
            cur.execute(
                """INSERT INTO actualites (titre, contenu, type, auteur_id, photo_url, photos, chantier_id)
                   VALUES (%s,%s,%s,%s,%s,%s,%s)""",
                (titre[:200], desc or titre, actu_type, g.user_id, photos[0] if photos else None, Json(photos), chantier_id))
        return ok(sig, 201)


@app.put("/api/signalements/<int:sid>/resoudre")
@auth_required("artisan", "technicien")
def resoudre_signalement(sid):
    d = request.get_json(silent=True) or {}
    with tx() as cur:
        cur.execute("SELECT chantier_id, auteur_id, resolu FROM chantier_signalements WHERE id = %s", (sid,))
        sig = cur.fetchone()
        if not sig:
            raise Abort("Signalement introuvable", 404)
        _, role = require_chantier_member(cur, sig["chantier_id"])
        if role != "chef" and sig["auteur_id"] != g.user_id:
            raise Abort("Accès refusé", 403)
        resolu = bool(d.get("resolu", not sig["resolu"]))
        cur.execute("UPDATE chantier_signalements SET resolu = %s WHERE id = %s RETURNING id, resolu", (resolu, sid))
        return ok(cur.fetchone())


# ---------- Clôture de chantier -> Portfolio + Veille (sauf case cochée) ----------
@app.route("/api/chantiers/<int:chantier_id>/cloture", methods=["POST", "PUT"])
@auth_required("artisan", "technicien")
def cloturer(chantier_id):
    d = request.get_json(silent=True) or {}
    with tx() as cur:
        ch = require_chantier_chef(cur, chantier_id)
        if ch["statut"] == "cloture":
            return ok({"id": chantier_id, "statut": "cloture"})
        titre = str(d.get("titre") or f"Réalisation : {ch['titre']}").strip()[:255]
        desc = str(d.get("description") or ch["description"] or "Chantier achevé avec succès.").strip()[:2000]
        photos = clean_photos(d.get("photos") or [])
        if not photos and isinstance(ch["photos"], list):
            photos = [p for p in ch["photos"] if photo_ok(p)][:5]
        ne_pas_partager_veille = bool(d.get("ne_pas_partager_veille", False))
        partage_veille = not ne_pas_partager_veille
        est_public = bool(d.get("est_public", True))
        code = ch["share_code"] or uuid.uuid4().hex[:12]

        cur.execute(
            """UPDATE chantiers
               SET statut = 'cloture', date_cloture = now(), est_public = %s, share_code = %s
               WHERE id = %s""",
            (est_public, code, chantier_id))
        cur.execute(
            """INSERT INTO portfolio (artisan_id, chantier_id, titre, description, type_metier, photos, est_public, partage_veille)
               VALUES (%s,%s,%s,%s,%s,%s,%s,%s) RETURNING id""",
            (ch["artisan_id"], chantier_id, titre, desc, ch["type_metier"], Json(photos), est_public, partage_veille))
        pid = cur.fetchone()["id"]
    return ok({"id": chantier_id, "statut": "cloture", "portfolio_id": pid,
               "partage_veille": partage_veille, "est_public": est_public, "share_code": code})


# ---------- Portfolio & Votes ----------
@app.post("/api/artisans/<int:artisan_id>/portfolio")
@auth_required("artisan", "technicien")
def add_portfolio(artisan_id):
    if artisan_id != g.user_id:
        raise Abort("Accès refusé", 403)
    d = request.get_json(silent=True) or {}
    titre = str(d.get("titre", "")).strip()
    if not titre or len(titre) > 255:
        raise Abort("Titre requis (255 caractères maximum)")
    photos = clean_photos(d.get("photos") or [])
    if not quota_ok(f"pf:{g.user_id}", 20, 86400):
        raise Abort("Limite de publications atteinte pour aujourd'hui", 429)
    description = str(d.get("description") or "").strip()[:2000] or None
    partage_veille = not bool(d.get("ne_pas_partager_veille", False))
    if "partage_veille" in d and "ne_pas_partager_veille" not in d:
        partage_veille = bool(d["partage_veille"])
    with tx() as cur:
        metier = d.get("type_metier")
        if metier not in METIERS:
            cur.execute("SELECT type_metier FROM users WHERE id = %s", (g.user_id,))
            metier = cur.fetchone()["type_metier"]
        if metier not in METIERS:
            metier = "maconnerie"
        chantier_id = d.get("chantier_id")
        if chantier_id and not own_chantier(cur, chantier_id):
            raise Abort("Chantier introuvable", 404)
        cur.execute(
            """INSERT INTO portfolio (artisan_id, chantier_id, titre, description, type_metier, photos, est_public, partage_veille)
               VALUES (%s,%s,%s,%s,%s,%s,%s,%s) RETURNING id""",
            (g.user_id, chantier_id, titre, description, metier, Json(photos), bool(d.get("est_public", True)), partage_veille))
        return ok(cur.fetchone(), 201)


def compter_votes_portfolio(cur, pid):
    cur.execute(
        """SELECT
             ((SELECT COUNT(*) FROM portfolio_votes WHERE portfolio_id = %s AND valeur = 1)
              + (SELECT COUNT(*) FROM portfolio_votes_publics WHERE portfolio_id = %s AND valeur = 1)) AS aime,
             ((SELECT COUNT(*) FROM portfolio_votes WHERE portfolio_id = %s AND valeur = -1)
              + (SELECT COUNT(*) FROM portfolio_votes_publics WHERE portfolio_id = %s AND valeur = -1)) AS naime_pas""",
        (pid, pid, pid, pid))
    return cur.fetchone()


@app.put("/api/portfolio/<int:pid>/vote")
def voter(pid):
    t = read_token()
    vid = read_visitor()
    if not t and not vid:
        raise Abort("Identifiant requis pour apprécier", 401)
    d = request.get_json(silent=True) or {}
    v = d.get("valeur")
    if type(v) is not int or v not in (1, -1, 0):
        raise Abort("Valeur invalide")
    with tx() as cur:
        cur.execute("SELECT artisan_id, est_public, verrouille FROM portfolio WHERE id = %s FOR SHARE", (pid,))
        p = cur.fetchone()
        if not p or not p["est_public"]:
            raise Abort("Réalisation introuvable", 404)
        if t and p["artisan_id"] == t[0]:
            raise Abort("Tu ne peux pas apprécier ta propre réalisation", 403)
        if p["verrouille"]:
            raise Abort("Cette réalisation est verrouillée", 423)
        if t:
            uid = t[0]
            if v == 0:
                cur.execute("DELETE FROM portfolio_votes WHERE portfolio_id = %s AND user_id = %s", (pid, uid))
            else:
                cur.execute(
                    """INSERT INTO portfolio_votes (portfolio_id, user_id, valeur) VALUES (%s,%s,%s)
                       ON CONFLICT (portfolio_id, user_id) DO UPDATE SET valeur = EXCLUDED.valeur""",
                    (pid, uid, v))
        else:
            if not quota_ok(f"pvote:{vid}:{request.remote_addr}", 60, 3600):
                raise Abort("Trop d'appréciations en peu de temps", 429)
            if v == 0:
                cur.execute("DELETE FROM portfolio_votes_publics WHERE portfolio_id = %s AND visitor_id = %s", (pid, vid))
            else:
                cur.execute(
                    """INSERT INTO portfolio_votes_publics (portfolio_id, visitor_id, valeur) VALUES (%s,%s,%s)
                       ON CONFLICT (portfolio_id, visitor_id) DO UPDATE SET valeur = EXCLUDED.valeur""",
                    (pid, vid, v))
        r = compter_votes_portfolio(cur, pid)
        st = stats_appreciations(cur, p["artisan_id"])
    return ok({"aime": int(r["aime"]), "naime_pas": int(r["naime_pas"]),
               "ma_valeur": v or None, "artisan_etoiles": st["etoiles"]})


@app.put("/api/chantiers/<int:cid>/vote")
def voter_chantier(cid):
    t = read_token()
    vid = read_visitor()
    if not t and not vid:
        raise Abort("Identifiant requis pour apprécier", 401)
    d = request.get_json(silent=True) or {}
    v = d.get("valeur")
    if type(v) is not int or v not in (1, -1, 0):
        raise Abort("Valeur invalide")
    with tx() as cur:
        cur.execute("SELECT artisan_id, est_public FROM chantiers WHERE id = %s FOR SHARE", (cid,))
        ch = cur.fetchone()
        if not ch or not ch["est_public"]:
            raise Abort("Chantier introuvable ou privé", 404)
        if t and ch["artisan_id"] == t[0]:
            raise Abort("Tu ne peux pas apprécier ton propre chantier", 403)
        if t:
            uid = t[0]
            if v == 0:
                cur.execute("DELETE FROM chantier_votes WHERE chantier_id = %s AND user_id = %s", (cid, uid))
            else:
                cur.execute(
                    """INSERT INTO chantier_votes (chantier_id, user_id, valeur) VALUES (%s,%s,%s)
                       ON CONFLICT (chantier_id, user_id) WHERE user_id IS NOT NULL
                       DO UPDATE SET valeur = EXCLUDED.valeur""", (cid, uid, v))
        else:
            if not quota_ok(f"cvote:{vid}:{request.remote_addr}", 60, 3600):
                raise Abort("Trop d'appréciations en peu de temps", 429)
            if v == 0:
                cur.execute("DELETE FROM chantier_votes WHERE chantier_id = %s AND visitor_id = %s", (cid, vid))
            else:
                cur.execute(
                    """INSERT INTO chantier_votes (chantier_id, visitor_id, valeur) VALUES (%s,%s,%s)
                       ON CONFLICT (chantier_id, visitor_id) WHERE visitor_id IS NOT NULL
                       DO UPDATE SET valeur = EXCLUDED.valeur""", (cid, vid, v))
        cur.execute(
            """SELECT COUNT(*) FILTER (WHERE valeur = 1) AS aime,
                      COUNT(*) FILTER (WHERE valeur = -1) AS naime_pas
               FROM chantier_votes WHERE chantier_id = %s""", (cid,))
        r = cur.fetchone()
        st = stats_appreciations(cur, ch["artisan_id"])
    return ok({"aime": int(r["aime"]), "naime_pas": int(r["naime_pas"]),
               "ma_valeur": v or None, "artisan_etoiles": st["etoiles"]})


@app.put("/api/portfolio/<int:pid>/verrou")
@auth_required("artisan", "technicien")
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
@auth_required("artisan", "technicien")
def del_portfolio(pid):
    with tx() as cur:
        priv = est_privilegie(cur)
        if priv:
            cur.execute("DELETE FROM portfolio WHERE id = %s RETURNING id", (pid,))
            if not cur.fetchone():
                raise Abort("Réalisation introuvable", 404)
            return ok()
        cur.execute(
            """DELETE FROM portfolio WHERE id = %s AND artisan_id = %s
               AND NOT EXISTS (SELECT 1 FROM portfolio_votes WHERE portfolio_id = portfolio.id)
               AND NOT EXISTS (SELECT 1 FROM portfolio_votes_publics WHERE portfolio_id = portfolio.id)
               RETURNING id""",
            (pid, g.user_id))
        if not cur.fetchone():
            raise Abort("Introuvable, ou déjà appréciée (suppression impossible)", 409)
    return ok()


# ---------- Demandes clients et devis ----------
METIERS_DEMANDE = METIERS + ("couverture",)


@app.get("/api/demandes")
@auth_required("artisan", "technicien", "admin")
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
    lib = metier.replace("_", " ").capitalize()
    titre = "Besoin : autre" if metier == "autre" else f"Besoin : {lib}"
    if metier == "couverture":
        metier = "charpente_couverture"
    with tx() as cur:
        cur.execute(
            """INSERT INTO demandes_clients (client_id, titre, description, description_audio, type_metier,
                                             localisation, contact, statut)
               VALUES (%s,%s,%s,%s,%s,%s,%s,'en_attente') RETURNING id, statut""",
            (g.user_id, titre, description, audio, metier if metier in METIERS else None, localisation, contact or None))
        return ok(cur.fetchone(), 201)


def ouvrir_chantier(cur, artisan_id, client_id, titre, metier, localisation):
    code = uuid.uuid4().hex[:12]
    cur.execute(
        """INSERT INTO chantiers (artisan_id, client_id, titre, type_metier, statut, localisation, share_code, date_lancement)
           VALUES (%s,%s,%s,%s,'en_cours',%s,%s,now()) RETURNING id""",
        (artisan_id, client_id, titre, metier, localisation, code))
    cid = cur.fetchone()["id"]
    cur.execute("INSERT INTO equipes_chantier (chantier_id, nom, specialite, ordre) VALUES (%s,%s,%s,0) RETURNING id",
                (cid, "Équipe principale", metier))
    eid = cur.fetchone()["id"]
    cur.execute("INSERT INTO taches_chantier (chantier_id, equipe_id, nom, ordre) VALUES (%s,%s,'Prise de contact client',0), (%s,%s,'Achat matériaux',1)",
                (cid, eid, cid, eid))
    return cid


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
        if not lignes and d.get("montant"):
            lignes = [{"designation": dem["titre"], "quantite": 1, "prix_unitaire": d["montant"]}]
        if lignes:
            cur.execute("SELECT nom FROM users WHERE id = %s", (dem["client_id"],))
            client_nom = cur.fetchone()["nom"]
            devis = creer_devis(cur, dem["titre"], lignes, g.user_id, client_id=dem["client_id"],
                                client_nom=client_nom, demande_id=demande_id, statut="envoye")
            return ok({"chantier_id": None, "devis": devis}, 201)
        cur.execute("SELECT type_metier, zone_intervention FROM users WHERE id = %s", (g.user_id,))
        moi = cur.fetchone()
        metier = dem["type_metier"] or moi["type_metier"]
        if not metier:
            raise Abort("Renseigne ton métier avant de répondre", 400)
        chantier_id = ouvrir_chantier(cur, g.user_id, dem["client_id"], dem["titre"], metier,
                                      dem["localisation"] or moi["zone_intervention"])
        return ok({"chantier_id": chantier_id, "devis": None}, 201)


@app.post("/api/devis")
@auth_required("artisan", "technicien")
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
@auth_required("artisan", "technicien")
def list_devis():
    with tx() as cur:
        cur.execute(
            """SELECT d.id, d.numero, d.objet, d.client_nom, d.total, d.devise, d.statut,
                      d.chantier_id, c.titre AS chantier_titre, d.created_at
               FROM devis d LEFT JOIN chantiers c ON c.id = d.chantier_id
               WHERE d.artisan_id = %s ORDER BY d.created_at DESC LIMIT 100""", (g.user_id,))
        rows = cur.fetchall()
        for r in rows:
            r["total"] = int(r["total"])
        return ok(rows)


@app.get("/api/devis/<int:devis_id>")
@auth_required()
def get_devis(devis_id):
    with tx() as cur:
        cur.execute(
            """SELECT d.id, d.numero, d.objet, d.client_nom, d.lignes, d.total, d.devise, d.statut,
                      d.chantier_id, c.titre AS chantier_titre, d.created_at,
                      u.nom AS artisan_nom, u.telephone AS artisan_tel, u.zone_intervention AS artisan_zone,
                      u.logo_url AS artisan_logo, u.photo_url AS artisan_photo, u.specialite AS artisan_specialite,
                      u.type_metier AS artisan_metier
               FROM devis d
               JOIN users u ON u.id = d.artisan_id
               LEFT JOIN chantiers c ON c.id = d.chantier_id
               WHERE d.id = %s AND (d.artisan_id = %s OR (d.client_id = %s AND d.statut <> 'brouillon'))""",
            (devis_id, g.user_id, g.user_id))
        r = cur.fetchone()
        if not r:
            raise Abort("Devis introuvable", 404)
        r["total"] = int(r["total"])
        return ok(r)


@app.put("/api/devis/<int:devis_id>/statut")
@auth_required("artisan", "technicien", "client")
def statut_devis(devis_id):
    d = request.get_json(silent=True) or {}
    nouveau = d.get("statut")
    permis = {"artisan": {("brouillon", "envoye")},
              "technicien": {("brouillon", "envoye")},
              "client": {("envoye", "accepte"), ("envoye", "refuse")}}
    col = "artisan_id" if g.role in ROLES_TERRAIN else "client_id"
    with tx() as cur:
        cur.execute("SELECT artisan_id, client_id, statut, demande_id, chantier_id, objet FROM devis WHERE id = %s FOR UPDATE",
                    (devis_id,))
        dv = cur.fetchone()
        if not dv or dv[col] != g.user_id:
            raise Abort("Devis introuvable", 404)
        if (dv["statut"], nouveau) not in permis[g.role]:
            raise Abort("Changement de statut non autorisé", 409)
        cur.execute("UPDATE devis SET statut = %s WHERE id = %s", (nouveau, devis_id))
        chantier_id = dv["chantier_id"]
        if g.role == "client" and dv["demande_id"]:
            if nouveau == "accepte":
                if not chantier_id:
                    cur.execute("SELECT type_metier, localisation FROM demandes_clients WHERE id = %s", (dv["demande_id"],))
                    dem = cur.fetchone()
                    cur.execute("SELECT type_metier, zone_intervention FROM users WHERE id = %s", (dv["artisan_id"],))
                    art = cur.fetchone()
                    metier = dem["type_metier"] or art["type_metier"] or "maconnerie"
                    chantier_id = ouvrir_chantier(cur, dv["artisan_id"], g.user_id, dv["objet"], metier,
                                                  dem["localisation"] or art["zone_intervention"])
                    cur.execute("UPDATE devis SET chantier_id = %s WHERE id = %s", (chantier_id, devis_id))
                cur.execute("UPDATE demandes_clients SET statut = 'acceptee' WHERE id = %s", (dv["demande_id"],))
            else:
                cur.execute(
                    """UPDATE demandes_clients SET statut = 'en_attente', artisan_id = NULL
                       WHERE id = %s AND client_id = %s AND statut = 'repondu'""", (dv["demande_id"], g.user_id))
    return ok({"id": devis_id, "statut": nouveau, "chantier_id": chantier_id})


@app.get("/api/mes-demandes")
@auth_required("client")
def mes_demandes():
    with tx() as cur:
        cur.execute(
            """SELECT d.id, d.titre, d.description, d.localisation, d.statut, d.created_at, d.artisan_id,
                      CASE WHEN d.description_audio LIKE '/uploads/%%' THEN d.description_audio END AS audio_url,
                      u.nom AS artisan_nom,
                      (SELECT COUNT(*) FROM devis v WHERE v.demande_id = d.id AND v.statut = 'envoye') AS devis_en_attente
               FROM demandes_clients d LEFT JOIN users u ON u.id = d.artisan_id
               WHERE d.client_id = %s ORDER BY d.created_at DESC LIMIT 100""", (g.user_id,))
        return ok(cur.fetchall())


@app.get("/api/mes-demandes/<int:did>")
@auth_required("client")
def mes_demande(did):
    with tx() as cur:
        cur.execute(
            """SELECT d.id, d.titre, d.description, d.localisation, d.statut, d.created_at, d.artisan_id,
                      CASE WHEN d.description_audio LIKE '/uploads/%%' THEN d.description_audio END AS audio_url,
                      u.nom AS artisan_nom
               FROM demandes_clients d LEFT JOIN users u ON u.id = d.artisan_id
               WHERE d.id = %s AND d.client_id = %s""", (did, g.user_id))
        d = cur.fetchone()
        if not d:
            raise Abort("Demande introuvable", 404)
        cur.execute(
            """SELECT v.id, v.numero, v.objet, v.lignes, v.total, v.devise, v.statut, v.created_at,
                      v.chantier_id, v.artisan_id, u.nom AS artisan_nom
               FROM devis v JOIN users u ON u.id = v.artisan_id
               WHERE v.demande_id = %s AND v.client_id = %s AND v.statut <> 'brouillon'
               ORDER BY v.created_at DESC""", (did, g.user_id))
        d["devis"] = cur.fetchall()
        for v in d["devis"]:
            v["total"] = int(v["total"])
    return ok(d)


@app.put("/api/mes-demandes/<int:did>/annuler")
@auth_required("client")
def annuler_demande(did):
    with tx() as cur:
        cur.execute(
            """UPDATE demandes_clients SET statut = 'annulee'
               WHERE id = %s AND client_id = %s
                 AND (statut = 'en_attente'
                      OR (statut = 'repondu' AND EXISTS (SELECT 1 FROM devis WHERE demande_id = %s AND statut = 'envoye')))
               RETURNING id""", (did, g.user_id, did))
        if not cur.fetchone():
            raise Abort("Cette demande ne peut plus être annulée", 409)
        cur.execute("UPDATE devis SET statut = 'refuse' WHERE demande_id = %s AND statut = 'envoye'", (did,))
    return ok()


# ---------- Photos & Audio ----------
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
    if not quota_ok(f"up:{g.user_id}", 60, 3600):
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


# ---------- Veille sectorielle (publications libres) ----------
@app.post("/api/actualites")
@auth_required("artisan", "technicien", "fournisseur", "admin")
def post_actu():
    d = request.get_json(silent=True) or {}
    titre = str(d.get("titre", "")).strip()
    contenu = str(d.get("contenu", "")).strip()
    if not titre or len(titre) > 200 or not contenu or len(contenu) > 5000:
        raise Abort("Titre (200 caractères max.) et description (5000 max.) requis")
    typ = d.get("type") if d.get("type") in TYPES_ACTU else "info"
    photos = clean_photos(d.get("photos") or ([d["photo_url"]] if d.get("photo_url") else []))
    photo = photos[0] if photos else None
    if not quota_ok(f"actu:{g.user_id}", 20, 86400):
        raise Abort("Limite de publications atteinte pour aujourd'hui", 429)
    with tx() as cur:
        chantier_id = d.get("chantier_id")
        if chantier_id is not None:
            require_chantier_member(cur, chantier_id)
        cur.execute(
            """INSERT INTO actualites (titre, contenu, type, auteur_id, photo_url, photos, chantier_id)
               VALUES (%s,%s,%s,%s,%s,%s,%s) RETURNING id""",
            (titre, contenu, typ, g.user_id, photo, Json(photos), chantier_id))
        return ok(cur.fetchone(), 201)


@app.post("/api/veille/ia")
@ia_required()
def post_actu_ia():
    """Publication sur la veille sectorielle par un agent IA externe.

    L'IA définit elle-même : le titre, le texte, le type, et les photos
    (0 à 5 URLs http/https). `source_nom` est le nom du compte d'où l'info
    a été puisée ; il est affiché comme « auteur » de la publication.
    Aucun compte utilisateur n'est créé : `auteur_id` reste NULL.
    """
    d = request.get_json(silent=True) or {}
    titre = str(d.get("titre", "")).strip()
    contenu = str(d.get("contenu", "")).strip()
    source_nom = str(d.get("source_nom", "")).strip()
    if not titre or len(titre) > 200:
        raise Abort("Titre requis (200 caractères max.)")
    if not contenu or len(contenu) > 5000:
        raise Abort("Description requise (5000 caractères max.)")
    if not source_nom or len(source_nom) > 120:
        raise Abort("Nom de la source requis (120 caractères max.)")

    typ = d.get("type") if d.get("type") in TYPES_ACTU else "info"
    source_url = clean_external_url(d.get("source_url"))
    photos_in = d.get("photos")
    if photos_in is None and d.get("photo_url"):
        photos_in = [d["photo_url"]]
    photos = clean_external_photos(photos_in, maxi=5)
    photo = photos[0] if photos else None
    tags = clean_tags(d.get("tags"))

    # `status` (nom utilisé par l'agent Gemini) et `statut` sont acceptés.
    # Par défaut on publie directement, comme avant l'ajout des brouillons.
    brut = str(d.get("status") if d.get("status") is not None else d.get("statut") or "published").strip().lower()
    if brut in ("draft", "brouillon"):
        statut = "brouillon"
    elif brut in ("published", "publie", "publish", "publier"):
        statut = "publie"
    else:
        raise Abort("Statut invalide (draft ou published)")

    #Anti-spam : limite par source, indépendante des comptes utilisateurs.
    if not quota_ok(f"ia:{slugify(source_nom)}", 30, 86400):
        raise Abort("Limite de publications atteinte pour cette source", 429)

    with tx() as cur:
        cur.execute(
            """INSERT INTO actualites
                  (titre, contenu, type, auteur_id, photo_url, photos, chantier_id,
                   source_nom, source_url, est_ia, statut, tags)
               VALUES (%s,%s,%s,NULL,%s,%s,NULL,%s,%s,TRUE,%s,%s)
               RETURNING id, titre, created_at, statut""",
            (titre, contenu, typ, photo, Json(photos), source_nom[:120], source_url,
             statut, Json(tags)))
        publication = cur.fetchone()
    return ok({"id": publication["id"], "titre": publication["titre"],
               "created_at": publication["created_at"], "source_nom": source_nom,
               "statut": publication["statut"], "photos": photos, "tags": tags}, 201)


@app.get("/api/veille/ia/brouillons")
@ia_required()
def liste_brouillons_ia():
    with tx() as cur:
        cur.execute(
            """SELECT id, titre, contenu, type, source_nom, source_url, photos, tags, created_at
               FROM actualites
               WHERE est_ia = TRUE AND statut = 'brouillon'
               ORDER BY created_at DESC LIMIT 50""")
        return ok(cur.fetchall())


@app.post("/api/veille/ia/<int:aid>/publier")
@ia_required()
def publier_brouillon_ia(aid):
    with tx() as cur:
        cur.execute(
            """UPDATE actualites SET statut = 'publie'
               WHERE id = %s AND est_ia = TRUE AND statut = 'brouillon'
               RETURNING id, titre, statut""", (aid,))
        pub = cur.fetchone()
        if not pub:
            raise Abort("Brouillon IA introuvable", 404)
        return ok(pub)


@app.delete("/api/veille/ia/<int:aid>")
@ia_required()
def supprimer_brouillon_ia(aid):
    with tx() as cur:
        cur.execute(
            """DELETE FROM actualites
               WHERE id = %s AND est_ia = TRUE AND statut = 'brouillon'
               RETURNING id""", (aid,))
        if not cur.fetchone():
            raise Abort("Brouillon IA introuvable", 404)
        return ok()


@app.delete("/api/actualites/<int:aid>")
@auth_required()
def del_actu(aid):
    with tx() as cur:
        priv = (g.role == "admin") or est_privilegie(cur)
        cur.execute("DELETE FROM actualites WHERE id = %s AND (auteur_id = %s OR %s) RETURNING id",
                    (aid, g.user_id, priv))
        if not cur.fetchone():
            raise Abort("Publication introuvable", 404)
    return ok()


# ---------- Recherche, Profils & Partages Publics ----------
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
            """SELECT id, nom, role, type_metier, specialite, zone_intervention,
                      est_verifie, role_personnalise, est_privilegie, photo_url FROM users
               WHERE role IN ('artisan', 'technicien', 'fournisseur')
                 AND (nom ILIKE %s OR zone_intervention ILIKE %s OR type_metier::text ILIKE %s
                      OR COALESCE(specialite,'') ILIKE %s OR COALESCE(role_personnalise,'') ILIKE %s)
               ORDER BY est_privilegie DESC, nom LIMIT 20""", (like, like, like, like, like))
        users = cur.fetchall()
        stars = batch_etoiles(cur, [u["id"] for u in users])
    for u in users:
        u["etoiles"] = stars.get(u["id"], 0)
    return ok(users)


def build_profil_public(cur, uid, viewer_uid=None, visitor_id=None):
    cur.execute(
        """SELECT id, role, nom, telephone, type_metier, specialite, zone_intervention, bio,
                  est_verifie, role_personnalise, est_privilegie, created_at, photo_url, logo_url
           FROM users WHERE id = %s AND (role IN ('artisan', 'technicien', 'fournisseur') OR id = %s)""",
        (uid, viewer_uid or -1))
    u = cur.fetchone()
    if not u:
        raise Abort("Profil introuvable", 404)
    u["est_moi"] = (viewer_uid is not None and uid == viewer_uid)
    u["stats"] = stats_appreciations(cur, uid)
    cur.execute("SELECT id, titre, est_verifie FROM certifications WHERE artisan_id = %s ORDER BY id", (uid,))
    u["certifications"] = cur.fetchall()
    cur.execute(
        """SELECT p.id, p.titre, p.description, p.type_metier, p.photos, p.verrouille, p.partage_veille,
                  p.chantier_id, p.created_at,
                  ((SELECT COUNT(*) FROM portfolio_votes v WHERE v.portfolio_id = p.id AND v.valeur = 1)
                   + (SELECT COUNT(*) FROM portfolio_votes_publics vp WHERE vp.portfolio_id = p.id AND vp.valeur = 1)) AS aime,
                  ((SELECT COUNT(*) FROM portfolio_votes v WHERE v.portfolio_id = p.id AND v.valeur = -1)
                   + (SELECT COUNT(*) FROM portfolio_votes_publics vp WHERE vp.portfolio_id = p.id AND vp.valeur = -1)) AS naime_pas
           FROM portfolio p
           WHERE p.artisan_id = %s AND p.est_public
           ORDER BY p.created_at DESC LIMIT 50""", (uid,))
    reals = cur.fetchall()
    if reals:
        pids = [r["id"] for r in reals]
        vmap = {}
        if viewer_uid is not None:
            cur.execute("SELECT portfolio_id, valeur FROM portfolio_votes WHERE user_id = %s AND portfolio_id = ANY(%s)",
                        (viewer_uid, pids))
            vmap = {r["portfolio_id"]: r["valeur"] for r in cur.fetchall()}
        elif visitor_id is not None:
            cur.execute("SELECT portfolio_id, valeur FROM portfolio_votes_publics WHERE visitor_id = %s AND portfolio_id = ANY(%s)",
                        (visitor_id, pids))
            vmap = {r["portfolio_id"]: r["valeur"] for r in cur.fetchall()}
        for r in reals:
            r["aime"], r["naime_pas"] = int(r["aime"]), int(r["naime_pas"])
            r["ma_valeur"] = vmap.get(r["id"])
    u["realisations"] = reals

    cur.execute(
        """SELECT c.id, c.titre, c.description, c.type_metier, c.statut, c.localisation, c.share_code,
                  c.photos, c.created_at,
                  (SELECT COUNT(*) FROM taches_chantier t WHERE t.chantier_id = c.id) AS total_taches,
                  (SELECT COUNT(*) FROM taches_chantier t WHERE t.chantier_id = c.id AND t.est_coche) AS taches_faites,
                  (SELECT COUNT(*) FROM chantier_votes cv WHERE cv.chantier_id = c.id AND cv.valeur = 1) AS aime,
                  (SELECT COUNT(*) FROM chantier_votes cv WHERE cv.chantier_id = c.id AND cv.valeur = -1) AS naime_pas
           FROM chantiers c
           WHERE c.artisan_id = %s AND c.est_public = TRUE
           ORDER BY c.created_at DESC LIMIT 20""", (uid,))
    chs = cur.fetchall()
    if chs:
        cids = [c["id"] for c in chs]
        cmap = {}
        if viewer_uid is not None:
            cur.execute("SELECT chantier_id, valeur FROM chantier_votes WHERE user_id = %s AND chantier_id = ANY(%s)",
                        (viewer_uid, cids))
            cmap = {r["chantier_id"]: r["valeur"] for r in cur.fetchall()}
        elif visitor_id is not None:
            cur.execute("SELECT chantier_id, valeur FROM chantier_votes WHERE visitor_id = %s AND chantier_id = ANY(%s)",
                        (visitor_id, cids))
            cmap = {r["chantier_id"]: r["valeur"] for r in cur.fetchall()}
        for c in chs:
            tot = int(c["total_taches"] or 0)
            done = int(c["taches_faites"] or 0)
            c["pourcentage"] = round(done * 100 / tot) if tot else 0
            c["aime"], c["naime_pas"] = int(c["aime"]), int(c["naime_pas"])
            c["ma_valeur"] = cmap.get(c["id"])
    u["chantiers_publics"] = chs
    return u


@app.get("/api/users/<int:uid>/profil")
@auth_required()
def profil_public(uid):
    with tx() as cur:
        return ok(build_profil_public(cur, uid, viewer_uid=g.user_id))


@app.get("/api/public/artisans/<int:uid>/profil")
def public_profil(uid):
    t = read_token()
    vid = read_visitor()
    with tx() as cur:
        return ok(build_profil_public(cur, uid, viewer_uid=t[0] if t else None, visitor_id=vid))


@app.get("/api/public/artisans/<int:uid>/portfolio")
def public_portfolio(uid):
    t = read_token()
    vid = read_visitor()
    with tx() as cur:
        u = build_profil_public(cur, uid, viewer_uid=t[0] if t else None, visitor_id=vid)
        return ok({
            "artisan": {k: u[k] for k in ("id", "role", "nom", "telephone", "type_metier", "specialite",
                                          "zone_intervention", "bio", "est_verifie", "photo_url", "logo_url",
                                          "role_personnalise", "est_privilegie", "stats", "est_moi")},
            "certifications": u["certifications"],
            "realisations": u["realisations"],
        })


@app.get("/api/public/publications/<int:aid>")
def public_publication(aid):
    t = read_token()
    uid = t[0] if t else None
    vid = read_visitor()
    with tx() as cur:
        cur.execute(
            """SELECT a.id, a.titre, a.contenu, a.type, a.photo_url, a.photos, a.chantier_id, a.created_at, a.auteur_id,
                      a.source_nom, a.source_url, a.est_ia, a.statut, a.tags,
                      c.titre AS chantier_titre, c.share_code AS chantier_share_code,
                      c.est_public AS chantier_est_public, c.statut AS chantier_statut
               FROM actualites a
               LEFT JOIN chantiers c ON c.id = a.chantier_id
               WHERE a.id = %s AND a.statut = 'publie'""", (aid,))
        pub = cur.fetchone()
        if not pub:
            raise Abort("Publication introuvable", 404)
        if not pub["photos"] and pub["photo_url"]:
            pub["photos"] = [pub["photo_url"]]
        if not pub["chantier_est_public"]:
            pub["chantier_titre"] = None
            pub["chantier_share_code"] = None
            pub["chantier_statut"] = None

        auteur = None
        if pub["auteur_id"]:
            try:
                u = build_profil_public(cur, pub["auteur_id"], viewer_uid=uid, visitor_id=vid)
                auteur = {
                    "id": u["id"],
                    "role": u["role"],
                    "nom": u["nom"],
                    "telephone": u["telephone"],
                    "type_metier": u["type_metier"],
                    "specialite": u["specialite"],
                    "zone_intervention": u["zone_intervention"],
                    "bio": u["bio"],
                    "est_verifie": u["est_verifie"],
                    "role_personnalise": u["role_personnalise"],
                    "est_privilegie": u["est_privilegie"],
                    "stats": u["stats"],
                    "certifications": u["certifications"],
                    "realisations": u["realisations"],
                    "est_moi": u["est_moi"],
                }
            except Abort:
                auteur = None

        return ok({"publication": pub, "auteur": auteur})


@app.get("/api/public/chantiers/<identifiant>")
def public_chantier(identifiant):
    t = read_token()
    uid = t[0] if t else None
    vid = read_visitor()
    with tx() as cur:
        if identifiant.isdigit():
            cur.execute("SELECT id, artisan_id, est_public FROM chantiers WHERE id = %s", (int(identifiant),))
        else:
            cur.execute("SELECT id, artisan_id, est_public FROM chantiers WHERE share_code = %s", (identifiant,))
        row = cur.fetchone()
        if not row:
            raise Abort("Chantier introuvable", 404)
        ch, role = get_chantier_access(cur, row["id"], user_id=uid, user_role=t[1] if t else None)
        if not row["est_public"] and not role:
            raise Abort("Ce chantier n'est pas partagé publiquement", 403)
        detail = charger_chantier_detail(cur, ch, role, uid=uid, vid=vid)
        artisan_stats = stats_appreciations(cur, ch["artisan_id"])
        cur.execute("SELECT zone_intervention, est_verifie FROM users WHERE id = %s", (ch["artisan_id"],))
        chef_extra = cur.fetchone() or {}
        cur.execute("SELECT id, titre, est_verifie FROM certifications WHERE artisan_id = %s ORDER BY id", (ch["artisan_id"],))
        chef_certifs = cur.fetchall()
        # Ne pas exposer les téléphones des membres ni les devis/factures privés en vue publique
        for eq in detail["equipes"]:
            eq["membres"] = [{"nom": m["nom"], "role_chantier": m["role_chantier"], "type_metier": m["type_metier"]}
                             for m in eq["membres"] if m["statut"] == "actif"]
        return ok({
            "id": detail["id"],
            "artisan_id": detail["artisan_id"],
            "chef_nom": detail["chef_nom"],
            "chef_tel": detail["chef_tel"],
            "chef_zone": chef_extra.get("zone_intervention"),
            "chef_verifie": bool(chef_extra.get("est_verifie")),
            "chef_certifications": chef_certifs,
            "chef_metier": detail["chef_metier"],
            "chef_role_personnalise": detail["chef_role_personnalise"],
            "chef_privilegie": detail["chef_privilegie"],
            "artisan_etoiles": artisan_stats["etoiles"],
            "titre": detail["titre"],
            "description": detail["description"],
            "type_metier": detail["type_metier"],
            "statut": detail["statut"],
            "localisation": detail["localisation"],
            "est_public": detail["est_public"],
            "share_code": detail["share_code"],
            "photos": detail["photos"],
            "date_lancement": detail["date_lancement"],
            "date_cloture": detail["date_cloture"],
            "created_at": detail["created_at"],
            "total_taches": detail["total_taches"],
            "taches_faites": detail["taches_faites"],
            "pourcentage": detail["pourcentage"],
            "equipes": detail["equipes"],
            "taches_sans_equipe": detail["taches_sans_equipe"],
            "signalements": [s for s in detail["signalements"] if s["type"] == "avancement"],
            "votes": detail["votes"],
            "est_moi": role == "chef",
        })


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
    if "specialite" in d:
        sets.append("specialite = %s"); vals.append(str(d["specialite"] or "").strip()[:120] or None)
    if "type_metier" in d and g.role in ROLES_TERRAIN:
        if d["type_metier"] not in METIERS:
            raise Abort("Métier invalide")
        sets.append("type_metier = %s"); vals.append(d["type_metier"])
    # Photo de profil et logo d'entreprise : uniquement des fichiers envoyés
    # via /api/upload (jamais une URL externe). null = retirer.
    for champ in ("photo_url", "logo_url"):
        if champ in d:
            val = d[champ]
            if val in (None, ""):
                sets.append(f"{champ} = NULL")
            else:
                if not photo_ok(val):
                    raise Abort(f"{'Photo de profil' if champ == 'photo_url' else 'Logo'} invalide (envoie une image jpg, png ou webp depuis l’appli)")
                sets.append(f"{champ} = %s"); vals.append(val)
    if not sets:
        raise Abort("Rien à modifier")
    with tx() as cur:
        cur.execute(f"UPDATE users SET {', '.join(sets)} WHERE id = %s RETURNING id, nom, type_metier, specialite, zone_intervention, bio, photo_url, logo_url",
                    vals + [g.user_id])
        return ok(cur.fetchone())


@app.post("/api/certifications")
@auth_required("artisan", "technicien")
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
                  f.created_at, f.chantier_id, c.titre AS chantier_titre,
                  u.nom AS artisan_nom, u.telephone AS artisan_tel, u.zone_intervention AS artisan_zone,
                  u.logo_url AS artisan_logo, u.photo_url AS artisan_photo, u.specialite AS artisan_specialite,
                  u.type_metier AS artisan_metier
           FROM factures f
           JOIN users u ON u.id = f.artisan_id
           LEFT JOIN chantiers c ON c.id = f.chantier_id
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
@auth_required("artisan", "technicien")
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
@auth_required("artisan", "technicien", "client")
def liste_factures():
    col = "f.artisan_id" if g.role in ROLES_TERRAIN else "f.client_id"
    with tx() as cur:
        cur.execute(
            f"""SELECT f.id, f.numero, f.objet, f.client_nom, f.total, f.deja_paye, f.devise, f.statut,
                       f.chantier_id, c.titre AS chantier_titre, f.created_at
                FROM factures f LEFT JOIN chantiers c ON c.id = f.chantier_id
                WHERE {col} = %s ORDER BY f.created_at DESC LIMIT 100""", (g.user_id,))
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
@auth_required("artisan", "technicien")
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


# ---------- Administration & Privilèges exclusifs ----------
BACKUP_DIR = "/var/backups/artipro"


def require_privilegie(cur):
    if g.role != "admin" and not est_privilegie(cur):
        raise Abort("Accès réservé au compte privilégié", 403)


def lister_backups():
    if not os.path.isdir(BACKUP_DIR):
        return []
    out = []
    for nom in sorted(os.listdir(BACKUP_DIR), reverse=True):
        if not nom.endswith(".dump"):
            continue
        p = os.path.join(BACKUP_DIR, nom)
        if os.path.isfile(p):
            st = os.stat(p)
            out.append({
                "nom": nom,
                "taille_ko": round(st.st_size / 1024, 1),
                "date": datetime.fromtimestamp(st.st_mtime, timezone.utc).isoformat(),
            })
        if len(out) >= 15:
            break
    return out


@app.get("/api/admin/apercu")
@auth_required()
def admin_apercu():
    with tx() as cur:
        require_privilegie(cur)
        cur.execute(
            """SELECT
                 COUNT(*) AS total,
                 COUNT(*) FILTER (WHERE role = 'artisan') AS artisans,
                 COUNT(*) FILTER (WHERE role = 'technicien') AS techniciens,
                 COUNT(*) FILTER (WHERE role = 'client') AS clients,
                 COUNT(*) FILTER (WHERE role = 'fournisseur') AS fournisseurs
               FROM users""")
        u_st = cur.fetchone()
        cur.execute(
            """SELECT
                 COUNT(*) AS total,
                 COUNT(*) FILTER (WHERE statut = 'en_cours') AS en_cours,
                 COUNT(*) FILTER (WHERE statut = 'en_preparation') AS en_preparation,
                 COUNT(*) FILTER (WHERE statut = 'cloture') AS clotures
               FROM chantiers""")
        c_st = cur.fetchone()
        cur.execute("SELECT COUNT(*) AS n FROM portfolio")
        nb_portfolio = cur.fetchone()["n"]
        cur.execute("SELECT COUNT(*) AS n FROM actualites")
        nb_actus = cur.fetchone()["n"]
        cur.execute("SELECT COUNT(*) AS n, COALESCE(SUM(total), 0) AS montant FROM devis")
        d_st = cur.fetchone()
        cur.execute("SELECT COUNT(*) AS n, COALESCE(SUM(total), 0) AS total, COALESCE(SUM(deja_paye), 0) AS paye FROM factures")
        f_st = cur.fetchone()
        cur.execute("SELECT COUNT(*) AS n FROM demandes_clients WHERE statut = 'en_attente'")
        nb_dem_attente = cur.fetchone()["n"]
        cur.execute("SELECT COUNT(*) AS n FROM certifications WHERE NOT est_verifie")
        nb_cert_attente = cur.fetchone()["n"]

        cur.execute(
            """SELECT id, role, nom, telephone, type_metier, specialite, zone_intervention, bio,
                      est_verifie, role_personnalise, est_privilegie, created_at
               FROM users ORDER BY est_privilegie DESC, created_at DESC LIMIT 200""")
        users = cur.fetchall()

        cur.execute(
            """SELECT c.id, c.titre, c.est_verifie, c.created_at, u.id AS artisan_id, u.nom AS artisan_nom
               FROM certifications c JOIN users u ON u.id = c.artisan_id
               ORDER BY c.est_verifie ASC, c.created_at DESC LIMIT 100""")
        certs = cur.fetchall()

        cur.execute(
            """SELECT a.id, a.titre, a.contenu, a.type, a.created_at, a.auteur_id, u.nom AS auteur_nom
               FROM actualites a LEFT JOIN users u ON u.id = a.auteur_id
               ORDER BY a.created_at DESC LIMIT 100""")
        actus = cur.fetchall()

        cur.execute(
            """SELECT p.id, p.artisan_id, p.titre, p.type_metier, p.est_public, p.partage_veille,
                      p.verrouille, p.created_at, u.nom AS artisan_nom,
                      (SELECT COUNT(*) FROM portfolio_votes v WHERE v.portfolio_id = p.id AND v.valeur = 1)
                      + (SELECT COUNT(*) FROM portfolio_votes_publics vp WHERE vp.portfolio_id = p.id AND vp.valeur = 1) AS aime
               FROM portfolio p JOIN users u ON u.id = p.artisan_id
               ORDER BY p.created_at DESC LIMIT 100""")
        portfolio = cur.fetchall()

        cur.execute(
            """SELECT c.id, c.artisan_id, c.titre, c.statut, c.type_metier, c.localisation,
                      c.est_public, c.share_code, c.created_at, u.nom AS chef_nom,
                      (SELECT COUNT(*) FROM taches_chantier t WHERE t.chantier_id = c.id) AS total_taches,
                      (SELECT COUNT(*) FROM taches_chantier t WHERE t.chantier_id = c.id AND t.est_coche) AS taches_faites,
                      (SELECT COUNT(*) FROM chantier_membres m WHERE m.chantier_id = c.id AND m.statut = 'actif') AS nb_membres
               FROM chantiers c JOIN users u ON u.id = c.artisan_id
               ORDER BY c.created_at DESC LIMIT 100""")
        chantiers = cur.fetchall()
        for c in chantiers:
            tot = int(c["total_taches"] or 0)
            done = int(c["taches_faites"] or 0)
            c["pourcentage"] = round(done * 100 / tot) if tot else 0

        cur.execute(
            """SELECT d.id, d.titre, d.description, d.localisation, d.statut, d.created_at,
                      u.nom AS client_nom, COALESCE(d.contact, u.telephone) AS client_tel
               FROM demandes_clients d JOIN users u ON u.id = d.client_id
               ORDER BY d.created_at DESC LIMIT 100""")
        demandes = cur.fetchall()

        cur.execute(
            """SELECT d.id, d.numero, d.objet, d.client_nom, d.total, d.statut, d.created_at,
                      u.nom AS artisan_nom, c.titre AS chantier_titre
               FROM devis d JOIN users u ON u.id = d.artisan_id
               LEFT JOIN chantiers c ON c.id = d.chantier_id
               ORDER BY d.created_at DESC LIMIT 100""")
        devis = cur.fetchall()
        for dv in devis:
            dv["total"] = int(dv["total"])

        cur.execute(
            """SELECT f.id, f.numero, f.objet, f.client_nom, f.total, f.deja_paye, f.statut, f.created_at,
                      u.nom AS artisan_nom, c.titre AS chantier_titre
               FROM factures f JOIN users u ON u.id = f.artisan_id
               LEFT JOIN chantiers c ON c.id = f.chantier_id
               ORDER BY f.created_at DESC LIMIT 100""")
        factures = cur.fetchall()
        for fc in factures:
            fc["total"], fc["deja_paye"] = int(fc["total"]), int(fc["deja_paye"])

        cur.execute(
            """SELECT f.id, f.user_id, f.slug, f.nom, f.whatsapp, f.localisation, f.est_agree,
                      f.date_expiration_acces, u.telephone, u.est_verifie,
                      (SELECT COUNT(*) FROM produits p WHERE p.fournisseur_id = f.id) AS nb_produits
               FROM fournisseurs f JOIN users u ON u.id = f.user_id
               ORDER BY f.created_at DESC LIMIT 100""")
        fournisseurs = cur.fetchall()

        return ok({
            "stats": {
                "users": u_st["total"],
                "artisans": u_st["artisans"],
                "techniciens": u_st["techniciens"],
                "clients": u_st["clients"],
                "fournisseurs": u_st["fournisseurs"],
                "chantiers": c_st["total"],
                "chantiers_en_cours": c_st["en_cours"],
                "chantiers_en_prep": c_st["en_preparation"],
                "chantiers_clotures": c_st["clotures"],
                "portfolio": nb_portfolio,
                "actualites": nb_actus,
                "devis": d_st["n"],
                "devis_montant": int(d_st["montant"]),
                "factures": f_st["n"],
                "factures_total": int(f_st["total"]),
                "factures_paye": int(f_st["paye"]),
                "demandes_attente": nb_dem_attente,
                "certifs_attente": nb_cert_attente,
                "invite_code_fournisseur": INVITE_CODE,
            },
            "users": users,
            "certifications": certs,
            "actualites": actus,
            "portfolio": portfolio,
            "chantiers": chantiers,
            "demandes": demandes,
            "devis": devis,
            "factures": factures,
            "fournisseurs": fournisseurs,
            "backups": lister_backups(),
        })


@app.post("/api/admin/users")
@auth_required()
def admin_create_user():
    d = request.get_json(silent=True) or {}
    role = d.get("role", "artisan")
    if role not in ("artisan", "technicien", "client", "fournisseur", "admin"):
        raise Abort("Rôle invalide")
    nom = str(d.get("nom", "")).strip()
    tel = clean_phone(d.get("telephone"))
    mdp = str(d.get("mot_de_passe", ""))
    if not nom or not 8 <= len(tel) <= 15:
        raise Abort("Nom et téléphone valides requis (8 à 15 chiffres)")
    if len(mdp) < 6:
        raise Abort("Mot de passe : 6 caractères minimum")
    metier = d.get("type_metier") if role in ROLES_TERRAIN else None
    if metier and metier not in METIERS:
        raise Abort("Métier invalide")
    specialite = str(d.get("specialite") or "").strip()[:120] or None
    zone = str(d.get("zone_intervention") or "").strip()[:255] or None
    role_perso = str(d.get("role_personnalise") or "").strip()[:120] or None
    est_verif = bool(d.get("est_verifie", False))
    try:
        with tx() as cur:
            require_privilegie(cur)
            cur.execute(
                """INSERT INTO users (role, nom, telephone, mot_de_passe_hash, type_metier,
                                      specialite, zone_intervention, role_personnalise, est_verifie)
                   VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s)
                   RETURNING id, role, nom, telephone, type_metier, est_verifie, role_personnalise""",
                (role, nom, tel, generate_password_hash(mdp), metier, specialite, zone, role_perso, est_verif))
            user = cur.fetchone()
            if role == "fournisseur":
                cur.execute(
                    "INSERT INTO fournisseurs (user_id, slug, nom, whatsapp, localisation) VALUES (%s,%s,%s,%s,%s)",
                    (user["id"], slugify(f"{nom}-{user['id']}"), nom, tel, zone))
            link_pending_phone_invites(cur, user["id"], tel)
            return ok(user, 201)
    except errors.UniqueViolation:
        raise Abort("Ce numéro de téléphone est déjà utilisé", 409)


@app.put("/api/admin/users/<int:uid>")
@auth_required()
def admin_update_user(uid):
    d = request.get_json(silent=True) or {}
    sets, vals = [], []
    if "nom" in d:
        nom = str(d["nom"]).strip()
        if not nom or len(nom) > 255:
            raise Abort("Nom invalide")
        sets.append("nom = %s"); vals.append(nom)
    if "telephone" in d:
        tel = clean_phone(d["telephone"])
        if not 8 <= len(tel) <= 15:
            raise Abort("Téléphone invalide")
        sets.append("telephone = %s"); vals.append(tel)
    if "role" in d:
        if d["role"] not in ("artisan", "technicien", "client", "fournisseur", "admin"):
            raise Abort("Rôle invalide")
        sets.append("role = %s"); vals.append(d["role"])
    if "type_metier" in d:
        m = d["type_metier"] or None
        if m and m not in METIERS:
            raise Abort("Métier invalide")
        sets.append("type_metier = %s"); vals.append(m)
    if "specialite" in d:
        sets.append("specialite = %s"); vals.append(str(d["specialite"] or "").strip()[:120] or None)
    if "zone_intervention" in d:
        sets.append("zone_intervention = %s"); vals.append(str(d["zone_intervention"] or "").strip()[:255] or None)
    if "bio" in d:
        sets.append("bio = %s"); vals.append(str(d["bio"] or "").strip()[:500] or None)
    if "role_personnalise" in d:
        sets.append("role_personnalise = %s"); vals.append(str(d["role_personnalise"] or "").strip()[:120] or None)
    if "est_verifie" in d:
        sets.append("est_verifie = %s"); vals.append(bool(d["est_verifie"]))
    if d.get("mot_de_passe"):
        mdp = str(d["mot_de_passe"])
        if len(mdp) < 6:
            raise Abort("Mot de passe : 6 caractères minimum")
        sets.append("mot_de_passe_hash = %s"); vals.append(generate_password_hash(mdp))
    if not sets:
        raise Abort("Rien à modifier")
    try:
        with tx() as cur:
            require_privilegie(cur)
            cur.execute(
                f"""UPDATE users SET {', '.join(sets)} WHERE id = %s
                    RETURNING id, role, nom, telephone, type_metier, specialite, zone_intervention,
                              est_verifie, role_personnalise, est_privilegie""",
                vals + [uid])
            r = cur.fetchone()
            if not r:
                raise Abort("Utilisateur introuvable", 404)
            return ok(r)
    except errors.UniqueViolation:
        raise Abort("Ce numéro est déjà utilisé par un autre compte", 409)


@app.delete("/api/admin/users/<int:uid>")
@auth_required()
def admin_delete_user(uid):
    with tx() as cur:
        require_privilegie(cur)
        if uid == g.user_id:
            raise Abort("Tu ne peux pas supprimer ton propre compte privilégié", 400)
        cur.execute("SELECT est_privilegie FROM users WHERE id = %s", (uid,))
        u = cur.fetchone()
        if not u:
            raise Abort("Utilisateur introuvable", 404)
        if u["est_privilegie"]:
            raise Abort("Impossible de supprimer un compte privilégié", 403)
        cur.execute("DELETE FROM users WHERE id = %s", (uid,))
        return ok()


@app.put("/api/admin/users/<int:uid>/verifier")
@auth_required()
def admin_verifier_user(uid):
    d = request.get_json(silent=True) or {}
    with tx() as cur:
        require_privilegie(cur)
        cur.execute("UPDATE users SET est_verifie = %s WHERE id = %s RETURNING id, est_verifie",
                    (bool(d.get("est_verifie", True)), uid))
        r = cur.fetchone()
        if not r:
            raise Abort("Utilisateur introuvable", 404)
        return ok(r)


@app.put("/api/admin/certifications/<int:cid>/verifier")
@auth_required()
def admin_verifier_certif(cid):
    d = request.get_json(silent=True) or {}
    with tx() as cur:
        require_privilegie(cur)
        cur.execute("UPDATE certifications SET est_verifie = %s WHERE id = %s RETURNING id, est_verifie",
                    (bool(d.get("est_verifie", True)), cid))
        r = cur.fetchone()
        if not r:
            raise Abort("Certification introuvable", 404)
        return ok(r)


@app.delete("/api/admin/certifications/<int:cid>")
@auth_required()
def admin_delete_certif(cid):
    with tx() as cur:
        require_privilegie(cur)
        cur.execute("DELETE FROM certifications WHERE id = %s RETURNING id", (cid,))
        if not cur.fetchone():
            raise Abort("Certification introuvable", 404)
        return ok()


@app.put("/api/admin/chantiers/<int:cid>")
@auth_required()
def admin_update_chantier(cid):
    d = request.get_json(silent=True) or {}
    sets, vals = [], []
    if "statut" in d:
        if d["statut"] not in ("en_preparation", "en_cours", "cloture"):
            raise Abort("Statut invalide")
        sets.append("statut = %s"); vals.append(d["statut"])
    if "est_public" in d:
        sets.append("est_public = %s"); vals.append(bool(d["est_public"]))
    if not sets:
        raise Abort("Rien à modifier")
    with tx() as cur:
        require_privilegie(cur)
        cur.execute(f"UPDATE chantiers SET {', '.join(sets)} WHERE id = %s RETURNING id, statut, est_public",
                    vals + [cid])
        r = cur.fetchone()
        if not r:
            raise Abort("Chantier introuvable", 404)
        return ok(r)


@app.delete("/api/admin/chantiers/<int:cid>")
@auth_required()
def admin_delete_chantier(cid):
    with tx() as cur:
        require_privilegie(cur)
        cur.execute("DELETE FROM chantiers WHERE id = %s RETURNING id", (cid,))
        if not cur.fetchone():
            raise Abort("Chantier introuvable", 404)
        return ok()


@app.put("/api/admin/portfolio/<int:pid>")
@auth_required()
def admin_update_portfolio(pid):
    d = request.get_json(silent=True) or {}
    sets, vals = [], []
    for k in ("est_public", "partage_veille", "verrouille"):
        if k in d:
            sets.append(f"{k} = %s"); vals.append(bool(d[k]))
    if not sets:
        raise Abort("Rien à modifier")
    with tx() as cur:
        require_privilegie(cur)
        cur.execute(f"UPDATE portfolio SET {', '.join(sets)} WHERE id = %s RETURNING id, est_public, partage_veille, verrouille",
                    vals + [pid])
        r = cur.fetchone()
        if not r:
            raise Abort("Réalisation introuvable", 404)
        return ok(r)


@app.delete("/api/admin/demandes/<int:did>")
@auth_required()
def admin_delete_demande(did):
    with tx() as cur:
        require_privilegie(cur)
        cur.execute("DELETE FROM demandes_clients WHERE id = %s RETURNING id", (did,))
        if not cur.fetchone():
            raise Abort("Demande introuvable", 404)
        return ok()


@app.put("/api/admin/fournisseurs/<int:fid>")
@auth_required()
def admin_update_fournisseur(fid):
    d = request.get_json(silent=True) or {}
    with tx() as cur:
        require_privilegie(cur)
        if d.get("prolonger_jours"):
            jours = max(1, min(365, int(d["prolonger_jours"])))
            cur.execute(
                """UPDATE fournisseurs
                   SET date_expiration_acces = GREATEST(COALESCE(date_expiration_acces, now()), now()) + (%s || ' days')::interval
                   WHERE id = %s RETURNING id, est_agree, date_expiration_acces""",
                (str(jours), fid))
        elif "est_agree" in d:
            cur.execute("UPDATE fournisseurs SET est_agree = %s WHERE id = %s RETURNING id, est_agree, date_expiration_acces",
                        (bool(d["est_agree"]), fid))
        else:
            raise Abort("Rien à modifier")
        r = cur.fetchone()
        if not r:
            raise Abort("Fournisseur introuvable", 404)
        return ok(r)


@app.post("/api/admin/backup")
@auth_required()
def admin_backup():
    with tx() as cur:
        require_privilegie(cur)
    if not DATABASE_URL.endswith("/artipro_v3"):
        raise Abort("Sauvegarde disponible uniquement sur l'environnement de production", 400)
    script = "/usr/local/bin/artipro-backup.sh"
    if not os.path.isfile(script):
        raise Abort("Script de sauvegarde introuvable", 500)
    res = subprocess.run([script], capture_output=True, text=True, timeout=60)
    if res.returncode != 0:
        raise Abort("Échec de la sauvegarde", 500)
    return ok({"message": res.stdout.strip(), "backups": lister_backups()}, 201)


if __name__ == "__main__":
    if len(sys.argv) == 4 and sys.argv[1] == "setpw":
        with tx() as cur:
            cur.execute("UPDATE users SET mot_de_passe_hash = %s WHERE id = %s RETURNING nom, telephone, role",
                        (generate_password_hash(sys.argv[3]), int(sys.argv[2])))
            print(cur.fetchone())
    else:
        app.run(host=os.environ.get("HOST", "127.0.0.1"), port=int(os.environ.get("PORT", "5000")), debug=False)
