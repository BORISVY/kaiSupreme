//! KAI's local file converter (Lote E): images, PDFs and text, on this computer.
//!
//! No upload, no cloud, no new crate. The image pair uses the GDI+ that ships
//! with Windows (the `windows` crate binding already used elsewhere); PDF text
//! and splitting reuse `lopdf` through `mail::pdf`; text formats are plain Rust.

use serde::Serialize;
use std::path::{Path, PathBuf};
use tauri::Manager;

/// The operations offered by the conversion view. Stable strings: the webview
/// sends these to both the dialog commands and `run`.
pub const KINDS: [&str; 6] = [
    "png-to-jpg", "jpg-to-png", "pdf-to-txt", "split-pdf", "txt-to-md", "md-to-txt",
];

#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
pub struct ConvertResult {
    /// The file written, or the folder holding the pages for `split-pdf`.
    pub output: String,
    /// 1 for every operation but `split-pdf` (then: number of pages).
    pub count: usize,
}

fn known(kind: &str) -> Result<(), String> {
    if KINDS.contains(&kind) {
        Ok(())
    } else {
        Err(format!("unknown conversion: {kind}"))
    }
}

/// The source extension a kind accepts, for the dialog and for a sanity check.
fn source_ext(kind: &str) -> &'static [&'static str] {
    match kind {
        "png-to-jpg" => &["png"],
        "jpg-to-png" => &["jpg", "jpeg"],
        "pdf-to-txt" | "split-pdf" => &["pdf"],
        "txt-to-md" => &["txt"],
        "md-to-txt" => &["md", "markdown"],
        _ => &[],
    }
}

fn target_ext(kind: &str) -> &'static str {
    match kind {
        "png-to-jpg" => "jpg",
        "jpg-to-png" => "png",
        "pdf-to-txt" | "md-to-txt" => "txt",
        "txt-to-md" => "md",
        "split-pdf" => "",
        _ => "",
    }
}

fn filter(kind: &str, target: bool) -> (&'static str, &'static str) {
    match (kind, target) {
        ("png-to-jpg", false) => ("PNG", "*.png"),
        ("png-to-jpg", true) => ("JPEG", "*.jpg"),
        ("jpg-to-png", false) => ("JPEG", "*.jpg;*.jpeg"),
        ("jpg-to-png", true) => ("PNG", "*.png"),
        ("pdf-to-txt" | "split-pdf", false) => ("PDF", "*.pdf"),
        ("pdf-to-txt", true) => ("Text", "*.txt"),
        ("txt-to-md", false) => ("Text", "*.txt"),
        ("txt-to-md", true) => ("Markdown", "*.md"),
        ("md-to-txt", false) => ("Markdown", "*.md;*.markdown"),
        ("md-to-txt", true) => ("Text", "*.txt"),
        _ => ("All files", "*.*"),
    }
}

fn readable_source(kind: &str, source: &Path) -> Result<(), String> {
    let ext = source.extension().and_then(|e| e.to_str()).unwrap_or("").to_ascii_lowercase();
    if source_ext(kind).contains(&ext.as_str()) {
        Ok(())
    } else {
        Err(format!("{kind} needs a .{} file", source_ext(kind).join(" or .")))
    }
}

/// Suggested output beside the source: same name, right extension.
pub fn suggested_target(kind: &str, source: &Path) -> PathBuf {
    let mut out = source.to_path_buf();
    if kind == "split-pdf" {
        out.set_extension("");
        let stem = out.file_name().unwrap_or_default().to_string_lossy().into_owned();
        return source.parent().unwrap_or_else(|| Path::new(".")).join(format!("{stem}-pages"));
    }
    out.set_extension(target_ext(kind));
    out
}

// ── Native Windows Explorer dialogs ───────────────────────────────────────────

#[cfg(windows)]
mod native {
    use super::*;
    use std::path::PathBuf;
    use windows::{core::{HSTRING, HRESULT}, Win32::{
        Foundation::ERROR_CANCELLED,
        System::Com::{CoCreateInstance, CoTaskMemFree, CoInitializeEx, CoUninitialize,
            CLSCTX_INPROC_SERVER, COINIT_APARTMENTTHREADED},
        UI::Shell::{Common::COMDLG_FILTERSPEC, FileOpenDialog, FileSaveDialog,
            IFileOpenDialog, IFileSaveDialog, FOS_FILEMUSTEXIST, FOS_FORCEFILESYSTEM,
            FOS_OVERWRITEPROMPT, FOS_PATHMUSTEXIST, SIGDN_FILESYSPATH},
    }};

