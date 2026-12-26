# Release notes

## 0.1.23 — boundary outlines and a grayer dark mode

- A boundaries overlay for continents, countries, states and provinces, and U.S.
  counties, each in its own color. It works offline, in 2D and 3D. The lines are
  generalized, for reference only and not for survey work.
- Dark mode surfaces are now neutral gray instead of navy.

## 0.1.22 — office survey tools and parcel details

- Curves in deed entry and on a drawn side, intersections and resection, and
  compass or transit traverse adjustment.
- A draft legal description written from a closed parcel. A licensed surveyor
  must check it before use.
- Contours and volumes from point elevations, with optional USGS ground heights.
- Place a scanned plat (PNG or JPG) over the map.
- Import shapefiles and GeoPackages.
- With parcel lines on, click a parcel to highlight it and see what the county
  or state publishes about it.
- Parcel lines in the 3D view load more evenly and no longer blink.
- The strip left by a hidden side panel is gone.

## 0.1.21 — one top bar, address suggestions and a new icon

- A new True North app icon and logo, with a dark mode version of the logo.
- The two top bars are now one, giving the map more room. Units moved to the
  status bar.
- The search bar suggests addresses as you type and finds street addresses more
  exactly. What you type there is sent to Esri's address service, or to the
  OpenStreetMap-based Photon service when Esri has no answer.
- Menus and the map picker close when you click outside them.
- Address lookup on map click is now off by default. Turn it on in Settings.
- The Stakeout tool was removed.

## 0.1.20 — languages, new survey tools and better parcel lines

- Mexican Spanish, Chinese, Hindi, Arabic, French and Portuguese, including the
  plan sheet. Spanish covers nearly everything; the others cover the main
  screens. Machine translated, so check surveying terms before relying on them.
- Deed entry from bearings and distances, stakeout, a line table, field photos
  on waypoints and saving a USGS map area for offline use.
- Objects and Waypoints tabs in the left panel and a new map picker grid.
- Parcel lines load far more parcels, show more clearly and report problems.
  Alaska is no longer offered because its service now requires a login.
- Coordinate search accepts longitude first and decimal commas. `?` lists the
  keyboard shortcuts.
- A base station coordinate can be marked as a ground mark or antenna point.

## 0.1.19 — survey tools on the 3D globe, plan sheets and safer saves

- The surveying tools, map overlays and parcel lines now work on the 3D globe,
  with a 2D/3D view, reset to north and free terrain that needs no account.
- Print a survey-style plan sheet as PDF or PNG (Project > Print plan sheet).
- A NOAA base station no longer has its antenna height added twice. Rover
  heights from such jobs could be too high; check old jobs whose base RINEX
  header has a non-zero `ANTENNA: DELTA H/E/N`.
- DXF project exports measure what their labels say. Apart from the first
  waypoint, their coordinates are no longer true grid coordinates.
- Fixes to imports, coordinates, offsets, ground factor and parcel partition.
- Automatic backups with restore, and deleting moves a project to the Trash.
- Smoother zoom, no blank "map data not available" tiles, an INEGI topographic
  map for Mexico, a clearer section grid, a tabbed Settings window and new
  precision settings.
- Linux packages are no longer published; 0.1.18 is the last Linux release.

## 0.1.18 — the save dialog stops freezing the window

Choosing an export opened the native save panel and then left the whole window
frozen, with **Save** greyed out and no way to cancel. Every dialog call ran on
the thread that draws the window, because a Tauri command that is not `async`
runs there, and the dialog plugin's blocking call holds that thread while the
panel waits for an answer. On macOS the panel is a sheet, the sheet needs the
same run loop, so the panel appeared and the app stopped responding underneath
it.

Dialogs now answer through a callback and the command waits for the answer off
the main thread. `export_save`, `project_pick` and `project_save_as` are all
`async` and share one small waiter, so the export panel, **File > Open
Project…** and **Save a copy…** all stay live and cancel properly. Nothing else
about them changed: the same saved path, cancel and failure results come back,
and every export still goes through the shell.

A name typed over the suggestion no longer loses its extension. Type
`north parcel` into the panel and the file lands as `north parcel.dxf`, so it
opens in CADCraft and the rest of the CAD tools that pick files by extension.

## 0.1.17 — whole projects into CAD, and exports that land

