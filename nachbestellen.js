// ═══ ERNEUT BESTELLEN: alte Bestellung → Warenkorb ═══
// Das Kundenkonto (account.html) legt bei "Erneut bestellen" die Positionen der
// alten Bestellung in localStorage "reorderItems" (und die Bestellart in
// "reorderMode") und springt auf die Startseite. index.html liest beides einmal,
// löscht es sofort und baut daraus mit dieser Datei die Warenkorb-Positionen.
//
// Regeln:
// - Preise kommen NIE aus der alten Bestellung, sondern aus der Karte, wie sie
//   jetzt auf der Seite steht (die Seite reicht sie als "karte" herein, siehe
//   karteLesen in index.html).
// - Was es nicht mehr gibt, was ausverkauft ist oder sich nicht mehr genauso
//   zusammenstellen lässt (Größe oder Extra weg), fällt weg und landet in
//   "fehlt", damit die Seite es dem Gast sagen kann.
// - Artikel eines zeitgebundenen Angebots (z. B. Mittagsmenü) nur, solange sein
//   Zeitfenster offen ist (karte.angebote[...].jetzt === true). Sonst fallen sie
//   weg und landen in "zeit".
// - Gratisgaben einer Aktion ("… (GRATIS)") fallen still weg; die Aktionslogik
//   der Seite (addFreePizzaIfNeeded) rechnet sie selbst neu.
//
// Reine Funktionen ohne DOM: läuft im Browser (window.Nachbestellen) und unter
// node --test (test/nachbestellen.test.js).
(function (wurzel) {
  'use strict';

  function rund(x) { return Math.round(x * 100) / 100; }
  function text(x) { return typeof x === 'string' ? x.trim() : ''; }
  function eigen(obj, k) { return !!obj && Object.prototype.hasOwnProperty.call(obj, k); }
  function preisOk(p) { return typeof p === 'number' && Number.isFinite(p) && p > 0; }

  function menge(q) {
    const n = Math.floor(Number(q));
    return Number.isFinite(n) && n >= 1 ? Math.min(n, 99) : 1;
  }

  function extrasNamen(pos) {
    return (Array.isArray(pos.extraDetails) ? pos.extraDetails : [])
      .map(e => text(e && e.name)).filter(Boolean);
  }

  // Schlüssel wie in speiseInWarenkorb: gleicher Name, gleiche Extras, gleiche Anmerkung = eine Zeile
  function schluessel(i) {
    return i.name + '|' + (i.extraDetails || []).map(e => e.name).join(',') + '|' + (i.note || '');
  }

  // Grundpreis und Extras eines Kartenartikels nach der heutigen Karte, oder null
  function artikelBepreisen(a, extras, karte) {
    if (a.art === 'pizza') {
      // erstes Extra ist die Größe ("20 cm"), Aufschlag 0: die Preise je Größe sind absolut
      const m = /^(\d+)\s*cm$/.exec(extras[0] || '');
      if (!m) return null;
      const groesse = Number(m[1]);
      const grund = a.preise ? a.preise[groesse] : null;
      if (!preisOk(grund)) return null;
      const details = [{ name: extras[0], price: 0 }];
      for (const z of extras.slice(1)) {
        const p = typeof karte.pizzaExtraPreis === 'function' ? karte.pizzaExtraPreis(z, groesse) : null;
        if (typeof p !== 'number' || !Number.isFinite(p) || p < 0) return null;
        details.push({ name: z, price: p });
      }
      return { grund, details };
    }

    if (a.art === 'familie') {
      // Familienpizza: die ersten "frei" Zutaten inklusive, jede weitere zum Pauschalpreis
      if (!preisOk(a.preis)) return null;
      const f = karte.familie || {};
      const details = [];
      for (const z of extras) {
        if (!Array.isArray(f.extras) || !f.extras.includes(z)) return null;
        details.push({ name: z, price: details.length < (f.frei || 0) ? 0 : f.preis });
      }
      if (details.some(d => typeof d.price !== 'number' || !Number.isFinite(d.price))) return null;
      return { grund: a.preis, details };
    }

    if (a.art === 'fest') {
      // Artikel ohne Auswahl. Mit Extras lässt er sich nicht sicher nachbauen.
      if (extras.length || !preisOk(a.preis)) return null;
      return { grund: a.preis, details: [] };
    }
    return null;   // unbekannte Art: lieber melden als falsch bepreisen
  }

  /**
   * @param {Array} positionen  items der alten Bestellung (POST /api/account/reorder/:id)
   * @param {object} karte      von der Seite gelesen (karteLesen in index.html):
   *   artikel:  { "<Name wie im Warenkorb>": { art: 'pizza'|'familie'|'fest', preis, preise: {<cm>: Preis},
   *               ausverkauft, angebot: '<Schlüssel in angebote>'|null } }
   *   zusatz:   { "<Name>": { preis, ausverkauft } }   Knöpfe aus „Dazu noch etwas?“
   *   angebote: { "<Schlüssel>": { jetzt: true|false } }  zeitgebundene Angebote
   *   pizzaExtraPreis(zutat, groesse) → Zahl oder null
   *   familie:  { extras: [Namen], preis: Pauschalpreis je weiterer Zutat, frei: Anzahl inklusive }
   *   idBasis:  Zahl, erste id der neuen Positionen
   * @returns {{ korb: Array, fehlt: string[], zeit: Array<{name: string, angebot: string}> }}
   */
  function korbAusBestellung(positionen, karte) {
    const korb = [], fehlt = [], zeit = [];
    const k = karte || {};
    const idBasis = Number(k.idBasis) || 0;
    (Array.isArray(positionen) ? positionen : []).forEach((pos, i) => {
      if (!pos || typeof pos !== 'object') return;
      const name = text(pos.name);
      if (!name) return;
      if (pos.isFree || /\(GRATIS\)\s*$/i.test(name)) return;   // Gratisgabe einer Aktion
      const extras = extrasNamen(pos);

      let preis = null;
      if (eigen(k.artikel, name)) {
        const a = k.artikel[name];
        if (a.angebot) {
          const fenster = k.angebote && k.angebote[a.angebot];
          if (!fenster || fenster.jetzt !== true) { zeit.push({ name, angebot: a.angebot }); return; }
        }
        if (!a.ausverkauft) preis = artikelBepreisen(a, extras, k);
      } else if (eigen(k.zusatz, name)) {
        const z = k.zusatz[name];
        if (!z.ausverkauft && !extras.length && preisOk(z.preis)) preis = { grund: z.preis, details: [] };
      }
      if (!preis) { fehlt.push(name); return; }

      const basePreis = rund(preis.grund + preis.details.reduce((s, e) => s + e.price, 0));
      const qty = menge(pos.qty);
      korb.push({
        id: idBasis + i, name, preis: rund(basePreis * qty), basePreis, qty,
        extraDetails: preis.details, note: text(pos.note).slice(0, 150),
      });
    });
    return { korb, fehlt, zeit };
  }

  // Neue Positionen in den bestehenden Warenkorb legen: gleiche Zeilen zusammenfassen.
  // Gratisgaben und Zusatzartikel aus „Dazu noch etwas?“ (upsell) bleiben unberührt,
  // deren Knopf nimmt sie sonst samt der nachbestellten Menge wieder heraus.
  function zusammenfuehren(bestehend, neu) {
    const korb = (Array.isArray(bestehend) ? bestehend : []).slice();
    for (const n of neu) {
      const s = schluessel(n);
      const da = korb.find(i => i && !i.isFree && !i.upsell && schluessel(i) === s);
      if (da) {
        da.qty = (da.qty || 1) + n.qty;
        da.basePreis = da.basePreis || n.basePreis;
        da.preis = rund(da.basePreis * da.qty);
      } else {
        korb.push(n);
      }
    }
    return korb;
  }

  // Ist ein Zeitfenster gerade offen? Gerechnet in deutscher Zeit, egal wo das
  // Gerät des Gastes steht.
  // fenster: { tage: [1..5] (0 = Sonntag), von: 'HH:MM', bis: 'HH:MM' } (bis ausschließlich)
  const TAGE = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  function minuten(hhmm) {
    const m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm || ''));
    return m ? Number(m[1]) * 60 + Number(m[2]) : null;
  }
  function zeitfensterOffen(fenster, datum) {
    if (!fenster || !Array.isArray(fenster.tage)) return false;
    const von = minuten(fenster.von), bis = minuten(fenster.bis);
    if (von === null || bis === null) return false;
    const d = datum instanceof Date ? datum : new Date();
    let tag, min;
    try {
      const teile = {};
      new Intl.DateTimeFormat('en-US', {
        timeZone: 'Europe/Berlin', weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
      }).formatToParts(d).forEach(p => { teile[p.type] = p.value; });
      tag = TAGE[teile.weekday];
      min = (Number(teile.hour) % 24) * 60 + Number(teile.minute);
    } catch (e) {
      tag = d.getDay();
      min = d.getHours() * 60 + d.getMinutes();
    }
    if (typeof tag !== 'number' || !Number.isFinite(min)) return false;
    return fenster.tage.includes(tag) && min >= von && min < bis;
  }

  const api = { korbAusBestellung, zusammenfuehren, zeitfensterOffen };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else wurzel.Nachbestellen = api;
})(typeof window !== 'undefined' ? window : this);
