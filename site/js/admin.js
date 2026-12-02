const app = document.getElementById('app');
let me = null, tab = 'commandes';
const STAT = { en_attente: 'En attente', validee: 'Validée', retiree: 'Retirée', annulee: 'Annulée' };

async function start() {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) return loginView();
  const { data: p } = await sb.from('profiles').select('*').eq('id', session.user.id).maybeSingle();
  if (!p || !p.actif) { app.replaceChildren(h('p', { class: 'err' }, 'Compte non autorisé ou désactivé. Contactez un professeur.')); document.getElementById('out').hidden = false; return; }
  me = p; document.getElementById('who').textContent = `${p.prenom} ${p.nom} (${p.role})`; document.getElementById('out').hidden = false;
  show();
}
document.getElementById('out').onclick = async () => { await sb.auth.signOut(); location.reload(); };

function loginView() {
  const msg = h('p', { class: 'err' });
  const f = h('form', { class: 'panel', style: 'max-width:380px;margin:auto', onsubmit: async (e) => {
    e.preventDefault(); const d = Object.fromEntries(new FormData(f));
    const { error } = await sb.auth.signInWithPassword({ email: d.email, password: d.password });
    if (error) msg.textContent = 'Identifiants incorrects'; else start(); } },
    h('h2', {}, 'Connexion'), h('label', {}, 'E-mail', h('input', { name: 'email', type: 'email', required: true, autocomplete: 'username' })),
    h('label', {}, 'Mot de passe', h('input', { name: 'password', type: 'password', required: true, autocomplete: 'current-password' })), msg, h('button', { class: 'pri' }, 'Se connecter'));
  app.replaceChildren(f);
}

function show() {
  const tabs = [['commandes', 'Commandes'], ['stock', 'Stock'], ['creneaux', 'Retraits'], ['clients', 'Clients'], ['suivi', 'Suivi élèves']];
  if (me.role === 'prof') tabs.push(['comptes', 'Comptes']);
  const body = h('div');
  app.replaceChildren(h('div', { class: 'tabs' }, tabs.map(([k, l]) => h('button', { class: tab === k ? 'on' : '', onclick: () => { tab = k; show(); } }, l))), body);
  ({ commandes, stock, creneaux: creneauxView, clients, suivi, comptes })[tab](body).catch((e) => body.replaceChildren(h('p', { class: 'err' }, e.message)));
}
const must = (r) => { if (r.error) throw new Error(r.error.message); return r.data; };

// ---------- COMMANDES ----------
async function commandes(box) {
  const rows = must(await sb.from('commandes').select('id,statut,total,created_at,clients(prenom,nom,email,tel),creneaux(date,libelle,canaux(nom)),commande_lignes(quantite,produits(nom,variete))').order('created_at', { ascending: false }).limit(300));
  const filt = h('select', {}, h('option', { value: '' }, 'Tous statuts'), Object.entries(STAT).map(([k, v]) => h('option', { value: k }, v)));
  const out = h('div', { class: 'scroll' }); const info = h('p', { class: 'mut' });
  const draw = () => {
    const l = rows.filter((r) => !filt.value || r.statut === filt.value);
    out.replaceChildren(h('table', {}, h('tr', {}, ['Reçue', 'Client', 'Retrait', 'Contenu', 'Total', 'Statut', 'Actions'].map((x) => h('th', {}, x))),
      l.map((r) => h('tr', {}, h('td', {}, new Date(r.created_at).toLocaleString('fr-FR')),
        h('td', {}, `${r.clients.prenom} ${r.clients.nom}`, h('br'), h('span', { class: 'mut' }, `${r.clients.email} ${r.clients.tel || ''}`)),
        h('td', {}, `${r.creneaux.canaux.nom}${r.creneaux.libelle ? ' – ' + r.creneaux.libelle : ''} ${r.creneaux.date}`),
        h('td', {}, r.commande_lignes.map((x) => `${x.quantite}× ${x.produits.nom} ${x.produits.variete || ''}`).join(', ')),
        h('td', {}, eur(r.total)), h('td', {}, STAT[r.statut]),
        h('td', {}, r.statut === 'en_attente' && h('button', { class: 'pri', onclick: () => act(r, 'validee') }, 'Valider + e-mail'),
          r.statut === 'validee' && h('button', { onclick: () => act(r, 'retiree') }, 'Retirée'),
          ['en_attente', 'validee'].includes(r.statut) && h('button', { class: 'bad', onclick: () => confirm('Annuler et remettre en stock ?') && act(r, 'annulee') }, 'Annuler'))))));
  };
  async function act(r, s) {
    info.textContent = '…'; const e1 = (await sb.rpc('changer_statut', { p_commande: r.id, p_statut: s })).error;
    if (e1) { info.textContent = e1.message; info.className = 'err'; return; }
    if (s === 'validee') { const { error } = await sb.functions.invoke('send-confirmation', { body: { commande_id: r.id } }); if (error) { alert('Commande validée, mais e-mail non envoyé : ' + error.message); } }
    show();
  }
  filt.onchange = draw; draw();
  box.replaceChildren(h('div', { class: 'bar' }, filt, h('button', { onclick: () => download('commandes.csv', toCSV(rows.map((r) => ({ date: r.created_at, client: `${r.clients.prenom} ${r.clients.nom}`, email: r.clients.email, canal: r.creneaux.canaux.nom + (r.creneaux.libelle ? ' – ' + r.creneaux.libelle : ''), retrait: r.creneaux.date, total: r.total, statut: r.statut })))) }, 'Exporter CSV')), info, out);
}

