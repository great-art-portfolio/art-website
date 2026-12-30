//! Render the packed scene offline. Its two scenes share the camera and furniture.
use crate::Wall;
use anyhow::{Context, Result, bail, ensure};
use std::{fs, path::Path, process::Command};

const SCENE: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/living-room.blend");

struct Preset {
    scene: &'static str,
    width: u32,
    height: u32,
}

const FULL: Preset = Preset {
    scene: "Living Room",
    width: 2000,
    height: 1333,
};
const PREVIEW: Preset = Preset {
    scene: "Preview",
    width: 600,
    height: 400,
};

impl Preset {
    fn wall(&self) -> Wall {
        // The camera looks squarely at the wall with a horizontal sensor fit.
        // Blender expresses vertical lens shift as a fraction of frame *width*.
        const LENS_MM: f64 = 30.;
        const SENSOR_MM: f64 = 36.;
        const DISTANCE_M: f64 = 4.1;
        const HEIGHT_M: f64 = 1.3;
        const SHIFT_Y: f64 = -0.08;
        let w = f64::from(self.width);
        let h = f64::from(self.height);
        let scale = w * LENS_MM / (SENSOR_MM * DISTANCE_M);
        Wall {
            width: self.width,
            height: self.height,
            // +X in world space points left. Room::load uses the magnitude.
            px_per_meter: -scale,
            wall_origin: [w / 2., h / 2. + HEIGHT_M * scale + SHIFT_Y * w],
            // Evaluated bounds of sofa_02 in the packed scene (metres).
            sofa_top: 0.7094888687133789,
            sofa_width: 1.807167410850525,
        }
    }

    fn render(&self, out: &Path, device: &str, mut blender: Command) -> Result<()> {
        fs::create_dir_all(out)?;
        let stage = tempfile::tempdir_in(out)?;
        // Blender substitutes # in its output template. Keep user paths out
        // of that template, including paths with spaces or literal # signs.
        let status = blender
            .current_dir(stage.path())
            .args([
                "--background",
                "--factory-startup",
                "--offline-mode",
                "--disable-autoexec",
                SCENE,
                "--scene",
                self.scene,
                "--render-output",
                "room-####",
                "--render-format",
                "JPEG",
                "--use-extension",
                "1",
                "--render-frame",
                "1",
                "--",
                "--cycles-device",
                device,
            ])
            .status()
            .context("could not launch blender from PATH")?;
        ensure!(status.success(), "Blender failed ({status})");
        // Blender can silently fall back to the active scene if a name is
        // missing. Check a fresh frame before touching either existing file.
        let frame = stage.path().join("room-0001.jpg");
        let image = image::open(&frame).context("Blender did not produce a readable room frame")?;
        ensure!(
            (image.width(), image.height()) == (self.width, self.height),
            "unexpected size for {}: {}×{}, expected {}×{}",
            self.scene,
            image.width(),
            image.height(),
            self.width,
            self.height
        );
        let metadata = stage.path().join("room.json");
        fs::write(&metadata, serde_json::to_vec_pretty(&self.wall())?)?;
        for name in ["room.jpg", "room.json"] {
            ensure!(!out.join(name).is_dir(), "{name} is a directory");
        }
        fs::rename(frame, out.join("room.jpg"))?;
        fs::rename(metadata, out.join("room.json"))?;
        println!("Wrote room.jpg and room.json in {}", out.display());
        Ok(())
    }
}

pub fn render(out: &Path, options: &[&str]) -> Result<()> {
    let mut preset = &FULL;
    let mut device = if cfg!(target_os = "macos") {
        "METAL"
    } else {
        "CPU"
    };
    for option in options {
        match *option {
            "--preview" => preset = &PREVIEW,
            "--cpu" => device = "CPU",
            _ => bail!("unknown render option {option}"),
        }
    }
    preset.render(out, device, Command::new("blender"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::Room;

    #[test]
    fn wall_matches_the_original_camera_projection() -> Result<()> {
        let wall = FULL.wall();
        // Original world-to-camera measurements for the floor and a 1 m span.
        assert!((wall.wall_origin[0] - 1000.0001192).abs() < 0.001);
        assert!((wall.wall_origin[1] - 1034.9554418).abs() < 0.001);
        assert!((wall.px_per_meter + 406.504035).abs() < 0.001);
        let dir = tempfile::tempdir()?;
        fs::write(dir.path().join("room.json"), serde_json::to_vec(&wall)?)?;
        image::RgbImage::new(wall.width, wall.height).save(dir.path().join("room.jpg"))?;
        let ready = Room::load(dir.path())?.wall;
        assert_eq!(
            ready.typescript(),
            include_str!("../../../src/lib/room-data.ts")
        );
        Ok(())
    }

    #[test]
    fn preview_uses_the_same_camera_and_accounts_for_pixel_rounding() {
        let wall = PREVIEW.wall();
        assert_eq!(wall.wall_origin[0], 300.);
        assert!((wall.wall_origin[1] - 310.536585).abs() < 0.001);
        assert!((wall.px_per_meter - FULL.wall().px_per_meter * 0.3).abs() < 1e-9);
    }

    #[cfg(unix)]
    #[test]
    fn bad_or_absent_frames_never_replace_the_previous_pair() -> Result<()> {
        let dir = tempfile::tempdir()?;
        let out = dir.path();
        fs::write(out.join("room.json"), "previous")?;
        image::RgbImage::new(2, 2).save(out.join("room.jpg"))?;
        let previous = fs::read(out.join("room.jpg"))?;
        for script in ["exit 1", "exit 0", "cp ../room.jpg room-0001.jpg"] {
            let mut stub = Command::new("sh");
            stub.args(["-c", script]);
            assert!(FULL.render(out, "CPU", stub).is_err());
            assert_eq!(fs::read(out.join("room.jpg"))?, previous);
            assert_eq!(fs::read_to_string(out.join("room.json"))?, "previous");
            assert_eq!(fs::read_dir(out)?.count(), 2);
        }
        Ok(())
    }
}
