const app = document.getElementById('app'), syncEl = document.getElementById('sync');
let me = null, produits = [], canaux = [], ticket = {}, paiement = 'especes', navCat = null, navEsp = null, recherche = '';
const QK = 'caisse_file', CK = 'caisse_canal', FK = 'caisse_fav';
const getQ = () => { try { return JSON.parse(localStorage.getItem(QK) || '[]'); } catch { return []; } };
const setQ = (q) => { try { localStorage.setItem(QK, JSON.stringify(q)); } catch {} };
const PAY = { especes: 'Espèces', cb: 'Carte' };   // chèques interdits (Trésor public)
let lastErr = '';
const isNet = (e) => !navigator.onLine || /fetch|network|load failed/i.test(e?.message || '');

async function start() {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) return loginView();
  const { data: p } = await sb.from('profiles').select('*').eq('id', session.user.id).maybeSingle();
  if (!p || !p.actif) { app.replaceChildren(h('p', { class: 'err' }, 'Compte non autorisé ou désactivé.')); return; }
  if (p.role === 'btsa2') { document.getElementById('out').hidden = false; document.getElementById('out').onclick = async () => { await sb.auth.signOut(); location.reload(); }; app.replaceChildren(h('p', { class: 'err' }, 'La caisse n’est pas ouverte aux BTSA 2. Utilisez l’espace lycée (Mes produits, Stock, Mes ventes).')); return; }
  me = p; document.getElementById('who').textContent = `${p.prenom} ${p.nom}`; document.getElementById('out').hidden = false; addAccountButton();
  if (!window._al) window._al = autoLogout({ minutes: 60 });
  const { data: pend } = await sb.from('commandes').select('id').eq('prepare_par', p.id).is('prepare_fin', null).eq('statut', 'validee').limit(1);
  if (pend && pend.length) { document.getElementById('out').onclick = async () => { await sb.auth.signOut(); location.reload(); }; app.replaceChildren(h('div', { class: 'prepbanner' }, '⏳ Une préparation de commande est en cours sur votre compte : terminez-la avant d\'utiliser la caisse.'), h('a', { href: 'admin.html', class: 'pri', style: 'display:inline-block;padding:10px 16px;border-radius:12px;background:var(--ac);color:#fff;text-decoration:none' }, 'Aller à la préparation')); return; }
  document.getElementById('out').onclick = async () => { await sb.auth.signOut(); location.reload(); };
  canaux = (await sb.from('canaux').select('*').order('nom')).data || [];
  await loadProduits(); render(); flush(); setInterval(flush, 30000); window.addEventListener('online', flush);
  setInterval(refresh, 20000); document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
}
function loginView() {
  const msg = h('p', { class: 'err' });
  const f = h('form', { class: 'panel', style: 'max-width:380px;margin:auto', onsubmit: async (e) => { e.preventDefault(); const d = Object.fromEntries(new FormData(f));
    const { error } = await sb.auth.signInWithPassword({ email: d.email, password: d.password }); if (error) msg.textContent = 'Identifiants incorrects'; else start(); } },
    h('h2', {}, 'Connexion caisse'), h('label', {}, 'E-mail', h('input', { name: 'email', type: 'email', required: true })), h('label', {}, 'Mot de passe', h('input', { name: 'password', type: 'password', required: true })), msg, h('button', { class: 'pri' }, 'Se connecter'));
  app.replaceChildren(f);
}
async function loadProduits() {
  const { data, error } = await sb.from('produits').select('id,nom,variete,categorie,prix,stock').eq('actif', true).order('categorie').order('nom').order('variete');
  if (!error) { produits = data; try { localStorage.setItem('caisse_produits', JSON.stringify(data)); } catch {} }
  else { try { produits = JSON.parse(localStorage.getItem('caisse_produits') || '[]'); } catch { produits = []; } }
  // retire du stock affiché les ventes encore en file d'attente
  for (const v of getQ()) for (const l of v.lignes) { const p = produits.find((x) => x.id === l.produit_id); if (p) p.stock = Math.max(0, p.stock - l.quantite); }
}
const lib = (p) => p.nom + (p.variete ? ' ' + p.variete : '');
// recharge catalogue et stock (produits masqués ou épuisés par un autre poste) et nettoie le ticket
async function refresh() {
  if (!me || document.hidden) return;
  const avant = new Map(produits.map((p) => [p.id, lib(p)]));
  await loadProduits();
  const retires = [];
  for (const id of Object.keys(ticket)) {
    const p = produits.find((x) => x.id === id);
    if (!p) { retires.push(avant.get(id) || 'un produit'); delete ticket[id]; }
    else if (ticket[id] > p.stock) { retires.push(`${lib(p)} (stock ${p.stock})`); if (p.stock > 0) ticket[id] = p.stock; else delete ticket[id]; }
  }
  if (window.drawNav) { drawNav(); drawGrid(); window.drawTicket && window.drawTicket(); }
  if (retires.length) flash('Ticket mis à jour — plus disponible : ' + retires.join(', '));
}
const sous = () => Object.entries(ticket).reduce((a, [id, q]) => a + q * (produits.find((p) => p.id === id)?.prix || 0), 0);

