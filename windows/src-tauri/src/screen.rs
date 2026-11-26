// Seeing the screen: the whole desktop as a PNG, small enough to send to a
// model. GDI only — BitBlt into a memory bitmap, GetDIBits for the pixels, a
// box filter to shrink it, and png to encode. No capture library.
//
// Everything is in physical pixels, the space Windows reports monitors in, so
// the same coordinates drive both the capture and the synthetic mouse
// (computer.rs): what the model sees is what it can click.
//
// Windows only for now.

#![cfg(windows)]

use ::windows::Win32::Graphics::Gdi::{
    BitBlt, BI_RGB, BITMAPINFO, BITMAPINFOHEADER, CreateCompatibleBitmap, CreateCompatibleDC,
    DeleteDC, DeleteObject, GetDC, GetDIBits, HGDIOBJ, ReleaseDC, SRCCOPY, SelectObject,
    DIB_RGB_COLORS,
};
use ::windows::Win32::UI::WindowsAndMessaging::{
    GetSystemMetrics, SM_CXVIRTUALSCREEN, SM_CYVIRTUALSCREEN, SM_XVIRTUALSCREEN, SM_YVIRTUALSCREEN,
};

/// Longest side of the PNG handed to the model. Claude's own guidance: past
/// this it shrinks the image itself, so sending more only costs bytes.
pub const MAX_SIDE: u32 = 1568;

/// One capture: the PNG, its size, and the screen area it came from.
pub struct Shot {
    pub png: Vec<u8>,
    pub width: u32,
    pub height: u32,
    /// The captured area in physical pixels: (x, y, width, height).
    pub area: (i32, i32, i32, i32),
}

/// The whole virtual desktop's bounds, physical pixels: every monitor, with
/// the origin at the top-left of the leftmost one.
pub fn virtual_screen() -> (i32, i32, i32, i32) {
    unsafe {
        (
            GetSystemMetrics(SM_XVIRTUALSCREEN),
            GetSystemMetrics(SM_YVIRTUALSCREEN),
            GetSystemMetrics(SM_CXVIRTUALSCREEN),
            GetSystemMetrics(SM_CYVIRTUALSCREEN),
        )
    }
}

/// Captures the whole screen and encodes it as a PNG.
pub fn capture() -> Result<Shot, String> {
    let (x, y, w, h) = virtual_screen();
    if w <= 0 || h <= 0 {
        return Err("no display to capture".into());
    }
    let bgra = capture_bgra(x, y, w, h)?;
    let (tw, th, rgb) = fit_and_convert(&bgra, w as u32, h as u32, MAX_SIDE);
    let png = encode_png(&rgb, tw, th)?;
    Ok(Shot { png, width: tw, height: th, area: (x, y, w, h) })
}

/// The raw pixels of the screen area, top-down BGRA (GDI's own order).
fn capture_bgra(x: i32, y: i32, w: i32, h: i32) -> Result<Vec<u8>, String> {
    unsafe {
        let screen = GetDC(None);
        if screen.0.is_null() {
            return Err("GetDC failed".into());
        }
        let mem = CreateCompatibleDC(Some(screen));
        if mem.0.is_null() {
            ReleaseDC(None, screen);
            return Err("CreateCompatibleDC failed".into());
        }
        let bmp = CreateCompatibleBitmap(screen, w, h);
        let old = SelectObject(mem, HGDIOBJ(bmp.0));
        let blt = BitBlt(mem, 0, 0, w, h, Some(screen), x, y, SRCCOPY);

        let mut buf = vec![0u8; (w as usize) * (h as usize) * 4];
        let mut info: BITMAPINFO = std::mem::zeroed();
        info.bmiHeader.biSize = std::mem::size_of::<BITMAPINFOHEADER>() as u32;
        info.bmiHeader.biWidth = w;
        // Negative height: rows come top-down, as the model expects them.
        info.bmiHeader.biHeight = -h;
        info.bmiHeader.biPlanes = 1;
        info.bmiHeader.biBitCount = 32;
        info.bmiHeader.biCompression = BI_RGB.0;
        let lines = GetDIBits(
            mem,
            bmp,
            0,
            h as u32,
            Some(buf.as_mut_ptr() as *mut _),
            &mut info,
            DIB_RGB_COLORS,
        );

        SelectObject(mem, old);
        let _ = DeleteObject(HGDIOBJ(bmp.0));
        let _ = DeleteDC(mem);
        ReleaseDC(None, screen);

        if blt.is_err() {
            return Err("BitBlt failed".into());
        }
        if lines == 0 {
            return Err("GetDIBits failed".into());
        }
        Ok(buf)
    }
}

