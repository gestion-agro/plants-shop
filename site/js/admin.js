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
  const tabs = [['commandes', 'Commandes'], ['caisse', 'Ventes caisse'], ['stock', 'Stock'], ['creneaux', 'Retraits'], ['clients', 'Clients'], ['suivi', 'Suivi élèves']];
  if (me.role === 'prof') tabs.push(['comptes', 'Comptes']);
  const body = h('div');
  app.replaceChildren(h('div', { class: 'tabs' }, tabs.map(([k, l]) => h('button', { class: tab === k ? 'on' : '', onclick: () => { tab = k; show(); } }, l))), body);
  ({ commandes, caisse: ventesCaisse, stock, creneaux: creneauxView, clients, suivi, comptes })[tab](body).catch((e) => body.replaceChildren(h('p', { class: 'err' }, e.message)));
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

// ---------- VENTES CAISSE ----------
const PAYL = { especes: 'Espèces', cb: 'Carte', cheque: 'Chèque' };
async function ventesCaisse(box) {
  const iso = (d) => d.toISOString().slice(0, 10), now = new Date();
  const du = h('input', { type: 'date', value: iso(new Date(now.getFullYear(), now.getMonth(), 1)) }), au = h('input', { type: 'date', value: iso(now) });
  const out = h('div');
  async function charge() {
    const a = new Date(du.value + 'T00:00:00'), b = new Date(au.value + 'T23:59:59');
    const rows = must(await sb.from('ventes_caisse').select('id,created_at,paiement,total,remise,annulee,canaux(nom),profiles(prenom,nom),ventes_caisse_lignes(quantite,prix_unitaire,produits(nom,variete))').gte('created_at', a.toISOString()).lte('created_at', b.toISOString()).order('created_at', { ascending: false }).limit(2000));
    const ok = rows.filter((r) => !r.annulee), sum = (f) => ok.filter(f).reduce((x, r) => x + Number(r.total), 0);
    const parCanal = {}; ok.forEach((r) => { const k = r.canaux?.nom || '(sans canal)'; parCanal[k] = (parCanal[k] || 0) + Number(r.total); });
    const parProd = {}; ok.forEach((r) => r.ventes_caisse_lignes.forEach((l) => { const k = l.produits.nom + (l.produits.variete ? ' — ' + l.produits.variete : ''); parProd[k] = parProd[k] || { q: 0, ca: 0 }; parProd[k].q += l.quantite; parProd[k].ca += l.quantite * l.prix_unitaire; }));
    out.replaceChildren(
      h('div', { class: 'panel' }, h('b', {}, `${ok.length} vente(s) — ${eur(sum(() => true))}`), h('p', { class: 'mut' }, Object.entries(PAYL).map(([k, v]) => `${v} ${eur(sum((r) => r.paiement === k))}`).join(' · ') + '  |  ' + Object.entries(parCanal).map(([k, v]) => `${k} ${eur(v)}`).join(' · '))),
      h('h3', {}, 'Par produit'), h('div', { class: 'scroll' }, h('table', {}, h('tr', {}, ['Produit', 'Quantité', 'CA'].map((x) => h('th', {}, x))), Object.entries(parProd).sort((x, y) => y[1].q - x[1].q).map(([k, v]) => h('tr', {}, h('td', {}, k), h('td', {}, v.q), h('td', {}, eur(v.ca)))))),
      h('h3', {}, 'Toutes les ventes'), h('div', { class: 'scroll' }, h('table', {}, h('tr', {}, ['Date', 'Par', 'Canal', 'Paiement', 'Remise', 'Total', ''].map((x) => h('th', {}, x))), rows.map((r) => h('tr', { style: r.annulee ? 'opacity:.5;text-decoration:line-through' : '' },
        h('td', {}, new Date(r.created_at).toLocaleString('fr-FR')), h('td', {}, r.profiles ? `${r.profiles.prenom} ${r.profiles.nom}` : ''), h('td', {}, r.canaux?.nom || ''), h('td', {}, PAYL[r.paiement]), h('td', {}, Number(r.remise) ? eur(r.remise) : ''), h('td', {}, eur(r.total)), h('td', {}, r.annulee ? 'annulée' : ''))))),
      h('button', { onclick: () => download('ventes_caisse.csv', toCSV(rows.map((r) => ({ date: r.created_at, eleve: r.profiles ? `${r.profiles.prenom} ${r.profiles.nom}` : '', canal: r.canaux?.nom || '', paiement: PAYL[r.paiement], remise: r.remise, total: r.total, annulee: r.annulee ? 'oui' : '' })))) }, 'Exporter CSV'));
  }
  du.onchange = au.onchange = charge;
  const sync = h('button', { onclick: async () => { sync.disabled = true; sync.textContent = 'Mise à jour…'; const { data, error } = await sb.functions.invoke('sync-sheet', { body: {} });
    sync.disabled = false; sync.textContent = 'Mettre à jour le Google Sheet';
    alert(error ? 'Échec : ' + (error.context ? await error.context.text().catch(() => error.message) : error.message) : 'Google Sheet mis à jour : ' + JSON.stringify(data.annees)); } }, 'Mettre à jour le Google Sheet');
  box.replaceChildren(h('div', { class: 'bar' }, h('label', {}, 'Du', du), h('label', {}, 'Au', au), sync), out); await charge();
}

