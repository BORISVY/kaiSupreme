# Notices and attribution

This project is a private fork of [Coucou](https://github.com/Louis-CFM/coucou).
The changes made in this fork belong to its owner and are **not** released under
the MIT License by this file. The parts inherited from Coucou keep their original
licenses, reproduced below, and the notices must travel with any copy or
substantial portion of the software.

See [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md) for dependencies, models
and gateways, and [FORK-PLAN.md](FORK-PLAN.md) for what still has to change
before this fork can be published under its own identity.

The fork is called **KAI**; the character is KAI too. The additions made in
this fork are © 2026 João, all rights reserved, and are **not** MIT-licensed by
this notice. The inherited code below keeps its original MIT terms. The visible
name changed; the on-disk folders (`%APPDATA%\Coucou`, `%LOCALAPPDATA%\Coucou`),
the Windows Credential Manager service `fr.louisraille.coucou` and the phone-link
protocol id were deliberately left unchanged so existing chats, settings and
credentials keep working.

## 1. Original Coucou source — MIT

The source code inherited from Coucou is:

> MIT License
>
> Copyright (c) 2026 Louis Raillé
>
> Permission is hereby granted, free of charge, to any person obtaining a copy
> of this software and associated documentation files (the "Software"), to deal
> in the Software without restriction, including without limitation the rights
> to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
> copies of the Software, and to permit persons to whom the Software is
> furnished to do so, subject to the following conditions:
>
> The above copyright notice and this permission notice shall be included in all
> copies or substantial portions of the Software.
>
> THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
> IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
> FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
> AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
> LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
> OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
> SOFTWARE.

The original text is also in [LICENSE](LICENSE).

## 2. Android port and phone link — MIT

The Android port in `android/` and the phone-link code in
`windows/src-tauri/src/phone_link/` are:

> MIT License
>
> Copyright (c) 2026 Rhytam Biswas
>
> Permission is hereby granted, free of charge, to any person obtaining a copy
> of this software and associated documentation files (the "Software"), to deal
> in the Software without restriction, including without limitation the rights
> to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
> copies of the Software, and to permit persons to whom the Software is
> furnished to do so, subject to the following conditions:
>
> The above copyright notice and this permission notice shall be included in all
> copies or substantial portions of the Software.
>
> THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
> IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
> FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
> AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
> LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
> OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
> SOFTWARE.

The original text, including its reservation of the Coucou name and assets, is
in [`android/LICENSE`](android/LICENSE).

## 3. Names, character and artwork are NOT covered by the MIT License

[LICENSE-ASSETS.md](LICENSE-ASSETS.md) reserves, for Louis Raillé:

- the names **Coucou** and **Mochi**;
- the Mochi character, its design, expressions and animations;
- the app and menu-bar icons;
- the sounds;
- the images, GIFs and videos in `docs/media/` and `design/`, and their copies
  in `android/` and `windows/`.

The MIT License above does **not** grant the right to publish or distribute an
app under those names or with those assets. Before this fork is distributed, it
must use its own name, icon, character and sounds. Until then it is for private
use and evaluation only. This is a separate requirement from keeping the code
notices: doing one does not replace the other.

## 4. KAI's own assets

KAI's character, icon and 29 sounds are original to this fork and are © 2026
João. They are generated in code by `windows/scripts/gen-icons.mjs` and
`windows/scripts/gen-sounds.mjs`; the WAV source folder is `windows/sounds/`.
They replace the reserved Coucou/Mochi assets in the Windows bundle. The
inherited MIT code notices above still apply to the code itself.