A project now exports as one DXF drawing for CADCraft and any other CAD that reads
DXF. **Export > DXF (whole project)** writes R12 (`AC1009`) with a classic
`POLYLINE`/`VERTEX`/`SEQEND` per line, so the geometry arrives as polylines the
receiving app can edit instead of a loose pile of segments. Waypoints land on
`NORTHSTAR-POINTS`, parcels and polylines on their own layers, and the table
section declares every layer the drawing uses, so a CAD layer list is not empty on
open.

The drawing carries the measurements, not only the coordinates. Each parcel side
gets a `LINE` on `NORTHSTAR-DISTANCES` with its length, a `TEXT` with the bearing in
quadrant form such as `N 45°12'30" E`, and each interior angle as a `TEXT` at its
vertex on `NORTHSTAR-ANGLES`. Saved measures come across as a `LINE` and its label,
and each waypoint gets a point marker and a `TEXT` with its name and coordinates.
Entities stay plain `LINE`, `ARC` and `TEXT` rather than `DIMENSION`: a
`DIMENSION` needs a matching dimension style on the receiving side, and the flat
entities show in every reader.

Geometry is projected to the project's coordinate reference system before it is
written, so a state-plane or UTM project exports in that system's metres rather
than degrees. A project still in WGS 84 longitude and latitude is projected to its
UTM zone for the drawing. With the ground factor on, the drawing is scaled about
its first point, and the layer names, the unit note and every label follow the
projected system's unit.

Exports are now written by the shell. The page used to hand the file to the
webview as a blob download, and on macOS that download went nowhere: the webview
attaches its download delegate only when the app installs a handler, and this
shell installs none, so the click produced no file and no error. `export_save` in
`src-tauri/src/lib.rs` opens the native save dialog and writes the bytes itself,
for DXF, GeoJSON, CSV, KML and the PDF report alike. The dialog opens in one
folder, the chosen name is reduced to a bare file name before it is joined, and
cancelling writes nothing. The status line then reports the saved path, the
cancel, or the failure.

`npm run test:dxf` builds a square project and checks the drawing's header, its
layers, the entity counts, the projected coordinates and the distance, bearing and
angle text.

## 0.1.16 — point tables import, and the map stops crying wolf

Delimited tables import whatever their punctuation. `src/crsimport.js` reads a
table once, in one function, for both the fast path and the column mapper, so the
two can no longer disagree about what the file says: comma, semicolon, tab and
pipe all parse, quoted fields stay whole — Northstar's own CSV export quotes
every field — and a Markdown `| --- |` rule row is skipped instead of becoming a
waypoint. A survey workspace written as a pipe table now imports its four points
without opening the mapper at all.

The mapper chooses better starting columns. Candidates are scored rather than
taken by first name match: decimal degrees beat degrees-minutes-seconds, input
beats output, change, sigma and unit columns are excluded outright, and the two
axes have to come from the same family. A 46-column NGS converter export opens
with `Input_Lon(DD)` and `Input_Lat(DD)` selected and the preview already
converting, and columns like `Lat_Change(m)` no longer send a file down the
silent fast path to zero points.

The map error banner stopped crying wolf. It appeared whenever a single tile
failed, and tiles fail routinely: a pan or a zoom aborts requests, and providers
answer 404 or a blocked CORS request for the views they do not cover while the
rest of the map draws normally. Every raster basemap now needs three consecutive
failures with no tile arriving in between, and the first tile that loads takes
the banner down and puts the status back to Ready. The 15-second fallback no
longer raises it at all — slow is not broken, and a MapLibre-backed layer never
emits Leaflet's `tileload`, so that timer used to fire over a map that had
visibly loaded. The MapLibre path counts its own errors by the same rule, and
source content clears it the same way.

Waypoints are clickable on basemaps that draw through MapLibre. Those paint on
their own canvas, so the pointer never reached Leaflet's click handler, and the
markers are deliberately non-interactive — selection is a distance test inside
`handleMapClick`. The map's own click now feeds that test, so a satellite or
vector style selects the point under the pointer; the blank grid keeps using
Leaflet's click.

`npm run test:tables` covers the reader, the column choice and the dialog
decision against both files that failed, and drives one real import in Chromium
where that browser is installed.

## 0.1.15 — Windows finds its map tiles again

The Windows build drew no basemap for every style that goes through the tile
cache: street, satellite, topo, the Esri canvases and the USDA imagery. The
vector styles (OpenFreeMap, OpenHistoricalMap) and the 3D globe were fine, which
is why it looked like "certain maps".

