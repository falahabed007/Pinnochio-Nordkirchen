// "Erneut bestellen": alte Bestellung → Warenkorb (nachbestellen.js) und wo es in
// index.html hängt. Läuft ohne Datenbank und Netz: npm test
const test   = require('node:test');
const assert = require('node:assert/strict');
const fs     = require('node:fs');
const path   = require('node:path');
const { korbAusBestellung, zusammenfuehren, zeitfensterOffen } = require('../nachbestellen');

// Karte, wie karteLesen in index.html sie hereinreicht (Preise wie auf der Seite)
function karte(mehr = {}) {
  const sonder = ['Lachs', 'Gyrosfleisch'];
  const pizzaExtraPreis = (z, g) => !['Zwiebeln', 'Mais', ...sonder].includes(z) ? null
    : g === 28 && sonder.includes(z) ? { Lachs: 2, Gyrosfleisch: 1 }[z]
    : { 20: 0.5, 28: 0.5, 31: 2 }[g];
  return {
    idBasis: 1000,
    artikel: {
      '1 Margherita':        { art: 'pizza', preise: { 20: 4.5, 28: 6.5, 31: 8.5 }, preis: 4.5, ausverkauft: false, angebot: null },
      '9 Spinat':            { art: 'pizza', preise: { 20: null, 28: 7.5, 31: 9.5 }, preis: 7.5, ausverkauft: false, angebot: null },
      'Familienpizza XL':    { art: 'familie', preis: 17, ausverkauft: false, angebot: null },
      '68 Pizzabrötchen':    { art: 'fest', preis: 3.5, ausverkauft: false, angebot: null },
      '70 Spaghetti Bolognese': { art: 'fest', preis: 9, ausverkauft: false, angebot: null },
      'Coca Cola 0,33 l':    { art: 'fest', preis: 2.5, ausverkauft: false, angebot: null },
      'Tiramisu':            { art: 'fest', preis: 4.5, ausverkauft: true, angebot: null },
      'Menü Nr. 1':          { art: 'fest', preis: 11, ausverkauft: false, angebot: 'mittagsmenue' },
    },
    zusatz: {
      'Coca Cola 0,33 L':           { preis: 2.5, ausverkauft: false },
      '201 Pizzabrötchen':          { preis: 3.5, ausverkauft: true },
      '202 Pizzabrötchen mit Käse': { preis: 6.5, ausverkauft: false },
    },
    angebote: { mittagsmenue: { jetzt: true } },
    pizzaExtraPreis,
    familie: { extras: ['Zwiebeln', 'Mais', 'Salami', 'Lachs'], preis: 1.5, frei: 3 },
    ...mehr,
  };
}

test('Preise kommen aus der Karte, nie aus der alten Bestellung', () => {
  const r = korbAusBestellung([
    { name: '68 Pizzabrötchen', price: 0.01, qty: 2, extraDetails: [], note: '' },
  ], karte());
  assert.deepEqual(r.fehlt, []);
  assert.equal(r.korb.length, 1);
  const p = r.korb[0];
  assert.equal(p.basePreis, 3.5);
  assert.equal(p.preis, 7);
  assert.equal(p.qty, 2);
});

test('Format wie speiseInWarenkorb (id, name, preis, basePreis, qty, extraDetails, note)', () => {
  const [p] = korbAusBestellung([{ name: '70 Spaghetti Bolognese', price: 9, qty: 1, extraDetails: [], note: 'scharf', _id: 'x' }], karte()).korb;
  assert.deepEqual(Object.keys(p).sort(), ['basePreis', 'extraDetails', 'id', 'name', 'note', 'preis', 'qty']);
  assert.equal(typeof p.id, 'number');
  assert.equal(typeof p.preis, 'number');
  assert.equal(p.note, 'scharf');
  assert.equal('_id' in p, false);
});

