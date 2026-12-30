# Makes tests/fixtures/links.FCStd with FreeCAD itself: freecadcmd scripts/make-fcstd-links.py (run in the repository root).
# The expected boxes in tests/unit/fcstd.test.ts are what Part.getShape() gave for each object.
import FreeCAD as App, Part, json
out = {}
def bb(o):
    s = Part.getShape(o)
    b = s.BoundBox
    return [round(v, 4) for v in (b.XMin, b.YMin, b.ZMin, b.XMax, b.YMax, b.ZMax)]
doc = App.newDocument("links")
box = doc.addObject("Part::Box", "Box"); box.Label = "Plate"; box.Length = 40; box.Width = 20; box.Height = 5
box.Placement = App.Placement(App.Vector(100, 0, 0), App.Rotation(App.Vector(0, 0, 1), 0))
l1 = doc.addObject("App::Link", "Link"); l1.Label = "Plain copy"; l1.LinkedObject = box
l1.Placement = App.Placement(App.Vector(0, 50, 0), App.Rotation(App.Vector(0, 0, 1), 90))
l2 = doc.addObject("App::Link", "Link001"); l2.Label = "Copy with transform"; l2.LinkedObject = box; l2.LinkTransform = True
l2.Placement = App.Placement(App.Vector(0, 0, 30), App.Rotation(App.Vector(0, 0, 1), 0))
l3 = doc.addObject("App::Link", "Link002"); l3.Label = "Row"; l3.LinkedObject = box
l3.Placement = App.Placement(App.Vector(0, -100, 0), App.Rotation())
l3.ElementCount = 3
for i, e in enumerate(l3.ElementList if l3.ShowElement else []):
    e.Placement = App.Placement(App.Vector(0, -30 * i, 0), App.Rotation())
if not l3.ShowElement:
    l3.PlacementList = [App.Placement(App.Vector(0, -30 * i, 0), App.Rotation()) for i in range(3)]
l4 = doc.addObject("App::Link", "Link003"); l4.Label = "Copy of copy"; l4.LinkedObject = l1
l4.Placement = App.Placement(App.Vector(0, 0, 60), App.Rotation())
l5 = doc.addObject("App::Link", "Link004"); l5.Label = "Scaled copy"; l5.LinkedObject = box
l5.Placement = App.Placement(App.Vector(0, 200, 0), App.Rotation()); l5.ScaleVector = App.Vector(2, 2, 2)
hid = doc.addObject("Part::Box", "Box001"); hid.Label = "Hidden helper"; hid.Visibility = False
hid.Placement = App.Placement(App.Vector(0, 0, -50), App.Rotation())
doc.recompute()
for o in doc.Objects:
    try: out[o.Name] = {"label": o.Label, "type": o.TypeId, "bbox": bb(o)}
    except Exception as e: out[o.Name] = {"label": o.Label, "type": o.TypeId, "err": str(e)}
doc.saveAs("tests/fixtures/links.FCStd")
