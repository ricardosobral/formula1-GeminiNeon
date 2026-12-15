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

## Liveries

Six liveries are styled after 2026 team cars as shown in turntable videos by OpticalDreamSoft: "Silver Arrow"
(Mercedes-AMG), "Papaya Gold" (McLaren), "Scuderia Red" (Ferrari), "Midnight Bull" (Red Bull), "Titan Lava" (Audi) and
"Faenza White" (Racing Bulls). They are drawn in code as colours and shapes only (`getLiveryBodyTexture` in
`src/car/carModel.js`); no artwork, logos or models from those teams or videos are included. The one piece of sponsor
lettering, on the Silver Arrow's sidepods, is plain text and can be turned off with `sponsorText: ''` in
`LIVERIES.silver`.