The cause is one line in `src/app.js`. Tauri serves a registered scheme as
`northstar-tile://cache/?u=…` on macOS and Linux, but on Windows and Android the
webview has no custom-scheme URLs at all and serves the same handler at
`http://northstar-tile.localhost/cache/?u=…`. The page asked for the native form
everywhere, so on Windows the request reached no handler and every cached tile
died before it was drawn. `TILE_SCHEME` now picks the form from the platform, and
the policy in `src-tauri/tauri.conf.json` names the Windows origin in `img-src`
and `connect-src` beside `northstar-tile:`, which it had to be allowed to load
the answers. The Rust handler already read the `?u=` query only, so the same
decode, allowlist and cache serve both forms; a test now covers the Windows URL.

## 0.1.14 — past releases, and the map picks its renderer

**Settings → Update** can go backwards. The update tab lists the releases
published on GitHub with their version, date and the installer for this machine.
Choosing one downloads it and hands it to the system installer, which replaces
the app the way a fresh install does — the way back from a build that broke
something. This path sits deliberately outside the Tauri updater, which only
moves forward: nothing here records a rollback, so the next **Check for updates**
still offers the newest build once the older one is running.

The 2D map has two renderers again and nobody has to choose between them.
`src/renderers.js` sorts each basemap by what it is: the raster layers (street,
satellite, topo, the historical scans) draw through Leaflet's tile layer, and the
styled vector layers (OpenMapTiles, OpenTopo, Positron, Dark Matter and the OHM
styles) through MapLibre GL. `refreshBaseLayer` builds the layer for whatever the
picker holds, so going from a satellite image to a vector style changes engine in
the same click that changes the map. A vector style that never loads falls back
once to the raster street layer with a message instead of leaving an empty canvas.

A raster basemap now counts as ready when its first tile lands. Leaflet's `load`
event waits for every queued tile and never arrives while a provider keeps one
request pending, which left the status on "Updating map…" and the previous layer
on screen; the switch finishes on the first tile and drops the old layer at once.
One failed tile no longer raises the map error banner either — only an empty map
does.

The map policy gains `https://coast.noaa.gov`, so NOAA coastal imagery and parcel
sources load instead of being blocked by the webview.

`npm run test:maps` drives all twenty-one picker entries against the live
providers. It caught the empty OpenMapTiles switch above and now passes every
entry, apart from one upstream 404 inside the OpenHistoricalMap tile set.

## 0.1.13 — offline tiles, one 2D engine, a macOS association that works

The map keeps its tiles on disk. `src-tauri/src/tilecache.rs` stores every raster,
terrain and overlay tile under the app data folder, keyed by URL, capped at 1 GiB
with least-recently-used eviction, and the page asks for a tile through the
`northstar-tile://` scheme so the webview never touches the folder. Only https
URLs on the tile hosts the picker offers are fetched. Vector basemaps keep their
direct URLs for now: their requests go through `fetch`, which has not been
measured on a custom scheme under WebKit.

The 2D map is one engine. Every basemap, raster tiles included, is drawn by
MapLibre GL through the Leaflet bridge, so the separate Leaflet raster engine and
its button are gone and the picker offers **2D map** and **3D globe**. The globe
now hands back to 2D with a message when a basemap has no equivalent there,
instead of quietly drawing a different one.

Measurement and angle tags stay on screen while zooming. Their rebuild stamp
included the map zoom, so every frame of a zoom tore the marker layers down and
rebuilt them; they now hold through the animation and rebuild once when it
settles.

Files open by double-click on macOS. The bundle declares `.northstar` as well as
the older `.northstar.json`, and LaunchServices resolves the single-dot suffix to
Northstar, which the compound one never did on this system. `.northstar.json`
files still open from **File > Open Project…**, and **Save a copy…** now writes
the single-dot name so the file it produces is the one Finder opens. The Windows
and Linux metadata name both suffixes.

Two switches moved. Address lookup on a map click is a Settings → Map option
instead of always on, and the parcel-lines switch now lives in the Overlays menu
next to the parcel source it belongs to.

The offline work ships with measured budgets: 507 ms to load a ten thousand
waypoint project, 7 ms to rebuild the hit index, 2.2 ms for the median frame,
with every non-local request blocked. `npm test` enforces the ceilings.

macOS and Windows builds remain unsigned. Notarisation and Authenticode both need
paid certificates, which are out of scope for a personal build, so macOS shows
the unidentified-developer warning once. The updater is signed separately with
the Tauri key and works.

## 0.1.12 — Linux releases are back

The Linux job returns to the release workflow, so a tag now publishes the `.deb`
and the AppImage next to the macOS and Windows installers, with their updater
signatures and a Linux entry in `latest.json`.