// ---------- STOCK ----------
async function stock(box) {
  const rows = must(await sb.from('produits').select('*').order('categorie').order('nom'));
  const mv = must(await sb.from('mouvements_stock').select('created_at,delta,motif,produits(nom),profiles(prenom,nom)').order('created_at', { ascending: false }).limit(40));
  const f = h('form', { class: 'panel', onsubmit: async (e) => { e.preventDefault(); const d = Object.fromEntries(new FormData(f));
    const { data, error } = await sb.from('produits').insert({ nom: d.nom, categorie: d.categorie, variete: d.variete || null, prix: +d.prix, description: d.description || null, image_url: d.image_url || null }).select().single();
    if (error) return alert(error.message); if (+d.stock > 0) must(await sb.rpc('ajuster_stock', { p_produit: data.id, p_delta: +d.stock, p_motif: 'stock initial' })); show(); } },
    h('h3', {}, 'Nouveau produit'), h('div', { class: 'cols' },
      h('label', {}, 'Nom', h('input', { name: 'nom', required: true })), h('label', {}, 'Catégorie', h('select', { name: 'categorie' }, ['maraîcher', 'fleurs comestibles', 'ornementales', 'aromatiques'].map((c) => h('option', {}, c)))),
      h('label', {}, 'Variété', h('input', { name: 'variete' })), h('label', {}, 'Prix TTC €', h('input', { name: 'prix', type: 'number', step: '0.01', min: 0, required: true })),
      h('label', {}, 'Stock initial', h('input', { name: 'stock', type: 'number', min: 0, value: 0 })), h('label', {}, 'Photo (URL)', h('input', { name: 'image_url', type: 'url' })),
      h('label', {}, 'Description', h('input', { name: 'description' }))), h('button', { class: 'pri' }, 'Ajouter'));
  const imp = h('input', { type: 'file', accept: '.xlsx,.csv', hidden: true, onchange: async (e) => {
    const file = e.target.files[0]; if (!file) return;
    let list; try { list = /\.xlsx$/i.test(file.name) ? await readXlsxRows(await file.arrayBuffer()) : parseCSV(await file.text()); } catch (x) { return alert('Fichier illisible : ' + x.message); }
    let n = 0;
    for (const r of list) { if (!r.nom) continue;
      const cat = CATEGORIES.includes((r.categorie || '').toLowerCase()) ? r.categorie.toLowerCase() : null;
      if (!cat) { alert(`Ligne "${r.nom}" ignorée : catégorie invalide (${r.categorie || 'vide'}).`); continue; }
      const prix = parseFloat(String(r.prix || '0').replace(',', '.'));
      const ins = await sb.from('produits').insert({ nom: r.nom, categorie: cat, variete: r.variete || null, description: r.description || null, prix: isNaN(prix) ? 0 : prix }).select().single();
      if (ins.error) { alert(`Ligne "${r.nom}" : ${ins.error.message}`); continue; }
      const st = parseInt(r.stock || '0'); if (st > 0) await sb.rpc('ajuster_stock', { p_produit: ins.data.id, p_delta: st, p_motif: 'import fichier' }); n++; }
    alert(n + ' produit(s) importé(s)'); show(); } });
  const modele = async () => { const buf = await buildTemplate(C.CODE_MODELE || 'plants'); download('modele_produits.xlsx', buf, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'); };
  const adj = async (p, sign) => { const q = parseInt(prompt(`${sign > 0 ? 'Ajouter' : 'Retirer'} combien de ${p.nom} ?`) || '0'); if (!q) return;
    const m = prompt('Motif (production, perte, vente directe…)', sign > 0 ? 'production' : 'perte'); const { error } = await sb.rpc('ajuster_stock', { p_produit: p.id, p_delta: sign * q, p_motif: m }); if (error) alert(error.message); else show(); };
  box.replaceChildren(f, h('div', { class: 'bar' }, h('button', { onclick: modele }, 'Télécharger le modèle Excel'), h('button', { onclick: () => imp.click() }, 'Importer (Excel ou CSV)'), imp,
    h('button', { onclick: () => download('stock.csv', toCSV(rows.map((p) => ({ nom: p.nom, categorie: p.categorie, variete: p.variete, prix: p.prix, stock: p.stock, actif: p.actif })))) }, 'Exporter CSV')),
    h('div', { class: 'scroll' }, h('table', {}, h('tr', {}, ['Produit', 'Catégorie', 'Prix', 'Stock dispo', 'Actif', ''].map((x) => h('th', {}, x))),
      rows.map((p) => h('tr', {}, h('td', {}, p.nom + (p.variete ? ' — ' + p.variete : '')), h('td', {}, p.categorie),
        h('td', {}, h('input', { type: 'number', step: '0.01', value: p.prix, style: 'width:90px', onchange: async (e) => { const { error } = await sb.from('produits').update({ prix: +e.target.value }).eq('id', p.id); if (error) alert(error.message); } })),
        h('td', { class: p.stock <= 5 ? 'low' : '' }, p.stock), h('td', {}, h('input', { type: 'checkbox', checked: p.actif, onchange: async (e) => { await sb.from('produits').update({ actif: e.target.checked }).eq('id', p.id); } })),
        h('td', {}, h('button', { onclick: () => adj(p, 1) }, '+ Entrée'), h('button', { onclick: () => adj(p, -1) }, '− Sortie')))))),
    h('h3', {}, 'Derniers mouvements'), h('div', { class: 'scroll' }, h('table', {}, h('tr', {}, ['Date', 'Produit', 'Δ', 'Motif', 'Par'].map((x) => h('th', {}, x))),
      mv.map((m) => h('tr', {}, h('td', {}, new Date(m.created_at).toLocaleString('fr-FR')), h('td', {}, m.produits?.nom), h('td', {}, m.delta), h('td', {}, m.motif), h('td', {}, m.profiles ? `${m.profiles.prenom} ${m.profiles.nom}` : 'client (web)'))))));
}

// ---------- RETRAITS (canal + date) ----------
async function creneauxView(box) {
  const canaux = must(await sb.from('canaux').select('*').order('nom'));
  const rows = must(await sb.from('creneaux').select('id,date,libelle,capacite,actif,canaux(nom)').order('date', { ascending: false }).limit(100));
  const f = h('form', { class: 'panel', onsubmit: async (e) => { e.preventDefault(); const d = Object.fromEntries(new FormData(f));
    const { error } = await sb.from('creneaux').insert({ canal_id: d.canal, date: d.date, libelle: d.libelle?.trim() || null, capacite: d.capacite ? +d.capacite : null }); if (error) alert(error.message); else show(); } },
    h('h3', {}, 'Nouveau retrait'), h('div', { class: 'cols' }, h('label', {}, 'Canal', h('select', { name: 'canal' }, canaux.map((c) => h('option', { value: c.id }, c.nom)))),
      h('label', {}, 'Date', h('input', { name: 'date', type: 'date', required: true })), h('label', {}, 'Nom (facultatif, ex. CSE Dupont)', h('input', { name: 'libelle', maxlength: 60 })), h('label', {}, 'Nb max de commandes (vide = illimité)', h('input', { name: 'capacite', type: 'number', min: 1 }))), h('button', { class: 'pri' }, 'Ajouter'));
  box.replaceChildren(f, h('div', { class: 'scroll' }, h('table', {}, h('tr', {}, ['Date', 'Canal', 'Nom', 'Max', 'Visible', ''].map((x) => h('th', {}, x))),
    rows.map((r) => h('tr', {}, h('td', {}, r.date), h('td', {}, r.canaux.nom), h('td', {}, r.libelle || ''), h('td', {}, r.capacite ?? '∞'),
      h('td', {}, h('input', { type: 'checkbox', checked: r.actif, onchange: async (e) => { await sb.from('creneaux').update({ actif: e.target.checked }).eq('id', r.id); } })),
      h('td', {}, me.role === 'prof' && h('button', { class: 'bad', onclick: async () => { if (!confirm('Supprimer ?')) return; const { error } = await sb.from('creneaux').delete().eq('id', r.id); if (error) alert('Impossible (des commandes existent ?) : ' + error.message); else show(); } }, 'Suppr.')))))));
}

// ---------- CLIENTS (profs + élèves) ----------
async function clients(box) {
  const rows = must(await sb.from('clients').select('*').order('created_at', { ascending: false }));
  const q = h('input', { type: 'search', placeholder: 'Rechercher…' }); const out = h('div', { class: 'scroll' });
  const draw = () => { const s = q.value.toLowerCase(); out.replaceChildren(h('table', {}, h('tr', {}, ['Nom', 'E-mail', 'Tél', 'Âge', 'CSP', me.role === 'prof' ? '' : null].filter((x) => x !== null).map((x) => h('th', {}, x))),
    rows.filter((c) => Object.values(c).join(' ').toLowerCase().includes(s)).map((c) => h('tr', {}, h('td', {}, `${c.prenom} ${c.nom}`), h('td', {}, c.email), h('td', {}, c.tel || ''), h('td', {}, c.age ?? ''), h('td', {}, c.csp || ''),
      me.role === 'prof' && h('td', {}, h('button', { class: 'bad', onclick: async () => { if (!confirm('Supprimer cette fiche (RGPD) ?')) return; const { error } = await sb.from('clients').delete().eq('id', c.id); if (error) alert('Impossible : le client a des commandes (annulez-les/anonymisez).'); else show(); } }, 'Suppr.')))))); };
  q.oninput = draw; draw();
  box.replaceChildren(h('div', { class: 'bar' }, q, h('button', { onclick: () => download('clients.csv', toCSV(rows.map(({ id, consentement, ...r }) => r))) }, 'Exporter CSV')), out);
}

// ---------- SUIVI ÉLÈVES ----------
async function suivi(box) {
  const rows = must(await sb.from('vue_suivi_eleves').select('*').order('nom'));
  box.replaceChildren(h('div', { class: 'scroll' }, h('table', {}, h('tr', {}, ['Nom', 'Actif', 'Commandes validées', 'CA validé', 'Mouvements de stock'].map((x) => h('th', {}, x))),
    rows.map((r) => h('tr', {}, h('td', {}, `${r.prenom} ${r.nom}`), h('td', {}, r.actif ? 'oui' : 'non'), h('td', {}, r.commandes_validees), h('td', {}, eur(r.ca_valide)), h('td', {}, r.mouvements_stock))))));
}

// ---------- COMPTES (profs) ----------
async function comptes(box) {
  const rows = must(await sb.from('profiles').select('*').order('role').order('nom'));
  const ta = h('textarea', { rows: 6, style: 'width:100%', placeholder: 'Un élève par ligne :\nprénom;nom;email\nLéa;Martin;lea.martin@exemple.fr' });
  const role = h('select', {}, h('option', { value: 'eleve' }, 'Élèves'), h('option', { value: 'prof' }, 'Professeurs'));
  const res = h('div');
  const go = async () => {
    const users = ta.value.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => { const [prenom, nom, email] = l.split(/[;,\t]/).map((x) => x.trim()); return { prenom, nom, email, role: role.value }; });
    if (!users.length) return; res.textContent = 'Création…';
    const { data, error } = await sb.functions.invoke('create-user', { body: { users } });
    if (error) { res.replaceChildren(h('p', { class: 'err' }, error.message)); return; }
    const l = data.results;
    res.replaceChildren(h('p', { class: 'ok' }, 'À imprimer / copier maintenant : les mots de passe ne seront plus affichés.'),
      h('table', {}, h('tr', {}, ['Nom', 'E-mail', 'Mot de passe / erreur'].map((x) => h('th', {}, x))), l.map((r) => h('tr', {}, h('td', {}, `${r.prenom || ''} ${r.nom || ''}`), h('td', {}, r.email), h('td', { class: r.error ? 'err' : '' }, r.error || r.password)))),
      h('button', { onclick: () => download('comptes.csv', toCSV(l.map((r) => ({ prenom: r.prenom, nom: r.nom, email: r.email, mot_de_passe: r.password || '', erreur: r.error || '' })))) }, 'Télécharger CSV'));
  };
  box.replaceChildren(h('div', { class: 'panel' }, h('h3', {}, 'Créer des comptes en lot'), h('div', { class: 'bar' }, role), ta, h('div', { class: 'bar' }, h('button', { class: 'pri', onclick: go }, 'Créer les comptes')), res),
    h('div', { class: 'panel' }, h('h3', {}, 'Fin d’année'), h('button', { class: 'bad', onclick: async () => { if (!confirm('Désactiver TOUS les comptes élèves ? (historique conservé)')) return; const { data, error } = await sb.rpc('archiver_eleves'); alert(error ? error.message : data + ' compte(s) désactivé(s)'); show(); } }, 'Désactiver tous les élèves')),
    h('div', { class: 'scroll' }, h('table', {}, h('tr', {}, ['Nom', 'Rôle', 'Actif'].map((x) => h('th', {}, x))),
      rows.map((r) => h('tr', {}, h('td', {}, `${r.prenom} ${r.nom}`), h('td', {}, r.role), h('td', {}, h('input', { type: 'checkbox', checked: r.actif, disabled: r.id === me.id, onchange: async (e) => { const { error } = await sb.from('profiles').update({ actif: e.target.checked }).eq('id', r.id); if (error) alert(error.message); } })))))));
}
start();