    struct Apartment;
    impl Apartment {
        fn enter() -> windows::core::Result<Self> {
            unsafe { CoInitializeEx(None, COINIT_APARTMENTTHREADED).ok()?; }
            Ok(Self)
        }
    }
    impl Drop for Apartment { fn drop(&mut self) { unsafe { CoUninitialize(); } } }

    fn cancelled(error: &windows::core::Error) -> bool {
        error.code() == HRESULT::from_win32(ERROR_CANCELLED.0)
    }

    /// The dialogs run on a dedicated STA, as the Shell requires. No dialog is
    /// ever opened from the UI thread, and cancelling writes nothing.
    async fn on_apartment(task: impl FnOnce() -> windows::core::Result<Option<PathBuf>> + Send + 'static)
        -> Result<Option<PathBuf>, String>
    {
        let (send, receive) = tokio::sync::oneshot::channel();
        std::thread::Builder::new().name("kai-convert-dialog".into())
            .spawn(move || { let _ = send.send(task()); })
            .map_err(|e| e.to_string())?;
        receive.await.map_err(|e| e.to_string())?
            .map_err(|e| e.to_string())
    }

    pub async fn pick_source(kind: &str) -> Result<Option<PathBuf>, String> {
        let kind = kind.to_string();
        let (name, spec) = filter(&kind, false);
        let name = HSTRING::from(name);
        let spec = HSTRING::from(spec);
        let title = HSTRING::from(crate::i18n::t("Choose a file…"));
        on_apartment(move || unsafe {
            let name_ptr = name.as_ptr();
            let spec_ptr = spec.as_ptr();
            let _apartment = Apartment::enter()?;
            let dialog: IFileOpenDialog = CoCreateInstance(&FileOpenDialog, None, CLSCTX_INPROC_SERVER)?;
            dialog.SetOptions(dialog.GetOptions()?
                | FOS_FORCEFILESYSTEM | FOS_PATHMUSTEXIST | FOS_FILEMUSTEXIST)?;
            dialog.SetFileTypes(&[COMDLG_FILTERSPEC { pszName: windows::core::PCWSTR(name_ptr), pszSpec: windows::core::PCWSTR(spec_ptr) }])?;
            dialog.SetFileTypeIndex(1)?;
            dialog.SetTitle(&title)?;
            if let Err(error) = dialog.Show(None) {
                return if cancelled(&error) { Ok(None) } else { Err(error) };
            }
            let raw = dialog.GetResult()?.GetDisplayName(SIGDN_FILESYSPATH)?;
            let path = raw.to_string();
            CoTaskMemFree(Some(raw.0.cast()));
            Ok(Some(PathBuf::from(path?)))
        }).await
    }

    pub async fn pick_target(kind: &str, source: &Path) -> Result<Option<PathBuf>, String> {
        let kind = kind.to_string();
        let suggested = suggested_target(&kind, source);
        let file_name = suggested.file_name().unwrap_or_default().to_string_lossy().into_owned();
        let (name, spec) = filter(&kind, true);
        let name = HSTRING::from(name);
        let spec = HSTRING::from(spec);
        let ext = HSTRING::from(target_ext(&kind));
        let title = HSTRING::from(crate::i18n::t("Save as…"));
        on_apartment(move || unsafe {
            let name_ptr = name.as_ptr();
            let spec_ptr = spec.as_ptr();
            let _apartment = Apartment::enter()?;
            let dialog: IFileSaveDialog = CoCreateInstance(&FileSaveDialog, None, CLSCTX_INPROC_SERVER)?;
            dialog.SetOptions(dialog.GetOptions()?
                | FOS_FORCEFILESYSTEM | FOS_PATHMUSTEXIST | FOS_OVERWRITEPROMPT)?;
            dialog.SetFileTypes(&[COMDLG_FILTERSPEC { pszName: windows::core::PCWSTR(name_ptr), pszSpec: windows::core::PCWSTR(spec_ptr) }])?;
            dialog.SetFileTypeIndex(1)?;
            dialog.SetDefaultExtension(&ext)?;
            dialog.SetFileName(&HSTRING::from(file_name))?;
            dialog.SetTitle(&title)?;
            if let Err(error) = dialog.Show(None) {
                return if cancelled(&error) { Ok(None) } else { Err(error) };
            }
            let raw = dialog.GetResult()?.GetDisplayName(SIGDN_FILESYSPATH)?;
            let path = raw.to_string();
            CoTaskMemFree(Some(raw.0.cast()));
            Ok(Some(PathBuf::from(path?)))
        }).await
    }

    /// GDI+ decodes and encodes PNG/JPEG without a new crate. Startup is paired
    /// with shutdown on every path, and the temporary 24-bit bitmap keeps a PNG
    /// with alpha from failing at the JPEG encoder.
    pub fn convert_image(source: &Path, target: &Path, to_jpeg: bool) -> Result<(), String> {
        use windows::core::GUID;
        use windows::Win32::Graphics::GdiPlus::{
            GdipCreateBitmapFromScan0, GdipDeleteGraphics, GdipDisposeImage,
            GdipDrawImageRectI, GdipGetImageGraphicsContext, GdipGetImageHeight,
            GdipGetImageWidth, GdipLoadImageFromFile, GdipSaveImageToFile,
            GdiplusShutdown, GdiplusStartup, GdiplusStartupInput, Ok as GdiOk,
        };
        // GDI+ save takes an *encoder CLSID*, not the WIC ImageFormat* GUIDs
        // ('b96b3cae/af…'): those make GdipSaveImageToFile answer FileNotFound.
        const ENCODER_JPEG: GUID = GUID::from_values(0x557CF401, 0x1A04, 0x11D3,
            [0x9A, 0x73, 0x00, 0x00, 0xF8, 0x1E, 0xF3, 0x2E]);
        const ENCODER_PNG: GUID = GUID::from_values(0x557CF406, 0x1A04, 0x11D3,
            [0x9A, 0x73, 0x00, 0x00, 0xF8, 0x1E, 0xF3, 0x2E]);

        unsafe {
            let input = GdiplusStartupInput {
                GdiplusVersion: 1,
                DebugEventCallback: 0,
                SuppressBackgroundThread: windows::core::BOOL(0),
                SuppressExternalCodecs: windows::core::BOOL(0),
            };
            let mut token = 0usize;
            if GdiplusStartup(&mut token, &input, std::ptr::null_mut()) != GdiOk {
                return Err("Windows image codecs could not start".into());
            }
            let result = (|| -> Result<(), String> {
                let source_name = HSTRING::from(source.to_string_lossy().as_ref());
                let mut image = std::ptr::null_mut();
                check(GdipLoadImageFromFile(&source_name, &mut image)).map_err(|e| format!("load: {e}"))?;
                let mut width = 0u32;
                let mut height = 0u32;
                check(GdipGetImageWidth(image, &mut width)).map_err(|e| format!("width: {e}"))?;
                check(GdipGetImageHeight(image, &mut height)).map_err(|e| format!("height: {e}"))?;

                // GDI+ encodes PixelFormat24bppRGB as sub-format 8, 24 bits in
                // bits 8-15, plus PixelFormatGDI (0x00020000) — not 0x20018.
                // A null scan0 lets GDI+ own the buffer; stride stays aligned.
                const PIXEL_24BPP_RGB: i32 = 8 | (24 << 8) | (2 << 16);
                let stride = ((width * 24 + 31) / 32) * 4;
                let mut flat = std::ptr::null_mut();
                check(GdipCreateBitmapFromScan0(width as i32, height as i32, stride as i32,
                    PIXEL_24BPP_RGB, None, &mut flat)).map_err(|e| format!("bitmap {width}x{height} stride {stride}: {e}"))?;
                let mut graphics = std::ptr::null_mut();
                let drawn = (|| {
                    check(GdipGetImageGraphicsContext(flat as *mut _, &mut graphics)).map_err(|e| format!("graphics: {e}"))?;
                    check(GdipDrawImageRectI(graphics, image, 0, 0, width as i32, height as i32)).map_err(|e| format!("draw: {e}"))
                })();
                if !graphics.is_null() { let _ = GdipDeleteGraphics(graphics); }
                drawn?;

                if let Some(parent) = target.parent() {
                    std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
                }
                let target_name = HSTRING::from(target.to_string_lossy().as_ref());
                let format: GUID = if to_jpeg { ENCODER_JPEG } else { ENCODER_PNG };
                let saved = check(GdipSaveImageToFile(flat as *mut _, &target_name, &format, std::ptr::null()))
                    .map_err(|e| format!("save {}: {e}", target.display()));
                let _ = GdipDisposeImage(flat as *mut _);
                let _ = GdipDisposeImage(image);
                saved
            })();
            GdiplusShutdown(token);
            result
        }
    }

    fn check(status: windows::Win32::Graphics::GdiPlus::Status) -> Result<(), String> {
        use windows::Win32::Graphics::GdiPlus::Ok as GdiOk;
        if status == GdiOk { Ok(()) } else { Err(format!("Windows image codec error {}", status.0)) }
    }
}

#[cfg(not(windows))]
mod native {
    use super::*;
    pub async fn pick_source(_kind: &str) -> Result<Option<PathBuf>, String> {
        Err("The native file dialog is Windows-only".into())
    }
    pub async fn pick_target(_kind: &str, _source: &Path) -> Result<Option<PathBuf>, String> {
        Err("The native file dialog is Windows-only".into())
    }
    pub fn convert_image(_source: &Path, _target: &Path, _to_jpeg: bool) -> Result<(), String> {
        Err("Image conversion is Windows-only for now".into())
    }
}

// ── Commands ──────────────────────────────────────────────────────────────────

fn allowed(window: &tauri::WebviewWindow) -> Result<(), String> {
    let label = window.label();
    if label == crate::island::WINDOW_LABEL || label == crate::HUB_LABEL {
        Ok(())
    } else {
        Err(format!("KAI conversion is not available in {label}"))
    }
}

#[tauri::command]
pub async fn kai_convert_pick(
    window: tauri::WebviewWindow,
    kind: String,
    for_target: Option<bool>,
    source: Option<String>,
) -> Result<Option<String>, String> {
    allowed(&window)?;
    known(&kind)?;
    let picked = if for_target == Some(true) {
        let source = source.ok_or_else(|| "the source file is missing".to_string())?;
        let source = PathBuf::from(source);
        readable_source(&kind, &source)?;
        if kind == "split-pdf" {
            let start = source.parent().and_then(|p| p.to_str()).map(str::to_string);
            crate::platform::pick_folder(&window.app_handle(), start.as_deref(),
                &crate::i18n::t("Choose a folder…"))
                .map(PathBuf::from)
        } else {
            native::pick_target(&kind, &source).await?
        }
    } else {
        native::pick_source(&kind).await?
    };
    Ok(picked.map(|p| p.to_string_lossy().into_owned()))
}

#[tauri::command]
pub fn kai_convert_run(
    window: tauri::WebviewWindow,
    kind: String,
    source: String,
    target: String,
) -> Result<ConvertResult, String> {
    allowed(&window)?;
    known(&kind)?;
    let source = PathBuf::from(source);
    let target = PathBuf::from(target);
    readable_source(&kind, &source)?;

    match kind.as_str() {
        "png-to-jpg" | "jpg-to-png" => {
            let mut target = target;
            target.set_extension(target_ext(&kind));
            native::convert_image(&source, &target, kind == "png-to-jpg")?;
            Ok(ConvertResult { output: target.to_string_lossy().into_owned(), count: 1 })
        }
        "pdf-to-txt" => {
            let mut target = target;
            target.set_extension("txt");
            let doc = lopdf::Document::load(&source).map_err(|e| e.to_string())?;
            let mut ids: Vec<u32> = doc.get_pages().keys().copied().collect();
            ids.sort_unstable();
            let mut text = String::new();
            for id in ids {
                text.push_str(&doc.extract_text(&[id]).unwrap_or_default());
                text.push('\n');
            }
            if let Some(parent) = target.parent() {
                std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
            }
            std::fs::write(&target, text).map_err(|e| e.to_string())?;
            Ok(ConvertResult { output: target.to_string_lossy().into_owned(), count: 1 })
        }
        "split-pdf" => {
            std::fs::create_dir_all(&target).map_err(|e| e.to_string())?;
            let stem = source.file_stem().unwrap_or_default().to_string_lossy().into_owned();
            for entry in std::fs::read_dir(&target).map_err(|e| e.to_string())? {
                let name = entry.map_err(|e| e.to_string())?.file_name();
                if name.to_string_lossy().starts_with(&format!("{stem}-p")) {
                    return Err("that folder already has pages from this PDF".into());
                }
            }
            let pages = crate::mail::pdf::split(&source, &target)?;
            Ok(ConvertResult { output: target.to_string_lossy().into_owned(), count: pages.files.len() })
        }
        "txt-to-md" => write_text(&source, &target, "md", plain_to_markdown),
        "md-to-txt" => write_text(&source, &target, "txt", markdown_to_plain),
        _ => unreachable!("known() checked the kind"),
    }
}

fn write_text(
    source: &Path,
    target: &Path,
    ext: &str,
    convert: fn(&str) -> String,
) -> Result<ConvertResult, String> {
    let raw = std::fs::read(source).map_err(|e| e.to_string())?;
    let text = String::from_utf8(raw).map_err(|_| "the source is not UTF-8 text".to_string())?;
    let mut target = target.to_path_buf();
    target.set_extension(ext);
    if let Some(parent) = target.parent() {
        std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    std::fs::write(&target, convert(&text)).map_err(|e| e.to_string())?;
    Ok(ConvertResult { output: target.to_string_lossy().into_owned(), count: 1 })
}

/// Plain text is already valid Markdown. Keep every word, turn a line that is
/// followed by a blank line and is short into a heading, and leave bullets and
/// indented code as they are: no content is invented or removed.
fn plain_to_markdown(text: &str) -> String {
    let normalized = text.replace("\r\n", "\n").replace('\r', "\n");
    let lines: Vec<&str> = normalized.split('\n').collect();
    let mut out = String::new();
    for (i, line) in lines.iter().enumerate() {
        let next_blank = lines.get(i + 1).map(|s| s.trim().is_empty()).unwrap_or(true);
        let trimmed = line.trim();
        let heading = next_blank && !trimmed.is_empty() && trimmed.len() <= 80
            && !trimmed.starts_with(['#', '>', '-', '*', ' ']) && i == 0;
        if heading { out.push_str("## "); }
        out.push_str(line);
        out.push('\n');
    }
    out
}

/// Markdown to text: drop the markers, keep the words and the line breaks.
fn markdown_to_plain(text: &str) -> String {
    let normalized = text.replace("\r\n", "\n").replace('\r', "\n");
    let mut out = String::new();
    for line in normalized.split('\n') {
        let mut clean = String::new();
        let mut chars = line.chars().peekable();
        while let Some(c) = chars.next() {
            match c {
                '#' | '>' if clean.is_empty() => { chars.next_if(|&n| n == ' '); }
                '*' | '_' | '`' => {}
                '[' => {
                    // Keep the link's words, not its URL: [KAI](https://…) → KAI.
                    let mut label = String::new();
                    let mut closed = false;
                    for n in chars.by_ref() {
                        if n == ']' { closed = true; break; }
                        label.push(n);
                    }
                    if closed {
                        let mut depth = 0;
                        for n in chars.by_ref() {
                            if n == '(' { depth += 1; }
                            else if n == ')' { depth -= 1; if depth == 0 { break; } }
                        }
                    }
                    clean.push_str(&label);
                }
                _ => clean.push(c),
            }
        }
        out.push_str(clean.trim_end());
        out.push('\n');
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use lopdf::dictionary;

    #[test]
    fn every_kind_has_a_source_and_a_useful_name() {
        for kind in KINDS {
            assert!(!source_ext(kind).is_empty(), "{kind}");
            if kind != "split-pdf" { assert!(!target_ext(kind).is_empty(), "{kind}"); }
            assert!(suggested_target(kind, Path::new("C:\\docs\\scan.pdf"))
                .to_string_lossy().contains("scan"));
        }
    }

    #[test]
    fn a_source_is_checked_before_any_work_is_done() {
        assert!(readable_source("png-to-jpg", Path::new("a.pdf")).is_err());
        assert!(readable_source("split-pdf", Path::new("C:\\docs\\a.pdf")).is_ok());
        assert!(known("jpg-to-png").is_ok());
        assert!(known("pdf-to-png").is_err());
    }

    #[test]
    fn text_conversions_keep_the_words_and_drop_only_the_markers() {
        let md = "**Hello** [KAI](https://example.com)\n\n- one\n- two\n";
        let plain = markdown_to_plain(md);
        assert!(plain.contains("Hello KAI"), "{plain}");
        assert!(plain.contains("- one"), "{plain}");
        assert!(!plain.contains("https://"), "{plain}");
        assert!(!plain.contains("**"), "{plain}");
        let back = plain_to_markdown("My notes\n\nbody line\n");
        assert!(back.starts_with("## My notes\n"), "{back}");
        assert!(back.contains("body line"));
    }

    #[test]
    #[cfg(windows)]
    fn png_and_jpeg_round_trip_with_windows_codecs() {
        // One red pixel, written as bytes so no image asset ships with the app.
        const PNG: &[u8] = &[
            0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0x00, 0x00, 0x00, 0x0D,
            0x49, 0x48, 0x44, 0x52, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
            0x08, 0x06, 0x00, 0x00, 0x00, 0x1F, 0x15, 0xC4, 0x89, 0x00, 0x00, 0x00,
            0x0D, 0x49, 0x44, 0x41, 0x54, 0x78, 0xDA, 0x63, 0xFC, 0xCF, 0xC0, 0xF0,
            0x1F, 0x00, 0x05, 0x00, 0x01, 0xFF, 0xAB, 0xCE, 0x36, 0x89, 0x00, 0x00,
            0x00, 0x00, 0x49, 0x45, 0x4E, 0x44, 0xAE, 0x42, 0x60, 0x82,
        ];
        let dir = std::env::temp_dir().join(format!("kai-image-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let png = dir.join("one.png");
        let jpg = dir.join("one.jpg");
        let back = dir.join("back.png");
        std::fs::write(&png, PNG).unwrap();

        native::convert_image(&png, &jpg, true).unwrap();
        native::convert_image(&jpg, &back, false).unwrap();
        assert!(std::fs::metadata(&jpg).unwrap().len() > 0, "JPEG was written");
        assert!(std::fs::metadata(&back).unwrap().len() > 0, "PNG was written");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_pdf_becomes_text_and_can_be_cut_into_pages() {
        let dir = std::env::temp_dir().join(format!("kai-convert-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let source = dir.join("plans.pdf");
        let mut doc = lopdf::Document::with_version("1.5");
        let pages_id = doc.new_object_id();
        let font = doc.add_object(lopdf::dictionary! {
            "Type" => "Font", "Subtype" => "Type1", "BaseFont" => "Helvetica",
        });
        let resources = doc.add_object(lopdf::dictionary! { "Font" => lopdf::dictionary! { "F1" => font } });
        let content = lopdf::content::Content { operations: vec![
            lopdf::content::Operation::new("BT", vec![]),
            lopdf::content::Operation::new("Tf", vec!["F1".into(), 24.into()]),
            lopdf::content::Operation::new("Td", vec![100.into(), 600.into()]),
            lopdf::content::Operation::new("Tj", vec![lopdf::Object::string_literal("Lyon")]),
            lopdf::content::Operation::new("ET", vec![]),
        ]};
        let content_id = doc.add_object(lopdf::Stream::new(lopdf::dictionary! {}, content.encode().unwrap()));
        let page_id = doc.add_object(lopdf::dictionary! {
            "Type" => "Page", "Parent" => pages_id, "Contents" => content_id,
            "Resources" => resources,
            "MediaBox" => vec![0.into(), 0.into(), 595.into(), 842.into()],
        });
        doc.objects.insert(pages_id, lopdf::Object::Dictionary(lopdf::dictionary! {
            "Type" => "Pages", "Kids" => vec![page_id.into()], "Count" => 1,
        }));
        let catalog = doc.add_object(lopdf::dictionary! { "Type" => "Catalog", "Pages" => pages_id });
        doc.trailer.set("Root", catalog);
        doc.save(&source).unwrap();

        let extracted = lopdf::Document::load(&source).unwrap()
            .extract_text(&[1]).unwrap_or_default();
        assert!(extracted.contains("Lyon"), "{extracted}");
        let pages = crate::mail::pdf::split(&source, &dir.join("out")).unwrap();
        assert_eq!(pages.files.len(), 1);
        assert!(pages.texts[0].contains("Lyon"));
        let _ = std::fs::remove_dir_all(&dir);
    }
}
