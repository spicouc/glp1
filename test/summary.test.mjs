// Resum de la fitxa: quina dosi "propera" es mostra i com es recompten les
// dosis que queden. Guanya la font MÉS NOVA: l'última dosi registrada, tret
// que la pauta s'hagi canviat després (llavors la pauta és la decisió nova).

import test from 'node:test';
import assert from 'node:assert/strict';
import { summaryOf, amountLabel } from '../js/ui/components/summary.js';
import {
  createPatient,
  createTreatment,
  createPen,
  createAdministration,
  createSchedule,
} from '../js/core/model.js';

/** Ploma Mounjaro de 5 mg / 240 clics (2,5 mg = 30 clics, 5 mg = 60 clics). */
function fixture({ real = null, extraSchedule = null } = {}) {
  const patient = createPatient({ code: 'P-RESUM' });
  const treatment = createTreatment({ drugId: 'mounjaro', startDate: '2026-11-01' });
  const pen = createPen({
    presentationMg: 5, startDate: '2026-11-01', initialCapacity: 240, capacityUnit: 'clicks',
  });
  treatment.pens.push(pen);
  if (extraSchedule) treatment.schedules.push(createSchedule(extraSchedule));
  if (real) {
    treatment.administrations.push(createAdministration({
      date: real.date,
      penId: pen.id,
      mode: 'clicks',
      value: real.amount,
      amount: real.amount,
      unit: 'clicks',
      mg: real.mg ?? null,
    }));
  }
  patient.treatments.push(treatment);
  return { patient, treatment, pen };
}

test('cas Sonia: l\'última dosi real mana sobre la pauta (60, no 30)', () => {
  // pauta de 2,5 mg = 30 clics, però l'usuari va punxar 60 clics
  const { patient } = fixture({ real: { date: '2026-11-15', amount: 60, mg: 5 } });
  const s = summaryOf(patient);

  assert.equal(s.nextSource, 'real', 'guanya la dosi registrada');
  assert.equal(s.nextAmount, 60, 'la propera dosi és la de 60 clics');
  assert.equal(s.nextRow.amount, 30, 'la projecció de la pauta continua dient 30 (no es fa servir)');
  assert.equal(amountLabel(s.nextAmount, s.pen.capacityUnit), '60 clics');

  // saldo 240 − 60 = 180 → a 60 clics per dosi, 3 dosis completes
  assert.equal(s.balance, 180);
  assert.equal(s.doses.completes, 3, 'el recompte es fa a partir de 60, no de 30');
  assert.equal(s.doses.remainder, 0);
  assert.equal(s.doses.valid, true);
});

test('si la pauta es canvia DESPRÉS de l\'última dosi, mana la pauta', () => {
  const { patient } = fixture({
    real: { date: '2026-11-15', amount: 60, mg: 5 },
    // fase nova posterior a l'última dosi: baixa a 2,5 mg (30 clics)
    extraSchedule: { startDate: '2026-11-20', mode: 'standard', value: 2.5, intervalDays: 7 },
  });
  const s = summaryOf(patient);

  assert.equal(s.nextSource, 'projected', 'guanya la pauta (és la decisió més nova)');
  assert.equal(s.nextAmount, 30, 'propera dosi = 2,5 mg = 30 clics');
  assert.equal(s.doses.completes, 6, 'saldo 180 a 30 clics → 6 dosis');
});

test('sense dosi registrada, la propera dosi surt de la pauta (com sempre)', () => {
  const { patient } = fixture();
  const s = summaryOf(patient);

  assert.equal(s.nextSource, 'projected');
  assert.equal(s.nextAmount, 30, 'pauta inicial de 2,5 mg = 30 clics');
  assert.equal(s.doses.completes, 8, 'saldo 240 a 30 clics → 8 dosis');
  assert.ok(s.doses.valid);
});
