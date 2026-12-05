// Flux COMPARTIT de registre de dosis: el fan servir la pantalla «Ara», la
// pestanya «Registre» i el calendari. Un sol camí = un sol comportament:
//
//  - la DOSI surt de l'última dosi registrada (o de la pauta si no n'hi ha),
//    la mateixa font que el resum;
//  - la PLOMA es resol amb `resolvePen`: la triada a Registre → l'activa → la
//    primera visible (mai un calculador d'aquí, la triada és de l'usuari);
//  - si la data té proposta, s'enllaça la proposta i se n'ensenya la dosi;
//  - TOT passa per `createQuickAdmin`: confirma (dosi · data · ploma),
//    recalcula saldos, i ofereix Desfés. Res no s'escriu sense confirmació.

import { penNumber } from '../dom.js';
import { toast, confirmDialog } from '../modal.js';
import { t } from '../../i18n/index.js';
import { navigate, morePath } from '../router.js';
import { update, directPenOf } from '../state.js';
import { fmtShort } from '../../core/dates.js';
import {
  KIND,
  activePen,
  currentDose,
  penById,
  plansOnDate,
  registerAmount,
  treatmentDrug,
  visiblePens,
} from '../../core/calc.js';
import { createQuickAdmin } from './adminForm.js';
import { amountLabel, doseLabel } from './summary.js';

/** Proposta pendent d'una data (les omeses/cancel·lades no es poden registrar). */
export function entryAt(treatment, date) {
  return plansOnDate(treatment, date)
    .find((p) => !p.registeredAdminId && !['omitted', 'cancelled'].includes(p.status || 'planned')) || null;
}

/**
 * Quina ploma farà servir el registre: la triada a Registre (`directPen`) →
 * l'activa → la primera visible. Aquesta és la font única: Ara i Registre
 * han de registrar amb la mateixa ploma o l'usuari veuria xifres diferents.
 */
export function resolvePen(patient, treatment) {
  const pens = visiblePens(treatment);
  const chosen = directPenOf(patient.id);
  return (chosen && penById(treatment, chosen)) || activePen(treatment) || pens[0] || null;
}

/**
 * Què registrarà el botó en una data:
 *  - la dosi és la de l'última administració real (o la pauta, si no n'hi ha);
 *  - si aquella data té una proposta, es mostra també la seva dosi perquè no
 *    hi hagi sorpreses (i l'enllaç la tanca amb la prescrita, mai al revés).
 * La quantitat es calcula amb la ploma TRIADA (clics ≠ clics entre
 * presentacions diferents).
 */
export function doseToRegister(treatment, pen, date) {
  const drug = treatmentDrug(treatment);
  const entry = entryAt(treatment, date);
  const dose = currentDose(treatment); // última real, sinó pauta
  const mode = dose ? dose.mode : 'standard';
  const value = dose && dose.value !== '' && dose.value != null ? Number(dose.value) : null;
  const calc = pen && value != null ? registerAmount({ mode, value, pen, drug }) : { valid: false, amount: 0 };
  const valid = Boolean(calc.valid && calc.amount);
  return {
    entry,
    mode,
    value,
    valid,
    label: valid ? amountLabel(calc.amount, calc.unit) : doseLabel(dose),
    prevista: entry ? amountLabel(entry.amount, entry.unit) : null,
    source: dose && dose.kind === KIND.REAL ? 'real' : 'schedule',
  };
}

/**
 * Registrar una dosi a una data: confirma (dosi · data · ploma), descompta,
 * enllaça la proposta si n'hi ha, i ofereix Desfés.
 *
 * Retorna `true` si s'ha registrat alguna cosa.
 */
export async function registerDose({ patient, treatment, date, pen }) {
  const entry = entryAt(treatment, date);
  const target = (entry && entry.penId && penById(treatment, entry.penId)) || pen;
  if (!target) {
    toast(t('direct.needPen'), { tone: 'warn' });
    navigate(morePath(patient.id, 'pens'));
    return false;
  }
  // Pla prescrit sense ploma: la triada aquí és la que rep (#2)
  if (entry && !entry.penId) entry.penId = target.id;

  const d = doseToRegister(treatment, target, date);
  if (!d.valid) { toast(t('cal.quickInvalid'), { tone: 'warn' }); return false; }

  const message = t('direct.confirm', {
    value: d.label,
    date: fmtShort(date),
    pen: `#${penNumber(treatment.pens, target.id)}`,
  }) + (d.prevista && d.prevista !== d.label
    ? ` ${t('direct.confirmPlan', { prevista: d.prevista, value: d.label })}`
    : '');
  const ok = await confirmDialog(message, { danger: false, okLabel: t('direct.register') });
  if (!ok) return false;

  const result = createQuickAdmin({
    patient, treatment, date, pen: target,
    quick: { penId: target.id, mode: d.mode, value: d.value },
  });
  if (!result || !result.ok) { toast(t('cal.quickInvalid'), { tone: 'warn' }); return false; }

  update('admin-created');
  const linked = (treatment.plans || []).some((x) => x.registeredAdminId === result.admin.id);
  const base = linked
    ? t('plan.linked')
    : t('cal.quickRegistered', { value: result.label, date: fmtShort(date) });
  toast(result.extended ? `${base} ${t('plan.extended', { n: result.extended })}` : base, {
    tone: 'ok',
    actionLabel: t('cal.undo'),
    onAction: () => { result.undo(); update('admin-undone'); toast(t('cal.undoDone'), { tone: 'ok' }); },
  });
  return true;
}
