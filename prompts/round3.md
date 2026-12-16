Round 3 of 5. Round 2 was a big step: QA passes, no errors, ~58 fps, the kayak and paddler now read well, and the whiteout is gone. An independent reviewer re-checked everything and confirms that. The game now works; it does not yet look AAA. This round is about the WORLD: making it look like a beautiful, lush late-afternoon river valley rather than a prototype. Keep using the team loop from `AGENTS.md` (evidence from `qa` + `art-director` first, delegate, then `code-reviewer` + `qa` until PASS).

Reviewer findings from the round-2 screenshots, to fix:

1. BUG (gameplay) - the HUD compass is mirrored. Physics is right (a left stroke turns the bow to the boat's right, heading decreases), but the compass then shows e.g. "NNW 344°". In this world +z is north and the boat's right is -x, so a right turn must read NNE / increasing degrees. Fix the compass and check the minimap arrow uses the same convention. Add a QA assertion for it (e.g. after left strokes the compass degrees increase), without weakening any existing test.

2. Vegetation is the weakest part.
   - Trees are faceted low-poly blobs. Replace them with believable trees: a trunk with a few branches and a canopy made of many alpha-tested leaf cards (or clustered leaf-card spheres) with a wind-sway shader, translucency/back-lighting when the sun is behind them, and colour variation. 2-3 species (broadleaf, conifer, a birch-like one).
   - The grass reads as sparse, long dark streaks on dark slopes. Make the banks a dense, lush grass carpet: much shorter, denser blades near the camera with distance-based LOD, a ground colour beneath that matches the grass so the gaps do not show, colour and height variation, wind waves visible across the field, and sunlit tips. Add bushes, reeds and cattails at the waterline, some wildflowers, and fallen logs or driftwood near the water.

3. Water: it reads as water now, but it has no reflections. Add real reflections of the banks, trees and sky (three's `Reflector`-style planar reflection render target is fine for a river this size), distorted by the surface normals and blended by Fresnel. Show refraction and transparency in the shallows near the banks (you can see the riverbed and rocks through shallow water). Soften the hard bright foam strip along the banks into broken, animated foam. Add ripple rings where blades and rocks meet the water.

4. Sky and sun: the sky is a plain pale gradient. Add a cloud layer (procedural, scrolling slowly, lit warm from the low sun), a visible sun disc with a warm golden-hour palette, and god rays that are clearly visible when looking toward the sun, especially through the tree canopies on the ridge.

5. Lighting: the shadowed side of the banks is near-black and flat. Add believable sky-light bounce and ambient occlusion (for example GTAOPass or SAOPass from the three addons, tuned so it stays subtle), and make sure shadowed grass is lit by the sky, not black. Add contact shadows where the kayak meets the water.

6. Splashes: the blade splash reads as a white cotton ball. Make it streaky droplets plus a short-lived mist, with ripple rings left on the water.

7. HUD: the controls help panel covers the bottom third of the screen. Fade it out automatically after about 8 seconds (H brings it back).

Keep 55+ fps at 1280x720 on this machine with quality on high, and keep the `G` low-quality toggle meaningful. Do not regress the kayak, paddler, controls or `window.__kayak`. Use web search when you need exact three.js r187 APIs for Reflector, GTAOPass, alpha-tested foliage or instancing. End with the report from AGENTS.md.