/// The pixels as RGB, shrunk so the longest side is at most `max_side`.
fn fit_and_convert(bgra: &[u8], w: u32, h: u32, max_side: u32) -> (u32, u32, Vec<u8>) {
    let longest = w.max(h);
    if longest <= max_side {
        return (w, h, bgra_to_rgb(bgra));
    }
    let scale = max_side as f64 / longest as f64;
    let tw = ((w as f64 * scale).round() as u32).max(1);
    let th = ((h as f64 * scale).round() as u32).max(1);
    (tw, th, box_downscale(bgra, w, h, tw, th))
}

/// BGRA (4 bytes/px) → RGB (3 bytes/px), dropping the alpha GDI never fills.
fn bgra_to_rgb(bgra: &[u8]) -> Vec<u8> {
    let mut out = Vec::with_capacity(bgra.len() / 4 * 3);
    for px in bgra.chunks_exact(4) {
        out.push(px[2]);
        out.push(px[1]);
        out.push(px[0]);
    }
    out
}

/// A box filter: each target pixel is the average of the source pixels that
/// fall in its box. Good enough to read a screen, and no image crate.
fn box_downscale(src: &[u8], sw: u32, sh: u32, dw: u32, dh: u32) -> Vec<u8> {
    let mut out = vec![0u8; (dw as usize) * (dh as usize) * 3];
    for dy in 0..dh {
        let y0 = dy as u64 * sh as u64 / dh as u64;
        let y1 = ((dy as u64 + 1) * sh as u64 / dh as u64).max(y0 + 1).min(sh as u64);
        for dx in 0..dw {
            let x0 = dx as u64 * sw as u64 / dw as u64;
            let x1 = ((dx as u64 + 1) * sw as u64 / dw as u64).max(x0 + 1).min(sw as u64);
            let (mut r, mut g, mut b, mut n) = (0u64, 0u64, 0u64, 0u64);
            for sy in y0..y1 {
                let row = (sy * sw as u64 * 4) as usize;
                for sx in x0..x1 {
                    let i = row + (sx * 4) as usize;
                    b += src[i] as u64;
                    g += src[i + 1] as u64;
                    r += src[i + 2] as u64;
                    n += 1;
                }
            }
            let o = ((dy as usize * dw as usize) + dx as usize) * 3;
            out[o] = (r / n) as u8;
            out[o + 1] = (g / n) as u8;
            out[o + 2] = (b / n) as u8;
        }
    }
    out
}

/// Encodes RGB bytes as a PNG.
fn encode_png(rgb: &[u8], w: u32, h: u32) -> Result<Vec<u8>, String> {
    let mut out = Vec::new();
    {
        let mut enc = png::Encoder::new(&mut out, w, h);
        enc.set_color(png::ColorType::Rgb);
        enc.set_depth(png::BitDepth::Eight);
        let mut writer = enc.write_header().map_err(|e| e.to_string())?;
        writer.write_image_data(rgb).map_err(|e| e.to_string())?;
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn bgra_becomes_rgb_in_order() {
        // One pixel: B=1, G=2, R=3, A=4 → R=3, G=2, B=1.
        assert_eq!(bgra_to_rgb(&[1, 2, 3, 4]), vec![3, 2, 1]);
    }

    #[test]
    fn an_image_under_the_cap_is_kept_as_it_is() {
        let px = vec![0u8; 4 * 10 * 5];
        let (w, h, rgb) = fit_and_convert(&px, 10, 5, 1568);
        assert_eq!((w, h), (10, 5));
        assert_eq!(rgb.len(), 10 * 5 * 3);
    }

    #[test]
    fn a_big_image_is_shrunk_to_the_cap_keeping_the_ratio() {
        // 4000×2000, cap 1000 → 1000×500.
        let px = vec![0u8; 4 * 4000 * 2000];
        let (w, h, rgb) = fit_and_convert(&px, 4000, 2000, 1000);
        assert_eq!((w, h), (1000, 500));
        assert_eq!(rgb.len(), 1000 * 500 * 3);
    }

    #[test]
    fn the_box_filter_averages_a_flat_block() {
        // 4×1 source, two pixels per target: all white (R=G=B=255) → white.
        let src = vec![255u8, 255, 255, 255, 255, 255, 255, 255, 0, 0, 0, 0, 0, 0, 0, 0];
        let out = box_downscale(&src, 4, 1, 2, 1);
        assert_eq!(out, vec![255, 255, 255, 0, 0, 0]);
    }
}
