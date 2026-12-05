// E2E: redisseny de la fitxa — pantalla «Ara» + 4 pestanyes + «Més».
//
//   - en entrar a un pacient NOMÉS es veu la propera dosi i el botó
//     (assert: ni fàrmac, ni penbox, ni stats, ni diari);
//   - registrar des d'aquí confirma i canvia l'estat a «Ja registrada avui»;
//   - la barra té 4 pestanyes i «Més» agrupa Tractament/Plomes/Pes/Historial;
//   - les rutes antigues (#/p/<id>/treatment…) segueixen funcionant;
//   - a Registre el diari de dosis ve PLEGAT per defecte.
//
//   npm run e2e   (el runner arrenca la pila E2E aïllada)

import { chromium } from 'playwright-core';
import fs from 'node:fs';
import { BASE, freezeToday, login, openTab, resetServer, TODAY } from './helpers.mjs';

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
const dialogClick = async (text) => {
  const l = page.locator('.dialog').getByRole('button', { name: text, exact: true }).first();
  await l.waitFor({ state: 'visible', timeout: 5000 });
  await l.click();
};
const patientText = async () => (await page.locator('.view--patient').innerText()).replace(/\n/g, ' ');

let step = 'inici';
const at = (v) => { step = v; };

try {
  await resetServer();
  await freezeToday(page); // data congelada: la base es crea el dia d'avui
  await page.goto(BASE, { waitUntil: 'networkidle' });
  await login(page);
  await page.waitForSelector('.view--patients');

  // --- base: pacient + tractament amb la data d'avui (congelada) ----------
  at('base');
  await page.getByRole('button', { name: 'Nou pacient' }).first().click();
  await page.locator('.dialog input[name="code"]').fill('P-001');
  await page.locator('.dialog input[name="name"]').fill('Ara');
  await page.locator('.dialog').getByRole('button', { name: 'Desa', exact: true }).click();
  await page.waitForSelector('.list-card');
  await page.getByRole('button', { name: 'Entra a la fitxa' }).first().click();
  await page.waitForSelector('.tabs');
  await page.waitForSelector('.dialog select[name="drugId"]', { timeout: 8000 });
  await page.locator('.dialog select[name="drugId"]').selectOption('mounjaro');
  await page.locator('.dialog input[name="startDate"]').fill(TODAY); // la dosi toca avui
  await page.locator('.dialog .dosechip').filter({ hasText: /^2,5 mg/ }).first().click();
  await page.locator('.dialog select[name="presentationMg"]').selectOption('5');
  await page.locator('.dialog').getByRole('button', { name: 'Desa', exact: true }).click();
  await page.waitForSelector('.tabs');
  log(`✓ base creada (tractament comença avui, ${TODAY})`);

  // --- la pantalla d'entrada és MÍNIMA ------------------------------------
  at('pantalla Ara');
  const tabs = await page.locator('.tabs .tab').allInnerTexts();
  const labels = tabs.map((s) => s.trim());
  if (labels.length !== 4) problems.push(`La barra ha de tenir 4 pestanyes, en té ${labels.length}: ${labels.join(' · ')}`);
  for (const want of ['Ara', 'Registre', 'Calendari', 'Més']) {
    if (!labels.includes(want)) problems.push(`Falta la pestanya «${want}» (hi ha: ${labels.join(' · ')})`);
  }
  if (labels.length === 4 && labels.every((l, i) => ['Ara', 'Registre', 'Calendari', 'Més'].includes(l))) {
    log('✓ barra de 4 pestanyes: Ara · Registre · Calendari · Més');
  }

  await page.waitForSelector('.now', { timeout: 5000 }).catch(() => problems.push('No apareix la pantalla «Ara»'));
  const txt = await patientText();
  if (!/properi?a dosi/i.test(txt)) problems.push('No es veu l’etiqueta «Propera dosi»: ' + txt.slice(0, 200));
  if (!/\bAvui\b/.test(txt)) problems.push(`L’estat no diu «Avui»: ${txt.slice(0, 240)}`);
  else log('✓ estat de la dosi: Avui');

  // Res d'informació extra: ni fàrmac, ni saldo, ni barres, ni stats, ni diari
  const banned = [
    ['.summary', 'resum complet'],
    ['.penbox', 'saldo/ploma'],
    ['.stats', 'estadístiques'],
    ['.direct__list', 'diari de dosis'],
    ['.eq', 'equivalència clics/mg'],
    ['.progress', 'barra de progrés'],
  ];
  for (const [sel, desc] of banned) {
    if (await page.locator(sel).count()) problems.push(`A la pantalla d’entrada no hi d’haver ${desc} (${sel})`);
  }
  const cta = await page.locator('.now__cta').innerText().catch(() => '');
  if (!/Registra la dosi/.test(cta)) problems.push(`El botó gran no diu «Registra la dosi»: ${cta}`);
  else log('✓ botó gran:', cta.replace(/\n/g, ' '));
  const doseLine = await page.locator('.now__dose').innerText().catch(() => '');
  if (!/30 clics · ploma #1/.test(doseLine)) problems.push(`La línia de context no és la esperada: ${doseLine}`);
  else log('✓ context sota el botó:', doseLine.replace(/\n/g, ' '));

  // Res més porta dosi ni clics: tota la resta de la pàgina ha de ser neta
  // (la línia de context i els avisos bloquejants, que són informació legítima)
  const alertTxt = await page.locator('.now .alerts').innerText().catch(() => '');
  const norm = (s) => (s || '').replace(/\s+/g, ' ').trim();
  const txtNoDose = norm(txt).replace(norm(doseLine), '').replace(norm(alertTxt), '');
  if (/MOUNJARO|Mounjaro/i.test(txtNoDose)) problems.push('La pantalla d’entrada ensenya el nom del fàrmac');
  if (/\bmg\b|clics/i.test(txtNoDose)) problems.push('La pantalla d’entrada ensenya dosis/clics: ' + txtNoDose.slice(0, 240));
  else log('✓ a l’entrada només hi ha la línia de context (sense fàrmac, saldo ni estadístiques)');
  await shot('40-now-entrada');

  // --- registrar des d’Ara ----------------------------------------------
  at('registre des d’Ara');
  await page.locator('.now__cta').click();
  await page.waitForSelector('.dialog', { timeout: 5000 });
  const conf = (await page.locator('.dialog').innerText()).replace(/\n/g, ' ');
  if (!/Registrar .* el .* amb la ploma #1\?/.test(conf)) problems.push('La confirmació no resumeix dosi, data i ploma: ' + conf.slice(0, 200));
  else log('✓ confirmació:', conf.slice(0, 130));
  await dialogClick('Registra');
  await page.waitForSelector('.dialog', { state: 'detached', timeout: 5000 }).catch(() => {});
  await page.waitForTimeout(500);

  const after = await patientText();
  if (!/Ja registrada avui/.test(after)) problems.push(`Després de registrar no diu «Ja registrada avui»: ${after.slice(0, 240)}`);
  else log('✓ estat posterior: Ja registrada avui');
  if (!/Propera: \d{2}\/\d{2}\/\d{4}|Propera: \d+ de /.test(after)) {
    problems.push('No es veu la propera data després de registrar: ' + after.slice(0, 240));
  }
  await shot('41-now-registrada');

  // --- Registre: diari PLEGAT --------------------------------------------
  at('diari plegat');
  await openTab(page, 'Registre');
  await page.waitForSelector('.direct', { timeout: 5000 });
  const toggle = page.locator('.direct__toggle');
  if (!(await toggle.count())) {
    problems.push('A Registre no hi ha el botó de desplegar el diari');
  } else {
    const expanded = await toggle.getAttribute('aria-expanded');
    if (expanded !== 'false') problems.push(`El diari ha de venir plegat (aria-expanded=${expanded})`);
    else log('✓ diari de dosis plegat per defecte');
    if (await page.locator('.direct__row--real').count()) problems.push('Les dosis es veuen sense desplegar el diari');
    if (!/Veure (la dosi registrada|les \d+ dosis registrades)/.test(await toggle.innerText())) {
      problems.push('El botó no diu quantes dosis hi ha: ' + (await toggle.innerText()));
    } else log('✓ comptador:', (await toggle.innerText()).replace(/\n/g, ' '));

    await toggle.click();
    await page.waitForTimeout(300);
    if ((await toggle.getAttribute('aria-expanded')) !== 'true') problems.push('El diari no s’ha desplegat');
    if (!(await page.locator('.direct__row--real').count())) problems.push('Desplegat, no surt cap dosi registrada');
    else log(`✓ diari desplegat: ${await page.locator('.direct__row--real').count()} dosi/es amb editar/esborrar`);
    await shot('42-registre-diari');
  }

  // --- Més: les seccions --------------------------------------------------
  at('pestanya Més');
  await openTab(page, 'Més');
  await page.waitForSelector('.more', { timeout: 5000 });
  if (!(await page.locator('.view--treatment').count())) problems.push('Més no obre Tractament per defecte');
  else log('✓ Més → Tractament');

  for (const [section, sel, label] of [
    ['pens', '.view--pens', 'Plomes'],
    ['health', '.view--health', 'Pes / EA'],
    ['history', '.view--history', 'Historial'],
  ]) {
    await page.locator('.segmented--more .segmented__btn', { hasText: label }).click();
    await page.waitForSelector(sel, { timeout: 5000 })
      .catch(() => problems.push(`La secció ${label} no obre (${sel})`));
  }
  log('✓ Més → Plomes · Pes/EA · Historial');
  await shot('43-mes-seccions');

  // --- rutes antigues segueixen vives -------------------------------------
  at('redirecció de ruta antiga');
  const id = decodeURIComponent((/#\/p\/([^/]+)/.exec(page.url()) || [])[1] || '');
  if (!id) problems.push('No he pogut llegir l’id del pacient de la URL: ' + page.url());
  else {
    for (const [old, sel] of [['treatment', '.view--treatment'], ['pens', '.view--pens'], ['health', '.view--health'], ['history', '.view--history']]) {
      await page.goto(`${BASE}#/p/${encodeURIComponent(id)}/${old}`, { waitUntil: 'networkidle' });
      await page.waitForSelector(sel, { timeout: 5000 })
        .catch(() => problems.push(`La ruta antiga #/p/<id>/${old} no obre ${sel}`));
    }
    await page.goto(`${BASE}#/p/${encodeURIComponent(id)}`, { waitUntil: 'networkidle' });
    await page.waitForSelector('.now', { timeout: 5000 })
      .catch(() => problems.push('#/p/<id> sense pestanya no obre la pantalla «Ara»'));
    log('✓ rutes antigues → Més i #/p/<id> → Ara');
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
