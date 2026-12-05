// E2E: pestanya "Registre" (flux alternatiu de registre de dosis i plomes).
//
//   - la pestanya existeix, mostra xips de ploma i SALDO en clics i dosis;
//   - NO mostra calendari ni llista de propostes (només dosis registrades);
//   - el botó gran confirma, registra (baixa el saldo) i es pot desfer;
//   - triar una altra ploma canvia la ploma del registre;
//   - cada dosi registrada es pot EDITAR (canvia la data) i ESBORRAR
//     (amb el text de confirmació propi d'una dosi i recalcul de saldos).
//
//   npm run e2e   (el runner arrenca la pila E2E aïllada)

import { chromium } from 'playwright-core';
import fs from 'node:fs';
import { BASE, freezeToday, login, openTab, resetServer } from './helpers.mjs';

const EXE = process.env.CHROME_PATH || '/home/vinegart/.cache/ms-playwright/chromium-1248/chrome-linux64/chrome';
const SHOTS = process.env.SHOTS_DIR || '/tmp/opencode/glp1-shots';
fs.mkdirSync(SHOTS, { recursive: true });

const problems = [];
const log = (...a) => console.log(...a);

const browser = await chromium.launch({ executablePath: EXE, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const page = await ctx.newPage();

page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
page.on('console', (m) => {
  const txt = m.text();
  if (m.type() === 'error') problems.push(`console.error: ${txt}`);
  if (m.type() === 'warning' && txt.includes('[i18n]')) problems.push(`i18n: ${txt}`);
});

const shot = async (name) => page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });
const inDialog = (sel) => page.locator(`.dialog ${sel}`);
const dialogClick = async (text) => {
  const l = page.locator('.dialog').getByRole('button', { name: text, exact: true }).first();
  await l.waitFor({ state: 'visible', timeout: 5000 });
  await l.click();
};
const closeDialog = async () => {
  await page.locator('.dialog__header button').click();
  await page.waitForSelector('.dialog', { state: 'detached', timeout: 5000 }).catch(() => {});
};
// El saldo ja no és a la capçalera: es llegeix de la targeta «Saldo i dosis».
const saldo = async () => {
  const txt = (await page.locator('.direct').innerText().catch(() => '')).replace(/\n/g, ' ');
  const m = /Saldo actual\s+([\d.,]+ clics)/.exec(txt);
  return m ? `Saldo actual: ${m[1]}` : '(sense saldo)';
};
/** Desplega el diari si ve plegat (retorna si estava plegat). */
const expandDiary = async () => {
  const toggle = page.locator('.direct__toggle');
  if (!(await toggle.count())) return false;
  const wasClosed = (await toggle.getAttribute('aria-expanded')) !== 'true';
  if (wasClosed) {
    await toggle.click();
    await page.waitForTimeout(250);
  }
  return wasClosed;
};
const directTxt = async () => (await page.locator('.direct').innerText().catch(() => '')).replace(/\n/g, ' ');
const realRows = async () => page.locator('.direct__row--real').count();
/** Registra amb el botó gran (confirma) i espera que acabi. */
const registerViaCta = async () => {
  await page.locator('.direct__cta').click();
  await page.waitForSelector('.dialog', { timeout: 5000 });
  await dialogClick('Registra');
  await page.waitForSelector('.dialog', { state: 'detached', timeout: 5000 }).catch(() => {});
  await page.waitForTimeout(400);
};

let step = 'inici';
const at = (v) => { step = v; };