test('Pizza mit Größe und Extras: Grundpreis der Größe plus Extra-Preise der Größe', () => {
  const r = korbAusBestellung([
    { name: '1 Margherita', price: 99, qty: 1, extraDetails: [{ name: '28 cm', price: 0 }, { name: 'Zwiebeln', price: 9 }, { name: 'Lachs', price: 9 }] },
    { name: '1 Margherita', price: 99, qty: 3, extraDetails: [{ name: '31 cm', price: 0 }, { name: 'Mais', price: 0 }] },
    { name: '1 Margherita', price: 99, qty: 1, extraDetails: [{ name: '20 cm', price: 0 }] },
  ], karte());
  assert.deepEqual(r.fehlt, []);
  assert.equal(r.korb[0].basePreis, 6.5 + 0.5 + 2);
  assert.deepEqual(r.korb[0].extraDetails, [{ name: '28 cm', price: 0 }, { name: 'Zwiebeln', price: 0.5 }, { name: 'Lachs', price: 2 }]);
  assert.equal(r.korb[1].basePreis, 10.5);
  assert.equal(r.korb[1].preis, 31.5);
  assert.equal(r.korb[2].basePreis, 4.5);
});

test('Pizza: Größe, die es nicht mehr gibt, unbekanntes Extra oder keine Größe → weglassen und melden', () => {
  const r = korbAusBestellung([
    { name: '9 Spinat', qty: 1, extraDetails: [{ name: '20 cm', price: 0 }] },
    { name: '1 Margherita', qty: 1, extraDetails: [{ name: '28 cm', price: 0 }, { name: 'Trüffel', price: 5 }] },
    { name: '1 Margherita', qty: 1, extraDetails: [] },
    { name: '1 Margherita', qty: 1, extraDetails: [{ name: '22 cm', price: 0 }] },
  ], karte());
  assert.equal(r.korb.length, 0);
  assert.deepEqual(r.fehlt, ['9 Spinat', '1 Margherita', '1 Margherita', '1 Margherita']);
});

test('Familienpizza: drei Zutaten inklusive, jede weitere zum Pauschalpreis der Seite', () => {
  const [p] = korbAusBestellung([
    { name: 'Familienpizza XL', price: 1, qty: 1, extraDetails: ['Zwiebeln', 'Mais', 'Salami', 'Lachs'].map(name => ({ name, price: 0 })) },
  ], karte()).korb;
  assert.equal(p.basePreis, 18.5);
  assert.deepEqual(p.extraDetails.map(e => e.price), [0, 0, 0, 1.5]);
  const r = korbAusBestellung([{ name: 'Familienpizza XL', qty: 1, extraDetails: [{ name: 'Kaviar' }] }], karte());
  assert.deepEqual(r.fehlt, ['Familienpizza XL']);
});

test('nicht mehr auf der Karte oder ausverkauft → weglassen und melden', () => {
  const r = korbAusBestellung([
    { name: '999 Gibt es nicht', price: 5, qty: 1, extraDetails: [] },
    { name: 'Tiramisu', price: 4.5, qty: 1, extraDetails: [] },
    { name: '68 Pizzabrötchen', price: 3.5, qty: 1, extraDetails: [] },
  ], karte());
  assert.deepEqual(r.fehlt, ['999 Gibt es nicht', 'Tiramisu']);
  assert.deepEqual(r.korb.map(p => p.name), ['68 Pizzabrötchen']);
});

test('fester Artikel mit Extras lässt sich nicht nachbauen → melden', () => {
  const r = korbAusBestellung([{ name: '70 Spaghetti Bolognese', qty: 1, extraDetails: [{ name: 'Mit Käse überbacken', price: 1 }] }], karte());
  assert.deepEqual(r.fehlt, ['70 Spaghetti Bolognese']);
});

test('Zusatzartikel aus „Dazu noch etwas?“: Preis vom Knopf, ausverkauft → melden', () => {
  const r = korbAusBestellung([
    { name: 'Coca Cola 0,33 L', price: 0.5, qty: 2, extraDetails: [] },
    { name: '201 Pizzabrötchen', price: 3.5, qty: 1, extraDetails: [] },
    { name: '202 Pizzabrötchen mit Käse', price: 6.5, qty: 1, extraDetails: [{ name: 'Extra', price: 1 }] },
  ], karte());
  assert.deepEqual(r.korb.map(p => [p.name, p.basePreis, p.preis]), [['Coca Cola 0,33 L', 2.5, 5]]);
  assert.equal('upsell' in r.korb[0], false);   // normale Zeile, der Knopf nimmt sie nicht heraus
  assert.deepEqual(r.fehlt, ['201 Pizzabrötchen', '202 Pizzabrötchen mit Käse']);
});

