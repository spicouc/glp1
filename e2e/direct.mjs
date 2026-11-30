// E2E: pestanya "Directe" (flux alternatiu de registre de dosis i plomes).
//
//   - la pestanya existeix i mostra plomes, propera dosi i llistes;
//   - el botó gran confirma, registra (baixa el saldo) i es pot desfer;
//   - triar una altra ploma canvia la ploma del registre;
//   - registrar des d'una proposta la tanca i passa a "últimes dosis";
//   - la fitxa del dia és la mateixa que des del calendari.
//
//   npm run e2e   (el runner arrenca la pila E2E aïllada)

import { chromium } from 'playwright-core';
import fs from 'node:fs';
import { login, resetServer, BASE } from './helpers.mjs';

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
const saldo = async () => (await page.locator('.penbox__balance').innerText().catch(() => '')).replace(/\n/g, ' ');

let step = 'inici';
const at = (v) => { step = v; };

try {
  await resetServer();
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

  // --- la pestanya existeix i es veu --------------------------------------
  at('pestanya');
  const tab = page.locator('.tab', { hasText: 'Directe' });
  if (!(await tab.count())) problems.push('No apareix la pestanya «Directe»');
  await tab.click();
  await page.waitForSelector('.direct', { timeout: 5000 });
  const pensTxt = (await page.locator('.direct__pens').innerText().catch(() => '')).replace(/\n/g, ' ');
  if (!/#1/.test(pensTxt) || !/240/.test(pensTxt)) {
    problems.push('Els xips de ploma no mostren número i saldo: ' + pensTxt.slice(0, 160));
  } else {
    log('✓ xips de ploma:', pensTxt.slice(0, 120));
  }

  const nextTxt = (await page.locator('.direct__next').innerText().catch(() => '')).replace(/\n/g, ' ');
  if (!/\d{2}\/\d{2}\/\d{4}/.test(nextTxt)) problems.push('La targeta de propera dosi no mostra data: ' + nextTxt.slice(0, 160));
  if (!/30 clics/.test(nextTxt)) problems.push('La propera dosi no és la de la pauta (30 clics): ' + nextTxt.slice(0, 160));
  if (!/última dosi|la pauta/.test(nextTxt)) problems.push('No s\'indica d\'on surt la dosi: ' + nextTxt.slice(0, 160));
  else log('✓ propera dosi:', nextTxt.slice(0, 160));

  const ctaLabel = (await page.locator('.direct__cta').innerText().catch(() => '')).replace(/\n/g, ' ');
  if (!/Registra 30 clics/.test(ctaLabel)) problems.push('El botó gran no diu què registrarà: ' + ctaLabel);
  else log('✓ botó gran:', ctaLabel);

  const recentTxt = (await page.locator('.direct').innerText()).replace(/\n/g, ' ');
  if (!/Encara no hi ha cap dosi registrada/.test(recentTxt)) {
    problems.push('Sense dosis, la llista d\'últimes no mostra l\'estat buit');
  }
  await shot('30-direct-inici');

  // --- registrar amb el botó gran (confirma → registra → desfés) ---------
  at('registre ràpid');
  const saldoBefore = await saldo();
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

  const saldoAfter = await saldo();
  if (saldoAfter === saldoBefore) problems.push('El registre no ha descomptat saldo: ' + saldoAfter);
  else log(`✓ saldo ${saldoBefore} → ${saldoAfter}`);

  const realRows = await page.locator('.direct__row--real').count();
  if (realRows !== 1) problems.push(`La llista d'últimes dosis hauria de tenir 1 fila (té ${realRows})`);
  else log('✓ la dosi ja surt a «Últimes dosis»');

  // Desfés de l'avís
  const undoBtn = page.locator('#app-toast .toast__action');
  if (await undoBtn.count()) {
    await undoBtn.click();
    await page.waitForTimeout(400);
    const saldoUndo = await saldo();
    if (saldoUndo !== saldoBefore) problems.push(`Desfés no ha tornat el saldo (${saldoBefore} → ${saldoUndo})`);
    else log('✓ Desfés → saldo restaurat:', saldoUndo);
    if (await page.locator('.direct__row--real').count()) problems.push('Desfés ha deixat la dosi a la llista');
  } else {
    problems.push('L\'avís de registre no ofereix «Desfés»');
  }

  // --- una altra ploma: el registre en depèn ------------------------------
  at('selecció de ploma');
  await page.locator('.tab', { hasText: 'Plomes' }).click();
  await page.waitForSelector('.view--pens');
  await page.getByRole('button', { name: 'Nova ploma' }).first().click();
  await page.waitForSelector('.dialog select[name="presentationMg"]', { timeout: 5000 });
  await page.locator('.dialog select[name="presentationMg"]').selectOption('10');
  await page.locator('.dialog').getByRole('button', { name: 'Desa', exact: true }).click();
  await page.waitForSelector('.dialog', { state: 'detached', timeout: 5000 }).catch(() => {});
  await page.waitForTimeout(300);

  await page.locator('.tab', { hasText: 'Directe' }).click();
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
    } else {
      log('✓ ploma #2 triada (aria-pressed)');
    }

    // el registre farà servir la ploma triada
    await page.locator('.direct__cta').click();
    await page.waitForSelector('.dialog', { timeout: 5000 });
    const conf2 = (await page.locator('.dialog').innerText()).replace(/\n/g, ' ');
    if (!/amb la ploma #2\?/.test(conf2)) problems.push('La confirmació no usa la ploma triada: ' + conf2.slice(0, 200));
    else log('✓ la confirmació diu la ploma triada:', conf2.slice(0, 130));
    await dialogClick('Cancel·la');
    await page.waitForSelector('.dialog', { state: 'detached', timeout: 5000 }).catch(() => {});
  }
  await shot('31-direct-dues-plomes');

  // --- propostes: registrar des de la llista tanca la proposta ----------
  at('propostes');
  await page.locator('.tab', { hasText: 'Calendari' }).click();
  await page.waitForSelector('.calgrid');
  await page.locator('.segmented--calendar').getByRole('button', { name: 'Pla', exact: true }).click();
  await page.locator('.day--plan').first().waitFor({ timeout: 12000 }).catch(() => {});
  const planCells = await page.locator('.day--plan').count();
  if (!planCells) problems.push('El mode Pla no ha proposat cap data');
  else log(`✓ mode Pla: ${planCells} dates proposades`);

  await page.locator('.tab', { hasText: 'Directe' }).click();
  await page.waitForSelector('.direct');
  const planRowsBefore = await page.locator('.direct__row--plan').count();
  if (!planRowsBefore) problems.push('La pestanya Directe no llista les propostes pendents');
  else log(`✓ properes dates: ${planRowsBefore} propostes`);

  const firstRow = page.locator('.direct__row--plan').first();
  const rowDate = (await firstRow.innerText()).split('\n')[0];
  const saldoBeforeRow = await saldo();
  await firstRow.getByRole('button', { name: 'Registra', exact: true }).click();
  await page.waitForSelector('.dialog', { timeout: 5000 });
  const confRow = (await page.locator('.dialog').innerText()).replace(/\n/g, ' ');
  if (!/amb la ploma #\d/.test(confRow)) problems.push('La confirmació de la proposta no diu la ploma: ' + confRow.slice(0, 200));
  await dialogClick('Registra');
  await page.waitForSelector('.dialog', { state: 'detached', timeout: 5000 }).catch(() => {});
  await page.waitForTimeout(400);

  const planRowsAfter = await page.locator('.direct__row--plan').count();
  const realRowsAfter = await page.locator('.direct__row--real').count();
  const rowsAfterTxt = (await page.locator('.direct__row--plan').allInnerTexts()).join(' | ');
  if (rowsAfterTxt.includes(rowDate)) {
    problems.push(`La proposta registrada (${rowDate}) encara és a «Properes dates»: ` + rowsAfterTxt.slice(0, 220));
  } else if (realRowsAfter < 1) {
    problems.push('La dosi registrada no apareix a «Últimes dosis»');
  } else {
    log(`✓ proposta registrada (${rowDate}) → properes ${planRowsBefore} → ${planRowsAfter}, últimes ${realRowsAfter}`);
  }
  if ((await saldo()) === saldoBeforeRow) problems.push('Registrar des de la llista no ha descomptat saldo');
  await shot('32-direct-propostes');

  // --- la fitxa del dia és la mateixa que des del calendari ---------------
  at('fitxa del dia');
  const chev = page.locator('.direct__row--real').first().getByRole('button', { name: /fitxa del dia/i });
  if (await chev.count()) {
    await chev.click();
    await page.waitForSelector('.dialog', { timeout: 5000 });
    const sheet = (await page.locator('.dialog').innerText()).replace(/\n/g, ' ');
    if (!/REGISTRE REAL|DOSE?I? PREVISTA|DOSI PREVISTA/i.test(sheet)) {
      problems.push('La fitxa oberta des de Directe no és la del dia: ' + sheet.slice(0, 180));
    } else {
      log('✓ fitxa del dia compartida:', sheet.slice(0, 90));
    }
    await page.locator('.dialog__header button').click();
    await page.waitForTimeout(250);
  } else {
    problems.push('No hi ha cap botó per obrir la fitxa del dia');
  }
} catch (err) {
  problems.push(`pas «${step}» → ` + err.message.split('\n').slice(0, 3).join(' ⏎ '));
  await shot('99-error').catch(() => {});
}

await browser.close();

console.log('\n=== PROBLEMES ===');
if (!problems.length) console.log('cap');
else problems.forEach((p) => console.log('•', p));
process.exit(problems.length ? 1 : 0);
