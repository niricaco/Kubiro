import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { openApp } from "./camera";

// The type and the materials of an IFC element in the properties panel, the search and the quantities (CSV).

const base = readFileSync("tests/fixtures/storeys.ifc", "utf8");
const at = base.lastIndexOf("ENDSEC;");
// Wall A (#35) has a type and two layers, Wall B (#36) neither
const typed = `${base.slice(0, at)}#100=IFCPROPERTYSINGLEVALUE('FireRating',$,IFCLABEL('EI 60'),$);
#101=IFCPROPERTYSET('p1',#5,'Pset_WallCommon',$,(#100));
#102=IFCWALLTYPE('t1',#5,'Basic Wall: 300',$,$,(#101),$,$,$,.STANDARD.);
#103=IFCRELDEFINESBYTYPE('r1',#5,$,$,(#35),#102);
#110=IFCMATERIAL('Concrete',$,$);
#111=IFCMATERIAL('Mineral wool',$,$);
#112=IFCMATERIALLAYER(#110,0.2,$,$,$,$,$);
#113=IFCMATERIALLAYER(#111,0.1,$,$,$,$,$);
#114=IFCMATERIALLAYERSET((#112,#113),'Set',$);
#115=IFCRELASSOCIATESMATERIAL('r2',#5,$,$,(#35),#114);
${base.slice(at)}`;

test("the panel shows the type and the materials of an element that has them, and they can be searched and exported", async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 800 });
  await openApp(page);
  await page.setInputFiles("input[type=file]", { name: "typed.ifc", mimeType: "application/x-step", buffer: Buffer.from(typed) });
  await expect(page.getByTestId("file-name")).toHaveText([/typed/], { timeout: 30_000 });
  const find = async (query: string, name: string) => {
    await page.getByTestId("search-input").fill(query);
    await expect(page.getByTestId("search-result")).toHaveCount(1);
    await page.getByTestId("search-result").filter({ hasText: name }).click();
  };
  await page.getByRole("complementary").getByRole("button", { name: /^Search/ }).click();
  const panel = page.getByTestId("properties-panel");

  await find("material=wool", "Wall A");
  await expect(panel.getByTestId("prop-type")).toHaveText("Type:Basic Wall: 300");
  await expect(panel.getByTestId("prop-materials")).toHaveText("Materials:ConcreteMineral wool");
  await expect(panel.getByTestId("prop-type-set")).toContainText("Pset_WallCommon (type)");
  await expect(panel.getByTestId("prop-type-set")).toContainText("EI 60");

  // a click on the type or on a material looks for every element that has it
  await panel.getByRole("button", { name: "Mineral wool" }).click();
  await expect(page.getByTestId("search-input")).toHaveValue('material="Mineral wool"');
  await expect(page.getByTestId("search-result")).toHaveText([/Wall A/]);
  await page.getByRole("complementary").getByRole("button", { name: /^Files/ }).first().click();
  await panel.getByRole("button", { name: "Basic Wall: 300" }).click();
  await expect(page.getByTestId("search-input")).toHaveValue('type="Basic Wall: 300"');
  await expect(page.getByTestId("search-result")).toHaveText([/Wall A/]);

  // an element without them has no empty rows
  await find('"Wall B"', "Wall B");
  await expect(panel).toContainText("Wall B");
  for (const id of ["prop-type", "prop-materials", "prop-type-set"]) await expect(panel.getByTestId(id)).toHaveCount(0);

  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export quantities (CSV)" }).click();
  const csv = readFileSync(await (await download).path(), "utf8");
  expect(csv.split("\r\n")[0]).toMatch(/"Type","Materials","Note"$/);
  expect(csv).toMatch(/"Wall A".*"Basic Wall: 300","Concrete; Mineral wool"/);
});
