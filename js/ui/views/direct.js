// Pestanya "Directe": flux ALTERNATIU de registre de dosis i plomes.
//
// Diferències amb el Calendari (i la seva barra d'eines):
//  - la DOSI no es tria: surt de la teva última dosi registrada —o de la
//    pauta si encara no n'hi ha cap—, la mateixa font que el resum;
//  - la PLOMA es tria amb una fila de xips a dalt (saldo i estat a la vista);
//  - NO hi ha calendari ni llista de propostes: aquí **només es veuen les dosis
//    registrades**, i cadascuna es pot EDITAR o ESBORRAR;
//  - el saldo es veu SEMPRE en les dues unitats (clics i dosis).
//
// Mateix model de dades i mateixes garanties que la resta de l'app: tot el
// registre passa per `createQuickAdmin` (confirma, recalcula saldos, enllaça la
// proposta d'aquella data, ofereix Desfés) i editar/esborrar fa el mateix que
// la fitxa del dia (tomba, no esborrat físic, i recompensa els saldos).

import { h, btn, iconBtn, icon, chip, emptyState, formatNumber, penNumber, progressBar, sectionCard } from '../dom.js';
import { toast, confirmDialog } from '../modal.js';
import { t, tStatus } from '../../i18n/index.js';
import { navigate, patientPath } from '../router.js';
import { persist, update, selectedTreatmentOf, directPenOf, setDirectPen } from '../state.js';
import { fmtShort, todayISO, cmpDates } from '../../core/dates.js';
import { KIND } from '../../core/calc.js';
import {
  activePen,
  allAdministrations,
  currentDose,
  nextDueDate,
  penBalance,
  penById,
  penDoseSummary,
  plansOnDate,
  recomputeBalances,
  registerAmount,
  tombstoneAdministration,
  treatmentDrug,
  unlinkPlanFromAdmin,
  visiblePens,
} from '../../core/calc.js';
import { createQuickAdmin, openAdminForm } from '../components/adminForm.js';
import { amountLabel, doseLabel, unitLabel } from '../components/summary.js';

/** Proposta pendent d'una data (les omeses/cancel·lades no es poden registrar). */
function entryAt(treatment, date) {
  return plansOnDate(treatment, date)
    .find((p) => !p.registeredAdminId && !['omitted', 'cancelled'].includes(p.status || 'planned')) || null;
}

/**
 * Què registrarà el botó en una data:
 *  - la dosi és la de l'última administració real (o la pauta, si no n'hi ha);
 *  - si aquella data té una proposta, es mostra també la seva dosi perquè no
 *    hi hagi sorpreses (i l'enllaç la tanca amb la prescrita, mai al revés).
 * La quantitat es calcula amb la ploma SELECCIONADA (clics ≠ clics entre
 * presentacions diferents).
 */
