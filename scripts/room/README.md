# Room render

The painting page's "In a room" view hangs each painting at true size
above a sofa in a Blender render. `src/lib/room.ts` places it from the
measurements in `src/lib/room-data.ts`.

## Rebuild the room

Use Rust and Cargo, a C compiler for libwebp, curl and Blender on the Mac.
The Rust helpers run only when preparing assets. The site build uses the
existing WebP files and measurements.

1. `scripts/room/tools fetch ASSET_DIR` downloads 2k glTF models and JPEG
   textures. Use a directory outside the checkout. Existing files are reused.
2. `blender -b --python scripts/room/room.py -- ASSET_DIR RENDER_DIR 256 2000`
   builds the scene in Blender and renders `room.jpg` and `room.json`.
   The camera faces the wall square on, giving the wall a single scale.
3. `scripts/room/tools export RENDER_DIR` writes the three room sizes and
   the lighting map in `public/rooms/` and the measurements in
   `src/lib/room-data.ts`. Append a separate output directory to review
   the generated files without replacing the site's current assets.

## Preview a painting locally

`scripts/room/tools composite RENDER_DIR painting.jpg 24 18 preview.jpg`
hangs a 24 × 18 inch painting nine inches above the sofa. It writes
`preview.jpg` and a closer `preview-close.jpg` that keeps the sofa in view.
The painting takes the wall's light and casts a soft shadow.

Run `cargo test --locked --manifest-path scripts/room/Cargo.toml` for
offline tests of the files, lighting, placement and downloads.

## Assets

The models (`sofa_02`, `potted_plant_01`, `side_table_01`) and floor
texture (`wood_floor`) come from Poly Haven under CC0. The wall, skirting
board, ceiling and lights are made in `room.py` with Blender's Python API.