// ---------- STOCK ----------
async function resizeImage(file, max = 900) {
  const bmp = await createImageBitmap(file); const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const cv = document.createElement('canvas'); cv.width = Math.round(bmp.width * k); cv.height = Math.round(bmp.height * k);
  cv.getContext('2d').drawImage(bmp, 0, 0, cv.width, cv.height);
  return new Promise((res) => cv.toBlob(res, 'image/jpeg', 0.82));
}
async function uploadPhoto(file) {
  if (!file.type.startsWith('image/')) throw new Error('Ce fichier n\'est pas une image');
  const blob = await resizeImage(file); const path = `${crypto.randomUUID()}.jpg`;
  const { error } = await sb.storage.from('photos').upload(path, blob, { contentType: 'image/jpeg' });
  if (error) throw new Error(error.message);
  return sb.storage.from('photos').getPublicUrl(path).data.publicUrl;
}
let showArchived = false;
function editProduit(p) {
  const dlg = h('dialog'); const msg = h('p', { class: 'err' });
  const F = (label, el) => h('label', {}, label, el);
  const nom = h('input', { value: p.nom, required: true }), variete = h('input', { value: p.variete || '' }),
    cat = h('select', {}, CATEGORIES.map((c) => h('option', { value: c, selected: c === p.categorie }, c))),
    prix = h('input', { type: 'number', step: '0.01', min: 0, value: p.prix }),
    desc = h('textarea', { rows: 5 }), url = h('input', { type: 'url', value: p.image_url || '', placeholder: 'https://…' }),
    file = h('input', { type: 'file', accept: 'image/*' }),
    toutes = h('input', { type: 'checkbox' });
  desc.value = p.description || '';
  const save = h('button', { class: 'pri', type: 'submit' }, 'Enregistrer');
  const f = h('form', { onsubmit: async (e) => { e.preventDefault(); save.disabled = true; msg.textContent = '';
    try { let image = url.value.trim() || null; if (file.files[0]) image = await uploadPhoto(file.files[0]);
      const { error } = await sb.from('produits').update({ nom: nom.value.trim(), variete: variete.value.trim() || null, categorie: cat.value, prix: +prix.value, description: desc.value.trim() || null, image_url: image }).eq('id', p.id);
      if (error) throw error;
      if (toutes.checked) { const r2 = await sb.from('produits').update({ image_url: image }).eq('nom', p.nom); if (r2.error) throw r2.error; }
      dlg.close(); dlg.remove(); show(); } catch (x) { msg.textContent = x.message; save.disabled = false; } } },
    h('h3', {}, 'Modifier le produit'), h('div', { class: 'cols' }, F('Espèce', nom), F('Variété', variete), F('Catégorie', cat), F('Prix TTC €', prix)),
    F('Description (Entrée = nouvelle ligne)', desc), F('Lien de la photo (URL) — vider pour retirer la photo', url), F('ou importer une nouvelle photo (remplace le lien)', file),
    h('label', { style: 'flex-direction:row;align-items:center;gap:6px' }, toutes, `Utiliser cette photo pour toutes les variétés de « ${p.nom} »`),
    p.image_url && h('img', { src: p.image_url, alt: '', style: 'max-height:90px;margin-top:6px;border-radius:8px' }), msg,
    h('div', { class: 'bar', style: 'margin-top:10px' }, save, h('button', { type: 'button', onclick: () => { dlg.close(); dlg.remove(); } }, 'Annuler')));
  dlg.append(f); document.body.append(dlg); dlg.showModal();
}
async function stock(box) {
  const all = must(await sb.from('produits').select('*').order('categorie').order('nom'));
  const rows = all.filter((p) => showArchived || p.actif);
  const mv = must(await sb.from('mouvements_stock').select('created_at,delta,motif,produits(nom,variete),profiles(prenom,nom)').order('created_at', { ascending: false }).limit(40));
  const lib = (p) => p.nom + (p.variete ? ' — ' + p.variete : '');
  const f = h('form', { class: 'panel', onsubmit: async (e) => { e.preventDefault(); const d = Object.fromEntries(new FormData(f)); const file = f.photo.files[0];
    let url = d.image_url || null; try { if (file) url = await uploadPhoto(file); } catch (x) { return alert('Photo : ' + x.message); }
    const { data, error } = await sb.from('produits').insert({ nom: d.nom, categorie: d.categorie, variete: d.variete || null, prix: +d.prix, description: d.description || null, image_url: url }).select().single();
    if (error) return alert(error.message); if (+d.stock > 0) must(await sb.rpc('ajuster_stock', { p_produit: data.id, p_delta: +d.stock, p_motif: 'stock initial' })); show(); } },
    h('h3', {}, 'Nouveau produit'), h('div', { class: 'cols' },
      h('label', {}, 'Espèce (ex. Tomate)', h('input', { name: 'nom', required: true })), h('label', {}, 'Variété (ex. Cœur de bœuf)', h('input', { name: 'variete' })),
      h('label', {}, 'Catégorie', h('select', { name: 'categorie' }, CATEGORIES.map((c) => h('option', {}, c)))),
      h('label', {}, 'Prix TTC €', h('input', { name: 'prix', type: 'number', step: '0.01', min: 0, required: true })),
      h('label', {}, 'Stock initial', h('input', { name: 'stock', type: 'number', min: 0, value: 0 })),
      h('label', {}, 'Photo (importer depuis l\'appareil)', h('input', { name: 'photo', type: 'file', accept: 'image/*' })),
      h('label', {}, 'ou lien de photo (URL)', h('input', { name: 'image_url', type: 'url' })),
      h('label', { style: 'grid-column:1/-1' }, 'Description (Entrée = nouvelle ligne)', h('textarea', { name: 'description', rows: 4 }))), h('button', { class: 'pri' }, 'Ajouter'));
  const imp = h('input', { type: 'file', accept: '.xlsx,.csv', hidden: true, onchange: async (e) => {
    const file = e.target.files[0]; if (!file) return;
    let list; try { list = /\.xlsx$/i.test(file.name) ? await readXlsxRows(await file.arrayBuffer()) : parseCSV(await file.text()); } catch (x) { return alert('Fichier illisible : ' + x.message); }
    let n = 0;
    for (const r of list) { const esp = r.espece || r.nom; if (!esp) continue;
      const cat = CATEGORIES.includes((r.categorie || '').toLowerCase()) ? r.categorie.toLowerCase() : null;
      if (!cat) { alert(`Ligne "${esp}" ignorée : catégorie invalide (${r.categorie || 'vide'}).`); continue; }
      const prix = parseFloat(String(r.prix || '0').replace(',', '.'));
      const ins = await sb.from('produits').insert({ nom: esp, categorie: cat, variete: r.variete || null, description: r.description || null, image_url: /^https?:\/\//i.test(r.photo || '') ? r.photo : null, prix: isNaN(prix) ? 0 : prix }).select().single();
      if (ins.error) { alert(`Ligne "${esp}" : ${ins.error.message}`); continue; }
      const st = parseInt(r.stock || '0'); if (st > 0) await sb.rpc('ajuster_stock', { p_produit: ins.data.id, p_delta: st, p_motif: 'import fichier' }); n++; }
    alert(n + ' produit(s) importé(s)'); show(); } });
  const modele = async () => { const buf = await buildTemplate(C.CODE_MODELE || 'plants'); download('modele_produits.xlsx', buf, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'); };
  const adj = async (p, sign) => { const q = parseInt(prompt(`${sign > 0 ? 'Ajouter' : 'Retirer'} combien de ${lib(p)} ?`) || '0'); if (!q) return;
    const m = prompt('Motif (production, perte, vente directe…)', sign > 0 ? 'production' : 'perte'); const { error } = await sb.rpc('ajuster_stock', { p_produit: p.id, p_delta: sign * q, p_motif: m }); if (error) alert(error.message); else show(); };
  const photoBtn = (p) => { const inp = h('input', { type: 'file', accept: 'image/*', hidden: true, onchange: async (e) => { const file = e.target.files[0]; if (!file) return;
    try { const url = await uploadPhoto(file); const { error } = await sb.from('produits').update({ image_url: url }).eq('id', p.id); if (error) throw error; show(); } catch (x) { alert('Photo : ' + x.message); } } });
    return h('span', {}, p.image_url && h('img', { src: p.image_url, alt: '', style: 'width:36px;height:36px;object-fit:cover;border-radius:6px;vertical-align:middle;margin-right:4px' }), h('button', { onclick: () => inp.click() }, p.image_url ? 'Changer' : 'Ajouter'), inp); };
  box.replaceChildren(f, h('div', { class: 'bar' }, h('button', { onclick: modele }, 'Télécharger le modèle Excel'), h('button', { onclick: () => imp.click() }, 'Importer (Excel ou CSV)'), imp,
    h('button', { onclick: () => download('stock.csv', toCSV(rows.map((p) => ({ espece: p.nom, variete: p.variete, categorie: p.categorie, prix: p.prix, stock: p.stock, actif: p.actif })))) }, 'Exporter CSV'),
    h('label', { style: 'flex-direction:row;align-items:center;gap:6px' }, h('input', { type: 'checkbox', checked: showArchived, onchange: (e) => { showArchived = e.target.checked; show(); } }), 'Afficher les produits masqués / archivés')),
    h('div', { class: 'scroll' }, h('table', {}, h('tr', {}, ['Espèce', 'Variété', 'Catégorie', 'Photo', 'Prix', 'Stock dispo', 'Visible', ''].map((x) => h('th', {}, x))),
      rows.map((p) => h('tr', {}, h('td', {}, p.nom), h('td', {}, p.variete || ''), h('td', {}, p.categorie), h('td', {}, photoBtn(p)),
        h('td', {}, h('input', { type: 'number', step: '0.01', value: p.prix, style: 'width:90px', onchange: async (e) => { const { error } = await sb.from('produits').update({ prix: +e.target.value }).eq('id', p.id); if (error) alert(error.message); } })),
        h('td', { class: p.stock <= 5 ? 'low' : '' }, p.stock), h('td', {}, h('input', { type: 'checkbox', checked: p.actif, onchange: async (e) => { await sb.from('produits').update({ actif: e.target.checked }).eq('id', p.id); } })),
        h('td', {}, h('button', { onclick: () => adj(p, 1) }, '+ Entrée'), h('button', { onclick: () => adj(p, -1) }, '− Sortie'), h('button', { onclick: () => editProduit(p) }, 'Modifier')))))),
    h('h3', {}, 'Derniers mouvements'), h('div', { class: 'scroll' }, h('table', {}, h('tr', {}, ['Date', 'Produit', 'Δ', 'Motif', 'Par'].map((x) => h('th', {}, x))),
      mv.map((m) => h('tr', {}, h('td', {}, new Date(m.created_at).toLocaleString('fr-FR')), h('td', {}, m.produits ? lib(m.produits) : ''), h('td', {}, m.delta), h('td', {}, m.motif), h('td', {}, m.profiles ? `${m.profiles.prenom} ${m.profiles.nom}` : 'client (web)'))))));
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
    h('div', { class: 'panel' }, h('h3', {}, 'Nouvelle année : vider le catalogue et le stock'), h('p', { class: 'mut' }, 'Supprime les produits jamais commandés. Ceux qui ont déjà été vendus sont masqués et leur stock mis à 0 (pour garder l\'historique des ventes). Refusé s\'il reste des commandes en attente ou validées.'),
      h('button', { class: 'bad', onclick: async () => { if (prompt('Tapez VIDER pour confirmer') !== 'VIDER') return; const { data, error } = await sb.rpc('nouvelle_annee'); alert(error ? error.message : `${data.supprimes} produit(s) supprimé(s), ${data.archives} archivé(s).`); } }, 'Vider catalogue et stock')),
    h('div', { class: 'scroll' }, h('table', {}, h('tr', {}, ['Nom', 'Rôle', 'Actif'].map((x) => h('th', {}, x))),
      rows.map((r) => h('tr', {}, h('td', {}, `${r.prenom} ${r.nom}`), h('td', {}, r.role), h('td', {}, h('input', { type: 'checkbox', checked: r.actif, disabled: r.id === me.id, onchange: async (e) => { const { error } = await sb.from('profiles').update({ actif: e.target.checked }).eq('id', r.id); if (error) alert(error.message); } })))))));
}
start();