It failed twice for a reason that had nothing to do with packaging: the store test
that checks the recent list saved two projects inside the same millisecond, the
files tied on their modification stamp, and the tiebreaker put the older project
first. A save now lands one millisecond past the newest project in the folder when
the stamps collide, so the recent list follows the saves, and a test sets that
collision itself instead of hoping the clock supplies one.

## 0.1.11 — selectable measures, Linux release paused

Measures are now objects you can select. The Select tool hit-tests the amber
value tag first and then the dashed line within a few pixels, so clicking a
measure opens the properties panel with its length, endpoints and snapped-end
count, and renames or removes it from there. Delete and Backspace remove it the
same way they remove a waypoint or a line. A parcel side keeps its own tolerance
and priority, so a measure drawn along a boundary side does not take over side
selection; the tag stays the way back to it. The globe's pick handler was
extended the same way, so a click on a measure in the 3D view selects it instead
of clearing the selection.

The Linux release job is paused while its packaging is fixed. Releases now carry
macOS and Windows installers only, and `latest.json` lists no Linux entry, so an
existing Linux install is not offered this version. Nothing else changed on that
path: `npm run build:linux` and `scripts/build-linux.sh` still produce the `.deb`
and AppImage locally, and `docs/packaged-verification.md` keeps the Linux check
for when the job returns.

## 0.1.10 — measures on the 3D globe

Measures now render on the Cesium globe, so switching renderers no longer makes
them vanish. Each one is the same dashed amber segment as on the 2D map, with
white endpoint dots, the same 2.5 pixel weight when unselected and 5 pixels when
selected, and the distance in the project units at its midpoint. An end that is
snapped to a waypoint keeps following that waypoint on the globe, and the layer
rebuilds only when the project data, the selection or the units change, never on
a camera move.

The globe stays read-only for measuring: with the Measure tool active, a click on
the globe does not add a waypoint, a vertex or a boundary, and pressing C leaves
an open poly line unclosed.

## 0.1.9 — measure tool

A Measure tool now sits beside Select, Line, Poly line and Point. Click anywhere
on the map twice: Northstar draws a dashed amber line between the two clicks and
labels it with the distance in the project units, measured on the WGS 84
ellipsoid like every other length in the app. No waypoint is needed first, which
is what makes it useful for checking a span before deciding to survey it.

An end snaps to a waypoint when the click lands within 14 pixels of one, so a
measure can run from point to point and follow those points when they move. Each
measure is its own item in the object tree, under Measures, with its distance on
the row, and it can be renamed or removed from the inspector. Measures save with
the project and travel in the `.northstar.json` file, and they take part in undo.

The tool keeps to itself: it never adds a vertex, never closes a boundary and
never writes a side measurement tag, so pressing C while measuring leaves an open
poly line exactly as it was.

## 0.1.8 — Linux build fix

The 0.1.7 Linux job stopped while building RTKLIB: `rnx2rtkp` links
`lib/iers/gcc/iers.a`, and the bundle script had not built that library. The
script now builds the IERS library with `gfortran` first, and the Linux runner
installs `gfortran` and `libfuse2`. macOS and Windows artifacts are otherwise
unchanged from 0.1.7.

## 0.1.7 — desktop hardening

- Window size, position, maximized and full-screen state restore between
  launches.
- Native File, View and Help menus, with the macOS application menu; the map's
  own shortcuts are unchanged.
- A documented log folder: `northstar.log` for startup and frontend errors,
  `crash.log` for Rust panics. About and **Help > Open Log Folder** show the
  exact path on the installed machine.
- **File > Print Selected-Points Report…** sends the report to the system print
  dialog.
- `npm test` runs the browser and Rust suites.
- Linux `.deb` and AppImage builds, with an RTKLIB bundle built from the pinned
  archive on the release runner.
- The bundle declares `.northstar` and the older `.northstar.json`, and the Windows and Linux package metadata name both.

### macOS file association

The bundle declares `.northstar` as well as the older `.northstar.json`. On macOS
26.6.2 LaunchServices resolves a `.northstar` sample to
`com.emrisca.northstar.project` and to Northstar, so Finder double-click and a
bare `open` reach the app. A compound `.northstar.json` still resolves to
`public.json` whatever the declaration says, so those files open with
**File > Open Project…** or an explicit `open -a`. **Save a copy…** writes the
single-dot name for that reason. [file-association.md](file-association.md)
records the probe output and the variants that failed.
