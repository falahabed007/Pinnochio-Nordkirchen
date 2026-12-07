// GitHub Pages (.github/workflows/deploy.yml): veröffentlicht wird nur eine
// Erlaubt-Liste, nicht das ganze Repo (Pinocchio Nordkirchen seit Zweig optimierung, 07.12.2026). Prüft, dass alles, was die vier Seiten
// laden, auf der Liste steht, und Servercode, Daten und Skripte nicht.
const test   = require('node:test');
const assert = require('node:assert/strict');
const fs     = require('node:fs');
const path   = require('node:path');

const wurzel = path.join(__dirname, '..');
const yml = fs.readFileSync(path.join(wurzel, '.github', 'workflows', 'deploy.yml'), 'utf8');
const SEITEN = ['index.html', 'account.html', 'impressum.html', 'datenschutz.html'];

function liste() {
  const dateien = /for f in ([\s\S]*?); do/.exec(yml);
  const ordner  = /for d in ([\s\S]*?); do/.exec(yml);
  assert.ok(dateien && ordner, 'Erlaubt-Liste im Workflow nicht gefunden');
  const teile = t => t.replace(/\\\n/g, ' ').split(/\s+/).filter(Boolean);
  return { dateien: teile(dateien[1]), ordner: teile(ordner[1]) };
}

// Lokale Pfade, die eine Seite lädt: src/href-Attribute und 'img/…'-Pfade im Skript
function geladen(datei) {
  const html = fs.readFileSync(path.join(wurzel, datei), 'utf8');
  const pfade = new Set();
  for (const m of html.matchAll(/\b(?:src|href)\s*=\s*["']([^"'#][^"']*)["']/g)) pfade.add(m[1]);
  for (const m of html.matchAll(/['"]((?:img|fonts|vendor)\/[^'"]+)['"]/g)) pfade.add(m[1]);
  return [...pfade]
    .filter(p => !/^(https?:|mailto:|tel:|javascript:|data:|\/\/)/.test(p))
    .filter(p => !p.includes('${') && !p.includes("' +"))
    .map(p => p.split(/[?#]/)[0]);
}

test('Workflow lädt nur _site hoch, nicht das ganze Repo', () => {
  assert.match(yml, /upload-pages-artifact@v3\s*\n\s*with:\s*\n\s*path: '_site'/);
  assert.doesNotMatch(yml, /path: '\.'/);
});

test('alles, was die vier Seiten laden, steht auf der Erlaubt-Liste und liegt im Repo', () => {
  const { dateien, ordner } = liste();
  for (const s of SEITEN) assert.ok(dateien.includes(s), s);
  assert.ok(dateien.includes('CNAME'));
  for (const s of SEITEN) {
    for (const p of geladen(s)) {
      const drin = dateien.includes(p) || ordner.some(o => p.startsWith(o + '/'));
      assert.ok(drin, `${s} lädt ${p}, der Workflow veröffentlicht es nicht`);
      // Bilder unter img/menu/ baut ein Skript nur bei Bedarf zusammen (derzeit keine)
      if (!/^img\/menu\/.*\/?$/.test(p)) assert.ok(fs.existsSync(path.join(wurzel, p)), `${p} fehlt im Repo`);
    }
  }
  for (const f of dateien) assert.ok(fs.existsSync(path.join(wurzel, f)), `${f} fehlt im Repo`);
  for (const o of ordner) assert.ok(fs.statSync(path.join(wurzel, o)).isDirectory(), `${o} ist kein Ordner`);
});

test('Servercode, Daten, Skripte und Tests sind nicht öffentlich', () => {
  const { dateien, ordner } = liste();
  const alles = [...dateien, ...ordner];
  const verboten = ['server.js', 'package.json', 'package-lock.json', 'render.yaml', 'stammdaten.json',
    'bestellung.js', 'kasse.js', 'kundenkonto.js', 'auto-annahme.js', 'printnode-helper.js',
    'zaehlung-server.js', 'seo-einsetzen.js', 'beliebt-server.js', 'app-symbole.py',
    'werbung-server.js', 'werkzeug-server.js', 'bestellmails.js', '.gitignore',
    'Menue', 'docs', 'test', 'node_modules', '.github', '.git', '.env', '.'];
  // Gegenprobe: alles, was im Repo liegt und nicht auf der Liste steht, ist kein Teil einer Seite
  const oben = fs.readdirSync(wurzel).filter(f => !alles.includes(f) && !['node_modules', '.git'].includes(f));
  for (const f of oben) assert.ok(!SEITEN.some(s => geladen(s).includes(f)), `${f} wird geladen, steht aber nicht auf der Liste`);
  // Alle HTML-Seiten des Repos werden veröffentlicht (alte Links, Weiterleitung von onrender.com)
  for (const f of fs.readdirSync(wurzel).filter(f => f.endsWith('.html'))) assert.ok(dateien.includes(f), `${f} fehlt auf der Liste`);
  for (const v of verboten) assert.ok(!alles.includes(v), `${v} darf nicht auf die Liste`);
  // In den veröffentlichten Ordnern liegt nur, was der Browser braucht
  for (const o of ordner) {
    const unpassend = fs.readdirSync(path.join(wurzel, o), { recursive: true })
      .filter(f => /\.(js|json|py|txt|tsv|env)$/i.test(f));
    assert.deepEqual(unpassend, [], o);
  }
  // Notizen in den Ordnern (img/menu/QUELLEN.md) löscht der Workflow aus _site
  assert.match(yml, /find _site -type f -name '\*\.md' -delete/);
});
