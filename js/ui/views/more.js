// Pestanya «Més»: tot el que no és registrar ni planificar, amb ruta pròpia
// (#/p/<id>/more/<secció>) perquè cap enllaç antic ni marcador es trenca.
//
// És la "capa tècnica" de la fitxa: pauta i costos (Tractament), inventari i
// previsió de dosis (Plomes), pes i efectes (Pes/EA) i l'historial complet.
// Les vistes es reutilitzen tal qual estan: aquest fitxer només les agrupa i
// afegeix la navegació entre elles.

import { h, icon, formatNumber, formatEur } from '../dom.js';
import { t } from '../../i18n/index.js';
import { navigate, morePath, MORE_SECTIONS } from '../router.js';
import { selectedTreatmentOf } from '../state.js';
import { todayISO } from '../../core/dates.js';
import {
  buildAlerts,
  latestWeight,
  penDoseSummary,
  treatmentCosts,
  treatmentWeek,
  visiblePens,
} from '../../core/calc.js';
import { alertChips } from '../components/summary.js';
import { renderTreatments } from './treatment.js';
import { renderPens } from './pens.js';
import { renderHealth } from './health.js';
import { renderHistory } from './history.js';

const SECTIONS = {
  treatment: { label: 'nav.treatment', icon: 'pill', render: renderTreatments },
  pens: { label: 'nav.pens', icon: 'syringe', render: renderPens },
  health: { label: 'nav.health', icon: 'scale', render: renderHealth },
  history: { label: 'nav.history', icon: 'list', render: renderHistory },
};

/**
 * El que abans era la segona fila de la capçalera (setmana, pes, inventari i
 * costos): dades TÈCNIQUES, per això viuen aquí i no a la pantalla d'entrada.
 */
function statsRow(patient) {
  const treatment = selectedTreatmentOf(patient);
  if (!treatment) return null;

  const today = todayISO();
  const week = treatmentWeek(treatment, today);
  const weight = latestWeight(treatment);
  const pens = visiblePens(treatment);
  const dosesLeft = pens.reduce((sum, p) => {
    const d = penDoseSummary(treatment, p);
    return sum + (d ? d.full : 0);
  }, 0);
  const costs = treatmentCosts(treatment);

  const stat = (label, value, { tone = '' } = {}) => h(
    'div',
    { class: `stat ${tone ? `stat--${tone}` : ''}` },
    h('span', { class: 'stat__label' }, label),
    h('span', { class: 'stat__value' }, value));

  return h('div', { class: 'stats stats--secondary' },
    stat(t('dash.week'), week ? t('dash.weekN', { n: week }) : '—', { tone: 'derived' }),
    stat(t('dash.weight'),
      weight ? `${formatNumber(weight.kg)} kg` : '—',
      { tone: weight && weight.validated === false ? 'warn' : '' }),
    stat(t('dash.inventory'),
      pens.length
        ? `${t(dosesLeft === 1 ? 'dash.dosesOne' : 'dash.dosesMany', { n: dosesLeft })} · `
          + t(pens.length === 1 ? 'dash.pensOne' : 'dash.pensMany', { n: pens.length })
        : '—'),
    stat(t('dash.costs'), costs.totalCents ? formatEur(costs.totalCents) : '—'));
}

export function renderMore(patient, section) {
  const key = MORE_SECTIONS.includes(section) ? section : MORE_SECTIONS[0];
  const view = SECTIONS[key];

  const nav = h('nav', { class: 'segmented segmented--more', role: 'tablist', 'aria-label': t('nav.more') },
    MORE_SECTIONS.map((k) => h('button', {
      type: 'button',
      role: 'tab',
      class: `segmented__btn segmented__btn--more ${k === key ? 'is-selected' : ''}`,
      'aria-selected': k === key ? 'true' : 'false',
      onClick: () => navigate(morePath(patient.id, k)),
    }, icon(SECTIONS[k].icon), h('span', {}, t(SECTIONS[k].label)))));

  // Alertes completes (caducitat, obertura, salut…): les que poden BLOQUEJAR
  // una dosi també es veuen a «Ara»; la resta, aquí.
  const alerts = alertChips(buildAlerts(patient, todayISO()));

  return h('div', { class: 'more' },
    alerts,
    statsRow(patient),
    nav,
    h('div', { class: 'tabpanel', role: 'tabpanel' }, view.render(patient)));
}
