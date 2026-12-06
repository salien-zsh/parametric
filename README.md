- **Create Drawing dialog before the sheet**: clicking the Drawing tab on a part that has no drawing now opens Fusion's Create Drawing card first — Automatic or Manual, ISO or GB, A4–A1 / Letter / Custom size, width and height in millimetres, landscape or portrait, and the number of sheets. OK builds the sheet (Automatic also lays out the four standard views) and switches to the drawing workspace; Cancel leaves the model untouched.
- **Command palettes float over the sheet**: starting Dimension, Centreline, Centre Mark, Create View, Text or Surface Roughness hides the docked Sheet Properties pane and floats that command's own card at the right edge of the graphics area. The card contains only the live command — type and prefix chips, symbol inserter, design/source/property rows, main units, precision and a collapsible tolerance group for Dimension; font, height and bold for Text; symbol type, Ra/Rz and value for roughness; reference, instance, representation, orientation, style, scale and centre marks for Create View — with Done, Esc and the close button ending the command and bringing Sheet Properties back.
- **A command owns the right palette**: starting Create View, Dimension, Centreline, Centre Mark or Curve Min Max replaces the sheet browser on the right with only that command's controls, so the sheet format and title-block fields stay out of the way until the command ends.
- **Centreline end grips**: selecting a centreline or circular centreline on the sheet shows a grip at each end; dragging a grip stretches that end in the view's own coordinates, with the view rotation and scale accounted for.
- **Custom sheet sizes**: Add Sheet offers a Custom size as well as A4–A1, Letter and Tabloid; the width and height in millimetres drive the frame, title block, SVG and PDF, and the Sheet properties palette can change them later.
- **True shaded views**: Shaded and Shaded with edges now paint the model's display mesh triangle by triangle with a fixed light, back-to-front and back-face culled, so faces facing different directions read at different tones and holes stay open; the shaded triangles export to SVG and PDF just like the edges.
- **Curve Min Max and Flip Arrows**: Curve Min Max measures the nearest gap between two curves or holes (Shift takes the farthest gap), and Flip Arrows turns a selected dimension's arrowheads outward when the line is too tight.
- **Insert Image**: a JPEG or PNG picture is read into the sheet as a self-contained JPEG, placed with a click and exported inside the PDF as an image XObject, without shipping separate files.
- **Add Sheet card**: the plus on the sheet bar opens Fusion's Add Sheet card with the sheet format and orientation, instead of silently adding an A3 sheet; OK adds the sheet at the drawing's current scale.
- **Ordinate, Jogged Radial and Arc Length dimensions**: the Dimensions panel now offers Fusion's Ordinate (datum, then each feature), Jogged Radial (leader with a jog) and Arc Length (⌒ length of a circular edge) in addition to linear, diameter, radius and angular dimensions.
- **Match Dimension and Dimension Break**: Match Dimension copies the chosen dimension's prefix and tolerance onto the dimensions clicked next without changing their measured values, and Dimension Break puts a small zigzag break into the selected dimension line.
- **Edge Extension and Hole Table**: Edge Extension continues a projected edge past its end where the user clicks, and Hole Table tabulates every circular edge of the active view as TAG / X / Y / SIZE on the sheet.
- **Dimensions follow their lines**: an aligned dimension value now runs along its dimension line, including diagonal ones, and turns upright when the line would read upside-down; vertical values read bottom-to-top, and the text rides on the correct side of the line.
- **Datum triangles point away from the surface**: a datum feature triangle now rests its base on the picked edge and points its apex outward before leading to the lettered frame, as ISO 5459 and GB/T 1182 draw it, instead of the old inverted triangle, and their leader now leaves through the nearest outside edge instead of always going up-right into the part.
- **Marks land where you click on a turned view**: centre marks, centrelines, dimensions and breakout regions now account for a view rotation, so picking the rim of a turned hole marks that hole instead of a mirrored point.
- **Centreline halfway between two edges**: the Centreline command takes two points on parallel edges and draws the line midway between them, extending slightly past both, matching Fusion Center Line.
- **Auto Dimension, Centre Mark Pattern and CSV**: Auto Dimension adds overall width and height to every orthographic view in one step, Centre Mark Pattern marks every circular edge in the selected view and skips ones already marked, and Export CSV writes views, dimensions, centrelines and symbols as a table.
- **Standard views stay unnamed**: a new Front, Top, Right or Isometric view no longer prints "FRONT" or "主视图" under the geometry, matching Fusion's clean sheet; section, detail and auxiliary views keep their identifying letter, and Show Label still brings a name back.
- **Double-click a dimension to retype it**: double-clicking the text of a manual or standard dimension opens a small in-place editor right at the dimension, Enter or clicking away commits the new value, Esc cancels, and the changed text exports with the sheet.
- **Fusion pointer on the sheet**: the drawing canvas uses the ordinary arrow over lines, endpoints and empty paper instead of a permanent grab hand; the hand only appears while the sheet is actually being panned, and dimension tools keep their crosshair.
- **One Fusion Drawing tab with nine panels**: the drawing workspace now has a single contextual Drawing tab, ordered and named as Fusion's: Create, Modify, Geometry, Dimensions, Text, Symbols, Insert, Tables and Export. View creation, transforms, centre marks, dimensions, text and leaders, symbols, title block, balloons and exports all sit in those panels instead of four separate sub-tabs.
- **Properties on the right, browser on the left**: the left pane is now only the sheet browser, and the selected object's controls occupy the right task pane, like Fusion's Sheet Properties palette. Its heading follows the pick (Sheet, View, Annotation, Title Block or Sheet Format), clicking a view on the sheet or in the tree opens it, and closing the drawing restores the pane that was open before.
- **Sheet tabs along the bottom of the sheet**: every sheet gets a tab in a full-width strip just above the status bar, the active sheet reads as a chip and the plus button adds a sheet, as in Fusion; a right-click on a tab deletes that sheet, and the separate Sheets card in the left pane is gone.
- **Fusion-style drawing canvas and browser**: the sheet floats on Fusion's mid-grey workspace with a soft shadow, and the left browser narrows while a drawing is open and goes back to its modelling width when the sheet closes.
- **Fusion-style drawing ribbon**: the Drawing tab renders as compact icon buttons with a group caption underneath, so the tool strip reads like Fusion's Drawing panel instead of a row of labelled buttons.
- **Placement preview and orientation switch**: picking a base orientation previews the view frame, its name and scale at the pointer, and the Create View card offers Fusion's orientation thumbnail strip (Front/Top/Right/Left/Bottom/Back/Isometric) plus OK and Cancel, keeping the chosen scale and display style before the click.
- **Rotate and Move dialogs**: Rotate and Move open Fusion-style floating cards instead of turning or nudging immediately. Rotate previews 90° CW, 90° CCW and 180° live and Cancel restores the view; Move takes X/Y distances live from the keyboard, and Cancel or OK folds the whole preview into one undo step.
- **Document Settings in the browser**: the drawing tree now shows the document's units and GB standard above the sheet, matching Fusion's Document Settings root; its row opens a dedicated Document Settings palette with units, drafting standard, projection angle and alignment, and Sheet Format in the Insert panel opens the frame and style palette.
- **Rotate View**: the selected view turns in 90° steps on the sheet — Rotate in Modify, Rotate 90° CW / CCW / 180° in its right-click menu, or the Rotation switch in the view panel. Geometry, dimensions, hatching and the view frame turn together while the label stays upright, and the turned view exports that way to PDF, SVG and DXF.
- **Breakout View**: with a view selected, the Breakout command lets you drag a closed region on it; the front face inside that region is masked and the edges hidden behind it are drawn solid, closed by a boundary, as a 2D stand-in for Fusion's depth cut.
- **Fusion-style sketch palette**: opening or creating a sketch now floats a compact panel at the top-left of the graphics area, with the common sketch commands one click away (Line, Centerline, Rectangle, Circle, Arc, Polygon, Slot, Spline, Point, Smart Dimension, Fillet, Trim, Extend, Offset, Mirror, Project), live constraints / dimensions / snap / grid switches, a construction-mode toggle, "More" for point snap strength, a full-width Finish Sketch button and Orient / Slice shortcuts. It follows the active tool, counts the sketch geometry, collapses to its title bar, drags anywhere in the viewport and hides when the sketch closes.
- **Sheet-rooted drawing browser**: the drawing tree now starts at the sheet, as in Fusion — the active sheet owns Model Views, a numbered Views folder, Annotations (text, revision clouds, sketches) and Drawing Resources (sheet format, frame, title block, change table, sketched symbols). Views nest their projected children and every dimension, leader note, roughness symbol, datum, feature-control frame and weld symbol sits under the view that carries it. Folder rows fold and unfold with a chevron, so a sheet with many views stays compact.
- **Fusion view display styles**: each view carries Hidden lines, Hidden lines removed or Wireframe; hidden edges are dashed, removed style drops them from screen and exports, and wireframe draws every edge solid. The same three choices are offered in the Create View panel before placement.
- **View labels and detail window**: a view can take a custom label (the generated FRONT/SECTION/DETAIL/AUXILIARY label when blank), Show Label hides it, and detail views have a Show Window switch for their circular boundary; all of it exports with the sheet.
- **Create View panel**: starting Base, Projected, Section, Detail, Auxiliary or Break View floats a Create View card above the top-left of the sheet, as in Fusion, instead of taking over the left pane; the view commands show Scale and Display style (hidden lines, hidden lines removed, wireframe), Break View shows its pick instructions, the card closes when the view is placed, and Cancel or Esc drops the command without touching the sheet.
- **Live dimension edits**: typing a dimension's text, tolerance or deviations updates the sheet on the drawing immediately while the field still has focus; the whole focus-to-blur edit is one undo step, so cancelling is not needed to see the result.
- **Custom view scale**: a view can take any ratio Fusion accepts — type `1:2.5`, `2:1` or a bare factor beside the standard scale list, and projected children inherit the new scale; clearing it returns the view to the sheet scale.
- **Browser visibility eye**: each view row carries the Fusion eye switch; hiding a view keeps its scale, labels and annotations but removes it from the sheet, the view frames and every export, and clicking the eye again restores it.
- **Fusion-style Preferences**: Settings › Preferences… is now a two-column dialog — a category rail that also holds saved configurations, a search box that filters the categories (Ctrl+F focuses it), and one page per area — with Cancel / Apply / OK in the footer. Values still take effect as you change them, so Cancel, Esc and the close button put them back; Apply saves and keeps the dialog open, and every page has "Restore this page". Three start-up preferences now exist: show the home page or a new design at launch, reopen the last design, and open the assistant pane beside the viewport.
- **One menu row in the desktop app**: the Electron menu bar is hidden because it only repeated the app's own row in Chinese; the keyboard shortcuts it carried (F11, Ctrl+R, Ctrl+Shift+I) stay installed, and Exit, Check for Updates…, Open Parts Folder and the installed version moved into the File and Help menus, so the window no longer shows two stacked menu rows.
- **CommandManager tabs on top**: the group tabs sit above the tools, as in SolidWorks, with the active tab reading as a chip; the tool rows are a little tighter so the graphics area is larger.
- **FeatureManager-style left pane**: the two pane tabs carry an icon and a name (Design tree / PropertyManager), the tree rows are 22 px with a tighter indent, and a row's "being edited" tint no longer leaks onto every section because two missing ids used to compare equal.
- **The tree stays behind a floating dialog**: opening a command no longer switches the left pane to a PropertyManager tab that is empty while the dialog floats over the canvas; the design tree keeps the tab selected.
- **Narrower assistant**: the task pane is 320 px instead of 380 px, and the dialog's OK label follows the theme's accent text so it meets contrast in the dark theme.
- **Typed depths kept exactly**: accepting the value a field already shows keeps the stored value, so a 30.123456789 mm depth no longer becomes 30.123 just because it was printed rounded; only dragging the model arrow rounds to a thousandth.
- **fx link out of the way**: the fx chip is a small tail on the value box everywhere, including the left PropertyManager tab, and it only appears once the part has parameters, so the value and its steppers are never covered.
- **Row tools keep their label**: a one-line tool with a dropdown (Straight Slot, Corner Rectangle) puts the chevron at the end of the row instead of a strip under the label, so clicking the label still runs the tool.
- **Esc closes the dimension box from anywhere**: with focus moved onto its Apply or Cancel icon, Escape still closes the Modify box and reverts the live preview.
- **Kernel warnings follow the UI language**: the geometry worker is handed the interface language at start-up, so cut and sweep warnings are in English in an English UI instead of always in Chinese.
- **Model browser sections**: the design tree groups document settings (units, precision, parameters, material, design properties), named views that aim the camera, origin (O, X, Y, Z, XY, XZ, YZ), bodies, sketches and features; each header collapses and the eye icons hide sketches, features, planes and the origin in one click.
- **Canvas profile picking**: while Extrude or Revolve is open, clicking a closed region of the profile sketch in the graphics area adds or removes that profile, as in Fusion and SolidCraft; the checklist in the dialog follows the canvas and stays the explicit fallback.
- **Profile pre-highlight**: hovering a closed region with Extrude, Revolve, Loft or Sweep open outlines it in the selection colour, so the click that follows is unambiguous.
- **Numbered profile tags**: each profile a command will use carries a numbered tag (1, 2, …) on the canvas, filled while picked and outlined when dropped; the tags follow the camera and disappear with the dialog.
- **Double-click opens a sketch**: double-clicking inside a sketch profile opens that sketch for editing, as in Fusion; a solid in front of the plane still wins so a face double-click edits its feature.
- **Loft and sweep by canvas pick**: clicking a sketch region adds that sketch to Loft's profile list (clicking it again removes it), and in Sweep the first click fills the profile while the next click on another sketch fills the path, as in Fusion.
- **Profile from any sketch**: with Extrude or Revolve open and no sketch chosen, a click on any closed region of any visible sketch fills both the sketch and that profile, so the dialog no longer has to wait for the design tree or the last sketch; clearing the sketch box returns to that state and the placeholder says so. An extrusion or revolve therefore opens empty rather than jumping into a new sketch whenever a sketch is visible on screen.
- **Right-click confirms**: while a feature dialog is open, a right-click in the graphics area presses OK, as in Fusion (a dialog that has no OK, such as the sketch-plane prompt, keeps its context menu).
- **Right-click cancels a sketch tool**: with the Line, Circle or Arc tool drawing, a right-click in the graphics area drops the tool and returns to select, without the context menu.
- **Either way round**: a negative depth turns the extrusion the other way, so -20 builds 20 mm behind the sketch plane; dragging the on-model arrow through the plane flips it too, and a negative Direction 2 depth grows the same side as Direction 1.
- **No error while waiting**: a dialog opened with an unset profile shows the neutral "select a sketch or a profile" state instead of a red kernel warning.
- **Command dialogs at the top left**: feature dialogs open at the top left of the graphics area instead of over the middle of the model, and the sketch-plane prompt is a plain instruction rather than a section that reads like a dropdown.
- **Modeling history timeline**: a Fusion-style bar along the bottom of the graphics area lists one node per feature in build order; the history marker drags (or takes the arrow keys) to roll the model back and forward, Play rebuilds the model feature by feature, and View › Hide/Show › Timeline hides the bar.
- **Resource center cap nuts**: DIN 1587 hex cap nuts add a closed dome and a blind bore, M5-M16.
- **Resource center gear racks**: ISO 54 straight gear racks build a toothed bar profile in one extrusion, modules 1-3 and 20-30 teeth.
- **Resource center flanged bearing units**: ISO 3228 four-bolt flanged units build a square flange plate with holes plus a hollow housing cylinder.
- **Two-column family header**: the resource center puts the standard/description and buttons beside the preview canvas, so the size table starts higher.
- **Resource center lock nuts**: DIN 985 lock nuts add a nylon collar on an offset Front plane above the hex body, M5-M16.
- **Resource center push-in fittings**: ISO 16030 straight pneumatic push-in fittings add a hex body, two stubs and a through bore.
- **Library overview**: a dialog counts families, sizes and standards per category so the catalogue can be inspected at a glance.
- **Resource center linear bushings**: ISO 10285 linear ball bushings reuse the hollow-bushing generator for 8-30 mm shafts.
- **Resource center V-ring seals**: slanted rubber V-rings (ISO 6194) seal shaft diameters 10-60 mm.
- **Resource center pneumatic cylinders**: ISO 15552 profile cylinders with end caps and a piston rod open a Pneumatics category.
- **Resource center flange bolts**: DIN 6921 hex flange bolts add a flange disc under the hex head and reuse the bolt shank, M6-M12.
- **Clear filters**: one button resets search, category, standard, favourites/recent toggles and the table page.
- **Resource center hex bars and square tubes**: DIN 1018 hex bars and EN 10219 square hollow sections (SHS) expand the Profiles category.
- **Resource center spring and clevis pins**: ISO 8752 slotted spring pins revolve a 350-degree tube; DIN 1434 clevis pins add a head and a cross hole.
- **Resource center grease nipples**: DIN 71412 grease nipples add a hex body and a nipple cylinder on an offset Front plane, opening a Lubrication Fittings category.
- **Resource center thrust bearings**: ISO 104 single-direction thrust ball bearings build two washers on Top-offset planes with a ring of ball primitives between them.
- **Resource center keyed shafts**: DIN 748 keyed shaft ends generate one parallel keyway through the shaft feature, 20-50 mm diameters.
- **Resource center conical spring washers**: DIN 6796 washers reuse the disc-spring conical section with bore 6.4-20 mm.
- **Resource center bore retaining rings**: DIN 472 rings reuse the split-ring generator for bore grooves, 20-70 mm.
- **Automatic previews**: selecting a family auto-builds its first size after a short delay, caches the canvas across dialog reopens, and keeps the Preview button for a manual refresh.
- **Family preview thumbnails**: Preview builds the first size through the geometry worker at low quality and shades its mesh into a 240x180 isometric canvas, so the table can be checked visually before inserting.
- **Resource center V-belt pulleys**: ISO 4183 single pulleys revolve a grooved rim section (2-5 grooves, 90-250 mm pitch diameter) with a central bore.
- **Resource center gib head keys**: DIN 6887 taper keys with a raised gib head extend the Keys & Rings category.
- **Resource center large washers**: DIN 9021 and ISO 7093 large-series plain washers reuse the washer generator with larger outside diameters.
- **Remembered browser state**: the resource center stores the last category, standard and family in localStorage, so reopening it returns to the same table.
- **Resource center split pins**: ISO 1234 split cotter pins reuse the U-bolt bend-and-legs generator with wire diameters 2-6 mm.
- **Export family tables**: Export CSV saves the current family parameters and rows as a CSV with the same designation/parameter columns the importer expects, so a table can be edited and re-imported.
- **Resource center U-bolts**: DIN 3570 U-bolts combine a half-torus bend around X with two straight legs from an offset Front plane.
- **Mate point choice**: with an assembly open, families that expose axis and plane connection points show a Mate point selector (Auto/Axis/Plane), and Insert + Mate aligns that point kind.
- **Resource center wing nuts**: DIN 315 wing nuts build the hex body, bore and both hand wings in one sketch and extrusion.
- **Resource center eye bolts**: DIN 444 eye bolts combine a revolved torus eye with a shank built on an offset Top plane.
- **Connection-point mates**: parts inserted from the resource center carry their family connection points; Insert + Mate now aligns the new axis to the reference part axis before falling back to circular-edge or origin mating.
- **Flange hole parameters**: bolt-hole count, hole diameter and bolt-circle diameter are now table parameters for slip-on, weld-neck and blind flanges, so CSV families can override them.
- **Flange bolt holes**: pipe, weld-neck and blind flanges now cut a bolt-hole pattern on the bolt circle (four holes up to DN20, eight above) through plate and hub.
- **Resource center couplings and nipples**: EN 10241 threaded pipe couplings and pipe nipples join the pipe fittings, reusing the hollow-cylinder generator.
- **Resource center elbow variants**: the pipe elbow generator takes a bend angle, so 45-degree elbows and 180-degree return bends share the same verified geometry path.
- **Resource center pipe saddles**: pipe saddle supports (block with a half-round seat cut through the length) open a Supports category.
- **Resource center GB families**: GB/T 70.1 socket head cap screws, GB/T 5783 full-thread hex bolts, GB/T 6172.1 hex flange nuts and GB/T 119.1 dowel pins bring the GB set alongside ISO/DIN.
- **Resource center bars**: DIN 1013 round bars, DIN 1015 square bars and DIN 1017 flat bars join the Profiles category as 1 m stock lengths.
- **Resource center flange and square nuts**: DIN 6923 hex flange nuts (hex body plus flange ring) and DIN 557 square nuts join the fastener families.
- **Resource center Y-strainers**: EN 13709 flanged Y-strainers join the pipe-fittings set with a vertical screen housing built from an offset Top plane.
- **Resource center disc springs and weld-neck flanges**: DIN 2093 conical disc springs (sloped ring section) and EN 1092-1 weld-neck flanges (long hub) extend springs and pipe fittings.
- **Resource center gaskets and flanged bushings**: EN 1514-1 ring gaskets (revolved rectangle) and ISO 4379 flanged sleeve bearings (bore, sleeve and flange in one radial section) complete flanged joints and bearing mounts.
- **Resource center check and butterfly valves**: EN 12334 swing check valves (flanged body plus domed cover) and EN 593 wafer butterfly valves (disc on a right-plane cylinder, stem and lever) extend the Valves category.
- **Resource center blind flanges and reducers**: EN 1092-1 blind plate flanges and EN 10253-2 concentric reducers (hollow conical frustum) complete the pipe-fittings set.
- **Resource center ball valves and pipe caps**: EN 1983 flanged ball valves (body revolve, sphere ball, stem and lever handle) and EN 10253-4 welded pipe caps (sleeve plus closing disc) extend the catalogue.
- **Resource center valves**: EN 1171 flanged rising-stem gate valves (DN15-DN50) revolve the flanged body about the flow axis and add a stem and hollow handwheel.
- **Resource center rods and pins**: DIN 976 threaded rods, DIN 127 spring washers, ISO 2339 taper pins and ISO 4026 set screws join the fasteners and pins categories.
- **Resource center pagination and row search**: long size tables show 20 rows per page with Previous/Next, and the search box matches designations/parameters, keeping the family that owns the matching row.
- **Connection-aware Insert + Mate and recent families**: mate creation prefers the parts circular edges (actual connection axes) and falls back to component origins; inserted families are remembered and can be filtered with Recent only.
- **Resource center tees and favorites**: EN 10253 equal tees (run plus right-plane branch) join the pipe fittings; families can be starred and the Standard Parts list filtered to Favorites only, with the choice saved locally.
- **Resource center belt drives**: DIN 2211 V-belt drives (SPA/SPB sheaves) and ISO 13050 synchronous belt drives (T5/T10) add two-sheave power-transmission assemblies.
- **Resource center seals, rivets and worm/bevel gears**: ISO 6194 rotary shaft seals, ISO 8670 round-head rivets, DIN 3975 worm pairs and DIN 3960 bevel gears extend the catalogue; bevel rows respect the face-width limit of the generator.
- **Resource center fittings/couplings and user families**: EN 10253 90-degree elbows and DIN 808 rigid coupling sleeves join the catalogue; imported CSV families can be deleted again from the family header.
- **Resource center power transmission**: ISO 54 spur gears (modules 1–3, 20–40 teeth), ISO 606 06B/08B chain sprockets and ISO 775 stepped shafts join the catalogue and use the existing transmission generators.
- **Insert + Mate**: with an assembly open and one component placed, a standard-part row offers Insert + Mate, which inserts the generated part and creates a rigid Z-axis joint to the first component.
- **CSV user libraries**: Resource Center > Import CSV maps a CSV table onto an existing family (designation + parameter columns), registers it as a user family in localStorage and makes its rows insertable like the built-ins.
- **Resource center pipes/structural/shafts**: EN 1092-1 pipe flanges, EN 10216 steel pipes, IPE I-beams, HEB H-beams, unequal angles and DIN 705 shaft collars join the catalog; I-beam, unequal-angle and pipe volumes are asserted from their tables.
- **Sphere primitive and ball bearings**: the modeler gains a sphere feature (point + radius, editable panel); ISO 15 deep groove ball bearings (6000/6200/6300 needs) are generated from two revolved rings plus a full set of ball spheres.
- **Resource center standards filter**: GB/T 5782/6170/97.1 and DIN 933/934/125 fastener families join the ISO set; the standard dropdown narrows the family list. A helical compression spring family (ISO 10243 table) is generated with the coil feature.
- **Resource center P3 start**: families derive connection points (axis, seat, tip/start/end) from their table row; the standard-part table shows the points and can insert a part straight into an open assembly.
- **Resource center P2 retaining rings**: DIN 471 shaft retaining rings are revolved through 340° so the split gap is part of the geometry; the ring volume is asserted against 340/360 of the full ring.
- **Resource center P2 keys/bushings**: ISO 4762 socket head cap screws, DIN 6885 parallel keys and ISO 4379 sleeve bushings; key and bushing volumes are asserted from their tables.
- **Resource center P2 profiles**: dowel pins (ISO 2338), O-rings (ISO 3601), equal angles, channels, rectangular and round tubes join the ISO fasteners; each family is a table plus one generator, and profile/tube volumes are asserted against their analytic values.
- **Standard-part resource center (P1/P2 start)**: family-table driven ISO fasteners — ISO 4014 hex bolts, ISO 4032 nuts and ISO 7089 washers — with a Standard Parts tab, category/family filters, size tables and Insert as Copy; the existing published parametric parts stay in My Published.
- **Choose the project folder**: the New Project dialog can pick a parent directory; the project gets a same-named folder inside it (or uses a folder already carrying the name).
- **Project search**: the home sidebar filters the project dropdown as you type, keeping All Local Projects at the top.
- **Projects own a folder**: creating a project on the desktop also creates Documents\Parametric Projects\<name>, and saving a part while that project is current writes it straight into that folder (no project chooser).
- **Naming on save**: saving a new part while local projects exist first asks for the part name; the project overview also lists the current project's parts, not only the project cards.
- **Cylinder centring without a flat end**: when a cylindrical face has no planar neighbour, the hole command builds a temporary plane through the circle centre normal to its axis and centres the hole there.
- **Projects survive relaunch**: the desktop shell uses a stable local port and mirrors the project metadata to userData/workspace.json, restoring the project list before the home page draws; a first run with only saved parts creates a Recovered Project automatically.
- **Sketch point colours**: free sketch points draw as larger accent discs, while line end points and circle centres keep their entity colour, so hole positions stand out at a glance.
- **Project options show detail**: each dropdown entry carries the part count and last-modified date, with the project folder (or Browser project) as its tooltip.
- **Snap strength setting**: the sketch palette Grid section chooses the point magnet (weak 1.2x, standard 1.8x, strong 2.8x); other snap types keep their thresholds.
- **Project dropdown**: the home sidebar lists every local project in one dropdown; choosing one makes it the current project and opens it. Sketch points draw larger (standalone discs 11 px) and snap from 1.8x the curve tolerance.
- **Edit position sketch**: the hole panel has a button that commits the hole and opens its position sketch, so the driving X/Y dimensions can be edited on the sketch; drawing hole callouts use the tapped thread label (M6 × 1.0) when the circle matches a tapped hole.
- **Hole highlights**: circular edges and cylinders centre the hole, other edges snap to their midpoint, hole positions carry driving X/Y dimensions in their sketch, and drawings can show Ø hole callouts.
- **Hole position dimensions**: each placed hole point gets driving X/Y dimensions to the sketch origin (visible when the position sketch is opened); editing X/Y in the hole panel keeps those dimensions in step, and removing a point removes them.
- **Fusion hole flow**: pick positions on a planar face, a circular edge or a cylindrical face (centred on the circle) — or a sketch for exact points — set the type/threads/termination and press OK; there is no separate Confirm Positions step.
- **Hole callouts on drawings**: each drawing view has an opt-in Holes switch; circular edges get a diameter callout (Ø…) with a leader, and the callouts export with the sheet.
- **Hole position guard**: clicking or adding a position on top of an existing hole point is ignored with a status message, like Fusion.
- **ViewCube visibility**: View > Hide/Show > View Cube toggles the cube on and off; the choice is saved with the other display settings.
- **Hole placement mode**: an explicit Fusion-style Placement switch between points on a Selected face and an existing Sketch; picks of the other kind are ignored.
- **Hole type icons**: the four main hole types (Simple, Counterbore, Countersink, Tapped) are drawn as small section-profile icons on the segmented buttons.
- **Thread standard table**: the hole Threads section picks ISO Metric or ANSI Unified first, then lists that standard's sizes (M2–M24, #4–1/2 UNC) and fills diameter, pitch and tap drill.
- **Fusion hole panel**: hole types are segmented buttons (Simple / Counterbore / Countersink / Tapped) with the rarer types in a More list, thread options live in their own Threads section, the position tools collapse into Exact placement, and the end options are grouped as Termination.
- **Fusion field row**: value, stepper and the fx parameter link share one compact rounded row; the fx dropdown is a small borderless control at the field end.
- **ViewCube edge zones**: the small edge dots look along the middle of two adjacent faces (e.g. top-front), between the face and corner zones.
- **ViewCube orbit**: dragging the ViewCube itself orbits the camera (facets and corners still snap on click).
- **ViewCube corners**: the small corner circles look along that diagonal (isometric corners), complementing the six face buttons and the home button.
- **Fusion ViewCube**: a turning ViewCube in the graphics top-right shows FRONT/TOP/RIGHT and the other standard directions; click a face to snap there and the home button returns to isometric.
- **Fusion-style feature dialogs**: compact floating cards with a title bar, flat collapsible sections, rounded inline fields and Cancel / OK pinned to the bottom right (instead of the SolidWorks-style top check/cross row).
- **Inventor-style taper handle**: next to each extrude arrow a small curved grip changes the taper angle directly (its own degree box), besides Shift-dragging the arrow.
- **Extrude handles**: arrow-shaped on-model handles draggable on both sides of the sketch plane (Two directions), and Shift-dragging a handle changes the taper (draft) angle while dragging.
- **Local project home**: a Fusion-style start page lists local projects and their parts. Projects group browser-stored parts (or a desktop project folder), and the first save of a part asks which project (or project path) it belongs to; nothing is uploaded.
- **Flat Pattern** unfolds the base flange and every edge flange using the bend allowance (angle × (r + K·t)); suppress it to see the folded part again.
- **Rounded bends** on edge flanges: the bend follows the base flange bend radius (inner r, outer r + thickness, sampled arc) instead of a sharp corner.
- **Edge Flange** bends a wall up along a straight edge of the sheet, with its length, angle and direction; the bend block and wall join the sheet-metal body.
- **Sheet metal**: a Base Flange thickens a closed sketch profile to the sheet thickness (with a bend radius kept for later flanges); a second flange becomes its own body.
- **Multiple bodies**: Extrude can keep its solid as a new body, and Split Body can keep both halves; the viewport, mass properties and drawing projections see every body.
- **Multi-sheet drawings**: extra sheets with their own views, dimensions, callouts and title block; sheet tabs in the panel, and PDF export writes one page per sheet.
- **Tolerance callouts** place a feature-control frame with a leader on a drawing view; the frame text is editable in the panel and exports with PDF/SVG/DXF.
- **Manual dimensions** on drawings: the Dimension tool snaps to projected vertices and places an aligned linear dimension with its true model length; dimensions are listed and deletable in the drawing panel.
- **Dimension editing**: pick a dimension line on the sheet and edit its displayed text, prefix symbol (Ø, R, SR, □, M, C, E, °) and tolerance (symmetric ±, upper/lower deviations or a fit class such as H7); a view's standard width and height dimensions are picked and edited the same way from the Dimensions panel, and every change exports with PDF/SVG/DXF.
- **Contact sets** group components so moving one (by drag, gizmo or its properties) moves the whole set together.
- **Exploded views** can be played back with the Play explode button, and their drawings mark the isometric view as EXPLODED.
- **Fusion interaction**: while drawing lines, dragging from the chain end bends the next segment into a tangent arc (the Line / Tangent Arc options remain), and command panels float as draggable dialogs over the graphics area instead of taking the left pane.
- **Fusion workflow**: Extrude and Revolve list each closed sketch region as a Profile checkbox, finishing a sketch leaves it selected as the next profile, and double-clicking a component in an assembly activates its part for in-place editing (Finish Part returns to the assembly).
- The ribbon follows Fusion 360: a **Solid** tab with Create / Modify / Construct / Insert groups, a **Sketch** tab with Create / Modify / Constrain / Dimension / Finish groups, and a separate **Assembly** tab (shown only for assemblies).
<p align="center"><img src="icon-128.png" width="96" height="96" alt=""></p>

