const app = document.getElementById('app');
let me = null, tab = 'commandes';
const estAdmin = () => me.role === 'admin', estProf = () => me.role === 'prof' || me.role === 'admin';
const ROLE = { admin: 'administrateur', prof: 'professeur', bachelor: 'Bachelor', btsa1: 'BTSA 1', btsa2: 'BTSA 2', eleve: 'élève' };
const STUD = ['btsa1', 'btsa2', 'bachelor'];                       // rôles d'élèves
const estBtsa2 = () => me.role === 'btsa2', estCatalogue = () => ['bachelor', 'prof', 'admin'].includes(me.role);   // catalogue = produits, catégories, questionnaire
const peutEcrireProduits = () => estCatalogue() || estBtsa2();
let SECT = [], MES = [];   // secteurs (sous-catégories internes, invisibles dans la boutique) ; MES = droits du BTSA 2 connecté
async function chargerSecteurs() { SECT = (await sb.from('secteurs').select('*').order('categorie').order('nom')).data || []; MES = estBtsa2() ? (await sb.rpc('mes_secteurs')).data || [] : []; }
const peutProduit = (p) => !estBtsa2() || MES.some((m) => m.categorie === p.categorie && (m.secteur_id === null || m.secteur_id === p.secteur_id));
const nomSecteur = (id) => SECT.find((s) => s.id === id)?.nom || '';
// liste « Secteur » liée à la liste des catégories ; masquée quand la catégorie n'a pas de secteur
function secteurChamp(catSel, courant) {
  const sel = h('select', { name: 'secteur' }), lab = h('label', {}, 'Secteur (interne, invisible des clients)', sel);
  const maj = () => { const cat = catSel.value, entiere = !estBtsa2() || MES.some((m) => m.categorie === cat && m.secteur_id === null);
    const liste = SECT.filter((s) => s.categorie === cat && (entiere || MES.some((m) => m.secteur_id === s.id)));
    sel.replaceChildren(...(entiere ? [h('option', { value: '' }, '— aucun —')] : []), ...liste.map((s) => h('option', { value: s.id, selected: s.id === courant }, s.nom))); lab.hidden = !liste.length; };
  catSel.addEventListener('change', maj); maj(); return { lab, sel };
}
const STAT = { en_attente: 'En attente', validee: 'Validée', preparee: 'Préparée', retiree: 'Retirée', annulee: 'Annulée' };

async function start() {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) return loginView();
  const { data: p } = await sb.from('profiles').select('*').eq('id', session.user.id).maybeSingle();
  if (!p || !p.actif) { app.replaceChildren(h('p', { class: 'err' }, 'Compte non autorisé ou désactivé. Contactez un professeur.')); document.getElementById('out').hidden = false; return; }
  me = p; document.getElementById('who').textContent = `${p.prenom} ${p.nom} (${ROLE[p.role] || p.role})`; document.getElementById('out').hidden = false; addAccountButton();
  if (!window._al) window._al = autoLogout({ minutes: 30 });
  try { if (!sessionStorage.getItem('_jl')) { sessionStorage.setItem('_jl', '1'); noter('Connexion', 'Espace lycée'); } } catch {}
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

let dernierOnglet = null, memoire = null, enCharge = false;
async function show() {
  const body = h('div');
  const { data: pend } = await sb.from('commandes').select('id').eq('prepare_par', me.id).is('prepare_fin', null).eq('statut', 'validee').limit(1);
  if (pend && pend.length) { app.replaceChildren(body); return prepScreen(body, pend[0]).catch((e) => body.replaceChildren(h('p', { class: 'err' }, e.message))); }
  let tabs = [['commandes', 'Commandes'], ['caisse', 'Ventes caisse'], ['produits', 'Produits'], ['stock', 'Stock'], ['creneaux', 'Retraits'], ['canaux', 'Canaux'], ['clients', 'Clients'], ['suivi', 'Suivi élèves']];
  if (estBtsa2()) tabs = [['produits', 'Mes produits'], ['stock', 'Stock'], ['mesventes', 'Mes ventes']];
  else {
    tabs.splice(4, 0, ['questionnaire', 'Questionnaire']);                 // résultats pour tout le personnel, modification pour le catalogue
    if (!estCatalogue()) tabs = tabs.filter((t) => t[0] !== 'canaux');   // les canaux ne sont gérés que par Bachelor, professeurs, administrateur
  }
  if (estAdmin()) tabs.push(['comptes', 'Comptes'], ['structure', 'Structure'], ['campagne', 'Fin de campagne']);   // droits sensibles : administrateur seul
  if (estProf()) tabs.push(['journal', 'Journal']);
  if (!tabs.some((t) => t[0] === tab)) tab = tabs[0][0];
  const TEL = estAdmin() ? tabs.map((t) => t[0]) : estBtsa2() ? ['produits', 'stock', 'mesventes'] : ['commandes', 'stock', 'creneaux'];   // l'administrateur a tous les onglets sur téléphone   // onglets gardés sur téléphone ; les autres : ordinateur uniquement
  if (matchMedia('(max-width:700px)').matches && !TEL.includes(tab)) tab = tabs[0][0];
  // après une action (ajout, modification…), la page se recharge : on garde les volets ouverts et la position, sauf si on change d'onglet
  // si un rechargement est déjà en cours (page momentanément vide), on reprend ce qui avait été mémorisé au lieu de lire une position faussée
  const mem = tab !== dernierOnglet ? null : enCharge && memoire ? memoire : { ouverts: [...app.querySelectorAll('details[open] > summary')].map((x) => x.textContent), y: window.scrollY };
  dernierOnglet = tab; memoire = mem; enCharge = true;
  const restaurer = () => { enCharge = false; if (!mem) return; app.querySelectorAll('details > summary').forEach((x) => { if (mem.ouverts.includes(x.textContent)) x.parentElement.open = true; }); window.scrollTo(0, mem.y); };
  app.replaceChildren(h('div', { class: 'tabs' }, tabs.map(([k, l]) => h('button', { class: (tab === k ? 'on' : '') + (TEL.includes(k) ? '' : ' pc'), onclick: () => { tab = k; show(); } }, l))),
    !estAdmin() && h('p', { class: 'mut phone-note' }, 'Produits, clients, comptes, canaux, caisse, structure et fin de campagne sont disponibles sur ordinateur.'), body);
  body.replaceChildren(h('p', { class: 'mut', role: 'status' }, 'Chargement…'));
  ({ commandes, caisse: ventesCaisse, produits: produitsView, stock, creneaux: creneauxView, clients, suivi, comptes, canaux: canauxView, structure: structureView, campagne, journal: journalView, questionnaire: questionnaireView, mesventes: mesVentesView })[tab](body).then(restaurer).catch((e) => { enCharge = false; body.replaceChildren(h('p', { class: 'err' }, e.message)); });
}
const must = (r) => { if (r.error) throw new Error(r.error.message); return r.data; };

// ---------- COMMANDES ----------
const MOYEN = { especes: 'Espèces', cb: 'Carte bancaire', virement: 'Virement' };
async function commandes(box) {
  const rows = must(await sb.from('commandes').select('id,statut,total,total_final,substitution,paye,moyen_paiement,created_at,prepare_par,prepare_fin,commentaire_prep,clients(prenom,nom,email,tel),creneaux(date,libelle,canaux(nom)),commande_lignes(quantite,quantite_preparee,quantite_remplacement,produits!produit_id(nom,variete),remp:produits!produit_remplacement(nom,variete)),prep:profiles!prepare_par(prenom,nom)').order('created_at', { ascending: false }).limit(300));
  const filt = h('select', {}, h('option', { value: '' }, 'Tous statuts'), Object.entries(STAT).map(([k, v]) => h('option', { value: k }, v)), h('option', { value: 'virement' }, 'Virements à recevoir'));
  const out = h('div', { class: 'scroll cmd' }); const info = h('p', { class: 'mut' });
  const qui = (r) => r.prep ? `${r.prep.prenom} ${r.prep.nom}`.trim() : '';
  const enCours = (r) => r.statut === 'validee' && r.prepare_par && !r.prepare_fin;
  const aPayer = (r) => Number(r.total_final ?? r.total);
  const nomP = (p) => p.nom + (p.variete ? ' ' + p.variete : '');
  const contenu = (r) => r.commande_lignes.map((x) => { let t = `${x.quantite}× ${nomP(x.produits)}`;
    if (x.quantite_preparee != null && x.quantite_preparee < x.quantite) t += ` (livré : ${x.quantite_preparee})`;
    if (x.quantite_remplacement > 0 && x.remp) t += ` → +${x.quantite_remplacement}× ${nomP(x.remp)} en remplacement`; return t; }).join(', ');
  const btns = (r) => [r.statut === 'en_attente' && h('button', { class: 'pri', onclick: () => act(r, 'validee') }, 'Valider + e-mail'),
          r.statut === 'validee' && !enCours(r) && h('button', { class: 'pri', onclick: () => preparer(r) }, 'Préparer'),
          enCours(r) && r.prepare_par !== me.id && h('button', { disabled: true }, 'En préparation'),
          enCours(r) && r.prepare_par === me.id && h('button', { class: 'pri', onclick: () => show() }, 'Reprendre ma préparation'),
          enCours(r) && estProf() && h('button', { class: 'bad', onclick: () => confirm(`Libérer la préparation de ${qui(r)} ?`) && liberer(r) }, 'Libérer'),
          r.statut === 'preparee' && h('button', { class: 'pri', onclick: () => retirer(r) }, 'Retirée + payée'),
          r.statut === 'retiree' && r.moyen_paiement === 'virement' && !r.paye && h('button', { class: 'pri', onclick: () => virementRecu(r) }, 'Virement reçu'),
          ['en_attente', 'validee', 'preparee'].includes(r.statut) && h('button', { class: 'bad', onclick: () => confirm('Annuler la commande ? Le stock sera remis à jour.') && act(r, 'annulee') }, 'Annuler')];
  const BADGE = { en_attente: 'att', validee: 'val', preparee: 'pre', retiree: 'ret', annulee: 'ann' };
  const carte = (r) => {
    const rt = r.creneaux, lignes = r.commande_lignes;
    const pay = r.statut === 'retiree' ? (r.paye ? `✔ Payée · ${MOYEN[r.moyen_paiement] || ''}` : r.moyen_paiement === 'virement' ? '⏳ Virement à recevoir' : 'Paiement non renseigné') : ['validee', 'preparee'].includes(r.statut) ? `À payer sur place` : '';
    return h('article', { class: 'cc' },
      h('div', { class: 'cc-top' }, h('b', { class: 'cc-nom' }, `${r.clients.prenom} ${r.clients.nom}`), h('span', { class: 'badge ' + BADGE[r.statut] }, STAT[r.statut])),
      h('div', { class: 'cc-ret' }, `📍 ${rt.canaux.nom}${rt.libelle ? ' – ' + rt.libelle : ''}`, h('br'), `🗓 ${new Date(rt.date).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })}`),
      h('ul', { class: 'cc-l' }, lignes.map((x) => { let t = `${x.quantite} × ${nomP(x.produits)}`;
        if (x.quantite_preparee != null && x.quantite_preparee < x.quantite) t += ` (livré : ${x.quantite_preparee})`;
        if (x.quantite_remplacement > 0 && x.remp) t += ` → +${x.quantite_remplacement} × ${nomP(x.remp)}`; return h('li', {}, t); })),
      h('div', { class: r.substitution ? 'ok cc-s' : 'mut cc-s' }, r.substitution ? '↔ Remplacement autorisé' : 'Remplacement refusé'),
      h('div', { class: 'cc-tot' }, h('span', { class: 'big' }, eur(aPayer(r))), h('span', { class: r.paye ? 'ok' : 'mut' }, pay)),
      enCours(r) && h('div', { class: 'cc-s' }, `⏳ En cours : ${qui(r)}`),
      (r.statut === 'preparee' || r.statut === 'retiree') && qui(r) && h('div', { class: 'mut cc-s' }, `✔ Préparée par ${qui(r)}`, r.commentaire_prep ? ` · « ${r.commentaire_prep} »` : ''),
      h('div', { class: 'cc-act' }, btns(r)),
      h('div', { class: 'mut cc-c' }, `Reçue le ${new Date(r.created_at).toLocaleDateString('fr-FR')} · `, r.clients.tel ? h('a', { href: 'tel:' + r.clients.tel }, r.clients.tel) : '', r.clients.tel ? ' · ' : '', h('a', { href: 'mailto:' + r.clients.email }, r.clients.email)));
  };
  const draw = () => {
    const l = rows.filter((r) => !filt.value || (filt.value === 'virement' ? r.statut === 'retiree' && r.moyen_paiement === 'virement' && !r.paye : r.statut === filt.value));
    out.replaceChildren(h('table', {}, h('tr', {}, ['Reçue', 'Client', 'Retrait', 'Contenu', 'Total', 'Statut / paiement', 'Préparation', 'Actions'].map((x) => h('th', {}, x))),
      l.map((r) => h('tr', {}, h('td', {}, new Date(r.created_at).toLocaleString('fr-FR')),
        h('td', {}, `${r.clients.prenom} ${r.clients.nom}`, h('br'), h('span', { class: 'mut' }, `${r.clients.email} ${r.clients.tel || ''}`)),
        h('td', {}, `${r.creneaux.canaux.nom}${r.creneaux.libelle ? ' – ' + r.creneaux.libelle : ''} ${r.creneaux.date}`),
        h('td', {}, contenu(r), h('br'), h('span', { class: r.substitution ? 'ok' : 'mut' }, r.substitution ? '↔ Remplacement autorisé' : 'Remplacement refusé')),
        h('td', {}, eur(r.total), r.total_final != null && Number(r.total_final) !== Number(r.total) ? h('span', {}, h('br'), h('b', {}, '→ ' + eur(r.total_final))) : ''),
        h('td', {}, STAT[r.statut], h('br'), r.statut === 'retiree' ? h('span', { class: r.paye ? 'ok' : 'err' }, r.paye ? `Payée · ${MOYEN[r.moyen_paiement] || ''}` : r.moyen_paiement === 'virement' ? '⏳ Virement à recevoir' : 'Paiement non renseigné') : ['validee', 'preparee'].includes(r.statut) ? h('span', { class: 'mut' }, `À payer : ${eur(aPayer(r))}`) : ''),
        h('td', {}, enCours(r) && h('b', {}, `⏳ En cours : ${qui(r)}`), r.statut === 'preparee' || r.statut === 'retiree' ? h('span', {}, `✔ ${qui(r)}`, r.prepare_fin ? h('span', { class: 'mut' }, ' le ' + new Date(r.prepare_fin).toLocaleString('fr-FR')) : '', r.commentaire_prep ? h('br') : '', r.commentaire_prep ? h('span', { class: 'mut' }, '« ' + r.commentaire_prep + ' »') : '') : ''),
        h('td', {}, btns(r))))),
    h('div', { class: 'cmd-c' }, l.map(carte)));
  };
  async function virementRecu(r) { if (!confirm(`Confirmer la réception du virement de ${eur(aPayer(r))} ?`)) return; const { error } = await sb.rpc('confirmer_virement', { p_commande: r.id }); if (error) { info.className = 'err'; info.textContent = error.message; } else show(); }
  function retirer(r) {
    const moy = h('select', {}, Object.entries(MOYEN).map(([k, v]) => h('option', { value: k }, v))), msg = h('p', { class: 'err' });
    dialogue(`Retrait de la commande de ${r.clients.prenom} ${r.clients.nom}`, h('div', {}, h('p', {}, 'Montant à encaisser : ', h('b', { class: 'big' }, eur(aPayer(r)))), h('p', { class: 'mut' }, 'Espèces, carte bancaire ou virement (CSE). Pas de chèque. Un virement reste « à recevoir » jusqu\'à sa confirmation.'), h('label', {}, 'Moyen de paiement', moy), msg),
      (close) => h('button', { class: 'pri', onclick: async (e) => { e.target.disabled = true; const { error } = await sb.rpc('retirer_commande', { p_commande: r.id, p_moyen: moy.value }); if (error) { msg.textContent = error.message; e.target.disabled = false; } else { close(); show(); } } }, 'Confirmer le retrait'));
  }
  async function preparer(r) {
    info.className = 'mut'; info.textContent = '…'; const { error } = await sb.rpc('demarrer_preparation', { p_commande: r.id });
    if (error) { info.className = 'err'; info.textContent = error.message; commandes(box); return; } show();
  }
  async function liberer(r) { const { error } = await sb.rpc('liberer_preparation', { p_commande: r.id }); if (error) { info.className = 'err'; info.textContent = error.message; } else show(); }
  async function act(r, s) {
    info.className = 'mut'; info.textContent = '…'; const e1 = (await sb.rpc('changer_statut', { p_commande: r.id, p_statut: s })).error;
    if (e1) { info.textContent = e1.message; info.className = 'err'; return; }
    if (s === 'validee') { const { error } = await sb.functions.invoke('send-confirmation', { body: { commande_id: r.id } }); if (error) { alert('Commande validée, mais e-mail non envoyé : ' + await fnError(error)); } }
    show();
  }
  filt.onchange = draw; draw();
  box.replaceChildren(h('div', { class: 'bar' }, filt, h('button', { onclick: () => download('commandes.csv', toCSV(rows.map((r) => ({ date: r.created_at, client: `${r.clients.prenom} ${r.clients.nom}`, email: r.clients.email, canal: r.creneaux.canaux.nom + (r.creneaux.libelle ? ' – ' + r.creneaux.libelle : ''), retrait: r.creneaux.date, contenu: contenu(r), remplacement_autorise: r.substitution ? 'oui' : 'non', total_commande: r.total, total_final: r.total_final ?? '', statut: r.statut, paye: r.paye ? 'oui' : 'non', moyen_paiement: MOYEN[r.moyen_paiement] || '', prepare_par: qui(r), commentaire_preparation: r.commentaire_prep || '' })))) }, 'Exporter CSV')), info, out);
}

