# Third-party licenses and attributions

Inventory made for the Windows/Tauri fork. It is not a replacement for the
license files of the projects below; those remain authoritative. No GPL or
AGPL dependency was found in the code that ships in the Windows app.

## Code inherited from Coucou

- Coucou source — MIT, © 2026 Louis Raillé. See [LICENSE](LICENSE) and
  [NOTICE.md](NOTICE.md).
- Android port and `windows/src-tauri/src/phone_link/` — MIT,
  © 2026 Rhytam Biswas. See [`android/LICENSE`](android/LICENSE).
- Names, character, icon and sounds are reserved by
  [LICENSE-ASSETS.md](LICENSE-ASSETS.md); see [NOTICE.md](NOTICE.md).

## Rust dependencies (Windows app)

Declared in `windows/src-tauri/Cargo.toml`, resolved in `windows/Cargo.lock`.
The crate workspace itself is MIT. License families found via
`cargo metadata --locked`: MIT, Apache-2.0, BSD-2-Clause, BSD-3-Clause, ISC,
0BSD, Unlicense, CC0-1.0, BSL-1.0, Zlib, Unicode-3.0, CDLA-Permissive-2.0 and
MPL-2.0, plus dual-license combinations. There is no GPL/AGPL crate.

Notices worth calling out:

- `sherpa-onnx` / `sherpa-onnx-sys` — Apache-2.0 (local speech recognition).
- `ring` — Apache-2.0 AND ISC; ICU crates — Unicode-3.0.
- `webpki-roots` — CDLA-Permissive-2.0.
- MPL-2.0: `option-ext`, `selectors`, `cssparser`, `cssparser-macros`,
  `dtoa-short`. MPL-2.0 requires the source of those files to be made
  available to recipients of a binary; keep a source offer in the release.

## Frontend dependencies

`windows/package.json` / `windows/package-lock.json`: MIT, ISC, Apache-2.0,
Apache-2.0 OR MIT, and BSD-3-Clause. No GPL/AGPL.

The `relay/` and `android/relay/` lockfiles also contain LGPL-3.0-or-later
(sharp/libvips) and MPL-2.0 (lightningcss), but those are build/deployment
tools for the Cloudflare Worker, not code shipped in the Windows app.

## Speech models downloaded at the user's request

The Windows app downloads these from pinned Hugging Face revisions and checks
their SHA-256. No model file is bundled in the repository.

- **Parakeet TDT 0.6B v3 (int8 ONNX)** — original model © NVIDIA, licensed
  **CC BY 4.0**: <https://huggingface.co/nvidia/parakeet-tdt-0.6b-v3>,
  <https://creativecommons.org/licenses/by/4.0/>. The ONNX/int8 export is by
  [sherpa-onnx](https://huggingface.co/csukuangfj/sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8);
  NVIDIA does not endorse the converted package. Credit NVIDIA and link the
  license wherever these files are offered.
- **pyannote segmentation-3.0** — MIT, © 2022 CNRS; converted export by
  sherpa-onnx from <https://huggingface.co/pyannote/segmentation-3.0>.
- **CAM++ speaker embedding / 3D-Speaker** — Apache-2.0; ONNX export by
  sherpa-onnx. Include the Apache-2.0 notice.
- **sherpa-onnx runtime** — Apache-2.0.

## WhatsApp gateways

- **GOWA** (`github.com/aldinokemal/go-whatsapp-web-multidevice`) — MIT,
  © 2022 Aldino Kemal. The Windows app can download and run the binary, so keep
  this notice with the installer.
- **OpenWA** (`github.com/rmyndharis/OpenWA`) — MIT, © 2026 Yudhi Aryandha and
  OpenWA Contributors. Supported as an alternative, not downloaded here.

## Product documentation

`docs/*.html` carries `© 2026 Louis Raillé · Coucou's code is open source
(MIT)` in its footers. Those pages belong to the original project and must be
rewritten for a fork before publication.
