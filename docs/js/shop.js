let QUESTIONS = [];
document.getElementById('titre').textContent = C.NOM_BOUTIQUE;
let produits = [], creneaux = [], creneauxErr = '';
let cart = {}; try { cart = JSON.parse(localStorage.getItem('cart') || '{}'); } catch { cart = {}; }
const save = () => { try { localStorage.setItem('cart', JSON.stringify(cart)); } catch {} document.getElementById('n').textContent = Object.values(cart).reduce((a, b) => a + b, 0); };
let ICON = { 'maraîcher': '🍅', 'fleurs': '🌸', 'aromatiques': '🌿' };

const norm = (x) => String(x || '').replace(/œ/gi, 'oe').replace(/æ/gi, 'ae').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
// 14:00:00 -> 14h ; 14:30:00 -> 14h30
const hh = (t) => { if (!t) return ''; const [a, b] = t.split(':'); return +a + 'h' + (b && b !== '00' ? b : ''); };
const quand = (c) => dfr(c.date) + (c.heure_debut ? (c.heure_fin ? `, de ${hh(c.heure_debut)} à ${hh(c.heure_fin)}` : `, à partir de ${hh(c.heure_debut)}`) : '');
let cat = '', structNom = 'la boutique';
sb.rpc('lire_structure').then(({ data }) => { if (data && data.nom) structNom = data.nom; });
async function load() {
  const { data, error } = await sb.from('produits').select('*').eq('actif', true).order('categorie').order('nom');
  if (error) { document.getElementById('liste').append(h('p', { class: 'err' }, 'Chargement impossible : ' + error.message)); return; }
  produits = data;
  try { ICON = Object.fromEntries((await chargerCategories()).map((c) => [c.nom.toLowerCase(), c.icone])); } catch {}
  try { QUESTIONS = (await sb.from('questions').select('id,libelle,type,options,obligatoire').eq('actif', true).order('ordre')).data || []; } catch { QUESTIONS = []; }
  const cats = [...new Set(produits.map((p) => p.categorie))];
  if (!cats.includes(cat)) cat = '';
  load2(cats);
}
function load2(cats) {
  const box = document.getElementById('cats');
  const mk = (v, label) => h('button', { type: 'button', class: cat === v ? 'on' : '', 'aria-pressed': String(cat === v), onclick: () => { cat = v; load2(cats); } }, label);
  box.replaceChildren(mk('', 'Tout'), ...cats.map((c) => mk(c, (ICON[c.toLowerCase()] || '🌱') + ' ' + c.charAt(0).toUpperCase() + c.slice(1))));
  render();
}
function render() {
  const q = norm(document.getElementById('q').value);
  const l = produits.filter((p) => (!cat || p.categorie === cat) && norm(p.nom + ' ' + (p.variete || '')).includes(q));
  const box = document.getElementById('liste'); box.replaceChildren();
  document.getElementById('vide').hidden = l.length > 0;
  for (const p of l) {
    const ep = p.stock <= 0, ic = ICON[p.categorie.toLowerCase()] || '🌱';
    box.append(h('div', { class: 'card', 'data-cat': p.categorie.toLowerCase() },
      p.image_url ? h('img', { src: p.image_url, alt: p.nom, loading: 'lazy', onerror: (e) => e.target.replaceWith(h('div', { class: 'ph' }, ic)) }) : h('div', { class: 'ph' }, ic),
      h('div', { class: 'body' },
        h('span', { class: 'tag' }, p.categorie),
        h('span', { class: 'nom' }, p.nom),
        p.variete && h('span', { class: 'var' }, p.variete),
        p.description && h('span', { class: 'mut desc' }, p.description),
        h('div', { class: 'row' }, h('span', { class: 'price' }, eur(p.prix)),
          h('span', { class: ep ? 'err' : p.stock <= 10 ? 'stock-low' : 'mut' }, ep ? 'Épuisé' : p.stock <= 10 ? `Plus que ${p.stock}` : 'Disponible')),
        ep ? null : addRow(p))));
  }
}
function addRow(p) {
  const qty = h('input', { type: 'number', min: 1, max: p.stock, value: 1, 'aria-label': 'Quantité' });
  const clamp = (v) => Math.max(1, Math.min(v, p.stock));
  const stp = h('div', { class: 'step' },
    h('button', { type: 'button', 'aria-label': 'Moins', onclick: () => { qty.value = clamp((parseInt(qty.value) || 1) - 1); } }, '−'), qty,
    h('button', { type: 'button', 'aria-label': 'Plus', onclick: () => { qty.value = clamp((parseInt(qty.value) || 1) + 1); } }, '+'));
  const btn = h('button', { class: 'pri add', onclick: () => {
    const q = clamp(parseInt(qty.value) || 1);
    const deja = cart[p.id] || 0, total = Math.min(deja + q, p.stock);
    cart[p.id] = total; save(); qty.value = 1;
    toast(total === deja ? `Stock maximum atteint (${p.stock})` : `✔ ${total - deja} × ${p.nom} ajouté (panier : ${total})`);
    btn.classList.add('done'); btn.textContent = '✔ Ajouté'; setTimeout(() => { btn.classList.remove('done'); btn.textContent = 'Ajouter au panier'; }, 900);
    const cb = document.getElementById('cartbtn'); cb.classList.remove('bump'); void cb.offsetWidth; cb.classList.add('bump');
  } }, 'Ajouter au panier');
  return h('div', {}, h('div', { class: 'row' }, h('span', { class: 'mut' }, 'Quantité'), stp), btn);
}
let toastT;
function toast(msg) {
  let t = document.getElementById('toast'); if (!t) { t = h('div', { id: 'toast', role: 'status' }); document.body.append(t); }
  t.textContent = msg; t.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), 1800);
}
document.getElementById('q').addEventListener('input', render);