// ---------- PRÉPARATION D'UNE COMMANDE (écran obligatoire tant qu'elle n'est pas finalisée) ----------
async function prepScreen(box, pend) {
  const c = must(await sb.from('commandes').select('id,total,substitution,clients(prenom,nom,tel),creneaux(date,libelle,canaux(nom)),commande_lignes(produit_id,quantite,prix_unitaire,produits!produit_id(nom,variete))').eq('id', pend.id).single());
  const dispo = must(await sb.from('produits').select('id,nom,variete,categorie,stock,prix').eq('actif', true).gt('stock', 0).order('categorie').order('nom'));
  const lignes = new Map();
  for (const l of c.commande_lignes) { const o = lignes.get(l.produit_id) || { produit_id: l.produit_id, nom: l.produits.nom + (l.produits.variete ? ' — ' + l.produits.variete : ''), quantite: 0, prix: Number(l.prix_unitaire) }; o.quantite += l.quantite; lignes.set(l.produit_id, o); }
  const L = [...lignes.values()];
  const msg = h('p', { class: 'err' }), com = h('textarea', { rows: 3, placeholder: 'Commentaire (obligatoire s\'il manque des plants) : plant manquant, abîmé, remplacé par…' });
  const cnt = L.map(() => h('input', { type: 'number', min: 0, inputmode: 'numeric', style: 'width:80px', 'aria-label': 'Nombre de plants comptés' }));
  const memePrix = (l) => dispo.filter((p) => p.id !== l.produit_id && Number(p.prix) === l.prix);
  const remSel = L.map((l) => h('select', {}, h('option', { value: '' }, memePrix(l).length ? '— pas de remplacement —' : '— aucun plant au même prix en stock —'), memePrix(l).map((p) => h('option', { value: p.id }, `${p.nom}${p.variete ? ' ' + p.variete : ''} (stock ${p.stock})`))));
  const remQ = L.map(() => h('input', { type: 'number', min: 1, inputmode: 'numeric', style: 'width:70px', placeholder: 'Qté' }));
  const remBox = L.map((l, i) => h('div', { style: 'display:none;gap:6px;flex-wrap:wrap;align-items:center' }, remSel[i], remQ[i]));
  const marks = L.map(() => h('td', {})), trs = [], totalEl = h('b', {});
  const fin = h('button', { class: 'pri', disabled: true, style: 'padding:12px 20px;font-size:1.05rem' }, 'Finaliser la préparation');
  const check = () => {
    let ok = 0, manque = false, final = 0, remBad = false;
    L.forEach((l, i) => {
      const v = cnt[i].value, n = +v, bad = v === '' || n < 0 || n > l.quantite, m = bad ? 0 : l.quantite - n;
      remBox[i].style.display = c.substitution && m > 0 ? 'flex' : 'none';
      let rem = 0;
      if (c.substitution && m > 0 && remSel[i].value) { rem = +remQ[i].value; const st = dispo.find((p) => p.id === remSel[i].value)?.stock || 0; if (!(rem >= 1 && rem <= m && rem <= st)) { remBad = true; rem = 0; } }
      if (!bad) { ok++; if (m > 0) manque = true; }
      final += (bad ? 0 : n + rem) * l.prix;
      trs[i].className = v === '' ? '' : bad ? 'prep-ko' : m > 0 ? 'prep-warn' : 'prep-ok';
      marks[i].replaceChildren(v === '' ? '' : bad ? `✖ invalide (0 à ${l.quantite})` : m > 0 ? h('span', {}, `⚠ manque ${m}`, h('br'), c.substitution ? '' : h('span', { class: 'mut' }, 'remplacement non autorisé')) : '✔');
    });
    totalEl.textContent = eur(final);
    const comOk = !manque || com.value.trim() !== '';
    fin.disabled = ok !== L.length || remBad || !comOk;
    msg.textContent = ok !== L.length ? `${L.length - ok} ligne(s) à compter avant de finaliser.` : remBad ? 'Remplacement : choisissez un plant en stock et une quantité de 1 jusqu\'au nombre manquant.' : !comOk ? 'Il manque des plants : ajoutez un commentaire pour expliquer.' : '';
  };
  [...cnt, ...remSel, ...remQ, com].forEach((x) => { x.addEventListener('input', check); x.addEventListener('change', check); });
  fin.onclick = async () => {
    fin.disabled = true; msg.textContent = '';
    const { error } = await sb.rpc('finaliser_preparation', { p_commande: c.id, p_commentaire: com.value, p_comptage: L.map((l, i) => ({ produit_id: l.produit_id, quantite: +cnt[i].value, remplacement: c.substitution && remSel[i].value && +remQ[i].value > 0 ? { produit_id: remSel[i].value, quantite: +remQ[i].value } : null })) });
    if (error) { msg.textContent = error.message; fin.disabled = false; return; } show();
  };
  const lib = h('button', { class: 'bad', onclick: async () => { if (!confirm('Libérer cette préparation sans la finaliser ?')) return; const { error } = await sb.rpc('liberer_preparation', { p_commande: c.id }); if (error) alert(error.message); else show(); } }, 'Libérer sans finaliser');
  L.forEach((l, i) => { trs[i] = h('tr', {}, h('td', { 'data-l': '' }, h('b', {}, l.nom)), h('td', { class: 'num', 'data-l': 'Commandé' }, h('b', { style: 'font-size:1.2rem' }, l.quantite)), h('td', { class: 'num', 'data-l': 'Prix' }, eur(l.prix)), h('td', { class: 'num', 'data-l': 'Total' }, eur(l.quantite * l.prix)), h('td', { 'data-l': 'Compté' }, cnt[i]), marks[i], h('td', { 'data-l': '' }, remBox[i])); });
  marks.forEach((m) => m.setAttribute('data-l', ''));
  box.replaceChildren(
    h('div', { class: 'prepbanner' }, '⏳ Préparation en cours — vous ne pouvez rien faire d\'autre tant qu\'elle n\'est pas finalisée.'),
    h('div', { class: 'panel' }, h('h2', { style: 'margin-top:0' }, `Commande de ${c.clients.prenom} ${c.clients.nom}`),
      h('p', { class: 'mut' }, `Retrait : ${c.creneaux.canaux.nom}${c.creneaux.libelle ? ' – ' + c.creneaux.libelle : ''}, ${c.creneaux.date}${c.clients.tel ? ' · ' + c.clients.tel : ''}`),
      h('p', { class: c.substitution ? 'ok' : 'err', style: 'font-weight:700' }, c.substitution ? '↔ Le client AUTORISE le remplacement d\'un plant manquant par un autre plant, uniquement au MÊME PRIX.' : '✖ Le client N\'AUTORISE PAS le remplacement : en cas de manque, indiquez seulement la quantité réellement présente.'),
      h('div', { class: 'scroll' }, h('table', { class: 'prep-t' }, h('tr', {}, ['Produit', 'Commandé', 'Prix unitaire', 'Total ligne', 'Nombre de plants comptés', '', 'Remplacement'].map((x) => h('th', {}, x))), trs,
        h('tr', { class: 'prep-sum' }, h('td', { colspan: 3, 'data-l': '' }, h('b', {}, 'Total de la commande : ' + eur(L.reduce((a, l) => a + l.quantite * l.prix, 0)))), h('td', { colspan: 4, 'data-l': '' }, 'Total final à encaisser : ', totalEl)))),
      h('p', { class: 'mut' }, 'Comptez les plants un par un et saisissez le nombre exact pour chaque ligne. S\'il en manque, saisissez ce qui est réellement présent : la commande sera ajustée (le client ne paie que ce qui est livré, remplacements compris).'),
      h('label', {}, 'Commentaire', com), msg,
      h('div', { class: 'bar prep-act', style: 'margin-top:10px;align-items:center' }, fin, estProf() && lib)));
  check();
}

