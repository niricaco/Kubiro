# Makes tests/fixtures/properties.FCStd with FreeCAD itself: freecadcmd scripts/make-fcstd-properties.py (run in the repository root).
import FreeCAD as App, Part
doc = App.newDocument("props")
box = doc.addObject("Part::Box", "Box"); box.Label = "Plate"; box.Length = 40; box.Width = 20; box.Height = 5
box.addProperty("App::PropertyString", "Article", "Order", "Article number"); box.Article = "LP-40 <M8> & more"
box.addProperty("App::PropertyFloat", "Weight", "Order"); box.Weight = 12.5
box.addProperty("App::PropertyInteger", "Pieces", "Order"); box.Pieces = 4
box.addProperty("App::PropertyBool", "Painted", "Order"); box.Painted = True
box.addProperty("App::PropertyAngle", "Slope", "Order"); box.Slope = 30
box.addProperty("App::PropertyEnumeration", "Finish", "Order"); box.Finish = ["Raw", "Zinc", "Powder"]; box.Finish = "Zinc"
box.addProperty("App::PropertyStringList", "Notes", "Order"); box.Notes = ["one", "two"]
box.addProperty("App::PropertyArea", "Coat", "Order"); box.Coat = 2500000
box.addProperty("App::PropertyMass", "Mass", "Order"); box.Mass = "3 kg"
try:
    import Arch
    base = doc.addObject("Part::Box", "Base"); base.Length = 1000; base.Width = 200; base.Height = 2500; base.Placement.Base.y = 500
    w = Arch.makeWall(base); w.Label = "Outer wall"
    mat = Arch.makeMaterial("Brick"); w.Material = mat
    w.IfcProperties = {"FireRating": "Pset_WallCommon;;IfcLabel;;REI 60"}
    w.IfcData = {"attributes": '{"GlobalId": {"value": ""}}'}
    print("ARCH OK")
except Exception as e:
    print("ARCH", repr(e))
doc.recompute()
doc.saveAs("tests/fixtures/properties.FCStd")
