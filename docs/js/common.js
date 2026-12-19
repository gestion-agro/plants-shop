const C = window.APP_CONFIG;
const sb = window.supabase.createClient(C.SUPABASE_URL, C.SUPABASE_ANON_KEY);
// h('div', {class:'x', onclick:fn}, 'texte', autreNoeud) -> toujours textContent : pas de XSS
function h(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (v === true) e.setAttribute(k, '');
    else if (v !== false && v != null) e.setAttribute(k, v);
  }
  for (const c of kids.flat()) if (c != null && c !== false) e.append(c.nodeType ? c : document.createTextNode(String(c)));
  return e;
}
const eur = (n) => Number(n).toLocaleString('fr-FR', { style: 'currency', currency: 'EUR' });
const dfr = (d) => new Date(d + 'T12:00:00').toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
function toCSV(rows) {
  if (!rows.length) return '';
  const cols = Object.keys(rows[0]);
  const q = (v) => { v = v == null ? '' : String(v); return /[;"\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
  return '﻿' + [cols.join(';'), ...rows.map((r) => cols.map((c) => q(r[c])).join(';'))].join('\n');
}
function parseCSV(text) {
  text = text.replace(/^﻿/, '');
  const sep = (text.split('\n')[0].match(/;/g) || []).length >= (text.split('\n')[0].match(/,/g) || []).length ? ';' : ',';
  const rows = []; let row = [], cur = '', inQ = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQ) { if (ch === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else inQ = false; } else cur += ch; }
    else if (ch === '"') inQ = true;
    else if (ch === sep) { row.push(cur); cur = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cur); cur = ''; if (row.some((x) => x.trim() !== '')) rows.push(row); row = []; }
    else cur += ch;
  }
  row.push(cur); if (row.some((x) => x.trim() !== '')) rows.push(row);
  const [head, ...body] = rows; const keys = head.map((x) => x.trim().toLowerCase());
  return body.map((r) => Object.fromEntries(keys.map((k, i) => [k, (r[i] ?? '').trim()])));
}
function download(name, text, type = 'text/csv;charset=utf-8') {
  const a = h('a', { href: URL.createObjectURL(new Blob([text], { type })), download: name }); document.body.append(a); a.click(); a.remove();
}

// ---------- Mon compte : changer son mot de passe ----------
function addAccountButton() {
  const zone = document.getElementById('out')?.parentElement; if (!zone || document.getElementById('monCompte')) return;
  zone.insertBefore(h('button', { id: 'monCompte', onclick: monCompte }, '🔑 Mon mot de passe'), document.getElementById('out'));
}
async function monCompte() {
  const { data: { user } } = await sb.auth.getUser(); if (!user) return;
  const dlg = h('dialog'), msg = h('p', { class: 'err' });
  const old = h('input', { type: 'password', required: true, autocomplete: 'current-password' }), n1 = h('input', { type: 'password', required: true, minlength: 8, autocomplete: 'new-password' }), n2 = h('input', { type: 'password', required: true, minlength: 8, autocomplete: 'new-password' });
  const ok = h('button', { class: 'pri', type: 'submit' }, 'Enregistrer');
  const close = () => { dlg.close(); dlg.remove(); };
  const f = h('form', { onsubmit: async (e) => { e.preventDefault(); msg.className = 'err'; msg.textContent = '';
    if (n1.value !== n2.value) { msg.textContent = 'Les deux nouveaux mots de passe sont différents.'; return; }
    if (n1.value.length < 8) { msg.textContent = '8 caractères minimum.'; return; }
    ok.disabled = true;
    const t = await sb.auth.signInWithPassword({ email: user.email, password: old.value });
    if (t.error) { msg.textContent = 'Mot de passe actuel incorrect.'; ok.disabled = false; return; }
    const r = await sb.auth.updateUser({ password: n1.value });
    if (r.error) { msg.textContent = r.error.message; ok.disabled = false; return; }
    msg.className = 'ok'; msg.textContent = 'Mot de passe modifié ✔'; setTimeout(close, 1200); } },
    h('h3', {}, 'Changer mon mot de passe'), h('p', { class: 'mut' }, user.email),
    h('label', {}, 'Mot de passe actuel', old), h('label', {}, 'Nouveau mot de passe (8 caractères minimum)', n1), h('label', {}, 'Confirmer le nouveau mot de passe', n2), msg,
    h('div', { class: 'bar', style: 'margin-top:10px' }, ok, h('button', { type: 'button', onclick: close }, 'Annuler')));
  dlg.append(f); document.body.append(dlg); dlg.showModal();
}

