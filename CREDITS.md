# Credits

## Car shape

The cars' shape follows **"F1 2026 concept (polygon model)"** by **Qvist_designs**, published on Sketchfab under the
Creative Commons Attribution 4.0 licence (CC BY 4.0):

- Model: https://sketchfab.com/3d-models/f1-2026-concept-polygon-model-ea3bde709b1e4dc9b0ec8557d106ed42
- Licence: https://creativecommons.org/licenses/by/4.0/

None of that model's mesh is included in this project. The game's car is generated in code
(`src/car/fia2026BodyV2.js`, `src/car/refShapeParts.js`); its proportions were set from a few hundred measurements of
the model taken in Sketchfab's viewer, scaled to this game's 3.60 m wheelbase. It is an adaptation, not a copy: parts
the game needs and the model does not have (open cockpit, driver, suspension, brakes) are the game's own.

The engine cover, sidepods, nose, wings and floor slats were later reshaped by eye to look like the 2026 Red Bull RB22,
using pictures of the model **"RedBull RB22 2026"** shared by **vecarz** on Sketchfab as a visual reference only:
https://sketchfab.com/3d-models/redbull-rb22-2026-wwwvecarzcom-5089705e00c14c87ac78808910cc2ed4 . No file, mesh, texture or
logo from that model is included.

## Liveries

Six liveries are styled after 2026 team cars as shown in turntable videos by OpticalDreamSoft: "Silver Arrow"
(Mercedes-AMG), "Papaya Gold" (McLaren), "Scuderia Red" (Ferrari), "Midnight Bull" (Red Bull), "Titan Lava" (Audi) and
"Faenza White" (Racing Bulls). They are drawn in code as colours and shapes only (`getLiveryBodyTexture` in
`src/car/carModel.js`); no artwork, logos or models from those teams or videos are included. The one piece of sponsor
lettering, on the Silver Arrow's sidepods, is plain text and can be turned off with `sponsorText: ''` in
`LIVERIES.silver`.

## Team liveries (visual reference only)

The Midnight Bull, Scuderia Red and Titan Lava liveries were painted by eye after three Sketchfab models:
"2026 Redbull RB22" and "2026 Audi R26" by Dave Love SketchFab (CC BY) and "F1-Ferrari SF26" by vecarz (CC BY-NC-SA).
No file, mesh or texture from them is included. All lettering and emblems are drawn in code in `src/car/teamDecals.js`.
Team and sponsor names and emblems are trademarks of their owners. This is an unofficial fan project, not connected
with or endorsed by any of them.

## Monaco's, Monza's, Silverstone's and Spa's roads

The lines of the Monaco, Monza, Silverstone and Spa-Francorchamps roads are based on map data from OpenStreetMap: **© OpenStreetMap contributors**, available under
the Open Database Licence (ODbL), https://www.openstreetmap.org/copyright . They were smoothed and resampled; the
results are the `SAMPLES` tables in `src/track/monacoData.js`, `src/track/monzaData.js`, `src/track/silverstoneData.js` and `src/track/spaData.js`. Heights, road widths, kerbs, walls and buildings are the game's own,
made by eye from onboard videos, except Spa's heights (below).

## Spa-Francorchamps' heights

The heights of Spa's road and of the land around it (`TERRAIN` in `src/track/spaData.js`) come from **EU-DEM v1.1**,
produced using Copernicus data and information funded by the European Union, read through the Open Topo Data service
(https://www.opentopodata.org). They were smoothed, and corrected by eye where trees, buildings and underpasses showed.
