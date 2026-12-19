// Modèle Excel verrouillé + lecture à l'import (nécessite ExcelJS chargé avant)
const CATEGORIES = ['maraîcher', 'fleurs', 'aromatiques'];
const COLS = [['espece', 28], ['categorie', 22], ['secteur', 22], ['variete', 26], ['prix', 12], ['stock', 12], ['description', 60], ['lien_photo', 40]];

async function buildTemplate(password, rows = [], secteurs = []) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Produits');
  ws.columns = COLS.map(([header, width]) => ({ header, key: header, width }));
  ws.getColumn(7).alignment = { wrapText: true, vertical: 'top' };
  const head = ws.getRow(1);
  head.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  head.eachCell((c) => { c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF2F7D3B' } }; c.protection = { locked: true }; });
  const N = 500;
  for (let r = 2; r <= N + 1; r++) for (let c = 1; c <= COLS.length; c++) ws.getCell(r, c).protection = { locked: false };
  const dv = (range, rule) => { for (let r = 2; r <= N + 1; r++) ws.getCell(range + r).dataValidation = rule; };
  // liste des catégories dans un onglet masqué « Listes » (pas de limite de longueur, virgules et accents acceptés)
  const li = wb.addWorksheet('Listes', { state: 'hidden' });
  (CATEGORIES.length ? CATEGORIES : ['maraîcher']).forEach((c, i) => { li.getCell(i + 1, 1).value = c; });
  dv('B', { type: 'list', allowBlank: true, formulae: ['Listes!$A$1:$A$' + Math.max(CATEGORIES.length, 1)], showErrorMessage: true, errorStyle: 'stop', errorTitle: 'Catégorie', error: 'Choisissez une catégorie dans la liste.' });
  // liste des secteurs existants sur le site (colonne B de l'onglet masqué) ; un autre nom reste possible après avertissement : l'import le crée
  const noms = [...new Set(secteurs.map((x) => String(x).trim()).filter(Boolean))].sort((x, y) => x.localeCompare(y, 'fr', { numeric: true }));
  noms.forEach((n, i) => { li.getCell(i + 1, 2).value = n; });
  if (noms.length) dv('C', { type: 'list', allowBlank: true, formulae: ['Listes!$B$1:$B$' + noms.length], showErrorMessage: true, errorStyle: 'warning', errorTitle: 'Secteur', error: 'Ce secteur n\'existe pas encore sur le site : il sera créé à l\'import. Continuer ?' });
  dv('E', { type: 'decimal', operator: 'greaterThanOrEqual', allowBlank: true, formulae: [0], showErrorMessage: true, errorTitle: 'Prix', error: 'Nombre positif (ex. 2,50).' });
  dv('F', { type: 'whole', operator: 'greaterThanOrEqual', allowBlank: true, formulae: [0], showErrorMessage: true, errorTitle: 'Stock', error: 'Nombre entier positif.' });
  rows.forEach((r, i) => COLS.forEach(([k], c) => { if (r[k] !== undefined && r[k] !== '') ws.getCell(i + 2, c + 1).value = r[k]; }));
  ws.views = [{ state: 'frozen', ySplit: 1 }];
  if (password) await ws.protect(password, { selectLockedCells: true, selectUnlockedCells: true, formatColumns: true, formatRows: true });

  const doc = wb.addWorksheet('Mode d\'emploi');
  doc.getColumn(1).width = 110;
  ['Remplir uniquement l\'onglet "Produits" : une ligne par produit.',
   'espece : obligatoire (ex. Tomate). categorie : choisir dans la liste. secteur : sous-catégorie interne, facultatif (ex. Fleurs 1) ; elle est créée si elle n\'existe pas. variete : facultatif (ex. Cœur de bœuf).',
   'description : texte libre, Alt+Entrée pour passer à la ligne dans la cellule.',
   'lien_photo : lien (URL) d\'une image, facultatif (on peut aussi importer une photo depuis le site).',
   'prix : prix TTC en euros (ex. 2,50). stock : entier (quantité disponible au départ).',
   'Les en-têtes sont verrouillés (ne rien renommer). Enregistrer en .xlsx puis, dans le site : Stock > Importer.',
   'Chaque ligne importée CRÉE un nouveau produit : ne réimportez pas deux fois le même fichier.'].forEach((t, i) => { doc.getCell(i + 1, 1).value = t; });
  if (password) await doc.protect(password, {});
  return wb.xlsx.writeBuffer();
}

const cellText = (c) => { const v = c.value; if (v == null) return ''; if (typeof v === 'object') return String(c.text ?? v.result ?? v.text ?? ''); return String(v); };

async function readXlsxRows(buffer) {
  const wb = new ExcelJS.Workbook(); await wb.xlsx.load(buffer);
  const ws = wb.getWorksheet('Produits') || wb.worksheets[0];
  const keys = []; ws.getRow(1).eachCell({ includeEmpty: true }, (c, i) => { keys[i] = cellText(c).trim().toLowerCase(); });
  const out = [];
  ws.eachRow((row, n) => { if (n === 1) return; const o = {}; keys.forEach((k, i) => { if (k) o[k] = cellText(row.getCell(i)).trim(); }); if (Object.values(o).some((x) => x)) out.push(o); });
  return out;
}