// retire du panier les produits devenus indisponibles (masqués / épuisés) et limite aux stocks actuels
function nettoiePanier() {
  const retires = [];
  for (const [id, q] of Object.entries(cart)) {
    const p = produits.find((x) => x.id === id);
    if (!p || p.stock <= 0) { retires.push(p ? p.nom : 'un produit'); delete cart[id]; }
    else if (q > p.stock) { cart[id] = p.stock; retires.push(`${p.nom} (quantité réduite à ${p.stock})`); }
  }
  save(); return retires;
}
document.addEventListener('visibilitychange', () => { if (!document.hidden && !document.getElementById('dlg').open) load(); });
setInterval(() => { if (!document.hidden && !document.getElementById('dlg').open) load(); }, 60000);
// ---- Vente privée (lien ?vente=...) : un seul retrait possible, choisi à la place du client ----
let vente = null;
const VP = (new URLSearchParams(location.search).get('vente') || '').trim();
(async function () {
  if (!new URLSearchParams(location.search).has('vente')) return;
  const { data } = /^[0-9a-f-]{36}$/i.test(VP) ? await sb.rpc('lire_vente_privee', { p_id: VP }) : { data: null };
  const b = h('aside', { class: 'vp' });
  if (data) { vente = data; b.append(h('b', {}, 'Vente privée' + (data.libelle ? ' – ' + data.libelle : '')), h('span', {}, ` Retrait le ${quand(data)}. Vos plants seront préparés pour cette date.`)); }
  else { b.classList.add('off'); b.append(h('b', {}, 'Ce lien de vente privée n’est plus valide.'), h('span', {}, ' Vous pouvez réserver depuis la boutique ci-dessous.')); }
  document.querySelector('main').prepend(b);
})();
document.getElementById('cartbtn').addEventListener('click', async () => {
  await load(); const retires = nettoiePanier();
  const { data, error } = await sb.from('creneaux').select('id,date,heure_debut,heure_fin,libelle,capacite,canaux(nom)').eq('actif', true).order('date');
  creneauxErr = error ? error.message : '';
  creneaux = data || [];
  openCart();
  if (retires.length) toast('Panier mis à jour — plus disponible : ' + retires.join(', '));
});
function openCart() {
  const f = document.getElementById('cartform'); f.replaceChildren();
  const lines = Object.entries(cart).map(([id, q]) => [produits.find((p) => p.id === id), q]).filter(([p]) => p);
  if (!lines.length) { f.append(h('p', {}, 'Votre panier est vide.'), h('button', { value: 'x' }, 'Fermer')); document.getElementById('dlg').showModal(); return; }
  const total = lines.reduce((a, [p, q]) => a + p.prix * q, 0);
  const msg = h('p', { class: 'err', role: 'alert' });
  const questionsBloc = () => h('div', { class: 'cols' }, QUESTIONS.map((q) => { const nom = 'q_' + q.id, lib = q.libelle + (q.obligatoire ? '' : ' (facultatif)');
    if (q.type === 'choix') return h('label', {}, lib, h('select', { name: nom, required: q.obligatoire }, h('option', { value: '' }, '—'), (q.options || '').split('\n').map((x) => x.trim()).filter(Boolean).map((x) => h('option', { value: x }, x))));
    return h('label', {}, lib, h('input', { name: nom, required: q.obligatoire, maxlength: 300, ...(q.type === 'nombre' ? { type: 'number', min: 0, max: 999 } : {}) })); }));
  const sel = h('select', { name: 'creneau', required: true }, h('option', { value: '' }, '— choisir —'),
    creneaux.map((c) => h('option', { value: c.id }, `${c.canaux?.nom ?? 'Retrait'}${c.libelle ? ' – ' + c.libelle : ''} — ${quand(c)}`)));
  const I = (label, name, attrs = {}) => h('label', {}, label, h('input', { name, maxlength: name === 'email' ? 254 : name === 'tel' ? 30 : 80, ...attrs }));
  const submit = h('button', { class: 'pri', type: 'submit' }, 'Valider la réservation');
  f.append(h('h3', {}, 'Mon panier'),
    h('table', {}, lines.map(([p, q]) => h('tr', {}, h('td', {}, p.nom + (p.variete ? ' ' + p.variete : '')),
      h('td', {}, h('input', { type: 'number', min: 0, max: p.stock, value: q, style: 'width:70px', 'aria-label': `Quantité de ${p.nom}`, onchange: (e) => { const v = Math.max(0, Math.min(+e.target.value || 0, p.stock)); if (v) cart[p.id] = v; else delete cart[p.id]; save(); openCart(); } })),
      h('td', {}, eur(p.prix * q))))),
    h('p', {}, h('b', {}, 'Total : ' + eur(total)), ' — paiement sur place (espèces ou carte bancaire ; virement pour les CSE ; chèques non acceptés)'),
    vente ? h('p', {}, h('b', {}, 'Retrait : '), `${vente.canal}${vente.libelle ? ' – ' + vente.libelle : ''} — ${quand(vente)}`, h('input', { type: 'hidden', name: 'creneau', value: vente.id })) : h('label', {}, 'Canal et date de retrait', sel),
    vente ? '' : creneauxErr ? h('p', { class: 'err' }, 'Retraits non chargés : ' + creneauxErr) : !creneaux.length ? h('p', { class: 'err' }, 'Aucun retrait n\'est ouvert pour le moment. Revenez bientôt !') : '',
    h('div', { class: 'cols' }, I('Prénom', 'prenom', { required: true, autocomplete: 'given-name' }), I('Nom', 'nom', { required: true, autocomplete: 'family-name' }),
      I('E-mail', 'email', { type: 'email', required: true, autocomplete: 'email' }), I('Téléphone', 'tel', { type: 'tel', autocomplete: 'tel' })),
    questionsBloc(),
    h('label', { style: 'flex-direction:row;gap:8px;align-items:flex-start;margin-top:8px' }, h('input', { type: 'checkbox', name: 'subst' }), h('span', {}, 'Si un plant venait à manquer, j’autorise la boutique à le remplacer par un autre plant équivalent (au même prix).')),
    h('label', { style: 'flex-direction:row;gap:8px;align-items:flex-start;margin-top:8px' }, h('input', { type: 'checkbox', name: 'consent', required: true }),
      h('span', {}, 'J’accepte que mes données (identité, contact' + (QUESTIONS.length ? ', réponses au questionnaire' : '') + ') soient enregistrées par ' + structNom + ' pour gérer ma commande et adapter l’offre. Je peux demander leur suppression à tout moment. ', h('a', { href: 'mentions.html', target: '_blank' }, 'En savoir plus'))),
    msg, h('div', { class: 'bar' }, submit, h('button', { value: 'x', formnovalidate: true }, 'Fermer')));
  f.onsubmit = async (e) => {
    if (e.submitter !== submit) return; e.preventDefault(); submit.disabled = true; msg.textContent = '';
    await load(); const rt = nettoiePanier();
    if (rt.length) { openCart(); toast('Panier mis à jour — plus disponible : ' + rt.join(', ') + '. Vérifiez-le puis validez de nouveau.'); return; }
    const d = Object.fromEntries(new FormData(f));
    const { data, error } = await sb.rpc('passer_commande', {
      p_client: { prenom: d.prenom, nom: d.nom, email: d.email, tel: d.tel, reponses: Object.fromEntries(QUESTIONS.map((q) => [q.id, (d['q_' + q.id] ?? '').toString().trim()]).filter(([, v]) => v !== '')), consentement: !!d.consent, substitution: !!d.subst },
      p_creneau: d.creneau, p_lignes: lines.map(([p, q]) => ({ produit_id: p.id, quantite: q })) });
    if (error) { msg.textContent = error.message; submit.disabled = false; return; }
    cart = {}; save();
    f.replaceChildren(h('h3', { class: 'ok' }, 'Réservation enregistrée ✔'), h('p', {}, 'Vos plants sont réservés. Vous recevrez un e-mail de confirmation dès qu’un membre de l’équipe aura validé votre commande.'), h('button', { value: 'x' }, 'Fermer'));
    load();
  };
  document.getElementById('dlg').showModal();
}
save(); load();

