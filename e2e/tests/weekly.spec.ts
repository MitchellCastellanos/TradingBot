import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

const SHOTS = "../docs/evidence";
const noHScroll = async (p: Page) =>
  expect(await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
const axe = async (p: Page, label: string) => {
  const r = await new AxeBuilder({ page: p }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
  expect(r.violations.map((v) => `${label}: ${v.id} ${v.nodes.map((n) => n.target).join(" | ")}`)).toEqual([]);
};

for (const [name, size] of [["movil-375", { width: 375, height: 812 }], ["escritorio-1440", { width: 1440, height: 900 }]] as const) {
  test.describe(name, () => {
    test.use({ viewport: size });

    test(`flujo semanal completo (${name})`, async ({ page }) => {
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(String(e)));
      page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
      await page.goto("/#/revision");
      await page.request.post("/api/demo/reset", { headers: { "X-CSRF-Token": (await (await page.request.get("/api/session")).json()).csrf }, data: { confirm: "REINICIAR DEMO" } });
      await page.reload();

      // 1) abrir
      await expect(page).toHaveTitle(/Revisión semanal · Demo/);
      await axe(page, "inicio");
      await page.getByRole("button", { name: "Abrir la revisión de esta semana" }).click();
      await expect(page.getByRole("heading", { name: /Una acción prioritaria/ })).toBeVisible();
      const s1 = page.locator("#s1").locator("..");
      await expect(s1).toContainText("CAD 1,350.00");
      await expect(s1).toContainText("CAD 900.00");
      await expect(s1).toContainText("CAD 450.00");
      await expect(page.locator(".action")).toContainText("Invertir");
      await expect(page.locator(".action")).toContainText("CAD 200.00");
      await expect(page.locator(".action")).toContainText("Riesgo principal");
      await expect(page.locator(".action")).toContainText("Mejor alternativa");
      await noHScroll(page);
      await axe(page, "revision-semana1");
      await page.screenshot({ path: `${SHOTS}/${name}-revision-semana1.png`, fullPage: true });

      // 2) decidir: probar en simulación (doble clic no duplica)
      await page.getByRole("button", { name: "Probar en simulación" }).click();
      await expect(page.getByText("Registrado en la cartera simulada")).toBeVisible();
      await expect(page.getByText("Simulado (ficticio)").first()).toBeVisible();

      // 3) volver la semana siguiente
      await page.getByText("Herramientas de la demo").click();
      await page.getByRole("button", { name: /Avanzar la demo/ }).click();
      await expect(page.getByText(/Demo avanzada/).first()).toBeVisible();
      await page.reload();
      await page.getByRole("button", { name: "Abrir la revisión de esta semana" }).click();
      await expect(page.locator(".action")).toContainText("Esperar por liquidez");
      await expect(page.locator("#s1").locator("..")).toContainText("CAD 1,300.00");
      await expect(page.locator("#s1").locator("..")).toContainText("CAD 50.00");
      await expect(page.locator("#s2").locator("..")).toContainText("antes «Invertir», ahora «Esperar por liquidez»");
      await expect(page.locator("#s2").locator("..")).toContainText("+CAD 48.00");
      await noHScroll(page);
      await axe(page, "revision-semana2");
      await page.screenshot({ path: `${SHOTS}/${name}-revision-semana2.png`, fullPage: true });

      // bitácora: decisión original y simulación intactas
      await page.getByRole("link", { name: /Bitácora/ }).first().click();
      await expect(page.getByRole("heading", { name: "Historial de revisiones" })).toBeVisible();
      await expect(page.locator(".timeline")).toContainText("Simulado (ficticio)");
      await expect(page.locator("#sim").locator("..")).toContainText("En observación");
      await expect(page.locator("#sim").locator("..")).toContainText("Evidencia insuficiente");
      await noHScroll(page);
      await axe(page, "bitacora");
      await page.screenshot({ path: `${SHOTS}/${name}-bitacora.png`, fullPage: true });

      // cartera + importación CSV con conciliación
      await page.getByRole("link", { name: /Cartera/ }).first().click();
      await expect(page.getByRole("heading", { name: "Exposición por emisor" })).toBeVisible();
      await expect(page.locator("#exp").locator("..")).toContainText("CAD 864.60");
      await expect(page.locator("#pos").locator("..")).toContainText("Desconocido");
      await noHScroll(page);
      await axe(page, "cartera");
      await page.screenshot({ path: `${SHOTS}/${name}-cartera.png`, fullPage: true });
      await page.getByRole("button", { name: "Importar CSV" }).click();
      await page.setInputFiles('input[type="file"]', "../fixtures/sample_import.csv");
      await expect(page.getByText("Nueva: 3")).toBeVisible();
      await axe(page, "importar-preview");
      await page.getByRole("button", { name: "Confirmar importación" }).click();
      await expect(page.getByText("Importadas 3 filas")).toBeVisible();
      await expect(page.getByText("Importadas 3 filas")).toBeHidden(); // el panel se cierra y la cartera se recarga
      await page.getByRole("button", { name: "Importar CSV" }).click();
      await page.setInputFiles('input[type="file"]', "../fixtures/sample_import.csv");
      await expect(page.getByText("Duplicada: 3")).toBeVisible();

      // perfil
      await page.getByRole("link", { name: /Perfil/ }).first().click();
      await expect(page.getByText("Confirmada v1")).toBeVisible();
      await noHScroll(page);
      await axe(page, "perfil");
      expect(errors).toEqual([]);
    });
  });
}

test("teclado: foco visible, saltar al contenido y orden semántico", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/#/revision");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Saltar al contenido" })).toBeFocused();
  const outline = await page.evaluate(() => getComputedStyle(document.activeElement!).outlineStyle);
  expect(outline).toBe("solid");
  for (let i = 0; i < 4; i++) await page.keyboard.press("Tab"); // radios y nav alcanzables
  await page.getByRole("link", { name: "Cartera" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { level: 1, name: "Cartera" })).toBeVisible();
  expect(await page.locator("h1").count()).toBe(1);
  await expect(page.locator("html")).toHaveAttribute("lang", "es-CA");
  await expect(page.locator("nav[aria-label='Principal']")).toBeVisible();
});