// hauteur de l'en-tête (pour que les en-têtes de tableaux se collent juste dessous)
(function () { const set = () => { const hd = document.querySelector('header'); if (hd) document.documentElement.style.setProperty('--hh', hd.offsetHeight + 'px'); };
  addEventListener('load', set); addEventListener('resize', set); setTimeout(set, 400); if (window.ResizeObserver) addEventListener('DOMContentLoaded', () => { const hd = document.querySelector('header'); if (hd) new ResizeObserver(set).observe(hd); }); })();

// petite notification en bas d'écran
let notifT;
function notif(msg) {
  let t = document.getElementById('toast'); if (!t) { t = h('div', { id: 'toast', role: 'status' }); document.body.append(t); }
  t.textContent = msg; t.classList.add('show'); clearTimeout(notifT); notifT = setTimeout(() => t.classList.remove('show'), 2600);
}

// ---- Accessibilité : libellés manquants (champs créés dynamiquement) ----
function a11yFix(root = document) {
  root.querySelectorAll('input:not([type=hidden]),select,textarea').forEach((e) => {
    if (e.closest('label') || e.getAttribute('aria-label') || e.getAttribute('aria-labelledby') || (e.id && document.querySelector(`label[for="${e.id}"]`))) return;
    let t = e.title || e.placeholder || '';
    const tr = e.closest('tr');
    if (!t && tr) {
      const th = tr.closest('table')?.querySelectorAll('thead th')[[...tr.children].indexOf(e.closest('td'))];
      const ligne = tr.children[0]?.textContent.trim();
      t = [th?.textContent.trim(), ligne].filter(Boolean).join(' – ');
    }
    if (!t && e.tagName === 'SELECT') t = e.options[0]?.textContent.trim() || '';
    if (!t && e.type === 'checkbox') t = 'Case à cocher';
    if (t) e.setAttribute('aria-label', t);
  });
  root.querySelectorAll('th').forEach((th) => { if (!th.textContent.trim() && !th.getAttribute('aria-label')) th.append(h('span', { class: 'sr' }, 'Actions')); });
  root.querySelectorAll('.scroll:not([tabindex])').forEach((d) => d.setAttribute('tabindex', '0'));
}
function tablesMobiles(root = document) {
  root.querySelectorAll('#app table').forEach((t) => {
    const hr = t.querySelector('thead tr') || t.querySelector('tr:has(th)'); if (!hr) return;
    const ths = [...hr.children]; if (ths.length < 2) return;
    const lab = ths.map((th) => (th.querySelector('.lab')?.childNodes[0]?.textContent ?? th.textContent).trim());
    t.classList.add('rt');
    if (t.classList.contains('dt') && !t.previousElementSibling?.classList.contains('ftoggle')) t.before(h('button', { type: 'button', class: 'ftoggle', 'aria-expanded': 'false', onclick: (e) => { const o = t.classList.toggle('show-f'); e.currentTarget.setAttribute('aria-expanded', o); } }, '🔍 Filtres et tri'));
    t.querySelectorAll('tr').forEach((tr) => { if (tr === hr) return; [...tr.children].forEach((td, i) => { if (td.tagName === 'TD' && td.dataset.l === undefined) td.dataset.l = lab[i] ?? ''; }); });
  });
  // centre l'onglet actif dans la barre d'onglets (défilement horizontal de la barre seulement : la page ne doit jamais bouger)
  const on = document.querySelector('.tabs button.on'), bar = on?.parentElement;
  if (bar && bar.scrollWidth > bar.clientWidth) bar.scrollLeft += on.getBoundingClientRect().left - bar.getBoundingClientRect().left - (bar.clientWidth - on.offsetWidth) / 2;
}
{ let t; new MutationObserver(() => { clearTimeout(t); t = setTimeout(() => { a11yFix(); tablesMobiles(); }, 80); }).observe(document.documentElement, { childList: true, subtree: true }); }

