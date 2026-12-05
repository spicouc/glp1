// Pantalla «Ara»: l'única cosa que es veu en entrar a un pacient.
//
// Respon a una sola pregunta: **toca registrar la dosi?** Per això aquí no hi
// ha ni nom del fàrmac, ni ploma, ni clics, ni barres, ni setmanes, ni pes, ni
// diari: tot això viu a Registre (saldo i diari) i a Més (Tractament, Plomes,
// Pes/EA, Historial). Si en alguna data hi ha un AVÍS QUE BLOQUEJA la dosi
// (ploma esgotada, caducada) es mostra igualment: no pot passar desapercebut.
//
// El registre és el de sempre (`registerFlow` → `createQuickAdmin`): confirma
// dosi · data · ploma i ofereix Desfés.

import { h, btn, icon, emptyState, penNumber } from '../dom.js';
import { t } from '../../i18n/index.js';
import { navigate, patientPath, morePath } from '../router.js';
import { selectedTreatmentOf } from '../state.js';
import { diffDays, fmtLong, todayISO } from '../../core/dates.js';
import {
  allAdministrations,
  buildAlerts,
  nextDueDate,
  visiblePens,
} from '../../core/calc.js';
import { doseToRegister, registerDose, resolvePen } from '../components/registerFlow.js';
import { alertChips } from '../components/summary.js';

export function renderNow(patient) {
  const treatment = selectedTreatmentOf(patient);
  if (!treatment) {
    return emptyState(
      t('treatment.empty'),
      t('treatment.emptyHint'),
      btn(t('treatment.new'), { variant: 'primary', icon: 'plus', onClick: () => navigate(morePath(patient.id, 'treatment')) })
    );
  }

  const pens = visiblePens(treatment);
  const pen = resolvePen(patient, treatment);
  const today = todayISO();
  const due = nextDueDate(treatment) || today;
  const delta = diffDays(today, due); // >0 futur · <0 endarrerida
  const last = allAdministrations(treatment).slice(-1)[0] || null;
  const doneToday = Boolean(last && last.date === today);
  const next = doseToRegister(treatment, pen, due);

  // Només el que pot impedir registrar: els avisos informatius (caducitat
  // propera, setmana, pes…) es queden a les seves pestanyes.
  const blocking = buildAlerts(patient, today).filter((a) => a.severity === 'danger');

  let headline;
  let tone = '';
  if (doneToday) {
    headline = t('now.registered');
    tone = 'ok';
  } else if (delta > 0) {
    headline = delta === 1 ? t('now.dueIn1') : t('now.dueIn', { n: delta });
  } else if (delta < 0) {
    headline = delta === -1 ? t('now.dueAgo1') : t('now.dueAgo', { n: -delta });
    tone = 'alert';
  } else {
    headline = t('now.dueToday');
    tone = 'today';
  }

  const state = h('div', { class: `now__state ${tone ? `now__state--${tone}` : ''}` },
    h('span', { class: 'now__label' }, t('now.title')),
    h('strong', { class: 'now__headline' }, headline),
    h('span', { class: 'now__date' }, doneToday ? t('now.nextIs', { date: fmtLong(due) }) : fmtLong(due)));

  const cta = btn(pens.length ? t('now.register') : t('direct.newPen'), {
    variant: 'accent',
    icon: pens.length ? 'syringe' : 'plus',
    block: true,
    cls: 'now__cta',
    onClick: () => (pens.length
      ? registerDose({ patient, treatment, date: due, pen })
      : navigate(morePath(patient.id, 'pens'))),
  });

  // Context mínim per saber què es registrarà (res més).
  const doseLine = pens.length && pen && next.valid
    ? h('p', { class: 'now__dose' }, t('now.dosePen', {
        dose: next.label,
        pen: `#${penNumber(treatment.pens, pen.id)}`,
      }))
    : null;

  const warnings = [];
  if (!pens.length) {
    warnings.push(h('p', { class: 'muted warn' }, icon('alert'), ' ', t('direct.needPen')));
  } else if (!next.valid) {
    warnings.push(h('p', { class: 'muted warn' }, icon('alert'), ' ', t('now.needSchedule')));
  } else if (next.entry && next.prevista && next.prevista !== next.label) {
    warnings.push(h('p', { class: 'muted small' }, icon('info'), ' ', t('direct.planDiffers', { prevista: next.prevista })));
  }

  const alerts = alertChips(blocking);

  return h('div', { class: 'now' },
    state,
    cta,
    doseLine,
    ...warnings,
    alerts,
    h('div', { class: 'now__links' },
      btn(t('now.toRegister'), {
        variant: 'ghost', icon: 'syringe', block: true, cls: 'now__secondary',
        onClick: () => navigate(patientPath(patient.id, 'direct')),
      })));
}