// ---------- VENTES CAISSE ----------
const PAYL = { especes: 'Espèces', cb: 'Carte', cheque: 'Chèque (ancien)' };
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
      h('div', { class: 'panel' }, h('b', {}, `${ok.length} vente(s) — ${eur(sum(() => true))}`), h('p', { class: 'mut' }, Object.entries(PAYL).filter(([k]) => k !== 'cheque' || sum((r) => r.paiement === k) > 0).map(([k, v]) => `${v} ${eur(sum((r) => r.paiement === k))}`).join(' · ') + '  |  ' + Object.entries(parCanal).map(([k, v]) => `${k} ${eur(v)}`).join(' · '))),
      h('h2', {}, 'Par produit'), h('div', { class: 'scroll' }, h('table', {}, h('tr', {}, ['Produit', 'Quantité', 'CA'].map((x) => h('th', {}, x))), Object.entries(parProd).sort((x, y) => y[1].q - x[1].q).map(([k, v]) => h('tr', {}, h('td', {}, k), h('td', {}, v.q), h('td', {}, eur(v.ca)))))),
      h('h2', {}, 'Toutes les ventes'), h('div', { class: 'scroll' }, h('table', {}, h('tr', {}, ['Date', 'Par', 'Canal', 'Paiement', 'Remise', 'Total', ''].map((x) => h('th', {}, x))), rows.map((r) => h('tr', { style: r.annulee ? 'opacity:.5;text-decoration:line-through' : '' },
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
function editProduit(p) {
  const dlg = h('dialog'); const msg = h('p', { class: 'err' });
  const F = (label, el) => h('label', {}, label, el);
  const nom = h('input', { value: p.nom, required: true }), variete = h('input', { value: p.variete || '' }),
    cat = h('select', {}, [...new Set([...CATEGORIES, p.categorie])].map((c) => h('option', { value: c, selected: c === p.categorie }, c))),
    prix = h('input', { type: 'number', step: '0.01', min: 0, value: p.prix }), sec = secteurChamp(cat, p.secteur_id),
    desc = h('textarea', { rows: 5 }), url = h('input', { type: 'url', value: p.image_url || '', placeholder: 'https://…' }),
    file = h('input', { type: 'file', accept: 'image/*' }),
    toutes = h('input', { type: 'checkbox' });
  desc.value = p.description || '';
  const save = h('button', { class: 'pri', type: 'submit' }, 'Enregistrer');
  const f = h('form', { onsubmit: async (e) => { e.preventDefault(); save.disabled = true; msg.textContent = '';
    try { let image = url.value.trim() || null; if (file.files[0]) image = await uploadPhoto(file.files[0]);
      const { error } = await sb.from('produits').update({ nom: nom.value.trim(), variete: variete.value.trim() || null, categorie: cat.value, secteur_id: sec.sel.value || null, prix: +prix.value, description: desc.value.trim() || null, image_url: image }).eq('id', p.id);
      if (error) throw error;
      if (toutes.checked) { const r2 = await sb.from('produits').update({ image_url: image }).eq('nom', p.nom); if (r2.error) throw r2.error; }
      dlg.close(); dlg.remove(); show(); } catch (x) { msg.textContent = x.message; save.disabled = false; } } },
    h('h2', {}, 'Modifier le produit'), h('div', { class: 'cols' }, F('Espèce', nom), F('Variété', variete), F('Catégorie', cat), sec.lab, F('Prix TTC €', prix)),
    F('Description (Entrée = nouvelle ligne)', desc), F('Lien de la photo (URL) — vider pour retirer la photo', url), F('ou importer une nouvelle photo (remplace le lien)', file),
    h('label', { style: 'flex-direction:row;align-items:center;gap:6px' }, toutes, `Utiliser cette photo pour toutes les variétés de « ${p.nom} »`),
    p.image_url && h('img', { src: p.image_url, alt: '', style: 'max-height:90px;margin-top:6px;border-radius:8px' }), msg,
    h('div', { class: 'bar', style: 'margin-top:10px' }, save, h('button', { type: 'button', onclick: () => { dlg.close(); dlg.remove(); } }, 'Annuler')));
  dlg.append(f); document.body.append(dlg); dlg.showModal();
}
// ---------- TABLEAUX TRIABLES : en-tête fixe, tri et filtre par colonne ----------
const DT = {};   // tri et filtres conservés quand on recharge la page
function dataTable(id, cols, rows, defaults = {}) {
  const st = DT[id] ??= { sort: null, dir: 1, f: { ...defaults } };
  const val = (c, r) => (c.get ? c.get(r) : r[c.key]);
  const info = h('div', { class: 'dt-info' }), tb = h('tbody'), arrows = {};
  const draw = () => {
    let l = rows.filter((r) => cols.every((c) => {
      const f = String(st.f[c.key] ?? '').trim().toLowerCase(); if (!f || c.filter === false) return true;
      const v = val(c, r);
      if (c.type === 'select') return String(v) === st.f[c.key];
      if (c.type === 'num') { const m = f.match(/^(>=|<=|>|<|=)?\s*(-?\d+(?:[.,]\d+)?)$/);
        if (m) { const x = parseFloat(m[2].replace(',', '.')), n = Number(v); return m[1] === '>' ? n > x : m[1] === '<' ? n < x : m[1] === '>=' ? n >= x : m[1] === '<=' ? n <= x : n === x; } }
      return String(v ?? '').toLowerCase().includes(f); }));
    const c = cols.find((x) => x.key === st.sort);
    if (c) l = [...l].sort((a, b) => { const x = val(c, a), y = val(c, b); return (c.type === 'num' ? Number(x) - Number(y) : String(x ?? '').localeCompare(String(y ?? ''), 'fr', { numeric: true, sensitivity: 'base' })) * st.dir; });
    info.textContent = `${l.length} ligne(s) sur ${rows.length}` + (Object.values(st.f).some((v) => String(v || '').trim()) ? ' (filtres actifs)' : '');
    tb.replaceChildren(...l.map((r) => h('tr', {}, cols.map((k) => h('td', { class: k.type === 'num' ? 'num' : '' }, k.render ? k.render(r) : val(k, r) ?? '')))));
  };
  const mark = () => { for (const k in arrows) arrows[k].textContent = st.sort === k ? (st.dir > 0 ? '▲' : '▼') : ''; };
  const head = h('tr', {}, cols.map((c) => {
    let ctl = null;
    if (c.filter !== false) {
      if (c.type === 'select') { const vals = [...new Set(rows.map((r) => String(val(c, r))))].sort((a, b) => a.localeCompare(b, 'fr'));
        ctl = h('select', { onchange: (e) => { st.f[c.key] = e.target.value; draw(); } }, h('option', { value: '' }, 'Tous'), vals.map((v) => h('option', { value: v, selected: st.f[c.key] === v }, v))); }
      else ctl = h('input', { type: 'search', placeholder: c.type === 'num' ? '> 5, < 20…' : 'Filtrer', value: st.f[c.key] ?? '', oninput: (e) => { st.f[c.key] = e.target.value; draw(); } });
    }
    const arrow = h('span', {}); arrows[c.key] = arrow;
    return h('th', { class: c.type === 'num' ? 'num' : '' }, h('div', { class: 'lab', onclick: c.sort === false ? null : () => { if (st.sort === c.key) st.dir = -st.dir; else { st.sort = c.key; st.dir = 1; } mark(); draw(); } }, c.label, arrow), ctl);
  }));
  draw(); mark();
  return h('div', {}, info, h('table', { class: 'dt' }, h('thead', {}, head), tb));
}
const libP = (p) => p.nom + (p.variete ? ' — ' + p.variete : '');
// case « Visible » : modifie exactement CE produit (par identifiant) et dit lequel dans une notification
function visibleBox(p) {
  const cb = h('input', { type: 'checkbox', checked: p.actif, title: libP(p), 'aria-label': 'Visible : ' + libP(p), onchange: async () => {
    const v = cb.checked; cb.disabled = true;
    const { data, error } = await sb.from('produits').update({ actif: v }).eq('id', p.id).select('id,nom,variete');
    cb.disabled = false;
    if (error || !data || data.length !== 1) { cb.checked = !v; alert(error ? error.message : 'Modification non appliquée.'); return; }
    p.actif = v; notif(`${libP(data[0])} : ${v ? 'visible' : 'masqué'} sur la boutique`); } });
  return cb;
}

// ---------- PRODUITS (catalogue) ----------
async function produitsView(box) {
  const cats = await chargerCategories(); CATEGORIES.splice(0, CATEGORIES.length, ...cats.map((c) => c.nom));
  await chargerSecteurs();
  let rows = must(await sb.from('produits').select('*').order('categorie').order('nom'));
  if (estBtsa2()) {   // un BTSA 2 ne voit et ne modifie que les produits de ses secteurs / catégories
    const permis = new Set(MES.map((m) => m.categorie)); rows = rows.filter(peutProduit); CATEGORIES.splice(0, CATEGORIES.length, ...[...permis]);
    if (!permis.size) { box.replaceChildren(h('p', { class: 'mut' }, 'Aucune catégorie ne vous est attribuée pour le moment. Demandez à un Bachelor ou à un professeur de vous en attribuer (onglet Produits › Catégories attribuées aux BTSA 2).')); return; }
  }
  const ecriture = peutEcrireProduits();
  const fcat = h('select', { name: 'categorie' }, CATEGORIES.map((c) => h('option', {}, c))), fsec = secteurChamp(fcat, null);
  const f = h('form', { onsubmit: async (e) => { e.preventDefault(); const d = Object.fromEntries(new FormData(f)); const file = f.photo.files[0];
    let url = d.image_url || null; try { if (file) url = await uploadPhoto(file); } catch (x) { return alert('Photo : ' + x.message); }
    const { data, error } = await sb.from('produits').insert({ nom: d.nom, categorie: d.categorie, secteur_id: d.secteur || null, variete: d.variete || null, prix: +d.prix, description: d.description || null, image_url: url }).select().single();
    if (error) return alert(error.message); if (+d.stock > 0) must(await sb.rpc('ajuster_stock', { p_produit: data.id, p_delta: +d.stock, p_motif: 'stock initial' })); show(); } },
    h('div', { class: 'cols' },
      h('label', {}, 'Espèce (ex. Tomate)', h('input', { name: 'nom', required: true })), h('label', {}, 'Variété (ex. Cœur de bœuf)', h('input', { name: 'variete' })),
      h('label', {}, 'Catégorie', fcat), fsec.lab,
      h('label', {}, 'Prix TTC €', h('input', { name: 'prix', type: 'number', step: '0.01', min: 0, required: true })),
      h('label', {}, 'Stock initial', h('input', { name: 'stock', type: 'number', min: 0, value: 0 })),
      h('label', {}, 'Photo (importer depuis l\'appareil)', h('input', { name: 'photo', type: 'file', accept: 'image/*' })),
      h('label', {}, 'ou lien de photo (URL)', h('input', { name: 'image_url', type: 'url' })),
      h('label', { style: 'grid-column:1/-1' }, 'Description (Entrée = nouvelle ligne)', h('textarea', { name: 'description', rows: 4 }))), h('button', { class: 'pri' }, 'Ajouter'));
  const imp = h('input', { type: 'file', accept: '.xlsx,.csv', hidden: true, onchange: async (e) => {
    const file = e.target.files[0]; if (!file) return; e.target.value = '';
    let list; try { list = /\.xlsx$/i.test(file.name) ? await readXlsxRows(await file.arrayBuffer()) : parseCSV(await file.text()); } catch (x) { return alert('Fichier illisible : ' + x.message); }
    // fenêtre de suivi : on voit ce que fait l'import, étape par étape
    const dlg = h('dialog', { style: 'width:min(560px,92vw)' }), etape = h('p', { role: 'status', style: 'font-weight:600' }), bar = h('progress', { max: 1, value: 0, style: 'width:100%' }), rapport = h('div'), fin = h('div', { class: 'bar' });
    dlg.addEventListener('cancel', (ev) => ev.preventDefault());
    dlg.append(h('h2', { style: 'margin-top:0' }, 'Import des produits'), h('p', { class: 'mut' }, file.name + ' — ne fermez pas la page pendant l\'import.'), etape, bar, rapport, fin); document.body.append(dlg); dlg.showModal();
    const prog = (txt, a, b) => { etape.textContent = txt + (b ? ` : ${a} / ${b}` : ''); bar.value = b ? a / b : 0; };
    const nz = (x) => String(x || '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    const erreurs = [], items = [], creesSecteurs = [];
    try {
      prog('Vérification du fichier', 0, 0);
      list.forEach((r, i) => { const ligne = i + 2, esp = r.espece || r.nom; if (!esp) { erreurs.push(`Ligne ${ligne} : espèce manquante`); return; }
        const cat = CATEGORIES.find((c) => nz(c) === nz(r.categorie)); if (!cat) { erreurs.push(`Ligne ${ligne} (${esp}) : catégorie invalide « ${r.categorie || 'vide'} »`); return; }
        const prix = parseFloat(String(r.prix || '0').replace(',', '.')); if (isNaN(prix) || prix < 0) { erreurs.push(`Ligne ${ligne} (${esp}) : prix invalide « ${r.prix} »`); return; }
        items.push({ ligne, esp, cat, sect: String(r.secteur || '').trim(), variete: r.variete || null, description: r.description || null, prix, stock: Math.max(0, parseInt(r.stock || '0') || 0), image: [r.lien_photo, r.photo].find((u) => /^https?:\/\//i.test(u || '')) || null }); });
      // secteurs : on réutilise ceux qui existent, on crée les autres
      const noms = [...new Map(items.filter((x) => x.sect).map((x) => [nz(x.cat) + '|' + nz(x.sect), x])).values()];
      for (const [k, x] of noms.entries()) { prog('Secteurs', k, noms.length);
        let s = SECT.find((q) => nz(q.categorie) === nz(x.cat) && nz(q.nom) === nz(x.sect));
        if (!s) { const r = await sb.from('secteurs').insert({ categorie: x.cat, nom: x.sect }).select().single(); if (r.error) { erreurs.push(`Secteur « ${x.sect} » (${x.cat}) non créé : ${r.error.message}`); continue; } s = r.data; SECT.push(s); creesSecteurs.push(`${x.cat} › ${x.sect}`); }
      }
      const secteurId = (x) => x.sect ? SECT.find((q) => nz(q.categorie) === nz(x.cat) && nz(q.nom) === nz(x.sect))?.id || null : null;
      // produits : par paquets de 25, puis un par un si un paquet est refusé pour isoler la ligne fautive
      const faits = []; const ligneBD = (x) => ({ nom: x.esp, categorie: x.cat, secteur_id: secteurId(x), variete: x.variete, description: x.description, image_url: x.image, prix: x.prix });
      for (let a = 0; a < items.length; a += 25) { prog('Ajout des produits', a, items.length);
        const lot = items.slice(a, a + 25), r = await sb.from('produits').insert(lot.map(ligneBD)).select('id');
        if (!r.error && r.data.length === lot.length) { r.data.forEach((d, k) => faits.push({ id: d.id, stock: lot[k].stock })); continue; }
        if (!r.error) { erreurs.push(`Paquet de lignes ${lot[0].ligne}–${lot[lot.length - 1].ligne} : résultat incomplet, vérifiez la liste.`); continue; }
        for (const x of lot) { const r1 = await sb.from('produits').insert(ligneBD(x)).select('id').single(); if (r1.error) erreurs.push(`Ligne ${x.ligne} (${x.esp}) : ${r1.error.message}`); else faits.push({ id: r1.data.id, stock: x.stock }); } }
      prog('Ajout des produits', items.length, items.length);
      // stocks initiaux
      const avecStock = faits.filter((f) => f.stock > 0);
      for (let a = 0; a < avecStock.length; a += 8) { prog('Stocks initiaux', a, avecStock.length);
        const res = await Promise.all(avecStock.slice(a, a + 8).map((f) => sb.rpc('ajuster_stock', { p_produit: f.id, p_delta: f.stock, p_motif: 'import fichier' })));
        res.forEach((r) => { if (r.error) erreurs.push('Stock initial non enregistré : ' + r.error.message); }); }
      prog('Terminé', 1, 1); bar.value = 1;
      noter('Import de produits', file.name, `${faits.length} produit(s) importé(s)${creesSecteurs.length ? ', ' + creesSecteurs.length + ' secteur(s) créé(s)' : ''}${erreurs.length ? ', ' + erreurs.length + ' erreur(s)' : ''}`);
      etape.textContent = `Terminé : ${faits.length} produit(s) importé(s) sur ${list.length} ligne(s).`;
    } catch (x) { etape.textContent = 'Import interrompu : ' + x.message; etape.className = 'err'; }
    rapport.append(...[creesSecteurs.length && h('p', {}, 'Secteurs créés : ' + creesSecteurs.join(', ') + ' (vérifiez qu\'il n\'y a pas de faute de frappe).'),
      erreurs.length ? h('div', {}, h('p', { class: 'err' }, `${erreurs.length} ligne(s) non importée(s) :`), h('ul', { style: 'max-height:220px;overflow:auto' }, erreurs.map((t) => h('li', {}, t)))) : h('p', { class: 'ok' }, 'Aucune erreur.')].filter(Boolean));
    fin.append(h('button', { class: 'pri', onclick: () => { dlg.close(); dlg.remove(); show(); } }, 'Fermer')); } });
  const modele = async () => { const buf = await buildTemplate(C.CODE_MODELE || 'plants', [], SECT.map((x) => x.nom)); download('modele_produits.xlsx', buf, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'); };
  const photoBtn = (p) => { const inp = h('input', { type: 'file', accept: 'image/*', hidden: true, onchange: async (e) => { const file = e.target.files[0]; if (!file) return;
    try { const url = await uploadPhoto(file); const { error } = await sb.from('produits').update({ image_url: url }).eq('id', p.id); if (error) throw error; show(); } catch (x) { alert('Photo : ' + x.message); } } });
    return h('span', {}, p.image_url && h('img', { src: p.image_url, alt: '', style: 'width:36px;height:36px;object-fit:cover;border-radius:6px;vertical-align:middle;margin-right:4px' }), h('button', { onclick: () => inp.click() }, p.image_url ? 'Changer' : 'Ajouter'), inp); };
  const suppr = async (p) => { if (!confirm(`Supprimer définitivement « ${libP(p)} » ?`)) return;
    const { error } = await sb.rpc('supprimer_produit', { p_id: p.id });
    if (!error) { noter('Produit supprimé', libP(p)); return show(); }
    if (/foreign key|historique|violates|déjà été commandé|vendu/i.test(error.message)) {   // produit déjà vendu ou avec mouvements de stock : on propose de le masquer
      if (!confirm(`« ${libP(p)} » ne peut pas être supprimé : il a un historique (commandes, ventes ou stock) qu'il faut conserver.\n\nLe masquer de la boutique à la place ?`)) return;
      const r = await sb.from('produits').update({ actif: false }).eq('id', p.id).select(); if (r.error || !r.data?.length) return alert(r.error ? r.error.message : 'Modification non appliquée.');
      noter('Produit masqué (suppression impossible)', libP(p)); return show();
    }
    alert(error.message); };
  const cols = [
    ecriture && { key: 'photo', label: 'Photo', sort: false, filter: false, render: photoBtn },
    { key: 'nom', label: 'Espèce' }, { key: 'variete', label: 'Variété', get: (p) => p.variete || '' },
    { key: 'categorie', label: 'Catégorie', type: 'select' },
    SECT.length > 0 && { key: 'secteur', label: 'Secteur', type: 'select', get: (p) => nomSecteur(p.secteur_id) },
    { key: 'prix', label: 'Prix €', type: 'num', render: (p) => h('input', { type: 'number', step: '0.01', value: p.prix, style: 'width:90px', onchange: async (e) => { const { error } = await sb.from('produits').update({ prix: +e.target.value }).eq('id', p.id); if (error) alert(error.message); else p.prix = +e.target.value; } }) },
    { key: 'actif', label: 'Visible', type: 'select', get: (p) => (p.actif ? 'oui' : 'non'), render: visibleBox },
    { key: 'act', label: '', sort: false, filter: false, render: (p) => h('span', {}, h('button', { onclick: () => editProduit(p) }, 'Modifier'), (estCatalogue() || estBtsa2()) && h('button', { class: 'bad', onclick: () => suppr(p) }, 'Supprimer')) }];
  const colsF = cols.filter(Boolean).filter((c) => ecriture || c.key !== 'act'); if (!ecriture) colsF.forEach((c) => { if (c.key === 'prix' || c.key === 'actif') delete c.render; });
  const attribPanel = estCatalogue() ? await attribBloc(cats) : '';
  // gestion des catégories
  const compte = (nom) => rows.filter((p) => p.categorie === nom).length, cmsg = h('p', { class: 'err' });
  const cform = h('form', { class: 'bar', onsubmit: async (e) => { e.preventDefault(); const nom = cform.cnom.value.trim(); if (nom.length < 2) return;
    const { error } = await sb.from('categories').insert({ nom, icone: cform.cico.value.trim() || '🌱' });
    if (error) { cmsg.textContent = error.code === '23505' ? 'Cette catégorie existe déjà.' : error.message; return; } notif('Catégorie ajoutée'); show(); } },
    h('label', {}, 'Nouvelle catégorie', h('input', { name: 'cnom', required: true, maxlength: 40, placeholder: 'ex. Arbustes' })),
    h('label', {}, 'Icône (emoji)', h('input', { name: 'cico', maxlength: 4, size: 4, placeholder: '🌳' })), h('button', { class: 'pri' }, 'Ajouter la catégorie'));
  const cligne = (c) => h('tr', {}, h('td', {}, (c.icone || '🌱') + ' ' + c.nom), h('td', {}, compte(c.nom) + ' produit(s)'), h('td', {},
    h('button', { onclick: async () => { const n = prompt('Nouveau nom de la catégorie (ses ' + compte(c.nom) + ' produit(s) suivent) :', c.nom); if (!n || n.trim() === c.nom) return;
      const { error } = await sb.rpc('renommer_categorie', { p_ancien: c.nom, p_nouveau: n }); if (error) { notif(error.message); return; } notif('Catégorie renommée'); show(); } }, 'Renommer'),
    h('button', { onclick: async () => { const i = prompt('Icône (un emoji) :', c.icone || '🌱'); if (!i || !i.trim()) return;
      const { error } = await sb.from('categories').update({ icone: i.trim() }).eq('nom', c.nom); if (error) { notif(error.message); return; } notif('Icône modifiée'); show(); } }, 'Icône'),
    h('button', { class: 'bad', onclick: async () => { if (!confirm(`Supprimer la catégorie « ${c.nom} » ?`)) return;
      const { error } = await sb.rpc('supprimer_categorie', { p_nom: c.nom }); if (error) { notif(error.message); return; } notif('Catégorie supprimée'); show(); } }, 'Supprimer')));
  const catPanel = h('details', { class: 'panel' }, h('summary', {}, h('b', {}, 'Catégories de produits')),
    h('p', { class: 'mut' }, 'Les catégories servent de filtres sur la boutique et la caisse. Une catégorie ne peut être supprimée que si elle ne contient plus aucun produit ; sinon, renommez-la.'),
    cform, cmsg, h('div', { class: 'scroll' }, h('table', {}, h('tr', {}, ['Catégorie', 'Contenu', ''].map((x) => h('th', {}, x))), cats.map(cligne))));
  box.replaceChildren(ecriture ? h('details', { class: 'panel' }, h('summary', {}, h('b', {}, '+ Nouveau produit')), f) : h('p', { class: 'mut' }, 'Catalogue en lecture seule : les produits sont créés et modifiés par les Bachelor et les professeurs (BTSA 2 pour leurs catégories).'),
    estCatalogue() ? catPanel : '', attribPanel,
    h('div', { class: 'bar' }, ...(estCatalogue() ? [h('button', { onclick: modele }, 'Télécharger le modèle Excel'), h('button', { onclick: () => imp.click() }, 'Importer (Excel ou CSV)'), imp] : []),
      h('button', { onclick: () => download('produits.csv', toCSV(rows.map((p) => ({ espece: p.nom, categorie: p.categorie, secteur: nomSecteur(p.secteur_id), variete: p.variete, prix: p.prix, stock: p.stock, description: p.description, lien_photo: p.image_url, visible: p.actif ? 'oui' : 'non' })))) }, 'Exporter CSV')),
    dataTable('produits', colsF, rows, { actif: 'oui' }));
}

// ---------- STOCK ----------
async function stock(box) {
  let rows = must(await sb.from('produits').select('*').order('categorie').order('nom'));
  await chargerSecteurs(); if (estBtsa2()) rows = rows.filter(peutProduit);
  const mv = must(await sb.from('mouvements_stock').select('created_at,delta,motif,produits(nom,variete),profiles(prenom,nom)').order('created_at', { ascending: false }).limit(500));
  const adj = async (p, sign) => { const q = parseInt(prompt(`${sign > 0 ? 'Ajouter' : 'Retirer'} combien de ${libP(p)} ?`) || '0'); if (!q) return;
    const m = prompt('Motif (production, perte, vente directe…)', sign > 0 ? 'production' : 'perte'); if (m === null) return; const { error } = await sb.rpc('ajuster_stock', { p_produit: p.id, p_delta: sign * q, p_motif: m }); if (error) alert(error.message); else show(); };
  const cols = [
    { key: 'nom', label: 'Espèce' }, { key: 'variete', label: 'Variété', get: (p) => p.variete || '' }, { key: 'categorie', label: 'Catégorie', type: 'select' },
    { key: 'stock', label: 'Stock dispo', type: 'num', render: (p) => h('span', { class: p.stock <= 5 ? 'low' : '' }, p.stock) },
    { key: 'actif', label: 'Visible', type: 'select', get: (p) => (p.actif ? 'oui' : 'non'), render: peutEcrireProduits() ? visibleBox : undefined },
    { key: 'act', label: '', sort: false, filter: false, render: (p) => h('span', {}, h('button', { onclick: () => adj(p, 1) }, '+ Entrée'), h('button', { onclick: () => adj(p, -1) }, '− Sortie')) }];
  const mcols = [
    { key: 'd', label: 'Date', get: (m) => m.created_at, render: (m) => new Date(m.created_at).toLocaleString('fr-FR') },
    { key: 'p', label: 'Produit', get: (m) => (m.produits ? libP(m.produits) : '') }, { key: 'delta', label: 'Δ', type: 'num' },
    { key: 'motif', label: 'Motif' }, { key: 'par', label: 'Par', get: (m) => (m.profiles ? `${m.profiles.prenom} ${m.profiles.nom}` : 'client (web)') }];
  box.replaceChildren(h('div', { class: 'bar' }, h('button', { onclick: () => download('stock.csv', toCSV(rows.map((p) => ({ espece: p.nom, variete: p.variete, categorie: p.categorie, stock: p.stock, visible: p.actif ? 'oui' : 'non' })))) }, 'Exporter CSV')),
    dataTable('stock', cols, rows, { actif: 'oui' }), h('h2', {}, 'Mouvements de stock'), dataTable('mouvements', mcols, mv));
}

// ---------- RETRAITS (canal + date) ----------
async function creneauxView(box) {
  const canaux = must(await sb.from('canaux').select('*').order('nom'));
  const rows = must(await sb.from('creneaux').select('id,date,heure_debut,heure_fin,libelle,capacite,actif,prive,canaux(nom)').order('date', { ascending: false }).limit(100));
  const f = h('form', { class: 'panel', onsubmit: async (e) => { e.preventDefault(); const d = Object.fromEntries(new FormData(f));
    const { error } = await sb.from('creneaux').insert({ canal_id: d.canal, date: d.date, libelle: d.libelle?.trim() || null, capacite: d.capacite ? +d.capacite : null, prive: !!d.prive, heure_debut: d.hd || null, heure_fin: d.hf || null }); if (error) alert(error.message); else show(); } },
    h('h2', {}, 'Nouveau retrait'), h('div', { class: 'cols' }, h('label', {}, 'Canal', h('select', { name: 'canal' }, canaux.map((c) => h('option', { value: c.id }, c.nom)))),
      h('label', {}, 'Date', h('input', { name: 'date', type: 'date', required: true })), h('label', {}, 'Heure de début (facultatif)', h('input', { name: 'hd', type: 'time' })), h('label', {}, 'Heure de fin (facultatif)', h('input', { name: 'hf', type: 'time' })), h('label', {}, 'Nom (facultatif, ex. CSE Dupont)', h('input', { name: 'libelle', maxlength: 60 })), h('label', { style: 'flex-direction:row;align-items:center;gap:8px' }, h('input', { name: 'prive', type: 'checkbox' }), 'Vente privée (visible uniquement avec un lien, ex. CSE)'), h('label', {}, 'Nb max de commandes (vide = illimité)', h('input', { name: 'capacite', type: 'number', min: 1 }))), h('button', { class: 'pri' }, 'Ajouter'));
  const hres = (r) => r.heure_debut ? r.heure_debut.slice(0, 5) + (r.heure_fin ? '–' + r.heure_fin.slice(0, 5) : '') : '';
  const chk = (r) => h('input', { type: 'checkbox', checked: r.actif, 'aria-label': 'Visible sur la boutique', onchange: async (e) => { await sb.from('creneaux').update({ actif: e.target.checked }).eq('id', r.id); } });
  const btns = (r) => [r.prive && h('button', { onclick: () => lienPrive(r.id) }, 'Copier le lien'), estProf() && h('button', { class: 'bad', onclick: async () => { if (!confirm('Supprimer ce retrait ?')) return; const { error } = await sb.rpc('supprimer_retrait', { p_id: r.id }); if (error) alert(error.message); else show(); } }, 'Suppr.')];
  const carte = (r) => h('article', { class: 'cc rc' },
    h('div', { class: 'cc-top' }, h('b', { class: 'cc-nom' }, (jr => jr.charAt(0).toUpperCase() + jr.slice(1))(new Date(r.date + 'T12:00:00').toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }))), r.prive && h('span', { class: 'badge val' }, '🔒 Privée')),
    h('div', { class: 'cc-ret' }, `📍 ${r.canaux.nom}`, r.libelle ? ` – ${r.libelle}` : '', hres(r) ? h('br') : '', hres(r) ? `🕒 ${hres(r)}` : ''),
    h('div', { class: 'mut' }, `Places : ${r.capacite ?? 'illimitées'}`),
    h('label', { class: 'rc-vis' }, chk(r), h('span', {}, 'Visible sur la boutique')),
    h('div', { class: 'cc-act' }, btns(r)));
  const phone = matchMedia('(max-width:700px)').matches;
  box.replaceChildren(phone ? h('details', { class: 'fold' }, h('summary', {}, '＋ Nouveau retrait'), f) : f,
    h('div', { class: 'scroll rtx' }, h('table', {}, h('tr', {}, ['Date', 'Heure', 'Canal', 'Nom', 'Max', 'Visible', ''].map((x) => h('th', {}, x))),
      rows.map((r) => h('tr', {}, h('td', {}, r.date), h('td', {}, hres(r)), h('td', {}, r.canaux.nom), h('td', {}, (r.libelle || '') + (r.prive ? ' 🔒 privée' : '')), h('td', {}, r.capacite ?? '∞'), h('td', {}, chk(r)), h('td', {}, btns(r)))))),
    h('div', { class: 'cmd-c' }, rows.map(carte)));
}


// ---------- CANAUX DE VENTE (professeurs) ----------
async function canauxView(box) {
  const rows = must(await sb.from('canaux').select('*').order('nom'));
  const msg = h('p', { class: 'err' });
  const f = h('form', { class: 'panel', onsubmit: async (e) => {
    e.preventDefault(); const nom = f.nom.value.trim(); if (!nom) return;
    const { error } = await sb.from('canaux').insert({ nom });
    if (error) { msg.textContent = error.code === '23505' ? 'Ce canal existe déjà.' : error.message; return; }
    notif('Canal ajouté'); show(); } },
    h('h2', {}, 'Nouveau canal de vente'),
    h('p', { class: 'mut' }, 'Un canal = un lieu ou un type de vente (marché, magasin partenaire, comité d\'entreprise…). Il devient disponible pour créer des retraits et à la caisse.'),
    h('label', {}, 'Nom du canal', h('input', { name: 'nom', required: true, maxlength: 60, placeholder: 'ex. Marché de Romans' })), msg, h('button', { class: 'pri' }, 'Ajouter'));
  const ligne = (c) => h('tr', {}, h('td', {}, c.nom), h('td', {},
    h('button', { onclick: async () => { const n = prompt('Nouveau nom du canal :', c.nom); if (!n || !n.trim() || n.trim() === c.nom) return;
      const { error } = await sb.from('canaux').update({ nom: n.trim() }).eq('id', c.id); if (error) { notif(error.message); return; } notif('Canal renommé'); show(); } }, 'Renommer'),
    h('button', { class: 'bad', onclick: async () => { if (!confirm(`Supprimer le canal « ${c.nom} » ?`)) return;
      const { error } = await sb.from('canaux').delete().eq('id', c.id);
      if (error) { notif(error.code === '23503' ? 'Impossible : ce canal est déjà utilisé par des retraits ou des ventes. Renommez-le plutôt.' : error.message); return; }
      notif('Canal supprimé'); show(); } }, 'Supprimer')));
  box.replaceChildren(f, h('div', { class: 'scroll' }, h('table', {}, h('tr', {}, ['Canal', ''].map((x) => h('th', {}, x))), rows.map(ligne))),
    h('p', { class: 'mut' }, 'Google Sheet : les 5 premiers canaux (Marché, Super U, CSE, Magasin du lycée, Vente interne) ont leur colonne ; tous les autres sont regroupés dans « Autres canaux ».'));
}

// ---------- CLIENTS (profs + élèves) ----------
async function clients(box) {
  const rows = must(await sb.from('clients').select('*').order('created_at', { ascending: false }));
  const camp = Object.fromEntries(((await sb.from('vue_clients_campagnes').select('*')).data || []).map((r) => [r.client_id, r]));
  for (const c of rows) { c.campagnes = camp[c.id]?.campagnes || ''; c.nb = camp[c.id]?.nb_commandes || 0; }
  const annees = [...new Set(rows.flatMap((c) => c.campagnes.split(', ').filter(Boolean)))].sort();
  const effacer = async (c) => {
    if (!confirm(`Effacer la fiche de ${c.prenom} ${c.nom} ?\n\n${c.nb ? 'Ses commandes sont conservées sans donnée personnelle (fiche anonymisée).' : 'La fiche est supprimée.'}`)) return;
    const { data, error } = await sb.rpc('effacer_client', { p_id: c.id });
    if (error) { notif(error.message); return; }
    noter(data === 'supprime' ? 'Fiche client supprimée' : 'Fiche client anonymisée', `${c.prenom} ${c.nom}`); notif(data === 'supprime' ? 'Fiche supprimée' : 'Fiche anonymisée'); show();
  };
  const cols = [
    { key: 'nom', label: 'Nom', get: (c) => `${c.prenom} ${c.nom}` }, { key: 'email', label: 'E-mail' }, { key: 'tel', label: 'Tél', get: (c) => c.tel || '' },
    { key: 'rep', label: 'Réponses au questionnaire', get: (c) => repTexte(c) },
    { key: 'campagnes', label: 'Campagnes' }, { key: 'nb', label: 'Commandes', get: (c) => c.nb },
    estProf() && { key: 'act', label: '', sort: false, filter: false, render: (c) => h('button', { class: 'bad', onclick: () => effacer(c) }, 'Effacer') }].filter(Boolean);
  const sel = h('select', {}, h('option', { value: '' }, 'Toutes les campagnes'), ...annees.map((y) => h('option', { value: y }, 'Campagne ' + y + ' (sept. ' + (y - 1) + ' à août ' + y + ')')));
  const bulk = estProf() && h('div', { class: 'panel' }, h('h2', { style: 'margin-top:0' }, 'Effacer des clients en une fois'),
    h('p', { class: 'mut' }, 'Efface les commandes de la campagne choisie ET les clients qui n’ont plus aucune commande. Un client qui a aussi commandé pendant une autre campagne est conservé, avec ses autres commandes. Les stocks et l’historique des mouvements ne changent pas.'),
    h('div', { class: 'bar' }, sel, h('button', { class: 'bad', onclick: async () => {
      const lib = sel.value ? 'la campagne ' + sel.value : 'TOUTES les campagnes';
      if (prompt(`Les commandes de ${lib} seront supprimées définitivement, ainsi que les clients qui n’auront plus de commande.\n\nTapez EFFACER pour confirmer.`) !== 'EFFACER') return;
      const { data, error } = await sb.rpc('effacer_clients_campagne', { p_campagne: sel.value ? +sel.value : null });
      if (error) { notif(error.message); return; }
      noter('Commandes et clients supprimés', lib, `${data.commandes} commande(s), ${data.clients} client(s)`); notif(`${data.commandes} commande(s) et ${data.clients} client(s) supprimés`); show();
    } }, 'Effacer clients et commandes')));
  box.replaceChildren(h('div', { class: 'bar' }, h('button', { onclick: () => download('clients.csv', toCSV(rows.map(({ id, consentement, ...r }) => r))) }, 'Exporter CSV')), bulk || '', dataTable('clients', cols, rows));
}

// ---------- SUIVI ÉLÈVES ----------
async function suivi(box) {
  const rows = must(await sb.from('vue_suivi_eleves').select('*').order('nom'));
  box.replaceChildren(h('div', { class: 'scroll' }, h('table', {}, h('tr', {}, ['Nom', 'Actif', 'Commandes validées', 'Commandes préparées', 'CA validé', 'Mouvements de stock'].map((x) => h('th', {}, x))),
    rows.map((r) => h('tr', {}, h('td', {}, `${r.prenom} ${r.nom}` + (r.supprime ? ' (compte supprimé)' : '')), h('td', {}, r.actif ? 'oui' : 'non'), h('td', {}, r.commandes_validees), h('td', {}, r.commandes_preparees), h('td', {}, eur(r.ca_valide)), h('td', {}, r.mouvements_stock))))));
}

// ---------- COMPTES (profs) ----------
async function gerer(body) {
  let qui = body.user_id || '';   // nom lisible du compte concerné, pris avant l'action (le compte peut être supprimé ensuite)
  if (body.user_id) { try { const c = (await sb.from('profiles').select('prenom,nom,role').eq('id', body.user_id).maybeSingle()).data; if (c) qui = `${c.prenom || ''} ${c.nom || ''} (${ROLE[c.role] || c.role})`.trim(); } catch {} }
  const { data, error } = await sb.functions.invoke('manage-user', { body });
  if (error) { let m = error.message; try { const j = await error.context.json(); if (j.error) m = j.error; } catch {} throw new Error(m); }
  if (data?.error) throw new Error(data.error);
  const J = { update: ['Compte modifié', qui, `${body.prenom || ''} ${body.nom || ''}, rôle ${body.role || ''}`], reset_password: ['Mot de passe réinitialisé', qui], delete: ['Compte supprimé ou archivé', qui], purge_eleves: ['Comptes élèves supprimés', '', `${data?.supprimes ?? '?'} supprimé(s), ${data?.archives ?? '?'} anonymisé(s)`] }[body.action];
  if (J) noter(J[0], J[1] || '', J[2] || '');
  return data;
}
function dialogue(titre, contenu, actions) {
  const dlg = h('dialog'); const close = () => { dlg.close(); dlg.remove(); };
  dlg.append(h('h2', { style: 'margin-top:0' }, titre), contenu, h('div', { class: 'bar', style: 'margin-top:12px' }, actions(close), h('button', { type: 'button', onclick: close }, 'Fermer')));
  document.body.append(dlg); dlg.showModal(); return close;
}
function editCompte(r, email) {
  const prenom = h('input', { value: r.prenom || '' }), nom = h('input', { value: r.nom || '' }), mail = h('input', { type: 'email', value: email || '' }),
    role = h('select', { disabled: r.id === me.id || (!estAdmin() && !STUD.includes(r.role)) }, ROLES_CHOIX().map(([v, l]) => h('option', { value: v, selected: r.role === v }, l))), msg = h('p', { class: 'err' });
  dialogue(`Modifier ${r.prenom} ${r.nom}`, h('div', {}, h('label', {}, 'Prénom', prenom), h('label', {}, 'Nom', nom), h('label', {}, 'E-mail (identifiant de connexion)', mail), h('label', {}, 'Rôle', role), msg),
    (close) => h('button', { class: 'pri', onclick: async (e) => { e.target.disabled = true; msg.textContent = '';
      try { await gerer({ action: 'update', user_id: r.id, prenom: prenom.value, nom: nom.value, email: mail.value, role: role.value }); close(); show(); } catch (x) { msg.textContent = x.message; e.target.disabled = false; } } }, 'Enregistrer'));
}
function mdpCompte(r) {
  const pw = h('input', { type: 'password', placeholder: 'Laisser vide pour en générer un automatiquement', autocomplete: 'new-password' }), pw2 = h('input', { type: 'password', placeholder: 'Retapez le mot de passe', autocomplete: 'new-password' }), res = h('div');
  dialogue(`Nouveau mot de passe — ${r.prenom} ${r.nom}`, h('div', {}, h('p', { class: 'mut' }, 'L\'ancien mot de passe sera remplacé immédiatement. Si vous en choisissez un, il n\'est pas réaffiché ; si vous laissez vide, le site en génère un et l\'affiche une seule fois.'),
      h('label', {}, 'Nouveau mot de passe (8 caractères minimum)', pw), h('label', {}, 'Confirmer le mot de passe', pw2), res),
    () => h('button', { class: 'pri', onclick: async (e) => { res.replaceChildren();
      if ((pw.value || pw2.value) && pw.value !== pw2.value) { res.replaceChildren(h('p', { class: 'err', role: 'alert' }, 'Les deux mots de passe ne sont pas identiques.')); return; }
      if (pw.value && pw.value.length < 8) { res.replaceChildren(h('p', { class: 'err', role: 'alert' }, 'Mot de passe trop court (8 caractères minimum).')); return; }
      e.target.disabled = true; const choisi = !!pw.value;
      try { const d = await gerer({ action: 'reset_password', user_id: r.id, password: pw.value }); pw.value = pw2.value = '';
        res.replaceChildren(choisi ? h('p', { class: 'ok' }, 'Mot de passe modifié. Il n\'est pas affiché : communiquez-le à la personne.') : h('div', {}, h('p', { class: 'ok' }, 'Mot de passe généré. À communiquer maintenant (affiché une seule fois) :'), h('p', { class: 'big', style: 'font-family:monospace;user-select:all' }, d.password))); }
      catch (x) { res.replaceChildren(h('p', { class: 'err' }, x.message)); e.target.disabled = false; } } }, 'Changer le mot de passe'));
}
async function supprCompte(r) {
  if (!confirm(`Supprimer le compte de ${r.prenom} ${r.nom} ?\n\nLa personne ne pourra plus se connecter. Si elle a déjà fait des commandes, des ventes ou des mouvements de stock, son nom reste affiché sur ceux-ci.`)) return;
  try { const d = await gerer({ action: 'delete', user_id: r.id }); alert(d.conserve ? 'Compte supprimé : la personne ne peut plus se connecter. Son nom reste sur ses ventes, préparations et mouvements de stock.' : 'Compte supprimé.'); show(); } catch (x) { alert(x.message); }
}
async function comptes(box, keep) {
  const rows = must(await sb.from('profiles').select('*').eq('supprime', false).order('role').order('nom'));
  let emails = {}, emailErr = ''; try { emails = (await gerer({ action: 'list' })).emails || {}; } catch (x) { emailErr = 'E-mails indisponibles (fonction manage-user non déployée ?) : ' + x.message; }
  const ta = h('textarea', { rows: 6, style: 'width:100%', placeholder: 'Un compte par ligne (le rôle se choisit au-dessus) :\nprénom;nom;email\nLéa;Martin;lea.martin@exemple.fr' });
  const role = h('select', {}, ROLES_CHOIX().map(([v, l]) => h('option', { value: v }, l)));
  const res = h('div', {}, ...(keep || []));
  const go = async () => {
    const users = ta.value.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => { const [prenom, nom, email] = l.split(/[;,\t]/).map((x) => x.trim()); return { prenom, nom, email, role: role.value }; });
    if (!users.length) return; res.textContent = 'Création…';
    const { data, error } = await sb.functions.invoke('create-user', { body: { users } });
    if (error) { res.replaceChildren(h('p', { class: 'err' }, await fnError(error))); return; }
    const l = data.results;
    noter('Comptes créés', role.value === 'prof' ? 'professeurs' : 'élèves', l.filter((r) => !r.error).map((r) => r.email).join(', '));
    const out = [h('p', { class: 'ok' }, 'À imprimer / copier maintenant : les mots de passe ne seront plus affichés.'),
      h('table', {}, h('tr', {}, ['Nom', 'E-mail', 'Mot de passe / erreur'].map((x) => h('th', {}, x))), l.map((r) => h('tr', {}, h('td', {}, `${r.prenom || ''} ${r.nom || ''}`), h('td', {}, r.email), h('td', { class: r.error ? 'err' : '' }, r.error || r.password)))),
      h('button', { onclick: () => download('comptes.csv', toCSV(l.map((r) => ({ prenom: r.prenom, nom: r.nom, email: r.email, mot_de_passe: r.password || '', erreur: r.error || '' })))) }, 'Télécharger CSV')];
    comptes(box, out).catch((x) => res.replaceChildren(h('p', { class: 'err' }, x.message)));
  };
  const cols = [
    { key: 'nom', label: 'Nom', get: (r) => `${r.prenom || ''} ${r.nom || ''}`.trim() }, { key: 'email', label: 'E-mail', get: (r) => emails[r.id] || '' },
    { key: 'role', label: 'Rôle', type: 'select', get: (r) => ROLE[r.role] || r.role },
    { key: 'actif', label: 'Actif', type: 'select', get: (r) => (r.actif ? 'oui' : 'non'), render: (r) => h('input', { type: 'checkbox', checked: r.actif, disabled: r.id === me.id, onchange: async (e) => { const { error } = await sb.from('profiles').update({ actif: e.target.checked }).eq('id', r.id); if (error) alert(error.message); else r.actif = e.target.checked; } }) },
    { key: 'act', label: '', sort: false, filter: false, render: (r) => (!STUD.includes(r.role) && !estAdmin() && r.id !== me.id ? h('span', { class: 'mut' }, 'réservé à l\'admin') : h('span', {}, h('button', { onclick: () => editCompte(r, emails[r.id]) }, 'Modifier'), h('button', { onclick: () => mdpCompte(r) }, 'Mot de passe'), r.id !== me.id && h('button', { class: 'bad', onclick: () => supprCompte(r) }, 'Supprimer'))) }];
  box.replaceChildren(h('div', { class: 'panel' }, h('h2', {}, 'Créer des comptes en lot'), h('div', { class: 'bar' }, role), ta, h('div', { class: 'bar' }, h('button', { class: 'pri', onclick: go }, 'Créer les comptes')), res),
    emailErr && h('p', { class: 'err' }, emailErr), dataTable('comptes', cols, rows));
}
// ---------- FIN DE CAMPAGNE (profs) ----------
async function sauvegarde() {
  const jour = new Date().toISOString().slice(0, 10), fichiers = [];
  const dl = (nom, rows) => { if (rows.length) fichiers.push({ name: `${nom}.csv`, text: toCSV(rows) }); };
  const cmd = must(await sb.from('commandes').select('created_at,statut,total,total_final,substitution,paye,moyen_paiement,paye_at,commentaire_prep,clients(prenom,nom,email),creneaux(date,canaux(nom))').limit(20000));
  dl('commandes', cmd.map((r) => ({ date: r.created_at, client: `${r.clients.prenom} ${r.clients.nom}`, email: r.clients.email, canal: r.creneaux.canaux.nom, retrait: r.creneaux.date, statut: r.statut, total: r.total, total_final: r.total_final ?? '', paye: r.paye ? 'oui' : 'non', moyen: MOYEN[r.moyen_paiement] || '', commentaire: r.commentaire_prep || '' })));
  const vc = must(await sb.from('ventes_caisse').select('created_at,paiement,remise,total,annulee,canaux(nom),profiles(prenom,nom)').limit(50000));
  dl('ventes_caisse', vc.map((r) => ({ date: r.created_at, eleve: r.profiles ? `${r.profiles.prenom} ${r.profiles.nom}` : '', canal: r.canaux?.nom || '', paiement: r.paiement, remise: r.remise, total: r.total, annulee: r.annulee ? 'oui' : '' })));
  const mv = must(await sb.from('mouvements_stock').select('created_at,delta,motif,produits(nom,variete),profiles(prenom,nom)').order('created_at').limit(100000));
  dl('mouvements_stock', mv.map((r) => ({ date: r.created_at, produit: r.produits ? libP(r.produits) : '', delta: r.delta, motif: r.motif, par: r.profiles ? `${r.profiles.prenom} ${r.profiles.nom}` : 'client (web)' })));
  const pr = must(await sb.from('produits').select('nom,variete,categorie,prix,stock,actif'));
  dl('produits', pr.map((p) => ({ espece: p.nom, variete: p.variete, categorie: p.categorie, prix: p.prix, stock: p.stock, visible: p.actif ? 'oui' : 'non' })));
  dl('clients', must(await sb.from('clients').select('prenom,nom,email,tel,age,csp,reponses,created_at')).map((c) => ({ ...c, reponses: repTexte(c) })));
  dl('suivi_eleves', must(await sb.from('vue_suivi_eleves').select('*')));
  fichiers.push({ name: 'LISEZMOI.txt', text: `Sauvegarde Plants du lycée du ${jour}\r\n\r\nChaque fichier .csv s'ouvre avec Excel ou LibreOffice (séparateur point-virgule, encodage UTF-8).\r\nFichiers : ${fichiers.map((f) => f.name).join(', ')}.\r\nContient des données personnelles (clients) : à conserver en lieu sûr et à ne pas diffuser.\r\n` });
  downloadBlob(`sauvegarde_plants_${jour}.zip`, zipBlob(fichiers));
  noter('Sauvegarde téléchargée', `sauvegarde_plants_${jour}.zip`, fichiers.length + ' fichier(s)');
}
async function syncAvant() {
  const { data, error } = await sb.functions.invoke('sync-sheet', { body: {} });
  if (error || data?.error) return confirm('La mise à jour du Google Sheet a échoué (' + (data?.error || error.message) + ').\n\nContinuer quand même ? Les chiffres de la campagne ne seront plus récupérables.');
  return true;
}
async function campagne(box) {
  const demander = (mot) => prompt(`Action irréversible. Tapez ${mot} pour confirmer`) === mot;
  const sortie = h('p', { class: 'ok' }), erreur = (x) => { sortie.className = 'err'; sortie.textContent = x.message; notif(x.message); sortie.scrollIntoView({ block: 'center' }); };
  const ok = (t) => { sortie.className = 'ok'; sortie.textContent = t; };
  const btn = (label, fn, cls = 'bad') => h('button', { class: cls, onclick: async (e) => { e.target.disabled = true; try { await fn(); } catch (x) { erreur(x); } e.target.disabled = false; } }, label);
  box.replaceChildren(
    h('div', { class: 'panel' }, h('h2', { style: 'margin-top:0' }, 'Fin de campagne'),
      h('p', {}, 'Le changement d\'année est automatique : une campagne va de septembre à août (production en automne, ventes au printemps). Les nouveaux stocks et ventes comptent tout de suite pour la campagne suivante, et le Google Sheet crée tout seul l\'onglet de la nouvelle année. Il n\'y a rien à régler.'),
      h('p', { class: 'mut' }, 'Avant toute suppression : la mise à jour du Google Sheet est lancée automatiquement, et une sauvegarde CSV peut être téléchargée.'),
      h('div', { class: 'bar' }, btn('Télécharger la sauvegarde (ZIP)', async () => { await sauvegarde(); ok('Sauvegarde téléchargée : un seul fichier ZIP contenant tous les CSV.'); }, 'pri'),
        btn('Dégeler le Google Sheet', async () => { const { error } = await sb.rpc('degeler_sheet'); if (error) throw error; noter('Google Sheet dégelé'); ok('Google Sheet dégelé : il se remet à jour à partir des données actuelles (dans la minute).'); }, '')),
      h('p', { class: 'mut' }, 'Quand une suppression est faite pendant la campagne en cours (essais, tests), le Google Sheet de cette campagne est figé pour ne pas perdre ses chiffres. « Dégeler » le remet à jour normalement. À ne pas utiliser en vraie fin de campagne : l\'année suivante s\'ouvre toute seule en septembre.')),
    h('div', { class: 'panel' }, h('h2', { style: 'margin-top:0' }, 'Élèves'),
      h('p', { class: 'mut' }, 'Désactiver : plus de connexion possible, historique conservé. Supprimer : comptes effacés ; ceux qui ont un historique sont anonymisés (« Ancien élève ») et bloqués.'),
      h('div', { class: 'bar' },
        btn('Désactiver tous les élèves', async () => { if (!confirm('Désactiver TOUS les comptes élèves ?')) return; const { data, error } = await sb.rpc('archiver_eleves'); if (error) throw error; noter('Tous les élèves désactivés', '', data + ' compte(s)'); ok(data + ' compte(s) désactivé(s).'); }),
        btn('Supprimer tous les comptes élèves', async () => { if (!demander('SUPPRIMER')) return; const d = await gerer({ action: 'purge_eleves' }); ok(`${d.supprimes} compte(s) supprimé(s), ${d.archives} anonymisé(s).`); }))),
    h('div', { class: 'panel' }, h('h2', { style: 'margin-top:0' }, 'Commandes et ventes'),
      h('p', { class: 'mut' }, 'Supprime toutes les commandes en ligne et toutes les ventes de caisse (le catalogue, le stock et les fiches clients restent). Refusé s\'il reste des commandes non retirées ou des virements à recevoir.'),
      btn('Supprimer toutes les commandes et ventes', async () => { if (!demander('SUPPRIMER')) return; if (!(await syncAvant())) return; const { data, error } = await sb.rpc('purger_commandes'); if (error) throw error; noter('Commandes et ventes supprimées', '', `${data.commandes} commande(s), ${data.ventes_caisse} vente(s) de caisse`); ok(`${data.commandes} commande(s) et ${data.ventes_caisse} vente(s) de caisse supprimées.`); })),
    h('div', { class: 'panel' }, h('h2', { style: 'margin-top:0' }, 'Tout supprimer et repartir à zéro'),
      h('p', { class: 'mut' }, 'Supprime les commandes, les ventes, tout le catalogue et le stock, les retraits et les comptes élèves. Sont conservés : les comptes professeurs, les canaux de vente et les fiches clients. Une sauvegarde CSV est téléchargée avant, et le Google Sheet est mis à jour.'),
      btn('Tout supprimer — nouvelle campagne', async () => {
        if (!demander('NOUVELLE CAMPAGNE')) return;
        if (!(await syncAvant())) return;
        await sauvegarde();
        const { data, error } = await sb.rpc('nouvelle_campagne'); if (error) throw error;
        noter('NOUVELLE CAMPAGNE : tout supprimé', '', `${data.commandes} commande(s), ${data.ventes_caisse} vente(s), ${data.produits} produit(s)`);
        const d = await gerer({ action: 'purge_eleves' });
        ok(`Terminé : ${data.commandes} commande(s), ${data.ventes_caisse} vente(s), ${data.produits} produit(s) supprimés ; ${d.supprimes} compte(s) élève supprimé(s), ${d.archives} anonymisé(s).`); })),
    sortie);
}
start();

// ---------- STRUCTURE (qui vend : lycée, association ou entreprise) ----------
async function structureView(box) {
  const S = must(await sb.rpc('lire_structure')) || {};
  const CH = [['nom', 'Nom de la structure', 'lae'], ['forme', 'Forme juridique (SAS, SARL, SCOP…)', 'e'], ['adresse', 'Adresse', 'lae'], ['email', 'E-mail de contact', 'lae'], ['telephone', 'Téléphone', 'lae'],
    ['representant', 'Directeur·rice de la publication (chef d’établissement, président·e ou gérant·e)', 'lae'], ['siret', 'SIRET', 'ae'], ['rna', 'N° RNA (association)', 'a'], ['tva', 'N° de TVA ou « non assujettie »', 'e'],
    ['capital', 'Capital social', 'e'], ['rcs', 'Ville du RCS', 'e'], ['mediateur', 'Médiateur de la consommation (nom et coordonnées)', 'lae'], ['assurance', 'Assurance responsabilité civile', 'lae'],
    ['equipe', 'Présentation de l’équipe (affichée dans les mentions)', 'lae'], ['partenaire', 'Établissement partenaire (laisser vide si aucun)', 'ae'], ['conservation', 'Durée de conservation des données', 'lae'],
    ['hebergement', 'Région d’hébergement Supabase (ex. UE – Francfort)', 'lae'], ['prix', 'Mention sur les prix (ex. « Prix TTC » ou « Non soumis à TVA »)', 'lae'], ['transfert', 'Garanties de transfert hors UE (ex. clauses contractuelles types)', 'lae']];
  const type = h('select', {}, h('option', { value: 'lycee' }, 'Le lycée (les paiements entrent par le lycée)'), h('option', { value: 'association' }, 'Une association'), h('option', { value: 'entreprise' }, 'Une entreprise'));
  type.value = S.type || 'lycee';
  const inputs = Object.fromEntries(CH.map(([k]) => [k, h('input', { value: S[k] || '', maxlength: 300 })]));
  const t = { lycee: 'l', association: 'a', entreprise: 'e' };
  const msg = h('p');
  const grid = h('div', { class: 'cols' });
  const draw = () => grid.replaceChildren(...CH.filter(([, , w]) => w.includes(t[type.value])).map(([k, l]) => h('label', {}, l, inputs[k])));
  type.onchange = draw; draw();
  const save = h('button', { class: 'pri', onclick: async () => {
    save.disabled = true; msg.className = ''; msg.textContent = '';
    const p = { type: type.value }; for (const [k] of CH) p[k] = inputs[k].value;
    const { error } = await sb.rpc('modifier_structure', { p });
    save.disabled = false;
    if (error) { msg.className = 'err'; msg.textContent = error.message; return; }
    msg.className = 'ok'; msg.textContent = 'Enregistré. Les mentions légales, la case de consentement et les e-mails utilisent ces informations.';
  } }, 'Enregistrer');
  box.replaceChildren(h('div', { class: 'panel' }, h('h2', { style: 'margin-top:0' }, 'Structure qui vend les plants'),
    h('p', { class: 'mut' }, 'Aujourd’hui l’argent entre par le lycée. Les mentions légales sont un texte type : faites-les relire par la direction ou un juriste avant l’ouverture au public. Quand une association ou une entreprise sera créée, changez le type et remplissez ses informations : tout le site s’adapte (mentions légales, consentement client, signature des e-mails).'),
    h('label', {}, 'Qui vend ?', type), grid, h('div', { class: 'bar', style: 'margin-top:12px;align-items:center' }, save, h('a', { href: 'mentions.html', target: '_blank' }, 'Voir les mentions légales')), msg));
}

function lienPrive(id) {
  const url = new URL('index.html?vente=' + id, location.href).href;
  (navigator.clipboard ? navigator.clipboard.writeText(url) : Promise.reject()).then(() => alert('Lien copié :\n' + url), () => prompt('Copiez ce lien :', url));
}

// ---------- JOURNAL (professeurs) ----------
async function journalView(box) {
  const { data, error } = await sb.from('journal').select('*').order('created_at', { ascending: false }).limit(3000);
  if (error) { box.replaceChildren(h('p', { class: 'err' }, 'Journal indisponible (migration 29 exécutée ?) : ' + error.message)); return; }
  const rows = data.map((r) => ({ ...r, quand: new Date(r.created_at).toLocaleString('sv-SE', { timeZone: 'Europe/Paris' }).slice(0, 16) }));
  const cols = [
    { key: 'quand', label: 'Date et heure' },
    { key: 'acteur', label: 'Qui', type: 'select' },
    { key: 'action', label: 'Action', type: 'select' },
    { key: 'objet', label: 'Concerne', get: (r) => r.objet || '' },
    { key: 'detail', label: 'Détail', get: (r) => r.detail || '' }];
  box.replaceChildren(
    h('p', { class: 'mut' }, 'Journal d\u2019activité : qui a fait quoi, et quand (prix, produits, canaux, catégories, retraits, commandes, comptes, fin de campagne, sauvegardes). Non modifiable. Les ' + rows.length + ' dernières actions sont affichées. Les mouvements de stock et les ventes de caisse ont leur propre historique (onglets Stock et Ventes caisse).'),
    h('div', { class: 'bar' }, h('button', { onclick: () => download('journal.csv', toCSV(rows.map((r) => ({ date: r.created_at, qui: r.acteur, action: r.action, concerne: r.objet, detail: r.detail })))) }, 'Exporter CSV')),
    dataTable('journal', cols, rows, {}));
}

// ---------- rôles, questionnaire, ventes des BTSA 2 ----------
const ROLES_CHOIX = () => [['btsa1', 'BTSA 1'], ['btsa2', 'BTSA 2'], ['bachelor', 'Bachelor'], ['prof', 'Professeur'], ['admin', 'Administrateur']].filter(([v]) => estAdmin() || STUD.includes(v) || (v === 'prof' && estProf()));
const repTexte = (c) => { const e = Object.entries(c.reponses || {}); if (e.length) return e.map(([k, v]) => `${k} : ${v}`).join(' · '); return [c.age ? 'Âge : ' + c.age : '', c.csp ? 'CSP : ' + c.csp : ''].filter(Boolean).join(' · '); };

// secteurs (sous-catégories internes) + attribution aux BTSA 2 (Bachelor, professeurs, administrateurs)
async function attribBloc(cats) {
  const bt = must(await sb.from('profiles').select('id,prenom,nom,actif').eq('role', 'btsa2').eq('supprime', false).order('nom'));
  const pc = must(await sb.from('profil_categories').select('profile_id,categorie')), ps = must(await sb.from('profil_secteurs').select('profile_id,secteur_id'));
  const a = new Set([...pc.map((x) => x.profile_id + '|c|' + x.categorie), ...ps.map((x) => x.profile_id + '|s|' + x.secteur_id)]);
  const coche = (b, type, val, libelle) => h('label', { style: 'display:inline-flex;flex-direction:row;gap:4px;align-items:center;margin-right:14px' },
    h('input', { type: 'checkbox', checked: a.has(`${b.id}|${type}|${val}`), onchange: async (e) => {
      const t = type === 'c' ? 'profil_categories' : 'profil_secteurs', cle = type === 'c' ? 'categorie' : 'secteur_id', on = e.target.checked;
      const r = on ? await sb.from(t).insert({ profile_id: b.id, [cle]: val }) : await sb.from(t).delete().eq('profile_id', b.id).eq(cle, val);
      if (r.error) { e.target.checked = !on; notif(r.error.message); return; }
      noter(on ? 'Attribué à un BTSA 2' : 'Retiré à un BTSA 2', `${b.prenom} ${b.nom}`, libelle); notif('Enregistré'); } }), libelle);
  const ligne = (b) => h('tr', {}, h('td', {}, `${b.prenom || ''} ${b.nom || ''}`.trim() + (b.actif ? '' : ' (désactivé)')),
    h('td', {}, cats.map((c) => coche(b, 'c', c.nom, `${c.icone || ''} ${c.nom} (toute la catégorie)`)), SECT.map((s) => coche(b, 's', s.id, `${s.categorie} › ${s.nom}`))));
  // gestion des secteurs
  const smsg = h('p', { class: 'err' });
  const sform = h('form', { class: 'bar', onsubmit: async (e) => { e.preventDefault(); const nom = sform.snom.value.trim(); if (!nom) return;
    const { error } = await sb.from('secteurs').insert({ categorie: sform.scat.value, nom });
    if (error) { smsg.textContent = error.code === '23505' ? 'Ce secteur existe déjà dans cette catégorie.' : error.message; return; } noter('Secteur créé', nom, sform.scat.value); notif('Secteur ajouté'); show(); } },
    h('label', {}, 'Catégorie', h('select', { name: 'scat' }, cats.map((c) => h('option', { value: c.nom }, c.nom)))), h('label', {}, 'Nouveau secteur', h('input', { name: 'snom', required: true, maxlength: 40, placeholder: 'ex. Fleurs 1' })), h('button', { class: 'pri' }, 'Ajouter le secteur'));
  const slist = SECT.map((s) => h('span', { style: 'display:inline-flex;gap:4px;align-items:center;margin:2px 10px 2px 0' }, `${s.categorie} › ${s.nom}`,
    h('button', { 'aria-label': 'Renommer', onclick: async () => { const n = prompt('Nouveau nom du secteur :', s.nom); if (!n || !n.trim() || n.trim() === s.nom) return; const { error } = await sb.from('secteurs').update({ nom: n.trim() }).eq('id', s.id); if (error) return notif(error.message); noter('Secteur renommé', s.nom, '→ ' + n.trim()); show(); } }, '✏️'),
    h('button', { class: 'bad', 'aria-label': 'Supprimer', onclick: async () => { if (!confirm(`Supprimer le secteur « ${s.nom} » ? Ses produits restent dans la catégorie, sans secteur.`)) return; const { error } = await sb.from('secteurs').delete().eq('id', s.id); if (error) return notif(error.message); noter('Secteur supprimé', s.nom, s.categorie); show(); } }, '✕')));
  return h('details', { class: 'panel' }, h('summary', {}, h('b', {}, 'Secteurs et attribution aux BTSA 2')),
    h('p', { class: 'mut' }, 'Un secteur est une sous-catégorie interne (ex. Fleurs 1, Fleurs 2…) : les clients ne voient que la catégorie. Un BTSA 2 ne voit, ne crée et ne modifie que les produits de ses secteurs (ou de ses catégories entières) et ne voit que leurs ventes.'),
    sform, smsg, slist.length ? h('div', {}, slist) : h('p', { class: 'mut' }, 'Aucun secteur pour le moment.'),
    bt.length ? h('div', { class: 'scroll' }, h('table', {}, h('tr', {}, h('th', {}, 'BTSA 2'), h('th', {}, 'Peut gérer')), bt.map(ligne))) : h('p', { class: 'mut' }, 'Aucun compte BTSA 2 pour le moment (onglet Comptes, rôle « BTSA 2 »).'));
}

// mes ventes (BTSA 2) : plants produits / vendus et chiffre d'affaires de ses catégories
async function mesVentesView(box) {
  const maintenant = new Date(), cur = maintenant.getFullYear() + (maintenant.getMonth() >= 8 ? 1 : 0);
  const sel = h('select', { 'aria-label': 'Campagne', onchange: () => charge() }, [cur, cur - 1, cur - 2].map((y) => h('option', { value: y }, 'Campagne ' + y)));
  const out = h('div');
  const charge = async () => {
    const data = must(await sb.rpc('mes_ventes', { p_annee: +sel.value }));
    const m = {}; for (const r of data) { const k = [r.espece, r.variete, r.categorie].join('|'); const o = (m[k] ||= { espece: r.espece, variete: r.variete || '', categorie: r.categorie, produits: 0, vendus: 0, ca: 0 });
      if (r.genre === 'produite') o.produits += Number(r.qte); else { o.vendus += Number(r.qte); o.ca += Number(r.ca); } }
    const rows = Object.values(m).filter((o) => o.produits || o.vendus).map((o) => ({ ...o, ca: Math.round(o.ca * 100) / 100 }));
    const canaux = {}; for (const r of data) if (r.genre === 'vendue') { const c = r.canal || '(sans canal)'; (canaux[c] ||= { canal: c, vendus: 0, ca: 0 }); canaux[c].vendus += Number(r.qte); canaux[c].ca += Number(r.ca); }
    const eur = (x) => x.toLocaleString('fr-FR', { style: 'currency', currency: 'EUR' });
    const tot = rows.reduce((t, o) => ({ v: t.v + o.vendus, ca: t.ca + o.ca }), { v: 0, ca: 0 });
    out.replaceChildren(h('p', {}, h('b', {}, `${tot.v} plant(s) vendu(s) — ${eur(tot.ca)}`), ' (ventes de vos catégories uniquement)'),
      dataTable('mesventes', [{ key: 'espece', label: 'Espèce' }, { key: 'variete', label: 'Variété' }, { key: 'categorie', label: 'Catégorie', type: 'select' },
        { key: 'produits', label: 'Plants produits', type: 'num' }, { key: 'vendus', label: 'Plants vendus', type: 'num' }, { key: 'ca', label: 'CA réalisé', type: 'num', render: (o) => eur(o.ca) }], rows),
      h('h2', {}, 'Par débouché'), dataTable('mesventes_canaux', [{ key: 'canal', label: 'Débouché' }, { key: 'vendus', label: 'Plants vendus', type: 'num' }, { key: 'ca', label: 'CA réalisé', type: 'num', render: (o) => eur(o.ca) }], Object.values(canaux)));
  };
  box.replaceChildren(h('div', { class: 'bar' }, sel), out); await charge();
}

// questionnaire du site : questions libres (texte, nombre, choix), obligatoires ou non ; géré par Bachelor, professeurs, administrateurs
async function questionnaireView(box) {
  const res = await resultatsQuestionnaire();
  if (!estCatalogue()) { box.replaceChildren(res); return; }
  const qs = must(await sb.from('questions').select('*').order('ordre').order('libelle'));
  const TYPES = [['texte', 'Texte libre'], ['nombre', 'Nombre (ex. âge)'], ['choix', 'Choix dans une liste']];
  const renum = async (liste) => { for (let i = 0; i < liste.length; i++) if (liste[i].ordre !== i + 1) { const { error } = await sb.from('questions').update({ ordre: i + 1 }).eq('id', liste[i].id); if (error) throw error; } };
  const bouger = async (i, d) => { const l = [...qs]; const j = i + d; if (j < 0 || j >= l.length) return; [l[i], l[j]] = [l[j], l[i]]; try { await renum(l); noter('Questionnaire : question déplacée', l[j].libelle); show(); } catch (x) { notif(x.message); } };
  const carte = (q, i) => {
    const lib = h('input', { value: q.libelle, maxlength: 120, 'aria-label': 'Question' }), typ = h('select', { 'aria-label': 'Type de réponse' }, TYPES.map(([v, l]) => h('option', { value: v, selected: q.type === v }, l)));
    const opt = h('textarea', { rows: 4, 'aria-label': 'Choix possibles' }, q.options || ''), ob = h('input', { type: 'checkbox', checked: q.obligatoire }), ac = h('input', { type: 'checkbox', checked: q.actif });
    const lopt = h('label', {}, '', opt), maj = () => { lopt.firstChild.textContent = 'Réponses possibles (une par ligne)'; lopt.hidden = typ.value !== 'choix'; }; typ.onchange = maj; maj();
    return h('div', { class: 'panel' }, h('div', { class: 'cols' }, h('label', {}, 'Question', lib), h('label', {}, 'Type de réponse', typ), lopt),
      h('div', { class: 'bar' }, h('label', { style: 'flex-direction:row;gap:6px;align-items:center' }, ob, 'Obligatoire'), h('label', { style: 'flex-direction:row;gap:6px;align-items:center' }, ac, 'Affichée sur le site'),
        h('button', { class: 'pri', onclick: async () => { if (lib.value.trim().length < 2) return notif('Question trop courte');
          const { error } = await sb.from('questions').update({ libelle: lib.value.trim(), type: typ.value, options: typ.value === 'choix' ? opt.value.trim() : (typ.value === 'nombre' ? (q.options || '') : ''), obligatoire: ob.checked, actif: ac.checked }).eq('id', q.id);
          if (error) return notif(error.message); noter('Questionnaire : question modifiée', lib.value.trim(), `${typ.value}${ob.checked ? ', obligatoire' : ''}${ac.checked ? '' : ', masquée'}`); notif('Question enregistrée'); show(); } }, 'Enregistrer'),
        h('button', { onclick: () => bouger(i, -1), disabled: i === 0, 'aria-label': 'Monter' }, '↑'), h('button', { onclick: () => bouger(i, 1), disabled: i === qs.length - 1, 'aria-label': 'Descendre' }, '↓'),
        h('button', { class: 'bad', onclick: async () => { if (!confirm(`Supprimer la question « ${q.libelle} » ? Les réponses déjà données restent enregistrées.`)) return;
          const { error } = await sb.from('questions').delete().eq('id', q.id); if (error) return notif(error.message); noter('Questionnaire : question supprimée', q.libelle); show(); } }, 'Supprimer')));
  };
  const nl = h('input', { name: 'libelle', required: true, maxlength: 120, placeholder: 'ex. Comment avez-vous connu la vente ?' }), nt = h('select', {}, TYPES.map(([v, l]) => h('option', { value: v }, l))), no = h('textarea', { rows: 3, placeholder: 'Une réponse par ligne' });
  const lnew = h('label', { hidden: true }, 'Réponses possibles (une par ligne)', no); nt.onchange = () => { lnew.hidden = nt.value !== 'choix'; no.required = nt.value === 'choix'; };
  const add = h('form', { class: 'panel', onsubmit: async (e) => { e.preventDefault();
    const { error } = await sb.from('questions').insert({ libelle: nl.value.trim(), type: nt.value, options: nt.value === 'choix' ? no.value.trim() : '', ordre: qs.length + 1 });
    if (error) return notif(error.message); noter('Questionnaire : question ajoutée', nl.value.trim()); show(); } },
    h('h2', { style: 'margin-top:0' }, 'Nouvelle question'), h('div', { class: 'cols' }, h('label', {}, 'Question', nl), h('label', {}, 'Type de réponse', nt), lnew), h('button', { class: 'pri' }, 'Ajouter la question'));
  box.replaceChildren(res, h('h2', {}, 'Modifier le questionnaire'), h('p', { class: 'mut' }, 'Ces questions s\u2019affichent dans le panier de la boutique, sous les coordonnées du client. Les réponses restent liées à la commande ; le Google Sheet ne reçoit que des résultats anonymes (nombre de réponses par choix ou par tranche, onglet « Questionnaire »). Pensez à vérifier le texte de consentement (mentions légales) si vous ajoutez des questions sensibles.'),
    ...qs.map(carte), add);
}

// résultats du questionnaire (anonymes) : même contenu que l'onglet « Questionnaire » du Google Sheet
async function resultatsQuestionnaire() {
  const maintenant = new Date(), cur = maintenant.getFullYear() + (maintenant.getMonth() >= 8 ? 1 : 0);
  const sel = h('select', { 'aria-label': 'Campagne', onchange: () => charge() }, [cur, cur - 1, cur - 2].map((y) => h('option', { value: y }, 'Campagne ' + y)));
  const out = h('div'), charge = async () => {
    const { data, error } = await sb.rpc('resultats_questionnaire', { p_annee: +sel.value });
    if (error) { out.replaceChildren(h('p', { class: 'err' }, error.message + ' (migration 32 passée ?)')); return; }
    if (!data.length) { out.replaceChildren(h('p', { class: 'mut' }, 'Aucune réponse pour cette campagne.')); return; }
    const parQ = new Map(); for (const r of data) { if (!parQ.has(r.question)) parQ.set(r.question, []); parQ.get(r.question).push(r); }
    out.replaceChildren(...[...parQ].map(([q, l]) => h('div', { class: 'panel' }, h('b', {}, q), h('table', {}, l.map((r) => { const pct = r.total ? Math.round((100 * r.nb) / r.total) : 0;
      return h('tr', {}, h('td', {}, r.reponse), h('td', { style: 'width:55%' }, h('div', { style: `background:#2e6e3e;height:14px;border-radius:4px;width:${Math.max(pct, 1)}%`, role: 'img', 'aria-label': pct + ' %' })), h('td', {}, `${r.nb} (${pct} %)`)); })))));
  };
  const box = h('div', {}, h('h2', {}, 'Résultats du questionnaire'), h('p', { class: 'mut' }, 'Résultats anonymes : nombre de réponses par choix ou par tranche. Les réponses en texte libre ne sont pas détaillées ici.'), h('div', { class: 'bar' }, sel), out);
  await charge(); return box;
}