function render() {
  const cats = [...new Set(produits.map((p) => p.categorie))];
  const favs = () => { try { return JSON.parse(localStorage.getItem(FK) || '{}'); } catch { return {}; } };
  const topFav = () => { const f = favs(); return produits.filter((p) => f[p.id]).sort((x, y) => f[y.id] - f[x.id]).slice(0, 15); };
  if (navCat === null) navCat = topFav().length ? 'fav' : (cats[0] || '');
  const nav = h('div'), grid = h('div', { class: 'grid', style: 'grid-template-columns:repeat(auto-fill,minmax(150px,1fr))' });
  const ajouter = (p) => { if ((ticket[p.id] || 0) >= p.stock) { flash(p.stock <= 0 ? `${lib(p)} : épuisé` : `Stock insuffisant : ${p.stock} disponible(s)`); return; } ticket[p.id] = (ticket[p.id] || 0) + 1; flash(`+1 ${lib(p)}`); drawTicket(); };
  const especes = (cat) => { const m = new Map(); produits.filter((p) => p.categorie === cat).forEach((p) => { if (!m.has(p.nom)) m.set(p.nom, []); m.get(p.nom).push(p); }); return m; };
  const tile = (p) => h('button', { class: 'card tile' + (p.stock <= 0 ? ' out' : ''), disabled: p.stock <= 0, onclick: () => ajouter(p) },
    h('span', { class: 'esp' }, p.nom), h('span', { class: 'var' }, p.variete || '—'),
    h('span', { class: 'foot' }, h('span', { class: 'price' }, eur(p.prix)), h('span', { class: 'pill' + (p.stock <= 0 ? ' zero' : p.stock <= 5 ? ' low' : '') }, p.stock <= 0 ? 'Épuisé' : 'Stock ' + p.stock)));
  window.drawNav = () => {
    const go = (c) => () => { navCat = c; navEsp = null; recherche = ''; q.value = ''; drawNav(); drawGrid(); };
    const tabs = h('div', { class: 'tabs' }, h('button', { class: navCat === 'fav' ? 'on' : '', onclick: go('fav') }, '★ Fréquents'), cats.map((c) => h('button', { class: navCat === c ? 'on' : '', onclick: go(c) }, c)));
    const chips = navCat && navCat !== 'fav' && !recherche ? h('div', { class: 'chips' }, [...especes(navCat)].map(([nom, l]) =>
      h('button', { class: navEsp === nom ? 'on' : '', onclick: () => { navEsp = navEsp === nom ? null : nom; drawNav(); drawGrid(); } }, l.length > 1 ? `${nom} (${l.length})` : nom))) : '';
    nav.replaceChildren(tabs, chips);
  };
  window.drawGrid = () => {
    let l;
    if (recherche) l = produits.filter((p) => lib(p).toLowerCase().includes(recherche));
    else if (navCat === 'fav') l = topFav();
    else l = produits.filter((p) => p.categorie === navCat && (!navEsp || p.nom === navEsp));
    if (!l.length) { grid.replaceChildren(h('p', { class: 'mut' }, recherche ? 'Aucun résultat.' : navCat === 'fav' ? 'Les produits les plus vendus apparaîtront ici. Choisissez une catégorie.' : 'Aucun produit.')); return; }
    grid.replaceChildren(...l.map(tile));
  };
  const tk = h('div', { class: 'panel', id: 'ticket' });
  const tkBtn = h('button', { class: 'pri tk-toggle', 'aria-expanded': 'false', onclick: () => { const o = tk.classList.toggle('open'); tkBtn.setAttribute('aria-expanded', o); majBtn(); } });
  const majBtn = () => { const n = Object.values(ticket).reduce((a, q) => a + q, 0); const o = tk.classList.contains('open'); tkBtn.replaceChildren(h('span', {}, n ? `🧾 Ticket · ${n} article${n > 1 ? 's' : ''}` : '🧾 Ticket vide'), h('span', {}, `${eur(Math.max(0, sous() - (+remise.value || 0)))}  ${o ? '▾ Réduire' : '▴ Voir'}`)); };
  const canalSel = h('select', { onchange: (e) => { try { localStorage.setItem(CK, e.target.value); } catch {} } }, h('option', { value: '' }, 'Canal : (aucun)'),
    canaux.map((c) => h('option', { value: c.id }, c.nom)));
  try { canalSel.value = localStorage.getItem(CK) || ''; } catch {}
  const remise = h('input', { type: 'number', min: 0, step: '0.1', value: 0, style: 'width:90px', oninput: drawTicket });
  const recu = h('input', { type: 'number', min: 0, step: '0.01', placeholder: 'Reçu €', style: 'width:110px', oninput: drawTicket });
  const rendu = h('span', { class: 'ok' }), totalEl = h('div', { class: 'big' }), lines = h('div'), msg = h('p', { class: 'err' });
  const pay = h('div', { class: 'bar pay' }, Object.entries(PAY).map(([k, v]) => h('button', { class: k === paiement ? 'on' : '', onclick: (e) => { paiement = k; pay.querySelectorAll('button').forEach((b) => b.classList.remove('on')); e.target.classList.add('on'); drawTicket(); } }, v)));
  const go = h('button', { class: 'pri', style: 'width:100%;padding:14px;font-size:1.1rem', onclick: encaisser }, 'Encaisser');
  function drawTicket() {
    const ids = Object.keys(ticket);
    lines.replaceChildren(...ids.map((id) => { const p = produits.find((x) => x.id === id); if (!p) return ''; const q = ticket[id];
      return h('div', { class: 'bar', style: 'justify-content:space-between;align-items:center;margin:2px 0' }, h('span', {}, lib(p)),
        h('span', {}, h('button', { onclick: () => { if (--ticket[id] <= 0) delete ticket[id]; drawTicket(); } }, '−'), ` ${q} `, h('button', { onclick: () => { if (ticket[id] >= p.stock) return flash(`Stock insuffisant : ${p.stock} disponible(s)`); ticket[id]++; drawTicket(); } }, '+'), ` ${eur(q * p.prix)}`)); }));
    if (!ids.length) lines.replaceChildren(h('p', { class: 'mut' }, 'Touchez un produit pour l\'ajouter.'));
    const t = Math.max(0, sous() - (+remise.value || 0)); totalEl.textContent = eur(t);
    recu.style.display = paiement === 'especes' ? '' : 'none';
    rendu.textContent = paiement === 'especes' && recu.value !== '' ? (+recu.value >= t ? 'Rendu : ' + eur(+recu.value - t) : 'Manque : ' + eur(t - +recu.value)) : '';
    go.disabled = !ids.length || t <= 0; majBtn();
    if (ids.length && t <= 0) lines.append(h('p', { class: 'err' }, 'Le total est de 0,00 € : réduisez la remise pour pouvoir encaisser.'));
  }
  async function encaisser() {
    msg.textContent = ''; if (!Object.keys(ticket).length) return;
    if (Math.max(0, sous() - (+remise.value || 0)) <= 0) { msg.textContent = 'Le total est de 0,00 € : réduisez la remise.'; return; }
    const avant = JSON.stringify(ticket); await refresh();
    if (JSON.stringify(ticket) !== avant) { msg.textContent = 'Des produits ne sont plus disponibles (masqués ou stock modifié) : le ticket a été mis à jour. Vérifiez puis encaissez de nouveau.'; return; }
    const ids = Object.keys(ticket); if (!ids.length) return;
    const trop = ids.map((id) => produits.find((x) => x.id === id)).filter((p) => p && ticket[p.id] > p.stock);
    if (trop.length) { msg.textContent = 'Stock insuffisant : ' + trop.map((p) => `${lib(p)} (${p.stock})`).join(', ') + '. Rafraîchissez le stock (↻) ou retirez ces lignes.'; return; }
    const vente = { id: crypto.randomUUID(), lignes: ids.map((id) => ({ produit_id: id, quantite: ticket[id] })), paiement, canal: canalSel.value || null, remise: +remise.value || 0, date: new Date().toISOString(), total: Math.max(0, sous() - (+remise.value || 0)) };
    go.disabled = true;
    const ok = await envoyer(vente);
    if (ok === 'refuse') { msg.replaceChildren('Vente refusée : ' + lastErr + ' ', /préparation/i.test(lastErr) ? h('a', { href: 'admin.html' }, '→ Aller terminer la préparation') : ''); go.disabled = false; return; }
    if (ok === 'file') { const q = getQ(); q.push(vente); setQ(q); }
    for (const l of vente.lignes) { const p = produits.find((x) => x.id === l.produit_id); if (p) p.stock = Math.max(0, p.stock - l.quantite); }
    flash(`✔ ${eur(vente.total)} encaissé (${PAY[vente.paiement]})` + (ok === 'file' ? ' — enregistré hors ligne' : ''));
    try { const f = JSON.parse(localStorage.getItem(FK) || '{}'); for (const l of vente.lignes) f[l.produit_id] = (f[l.produit_id] || 0) + l.quantite; localStorage.setItem(FK, JSON.stringify(f)); } catch {}
    ticket = {}; remise.value = 0; recu.value = ''; tk.classList.remove('open'); drawNav(); drawGrid(); drawTicket(); majSync(); resume();
  }
  tk.append(tkBtn, h('h2', { style: 'margin-top:0' }, 'Ticket'), canalSel, lines, h('div', { class: 'bar', style: 'align-items:center' }, h('label', { style: 'flex-direction:row;align-items:center;gap:6px' }, 'Remise €', remise)), totalEl, pay, h('div', { class: 'bar', style: 'align-items:center' }, recu, rendu), msg, go,
    h('div', { class: 'bar', style: 'margin-top:8px' }, h('button', { onclick: () => { ticket = {}; drawTicket(); } }, 'Vider le ticket')));
  const resumeBox = h('div', { class: 'panel' });
  window.drawTicket = drawTicket;
  window.resume = async () => {
    const t0 = new Date(); t0.setHours(0, 0, 0, 0);
    const { data } = await sb.from('ventes_caisse').select('id,created_at,paiement,total,annulee,profiles(prenom)').gte('created_at', t0.toISOString()).order('created_at', { ascending: false });
    const rows = (data || []).filter((v) => !v.annulee), by = {}; for (const v of rows) by[v.paiement] = (by[v.paiement] || 0) + Number(v.total);
    const tot = rows.reduce((a, v) => a + Number(v.total), 0);
    resumeBox.replaceChildren(h('h2', { style: 'margin-top:0' }, 'Ventes du jour'), h('p', {}, `${rows.length} vente(s) — `, h('b', {}, eur(tot)), ' — ', Object.entries(PAY).map(([k, v]) => `${v} ${eur(by[k] || 0)}`).join(' · ')),
      h('div', { class: 'scroll' }, h('table', {}, rows.slice(0, 12).map((v) => h('tr', {}, h('td', {}, new Date(v.created_at).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })), h('td', {}, v.profiles?.prenom || ''), h('td', {}, PAY[v.paiement] || v.paiement), h('td', {}, eur(v.total)),
        h('td', {}, (me.role === 'prof' || me.role === 'admin') && h('button', { class: 'bad', onclick: async () => { if (!confirm('Annuler cette vente et remettre le stock ?')) return; const { error } = await sb.rpc('annuler_vente_caisse', { p_id: v.id }); if (error) alert(error.message); else { await loadProduits(); drawNav(); drawGrid(); resume(); } } }, 'Annuler')))))));
  };
  const dlg = h('dialog', {}, resumeBox, h('div', { class: 'bar', style: 'margin-top:10px' }, h('button', { onclick: () => dlg.close() }, 'Fermer')));
  const q = h('input', { type: 'search', placeholder: 'Rechercher un produit…', style: 'flex:1', oninput: (e) => { recherche = e.target.value.toLowerCase(); drawNav(); drawGrid(); } });
  app.replaceChildren(h('div', { id: 'cols' }, h('div', {}, h('div', { class: 'bar' }, q, h('button', { onclick: async () => { await loadProduits(); drawNav(); drawGrid(); } }, '↻ Stock'), h('button', { class: 'pri', onclick: async () => { await window.resume(); dlg.showModal(); } }, '📊 Ventes du jour')), nav, grid, dlg), tk));
  drawNav(); drawGrid(); drawTicket(); resume(); majSync();
}
function flash(m) { let t = document.getElementById('toast'); if (!t) { t = h('div', { id: 'toast' }); document.body.append(t); } t.textContent = m; t.classList.add('show'); setTimeout(() => t.classList.remove('show'), 2500); }
async function envoyer(v) {
  const { error } = await sb.rpc('vente_caisse', { p_id: v.id, p_lignes: v.lignes, p_paiement: v.paiement, p_canal: v.canal, p_remise: v.remise, p_date: v.date });
  if (!error) return 'ok'; if (isNet(error)) return 'file'; console.error(error); return 'refuse';
}
let flushing = false;
async function flush() {
  if (flushing || !getQ().length) { majSync(); return; } flushing = true;
  const reste = [];
  for (const v of getQ()) { const r = await envoyer(v); if (r === 'file') reste.push(v); else if (r === 'refuse') reste.push(v); }
  setQ(reste); flushing = false; majSync(); if (window.resume) window.resume();
}
function majSync() { const n = getQ().length; syncEl.replaceChildren(n ? h('span', { class: 'warn' }, `${n} vente(s) à envoyer`) : (navigator.onLine ? '● en ligne' : h('span', { class: 'warn' }, 'hors ligne'))); }
window.addEventListener('offline', majSync); window.addEventListener('online', majSync);
start();
