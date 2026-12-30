use crate::{Room, Wall, wall_light};
use anyhow::{Context, Result, ensure};
use image::{
    GrayImage, Luma, RgbImage,
    codecs::jpeg::JpegEncoder,
    imageops::{self, FilterType::Lanczos3},
};
use std::{
    fs::File,
    io::{BufWriter, Write},
    path::Path,
};

const INCH: f64 = 0.0254;

#[derive(Debug, PartialEq)]
struct Placement {
    width: u32,
    height: u32,
    left: i64,
    top: i64,
    crop: [u32; 4],
}

impl Wall {
    fn placement(&self, w: f64, h: f64) -> Result<Placement> {
        let ppm = self.px_per_meter;
        let [ox, oy] = self.wall_origin;
        let width = (w * INCH * ppm).round_ties_even() as u32;
        let height = (h * INCH * ppm).round_ties_even() as u32;
        let pad = width.max(height) / 2;
        let region = (width as u64 + 2 * pad as u64).saturating_mul(height as u64 + 2 * pad as u64);
        ensure!(
            width > 0 && height > 0 && region <= 100_000_000,
            "invalid painting size"
        );
        let bottom = self.sofa_top + 9. * INCH;
        let left = (ox - width as f64 / 2.).round_ties_even() as i64;
        let top = (oy - bottom * ppm - height as f64).round_ties_even() as i64;
        ensure!(
            left > -(width as i64)
                && top > -(height as i64)
                && left < self.width as i64
                && top < self.height as i64,
            "painting is outside the render"
        );

        // Preserve the painting's scale when cropping around the sofa.
        let cw = (self.sofa_width * ppm * 1.9).max(width as f64 * 2.6);
        let ch = cw * 2. / 3.;
        let cy = (top as f64 + oy) / 2. + ch * 0.06;
        let crop = [
            (ox - cw / 2.).round_ties_even() as u32,
            (cy - ch / 2.).round_ties_even() as u32,
            ((ox + cw / 2.).round_ties_even() as u32).min(self.width),
            ((cy + ch / 2.).round_ties_even() as u32).min(self.height),
        ];
        ensure!(crop[2] > crop[0] && crop[3] > crop[1], "empty close crop");
        Ok(Placement {
            width,
            height,
            left,
            top,
            crop,
        })
    }
}

impl Room {
    fn lit_art(&self, photo: &RgbImage, place: &Placement) -> RgbImage {
        let Placement {
            width,
            height,
            left,
            top,
            ..
        } = *place;
        let mut art = imageops::resize(photo, width, height, Lanczos3);
        // Include wall on all sides so the window light falls off naturally.
        let pad = width.max(height) / 2;
        let mut region = RgbImage::new(width + 2 * pad, height + 2 * pad);
        imageops::replace(
            &mut region,
            &self.pixels,
            pad as i64 - left,
            pad as i64 - top,
        );
        let light = wall_light(&region, pad as f32 / 3.);
        for (x, y, rgb) in art.enumerate_pixels_mut() {
            for (channel, factor) in rgb.0.iter_mut().zip(light.get_pixel(x + pad, y + pad).0) {
                *channel = (*channel as u16 * factor as u16 / 255) as u8;
            }
        }
        art
    }

    fn compose(mut self, photo: &RgbImage, place: &Placement) -> RgbImage {
        let art = self.lit_art(photo, place);
        // The window is on the right. Cast the canvas shadow left and down.
        let ppm = self.wall.px_per_meter;
        let x = place.left + (-0.016 * ppm).round_ties_even() as i64;
        let y = place.top + (0.022 * ppm).round_ties_even() as i64;
        let mut shadow = GrayImage::new(self.wall.width, self.wall.height);
        let canvas = GrayImage::from_pixel(place.width, place.height, Luma([210]));
        imageops::replace(&mut shadow, &canvas, x, y);
        let shadow = imageops::fast_blur(&shadow, (0.016 * ppm) as f32);
        for (pixel, mask) in self.pixels.pixels_mut().zip(shadow.pixels()) {
            let alpha = (mask[0] as f64 * 0.7).round_ties_even() as u32;
            for (channel, dark) in pixel.0.iter_mut().zip([58, 52, 46]) {
                *channel = ((*channel as u32 * (255 - alpha) + dark * alpha + 127) / 255) as u8;
            }
        }
        imageops::replace(&mut self.pixels, &art, place.left, place.top);
        self.pixels
    }

    pub fn preview(self, photo: &Path, width: f64, height: f64, out: &Path) -> Result<()> {
        let name = out
            .file_stem()
            .and_then(|s| s.to_str())
            .context("invalid JPEG name")?;
        let ext = out.extension().and_then(|s| s.to_str()).unwrap_or("");
        ensure!(
            ext.eq_ignore_ascii_case("jpg") || ext.eq_ignore_ascii_case("jpeg"),
            "expected JPEG output"
        );
        let close = out.with_file_name(format!("{name}-close.jpg"));
        let place = self.wall.placement(width, height)?;
        let composed = self.compose(&image::open(photo)?.into_rgb8(), &place);
        let [x, y, right, bottom] = place.crop;
        let crop = imageops::crop_imm(&composed, x, y, right - x, bottom - y).to_image();
        save_jpeg(out, &composed)?;
        save_jpeg(&close, &crop)?;
        println!(
            "{} ({}, {}) ({x}, {y}, {right}, {bottom})",
            out.display(),
            place.width,
            place.height
        );
        Ok(())
    }
}

fn save_jpeg(path: &Path, image: &RgbImage) -> Result<()> {
    let mut writer = BufWriter::new(File::create(path)?);
    JpegEncoder::new_with_quality(&mut writer, 90).encode_image(image)?;
    writer.flush()?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use image::Rgb;

    fn wall() -> Wall {
        Wall {
            width: 2000,
            height: 1333,
            px_per_meter: 406.504,
            wall_origin: [1000., 1034.96],
            sofa_top: 0.7095,
            sofa_width: 1.8072,
        }
    }

    #[test]
    fn physical_dimensions_and_sofa_crop() -> Result<()> {
        let wall = wall();
        assert_eq!(
            wall.placement(24., 18.)?,
            Placement {
                width: 248,
                height: 186,
                left: 876,
                top: 468,
                crop: [302, 342, 1698, 1273]
            }
        );
        assert!(wall.placement(f64::NAN, 18.).is_err());
        assert!(wall.placement(0., 18.).is_err());
        assert!(wall.placement(f64::MAX, 18.).is_err());
        Ok(())
    }

    #[test]
    fn shadow_falls_to_the_left_and_below() -> Result<()> {
        let wall = Wall {
            width: 400,
            height: 300,
            px_per_meter: 100.,
            wall_origin: [200., 240.],
            ..wall()
        };
        let room = Room {
            pixels: RgbImage::from_pixel(400, 300, Rgb([228, 221, 209])),
            wall,
        };
        let art = RgbImage::from_pixel(48, 36, Rgb([180, 60, 30]));
        let p = room.wall.placement(24., 18.)?;
        let out = room.compose(&art, &p);
        let x = p.left as u32;
        let y = p.top as u32;
        assert_eq!(out.get_pixel(x + 20, y + 20).0, [180, 60, 30]);
        assert!(out.get_pixel(x - 1, y + 20)[0] < out.get_pixel(x + p.width, y + 20)[0]);
        assert!(out.get_pixel(x + 20, y + p.height)[0] < out.get_pixel(x + 20, y - 1)[0]);
        Ok(())
    }
}
