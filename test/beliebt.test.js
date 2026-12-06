// „Beliebt“ (beliebt.js, beliebt-server.js): Namen zurückführen, zählen, auswählen,
// Anschlussstellen. Läuft ohne Datenbank: npm test
const test   = require('node:test');
const assert = require('node:assert/strict');
const fs     = require('node:fs');
const path   = require('node:path');
const B = require('../beliebt');
const S = require('../beliebt-server');

const wurzel = path.join(__dirname, '..');
const index  = fs.readFileSync(path.join(wurzel, 'index.html'), 'utf8');
const server = fs.readFileSync(path.join(wurzel, 'server.js'), 'utf8');
const MENU = require('../Menue/menu.json');
const KARTE = B.kartenIndex(MENU);
const zu = n => { const a = B.zurueckfuehren(n, KARTE); return a ? a.name : null; };

test('Namen wie die Seite sie bildet → Kartenartikel', () => {
  assert.equal(zu('1 Margherita'), '1 Margherita');                 // openPizza: Nummer + Name, Größe als Extra
  assert.equal(zu('01 Margherita'), '1 Margherita');                // mit führender Null
  assert.equal(zu('  1   margherita '), '1 Margherita');
  assert.equal(zu('Familienpizza XL'), '66 Familienpizza XL');      // openPizzaPopup: ohne Nummer
  assert.equal(zu('201 Pizzabrötchen'), '68 Pizzabrötchen');        // „Dazu noch etwas?“: Nummer der Vorlage, Name der Karte
  assert.equal(zu('Margherita (28 cm)'), '1 Margherita');           // Größe am Namen
  assert.equal(zu('Margherita 28 cm'), '1 Margherita');
  assert.equal(zu('Pizza Margherita 22 cm (GRATIS)'), null);        // Gratisgabe zählt nicht
  assert.equal(zu('Unbekanntes Gericht'), null);
  assert.equal(zu(''), null);
});

test('Getränke und Mittagsmenü zählen nicht', () => {
  for (const n of ['Coca Cola 0,33 L', 'Coca Cola 1 L', 'M1 Menü Nr. 1', 'Menü Nr. 3']) {
    const a = B.zurueckfuehren(n, KARTE);
    assert.ok(a && a.zaehlt === false, n);
  }
  assert.equal(B.zurueckfuehren('1 Margherita', KARTE).zaehlt, true);
  assert.equal(B.zurueckfuehren('102 Lasagne', KARTE).zaehlt, true);
});

function bestellung(...items) { return { items: items.map(([name, qty]) => ({ name, qty })) }; }

test('Zählen: nach Menge sortiert, nur Namen, höchstens 12', () => {
  const liste = [];
  for (let i = 0; i < 10; i++) liste.push(bestellung(['1 Margherita', 2], ['Coca Cola 0,33 L', 3], ['70 Spaghetti Bolognese', 1]));
  liste.push(bestellung(['201 Pizzabrötchen', 4], ['M2 Menü Nr. 2', 5], ['Familienpizza XL', 1]));
  const r = B.zaehlen(liste, KARTE);
  assert.equal(r.positionen, 20 + 10 + 4 + 1);                     // ohne Cola, ohne Mittagsmenü
  assert.deepEqual(r.artikel, ['1 Margherita', '70 Spaghetti Bolognese', '68 Pizzabrötchen', '66 Familienpizza XL']);
  assert.ok(r.artikel.every(n => typeof n === 'string'));
  const belaege = MENU.kategorien.find(k => k.id === 'pizza-belaege').items;
  const viele = [];
  for (let i = 0; i < 20; i++) viele.push(bestellung([belaege[i].num + ' ' + belaege[i].name, 2]));
  assert.equal(B.zaehlen(viele, KARTE).artikel.length, 12);
});

test('Unter 30 gezählten Positionen: leere Liste', () => {
  const wenig = [bestellung(['1 Margherita', 10], ['Coca Cola 0,33 L', 50]), bestellung(['70 Spaghetti Bolognese', 19])];
  const r = B.zaehlen(wenig, KARTE);
  assert.equal(r.positionen, 29);
  assert.deepEqual(r.artikel, []);
  assert.deepEqual(B.zaehlen([], KARTE).artikel, []);
  assert.equal(B.zaehlen([bestellung(['1 Margherita', 30])], KARTE).artikel.length, 1);
});

test('Auswahl der Seite: nur was es gibt, nicht ausverkauft, höchstens 6', () => {
  const karte = ['1 Margherita', '33 Salami', '70 Spaghetti Bolognese', '68 Pizzabrötchen', '66 Familienpizza XL', '102 Lasagne', '144 Schlemmerschnitzel', '7 Funghi']
    .map(n => ({ schluessel: B.schluessel(n), ausverkauft: n === '33 Salami' }));
  const namen = ['33 Salami', '1 Margherita', 'Gibt es nicht', '70 Spaghetti Bolognese', '68 Pizzabrötchen', '66 Familienpizza XL', '102 Lasagne', '144 Schlemmerschnitzel', '7 Funghi'];
  assert.deepEqual(B.auswahl(namen, karte), [0, 2, 3, 4, 5, 6]);
  assert.deepEqual(B.auswahl([], karte), []);
});

test('Server: zählt nur echte Bestellungen der letzten 60 Tage, ohne Zahlen in der Antwort', async () => {
  let abfrage = null;
  const Order = { find(q) { abfrage = q; return { select() { return { lean: async () => [bestellung(['1 Margherita', 30])] }; } }; } };
  const jetzt = new Date('2026-12-06T12:00:00Z');
  const artikel = await S.berechnen({ Order, menuDatei: path.join(wurzel, 'Menue', 'menu.json'), jetzt });
  assert.deepEqual(artikel, ['1 Margherita']);
  assert.deepEqual(abfrage.status, { $nin: ['cancelled', 'awaiting_payment'] });
  assert.equal(abfrage.createdAt.$gte.toISOString(), '2026-10-07T12:00:00.000Z');
  assert.ok(!('source' in abfrage));                                // Web und Kasse
});

test('Anschlussstellen', () => {
  assert.match(server, /require\('\.\/beliebt-server'\)\(app, \{ Order, menuDatei: path\.join\(__dirname, 'Menue', 'menu\.json'\) \}\)/);
  assert.match(index, /<section id="beliebt" class="beliebt"[^>]*hidden><\/section>/);
  const i = index.indexOf('id="beliebt"');
  assert.ok(i > index.indexOf('id="wie-letztes-mal"') && i < index.indexOf('<!-- KARTE:START'));
  assert.match(index, /<script src="beliebt\.js"><\/script>/);
  assert.match(index, /Beliebt\.starten\(\{ backend: window\.FLUEVATE_BACKEND, abschnitt: 'beliebt' \}\)/);
  const quelle = fs.readFileSync(path.join(wurzel, 'beliebt.js'), 'utf8');
  assert.match(quelle, /el\.click\(\)/);                             // Original-Eintrag auslösen
  assert.doesNotMatch(quelle, /warenkorb|localStorage/);
});