function doseToRegister(treatment, pen, drug, date) {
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

function penChips(patient, treatment, current) {
  const pens = visiblePens(treatment);
  const addBtn = h('button', {
    type: 'button',
    class: 'direct__pen direct__pen--add',
    'aria-label': t('direct.newPen'),
    onClick: () => navigate(patientPath(patient.id, 'pens')),
  }, icon('plus'), h('span', {}, t('direct.newPen')));

  if (!pens.length) {
    return h('div', { class: 'direct__pens', role: 'group', 'aria-label': t('direct.penPick') }, addBtn);
  }

  return h('div', { class: 'direct__pens', role: 'group', 'aria-label': t('direct.penPick') },
    pens.map((p) => {
      const summary = penDoseSummary(treatment, p);
      const balance = penBalance(treatment, p);
      const selected = Boolean(current && p.id === current.id);
      // Sempre les dues unitats: clics i dosis (quan la ploma es mesura en clics)
      const amount = summary
        ? `${formatNumber(summary.balanceClicks)} ${t('admin.clicks')} · ${summary.full} ${t('direct.dosesShort')}`
        : (balance == null ? '—' : `${formatNumber(balance)} ${unitLabel(p.capacityUnit)}`);
      return h('button', {
        type: 'button',
        class: `direct__pen ${selected ? 'is-selected' : ''}`,
        'aria-pressed': selected ? 'true' : 'false',
        onClick: () => { setDirectPen(patient.id, p.id); update('direct-pen'); },
      },
      h('b', {}, `#${penNumber(treatment.pens, p.id)}${p.presentationMg ? ` · ${formatNumber(p.presentationMg)} mg` : ''}`),
      h('span', {}, amount),
      h('span', { class: 'direct__pen-status' }, tStatus('pen', p.status)));
    }),
    addBtn);
}

/**
 * Saldo de la ploma TRIADA, sempre visible i en les dues unitats:
 * saldo actual (clics), dosis restants (dosis + clics), sobrant i capacitat
 * total. Per a les plomes sense clics coneguts es mostra en la seva unitat.
 */
function balanceCard(treatment, pen) {
  if (!pen) return null;
  const summary = penDoseSummary(treatment, pen);
  const balance = penBalance(treatment, pen);
  const capacity = Number(pen.initialCapacity || 0);
  const unit = unitLabel(pen.capacityUnit);
  const n = penNumber(treatment.pens, pen.id);

  const rows = [h('dt', {}, t('doses.saldo')), h('dd', {}, `${formatNumber(balance)} ${unit}`)];

  if (summary) {
    rows.push(
      h('dt', {}, t('direct.remaining')),
      h('dd', {}, t('direct.remainingValue', { n: summary.full, clicks: formatNumber(summary.balanceClicks) })),
      summary.remainder > 0
        ? h('dt', {}, t('direct.remainder'))
        : null,
      summary.remainder > 0
        ? h('dd', {}, `${formatNumber(summary.remainder)} ${t('admin.clicks')}`)
        : null,
      h('dt', {}, t('direct.capacity')),
      h('dd', {}, t('direct.capacityValue', {
        clicks: formatNumber(summary.capacityClicks),
        n: Math.round(summary.capacityClicks / summary.clicksPerDose),
      })));
  } else {
    rows.push(h('dt', {}, t('direct.capacity')), h('dd', {}, `${formatNumber(capacity)} ${unit}`));
  }

  return sectionCard(t('direct.balanceTitle', { pen: `#${n}` }),
    summary ? progressBar(balance, capacity) : null,
    h('dl', { class: 'kv-dl' }, rows.filter(Boolean)));
}

function realRow({ patient, treatment, admin, onEdit, onDelete }) {
  const pen = penById(treatment, admin.penId);
  return h('li', { class: 'direct__row direct__row--real' },
    h('span', { class: 'direct__date' }, fmtShort(admin.date)),
    h('div', { class: 'direct__meta' },
      h('strong', {}, amountLabel(admin.amount, admin.unit)),
      h('span', {}, pen ? `#${penNumber(treatment.pens, pen.id)}` : t('plan.noPenShort')),
      admin.mg != null ? h('span', { class: 'muted small' }, `${formatNumber(admin.mg)} mg`) : null),
    h('div', { class: 'direct__actions' },
      iconBtn('pencil', t('app.edit'), () => onEdit(admin)),
      iconBtn('trash', t('app.delete'), () => onDelete(admin))));
}

export function renderDirect(patient) {
  const treatment = selectedTreatmentOf(patient);
  if (!treatment) {
    return emptyState(
      t('treatment.empty'),
      t('treatment.emptyHint'),
      btn(t('treatment.new'), { variant: 'primary', icon: 'plus', onClick: () => navigate(patientPath(patient.id, 'treatment')) })
    );
  }

  const drug = treatmentDrug(treatment);
  const pens = visiblePens(treatment);
  const chosen = directPenOf(patient.id);
  const pen = (chosen && penById(treatment, chosen)) || activePen(treatment) || pens[0] || null;
  const today = todayISO();
  const due = nextDueDate(treatment) || today;
  const overdue = cmpDates(due, today) < 0;
  const next = doseToRegister(treatment, pen, drug, due);

  /** Registrar (confirma, descompta i, si aquella data té proposta, la tanca). */
  const registerAt = async (date) => {
    const entry = entryAt(treatment, date);
    const target = (entry && entry.penId && penById(treatment, entry.penId)) || pen;
    if (!target) {
      toast(t('direct.needPen'), { tone: 'warn' });
      navigate(patientPath(patient.id, 'pens'));
      return;
    }
    // Pla prescrit sense ploma: la triada aquí és la que rep (#2)
    if (entry && !entry.penId) entry.penId = target.id;

    const d = doseToRegister(treatment, target, drug, date);
    if (!d.valid) { toast(t('cal.quickInvalid'), { tone: 'warn' }); return; }

    const message = t('direct.confirm', {
      value: d.label,
      date: fmtShort(date),
      pen: `#${penNumber(treatment.pens, target.id)}`,
    }) + (d.prevista && d.prevista !== d.label
      ? ` ${t('direct.confirmPlan', { prevista: d.prevista, value: d.label })}`
      : '');
    const ok = await confirmDialog(message, { danger: false, okLabel: t('direct.register') });
    if (!ok) return;

    const result = createQuickAdmin({
      patient, treatment, date, pen: target,
      quick: { penId: target.id, mode: d.mode, value: d.value },
    });
    if (!result || !result.ok) { toast(t('cal.quickInvalid'), { tone: 'warn' }); return; }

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
  };

  /** Editar una dosi registrada: el mateix formulari que des de la fitxa. */
  const editAdmin = (admin) => openAdminForm({ patient, treatment, admin });

  /**
   * Esborrar una dosi registrada: mateixa regla que la resta de l'app — tomba
   * (es sincronitza), es desenllaça la proposta i es recompensen els saldos.
   */
  const deleteAdmin = async (admin) => {
    const ok = await confirmDialog(t('admin.deleteDoseConfirm'), { okLabel: t('app.delete') });
    if (!ok) return;
    unlinkPlanFromAdmin(treatment, admin.id);
    tombstoneAdministration(treatment, admin.id);
    recomputeBalances(treatment);
    persist(patient);
    update('admin-deleted');
    toast(t('form.deleted'), { tone: 'ok' });
  };

  // Aquí només es llisten les DOSIS REGISTRADES (les propostes i el calendari
  // es gestionen des de la seva pestanya).
  const recent = allAdministrations(treatment).slice(-20).reverse();

  const nextCard = sectionCard(t('direct.next'),
    h('div', { class: 'direct__next' },
      h('div', { class: 'direct__next-head' },
        h('span', { class: 'direct__next-date' }, fmtShort(due)),
        overdue ? chip(t('direct.overdue'), { tone: 'warn' }) : null,
        h('span', { class: 'direct__next-when' }, overdue ? t('direct.dueWas') : t('direct.dueOn'))),
      h('p', { class: 'direct__next-dose' },
        h('strong', {}, next.valid ? next.label : '—'),
        h('span', { class: 'muted small' },
          ` · ${t('direct.doseFrom', {
            source: next.source === 'real' ? t('direct.sourceReal') : t('direct.sourceSchedule'),
          })}`)),
      next.entry && next.prevista && next.prevista !== (next.valid ? next.label : '')
        ? h('p', { class: 'muted small' }, icon('info'), ' ', t('direct.planDiffers', { prevista: next.prevista }))
        : null,
      !pens.length
        ? h('p', { class: 'muted warn' }, icon('alert'), ' ', t('direct.needPen'))
        : null,
      h('p', { class: 'muted small' }, t('direct.hint')),
      btn(pens.length ? t('direct.registerLabel', { value: next.valid ? next.label : '…' }) : t('direct.newPen'), {
        variant: 'accent', icon: pens.length ? 'syringe' : 'plus', block: true, cls: 'direct__cta',
        onClick: () => (pens.length ? registerAt(due) : navigate(patientPath(patient.id, 'pens'))),
      })));

  const recentCard = sectionCard(t('direct.recent'),
    recent.length
      ? h('ul', { class: 'direct__list' },
        recent.map((admin) => realRow({ patient, treatment, admin, onEdit: editAdmin, onDelete: deleteAdmin })))
      : h('p', { class: 'muted small' }, t('direct.noRecent')));

  return h('div', { class: 'direct' },
    h('p', { class: 'muted small' }, t('direct.intro')),
    penChips(patient, treatment, pen),
    balanceCard(treatment, pen),
    nextCard,
    recentCard);
}
