# Room render

The painting page’s “In a room” view hangs artwork at true size above a
sofa. [living-room.blend](living-room.blend) is the editable source, with
the furniture, lighting and textures packed inside. It stays under
`scripts/`. The site uses the existing WebPs in `public/rooms/` and the
measurements in `src/lib/room-data.ts`. A site build needs neither Blender
nor Cargo.

## Render locally

Run these commands from the repository root with Rust, a C compiler for
libwebp, and Blender on PATH. The scene was saved with Blender 5.3.1.
The renderer runs offline with automatic script execution disabled.

```sh
work=$(mktemp -d)
scripts/room/tools render "$work/draft" --preview
scripts/room/tools render "$work/full"
scripts/room/tools export "$work/full" "$work/review"
```

- The **Preview** scene uses 600 × 400 pixels and 8 samples for quick
  checks. **Living Room** uses 2000 × 1333 pixels and 256 samples. Both
  scenes share the same objects and camera. The renderer uses Metal on
  macOS and CPU elsewhere. Add `--cpu` to use CPU on a Mac.
- Each render produces `room.jpg` and `room.json`. The export writes
  three WebPs, a wall lighting map and the TypeScript measurements.
  Review those files in the separate directory first.
- To update the site deliberately, run
  `scripts/room/tools export "$work/full"` without the last argument.
  Use the full render to keep the largest image sharp.

To preview a 24 × 18 inch painting nine inches above the sofa, run
`scripts/room/tools composite "$work/full" painting.jpg 24 18 "$work/preview.jpg"`.
This also writes a closer crop, `preview-close.jpg`, beside the preview.

## Edit the room

Open the packed file in Blender. Edit the shared objects in **Living Room**.
If you add objects, link them into **Preview** too. Pack any new external
resources before saving. Keep the wall at Y = 0, the sofa centred at X = 0
and the camera square to the wall with square pixels and horizontal sensor
fit. The wall paint used to calculate the lighting map is sRGB `#E4DDD1`.

Rust computes the wall projection from the camera settings and the sofa
bounds recorded in [src/render.rs](src/render.rs). When changing the camera,
resolution or sofa, update those numbers alongside the scene, then check
the full export and a known-size painting. If the wall colour changes,
update `wall_light` in [src/main.rs](src/main.rs) as well.

Run `cargo test --locked --manifest-path scripts/room/Cargo.toml` to check
the projection against the site's measurements, rendering failures, asset
handling and preview placement. The tests run without Blender.

## Original assets

The sofa (`sofa_02`), plant (`potted_plant_01`), table (`side_table_01`) and
floor texture (`wood_floor`) come from Poly Haven under CC0. For the original
glTF files and textures, `scripts/room/tools fetch ASSET_DIR` downloads the
2K assets using curl. This is optional. The scene is self-contained.
