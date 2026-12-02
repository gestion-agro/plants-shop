# Boutique de plants + gestion de stock (GitHub Pages + Supabase)

- `site/` : le site (HTML/JS pur, pas de build). `index.html` = boutique, `admin.html` = espace lycée.
- `supabase/schema.sql` : tables, droits (RLS), fonctions (commande, stock, statuts).
- `supabase/functions/` : `create-user` (profs créent les comptes), `send-confirmation` (e-mail client).

## 1. Supabase (gratuit)
1. supabase.com > New project (région Europe). Notez l'URL et la clé `anon` (Settings > API).
2. SQL Editor : collez et exécutez `supabase/schema.sql`.
3. Authentication > Providers > Email : **désactiver "Allow new users to sign up"** (les comptes ne sont créés que par les profs).
4. Authentication > Users > Add user : créez VOTRE compte prof (e-mail + mot de passe, "Auto confirm"). Copiez son UUID, puis dans le SQL Editor :
   `insert into profiles(id,prenom,nom,role) values ('UUID','Prénom','Nom','prof');`
   (Les autres profs et les élèves se créent ensuite depuis l'onglet **Comptes**.)

## 2. Fonctions e-mail / comptes
```bash
npm i -g supabase            # ou: npx supabase ...
supabase login
supabase link --project-ref VOTRE_REF
supabase functions deploy create-user
supabase functions deploy send-confirmation
supabase secrets set RESEND_API_KEY=re_xxx MAIL_FROM="Plants du lycée <onboarding@resend.dev>"
```
E-mails : compte gratuit sur resend.com. Sans domaine vérifié, Resend n'envoie qu'à votre propre adresse (test) ; pour écrire aux clients, vérifiez un domaine ou utilisez l'adresse d'un service d'envoi du lycée.

## 3. En local (VS Code + terminal)
1. Éditez `site/js/config.js` (URL + clé anon).
2. `npx serve site` puis ouvrez http://localhost:3000 (admin : /admin.html).
3. Ajoutez canaux/retraits (onglet Retraits) et produits (onglet Stock, ou import CSV `nom;categorie;variete;prix;stock`).

## 4. Publier sur GitHub
```bash
git init && git add . && git commit -m "Premier jet"
git branch -M main
git remote add origin https://github.com/VOTRE_COMPTE/plants-shop.git
git push -u origin main
```
Repo > Settings > Pages > Source : **GitHub Actions**. Le site sera sur `https://VOTRE_COMPTE.github.io/plants-shop/`.

## Règles métier
- Une commande **bloque le stock immédiatement** (statut "en attente"). Annulation = stock remis.
- Validation par un élève/prof => e-mail de confirmation au client.
- Le stock ne se modifie que via les boutons Entrée/Sortie (chaque mouvement est tracé avec l'auteur).
- Fiches clients visibles par élèves ET profs ; suppression réservée aux profs (RGPD).
- Fin d'année : onglet Comptes > "Désactiver tous les élèves" (l'historique est conservé).

## À savoir / limites
- Aucun paiement en ligne : paiement au retrait.
- La clé `anon` est publique par conception ; la sécurité repose sur les règles RLS de `schema.sql`.
- Âge/CSP = données personnelles : mentionnez le lycée comme responsable de traitement et ajoutez une page "mentions légales / données" avant l'ouverture au public.
- Un spam de fausses commandes peut bloquer le stock : surveillez l'onglet Commandes (envisagez plus tard un captcha, ex. Cloudflare Turnstile).
