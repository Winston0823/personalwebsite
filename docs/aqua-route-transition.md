# Aqua Splash route transition

**Status** — Proposed for project review.

This proposal revisits the liquid transition between the Work gallery and Sandbox. The current shader uses strong, dark reflections that make the Aqua Splash sheet read as tinted metal. The new treatment should feel like water in a white studio, with a clear edge, soft reflections, and enough opacity at full coverage to hide the route swap.

![Three transition concepts showing a water sheet, a breaking crest, and a water lens between Work and Sandbox](assets/aqua-route-transition-concepts.png)

The board shows three stills with illustrative artwork and UI. The transition would run over the actual portfolio and Sandbox pages.

## Directions

| Concept | Visual and motion | Implementation |
| --- | --- | --- |
| **A · Water sheet (recommended)** | A continuous sheet sweeps across Work. A thick, clear rim bends the project image. The sheet turns milky at full coverage, then thins and drains to reveal the Sandbox simulator. A small curl at the leading edge gives the sheet a sense of weight. | Adapt the existing WebGL curtain. Build a moving thickness field for the silhouette, derive surface normals for softbox reflections, and sample the active gallery cover near the rim. Keep the center opaque during the route handoff. |
| **B · Breaking crest** | One larger crest rolls across the view, sheds a few droplets, then collapses into a thin film. | Animate the crest offline in Blender and bake its silhouette and surface normals for WebGL playback. This gives the curl more art direction and adds an asset to load. |
| **C · Water lens** | A clear oval expands around the simulator and brings the editor into focus as it flattens. | Drive a procedural ripple from the simulator's position and use an opaque tint at its widest point to cover the route swap. This emphasizes arriving in Sandbox. |

## Proposed workflow

1. **Prototype the material.** Tune entry, full cover, and reveal with the actual Work artwork and Sandbox layout. Use Aqua Splash `#85D3E0`, a pale translucent body, and narrow highlights. Start by refracting the active cover texture, which the gallery already owns.
2. **Integrate the route handoff.** Use the existing cover, wait, and reveal phases in [LiquidRouteTransition.tsx](../src/components/studio/LiquidRouteTransition.tsx). Prototype the new material in [liquid-curtain.ts](../src/components/studio/liquid-curtain.ts). Commit the route under full cover and reveal as soon as the destination has a stable frame. The Sandbox phone can use its fallback frame while its 3D model loads.
3. **Tune both directions.** Test Work → Sandbox and Sandbox → Work, including back and forward navigation. Set the motion pace after observing the real route load so the sheet feels continuous without a visible pause.
4. **Verify the experience.** Check warm and cold loads, mobile and a 2K viewport, reduced motion, and the non-WebGL fallback. Confirm the old page is fully covered at the swap and the newly revealed simulator is usable.

## References

- *Monet 100* uses a custom water shader and derives its transition palette from the subject. For this portfolio, Aqua Splash can carry that continuity from the Work gallery into Sandbox. [Live site](https://100yearsmonet.com/) · [Creator's technical breakdown](https://www.reddit.com/r/threejs/comments/1yeh7f2/i_made_a_3d_gallery_where_you_walk_on_water/)
- *OceanX 2025*, by Unseen Studio with Propagande, is a reference for the more cinematic water treatment in option B. [OceanX 2025](https://2025.oceanx.org/)