// ---- Déconnexion automatique après inactivité (personnel connecté uniquement) ----
// autoLogout({ minutes, warn, onLogout, busy }) : avertit `warn` s avant, puis déconnecte.
function autoLogout({ minutes = 30, warn = 60, onLogout, busy } = {}) {
  let last = Date.now(), box = null, tick = null;
  const ms = minutes * 60000;
  const reset = () => { if (!box) last = Date.now(); };
  ['mousemove', 'keydown', 'click', 'touchstart', 'scroll'].forEach((ev) => addEventListener(ev, reset, { passive: true }));
  const stay = () => { box?.remove(); box = null; last = Date.now(); };
  const out = async () => { clearInterval(tick); try { if (onLogout) await onLogout(); } finally { await sb.auth.signOut(); location.reload(); } };
  tick = setInterval(() => {
    if (busy && busy()) { if (!box) last = Date.now(); return; }
    const left = ms - (Date.now() - last);
    if (left <= 0) return out();
    if (left <= warn * 1000) {
      if (!box) {
        const n = h('b', {}, '');
        box = h('div', { id: 'idle', role: 'alertdialog', 'aria-modal': 'true', 'aria-labelledby': 'idle-t' },
          h('div', {}, h('h2', { id: 'idle-t', style: 'margin-top:0' }, 'Toujours là ?'),
            h('p', {}, 'Déconnexion automatique pour inactivité dans ', n, ' s.'),
            h('div', { class: 'bar' }, h('button', { class: 'pri', onclick: stay }, 'Rester connecté'), h('button', { onclick: out }, 'Me déconnecter'))));
        document.body.append(box); box.querySelector('button').focus();
      }
      box.querySelector('b').textContent = Math.max(0, Math.ceil(left / 1000));
    } else if (box) stay();
  }, 1000);
  return { stay };
}

// Message d'erreur lisible pour un appel de fonction Edge (au lieu de « non-2xx status code »)
async function fnError(error) {
  try { const r = error.context; if (r && typeof r.json === 'function') { const j = await r.clone().json(); if (j && (j.error || j.message)) { let d = ''; if (j.detail) { try { const x = JSON.parse(j.detail); d = x.message || x.error || ''; } catch { d = String(j.detail); } d = String(d).slice(0, 300); }
      return `${j.error || j.message}${d ? ' — ' + d : ''} (code ${r.status})`; } return `Erreur ${r.status}`; } } catch {}
  return error.message || String(error);
}

// ---------- Archive ZIP (sans bibliothèque : fichiers stockés non compressés) ----------
const _crcT = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(b) { let c = 0xFFFFFFFF; for (let i = 0; i < b.length; i++) c = _crcT[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
function zipBlob(files) {   // files : [{ name, text }]
  const enc = new TextEncoder(), parts = [], central = []; let off = 0;
  const d = new Date(), dt = ((d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1)), dd = (((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate());
  for (const f of files) {
    const nm = enc.encode(f.name), data = enc.encode(f.text), crc = crc32(data);
    const lh = new DataView(new ArrayBuffer(30)); lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true); lh.setUint16(8, 0, true); lh.setUint16(10, dt, true); lh.setUint16(12, dd, true); lh.setUint32(14, crc, true); lh.setUint32(18, data.length, true); lh.setUint32(22, data.length, true); lh.setUint16(26, nm.length, true); lh.setUint16(28, 0, true);
    parts.push(lh.buffer, nm, data);
    const ch = new DataView(new ArrayBuffer(46)); ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint16(8, 0x0800, true); ch.setUint16(10, 0, true); ch.setUint16(12, dt, true); ch.setUint16(14, dd, true); ch.setUint32(16, crc, true); ch.setUint32(20, data.length, true); ch.setUint32(24, data.length, true); ch.setUint16(28, nm.length, true); ch.setUint32(42, off, true);
    central.push(ch.buffer, nm); off += 30 + nm.length + data.length;
  }
  const csize = central.reduce((a, p) => a + (p.byteLength ?? p.length), 0);
  const end = new DataView(new ArrayBuffer(22)); end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true); end.setUint32(12, csize, true); end.setUint32(16, off, true);
  return new Blob([...parts, ...central, end.buffer], { type: 'application/zip' });
}
function downloadBlob(name, blob) { const a = h('a', { href: URL.createObjectURL(blob), download: name }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); }

// Catégories de produits (table « categories », gérée dans l'espace lycée) ; valeurs par défaut si la table n'existe pas encore.
const CAT_DEFAUT = [{ nom: 'maraîcher', icone: '🍅' }, { nom: 'fleurs', icone: '🌸' }, { nom: 'aromatiques', icone: '🌿' }];
async function chargerCategories() {
  try { const { data, error } = await sb.from('categories').select('nom,icone').order('nom'); if (!error && data && data.length) return data; } catch {}
  return CAT_DEFAUT;
}

// Journal d'activité : note une action sensible (comptes, fin de campagne, sauvegarde…) ; ne bloque jamais l'action si le journal est indisponible.
async function noter(action, objet = '', detail = '') { try { await sb.rpc('noter_journal', { p_action: action, p_objet: objet, p_detail: detail }); } catch {} }
