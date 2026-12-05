// Pestanya "Registre": flux alternatiu de registre de dosis i plomes.
//
// Diferències amb el Calendari (i la seva barra d'eines):
//  - la DOSI no es tria: surt de la teva última dosi registrada —o de la
//    pauta si encara no n'hi ha cap—, la mateixa font que el resum;
//  - la PLOMA es tria amb una fila de xips a dalt (saldo i estat a la vista);
//  - NO hi ha calendari ni llista de propostes: aquí **només es veuen les dosis
//    registrades**, i cadascuna es pot EDITAR o ESBORRAR (plegades per
//    defecte: el que es mira de cop és el saldo, no el diari);
//  - el saldo es veu SEMPRE en les dues unitats (clics i dosis).
//
// Mateix model de dades i mateixes garanties que la resta de l'app: el registre
// passa per `registerFlow` → `createQuickAdmin` (confirma, recalcula saldos,
// enllaça la proposta d'aquella data, ofereix Desfés) i editar/esborrar fa el
// mateix que la fitxa del dia (tomba, no esborrat físic, i recompensa saldos).

import { h, btn, iconBtn, icon, chip, emptyState, formatNumber, penNumber, progressBar, sectionCard } from '../dom.js';
import { toast, confirmDialog } from '../modal.js';
import { t, tStatus } from '../../i18n/index.js';
import { navigate, morePath } from '../router.js';
import { persist, update, selectedTreatmentOf, setDirectPen } from '../state.js';
import { fmtShort, todayISO, cmpDates } from '../../core/dates.js';
import {
  allAdministrations,
  nextDueDate,
  penBalance,
  penById,
  penDoseSummary,
  recomputeBalances,
  tombstoneAdministration,
  unlinkPlanFromAdmin,
  visiblePens,
} from '../../core/calc.js';
import { openAdminForm } from '../components/adminForm.js';
import { amountLabel, unitLabel } from '../components/summary.js';
import { doseToRegister, registerDose, resolvePen } from '../components/registerFlow.js';

/**
 * Diari plegat per defecte: l'usuari que entra a Registre vol el SALDO, no la
 * llista. L'estat viu fora del render perquè un re-render no el tanqui sol.
 */
const diaryOpen = new Set();

function penChips(patient, treatment, current) {
  const pens = visiblePens(treatment);
  const addBtn = h('button', {
    type: 'button',
    class: 'direct__pen direct__pen--add',
    'aria-label': t('direct.newPen'),
    onClick: () => navigate(morePath(patient.id, 'pens')),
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

/** Diari de dosis REGISTRADES, plegat per defecte (compta i desplega). */
function diaryCard({ patient, treatment, recent, onEdit, onDelete }) {
  const open = diaryOpen.has(patient.id);

  const toggle = h('button', {
    type: 'button',
    class: 'direct__toggle',
    'aria-expanded': open ? 'true' : 'false',
    onClick: () => {
      if (open) diaryOpen.delete(patient.id);
      else diaryOpen.add(patient.id);
      update('diary-toggle');
    },
  },
  icon('list'),
  h('span', {}, open
    ? t('direct.hideDiary')
    : (recent.length
      ? t(recent.length === 1 ? 'direct.showDiary1' : 'direct.showDiary', { n: recent.length })
      : t('direct.recent'))),
  icon('chevronRight'));

  if (!recent.length) {
    return sectionCard(t('direct.recent'), h('p', { class: 'muted small' }, t('direct.noRecent')));
  }

  return sectionCard(t('direct.recent'),
    toggle,
    open
      ? h('ul', { class: 'direct__list' },
        recent.map((admin) => realRow({ patient, treatment, admin, onEdit, onDelete })))
      : null);
}

export function renderDirect(patient) {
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
  const overdue = cmpDates(due, today) < 0;
  const next = doseToRegister(treatment, pen, due);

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
        onClick: () => (pens.length
          ? registerDose({ patient, treatment, date: due, pen })
          : navigate(morePath(patient.id, 'pens'))),
      })));

  return h('div', { class: 'direct' },
    h('p', { class: 'muted small' }, t('direct.intro')),
    penChips(patient, treatment, pen),
    balanceCard(treatment, pen),
    nextCard,
    diaryCard({ patient, treatment, recent, onEdit: editAdmin, onDelete: deleteAdmin }));
}
