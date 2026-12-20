# Texture inventory and memory notes

Inventory taken from `game.glb`, the separately loaded metalness map and EveningSky EXR, and the shared Blender AgX LUT. “sRGB” maps are visual color data; normal, roughness, and metalness maps use linear/non-color data. PNG is decoded by the browser for `TextureLoader`; file bit depth does not equal its usual RGBA8 GPU upload size.

| Asset | Dimensions / file format | File bytes | Color space | Material or use |
| --- | --- | ---: | --- | --- |
| Leather025 NormalGL | 1024×1024, PNG RGB 16-bit | 5,431,525 | Non-color | Leather025 Black, White, Beige, Gray, Blue, Red normal maps |
| Leather025 Roughness | 1024×1024, PNG gray 8-bit | 618,618 | Non-color | Same six leather material variants, roughness |
| Metal030 NormalGL | 1024×1024, PNG RGB 16-bit | 4,308,940 | Non-color | Metal030 White, Gray, Black normal maps |
| Metal030 Roughness | 1024×1024, PNG indexed 8-bit | 246,738 | Non-color | Same three metal material variants, metallic/roughness input |
| Metal030 Metalness | 1024×1024, PNG gray 1-bit | 798 | Non-color | Metal030 White, Gray, Black metalness map, loaded separately |
| Painting | 1200×1200, PNG RGB 8-bit | 1,100,540 | sRGB | Painting base color |
| Concrete016 NormalGL | 1024×1024, PNG RGB 16-bit | 5,792,678 | Non-color | Concrete016 normal map |
| Plaster001 Color | 1024×1024, PNG RGB 8-bit | 1,308,061 | sRGB | Plaster001 base color |
| Plaster001 NormalGL | 1024×1024, PNG RGB 16-bit | 5,854,150 | Non-color | Plaster001 normal map |
| Plaster001 Roughness | 1024×1024, PNG gray 8-bit | 355,457 | Non-color | Plaster001 roughness |
| Plaster002 Color | 1024×1024, PNG RGB 8-bit | 1,674,384 | sRGB | Plaster002 base color |
| Plaster002 NormalGL | 1024×1024, PNG RGB 16-bit | 5,791,255 | Non-color | Plaster002 normal map |
| WoodFloor008 Color | 1024×1024, PNG RGB 8-bit | 1,153,394 | sRGB | FloorWood008 base color |
| WoodFloor008 NormalGL | 1024×1024, PNG RGB 16-bit | 5,282,978 | Non-color | FloorWood008 normal map |
| Wood049 Color | 1024×1024, PNG RGB 8-bit | 1,068,635 | sRGB | Wood049 base color |
| Wood049 NormalGL | 1024×1024, PNG RGB 16-bit | 5,217,130 | Non-color | Wood049 normal map |
| Wood051 Color | 1024×1024, PNG RGB 8-bit | 923,402 | sRGB | Wood051 base color |
| Wood051 NormalGL | 1024×1024, PNG RGB 16-bit | 5,262,523 | Non-color | Wood051 normal map |
| EveningSky HDRI | 1024×512, EXR half-float RGBA | 1,023,793 | Linear HDR | Scene background and environment lighting/reflections |
| Blender AgX LUT | 65×65×65, raw RGBA16F | 2,197,000 | Lookup/data | Office and inspection color-output passes; source buffer is shared |

The referenced public texture files total 52,414,999 bytes. Together with `game.glb` and the LUT, the normal local browser run recorded 60,779,759 transferred bytes across 21 asset requests. The largest transfer contributors are the eight 16-bit RGB normal PNGs (42,941,179 bytes total). These are all 1K maps, so the audit did not find unjustifiably high resolutions.

The GLB has 31 texture definitions but only 17 unique external image/sampler pairs. Before the loader cache fix, the custom external-texture hook bypassed GLTFLoader’s normal image/sampler texture cache, so repeated definitions made separate GPU texture objects. Each 1024² RGBA8 map with a full mip chain is approximately 5.33 MiB. The 14 redundant instances therefore represent roughly 74.7 MiB of avoidable GPU allocations.

Assuming PNGs upload as RGBA8 with full mip chains, the 31 GLB texture objects are approximately 167.3 MiB before sharing and 92.7 MiB after. Adding the separately loaded metalness image, the 1024×512 half-float HDRI source, and one 65³ RGBA16F LUT in each of the office and inspection WebGL contexts yields a rough asset-texture estimate of 180.8 MiB before and 106.2 MiB after. These are estimates, not browser-reported byte counters; they exclude driver padding, generated PMREM/environment copies, and composer render targets.

## Benchmark comparison

Both browser runs used headless Chromium 161 with SwiftShader, a 1280×720 viewport, device scale 1, the same seeded route, and the local Vite server. Values below are single-run measurements.

| Measurement | Before cache | After cache/build filter | Change |
| --- | ---: | ---: | ---: |
| Initial menu ready, normal network | 2,636 ms | 3,061 ms | No reliable improvement; the single run was 425 ms slower |
| Initial menu ready, throttled 20 Mbps/80 ms | 30,090 ms | 29,532 ms | 558 ms faster (1.9%, within single-run variation) |
| Startup asset transfer, normal dev route | 60,779,759 B | 60,779,759 B | No change; each unique referenced file was already requested once |
| Main renderer texture counter at menu | 55 | 41 | 14 fewer (25.5%) |
| Main renderer texture counter during inspection | 55 | 41 | 14 fewer (25.5%) |
| Inspection renderer texture counter | 13 | 11 | 2 fewer |

Texture sharing reduced the measured renderer texture count, but the local run did not show a reliable startup-time or network-transfer reduction. The throttled test’s small timing change should not be treated as a general speedup. A production-preview run successfully loaded the game, GLB, all 19 required public texture files, and LUT; it recorded 59,663,850 total transferred bytes including compressed script, style, and font requests. The production build now copies 19 texture files (52,414,999 B) instead of 33 (67,321,352 B), excluding 14.9 MB of unused texture files from the deployment artifact.

The office and inspection screenshots showed the same ledger texture detail before and after caching. The change reuses exact image/sampler pairs only; no source texture pixels or material color spaces changed.

No texture images were rescaled, re-encoded, or color-space-adjusted. KTX2/Basis conversion was not adopted in this pass: there is no encoder in the current toolchain, and adding one would also require transcoder setup across both the office and inspection renderers plus visual checks on supported hardware. The repeated-texture cache and removal of unused production copies are lower-risk wins that preserve the original assets.
