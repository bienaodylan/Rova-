import assert from 'node:assert/strict';
import test from 'node:test';
import { lookAround, nearestOnLine, osmType } from '../engines/osmAround.ts';
import { bestStreet, describePoint, exactPlace, isMergedZone, nearTo, streetName } from '../../src/lib/placeNames.ts';

test('Vraies rues gardées, codes écartés', () => {
  assert.equal(streetName('1-758 Bd de la Republique'), 'Boulevard de la Republique');
  assert.equal(streetName('Av. Kone Tiemoko Meyliet'), 'Avenue Kone Tiemoko Meyliet');
  assert.equal(streetName('Rue Docteur Laurent Cowppli-Bony'), 'Rue Docteur Laurent Cowppli-Bony');
  for (const code of ['Rue L127', 'L 84', 'BP 1320', '002-14', 'E 59', 'Est 53', 'P 134', 'Unnamed Road', 'ETAGE']) assert.equal(streetName(code), null, code);
});

test('Deux tranches collées ne sont jamais une adresse', () => {
  assert.ok(isMergedZone('8e et 9e tranche'));
  assert.ok(isMergedZone('7ème - 8ème Tranche'));
  assert.ok(!isMergedZone('Angré 8e tranche') && !isMergedZone('9e tranche') && !isMergedZone('Pharmacie du 8e, Angré'));
  assert.deepEqual(describePoint({ area: '8e et 9e tranche' }, 'Ma position'), { title: 'Ma position', detail: '' });
});

test('Aura Lounge : le lieu exact, puis la rue quand le lieu est loin', () => {
  const here = { lat: 5.40039, lng: -3.94763 };
  const list = [
    { name: 'FERINOX', type: 'manufacturer', lat: 5.4004, lng: -3.94763 },
    { name: 'Aura Lounge', type: 'lounge_bar', lat: 5.40038, lng: -3.94764 },
    { name: 'Wassa shop djorobité', type: 'market', lat: 5.40013, lng: -3.9476 },
  ];
  assert.equal(exactPlace(here, list)!.name, 'Aura Lounge');
  assert.equal(exactPlace({ lat: 5.4016, lng: -3.9476 }, list), null);
  const streets = [{ name: "Rue N'Guessan Laurent Dogoh", lat: 5.40038, lng: -3.94753 }, { name: 'Rue Justin Léon Maxime Ékra', lat: 5.40051, lng: -3.94774 }];
  assert.equal(bestStreet(here, streets), "Rue N'Guessan Laurent Dogoh");
  assert.deepEqual(describePoint({ place: 'Aura Lounge', street: bestStreet(here, streets), area: 'Cocody' }, ''), { title: 'Aura Lounge', detail: "Rue N'Guessan Laurent Dogoh" });
  assert.deepEqual(describePoint({ street: 'Avenue Koné Tiemoko Meyliet', landmark: 'PHARMACIE LES ARUMS', area: 'Angré' }, ''), { title: 'Avenue Koné Tiemoko Meyliet', detail: 'Près de la Pharmacie les Arums, Angré' });
});

test('Un lieu célèbre à 20 m passe avant une petite enseigne à 5 m', () => {
  const here = { lat: 5.358015, lng: -3.990268 };
  const casino = { name: 'Casino 2 Plateaux', type: 'supermarket', lat: 5.35815, lng: -3.99015 };
  const hayat = { name: 'Hayat', type: 'restaurant', lat: 5.35805, lng: -3.9903 };
  assert.equal(exactPlace(here, [hayat, casino], [casino])!.name, 'Casino 2 Plateaux');
  assert.equal(exactPlace(here, [hayat], [])!.name, 'Hayat');
});

test('Le nom d’usage remplace le nouveau nom officiel', () => {
  assert.equal(streetName('Bd des Martyrs'), 'Boulevard Latrille');
  assert.equal(streetName('Avenue Kablan Duncan'), 'Rue des Jardins');
  assert.equal(streetName('Boulevard Félix Houphouët Boigny'), 'Boulevard VGE');
});

test('Une commune seule n’est jamais un départ', () => {
  for (const area of ['Cocody', 'Yopougon', 'Port-Bouët', 'Abidjan', 'Le Plateau']) assert.deepEqual(describePoint({ area }, 'Ma position'), { title: 'Ma position', detail: '' });
  assert.deepEqual(describePoint({ area: 'Angré' }, 'Ma position'), { title: 'Ma position', detail: 'Angré' });
});

test('OpenStreetMap : la rue se mesure à son point le plus proche', () => {
  const line = [{ lat: 5.35, lon: -4 }, { lat: 5.37, lon: -4 }];
  assert.ok(Math.abs(nearestOnLine(5.36, -3.9999, line.map((p) => [p.lat, p.lon])).metres - 11) < 1);
  const around = lookAround(5.36, -3.9999, [{
    streets: [['Boulevard Latrille', [[5.35, -4], [5.37, -4]]], ['Rue Trop Loin', [[5.4, -4], [5.41, -4]]]],
    places: [['Pharmacie du Test', 'pharmacy', 5.3601, -3.9998]],
    areas: [['Angré', 5.361, -3.999]],
  }]);
  assert.equal(around.streets.length, 1);
  assert.deepEqual([osmType('place_of_worship', 'muslim'), osmType('hospital', 'clinic'), osmType('park', 'bench')], ['mosque', 'hospital', null]);
  assert.deepEqual([around.places.length, around.places[0].type, around.area], [1, 'pharmacy', 'Angré']);
  assert.equal(bestStreet({ lat: 5.36, lng: -3.9999 }, around.streets), 'Boulevard Latrille');
});

test('Les noms communs ne servent pas de repère', () => {
  const at = { lat: 5.36, lng: -4 };
  for (const name of ['Kiosque', 'Boutique', 'Buvette Traditionnelle', 'Kiosque à café', 'Mini restaurant', 'Quincaillerie Générale', 'Pharmacie']) {
    assert.equal(exactPlace(at, [{ name, type: 'store', ...at }]), null, name);
  }
  for (const name of ['Maquis Les délices du Virage', 'Pharmacie Des Jardins', 'Casino 2 Plateaux', 'Café des Jardins']) {
    assert.equal(exactPlace(at, [{ name, type: 'store', ...at }])?.name, name);
  }
});

test('Français correct devant un repère', () => {
  assert.deepEqual(['École Le Fleuron', 'Collège Kema', 'Mosquée Salam', 'Casino 2 Plateaux'].map(nearTo), ['Près de l’École Le Fleuron', 'Près du Collège Kema', 'Près de la Mosquée Salam', 'Près de Casino 2 Plateaux']);
});