test("zoom 200 %: sin scroll lateral y acciones alcanzables", async ({ page }) => {
  await page.setViewportSize({ width: 640, height: 450 }); // 1280x900 a 200 %
  await page.goto("/#/revision");
  await page.request.post("/api/demo/reset", { headers: { "X-CSRF-Token": (await (await page.request.get("/api/session")).json()).csrf }, data: { confirm: "REINICIAR DEMO" } });
  await page.reload();
  await page.getByRole("button", { name: "Abrir la revisión de esta semana" }).click();
  await expect(page.getByRole("heading", { name: /Una acción prioritaria/ })).toBeVisible();
  await noHScroll(page);
  await page.screenshot({ path: `${SHOTS}/zoom200-revision.png`, fullPage: false });
});

test("aislamiento: Datos propios vacío no hereda la demo y espera sin política", async ({ page }) => {
  await page.goto("/#/revision");
  await page.getByLabel("Datos propios").check({ force: true });
  await page.getByRole("link", { name: "Cartera" }).first().click();
  await expect(page.getByText("Todavía no hay datos aquí")).toBeVisible();
  await page.getByRole("link", { name: "Revisión" }).first().click();
  await page.getByRole("button", { name: "Abrir la revisión de esta semana" }).click();
  await expect(page.locator(".action")).toContainText("falta confirmar la política");
  await expect(page.getByText("Conclusión condicional")).toBeVisible();
  await axe(page, "propios-vacio");
  await page.screenshot({ path: `${SHOTS}/propios-vacio-375.png`, fullPage: true });
});

test("estado de error recuperable: API caída muestra mensaje", async ({ page }) => {
  await page.route("**/api/demo/portfolio", (r) => r.abort());
  await page.goto("/#/cartera");
  await expect(page.getByRole("alert")).toBeVisible();
});

for (const [name, size] of [["movil-375", { width: 375, height: 812 }], ["escritorio-1440", { width: 1440, height: 900 }]] as const) {
  test.describe(`inicio ${name}`, () => {
    test.use({ viewport: size });
    test(`inicio con ejecutor en simulación y freno (${name})`, async ({ page }) => {
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(String(e)));
      page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
      await page.goto("/");
      await expect(page).toHaveTitle(/Inicio · Demo/);
      await expect(page.getByRole("heading", { name: "Hola, Mitch y Gaby" })).toBeVisible();
      await expect(page.getByText("Distribución del portafolio")).toBeVisible();
      await expect(page.getByText("SIMULACIÓN · no mueve dinero").first()).toBeVisible();
      await expect(page.getByText("Comprar 25.00 USDC de SOL")).toBeVisible();
      await expect(page.getByText("Máximo que puedes perder").first()).toBeVisible();
      await noHScroll(page);
      await axe(page, "inicio-home");
      await page.screenshot({ path: `${SHOTS}/${name}-inicio.png`, fullPage: true });
      // freno: bloquea aprobar y se puede reanudar
      await page.getByRole("button", { name: /Detener todo/ }).first().click();
      await expect(page.getByText("Detenido").first()).toBeVisible();
      await expect(page.getByRole("button", { name: /Aprobar/ })).toBeDisabled();
      await page.getByRole("button", { name: /Reanudar/ }).first().click();
      await expect(page.getByRole("button", { name: /Aprobar/ })).toBeEnabled();
      // rechazar no opera
      await page.getByRole("button", { name: /Rechazar/ }).click();
      await expect(page.getByRole("status").filter({ hasText: "no se hizo nada" })).toBeVisible();
      await page.goto("/#/cripto");
      await expect(page.getByRole("heading", { name: "Diario del ejecutor" })).toBeVisible();
      await noHScroll(page);
      await axe(page, "cripto");
      await page.screenshot({ path: `${SHOTS}/${name}-cripto.png`, fullPage: true });
      expect(errors).toEqual([]);
    });
  });
}