test('Mittagsmenü im Zeitfenster: Kartenpreis', () => {
  const r = korbAusBestellung([{ name: 'Menü Nr. 1', price: 1, qty: 2, extraDetails: [] }], karte());
  assert.deepEqual(r.fehlt, []);
  assert.deepEqual(r.zeit, []);
  assert.equal(r.korb[0].basePreis, 11);
  assert.equal(r.korb[0].preis, 22);
});

test('Mittagsmenü außerhalb des Zeitfensters oder bei unbekanntem Fenster → weglassen, eigene Meldung', () => {
  const pos = [{ name: 'Menü Nr. 1', qty: 1, extraDetails: [] }, { name: '68 Pizzabrötchen', qty: 1 }];
  for (const angebote of [{ mittagsmenue: { jetzt: false } }, { mittagsmenue: {} }, {}, undefined]) {
    const r = korbAusBestellung(pos, karte({ angebote }));
    assert.deepEqual(r.korb.map(p => p.name), ['68 Pizzabrötchen']);
    assert.deepEqual(r.fehlt, []);
    assert.deepEqual(r.zeit, [{ name: 'Menü Nr. 1', angebot: 'mittagsmenue' }]);
  }
});

test('Gratisgabe einer Aktion und Unbrauchbares fallen still weg, Menge wird begrenzt', () => {
  const r = korbAusBestellung([
    { name: 'Pizza Margherita 22 cm (GRATIS)', price: 0, qty: 1 },
    { name: '68 Pizzabrötchen', isFree: true, qty: 1 },
    null, 'x', { name: '' }, { price: 5 },
    { name: '68 Pizzabrötchen', qty: -3 },
    { name: '70 Spaghetti Bolognese', qty: 5000 },
  ], karte());
  assert.deepEqual(r.fehlt, []);
  assert.deepEqual(r.korb.map(p => p.qty), [1, 99]);
});

test('Name einer alten Position darf keinen Prototyp-Eintrag treffen', () => {
  const r = korbAusBestellung([{ name: 'constructor', qty: 1 }, { name: '__proto__', qty: 1 }], karte());
  assert.deepEqual(r.korb, []);
  assert.deepEqual(r.fehlt, ['constructor', '__proto__']);
});

test('keine Positionen oder kein Array → leerer Warenkorb, keine Meldung', () => {
  for (const x of [[], null, undefined, {}, 'x']) {
    assert.deepEqual(korbAusBestellung(x, karte()), { korb: [], fehlt: [], zeit: [] });
  }
});

test('zusammenfuehren: gleiche Zeile erhöht die Menge, Gratisgabe und Zusatzartikel bleiben unberührt', () => {
  const bestehend = [
    { id: 1, name: '68 Pizzabrötchen', preis: 3.5, basePreis: 3.5, qty: 1, extraDetails: [], note: '' },
    { id: 2, name: 'Pizza Margherita 22 cm (GRATIS)', preis: 0, basePreis: 0, isFree: true },
    { id: 3, name: 'Coca Cola 0,33 L', preis: 2.5, upsell: true },
  ];
  const neu = korbAusBestellung([
    { name: '68 Pizzabrötchen', qty: 2, extraDetails: [] },
    { name: '68 Pizzabrötchen', qty: 1, extraDetails: [], note: 'extra knusprig' },
    { name: 'Coca Cola 0,33 L', qty: 1, extraDetails: [] },
  ], karte()).korb;
  const k = zusammenfuehren(bestehend, neu);
  assert.equal(k.length, 5);
  assert.equal(k[0].qty, 3);
  assert.equal(k[0].preis, 10.5);
  assert.equal(k[1].isFree, true);
  assert.equal(k[2].upsell, true);
  assert.equal(k[2].preis, 2.5);
  assert.equal(k[3].note, 'extra knusprig');
  assert.equal(k[4].name, 'Coca Cola 0,33 L');
  assert.equal(k[4].basePreis, 2.5);
});