<h1 align="center">Parametric</h1>

<p align="center"><strong>Live app:</strong> <a href="https://parametric.puter.com/">parametric.puter.com</a></p>

<p align="center">Feature-based parametric 3D CAD in the browser. An open-source alternative to SolidWorks, Autodesk Fusion and Autodesk Inventor.</p>

> **Early alpha.** Features may change and work could be lost. Please do not rely on Parametric for production designs yet, and keep a downloaded copy of anything important.

Parametric models solid parts and assemblies the way mechanical engineers expect: you draw constrained 2D sketches on planes or faces, turn them into editable 3D features, place finished parts in an assembly, and create engineering drawings with an optional bill of materials. Change a dimension and the affected part rebuilds.

It runs entirely in the browser. The geometry kernel is OpenCascade compiled to WebAssembly, running in a Web Worker so the interface never freezes. Storage, sign-in and settings use [Puter](https://puter.com); you can also work without an account, in which case parts are kept in your browser.

## Fusion / Inventor alignment status

- **Sketching and features**: floating feature dialogs over the graphics area, closed regions listed as Profile checkboxes, a profile picked straight off any sketch in the canvas, right-click to confirm, the Line tool chaining tangent arcs, and finishing a sketch selects it for the next feature.
- **Assemblies**: exploded view playback with EXPLODED drawing labels, contact sets that move together, and double-click in-place component editing.
- **Drawings**: manual linear dimensions with vertex snapping, tolerance callouts (feature-control frames), multi-sheet drawings with one PDF page per sheet, BOM and exploded labels.
- **Multi-body and sheet metal**: Extrude New body and Split Body keep-both, Base Flange, Edge Flange with rounded bends, and a Flat Pattern that unfolds every flange with a K-factor bend allowance.

## Features

**Sketching**
- Lines, centerlines, corner, center and three-point rectangles, circles (center or 3 points), arcs (centerpoint, tangent, 3 point), polygons, straight, overall and center-point slots, splines and points.
- Inference while drawing: snapping to points, midpoints, curves and the origin, horizontal and vertical directions, and alignment guides. Matching relations are added automatically.
- Geometric constraints (relations): coincident, horizontal, vertical, parallel, perpendicular, tangent, equal, concentric, midpoint, collinear, symmetric and fix. Pick one in the Constrain group of the Sketch tab and click the geometry it applies to, or select geometry first and choose from the constraints that fit.
- Smart Dimension: distances (aligned, horizontal, vertical), point to line, parallel lines, angles, radius and diameter, chosen from what you select and where you place the label. Driven (reference) dimensions.
- The dimension edit box can bind a driving dimension directly to an fx parameter; choosing a parameter writes `=Name`, and switching part configurations re-solves the sketch at each configured value.
- A constraint solver with live dragging and definition status: blue geometry can still move, black is fully defined, red conflicts. The status bar shows the remaining degrees of freedom.
- Sketch fillet, trim, extend, offset, mirror, construction geometry.
- A planar grid on the sketch plane and on visible reference planes, with a spacing that adapts to the zoom. Turn it on or off under **View › Hide/Show › Grid**, and snap points to its crossings from the sketch palette.
- External geometry: Convert Entities projects model edges, faces and vertices into the sketch, and a sketch point or curve can be constrained to a model edge or vertex directly. Projected geometry stays linked to the model: when an earlier feature changes, it moves with the model and the sketch geometry constrained to it follows.

**Features**
- Extruded boss and cut (blind, through all, mid plane, two directions, draft).
- Feature value fields can be linked directly to an fx parameter from their dropdown; the stored value becomes an expression such as `=Width`.
- Revolved boss and cut (full or partial, mid plane).
- Swept and lofted boss and cut.
- Fillet, chamfer (equal distance, two distances, distance and angle), shell, draft.
- Holes: simple, counterbore, double counterbore, countersink, counterdrill, spotface and tapped, with a Fusion-style workflow that confirms positions before previewing. The Positions panel supports exact X/Y coordinates, face-centre holes and snapping to edges, vertices and circular-edge centres. A hole can end at a distance, through the body, or at a selected planar face (**To Object**).
- Linear patterns (one or two directions), circular patterns and mirroring.
- On-model value handles: a plane's offset, an extrusion's depth, a revolve's angle, a fillet's radius and a chamfer's distance can be dragged or typed directly beside the geometry, Fusion-style, and the PropertyManager field follows the handle.
- Reference planes, matching Fusion's construction plane types: offset from a plane or face, halfway between two parallel references (midplane), at an angle about an edge lying in the plane, tangent to a cylindrical, conical or spherical face (at a picked vertex, or the face centre), through two straight edges, and through three points. The offset and angle can be edited on the model with the value handle. STEP import.
- Reference axes and points, like Fusion's construction geometry: an axis along a cylindrical/conical face, through two points, along a straight or circular edge, or perpendicular to a plane through a point; a point at a vertex, an edge midpoint, a circle centre, a face centre, or where a straight edge meets a plane. Axes and points are drawn in the view, kept in the design tree and can be used as references.
- **Sketch on This Plane** starts a sketch straight on the selected reference plane or planar face (also in the right-click menu), without the extra plane pick.
- Open SolidWorks parts (.sldprt, SolidWorks 2003 and later) without SolidWorks: the exact solid is read from the file and becomes an imported body you can keep modeling on. The SolidWorks feature tree is not carried over.
- References to faces and edges are stored by name, so fillets and sketches on faces survive dimension changes.

**Data and reusable parts**
- Local Project Manager: organise browser-saved parts into named projects and, in the desktop app, bind a project to a real local folder. Double-click a project folder to make it current; new parts then get a destination in that folder, with manual Save or optional automatic saving.
- Parameter configurations: define named overrides for any fx parameter with values or expressions, then switch the active configuration to rebuild the part at another size.
- Part Resource Center: publish parameterized parts with their fx parameters and configurations, browse by category or parameter, and open independent copies from the library.

**Assistant**
- An AI design assistant in the right sidebar (Ctrl+J, or the sparkle button). Describe a part or a change ("a 100 × 60 × 8 mm plate with four M5 holes and rounded corners", "make the wall 3 mm", "fillet the top edges") and it builds it with the same features you use: sketches with exact geometry, relations and dimensions, extrudes, revolves, holes, fillets, chamfers, shells, patterns, mirrors, planes, lofts, sweeps and drafts, global variables and equations.
- It reads the part precisely (feature parameters, sketch entities, faces and edges by name, measurements, mass properties), checks every change by rebuilding, undoes steps that would break a feature, and looks at the model to verify its work.
- Attach files to a message (paperclip, paste or drop): photos and sketches of a part, dimensioned drawings and datasheets as images or PDFs, DXF outlines or CSV tables. It reads sizes and geometry from them.
- Everything it changes in one message is a single undo step. It runs on Puter AI (Claude Opus 5.5).

**Mechanical**
The **Mechanical** tab holds the power-transmission generators. Every generator rebuilds its solid as you type and reports its sizing next to the fields, using power, speed, the service factor and the material (45 steel, 40Cr, 20CrMnTi, cast iron, 6061 aluminium or a custom allowable stress).
- **Shaft**: a stepped shaft from a segment table (diameter and length), 45° end chamfers and an optional keyway; checks the design torque, minimum diameter and the torsional stress of every segment.
- **Spur Gear**: an involute gear from module, tooth count, pressure angle, face width, bore and optional hub; reports the pitch, base and outer diameters, tangential force, pitch-line velocity and the Lewis tooth bending stress against the material.
- **Bevel Gear**: a straight bevel gear on a 90° shaft angle from the module and the two tooth counts; the teeth are lofted from the back cone to the front so they converge on the apex, and the panel checks the face width against the cone distance and the tooth bending stress.
- **Worm Gear**: the worm and its wheel at the centre distance that follows from the module and the worm diameter; the worm thread is swept around a helix, the wheel gets its throat, and the panel reports the ratio, lead angle and sliding speed.
- **V-Belt Drive**: two sheaves with V grooves and the belt around them; reports the ratio, belt length, wrap angle on the small pulley, belt speed and design torque.
- **Synchronous Belt**: two timing pulleys with trapezoid teeth and the belt around them; reports the pitch diameters, belt length in pitches, teeth in mesh and belt speed.
- **Sprocket**: a roller chain sprocket from the chain pitch, tooth count and roller diameter; reports the pitch, outer and root diameters, chain speed and tangential force.

**Drawings**
- A 2D drawing sheet for each part or assembly (Drawing tab in the status bar): front, top, right, left, back, bottom and isometric views projected from the solid, with hidden lines and overall dimensions.
- Section views cut the model along X, Y or Z at an offset from its centre (seen from either side) and hatch the cut face; the sheet letters them A-A, B-B and so on.
- **Auxiliary views** look square on at a picked planar face (the face's normal is the view direction).
- **Detail views** magnify a circular window of another view (centred on a hole when there is one), clipped to the window and labelled DETAIL A (2:1) with the window's circle drawn.
- Each view can take its own scale; the selected view's controls (hidden lines, dimensions, section plane, detail window, scale) open in the drawing panel.
- The Drawing toolbar follows Fusion's Create/Annotate/Tables/Export layout: the Create tab groups View, Sketch, Modify and Arrange; Annotate groups Dimensions, Text, Symbols and Centres; every drawing command has its own Fusion-style sheet/frame glyph instead of reusing generic view or dimension icons.
- Right-click on the sheet works like Fusion: it picks the view, dimension, standard dimension or note under the pointer, then offers only the commands that act on it (edit, projected/section view, copy, delete, align). Right-clicking blank paper offers Base View, Create Sketch and sheet settings; double-clicking a view opens its properties.
- Dimensions and symbols got the I-beam style context actions too: a dimension can be retexted or lose its tolerance from the right-click menu, while views and annotations open their editor directly in the property panel.
- Annotations are nested under the view that owns them in the drawing browser (dimensions, leader text, roughness, datums, feature-control frames and welds), so the tree reads model → view → annotation; picking one opens its editor and highlights the row.
- Break views shorten a view between two break lines; projected views can keep or drop their alignment.
- Text notes and leader text can be placed on the sheet and edited in the Text panel; revision clouds mark changed regions of a view, and weld symbols carry a type, leg size and optional length.
- Text notes, revision clouds and weld symbols can be picked on the sheet, dragged to a new position, and removed with Delete; a deleted view also takes its leader notes and weld symbols with it.
- The Modify group copies the selected annotation or an independent view, and the arrow keys nudge a picked view or annotation (Shift moves it 10 mm).
- Centre marks on the circular holes facing a view, and numbered balloons for assembly drawings that match the bill of materials.
- Title block carries the drawing number and revision beside the title, scale, material, units, date and author.
- Drawings export to PDF, SVG and DXF (named layers: VIEW, HIDDEN, DIM, TEXT, BORDER, BALLOON).
- Sheet sizes A4 to A1, Letter and Tabloid, standard scales, drag to arrange views, title block.
- Assembly drawings include an aggregated bill of materials with item number, part, description (from the part drawing's title), quantity and material.
- Export to PDF or SVG.

**Assemblies**
- Create a new assembly and insert saved `.parametric` parts as independent components, by the picker or by dragging a part file onto the assembly.
- **Component patterns** copy components around an axis or along up to two directions; the copies are built as part of the assembly, light up with their seed and count in the bill of materials.
- **Replace Component** swaps a component's part file while keeping its position, name and joints.
- **Duplicate Component** copies the selected components beside the originals and selects the copies.
- **Exploded View** pushes every component away from the assembly centre; the viewport and the drawings show the exploded state.
- **Fix/Float** toggles one component, and grounds (or floats) all of several selected components at once.
- **Isolate** hides every other component and **Show All Components** brings them back. A saved assembly can be inserted as a sub-assembly: it is built from its parts and moves as one unit until it is opened for editing.
- **New Part** in an assembly creates an empty in-place part and opens it for sketching and modeling; **Finish Part** writes it back into the component, and a double-click on a component opens its part again.
- The assembly design tree shows every component; component properties edit its name, visibility, XYZ position and XYZ rotation, with full undo/redo.
- Pick a component in the view (a click selects the whole component, highlighted as one part) or in the design tree; Ctrl-click adds to the selection.
- **Move/Rotate** shows a three-axis handle on the selected components: drag the X, Y or Z arrow to move along that axis, drag the part itself to move it freely, hold Shift while dragging to rotate it, or type X/Y/Z offsets and a rotation about X, Y or Z. A component joined to another moves by its joint value instead, and dragging it slides or turns the joint within its limits. The whole drag is one undo step.
- **Joint**: select two components, pick a face, an edge or the origins on each, and the driven part snaps into place with the picked geometry meeting the reference (mated faces, coaxial edges or coincident origins). Joints are rigid, revolute, slider, cylindrical, planar, ball or pin-slot; cylindrical, planar, ball and pin-slot joints expose a second axis and value with independent motion limits.
- Every joint made between picked geometry stores where it was made, so moving the reference component carries the joined parts with it, and the joint value drives the motion from there.
- **Smart fits**: right-click a component for Move/Rotate, Auto Mate, Joint, Mate Suggestions and Fix/Float, or right-click a face or edge for "Auto Mate This Face" and "Joint From This Geometry". Auto Mate constrains the best-fitting geometry it finds on its own, the Joint panel preselects the best fit (touching faces, parallel faces or shared axes) and lists the other candidates, and Mate Suggestions shows every fit with an Apply button, worst last.
- **Assembly Mate** and **Joint** are the same constraint now: both pick a face, an edge or the origins on the two parts, so there is one kind of assembly constraint to learn. Old origin/axis mates still open and solve, and their editor points to the joint workflow.
- A jointed component dragged in Move stops at its joint limits and snaps to them (also to zero and whole degrees/millimetres), and the allowed travel is drawn in the view while the joint is being moved.
- The motion study panel drives primary and secondary joint values interactively or plays the primary value back in a continuous loop without adding simulation frames to Undo.
- Run a B-Rep interference check between every pair of visible components and report the exact overlap volume.
- Run Assembly Diagnostics to find fixed-fixed mate conflicts, joints driving grounded parts, missing references, invalid secondary ranges and assemblies without a grounded component.
- Each component keeps its own feature tree, expressions, material and imported geometry. The assembly rebuilds the placed parts independently, applies the rigid transform and exports the result as a multi-solid STEP or STL.
- Assembly drawings and PDF/SVG exports use the same hidden-line projection pipeline as part drawings.

**Working with parts and assemblies**
- Design tree with rollback bar, suppress, rename, hide/show, edit and delete with dependency warnings.
- Global variables and equations: type `=Width/2` in any dimension or feature value.
- Material and appearance, mass properties (mass, volume, area, center of mass, inertia), measure, section view.
- Display styles (shaded with edges, shaded, hidden lines removed or visible, wireframe), standard views, perspective.
- Save to your Puter cloud or this browser, crash recovery of unsaved work, export STEP and STL, download the part file.
- Open parts, STEP and SolidWorks files from the Puter desktop (double-click or Open with), or drag them onto the app from a Puter folder window or your computer. Files dragged onto the assistant go with your next message.
- Share parts saved in your Puter cloud with other Puter users, with view or edit access. Parts shared with you appear under **Shared with me** in the Open dialog.
- Undo and redo for everything, including sketch edits.
- Light, dark and system themes. Works with mouse, trackpad, touch and keyboard, from phones to large desktop screens.
- Simplified Chinese is the default interface language. English is available under Options › Interface language.

## Using it

1. Pick **Front Plane** (or any plane or flat face) and click **Sketch**.
2. Draw with the sketch tools, then add dimensions with **Smart Dimension** (D).
3. Click **Extruded Boss** (or another feature). The finished sketch becomes the profile. Drag the value box on the model, or type into it, to set the depth or radius and watch the preview update.
4. Double-click a feature in the tree, or a face in the graphics area, to change it.

Navigation: middle or right drag rotates, Ctrl + middle drag or Shift + right drag pans, the wheel zooms at the cursor, F fits the view, Ctrl+1 to Ctrl+8 select standard views and Space opens the view orientation menu. On touch screens, drag with one finger to rotate and use two fingers to pan and zoom. Press F1 for all shortcuts.

## Development

```sh
npm install
npm run dev        # http://parametric.puter.localhost:5581/
npm test           # unit and kernel tests (Vitest)
npm run test:e2e   # browser tests (Playwright, software WebGL)
npm run build      # type check, license check, production build in dist/
npm run i18n:extract && npm run i18n:dict && npm run i18n:check
```

## Windows desktop and automatic updates

Build the Windows installer with:

```sh
npm run desktop:build
```

The installer and update metadata are written to `desktop-release/`:

- `Parametric-Desktop-Setup-0.4.3.exe` — per-user NSIS installer, with install-directory selection and desktop/start-menu shortcuts;
- `latest.yml` — the update manifest read by `electron-updater`;
- `Parametric-Desktop-Setup-0.4.3.exe.blockmap` — differential download data.

An installed copy checks for updates eight seconds after startup, downloads a newer version in the background and asks whether to restart and install. **Help → Check for updates…** runs the check manually.

The source repository is also the update source: `electron-builder` publishes the installer, `latest.yml` and the `.blockmap` as GitHub Release assets for `salien-zsh/parametric`. Every push to `main` that changes the application runs `.github/workflows/parametric-desktop-release.yml`; the workflow tests the source, chooses the next version, builds the installer and publishes `parametric-v<version>` as the latest GitHub Release. Installed clients then discover that release through `electron-updater`. Releases use `MAJOR.MINOR.PATCH`: patch 0 through 10, then the minor version steps up (`0.7.10` is followed by `0.8.0`), and a new feature milestone starts at patch 0.

The workflow requires repository workflow permissions to write GitHub Releases. It uses the built-in `GITHUB_TOKEN`; no PAT is needed in normal CI use. A manual run is available from **Actions → Parametric desktop release → Run workflow**.

Publishing locally requires a GitHub token with release permission:

```sh
$env:GH_TOKEN="github_pat_..."
npm run desktop:publish
```

To use a different update server, set `PARAMETRIC_UPDATE_URL` in the installed app's environment. It overrides the packaged GitHub release feed. Increment `package.json` `version` for every release; clients only accept a higher version.

For distribution without Windows SmartScreen warnings, configure code signing through electron-builder's `CSC_LINK` and `CSC_KEY_PASSWORD` environment variables. The current locally produced installer is unsigned.

### Architecture

| Area | Where | Notes |
|---|---|---|
| Document model | `src/model` | Plain JSON parts: features, sketches, variables. Undo/redo by snapshots. Parameters may be expressions. |
| Assembly model | `src/model/document.ts`, `src/model/assembly.ts`, `src/app/assembly.ts` | Assemblies embed portable part documents plus rigid placement; joints made between picked geometry store a relative placement so the driven part follows its reference, and components, mates and joints are undoable document data. |
| Sketch solver | `src/sketch/solver.ts` | Minimum-norm damped Gauss-Newton per independent cluster, with a rank analysis for degrees of freedom and redundant or conflicting constraints. |
| Profiles | `src/sketch/profiles.ts` | Planar face finding on the sketch graph; nested loops alternate material and holes. |
| Geometry kernel | `src/kernel` | OpenCascade (WebAssembly) in a Web Worker. Each feature is cached under a hash of everything before it, so edits rebuild only what changed. Faces are named after the feature and sketch entity that created them. |
| Renderer | `src/render` | WebGL2: shaded meshes with per-face state in a data texture, screen-space thick edges, GPU picking with depth (asynchronous readback for hover), section clipping, render on demand. |
| Interface | `src/app`, `src/ui` | No framework. CommandManager, design tree, PropertyManager panels, sketch editor, dialogs. |
| SolidWorks import | `src/formats/sldprt` | Reads the SolidWorks container (2015+ chunk format and the older OLE2), decodes the embedded Parasolid transmit and writes it as exact STEP for the kernel. Runs in the geometry worker. |
| Assistant | `src/assistant` | Tool-calling agent on Puter AI. Tools work on the document through a host interface (the app, or the kernel in Node for tests); each change rebuilds and is checked, failing steps are reverted, and a message's changes are squashed into one undo step. |
| Platform | `src/platform` | Puter.js access, files (Puter or browser storage), theme. |

Settings are kept in a single key-value entry; part files are stored as files, never in the key-value store.

## License

Parametric is licensed under the [GNU Affero General Public License v3.0](LICENSE). Third-party libraries retain their own licenses.

Third-party components and their licenses are listed in [public/licenses/THIRD_PARTY_NOTICES.txt](public/licenses/THIRD_PARTY_NOTICES.txt); the OpenCascade kernel is LGPL-2.1 and ships as a separate, replaceable WebAssembly module.

