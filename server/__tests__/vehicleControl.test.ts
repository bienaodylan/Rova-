import test from 'node:test';
import assert from 'node:assert/strict';
import { nextPhotosDue, requiredPhotos, tooManyComplaints } from '../engines/vehicleControl.ts';
import { bestLandmark, tidyName } from '../../src/lib/placeNames.ts';
import { matchKnown, rankSuggestions, Visit } from '../../src/lib/suggestions.ts';

const answers = (text: string) => [...text].map((c, i) => ({ clean: c === 'o', at: 1000 - i }));

test('contrôle : 3 « Non » sur les 20 dernières réponses', () => {
  assert.equal(tooManyComplaints(answers('nnoooooo')), false);
  assert.equal(tooManyComplaints(answers('nonoooon')), true);
  // Le troisième « Non » est la 21e réponse : trop ancien.
  assert.equal(tooManyComplaints(answers('nn' + 'o'.repeat(18) + 'n')), false);
  // Après de nouvelles photos validées, on repart à zéro.
  assert.equal(tooManyComplaints(answers('nnn'), 999), false);
});

test('contrôle : papiers à l’inscription, photos seules ensuite, tous les 30 jours', () => {
  assert.equal(requiredPhotos('signup').length, 8);
  assert.deepEqual(requiredPhotos('refresh'), ['front', 'back', 'inside', 'trunk']);
  assert.equal(nextPhotosDue(Date.parse('2027-01-01T00:00:00Z')), '2027-01-31T00:00:00.000Z');
});

const from = { lat: 5.39558, lng: -3.97702 };
const work = { address: 'Bureau Plateau', lat: 5.3215, lng: -4.0168 };
const gym = { address: 'Salle de sport', lat: 5.37, lng: -3.99 };
const at = (iso: string) => Date.parse(iso);

test('suggestions : l’habitude du matin passe devant le matin, celle du soir le soir', () => {
  const visits: Visit[] = [4, 5, 6, 7].flatMap((d) => [
    { ...work, at: at(`2027-01-0${d}T07:30:00Z`) },
    { ...gym, at: at(`2027-01-0${d}T18:30:00Z`) },
  ]);
  const morning = rankSuggestions({ from, visits, now: at('2027-01-08T07:20:00Z') });
  const evening = rankSuggestions({ from, visits, now: at('2027-01-08T18:20:00Z') });
  assert.equal(morning[0].title, work.address);
  assert.equal(morning[0].reason, 'habit');
  assert.equal(evening[0].title, gym.address);
});

test('suggestions : nouveau client, le moment compte', () => {
  const top = (iso: string) => rankSuggestions({ from, now: at(iso) }).map((s) => s.kind);
  assert.ok(top('2027-01-04T07:30:00Z').includes('office'));
  assert.ok(!top('2027-01-09T19:00:00Z').includes('office'));
  assert.ok(top('2027-01-09T16:00:00Z').includes('mall'));
});

test('suggestions : la maison le soir, jamais l’endroit où l’on est', () => {
  const saved = [{ name: 'Maison', address: 'Angré 8e tranche', lat: 5.41, lng: -3.99 }];
  assert.equal(rankSuggestions({ from: { lat: 5.32, lng: -4.02 }, saved, now: at('2027-01-04T19:00:00Z') })[0].title, 'Maison');
  assert.ok(!rankSuggestions({ from: saved[0], saved, now: at('2027-01-04T19:00:00Z') }).some((s) => s.title === 'Maison'));
});

test('suggestions : les destinations très demandées remontent, sans doublon', () => {
  const popular = [{ address: 'Marché Gouro', lat: 5.3502, lng: -4.0242, riders: 400 }, { address: 'Cap Sud', lat: 5.29878, lng: -3.98611, riders: 50 }];
  const list = rankSuggestions({ from: { lat: 5.34, lng: -4.0 }, popular, now: at('2027-01-04T10:00:00Z'), limit: 20 });
  assert.equal(list[0].title, 'Marché Gouro');
  assert.equal(list.filter((s) => /cap sud/i.test(s.title)).length, 1);
});

test('lieux : noms lisibles et recherche sans accents', () => {
  assert.equal(tidyName('PHARMACIE CENTRALE ANGRE'), 'Pharmacie Centrale Angre');
  assert.equal(tidyName("MARCHE DE L'AVENIR"), "Marche de L'Avenir");
  assert.equal(tidyName('CHU DE TREICHVILLE'), 'CHU de Treichville');
  assert.equal(tidyName('CNPS'), 'CNPS');
  assert.equal(tidyName('PlaYce Marcory'), 'PlaYce Marcory');
  assert.equal(matchKnown('aero', {})[0].title, 'Aéroport Félix Houphouët-Boigny');
  assert.equal(matchKnown('marche treich', {})[0].title, 'Marché de Treichville');
  assert.deepEqual(matchKnown('xyz', {}), []);
});

test('repère : la pharmacie connue plutôt que la petite enseigne collée', () => {
  const here = { lat: 5.36, lng: -3.99 };
  const list = [
    { name: 'Super U Vallon', type: 'supermarket', lat: 5.3617, lng: -3.99 },
    { name: 'Pharmacie Vallon', type: 'pharmacy', lat: 5.3606, lng: -3.99 },
    { name: '蓝宝石shapphire', type: 'restaurant', lat: 5.3601, lng: -3.99 },
    { name: 'Chez Awa', type: 'restaurant', lat: 5.3601, lng: -3.99 },
  ];
  assert.equal(bestLandmark(here, list)!.name, 'Pharmacie Vallon');
  assert.equal(bestLandmark(here, [list[2]]), null);
});