test('zeitfensterOffen rechnet in deutscher Zeit (Mo–Fr 11:30 bis 15:00)', () => {
  const f = { tage: [1, 2, 3, 4, 5], von: '11:30', bis: '15:00' };
  // Freitag, 4.12.2026 (MEZ = UTC+1)
  assert.equal(zeitfensterOffen(f, new Date('2026-12-04T10:30:00Z')), true);    // 11:30
  assert.equal(zeitfensterOffen(f, new Date('2026-12-04T10:29:00Z')), false);   // 11:29
  assert.equal(zeitfensterOffen(f, new Date('2026-12-04T13:59:00Z')), true);    // 14:59
  assert.equal(zeitfensterOffen(f, new Date('2026-12-04T14:00:00Z')), false);   // 15:00
  // Samstag, 5.12.2026, 12:00
  assert.equal(zeitfensterOffen(f, new Date('2026-12-05T11:00:00Z')), false);
  // Sommerzeit: Montag, 6.7.2026, 12:00 MESZ = 10:00 UTC
  assert.equal(zeitfensterOffen(f, new Date('2026-07-06T10:00:00Z')), true);
  assert.equal(zeitfensterOffen(f, new Date('2026-07-06T09:00:00Z')), false);   // 11:00 MESZ
  for (const kaputt of [null, {}, { tage: [1], von: 'x', bis: '15:00' }]) {
    assert.equal(zeitfensterOffen(kaputt, new Date('2026-12-04T11:00:00Z')), false);
  }
});

// ─── index.html: wo es hängt (nur gelesen) ───
const index = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const i0 = index.indexOf('ERNEUT BESTELLEN (aus dem Kundenkonto)');
const block = i0 > 0 ? index.slice(i0, index.indexOf('</script>', i0)) : '';

test('index.html lädt nachbestellen.js, liest reorderItems/reorderMode einmal und löscht sie', () => {
  assert.match(index, /<script src="nachbestellen\.js"><\/script>/);
  assert.ok(block);
  assert.match(block, /localStorage\.removeItem\(EINTRAEGE\)/);
  assert.match(block, /localStorage\.removeItem\(ART\)/);
  assert.match(block, /EINTRAEGE = 'reorderItems', ART = 'reorderMode'/);
  assert.match(block, /Nachbestellen\.korbAusBestellung\(/);
  assert.match(block, /addFreePizzaIfNeeded\(\);\s*renderWarenkorb\(\)/);   // Aktion rechnet selbst neu
  assert.match(block, /holen\('\/api\/availability'\)/);  // Ausverkauftes vom Server
  // erst nach "load"; steht der Wartebildschirm offen, erst nach dessen Schließen
  assert.match(block, /window\.addEventListener\('load'/);
  assert.match(block, /window\.dankeSchliessen = function\(\)[\s\S]*?uebernehmen\(\);/);
  // account.html schreibt genau diese Einträge
  const konto = fs.readFileSync(path.join(__dirname, '..', 'account.html'), 'utf8');
  assert.match(konto, /localStorage\.setItem\('reorderItems'/);
  assert.match(konto, /localStorage\.setItem\('reorderMode'/);
});

test('Pizzagrößen in karteLesen wie in openPizza', () => {
  const g = /const GROESSEN = \{ 20: 'mini', 28: 'normal', 31: 'maxi' \}/;
  assert.match(block, g);
  const open = index.slice(index.indexOf('function openPizza(element)'));
  for (const [cm, attr] of [[20, 'mini'], [28, 'normal'], [31, 'maxi']]) {
    assert.match(open.slice(0, 800), new RegExp(`${cm}: element\\.dataset\\.${attr}`), `${cm} cm`);
  }
});

test('Zeitfenster des Mittagsmenüs passt zum Hinweis in der Karte', () => {
  const karteBlock = index.slice(index.indexOf('KARTE:START'), index.indexOf('KARTE:ENDE'));
  const m = /<h2 class="category-title" id="mittagsmenue">[^<]*<\/h2>\s*<p class="category-note">([^<]*)<\/p>/.exec(karteBlock);
  assert.ok(m, 'Kategorie mittagsmenue mit Hinweis');
  assert.match(m[1], /Montag bis Freitag von 11\.30–15\.00 Uhr/);
  assert.match(block, /mittagsmenue: \{ titel: '[^']+', tage: \[1, 2, 3, 4, 5\], von: '11:30', bis: '15:00'/);
});

test('Zusatzartikel-Knöpfe: Name und Preis lassen sich so lesen, wie karteLesen es tut', () => {
  const knoepfe = [...index.matchAll(/onclick="(addUpsellItem\([^"]*\))"/g)].map(m => m[1]);
  assert.ok(knoepfe.length >= 1);
  for (const k of knoepfe) assert.match(k, /^addUpsellItem\('([^']+)',\s*(\d+(?:\.\d+)?)/, k);
});
