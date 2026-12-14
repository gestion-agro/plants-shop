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
  document.querySelector('.tabs button.on')?.scrollIntoView({ inline: 'center', block: 'nearest' });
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
  try { const r = error.context; if (r && typeof r.json === 'function') { const j = await r.clone().json(); if (j && (j.error || j.message)) return `${j.error || j.message} (code ${r.status})`; return `Erreur ${r.status}`; } } catch {}
  return error.message || String(error);
}
