import os
import sys

# FORCE l'utilisation de la base de test isolée, JAMAIS artipro_v3
TEST_DB_URL = os.environ.get(
    "TEST_DATABASE_URL",
    "postgresql://artipro:artipro_local_db_2026@127.0.0.1/artipro_test",
)
if not TEST_DB_URL.endswith("/artipro_test"):
    raise RuntimeError(f"Refus d'exécuter les tests sur une base non isolée : {TEST_DB_URL}")

os.environ["DATABASE_URL"] = TEST_DB_URL
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import app as artipro_app  # noqa: E402

if not artipro_app.DATABASE_URL.endswith("/artipro_test"):
    raise RuntimeError(f"Sécurité : app.DATABASE_URL pointe vers {artipro_app.DATABASE_URL}")


def reset_test_db():
    with artipro_app.tx() as cur:
        cur.execute("""
            TRUNCATE TABLE
              portfolio_votes_publics, portfolio_votes, chantier_votes, chantier_signalements,
              chantier_membres, taches_chantier, equipes_chantier, factures, devis, avis_clients,
              certifications, portfolio, chantiers, demandes_clients, actualites,
              commandes_fournisseurs, produits, fournisseurs, users
            RESTART IDENTITY CASCADE
        """)


def run():
    reset_test_db()
    client = artipro_app.app.test_client()

    r = client.post("/api/auth/register", json={
        "role": "artisan",
        "nom": "Chef Test Isolé",
        "telephone": "22991000099",
        "mot_de_passe": "secret123",
        "type_metier": "technicien_general",
    })
    assert r.status_code == 201, r.get_json()
    tok = r.get_json()["data"]["token"]
    hdr = {"Authorization": f"Bearer {tok}"}

    r = client.post("/api/chantiers", json={
        "titre": "Chantier Test Isolé",
        "type_metier": "informatique_reseaux",
        "equipes": [{"nom": "Équipe Réseau", "taches": ["Baie de brassage", "Tests RJ45"]}],
    }, headers=hdr)
    assert r.status_code == 201, r.get_json()
    cid = r.get_json()["data"]["id"]

    r = client.get(f"/api/chantiers/{cid}", headers=hdr)
    assert r.status_code == 200
    tid = r.get_json()["data"]["equipes"][0]["taches"][0]["id"]

    p1 = "/uploads/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.jpg"
    p2 = "/uploads/bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb.jpg"
    r = client.put(f"/api/taches/{tid}/toggle", json={
        "est_coche": True, "note_terrain": "OK", "photos": [p1, p2],
    }, headers=hdr)
    assert r.status_code == 200 and r.get_json()["data"]["photos"] == [p1, p2], r.get_json()

    # Normal user must be forbidden from admin/privilege endpoints
    r = client.get("/api/admin/apercu", headers=hdr)
    assert r.status_code == 403, r.get_json()

    # Grant privilege + custom role on test DB only and verify
    with artipro_app.tx() as cur:
        cur.execute("""
            UPDATE users
            SET est_privilegie = TRUE,
                role_personnalise = 'Technicien & Informaticien généraliste'
            WHERE telephone = '22991000099'
        """)
    r = client.get("/api/me", headers=hdr)
    assert r.status_code == 200 and r.get_json()["data"]["role_personnalise"] == "Technicien & Informaticien généraliste"
    r = client.get("/api/admin/apercu", headers=hdr)
    assert r.status_code == 200 and r.get_json()["data"]["stats"]["users"] == 1

    # Admin dashboard CRUD: create user, edit user + reset password, delete user
    r = client.post("/api/admin/users", json={
        "role": "technicien",
        "nom": "Tech Créé Admin",
        "telephone": "22991000088",
        "mot_de_passe": "pass1234",
        "type_metier": "informatique_reseaux",
        "est_verifie": True,
    }, headers=hdr)
    assert r.status_code == 201, r.get_json()
    new_uid = r.get_json()["data"]["id"]

    r = client.put(f"/api/admin/users/{new_uid}", json={
        "nom": "Tech Modifié",
        "mot_de_passe": "newpass123",
        "role_personnalise": "Support N2",
    }, headers=hdr)
    assert r.status_code == 200 and r.get_json()["data"]["nom"] == "Tech Modifié", r.get_json()

    r_login = client.post("/api/auth/login", json={
        "telephone": "22991000088", "mot_de_passe": "newpass123"
    })
    assert r_login.status_code == 200, r_login.get_json()

    r = client.delete(f"/api/admin/users/{new_uid}", headers=hdr)
    assert r.status_code == 200, r.get_json()

    # Public publication share endpoint: returns ONLY shared post + full author info (tel, verif, localisation, certifs, realisations)
    r_pub1 = client.post("/api/actualites", json={
        "titre": "Publication Partagée WhatsApp",
        "contenu": "Intervention réseau terminée sur site",
        "type": "avancement",
    }, headers=hdr)
    assert r_pub1.status_code == 201, r_pub1.get_json()
    pub1_id = r_pub1.get_json()["data"]["id"]

    r_pub2 = client.post("/api/actualites", json={
        "titre": "Autre Publication Privée Fil",
        "contenu": "Ne doit pas apparaître sur le lien de pub1",
        "type": "info",
    }, headers=hdr)
    assert r_pub2.status_code == 201

    client.post("/api/certifications", json={"titre": "Licence Réseaux Cisco"}, headers=hdr)

    r_ext = client.get(f"/api/public/publications/{pub1_id}")
    assert r_ext.status_code == 200, r_ext.get_json()
    ext = r_ext.get_json()["data"]
    assert ext["publication"]["id"] == pub1_id
    assert ext["publication"]["titre"] == "Publication Partagée WhatsApp"
    assert ext["auteur"]["telephone"] == "22991000099"
    assert "est_verifie" in ext["auteur"]
    assert len(ext["auteur"]["certifications"]) == 1
    assert "actualites" not in ext and "actualites" not in ext["auteur"]

    # Régression : un responsable peut ajouter une étape à SA équipe, même si elle
    # n'est pas la première du chantier (le formulaire pré-sélectionnait la 1re).
    r_eq2 = client.post(f"/api/chantiers/{cid}/equipes", json={"nom": "Équipe Charpente Test"}, headers=hdr)
    assert r_eq2.status_code == 201, r_eq2.get_json()
    eq2_id = r_eq2.get_json()["data"]["id"]
    detail = client.get(f"/api/chantiers/{cid}", headers=hdr).get_json()["data"]
    eq1_id = detail["equipes"][0]["id"]
    assert eq1_id != eq2_id

    r_resp = client.post("/api/auth/register", json={
        "role": "technicien", "nom": "Responsable Test Isolé", "telephone": "22991000077",
        "mot_de_passe": "secret123", "type_metier": "maconnerie",
    })
    assert r_resp.status_code == 201, r_resp.get_json()
    r_inv = client.post(f"/api/chantiers/{cid}/inviter", json={
        "telephone": "22991000077", "equipe_id": eq2_id, "role_chantier": "responsable",
    }, headers=hdr)
    assert r_inv.status_code == 201, r_inv.get_json()
    assert r_inv.get_json()["data"]["role_chantier"] == "responsable", r_inv.get_json()
    r_login_resp = client.post("/api/auth/login", json={
        "telephone": "22991000077", "mot_de_passe": "secret123",
    })
    assert r_login_resp.status_code == 200, r_login_resp.get_json()
    resp_hdr = {"Authorization": f"Bearer {r_login_resp.get_json()['data']['token']}"}

    r_bad = client.post(f"/api/chantiers/{cid}/taches", json={
        "nom": "Étape sur la mauvaise équipe", "equipe_id": eq1_id,
    }, headers=resp_hdr)
    assert r_bad.status_code == 403 and "son équipe" in r_bad.get_json()["message"], r_bad.get_json()

    r_ok = client.post(f"/api/chantiers/{cid}/taches", json={
        "nom": "Étape sur sa propre équipe", "equipe_id": eq2_id,
    }, headers=resp_hdr)
    assert r_ok.status_code == 201 and r_ok.get_json()["data"]["equipe_id"] == eq2_id, r_ok.get_json()

    reset_test_db()
    print("TESTS SUR artipro_test PASSÉS (production artipro_v3 intacte) !")


if __name__ == "__main__":
    run()
