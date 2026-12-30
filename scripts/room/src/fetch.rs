//! Optional originals for editing the furnishings packed in living-room.blend.
use anyhow::{Context, Result, ensure};
use serde_json::Value;
use std::{
    fs,
    io::Write,
    path::{Component, Path},
    process::Command,
};

fn get(url: &str) -> Result<Vec<u8>> {
    ensure!(
        url.starts_with("https://api.polyhaven.com/files/")
            || url.starts_with("https://dl.polyhaven.org/"),
        "unexpected Poly Haven URL"
    );
    let response = Command::new("curl")
        .args([
            "-q",
            "--proto",
            "=https",
            "--fail",
            "--show-error",
            "--silent",
            "--location",
            "--max-time",
            "180",
            "--retry",
            "2",
            "--user-agent",
            "art-website-render",
            url,
        ])
        .output()
        .context("could not run curl")?;
    ensure!(
        response.status.success(),
        "{url}: {}",
        String::from_utf8_lossy(&response.stderr).trim()
    );
    Ok(response.stdout)
}

// Poly Haven supplies relative paths inside each glTF model. Keep those
// paths so Blender can resolve its geometry and textures offline.
fn save(dir: &Path, rel: &str, file: &Value, get: &impl Fn(&str) -> Result<Vec<u8>>) -> Result<()> {
    let mut path = dir.to_owned();
    ensure!(
        !rel.is_empty() && !rel.contains('\\'),
        "invalid asset path {rel}"
    );
    for component in Path::new(rel).components() {
        ensure!(
            matches!(component, Component::Normal(_)),
            "invalid asset path {rel}"
        );
        path.push(component);
        ensure!(!path.is_symlink(), "refusing linked asset path {rel}");
    }
    if path.is_file() {
        return Ok(());
    }
    let data = get(file["url"].as_str().context("missing asset URL")?)?;
    if let Some(size) = file["size"].as_u64() {
        ensure!(data.len() as u64 == size, "{rel}: incomplete download");
    }
    let parent = path.parent().context("missing asset directory")?;
    fs::create_dir_all(parent)?;
    let mut staged = tempfile::NamedTempFile::new_in(parent)?;
    staged.write_all(&data)?;
    staged.persist_noclobber(path)?;
    Ok(())
}

fn collect(out: &Path, get: impl Fn(&str) -> Result<Vec<u8>>) -> Result<()> {
    for asset in ["sofa_02", "potted_plant_01", "side_table_01", "wood_floor"] {
        let files: Value =
            serde_json::from_slice(&get(&format!("https://api.polyhaven.com/files/{asset}"))?)?;
        let dir = out.join(asset);
        ensure!(!dir.is_symlink(), "refusing linked asset directory {asset}");
        if asset == "wood_floor" {
            for kind in ["Diffuse", "nor_gl", "Rough"] {
                save(
                    &dir,
                    &format!("{kind}.jpg"),
                    &files[kind]["2k"]["jpg"],
                    &get,
                )?;
            }
            println!("texture {asset}");
        } else {
            let model = &files["gltf"]["2k"]["gltf"];
            save(&dir, &format!("{asset}_2k.gltf"), model, &get)?;
            if let Some(include) = model["include"].as_object() {
                for (rel, file) in include {
                    save(&dir, rel, file, &get)?;
                }
            }
            println!("model {asset}");
        }
    }
    Ok(())
}

pub fn fetch(out: &Path) -> Result<()> {
    collect(out, get)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use std::cell::Cell;

    #[test]
    fn keep_layout_and_reuse_cached_downloads() -> Result<()> {
        let dir = tempfile::tempdir()?;
        let count = Cell::new(0);
        let fixture = |url: &str| {
            if url.ends_with("wood_floor") {
                let jpg = json!({"2k":{"jpg":{"url":"floor"}}});
                return Ok(serde_json::to_vec(
                    &json!({"Diffuse":jpg,"nor_gl":jpg,"Rough":jpg}),
                )?);
            }
            if url.starts_with("https://api.") {
                return Ok(serde_json::to_vec(
                    &json!({"gltf":{"2k":{"gltf":{"url":"scene","include":{"textures/map.jpg":{"url":"photo"}}}}}}),
                )?);
            }
            count.set(count.get() + 1);
            Ok(url.as_bytes().to_vec())
        };
        collect(dir.path(), fixture)?;
        collect(dir.path(), fixture)?;
        assert_eq!(count.get(), 9);
        for (path, value) in [
            ("side_table_01/side_table_01_2k.gltf", "scene"),
            ("sofa_02/textures/map.jpg", "photo"),
            ("wood_floor/nor_gl.jpg", "floor"),
        ] {
            assert_eq!(fs::read_to_string(dir.path().join(path))?, value);
        }
        Ok(())
    }

    #[test]
    fn reject_escaping_paths_and_truncation() -> Result<()> {
        let dir = tempfile::tempdir()?;
        let file = json!({"url":"fixture","size":4});
        for path in ["../x", "a/../../y", "/absolute", "x\\y"] {
            assert!(save(dir.path(), path, &file, &|_| panic!("unexpected download")).is_err());
        }
        assert!(save(dir.path(), "texture", &file, &|_| Ok(vec![1])).is_err());
        assert!(!dir.path().join("texture").exists());
        Ok(())
    }
}