// ---- Post-it « mot des élèves » : lu par tout le monde, modifiable par les comptes du lycée connectés ----
(async function mot() {
  const box = document.getElementById('mot'), tx = document.getElementById('mot-t'), sg = document.getElementById('mot-s');
  const show = (m) => { if (m && m.texte) { tx.textContent = m.texte; sg.textContent = m.signature ? '— ' + m.signature : ''; } };
  try { const { data } = await sb.rpc('lire_mot'); show(data); } catch {}
  let staff = false; try { const { data } = await sb.rpc('is_staff'); staff = data === true; } catch {}
  if (!staff) return;
  const body = box.querySelector('div');
  const btn = h('button', { type: 'button', class: 'edit', onclick: edit }, '✏️ Modifier ce message');
  body.append(btn);
  function edit() {
    const t = h('textarea', { rows: 4, maxlength: 400, 'aria-label': 'Message' }), s = h('input', { maxlength: 60, 'aria-label': 'Signature' });
    t.value = tx.textContent; s.value = sg.textContent.replace(/^— /, '');
    const err = h('span', { class: 'err' });
    const save = h('button', { type: 'button', class: 'pri', onclick: async () => {
      save.disabled = true; err.textContent = '';
      const { error } = await sb.rpc('modifier_mot', { p_texte: t.value, p_signature: s.value });
      if (error) { err.textContent = error.message; save.disabled = false; return; }
      show({ texte: t.value.trim(), signature: s.value.trim() }); body.replaceChildren(tx, sg, btn);
    } }, 'Enregistrer');
    body.replaceChildren(t, s, h('div', { class: 'acts' }, save, h('button', { type: 'button', onclick: () => body.replaceChildren(tx, sg, btn) }, 'Annuler'), err));
    t.focus();
  }
})();
