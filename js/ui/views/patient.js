// Fitxa del pacient: capçalera curta + 4 pestanyes.
//
// Disseny en dues capes (redisseny 12/2026):
//  - «Ara» és la pantalla d'entrada i només respon *toca registrar la dosi?*
//    (cap bloc de dades: ni fàrmac, ni ploma, ni clics, ni pes, ni cost);
//  - el que es necessita quan es vol mirar (saldo, diari, pauta, inventari,
//    pes, historial) viu dins Registre, Calendari i Més.
// Per això aquí NO es pinta cap `summaryBlocks`: la informació deriva de
// cadascuna de les vistes.

import { h, btn, icon, iconBtn, emptyState } from '../dom.js';
import { t, tStatus } from '../../i18n/index.js';
import { findPatient, promptOnce, selectedTreatmentOf, setSelectedTreatment, update } from '../state.js';
import { navigate, patientPath, patientsPath, TABS, morePath, DEFAULT_SECTION } from '../router.js';
import { activeTreatment, visibleTreatments } from '../../core/calc.js';
import { fmtShort } from '../../core/dates.js';
import { getDrug } from '../../core/drugs.js';
import { openBackupDialog } from '../components/backup.js';
import { syncChip } from '../components/account.js';
import { patientFormDialog } from './patients.js';
import { renderCalendar } from './calendar.js';
import { renderDirect } from './direct.js';
import { renderNow } from './now.js';
import { renderMore } from './more.js';
import { renderTreatments, treatmentFormDialog } from './treatment.js';

const TAB_LABELS = {
  now: ['nav.now', 'clock'],
  direct: ['nav.direct', 'syringe'],
  calendar: ['nav.calendar', 'calendar'],
  more: ['nav.more', 'dots'],
};

const TAB_RENDER = {
  now: renderNow,
  direct: renderDirect,
  calendar: renderCalendar,
};

/**
 * Selector GLOBAL de tractament (req. 1): permet veure qualsevol tractament del
 * pacient a totes les pestanyes. Per defecte, l'actiu; canvia de tractament
 * conserva l'historial de l'anterior (mai el toca).
 */
function treatmentSelect(patient) {
  const list = visibleTreatments(patient)
    .slice()
    .sort((a, b) => String(b.startDate).localeCompare(String(a.startDate)));
  if (list.length < 2) return null;

  const current = selectedTreatmentOf(patient) || list[0];
  const label = (tr) => {
    const drug = getDrug(tr.drugId);
    const range = tr.endDate
      ? `${fmtShort(tr.startDate)} → ${fmtShort(tr.endDate)}`
      : `${fmtShort(tr.startDate)} → ${tStatus('treatment', tr.status)}`;
    return `${drug ? drug.label : tr.drugId} · ${range}`;
  };

  const sel = h('select', {
    class: 'input treatment-select',
    'aria-label': t('patient.treatmentSelect'),
  }, list.map((tr) => h('option', { value: tr.id, selected: tr.id === current.id }, label(tr))));

  sel.addEventListener('change', () => {
    setSelectedTreatment(patient.id, sel.value);
    update('treatment-selected');
  });

  return h('div', { class: 'treatment-select__wrap' },
    h('span', { class: 'field__label' }, t('patient.treatmentSelect')),
    sel);
}

function notFound() {
  return h('div', { class: 'view' },
    emptyState(t('patient.notFound'), null,
      btn(t('nav.patients'), { variant: 'primary', onClick: () => navigate(patientsPath()) })));
}

export function renderPatient(params) {
  const patient = findPatient(params.id);
  if (!patient) return notFound();

  const tab = TABS.includes(params.tab) ? params.tab : 'now';

  const tabBar = h('nav', { class: 'tabs', role: 'tablist' },
    TABS.map((key) => {
      const [label, ic] = TAB_LABELS[key];
      return h('button', {
        type: 'button',
        role: 'tab',
        class: `tab ${tab === key ? 'is-active' : ''}`,
        'aria-selected': tab === key ? 'true' : 'false',
        onClick: () => navigate(key === 'more' ? morePath(patient.id, DEFAULT_SECTION) : patientPath(patient.id, key)),
      }, icon(ic), h('span', { class: 'tab__label' }, t(label)));
    }));

  const content = h('div', { class: 'tabpanel', role: 'tabpanel' });
  content.appendChild(tab === 'more'
    ? renderMore(patient, params.section)
    : (TAB_RENDER[tab] || renderNow)(patient));

  const header = h(
    'header',
    { class: 'topbar topbar--patient' },
    iconBtn('chevronLeft', t('nav.patients'), () => navigate(patientsPath()), { variant: 'secondary' }),
    h('div', { class: 'topbar__titles' },
      h('h1', { class: 'topbar__title topbar__title--sm' }, patient.code, patient.name ? ` · ${patient.name}` : '')),
    h('div', { class: 'topbar__actions' },
      syncChip({ compact: true }),
      btn(t('app.edit'), { variant: 'ghost', icon: 'edit', onClick: () => patientFormDialog(patient) }),
      iconBtn('download', t('export.title'), () => openBackupDialog({ patient }), { variant: 'secondary' }))
  );

  const selector = treatmentSelect(patient);

  const view = h(
    'div',
    { class: 'view view--patient' },
    header,
    selector ? h('hr', { class: 'rule' }) : null,
    selector,
    tabBar,
    content
  );

  // Sense tractament actiu: la primera vegada es demana de seguida quin
  // fàrmac, quina dosi i quina ploma (només un cop; després, botó normal).
  if (!activeTreatment(patient)) {
    promptOnce(`treatment:${patient.id}`, () => {
      setTimeout(() => treatmentFormDialog(patient), 0);
    });
  }

  return view;
}
