// Blocs de resum compartits entre la llista de pacients i la capçalera de la fitxa.

import { h, chip, icon, formatNumber } from '../dom.js';
import { t } from '../../i18n/index.js';
import { fmtShort, todayISO, cmpDates } from '../../core/dates.js';
import { resolveConversion } from '../../core/drugs.js';
import { selectedTreatmentOf } from '../state.js';
import {
  activePen,
  allAdministrations,
  buildAlerts,
  completeDoses,
  currentDose,
  nextDueDate,
  penBalance,
  scheduleAt,
  sortedSchedules,
  projectBalance,
  treatmentDrug,
} from '../../core/calc.js';

export function doseLabel(dose) {
  if (!dose) return '—';
  if (dose.mg != null) return `${formatNumber(dose.mg)} mg`;
  if (dose.mode === 'clicks' && dose.amount != null) return `${formatNumber(dose.amount)} ${t('admin.clicks')}`;
  if (dose.value != null) return `${formatNumber(dose.value)}`;
  return '—';
}

export function amountLabel(amount, unit) {
  if (amount === null || amount === undefined) return '—';
  // Pla prescrit sense ploma: la quantitat és en mg
  if (unit === 'mg') return `${formatNumber(amount)} mg`;
  return unit === 'doses'
    ? `${formatNumber(amount)} ${Number(amount) === 1 ? 'dosi' : 'doses'}`
    : `${formatNumber(amount)} ${t('admin.clicks')}`;
}

/**
 * Etiqueta d'una quantitat registrada: a les plomes mesurades en dosis es
 * mostra la dosi en mg (el consum real són 1 dosi), i a les de clics, els clics.
 */
export function doseAmountLabel({ amount, unit, mg } = {}) {
  if (unit === 'doses') {
    if (mg != null && Number.isFinite(Number(mg))) return `${formatNumber(mg)} mg`;
    return `${formatNumber(amount)} ${Number(amount) === 1 ? 'dosi' : 'doses'}`;
  }
  return amountLabel(amount, unit);
}

/**
 * Equivalència clics ↔ mg per a una ploma concreta (mai global).
 * Retorna null si la ploma no té conversió definida.
 */
export function equivalenceOf(pen, drug, { mg = null, clicks = null } = {}) {
  const conv = pen ? resolveConversion(pen, drug) : null;
  if (!conv) return null;
  if (mg == null && clicks == null) return null;

  let m = mg;
  let c = clicks;
  if (m == null) m = Math.round(Number(c) * conv.mgPerClick * 1000) / 1000;
  if (c == null) m != null ? (c = Math.round(Number(m) / conv.mgPerClick)) : null;

  if (m == null || c == null || !Number.isFinite(Number(m)) || !Number.isFinite(Number(c))) return null;

  return {
    mg: Number(m),
    clicks: Number(c),
    text: `${formatNumber(m)} mg = ${formatNumber(c)} ${t('admin.clicks')}`,
    theoretical: conv.sourceType !== 'official',
    warning: conv.warning || null,
  };
}

/**
 * Línia d'equivalència SEMPRE visible:
 *   Equivalència  2,5 mg = 15 clics  [Equivalència teòrica]
 * o, si la ploma no en té:
 *   Equivalència  Aquesta ploma no té equivalència clics ↔ mg definida.
 */
export function equivalenceLine(pen, drug, values = {}) {
  const eq = equivalenceOf(pen, drug, values);
  if (eq) {
    return h('p', { class: 'eq', title: eq.warning || '' },
      h('span', { class: 'eq__label' }, t('eq.title')),
      h('strong', { class: 'eq__value' }, eq.text),
      eq.theoretical ? chip(t('cal.theoretical'), { tone: 'warn' }) : null);
  }
  const conv = pen ? resolveConversion(pen, drug) : null;
  if (conv) return null; // conversió disponible però encara no hi ha res a convertir
  const note = drug && drug.noClickNote ? drug.noClickNote : t('eq.none');
  return h('p', { class: 'eq eq--none' },
    h('span', { class: 'eq__label' }, t('eq.title')),
    h('span', {}, note));
}

export function unitLabel(unit) {
  return unit === 'doses' ? 'dosis' : t('admin.clicks');
}

/** Tota la informació derivada d'un pacient, en un sol càlcul. */
export function summaryOf(patient) {
  const treatment = selectedTreatmentOf(patient);
  const drug = treatment ? treatmentDrug(treatment) : null;
  const pen = treatment ? activePen(treatment) : null;
  const dose = treatment ? currentDose(treatment) : null;
  const due = treatment ? nextDueDate(treatment) : null;
  const balance = pen ? penBalance(treatment, pen) : null;
  const rows = treatment && pen ? projectBalance(treatment, { pen }) : [];
  const today = todayISO();
  const nextRow = rows.find((r) => cmpDates(r.date, today) >= 0) || rows[0] || null;
  const alerts = buildAlerts(patient, today);
  const visibleAdmins = treatment ? allAdministrations(treatment) : [];
  const last = visibleAdmins.length ? visibleAdmins[visibleAdmins.length - 1] : null;

  // Quina és la PRÒXIMA dosi a prendre? Guanya la font MÉS NOVA de les dues:
  //  - l'última dosi registrada, si la pauta no s'ha tocat després;
  //  - la pauta vigent, si s'ha canviat després de l'última dosi.
  // Abans es mostrava sempre la de la pauta: qui feia 60 clics veia
  // «Properes dosis: 30 clics» i un recompte de dosis fet a 30 (reportat per
  // una usuària real), tot i que el calendari proposava correctament.
  const schedule = treatment ? (scheduleAt(treatment, today) || sortedSchedules(treatment)[0]) : null;
  const pautaIsNewer = Boolean(schedule && last && cmpDates(schedule.startDate, last.date) > 0);
  const realAmount = last && last.amount != null && !pautaIsNewer ? Number(last.amount) : null;
  const nextAmount = realAmount != null
    ? realAmount
    : (nextRow ? Number(nextRow.amount) : null);
  const nextSource = realAmount != null ? 'real' : (nextRow ? 'projected' : null);
  const doses = nextAmount != null
    ? completeDoses(balance, nextAmount)
    : { completes: 0, remainder: 0, valid: false };

  return {
    treatment, drug, pen, dose, due, balance, rows, nextRow,
    nextAmount, nextSource, doses, alerts, last, today,
  };
}

/**
 * Avisos d'una línia. A la pantalla «Ara» se'n mostren només els que
 * BLOQUEJEN el registre (severitat `danger`); la resta viuen a les seves
 * pestanyes.
 */
export function alertChips(alerts) {
  if (!alerts.length) return null;
  return h(
    'ul',
    { class: 'alerts' },
    alerts.slice(0, 3).map((a) =>
      h(
        'li',
        { class: `alert alert--${a.severity}` },
        icon(a.severity === 'info' ? 'info' : 'alert'),
        h('span', {}, t(`alerts.${a.type}`, {
          date: fmtShort(a.date || a.due),
          missing: formatNumber(a.missing),
          unit: a.unit ? unitLabel(a.unit) : '',
          n: a.daysLeft,
        })),
        a.type === 'insufficient-pen' ? h('strong', {}, ` ${t('doses.insufficient')}`) : null
      )
    )
  );
}
