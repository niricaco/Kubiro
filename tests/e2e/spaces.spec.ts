import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { openApp } from "./camera";

// A room of 4 x 5 x 3 m in storeys.ifc. Files from 2 MB are read by a worker, smaller ones by the page: both must find it.
const ROOM = `#200=IFCCARTESIANPOINTLIST3D(((0.,0.,0.),(4.,0.,0.),(4.,5.,0.),(0.,5.,0.),(0.,0.,3.),(4.,0.,3.),(4.,5.,3.),(0.,5.,3.)));
#201=IFCTRIANGULATEDFACESET(#200,$,.T.,((1,3,2),(1,4,3),(5,6,7),(5,7,8),(1,2,6),(1,6,5),(2,3,7),(2,7,6),(3,4,8),(3,8,7),(4,1,5),(4,5,8)),$);
#202=IFCSHAPEREPRESENTATION(#10,'Body','Tessellation',(#201));
#203=IFCPRODUCTDEFINITIONSHAPE($,$,(#202));
#204=IFCSPACE('0000000000000000000204',#5,'101',$,$,#14,#203,'Meeting room',.ELEMENT.,.INTERNAL.,$);
`;

for (const [size, bytes] of [["small", 0], ["over 2 MB", 2_200_000]] as const) {
  test(`a module gets the rooms of a file, ${size}, without them being drawn`, async ({ page }) => {
    const base = readFileSync("tests/fixtures/storeys.ifc", "utf8");
    const at = base.lastIndexOf("ENDSEC;");
    let more = ROOM;
    for (let id = 1000; more.length < bytes; id++) more += `#${id}=IFCPROPERTYSINGLEVALUE('Filler ${id}',$,IFCLABEL('${"x".repeat(200)}'),$);\n`;
    await openApp(page);
    await page.setInputFiles("input[type=file]", { name: "rooms.ifc", mimeType: "application/octet-stream", buffer: Buffer.from(base.slice(0, at) + more + base.slice(at)) });
    await expect(page.getByTestId("file-name")).toHaveText([/rooms/], { timeout: 30_000 });
    const got = await page.evaluate(async () => {
      const k = (window as unknown as { kubiro: { run: (name: string, args?: object) => Promise<unknown> } }).kubiro;
      const spaces = (await k.run("kubiro.spaces")) as { status: string; spaces: { name: string; closed: boolean; geometry: { index: Uint32Array } | null }[] }[];
      const elements = (await k.run("kubiro.elements")) as unknown[];
      return { status: spaces.map((s) => s.status), rooms: spaces.flatMap((s) => s.spaces.map((r) => [r.name, r.closed, r.geometry?.index.length])), elements: elements.length };
    });
    expect(got).toEqual({ status: ["read"], rooms: [["Meeting room", true, 36]], elements: 2 });
  });
}