try {
  await resetServer();
  await freezeToday(page); // data congelada: les dates de la prova són fixes
  await page.goto(BASE, { waitUntil: 'networkidle' });
  await login(page);
  await page.waitForSelector('.view--patients');

  // --- pacient + tractament (ploma #1 automàtica, 5 mg / 240 clics) --------
  at('base');
  await page.getByRole('button', { name: 'Nou pacient' }).first().click();
  await page.locator('.dialog input[name="code"]').fill('P-001');
  await page.locator('.dialog input[name="name"]').fill('Directe');
  await page.locator('.dialog').getByRole('button', { name: 'Desa', exact: true }).click();
  await page.waitForSelector('.list-card');
  await page.getByRole('button', { name: 'Entra a la fitxa' }).first().click();
  await page.waitForSelector('.tabs');
  await page.waitForSelector('.dialog select[name="drugId"]', { timeout: 8000 });
  await page.locator('.dialog select[name="drugId"]').selectOption('mounjaro');
  await page.locator('.dialog input[name="startDate"]').fill('2026-11-01');
  await page.locator('.dialog .dosechip').filter({ hasText: /^2,5 mg/ }).first().click();
  await page.locator('.dialog select[name="presentationMg"]').selectOption('5');
  await page.locator('.dialog').getByRole('button', { name: 'Desa', exact: true }).click();
  await page.waitForSelector('.tabs');
  log('✓ base creada (Mounjaro, ploma #1 de 5 mg / 240 clics)');

  // --- la pestanya existeix: xips, saldo en clics i dosis, sense calendari
  at('pestanya');
  const tab = page.locator('.tab', { hasText: 'Registre' });
  if (!(await tab.count())) problems.push('No apareix la pestanya «Registre»');
  await tab.click();
  await page.waitForSelector('.direct', { timeout: 5000 });

  const txt0 = await directTxt();
  if (!/#1/.test(txt0)) problems.push('Els xips de ploma no mostren la ploma #1: ' + txt0.slice(0, 160));
  if (!/240 clics/.test(txt0)) problems.push('El xip no mostra el saldo en clics: ' + txt0.slice(0, 160));

  // saldo total i dosis restants, sempre visibles i en les dues unitats
  if (!/Dosis restants\s+\d+ dosis \(\d+ clics\)/.test(txt0)) {
    problems.push('No es veuen les dosis restants amb clics: ' + txt0.slice(0, 700));
  } else log('✓ dosis restants en dosis i clics:', /Dosis restants\s+[^·]+/.exec(txt0)[0].trim());
  if (!/Capacitat total\s+\d+ clics · \d+ dosis/.test(txt0)) {
    problems.push('No es veu la capacitat total en clics i dosis: ' + txt0.slice(0, 700));
  } else log('✓ capacitat total:', /Capacitat total\s+[^·]+ · \d+ dosis/.exec(txt0)[0].trim());

  // res de calendari ni de propostes en aquesta pestanya
  if (await page.locator('.direct__row--plan').count()) {
    problems.push('La pestanya Registre llista propostes de pla (no hauria de fer-ho)');
  }
  if (/Properes dates|Obre el calendari/.test(txt0)) {
    problems.push('La pestanya encara mostra calendari o llista de propostes: ' + txt0.slice(0, 260));
  } else log('✓ sense calendari ni propostes: només dosis registrades');

  const ctaLabel = (await page.locator('.direct__cta').innerText().catch(() => '')).replace(/\n/g, ' ');
  if (!/Registra 30 clics/.test(ctaLabel)) problems.push('El botó gran no diu què registrarà: ' + ctaLabel);
  else log('✓ botó gran:', ctaLabel);

  if (!/Encara no hi ha cap dosi registrada/.test(await directTxt())) {
    problems.push('Sense dosis, la llista no mostra l\'estat buit');
  }
  await shot('30-direct-inici');

  // --- registrar amb el botó gran (confirma → registra → desfés) ---------
  at('registre ràpid');
  await page.locator('.direct__cta').click();
  await page.waitForSelector('.dialog', { timeout: 5000 });
  const conf = (await page.locator('.dialog').innerText()).replace(/\n/g, ' ');
  if (!/Registrar 30 clics el \d{2}\/\d{2}\/\d{4} amb la ploma #1\?/.test(conf)) {
    problems.push('La confirmació no resumeix dosi, data i ploma: ' + conf.slice(0, 200));
  } else {
    log('✓ confirmació:', conf.slice(0, 130));
  }
  await dialogClick('Registra');
  await page.waitForSelector('.dialog', { state: 'detached', timeout: 5000 }).catch(() => {});
  await page.waitForTimeout(400);

  if (!/Saldo actual: 210 clics/.test(await saldo())) problems.push('El registre no ha descomptat saldo: ' + await saldo());
  else log('✓ saldo 240 → 210 clics');
  const txt1 = await directTxt();
  if (!/Dosis restants\s+3 dosis \(210 clics\)/.test(txt1)) {
    problems.push('El saldo restant no s\'ha actualitzat (esperat 3 dosis / 210 clics): ' + txt1.slice(0, 700));
  } else {
    log('✓ dosis restants actualitzades: 3 dosis (210 clics)');
  }
  // el diari ve PLEGAT: comprovem l'estat abans de desplegar-lo
  const diaryToggle = page.locator('.direct__toggle');
  if (!(await diaryToggle.count())) {
    problems.push('Hi ha una dosi registrada però no apareix el botó del diari');
  } else if ((await diaryToggle.getAttribute('aria-expanded')) !== 'false') {
    problems.push('El diari ha de venir plegat per defecte');
  } else {
    log('✓ diari plegat per defecte:', (await diaryToggle.innerText()).replace(/\n/g, ' '));
    await diaryToggle.click();
    await page.waitForTimeout(250);
  }
  if (await realRows() !== 1) problems.push(`La dosi registrada no surt a la llista (${await realRows()})`);

  // Desfés de l'avís
  const undoBtn = page.locator('#app-toast .toast__action');
  if (await undoBtn.count()) {
    await undoBtn.click();
    await page.waitForTimeout(400);
    if (!/Saldo actual: 240 clics/.test(await saldo())) problems.push('Desfés no ha tornat el saldo: ' + await saldo());
    else log('✓ Desfés → saldo restaurat');
    if (await realRows()) problems.push('Desfés ha deixat la dosi a la llista');
  } else {
    problems.push('L\'avís de registre no ofereix «Desfés»');
  }

  // --- una altra ploma: el registre en depèn ------------------------------
  at('selecció de ploma');
  await openTab(page, 'Plomes');
  await page.waitForSelector('.view--pens');
  await page.getByRole('button', { name: 'Nova ploma' }).first().click();
  await page.waitForSelector('.dialog select[name="presentationMg"]', { timeout: 5000 });
  await page.locator('.dialog select[name="presentationMg"]').selectOption('10');
  await page.locator('.dialog').getByRole('button', { name: 'Desa', exact: true }).click();
  await page.waitForSelector('.dialog', { state: 'detached', timeout: 5000 }).catch(() => {});
  await page.waitForTimeout(300);

  await openTab(page, 'Registre');
  await page.waitForSelector('.direct');
  const chip2 = page.locator('.direct__pen').filter({ hasText: '#2' }).first();
  if (!(await chip2.count())) {
    problems.push('No es veu la ploma #2 als xips');
  } else {
    await chip2.click();
    await page.waitForTimeout(250);
    const pressed = await chip2.getAttribute('aria-pressed');
    const pressed1 = await page.locator('.direct__pen').filter({ hasText: '#1' }).first().getAttribute('aria-pressed');
    if (pressed !== 'true' || pressed1 === 'true') {
      problems.push(`La tria de ploma no queda marcada (#2=${pressed}, #1=${pressed1})`);
    } else log('✓ ploma #2 triada (aria-pressed)');

    await page.locator('.direct__cta').click();
    await page.waitForSelector('.dialog', { timeout: 5000 });
    const conf2 = (await page.locator('.dialog').innerText()).replace(/\n/g, ' ');
    if (!/amb la ploma #2\?/.test(conf2)) problems.push('La confirmació no usa la ploma triada: ' + conf2.slice(0, 200));
    else log('✓ la confirmació diu la ploma triada:', conf2.slice(0, 130));
    await dialogClick('Cancel·la');
    await page.waitForSelector('.dialog', { state: 'detached', timeout: 5000 }).catch(() => {});
    // torna a la ploma #1 per als propers passos
    await page.locator('.direct__pen').filter({ hasText: '#1' }).first().click();
    await page.waitForTimeout(200);
  }
  await shot('31-direct-dues-plomes');

  // --- les propostes del pla NO surten aquí (això és només registre) ------
  at('propostes amagades');
  await openTab(page, 'Calendari');
  await page.waitForSelector('.calgrid');
  await page.locator('.segmented--calendar').getByRole('button', { name: 'Pla', exact: true }).click();
  await page.locator('.day--plan').first().waitFor({ timeout: 12000 }).catch(() => {});
  const planCells = await page.locator('.day--plan').count();
  if (!planCells) problems.push('El mode Pla no ha proposat cap data');
  else log(`✓ mode Pla: ${planCells} dates proposades`);

  await openTab(page, 'Registre');
  await page.waitForSelector('.direct');
  const txtPlans = await directTxt();
  if (await page.locator('.direct__row--plan').count()) {
    problems.push('Les propostes del pla surten a Registre (no haurien de sortir)');
  }
  if (/Properes dates|Obre el calendari/.test(txtPlans)) {
    problems.push('Registre encara mostra referències al calendari: ' + txtPlans.slice(0, 200));
  } else log('✓ Registre continua mostrant només les dosis registrades');

  // --- editar una dosi registrada ----------------------------------------
  at('editar dosi');
  await expandDiary(); // assegura el diari desplegat (ve plegat per defecte)
  // La dosi pot anar a una altra ploma que la triada: si la data té proposta,
  // mana la ploma de la proposta (i el diari ho diu). Per això, un cop
  // registrada, mirem el saldo de la ploma que REALMENT l'ha rebuda.
  await registerViaCta();
  const rowsBefore = await realRows();
  const rowPen = (await page.locator('.direct__row--real .direct__meta').first().innerText().catch(() => ''))
    .match(/#\d+/)?.[0];
  if (rowPen) {
    const chip = page.locator('.direct__pen').filter({ hasText: rowPen }).first();
    if (await chip.count()) { await chip.click(); await page.waitForTimeout(250); }
  }
  log('✓ dosi registrada a la ploma', rowPen || '(sense número)');
  const firstRow = page.locator('.direct__row--real').first();
  const dateBefore = (await firstRow.innerText()).split('\n')[0];
  await firstRow.getByRole('button', { name: 'Edita', exact: true }).click();
  await page.waitForSelector('.dialog input[name="date"]', { timeout: 5000 });
  await inDialog('input[name="date"]').fill('2026-12-25');
  await dialogClick('Desa');
  await page.waitForSelector('.dialog', { state: 'detached', timeout: 5000 }).catch(() => {});
  await page.waitForTimeout(500);
  // pot aparèixer l'opció d'aplicar el canvi a les propostes futures
  if (await page.locator('.dialog').count()) {
    await dialogClick('Cancel·la').catch(() => {});
    await page.waitForSelector('.dialog', { state: 'detached', timeout: 5000 }).catch(() => {});
  }
  const rowsTxt = (await page.locator('.direct__row--real').allInnerTexts()).join(' | ');
  if (!/25\/12\/2026/.test(rowsTxt)) {
    problems.push(`L'edició no s'ha reflectit a la llista (${dateBefore} → 25/12/2026): ` + rowsTxt.slice(0, 240));
  } else {
    log(`✓ dosi editada: ${dateBefore} → 25/12/2026`);
  }
  if (await realRows() !== rowsBefore) problems.push("L'edició ha canviat el nombre de dosis");

  // --- esborrar una dosi registrada ---------------------------------------
  at('esborrar dosi');
  const saldoBeforeDelete = await saldo();
  const rowToDelete = page.locator('.direct__row--real').first();
  await rowToDelete.getByRole('button', { name: 'Elimina', exact: true }).click();
  await page.waitForSelector('.dialog', { timeout: 5000 });
  const delTxt = (await page.locator('.dialog').innerText()).replace(/\n/g, ' ');
  if (!/Vols eliminar aquesta administració/.test(delTxt)) {
    problems.push('La confirmació no és la d\'una dosi (clau ombrejada?): ' + delTxt.slice(0, 220));
  } else log('✓ confirmació d\'esborrat de dosi:', delTxt.slice(0, 120));
  await dialogClick('Elimina');
  await page.waitForSelector('.dialog', { state: 'detached', timeout: 5000 }).catch(() => {});
  await page.waitForTimeout(500);

  const rowsAfterDelete = await realRows();
  if (rowsAfterDelete !== rowsBefore - 1) {
    problems.push(`Esborrar no ha tret la dosi (${rowsBefore} → ${rowsAfterDelete})`);
  } else log(`✓ dosi esborrada: ${rowsBefore} → ${rowsAfterDelete}`);
  const saldoAfterDelete = await saldo();
  if (saldoAfterDelete === saldoBeforeDelete) {
    problems.push('Esborrar no ha recalculat el saldo: ' + saldoAfterDelete);
  } else log(`✓ saldo recalculat: ${saldoBeforeDelete} → ${saldoAfterDelete}`);
  await shot('32-direct-editar-esborrar');
} catch (err) {
  problems.push(`pas «${step}» → ` + err.message.split('\n').slice(0, 3).join(' ⏎ '));
  await shot('99-error').catch(() => {});
}

await browser.close();

console.log('\n=== PROBLEMES ===');
if (!problems.length) console.log('cap');
else problems.forEach((p) => console.log('•', p));
process.exit(problems.length ? 1 : 0);
