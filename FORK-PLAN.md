# Plan — turning this fork into your own project

Status: **phases 1–5 done for Windows**. The app and the character are called
**KAI**, with original renderer, icon and sounds. The Mac (`NotchBuddy/`) and
Android (`android/`) trees are separate later phases and still carry their own
reserved identities.

Since 2026-11-24 the user has given standing authorization to pack and install
after each change or improvement; no further confirmation is needed for that.
Verification (installer exit, binary metadata, notices, sounds and a smoke
start) is still done every time.

## The legal reality, in one paragraph

The MIT license in [LICENSE](LICENSE) allows you to modify, keep private, sell
and redistribute the **source code**, even under a proprietary license, as long
as the original copyright and permission notices travel with it — that is what
[NOTICE.md](NOTICE.md) now does. It does **not** cover the name "Coucou", the
name "Mochi", the character, the icon or the sounds: those are reserved by
[LICENSE-ASSETS.md](LICENSE-ASSETS.md). Private use and evaluation are fine as
they are. **Distribution requires your own name, icon, character and sounds.**
Third-party notices are in [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md).

## Phase 1 — attribution (done)

- [x] `NOTICE.md` — original MIT notices, reserved assets, and KAI additions.
- [x] `THIRD_PARTY_LICENSES.md` — dependencies, models, gateways, docs.
- [x] Both notices shipped inside the installer via `tauri.conf.json`.

## Phase 2 — identity (done)

- Product name and on-screen character: **KAI**.
- Copyright holder for the fork's additions: **João** (`© 2026 João` in
  `tauri.conf.json` and `NOTICE.md`); inherited code stays under its own MIT
  terms.
- License for the additions: **all rights reserved** (no new MIT grant).

## Phase 3 — Windows code identity (done)

- [x] Product name, window title, tray labels, hub brand, i18n: KAI.
- [x] Persona: "KAI, assistente pessoal de IA do João", introduced only on the
      first reply of each WhatsApp/Telegram conversation.
- [x] Wake phrase « OK KAI »; the old « OK Coucou » spellings stay as aliases
      so existing muscle memory keeps working.
- [x] Update checks were first **disabled** to avoid an upstream 0.6.0 overwriting
      the fork. They are now enabled against the fork-owned feed
      `BORISVY/kaiSupreme` (see the update section at the end): one visible check
      at launch, the header's Update button and Settings → Check now, never the
      upstream repository.
- [x] Removed the "free and open source" line, the coffee/Stripe button and the
      upstream release link from the What's new card.
- [x] Deliberately **kept** as technical contracts, not branding:
  - `%APPDATA%\Coucou` and `%LOCALAPPDATA%\Coucou` (chats, prefs, models, log);
  - Credential Manager service `fr.louisraille.coucou` (API keys, gateway
    credentials);
  - `fr.louisraille.NotchBuddy` and the phone-link protocol ids;
  - `coucou-hook.exe`, `CoucouPlugin`, `coucou-update-` temp prefix;
  - "Coucou for Android" (the separate Android app) and `hermes plugins enable
    coucou`.
  Renaming any of those without a one-off migration would lose data or break
  pairings. Do that only in a dedicated migration pass.

## Phase 4 — assets (done for Windows)

The visual restyle you asked for. Replace, do not just relabel:

- `windows/src-tauri/icons/` and the `.ico` in `tauri.conf.json`;
- `windows/dist/sounds/` (29 WAV files) and the sound names in the code;
- the character drawn in `src/mochi/`, `src/desktop/`, `src/island/` — replaced
  in Phase 2 by the original KAI renderer.

Phase 0 produced the proposed identity in
[`design/KAI-VISUAL-IDENTITY.md`](design/KAI-VISUAL-IDENTITY.md): an original
"core with an energy ring", built on the existing states, emotes, eye shapes,
badges and sound names. Phase 1 is done: `windows/src/mochi/character.ts`
defines `CharacterRenderer` and `createCharacter()`, and all seven character
constructors now go through it. Phase 2 is done too: `windows/src/mochi/kai/`
draws the new dark core, energy ring and fins behind that same factory. The
`BotEngine` simulation (states, emotes, eyes, badges, particles, sounds, `busy`)
is inherited, so no caller, state name or Tauri contract changed.

The Windows assets are now original too: `npm run icons` draws the KAI icon set
in code, and `npm run sounds` generates the 29 WAVs into `windows/sounds/`.
`vite.config.ts` no longer reads the reserved macOS files. The Coucou/Mochi
assets remain reserved by [LICENSE-ASSETS.md](LICENSE-ASSETS.md) in the Mac and
Android trees; they are no longer part of the KAI Windows bundle.

## Phase 5 — verification

- [x] `cargo test --lib -- --test-threads=1`: 669 passed.
- [x] `npm test`: 604 passed (KAI renderer, interaction, greeting, upload,
      performance, branding and asset tests).
- [x] `npx tsc --noEmit`: clean.
- [x] `npm run pack`, install, smoke test; notices present in the install dir.
- [x] `windows/src/whats-new/whats-new.json` untouched.

The Mac (`NotchBuddy/`) and Android (`android/`) trees still have their own
identities and reserved assets. Handle them as separate later phases.

## Audit of the six requested Windows phases (2026-11-23)

The plan above was written before the six-phase brief. Mapping that brief onto
the Windows tree found four real gaps in the character/brand replacement, all
fixed without touching behaviour:

- **Gap 1 — upload scene.** `src/upload/canvas.ts` still drew the reserved cream
  body and round eyes while a file was dropped. It now draws KAI's ring, dark
  core, slot and eyes. The whole `USC`/`UploadSeq` choreography, including the
  `mouthRect` geometry that clips the incoming document, is unchanged.
- **Gap 2 — launch greeting.** `src/mochi/greeting.ts` had its own body path,
  white fill, dark eyes and round hands. It now draws KAI through the shared
  primitives. `Pose`, timings, halo, particles, badge and `mochiBounds()` are
  unchanged, so the island still keeps the character fully inside the card.
- **Gap 3 — recap footer.** The weekly share image still said
  `KAI · fork of Coucou`; it now says `KAI`. The MIT notices already carry the
  attribution. `src/recap/share.ts` also renamed its local `drawMochi()` helper
  to `drawKai()`; the helper already used `createCharacter()`.
- **Gap 4 — leftover names in metadata, translations and generated plugins.**
  `src-tauri/Cargo.toml` described the app as `Coucou … Mochi …`; German and
  Korean overrides in `src/i18n/extra.json` still used the reserved names; and
  the OpenCode/Amp/Hermes plugin templates written into agent configs were
  branded Coucou. They now say KAI. The old `generated by Coucou` marker is
  still accepted when reading existing plugin files, so upgrades keep working;
  `coucou-hook.exe`, `%LOCALAPPDATA%\Coucou` and the Android link text are kept
  as technical/separate-phase names.

Phase-by-phase result for Windows:

- **0 — Preparação.** Component map, integration points and visual identity in
  [`design/KAI-VISUAL-IDENTITY.md`](design/KAI-VISUAL-IDENTITY.md).
- **1 — Novo personagem.** `createCharacter()` returns `KaiCharacter`; all seven
  callers plus the upload canvas and the greeting now render KAI.
- **2 — Expressões.** Ring motion per state, 13 existing eye shapes, badge and
  particle primitives in `src/mochi/kai/draw.ts`; no new emotion table.
- **3 — Interatividade.** Mouse gaze reaches KAI through the inherited
  `lookX`/`lookY` → `yaw`/`pitch`; slaps, greeting waves, emotes, permanent wink,
  state changes, mini wander and the gulp slot are covered by
  `tests/kai-interaction.test.mjs`.
- **4 — Integração emocional.** No new events: `BotStateName`, `BotEmoteName`,
  `EMOTE_EYE`, `STATE_SOUND`, `triggerEmote()`, `busy`, `onDizzy` and every
  existing island/desktop/pill/hub caller keep their contracts.
- **5 — Refinamento.** `tests/kai-performance.test.mjs` locks DPR ≤ 2 on every
  bitmap, `R = W * 0.3`, `VIEW_LAYOUTS`, all real draw sizes, the idle/0 % CPU
  condition and a bounded 300-frame budget. No layout, pointer, card, Settings
  or chat file was restyled.

New tests: `tests/upload-kai.test.mjs`, `tests/greeting-kai.test.mjs`,
`tests/kai-interaction.test.mjs`, `tests/kai-performance.test.mjs`.
`src/upload/sequence.ts` also had one TypeScript parameter property expanded to
an ordinary assignment so Node can load the module in tests; behaviour is
identical. After the audit the app was packed, installed and smoke-tested again:
`KAI 0.5.9 started` appears in `%LOCALAPPDATA%\Coucou\coucou.log`, and the
29/29 sound names and notices are present in the installed executable.

Spotify follow-up, same version: the card reads elapsed + total, and a new
compact strip (`src/views/spotify-mini.ts`, `.sp-mini`) sits in the small island
beside KAI with previous / play-pause / next, a volume slider and the same two
times. It only calls `Bridge.spotifyControl` with the card's actions, shows
itself only while music plays in compact mode, and stops its clock when hidden.
`VIEW_LAYOUTS`, the renderer, mini bots, desktop window and the shipped `.np-*`
card and pill stay untouched; the clock only yields its place while the strip
is on screen. `tests/spotify.test.mjs` covers it; `tsc --noEmit` is clean and
the frontend suite is 605/605. Packed, installed and smoke-tested again on
2026-11-23: `--- KAI 0.5.9 started ---` at 14:57:09, 29/29 sound names and both
notices present in the installed executable, a single `coucou.exe`, no old
sound path or bundle id.

System monitor, same version: a Windows-only `integration_system` pill opens a
numbers-only card (`src/views/system.ts`, `.sys-*`) with CPU, GPU, RAM and
temperatures, and a compact strip (`src/views/system-mini.ts`, `.sys-mini`) in
the small island. Spotify keeps priority over that band; the clock yields its
place while either strip is visible. `src-tauri/src/system.rs` answers one
`system_stats` command using only APIs already in the `windows` 0.61 crate
(`GetSystemTimes`, `GlobalMemoryStatusEx`, PDH for GPU, best-effort WMI/ACPI for
CPU temperature); GPU temperature and unavailable sensors read `n/d`. No new
crates, no Web API, no messages. `src/core/system.ts` holds one shared store:
a 1 s pull starts with the first visible surface and stops with the last, so no
OS work is left once every surface is hidden (the closed island counts while it
shows the monitor); the same 0…1 load only modulates the existing
energy ring's spin and brightness, never an emotion or state. `VIEW_LAYOUTS`,
minibots, desktop, the shipped cards, Settings fields, chat and
`whats-new.json` stay untouched. `tests/system.test.mjs`, the updated
`tests/pills.test.mjs` and the native unit tests cover it: `tsc --noEmit` clean,
frontend 613/613, Rust `cargo test --lib` 672 passed / 6 ignored. Packed and
installed on 2026-11-23 at 16:20:34 with the `/S` installer (exit 0): new
`coucou.exe`, `ProductName=KAI`, 29/29 sound names, both notices, one exe, no
old sound path or bundle id. `integration_system` was added to the declared
integrations in settings (dated backup kept). Smoke test at 16:21:46:
`--- KAI 0.5.9 started ---`, GOWA started, no new errors.

Monitor refinement after testing: the ring is time-based, and the 1 s `State.notify()`
used to wake exactly one isolated frame, so KAI looked frozen between reads.
`System.watching` is now an explicit reason to keep the island's rAF loop awake
while any monitor surface is visible. The card's numbers and cells were made a
little larger without changing `VIEW_LAYOUTS`. With the "mochi" closed island,
CPU/GPU/RAM appear on the folded bar beside KAI (moved to the left), using a
`System.watch("closed", …)` watcher and the existing `#island-closed` line; music
keeps priority, as in the compact strip. Per the user's choice, continuous
animation (and OS reads) now applies while the System pill is active — the old
0 %-CPU idle behaviour is kept for every other closed state. `tsc --noEmit` clean,
frontend 616/616. Packed and installed on 2026-11-24: `/S` exit 0, new
`coucou.exe` at 07:13:20, `ProductName=KAI`, 29/29 sound names, both notices,
one exe. Smoke at 07:15:42: `--- KAI 0.5.9 started ---`, GOWA started, no new
errors. (The pack left running on 2026-11-23 was cancelled by a server restart
and had to be repeated.)

A compact-strip follow-up fixed the clipped memory readout reported in the
second (agents') view: `.sys-mini` went from 168 to 176 px and its third (RAM)
cell from an equal share to 1.5fr. The old 39 px column clipped "8.0G/16G"
(~46.6 px at 9.5 px semibold Segoe UI) by ~8 px; the new one is ~56 px. The
strip still ends at x=228, before the agents' mini grid at x=233.5. The card,
closed readout, Spotify strip, clock, `VIEW_LAYOUTS` and all other views are
untouched. `tsc --noEmit` clean, 616/616. Packed and installed on 2026-11-24
together with the WhatsApp fix below.

The same clipping was reported in the third (expanded/chat) view: the System
card's 155 px of content overflowed the 108 px view, with "8.0G/16G" needing
68 px inside a 38 px cell. Only `.sys-*` rules changed: 8 px top padding, a
5 px grid gap, 6 px cell padding, 12/14 px label, 14/17 px values and a
`1fr 1fr 1.45fr` grid. A browser probe now measures 107 px of content inside
the 108 px card, with RAM at 63 px in a 79 px column and the temperature line
fully visible. `VIEW_LAYOUTS`, minibots, desktop, Spotify, the compact strip,
the closed readout and all existing cards are untouched. `tsc --noEmit` clean,
616/616, including a new geometry budget test. Packed and installed on
2026-11-24: `/S` exit 0, new `coucou.exe` at 08:27:50, `ProductName=KAI`,
29/29 sound names, both notices, one exe; the new CSS hash
`island-VCnVIvQM.css` carries `1.45fr`, `14px/17px` and `margin-top:5px`.
Smoke at 08:28:45: `--- KAI 0.5.9 started ---`, GOWA started, no new errors.

WhatsApp AUTO was found off in the live profile (`autoReply=false` since
23/11 15:36): with the switch off, `reply_loop` exits and processes neither text
nor voice. The Parakeet model and `readVoiceNotes` are both fine. A real bug
was fixed in `provider.rs::download_audio`: GOWA's `/message/:id/download`
answers with a JSON envelope (`results.file_path` / `file_url`), which used to
be handed straight to the Ogg decoder. KAI now extracts a path under the
gateway's `statics/media` tree (rejecting traversal and, for `file_url`, any
other host/port), fetches the bytes from the configured gateway only, and
refuses anything without the `OggS` magic. Two Rust tests cover the envelope
and the magic check. Rust: 674 passed, 6 ignored. Both fixes were packed and
installed on 2026-11-24: `/S` exit 0, new `coucou.exe` at 07:58:16,
`ProductName=KAI`, 29/29 sound names, both notices, one exe. Smoke at 07:59:51:
`--- KAI 0.5.9 started ---`, GOWA started, no new errors. AUTO is left for the
user to switch back on. Spotify is declared as an
active integration and uses the Windows media session, with no Web API login.
Queue, search and saved playlists stay out of scope without OAuth/Premium.

### Lote A das cinco funções — 2026-11-24

Top processos, tendências de 60 s e saúde do GOWA estão entregues. O novo
comando `system_processes` é pull-only: só corre com o cartão do sistema visível
e a vista de processos aberta; a ilha fechada e os minibots nunca o chamam. Os
baselines separados em `system.rs` impedem que `system_stats` e
`system_processes` consumam amostras um do outro. As sparklines são SVG data-URI
geradas a partir das 60 amostras já em memória, sem canvas, biblioteca ou texto,
e o botão `⋯` troca números ↔ top 3 sem mudar a altura do cartão. Todo o CSS
novo vive em `.sys-*`.

A saúde do GOWA é aditiva e fica só na sessão corrente: `GatewayHealth`
(`off|on|down{code,detail,at}`) chega ao cartão e à Settings; códigos traduzidos
pelas palavras já existentes do link, sem path, password nem texto de mensagem.
`NotLoggedIn` não conta falha, um answered limpa `failures`/`down`/health/backoff,
e os retries (5 s → 10 s → 20 s → 40 s → teto 60 s) não chamam `begin()`,
`stop()`, `settings_changed()` nem `test_connection()`: `generation`, backfill,
`reply_since`, fila de respostas, `introduced`, `auto_reply`, `no_reply` e
`ignored` ficam intactos. `integrations::PAUSED` continua a bloquear tráfego.
A feature `Win32_System_ProcessStatus` foi activada no crate `windows` 0.61 já
presente; nenhum crate novo.

`tsc --noEmit` limpo, 619/619 testes frontend e 680 passed / 6 ignored no Rust.
Packed em 2026-11-24 09:15:30, instalado com `/S` exit 0: `coucou.exe` às
09:15:16, `ProductName=KAI`, 29/29 nomes de som, ambos os avisos, um único
`coucou.exe`, `whats-new.json` intacto (75 431 bytes, 13/11 16:38:24). O CSS do
bundle é `island-DM0aCmOa.css` e contém `.sys-spark`, `.sys-proc-row`, `.sys-more`
e `1.45fr`. Smoke às 09:17:09: `--- KAI 0.5.9 started ---`, GOWA iniciado, sem
erros novos. A app de smoke foi fechada.

### Lote B das cinco funções — 2026-11-24

Memória local, resumo do dia e modo foco estão entregues. `kai-memory.json` fica
em `%APPDATA%\Coucou`, com no máximo 50 notas de uma linha (240 caracteres),
gravação atómica e filtro de passwords, códigos, dados de pagamento, chaves de
API e credenciais em URL. Um ficheiro corrompido começa vazio e uma edição
manual não consegue reintroduzir um segredo: o filtro corre também ao ler. Os
comandos `kai_memory_list/add/remove` só respondem às janelas `island` e
`settings`, e o painel `.kai-memory` vive apenas no chat, como irmão do `log`;
a lista é pedida quando o painel abre, nunca por polling.

O resumo do dia é só contagem — `unread`, `sessions`, `dictations`, `words` —
sem texto de mensagem, nome de ficheiro nem caminho. Abre por `Ctrl+D` apenas
com o teclado na ilha e na vista do chat; não é hotkey global, por isso não
clash com ABNT2. O overlay `.kai-digest` fecha com Escape, mudança de vista ou
da ilha, e a chamada a Rust acontece uma vez por abertura.

O modo foco é um chip `.wa-focus` ao lado do `AUTO`, apenas no cartão do
WhatsApp — a Settings não foi tocada. Ele cala badge, revelação, emote e som
das mensagens novas do WhatsApp, mas não chama `whatsapp_set_mode`: o `AUTO`
continua como o único interruptor de respostas. Um pedido de permissão de
agente chega por outro evento e mantém o seu badge. O estado sobrevive ao
reinício da ilha em `localStorage`.

`tsc --noEmit` limpo, 624/624 testes frontend e 684 passed / 6 ignored no Rust.
Packed em 2026-11-24 10:31 e instalado com `/S` exit 0: `coucou.exe` às
10:31:10, `ProductName=KAI`, 29/29 sons, ambos os avisos, um único
`coucou.exe`, `whats-new.json` intacto (75 431 bytes, 13/11 16:38:24, SHA256
`AEC45409E044E28987640B711DE8FCF3772E909B3F32A45549AA90A5CE4AD40B`). O CSS do
bundle é `island-1qggDb1S.css` e contém `.kai-memory`, `.kai-digest`,
`.wa-focus` e `.sys-spark`. Smoke às 10:33:20: `--- KAI 0.5.9 started ---`,
GOWA iniciado, sem erros novos. A app de smoke foi fechada.

### Lote C das cinco funções — 2026-11-24

Área de transferência no chat e paleta de comandos estão entregues. O botão
`.kai-clip-btn` na linha de modelos é o único momento em que a ilha lê a
área de transferência: um clique chama `kai_clipboard_text`, que só responde à
janela `island` e devolve texto aparado e limitado a 8 000 caracteres. O texto
fica em `State.clipboardText` (nunca em disco), substitui qualquer outro
contexto como um drop de ficheiro, viaja como `ChatContext::Text` na primeira
pergunta e é esquecido logo depois. Os cinco providers (`claude`,
`claude_code`, `cli_relay`, `local_chat` e `openai_compat`) passam a reconhecer
a nova variante; `checked_context` reaplica o limite mesmo que a página envie
um payload grande ou vazio. Nenhuma dependência nova: `arboard` já existia.

`Ctrl+/` abre a paleta `.kai-palette` só com o teclado na ilha — não é hotkey
global e não tem conflito ABNT2 (`Ctrl+Alt+C` continua proibido). A paleta tem
quatro acções: memória local, resumo do dia, foco do WhatsApp e processos
mais activos. Todas passam pelos caminhos já existentes (`openMemory()`,
`toggleDigest()`, `WhatsAppFocus.toggle()`, `showProcesses()`); os pedidos de
permissão de agentes, o `AUTO`, as definições, as pills, os cartões e o chat
salvo não foram alterados. A linha `Ctrl+/` aparece na lista de atalhos da
Settings e todas as novas palavras estão traduzidas nas 13 línguas.

`tsc --noEmit` limpo, 626/626 testes frontend e 686 passed / 6 ignored no Rust.
Packed em 2026-11-24 11:38:08 e instalado com `/S` exit 0: `coucou.exe` às
11:37:54, `ProductName=KAI` 0.5.9, 29/29 nomes de som, ambos os avisos, um
único `coucou.exe`, `whats-new.json` intacto (75 431 bytes, 13/11 16:38:24,
SHA256 `AEC45409E044E28987640B711DE8FCF3772E909B3F32A45549AA90A5CE4AD40B`). O
CSS do bundle é `island-in18Hq2B.css` e contém `.kai-palette`, `.kai-clip-btn`,
`.kai-digest`, `.kai-memory` e `.sys-spark`. Smoke às 11:40:22:
`--- KAI 0.5.9 started ---`, GOWA iniciado, sem erros novos. A app de smoke foi
fechada.

### Lote D das cinco funções — 2026-11-24

Cronómetro Pomodoro, horários quietos e detecção de reunião estão entregues.
`kai_focus.rs` guarda tudo em `%APPDATA%\Coucou\kai-focus.json`, com gravação
atómica e defaults seguros para ficheiro corrompido; os comandos
`kai_focus_state`, `kai_focus_update` e `kai_meeting_visible` só respondem às
janelas `island` e `settings` (o último apenas à ilha). A fase a corrido enquanto
a app esteve fechada é compensada na primeira leitura, sem timer em segundo
plano: `endsAt` absoluto enquanto corre, `remainingMs` quando pausado, no
máximo um passo por leitura. Minutos (1–120) e horas (`HH:MM`) inválidos caem nos
defaults.

A ilha lê o relógio local só quando aberta ou quando o utilizador interage.
`Focus.refresh(false)` na transição para `hidden` limpa a reunião sem chamar
Windows; `Focus.refresh(true)` nas transições visíveis pergunta apenas o
processo de primeiro plano e reconhece Teams, Zoom, Webex, Skype, Whereby,
Google Meet e Huddle por id/nome — nunca título, calendário, microfone, conta ou
browser. Não há polling oculto, dependência nova nem chamada de rede.

A quinta acção da paleta `Ctrl+/` (tecla `T`) abre o overlay `.kai-focus` com
iniciar/pausar, pular, reiniciar, durações de foco/pausa e os dois interruptores
(horários quietos e detecção de reunião). O único `setInterval` do Lote D vive
enquanto esse overlay está no ecrã e para em `closeFocus()`, chamado no botão de
fechar, Escape, mudança de vista, expandir/colapsar e saída do modo `expanded`.
Ilha fechada com monitor inactivo continua a 0 % CPU. Horários quietos e reunião
calam som, badge e revelação de eventos proactivos (hooks e integrações), mas
os pedidos de permissão de agentes continuam com `Sound.play("approval"/"question")`
e badge intactos. Todas as novas palavras estão traduzidas nas 13 línguas.

`tsc --noEmit` limpo, 635/635 testes frontend e 691 passed / 6 ignored no Rust.
Packed em 2026-11-24 12:26:48 e instalado com `/S` exit 0: `coucou.exe` às
12:26:34, `ProductName=KAI` 0.5.9, 29/29 nomes de som, ambos os avisos, um
único `coucou.exe`, `whats-new.json` intacto (75 431 bytes, 13/11 16:38:24,
SHA256 `AEC45409E044E28987640B711DE8FCF3772E909B3F32A45549AA90A5CE4AD40B`). O
CSS do bundle é `island-bg3FWHf6.css` e contém `.kai-focus.on`, `.kai-focus-time`
e `.kai-focus-toggles`, além das classes dos lotes anteriores. Smoke às
12:29:30: `--- KAI 0.5.9 started ---`, GOWA iniciado (pid 9272; o pid 3336 já
existia), sem erros novos. A app de smoke foi fechada.

### Lote E das cinco funções — 2026-11-24

Conversão de arquivos entregue como uma vista nova da ilha (`convert`), aberta
por um botão `.kai-convert-btn` no chat — sem nova pill. `VIEW_LAYOUTS.convert`
é `height: 236`, `botX: 62`, `botY: null`, `botDiameter: 46`, `agentMode: "none"`;
o assert de contagem passou de 23 para 24. A vista oferece seis operações:
PNG → JPEG, JPEG → PNG, PDF → texto, dividir PDF, texto → Markdown e
Markdown → texto. PDF → PNG/JPG, DOCX/Office e vídeo ficam fora de escopo.
`src-tauri/src/convert.rs` expõe `kai_convert_pick` e `kai_convert_run`, com
`ConvertResult`; `Bridge.kaiConvertPick`/`kaiConvertRun` ligam a vista. Os
diálogos são os nativos do Windows Explorer: `kai_convert_pick` usa o seletor
de arquivo e `platform::pick_folder` para a pasta de saída do PDF dividido.
Nenhuma dependência nova: a conversão de imagem usa GDI+ através da feature
`Win32_Graphics_GdiPlus` do crate `windows` 0.61.3 já existente. Os CLSIDs reais
dos encoders são `557CF401` (JPEG) e `557CF406` (PNG) — os GUIDs WIC davam
`FileNotFound` — e o bitmap usa `PixelFormat24bppRGB = 0x21808` com stride
alinhado a DWORD; PNG com alpha passa por um bitmap 24bpp temporário antes de
virar JPEG. `call<T>` devolve `T | null`, e uma falha de `kai_convert_run` mostra
`t("Conversion failed")` nas 13 línguas. « Choose a folder… » veio de
`strings.json`, sem duplicar em `extra.json`. Nada é escrito antes de clicar em
« Converter »: cancelar o diálogo de origem deixou « No file chosen » intacto.
Pills, cartões, desktop, Settings, personagem, chat salvo e `whats-new.json`
não foram alterados; todas as palavras novas estão traduzidas nas 13 línguas.

`tsc --noEmit` limpo, 643/643 testes frontend e 696 passed / 6 ignored no Rust
(3 avisos antigos de `bytes`, `Unsupported` e `job`, nenhum de `convert.rs`;
os testes de `convert.rs` passaram 5/5 em isolamento). Packed em
2026-11-24 15:02:33 e instalado com `/S` exit 0: `coucou.exe` às 15:02:18 com
32 161 280 bytes, `ProductName=KAI`, `FileVersion`/`ProductVersion` 0.5.9,
29/29 nomes de som, ambos os avisos, um único `coucou.exe`,
`whats-new.json` intacto (75 431 bytes, 13/11 16:38:24, SHA256
`AEC45409E044E28987640B711DE8FCF3772E909B3F32A45549AA90A5CE4AD40B`). O CSS do
bundle é `island-Bb-8PlOa.css` e contém `.kai-convert-btn`, `.convert-card`,
`.kai-focus` e `.sys-spark`; o JS é `island-CSLm1rGh.js` e contém
`kaiConvertPick`, `kaiConvertRun`, `png-to-jpg` e `split-pdf`.

Smoke da app instalada às 15:03:00: `--- KAI 0.5.9 started ---`, GOWA iniciado,
sem erros novos; a app foi fechada. Smoke funcional completo por UI Automation
na app instalada (arranque às 15:31:22, `--- KAI 0.5.9 started ---`, GOWA pid
16668): a vista de conversão abriu pelo botão do chat, a operação foi escolhida
pelo ComboBox nomeado « Converter arquivos » e os diálogos nativos foram
conduzidos até ao botão « Abrir »/« Salvar ». Cancelar o primeiro diálogo não
escreveu nem selecionou nada. As seis conversões terminaram com o estado « Salva
como … » na ilha e saídas verificadas em
`%LOCALAPPDATA%\Temp\opencode\kai-smoke\out\`: PNG → JPEG (631 bytes),
JPEG → PNG (119 bytes), PDF → texto (6 bytes, « Lyon »), dividir PDF (1 página,
`p1.pdf` com 550 bytes e « Lyon »), texto → Markdown (24 bytes,
« ## My notes ») e Markdown → texto (24 bytes, « Hello KAI »). O log não
registou erros novos e a app de smoke foi fechada.

### Aba Pomodoro — 2026-11-24

O Pomodoro passou a ter uma aba própria no cabeçalho da ilha, ao lado de
Visão geral / Perguntar / Histórico / Soltar / Claude Code: 6.º botão com
`ICONS.timer`, `title: tl("Pomodoro")` e `onclick: () => go("pomodoro")`.
`IslandViewName` ganhou `"pomodoro"` e `VIEW_LAYOUTS.pomodoro` é
`height: 232`, `botX: 62`, `botY: null`, `botDiameter: 46`, `agentMode: "none"`;
a contagem do teste de geometria passou de 24 para 25. A vista
`src/views/pomodoro.ts` usa o mesmo `Focus`/`Bridge` do overlay e da página de
Ajustes: relógio `mm:ss`, fase, estado, Começar/Pausar, Pular, Redefinir,
steppers de 1–120 minutos para foco e pausa e os interruptores de horários
quietos e detecção de reunião. Rust continua dono de `kai-focus.json`; o
countdown vem de `remainingMs()` com `endsAt` absoluto e é desenhado pelo
`tick()` da ilha — a aba não cria `setInterval`/`setTimeout` e só recarrega o
ficheiro quando a fase expira. Os estilos novos são escópicos `.pomodoro-*`,
com os botões reaproveitando `.kai-focus-*`; nada do desenho existente foi
alterado. A chave `Pomodoro` foi acrescentada a `extra.json` nas 13 línguas
(`whats-new.json` não foi tocado). `tests/fakedom.mjs` ganhou
`firstElementChild`, `lastElementChild` e `replaceWith`, necessários à vista e
sem regressão em `flow-history.test.mjs`.

Ao fazer o smoke na app instalada descobriu-se um bug antigo no bridge: o
comando Rust `kai_focus_update(window, update: FocusUpdate)` exige a chave
`update` no payload IPC (o macro `#[tauri::command]` procura o argumento pelo
nome do parâmetro Rust), mas `Bridge.kaiFocusUpdate` enviava os campos da
patch no nível de cima. O `call<T>` apanhava o erro e devolvia `null`, por isso
**nenhum** botão de foco — overlay e Ajustes incluídos — mudava o estado na
app real, apesar dos testes com bridge falso passarem. Corrigido em
`src/core/bridge.ts`: `invoke("kai_focus_update", { update })`, com o teste
`kai-focus.test.mjs` a verificar o payload e o código do bridge.

`tsc --noEmit` limpo; 651/651 testes frontend (incluindo os 8 novos de
`pomodoro-tab.test.mjs`) e 696 passed / 6 ignored no Rust, sem alteração
nativa. Packed em 2026-11-24 16:15 e instalado com `/S` exit 0:
`coucou.exe` às 16:15:46, 32 161 280 bytes, SHA256
`B378089639723C7406850F9021304CC0CF0B7C9F9E44C138AF7A8E5A25496506`,
`ProductName=KAI`, `FileVersion`/`ProductVersion` 0.5.9, um único
`coucou.exe`, 29/29 nomes de som, ambos os avisos (NOTICE: © 2026 João + 16
MIT; THIRD_PARTY_LICENSES: 10 MIT), `whats-new.json` intacto (75 431 bytes,
13/11 16:38:24, SHA256
`AEC45409E044E28987640B711DE8FCF3772E909B3F32A45549AA90A5CE4AD40B`). O
instalador `release/KAI-Windows-0.5.9-setup.exe` tem 9 984 843 bytes e SHA256
`4D9B5DC502F1682CABF1199421A8051E382723C5AC08023586F3AC935F6CB680`. O CSS do
bundle mantém-se `island-DQGOxHpZ.css` (60 085 bytes, SHA256
`870DCE580749239E636B6A2A1D302D5DCD09EDE1AF0AD14BC2DA7E9F79566E16`) e contém
`.pomodoro-card`, `.pomodoro-body`, `.kai-focus-btn`, `.convert-card` e
`.sys-spark`; o JS passou de `island-R1qIo28l.js` para
`island-DGd8S0yN.js` (298 221 bytes, SHA256
`9C5A9A5BFFABC2A02334258E6627C8ADBC60039C9BF66336584ADEBD63AF44C8`) e inclui
a aba `pomodoro`, `kaiConvertRun`, `split-pdf` e as palavras do foco.

Smoke funcional completo por UI Automation na app instalada: a aba abriu e
mostrou « Pomodoro », « Cronômetro de foco », « Começar », « Pular »,
« Redefinir », « Tempo de foco », « Hora da pausa », « Horários quietos » e
« Detecção de reuniões ». Começar passou o relógio de 25:00 → 24:58 e marcou
`running=true` em `kai-focus.json`, com o botão a mudar para « Pausar »;
Pausar reverteu; o stepper de foco foi 25 → 26 → 25; os interruptores passaram
False → True e gravaram `quietHours.enabled` e `meetingDetection`; Pular
colocou a fase em `break`; Redefinir repôs 300 000 ms nessa fase. Não houve
erros novos no log, a app foi fechada, o ficheiro de teste foi restaurado
(não existia antes) e não ficou nenhum processo `coucou` aberto.

### Abrir KAI mostra só a ilha — 2026-11-24

A pedido do João, «abrir KAI» deixou de abrir a janela grande dos Ajustes:
passou a mostrar apenas a janelinha da ilha. Novo `open_kai()` em
`src-tauri/src/lib.rs` emite o evento `tray`/`open` para a ilha, que `main.ts`
já tratava com `island.alert(State.defaultView())`. Esse helper é chamado pelo
item «Open KAI» do tray (`tray.rs`) e pela callback de segunda instância do
plugin `single_instance`. O bloco do `setup` que abria a janela grande por
causa de `open_at_launch` foi removido; `create_settings_window` continua a criar
a janela escondida no arranque. A janela grande continua acessível pelo botão
«Settings…» dentro da ilha e pelo item explícito «Settings…» do tray, ambos com
`show_hub`/`open_settings_window`.

A preferência `open_at_launch` foi retirada de `Prefs` (Rust), `FlowPrefs` (TS),
do default do hub, da página Flow, da pesquisa de Ajustes e das duas traduções
em `extra.json`. Um `settings.json` antigo com essa chave é ignorado pelo
`serde(default)`; os testes de serialização continuam a passar. O novo
`tests/open-kai.test.mjs` (4 testes) verifica o payload do evento, os dois
caminhos de abertura, a ausência de `show_hub` no arranque e a remoção da
preferência nos dois lados.

`tsc --noEmit` limpo; 655/655 testes frontend e 696 passed / 6 ignored no Rust.
Packed em 2026-11-24 16:53 e instalado com `/S` exit 0:
`KAI-Windows-0.5.9-setup.exe` com 9 982 427 bytes e SHA256
`570BE6A54BC22FA56021628EA3A1C55B95CE5DD62E9A67D46D9F9728111A1EDC`;
`coucou.exe` com 32 159 744 bytes, SHA256
`4E2C41065CC7994B6B4EA7FC144AF030C77C7311CEE4B91737E2CD0A9E986B97`,
`ProductName=KAI`, `FileVersion`/`ProductVersion` 0.5.9, um único `coucou.exe`,
29/29 WAVs em `dist/sounds`, ambos os avisos e `whats-new.json` intacto (75 431
bytes, 13/11 16:38:24, SHA256
`AEC45409E044E28987640B711DE8FCF3772E909B3F32A45549AA90A5CE4AD40B`). Bundles:
`island-MECmuOlX.js` (298 221 bytes, SHA256
`0C97AC7B037FC7868D5768DFDC2CFA0A747AF0828F947F4F69B2031E74C6E473`),
`i18n-BY4spRsZ.js` (1 233 258 bytes, SHA256
`840794E048CC45F80C0A47A4BFBE74B06A647AEA782BAC7EC49EE7FAF1849D99`),
`settings-DvRu-7yQ.js` (138 009 bytes, SHA256
`99728214DB5FDE83C73735B9453B51B469ACF772F2EA00C0E860004758BCD22E`),
`flow-B03vcAz7.js` (7 152 bytes, SHA256
`835E46949563374EBBDC9045E2FDB00426324F5D113F04C85B2B32B6F876ADF5`),
`shortcuts-Br39TxHV.js` (39 602 bytes, SHA256
`8CE3B42EE354DF5A33CE2F40821B20FA9046278C4C1AF0A9A92888FB70E68F75`); os CSS
`island-DQGOxHpZ.css` e `settings-C5HwRg1H.css` mantiveram-se.

Smoke na app instalada, enumerando as janelas Win32 do processo: no arranque a
ilha ficou visível e a janela grande (1116×759) ficou com `visible=False`;
numa segunda abertura a ilha continuou visível e a janela grande continuou
escondida; a ação «Settings» da ilha (`Ctrl+,`, a mesma do botão) abriu a janela
grande. A árvore de acessibilidade do WebView2 não expôs os botões nessa sessão,
por isso o botão não foi clicado por UI Automation; o código do botão e o do
item do tray foram verificados pelo teste estático. O log não registou erros
novos, a app foi fechada e não ficou nenhum processo `coucou` aberto.

### Lote F — Hoje, captura, memória, foco e paleta — 2026-11-25

O João escolheu as funções 1, 2, 3, 5 e 10. Todas são adições: nenhum
`VIEW_LAYOUTS` existente, pill, cartão, desktop, minibot, Settings, chat salvo
ou `whats-new.json` foi alterado.

- **1 — Visão «Hoje»**: nova aba `hoje` com `{ height: 300, botX: 62, botY:
  null, botDiameter: 46, agentMode: "none" }`. Lê chamadas do Calendly,
  lembretes, pedidos de permissão/pergunta, Pomodoro, resumo local, Spotify e
  menções do WhatsApp. « Menos distrações » usa `FlowBridge.setPrefs` e
  « Pausar o Spotify » usa `Bridge.spotifyControl("playPause")`; nenhuma
  permissão é respondida ou silenciada a partir daqui. O relógio é o `tick()`
  da vista, visível só enquanto a aba está no ecrã: sem `setInterval` novo.
- **2 — Captura rápida universal**: `Ctrl+Alt+J` (seguro em ABNT2; evita
  `Ctrl+Alt+C` → `₢` e não rouba `Ctrl+Alt+P` do agente de chat) abre a vista
  `capture` (`height: 260`). `note:`/`nota:`, `remind 10m:`/`lembre 10m:` e
  `chat:`/pergunta com `?` escolhem o destino; os botões de override são
  repostos ao digitar. `src/core/capture.ts` é puro e recebe `now` do chamador:
  o lembrete guarda `due` Unix-ms absoluto em `reminders.json`, validado em Rust
  para `now < due ≤ now + 24 h`, com filtro de segredos e texto ≤ 500.
- **3 — Memória editável**: nova aba `memory` (`height: 288`) com lista,
  adicionar, editar e esquecer. `Bridge.kaiMemoryEdit` usa os mesmos guardas de
  texto do `kai_memory_add` em Rust; o ficheiro continua `%APPDATA%\Coucou\kai-memory.json`,
  com no máximo 50 entradas de 240 caracteres e filtro também na leitura.
- **5 — Foco que coordena o ambiente**: `FocusState.sessions` em
  `kai_focus.rs` regista cada fase `work` concluída com `endedAt`/`minutes`
  (máx. 8 dias / 200 entradas); `src/core/focus.ts` soma a semana local a partir
  de segunda-feira. A visão «Hoje» mostra o total e liga os controlos de
  distrações e Spotify ao estado já existente. Horários quietos e detecção de
  reunião continuam sem microfone/API e continuam a não calar pedidos de agentes.
- **10 — Paleta enriquecida**: `Ctrl+/` passou a ter campo de filtro próprio
  (fora de `paletteBody`, que é limpo a cada desenho), matching sem diacríticos
  em `src/core/palette.ts`, setas/Enter/Escape e nove acções com as teclas
  `1/M/J/D/F/P/T/6/,`. `T` continua a abrir o overlay `.kai-focus`.

`VIEW_LAYOUTS` passou de 25 para 28; o cabeçalho passou a oito abas, ficando a
captura só no atalho e na paleta. O bridge `kai_focus_update` corrigido no lote
anterior continua a enviar `{ update }`. Os novos comandos
`kai_memory_edit`, `kai_reminders_list` e `kai_reminder_add` estão registados
em `lib.rs` e só respondem às janelas `island`/`settings`. Novas 21 chaves em
`extra.json`, completas nas 13 línguas; os estilos novos usam apenas `.kai-palette-*`,
`.hoje-*`, `.memory-*` e `.capture-*`.

`npx.cmd tsc --noEmit` limpo; `npm.cmd test` 660/660 (incluindo os 5 testes
novos de `tests/kai-tabs.test.mjs` e a verificação do atalho em
`shortcuts.test.mjs`); `cargo test --lib -- --test-threads=1` 698 passed /
6 ignored. `cargo fmt --check` continua a assinalar diferenças pré-existentes
em quase toda a árvore Rust — não foi feita reformatação em massa.

Packed em 2026-11-25 08:58 e instalado com `/S` exit 0:
`KAI-Windows-0.5.9-setup.exe` com 9 993 156 bytes e SHA256
`2AA6310D5C8FBD6FB1CF93B446FBB6E329F48A7545B5FECB12F34AA18A283A8C`;
`coucou.exe` com 32 181 760 bytes e SHA256
`CF212C3F316D1895D07CBF2E7FC7B37164DD9ADABF15815FA059F8220169EAD8`,
`ProductName=KAI`, `FileVersion`/`ProductVersion` 0.5.9, um único
`coucou.exe`. 29/29 WAVs presentes, ambos os avisos instalados com o mesmo
hash da fonte (`NOTICE.md` com `© 2026 João` + MIT, `THIRD_PARTY_LICENSES.md`),
`whats-new.json` intacto (75 431 bytes, SHA256
`AEC45409E044E28987640B711DE8FCF3772E909B3F32A45549AA90A5CE4AD40B`). Bundles:
`island-BCB0i1DO.css` (64 622 bytes, SHA256
`C6EB8364485B8E9B38761D5AE63FA1D39863567FB58EBE82E82842A6EDF22156`, com
`.hoje-card`, `.memory-card`, `.capture-card`, `.kai-palette-input`,
`.kai-palette-row.on` e `.kai-palette-empty`), `island-DTderB43.js` (311 941
bytes, SHA256 `20405E845ABED93D9E62DEB51D8A504B891E3E506974CA2C1C6D45F783A7421C`),
`i18n-Ba_oE0VP.js`, `settings-ChGLfoM4.js`, `shortcuts-Dd7LFwXt.js` e
`flow-Bzhbjgr-.js`.

Smoke na app instalada às 09:00:17: `--- KAI 0.5.9 started ---`, GOWA iniciado,
sem erros novos. Smoke funcional por UI Automation: a aba «Hoje» mostrou a data
local, chamadas, lembretes, aprovações, o relógio a contar e o total semanal; a
aba «Memória local» mostrou a nota já existente; `Ctrl+Alt+J` abriu a captura e
o envio gravou uma nota e um lembrete com `due` absoluto nos ficheiros de Rust.
Os dois ficheiros foram repostos ao estado original depois do teste, sem dados
de smoke deixados. A abertura da paleta por `Ctrl+/` não foi automatizada por
restrições de foreground do Windows; o matching, as teclas e as acções estão
cobertas pelos testes. A app foi fechada e não ficou nenhum processo `coucou`
aberto.

### Lote G — Atalhos editáveis, ajuda e tutorial de primeiro arranque — 2026-11-25

Nova aba `shortcuts` («Atalhos» em pt-BR), nono botão do cabeçalho e 29.º
`VIEW_LAYOUTS` (`height: 300`, `botX: 62`, `botY: null`, `botDiameter: 46`,
`agentMode: "none"`). A aba usa `recordPress()` de `core/shortcuts.ts`,
`Bridge.shortcutsSuspend()` e `Bridge.saveSettings()`: cada atalho global pode
ser alterado, desligado ou restaurado, e «Restaurar padrões» limpa todos. As
listas da ilha e da paleta são só de leitura. Novas acções globais: `openToday`
(`Ctrl+Alt+O`), `openMemory` (`Ctrl+Alt+R`) e `openShortcuts` (`Ctrl+Alt+V`);
`quickCapture` continua em `Ctrl+Alt+J`. Não foi usado `Ctrl+Alt+C` (ABNT2 →
`₢`) nem roubado `Ctrl+Alt+P` do agente de chat. `PALETTE_COMMANDS` em
`core/palette.ts` é a fonte única da paleta e da aba, com 11 entradas; `K`
abre os atalhos, `?`/`H` o tutorial e `T` continua a abrir `.kai-focus`.

Botão de ajuda no `.header-actions` e overlay próprio `.kai-tutorial`
(`z-index: 23`, acima de `.kai-focus` = 22). `TUTORIAL_STEPS` tem 13 passos
puros: ilha, abas/pills, Hoje, chat/histórico, soltar/lançar, memória,
Pomodoro, atalhos, captura rápida, paleta, foco, cabeçalho/Ajustes e conclusão.
Cada passo abre a ecrã que descreve; os overlays da paleta e do foco só abrem
nos passos próprios, sem `setInterval` nem polling. Next/Back/Skip/Escape
ficam dentro do tour; Finish e Skip guardam `tutorialDone: true` em
`settings.json` via Rust (`#[serde(default)]`, lista camelCase). O
`whats-new.json` não foi tocado; um pedido de aprovação pendente continua a
ter precedência sobre o tutorial.

Dois bugs encontrados no smoke e corrigidos: o cursor que saía da ilha
durante o «coucou» ignorava `fsm.pinned` e fechava o tour logo após a saudação;
o tour agora passa para o estado `home` e um fecho automático não marca o
tutorial como concluído. O botão Skip também passou a ser traduzido em cada
desenho, como Back/Next. Nenhuma dependência nova; `R = W * 0.3`, Canvas 2D,
`requestAnimationFrame` e DPR ≤ 2 inalterados; 0 % CPU com ilha fechada e
monitor inativo preservado.

`extra.json` ficou com 32 chaves novas, completas nas 13 línguas, sem chaves
duplicadas; novos estilos só com `.shortcuts-*` e `.kai-tutorial-*`.
`npx.cmd tsc --noEmit` limpo; `npm.cmd test` 670/670 (incluindo
`tests/tutorial.test.mjs`, `tests/shortcuts-tab.test.mjs` e o teste novo de
FSM com saudação fixada); `cargo test --lib -- --test-threads=1`
698 passed / 6 ignored. `cargo fmt --check` continua a assinalar diferenças
pré-existentes em quase toda a árvore Rust — não foi feita reformatação em
massa.

Packed em 2026-11-25 10:44 e instalado com `/S` exit 0:
`KAI-Windows-0.5.9-setup.exe` com 10 011 172 bytes e SHA256
`7824FAE1BCDFB6AB555E4B8011D5313A8F64264062EF5C12F0598B69FBDD5B29`;
`coucou.exe` com 32 230 912 bytes e SHA256
`28F2C3E6C5F7B3A62E74CF1B9F58F49DA7C9A71B11462FCCC1FED07265325EFD`,
`ProductName=KAI`, `FileVersion`/`ProductVersion` 0.5.9, `© 2026 João`, um
único `coucou.exe`. 29/29 WAVs com hash igual ao da fonte, ambos os avisos
instalados com hash igual ao da fonte, `whats-new.json` intacto (75 431 bytes,
SHA256 `AEC45409E044E28987640B711DE8FCF3772E909B3F32A45549AA90A5CE4AD40B`).
Bundles: `island-dnVYhXC0.css` (68 514 bytes, SHA256
`7638C2D5EB3A069F6794C50003EE15BA69265CC508E10A3809C6D574DA78B2A1`, com
`.shortcuts-card`, `.kai-tutorial.on` e `.kai-tutorial-hl`) e
`island-n4igv6-l.js` (322 812 bytes, SHA256
`D9B9AD1F02281BE1FA93398E27978CDC55113B161621280C83A01C1AF7BCA71C`, com
`tutorialDone`, `openShortcuts` e `This is your island`).

Smoke na app instalada por UI Automation: com `tutorialDone` ausente o tour
abriu sozinho e permaneceu visível; os 13 passos avançaram, o último ofereceu
«Concluir» e o Finish gravou `tutorialDone=true`; a aba «Atalhos» mostrou as
novas teclas `Ctrl+Alt+O/R/V` e as teclas fixas da ilha/paleta; o botão
«Tutorial» do cabeçalho repetiu o tour e o Skip fechou-o sem alterar o valor
guardado. O log não registou erros novos, as definições de teste foram
repostas (sem `tutorialDone`, WhatsApp e integrações intactos) e não ficou
nenhum processo `coucou` aberto. A rebind por teclado não foi automatizada por
restrições de foreground do Windows; o gravador, a suspensão dos hotkeys, a
persistência e os conflitos estão cobertos por testes unitários.

### Lote H — Cyber Aurora: neon, KAI Vivo, Orbit e constelação — 2026-11-25

Repaginada visual por cima do contrato existente, não uma segunda máquina de
estados. `core/theme.ts` define quatro presets (`cyber`, `sunset`, `matrix`,
`rainbow`) com whitelist e um único ponto de escrita no DOM: `data-theme` em
`<html>` escolhe os tokens CSS e `--neon-accent` leva o acento opcional do
utilizador (`#RRGGBB`, senão o acento do preset). Novos campos `theme` e
`themeAccent` em `Settings`/`DEFAULT_SETTINGS` e em `settings.rs`, com
`sanitize_theme`/`sanitize_accent` aplicadas também em `save_settings` via
`lib.rs`; valores desconhecidos caem em `cyber`/`""`. O Rust continua dono do
`settings.json`. As animações só correm em `#island.island-open #views .view.on`
e param com `prefers-reduced-motion`; o fecho da ilha retira a classe
`island-open`, pelo que nenhum repaint sobrevive à ilha fechada.

KAI Vivo (`core/kai-vivo.ts`) é puro: evento → reacção com emote/partículas e
um brilho de anel que decai até zero exacto. `engine.react()` soma o brilho ao
movimento existente do anel (junto com `System.load` no renderer);
`engine.clearVivo()` é chamada ao fechar, para uma reacção nunca manter o loop
acordado. As transições de estado já existentes (aprovação/pergunta,
conclusão, erro, trabalho/pensamento), os avisos e a mudança de faixa ligam a
reacção; pedidos de permissão recebem só luz e partículas, sem emote, para não
disfarçar a urgência. O gate `State.mode !== "hidden"` vale para todas as
origens; nenhum listener, polling, microfone ou API nova foi acrescentado.

Orbit View: 10.º botão no fim do cabeçalho, depois de Atalhos, com layout
próprio em `VIEW_LAYOUTS` (total 31). `core/orbit.ts` posiciona as sessões com
uma hash determinística do id estável, amplia as que pedem atenção e deixa o
`phase` ao chamador; `views/orbit.ts` desenha em Canvas 2D com DPR ≤ 2 e só
faz `tick()` com a vista activa e a ilha aberta. A memória local ganhou um
alternador «Lista»/«Constelação»: `core/constellation.ts` tira etiquetas de
hashtags, ligações, datas e palavras, liga entradas com etiquetas partilhadas
e desenha pontos estáveis noutro Canvas — tudo a partir do `kai-memory.json`
que o Rust já guarda, sem envio de dados.

A paleta manteve as 11 entradas antigas na mesma ordem e acrescentou `orbit`
(`O`) e `theme` (`C`) no fim. `rememberCommand()` guarda até seis comandos
escolhidos, apenas em memória, e a secção «Recent commands» só aparece com a
consulta vazia: são macros explícitas do utilizador, não uma reordenação da
lista fixa. O smoke na app instalada revelou que a consulta da paleta
sobrevivia ao fecho e escondia os macros ao reabrir; `togglePalette()` passou
a limpar o campo na abertura. `T` continua a abrir `.kai-focus` e `Ctrl+Alt+P`
continua do agente de chat. `extra.json` ganhou 15 chaves novas completas nas
13 línguas (660 no total), validadas em `tests/i18n.test.mjs`.

`npx.cmd tsc --noEmit` limpo; `npm.cmd test` 679/679 (incluindo os nove testes
novos de `tests/cyber-aurora.test.mjs`); `cargo test --lib -- --test-threads=1`
700 passed / 6 ignored. Sem dependências novas; `R = W * 0.3`, Canvas 2D e
`requestAnimationFrame` preservados. `whats-new.json`, avisos MIT/créditos,
sons, WhatsApp/Spotify e os 13 idiomas intactos.

Empacotado e instalado com `/S` exit 0 em 2026-11-25 (o primeiro pack revelou
no smoke o campo da paleta persistente, corrigido e repacoteado):
`KAI-Windows-0.5.9-setup.exe` com 10 028 161 bytes e SHA256
`A9F97FA9DE17D8F1C2F946249DF7205A2F3A14F9D9F5C9487B0A02C6A16CF12D`;
`coucou.exe` com 32 250 880 bytes e SHA256
`1E7A0F912AFB9B19F255D97E31653E558888CDA8FCF57F0F1F10D3BD166DE812`,
`ProductName=KAI`, 0.5.9, `© 2026 João`, um único `coucou.exe` (o
`coucou-hook.exe` é o relay de sempre). Bundles: `island-BLf0omSs.css`
(73 003 bytes, SHA256 `721CFBE2CEEFEB604A63FE2DA70931149E6D60A5F3F47B9BADB8FDE7E726C723`)
e `island-DFNj4NOb.js` (333 221 bytes, SHA256
`31D31A7F99E89F83048ACAA5E961643B0A639208B750B6CC183BF8AA39E445A7`), com os
marcadores `.orbit-card`, `.theme-studio`, `.memory-graph`, `.island-open`,
`themeAccent`, `Recent commands` e `clearVivo`. 29/29 WAVs e ambos os avisos
com hash igual ao da fonte; `whats-new.json` intacto (75 431 bytes, SHA256
`AEC45409E044E28987640B711DE8FCF3772E909B3F32A45549AA90A5CE4AD40B`).

Smoke por UI Automation na app instalada: o botão «Órbita» abriu a vista sem
alterar a geometria da ilha (720×320), o alternador «Constelação» da memória
local respondeu, a aba de atalhos mostrou as novas teclas `O`/`C`, e o log não
registou erros novos. O atalho `Ctrl+/` é apenas do webview e a janela da ilha
é criada com `focus: false`, pelo que o envio de teclas não o alcança — a
mesma limitação do smoke de rebind do Lote G; a reposição da consulta foi
corrigida no código e confirmada no bundle, e os macros recentes ficam
cobertos por testes unitários. As definições de teste
foram repostas byte a byte e não ficou nenhum processo `coucou` aberto.

### Lote I — Preços na Steam/Epic com avisos no painel — 2026-11-25

Nova aba `games` («Preços de jogos» em pt-BR), 11.º botão do cabeçalho depois de
Órbita e 32.º `VIEW_LAYOUTS`; `games` (tecla `G`) foi acrescentado depois de
`theme` na paleta, sem reordenar as entradas antigas. A vista tem pesquisa por
loja, campo para colar URL, lista com preço/moeda da loja, botão «Verificar
agora», intervalo visível (5–1440 min, 30 por omissão), país opcional e dois
interruptores distintos: verificações automáticas e avisos de preço no WhatsApp,
ambos desligados por omissão. Não há contas, chaves de API, microfone, polling
oculto nem pedidos a qualquer outro host.

`game_prices.rs` é o único dono da rede, do `game-prices.json` e dos quatro
campos em `settings.json` (`gamePricesEnabled`, `gamePricesInterval`,
`gamePricesWhatsapp`, `gamePricesCountry`). Só aceita `store.steampowered.com` e
`store.epicgames.com` em HTTPS, ids/slugs validados e URL derivada em Rust;
a moeda e o preço vêm sempre da resposta da loja. O timer é uma única tarefa
adormecida que só existe com o interruptor ligado, é gerada por geração e
respeita Pause; «Verificar agora» é um clique explícito. Os avisos só disparam
em descidas reais de preço, com `checkedAt` Unix-ms absoluto, e o banner do
overview nunca empurra uma aprovação pendente nem toca em `AUTO`: o único
caminho para o WhatsApp é `send_price_note`, que exige o interruptor de preços,
o toggle separado, WhatsApp ligado, pill activa, notificações activas e Pause
desligado. O CSS novo só vive em `#island.island-open #views .view.on` e na
overview activa, sem animações novas. `extra.json` ganhou 18 chaves completas
nas 13 línguas; `whats-new.json` não foi tocado.

Quatro bugs encontrados durante a verificação e corrigidos antes da entrega
final: o toggle automático chamava `tokio::spawn` fora do runtime e fazia a app
sair com panic — passou a `tauri::async_runtime::spawn`; o estado devolvido por
«Adicionar por link» tinha `url: ""` até ao próximo refresh — a URL passou a ser
derivada antes da resposta; o fallback de slug da Epic podia usar o objeto JSON
inteiro — passou por `clean_slug`, tal como a parte `offerId` usada quando não
há slug; e o filtro `name` da Steam não existe, pelo que o nome vinha vazio —
passou a `price_overview,basic`.

`npx.cmd tsc --noEmit` limpo; `npm.cmd test` 684/684 (incluindo os cinco testes
novos de `tests/game-prices.test.mjs`); `cargo test --lib -- --test-threads=1`
707 passed / 6 ignored. Sem dependências novas; `R = W * 0.3`, Canvas 2D e
`requestAnimationFrame` preservados.

Empacotado e instalado com `/S` exit 0 em 2026-11-25:
`KAI-Windows-0.5.9-setup.exe` com 10 067 513 bytes e SHA256
`B8DF34A6070C5657670A7779D3B8AAF874A990F4D5A489D7495B7F9609F39784`;
`coucou.exe` com 32 368 640 bytes e SHA256
`2D8975E9E9E86A69C8BD2833CF2972FE0EC226992DD68AF507A01CFF0B32C6AC`,
`ProductName=KAI`, `FileVersion`/`ProductVersion` 0.5.9, `© 2026 João`, um
único `coucou.exe`. Bundles: `island-CnEfXzk0.css` (77 900 bytes, SHA256
`FEC044C441689C9D20D2227FACE2214E9E1A8EC440FD31741EEFA3DE3E322EA3`) e
`island-BLAsM3By.js` (341 754 bytes, SHA256
`0CC395131AEFBFD7A9318A774992755013CA84ADABB749373783BC045431C1B1`), com os
marcadores `.games-card`, `.games-toggle`, `.price-watch-alert`,
`gamePricesWhatsapp`, `game-price-alert`, `hushed` e `pendingApproval`. 29/29
WAVs e ambos os avisos com hash igual ao da fonte; `whats-new.json` intacto
(75 431 bytes, SHA256
`AEC45409E044E28987640B711DE8FCF3772E909B3F32A45549AA90A5CE4AD40B`).

Smoke por UI Automation na app instalada: a aba «Preços de jogos» abriu sem
alterar a geometria da ilha (720×320); os dois toggles foram ligados e o Rust
guardou `gamePricesEnabled=true` e `gamePricesWhatsapp=true`; «Verificar agora»
funcionou com a lista vazia; colar o link da Steam e clicar «Adicionar por link»
gravou `Hades`, derivou `https://store.steampowered.com/app/1145360/` e manteve
a moeda devolvida pela loja. O log não registou erros novos, a app foi fechada,
o `settings.json` foi reposto byte a byte, o ficheiro de teste foi removido e
não ficou nenhum processo `coucou` aberto.

### Correções da integração Steam/Epic — 2026-11-26

Quatro falhas relatadas após o Lote I, todas na fronteira com as lojas:

1. `storesearch` da Steam respondia `items: []` sem `cc`, por isso a pesquisa
   por nome não encontrava nada. O `cc` passou a ser sempre enviado, incluindo
   quando o campo do país está vazio, e `appdetails` passou a pedir
   `filters=price_overview,basic` (o filtro `name` não existe e deixava o título
   vazio).
2. `catalogOffer` da Epic recebia `country` como argumento do objeto e a
   GraphQL respondia 400, fazendo o botão «Adicionar» parecer não fazer nada.
   `$country` passou a existir apenas em `price(country: $country)`.
3. O link da Epic usava `Catalog.mappingByPageSlug`, campo que não existe;
   passou a `StorePageMapping.mapping(pageSlug:, sandboxId:)`. O `mappings` é
   um objeto na loja atual: o id sai de `mappings.offerId` e o namespace de
   `sandboxId`/`mappings.offer.namespace`, com validação em `clean_epic_id`.
4. O país vazio caía em `US` apenas na Epic, daí o preço em dólar. O fallback
   comum, visível e gravado por defeito passou a ser `BR` (`query_country`),
   usado em pesquisa, detalhes, oferta e verificação. A moeda mostrada continua
   a vir sempre da resposta da loja: `BR` devolve `BRL 73.99` e `US` devolve
   `USD 24.99` para o mesmo jogo. O `views/games.ts` também deixou de remover o
   resultado ou limpar o link quando Rust devolve `null`: mostra o erro e
   conserva o que o utilizador escreveu.

Sondas ao vivo com as queries exatas do Rust confirmaram os quatro caminhos;
não foi acrescentada nenhuma dependência. `npx.cmd tsc --noEmit` limpo,
`npm.cmd test` 689/689 (10 testes de preços) e `cargo test --lib
-- --test-threads=1` 711 passed / 6 ignored.

Empacotado e instalado com `/S` exit 0 em 2026-11-26:
`KAI-Windows-0.5.9-setup.exe` com 10 064 252 bytes e SHA256
`C7E25823E989309F51F9507526B173C2D76C26E9C767EC77996648C042B256F8`;
`coucou.exe` instalado com 32 370 176 bytes e SHA256
`3258C087D99073133CEC18B19461592CD5056EC692827E6B0E884758AF852B12`,
`ProductName=KAI`, `FileVersion`/`ProductVersion` 0.5.9 e `© 2026 João`. O CSS
manteve-se `island-CnEfXzk0.css` (77 900 bytes, SHA256
`FEC044C441689C9D20D2227FACE2214E9E1A8EC440FD31741EEFA3DE3E322EA3`); o JS
passou a `island-BwGJlOVp.js` (341 882 bytes, SHA256
`74BBE19D35F3951471CA9ED4BA4DA52A3ACAA0B0F4AD50E05EFC7156E38ED120`). 29/29
WAVs e ambos os avisos com hash igual ao da fonte; `whats-new.json` intacto
(75 431 bytes, SHA256
`AEC45409E044E28987640B711DE8FCF3772E909B3F32A45549AA90A5CE4AD40B`).

Smoke por UI Automation na app instalada, com o país gravado vazio e a mostrar
`BR`: pesquisa Steam por «Hades II» devolveu `BRL 62.29` e adicionou
`1145350`; o link de `Hades` adicionou `1145360`; a pesquisa Epic por «Hades»
devolveu `BRL 73.99` e adicionou
`min:2ae6edb2223c4f8c97e9839b5b6497bb`; o link de `hades-ii` resolveu
`36a21c249987423a93f8442cc40a0e33:adbc94588a184ce3a6122a19aae940ae`, também
em BRL. «Verificar agora» funcionou depois dos quatro acréscimos, o log não
registou erros, a ilha manteve 720×320 e os dois interruptores continuaram
visíveis e separados. O `settings.json` e o `game-prices.json` do utilizador
foram repostos byte a byte dos backups feitos antes da instalação e não ficou
nenhum processo `coucou` aberto.

## Atualizações ligadas ao GitHub (concluído em 2026-11-26)

- `UPDATES_ENABLED = true` em `windows/src-tauri/src/update.rs` e feed trocado de
  `Louis-CFM/coucou` para **`BORISVY/kaiSupreme`**. O endpoint
  `https://api.github.com/repos/BORISVY/kaiSupreme/releases?per_page=30` respondeu
  `200` com `[]` (repo recém-criado). `RELEASES_PAGE` e todos os links de
  release/asset passaram a ser validados como pertencentes a esse repo; um
  `html_url` ou asset de outro repo é ignorado.
- A checagem automática passou a ser **uma única vez ao abrir**, cerca de 2 s
  depois do arranque (`FIRST_TICK`, sem `TICK`). O botão fixo `update-check` no
  final de `.header-actions` abre o card ou dispara `updateCheck`; «Check now»
  em Settings continua disponível. Não há timer de fundo, polling oculto nem
  envio de dados: o pedido é anónimo e os 13 idiomas continuam completos.
- O consentimento de instalações novas passou a `Some(true)` com interruptor
  visível em Settings → General → Updates; `false` desliga apenas a checagem
  automática, «Check now» continua manual. «Later» silencia uma versão por 24 h;
  uma versão mais nova aparece logo.
- O resumo do card prefere a entrada local traduzida de `whats-new.json`
  (`updateSummary`) e usa o `headline` do release do GitHub como fallback.
  `windows/src/whats-new/whats-new.json` **não foi alterado**: 75 431 bytes,
  SHA256 `AEC45409E044E28987640B711DE8FCF3772E909B3F32A45549AA90A5CE4AD40B`.
- Instalação mantida com SHA-256 obrigatório do asset e NSIS `/P /UPDATE /R` (ou
  `msiexec /passive`), sem uninstaller antigo. Foi encontrado e corrigido um
  bug real: o KAI instala em `%LOCALAPPDATA%\KAI` e `Program Files\KAI`, mas o
  detetor de tipo só reconhecia `\Coucou`; agora aceita ambos, pelo que
  «Update now» continua a funcionar. Os dados permanecem em `%APPDATA%\Coucou`.
- `.github/workflows/windows.yml` publica `KAI-Windows-X.Y.Z-setup.exe` e
  `KAI-Windows-X.Y.Z.msi` por tag `windows-vX.Y.Z`, com notas `## What's new`
  tiradas do primeiro item local, e atualiza `windows-latest`. `README.md` e
  `FORK-PLAN.md` alinhados. Nenhuma dependência nova.
- Publicado em 2026-11-26 em **https://github.com/BORISVY/kaiSupreme** (público,
  branch `main`, commit `bf14c26`, 1 422 ficheiros / 37 988 890 bytes). O `git` e o
  GitHub CLI foram instalados na máquina e a autenticação foi feita por dispositivo
  no navegador. Builds (`node_modules/`, `target/`, `dist/`, `release/`) e segredos
  locais ficaram fora do commit. O push disparou as GitHub Actions; ainda não
  existe release/tag.
- Validação final: `npx.cmd tsc --noEmit` exit 0; `npm.cmd test` 690/690;
  `cargo test --lib -- --test-threads=1` 712 passed / 0 failed / 6 ignored.
  `npm.cmd run pack` exit 0 com apenas 3 avisos pré-existentes; `/S` exit 0.
  `KAI-Windows-0.5.9-setup.exe` com 10 073 705 bytes e SHA256
  `0C9A38C109D23815B08EC71649B3A08AF7C167FBCC360247C95310CF6F6099C8`;
  `KAI-Windows-0.5.9.msi` com 13 946 880 bytes e SHA256
  `CFD093F28E3860F3D11871681E0802464B0CADBF5A7B368F11CCF7D5F1CB76F5`;
  `coucou.exe` instalado com 32 389 632 bytes e SHA256
  `C2702C1190C56F314148FF9CBEC9180D7E796F63E1525ADE3ED413C5D86F017A`,
  `ProductName=KAI`, versão 0.5.9, `© 2026 João`. CSS
  `island-JVe9-xBd.css` (78 153 bytes, SHA256
  `40BE43E65545CAC71C9AD0B37E4FFCB9226B7E002FD9C1E110D7CA73E5274975`) e JS
  `island-DAEi8mwy.js` (342 508 bytes, SHA256
  `EDA157DD0000DDB0A42C5D1FF20AB3C398E958533C02A895D818F226AE5CC59A`);
  29/29 WAVs e ambos os avisos com hash igual ao da fonte.
- Smoke por UI Automation na app instalada: o botão `update-check` apareceu no
  header («Atualizações»), a checagem ao abrir atualizou `lastCheck` de
  `1795430882` para `1795699043`, o clique abriu o card («Você tem a 0.5.9») e
  o log teve 3 linhas novas e **0 erros**. `settings.json`, `game-prices.json` e
  `update.json` foram repostos byte a byte dos backups e não ficou nenhum
  processo `coucou` aberto.

## README do fork (2026-11-26)

- O `README.md` raiz upstream foi **excluído** (`git rm`) e substituído por um
  documento KAI em português: identidade 0.5.9, galeria com 7 capturas reais de
  `windows/screenshots/`, ícone `windows/src-tauri/icons/icon.png`, inventário de
  funcionalidades (agentes, chat/memória, foco, integrações, jogos, arquivos,
  temas, atalhos), updater do fork, instalação, privacidade, melhorias e créditos.
  Todos os links/caminhos relativos foram validados; nenhuma referência a
  `Louis-CFM/coucou` ficou no README (Coucou/Mochi só aparecem nos créditos legais).
- **Regra permanente** adicionada a `CLAUDE.md` e `CONTRIBUTING.md`, e também ao
  próprio README: toda melhoria (feature, correção, tela, tradução, ajuste visual,
  workflow ou dependência) atualiza o README no mesmo commit; mudanças visuais
  adicionam/atualizam captura em `windows/screenshots/`; decisões e validação vão
  para este `FORK-PLAN.md`. Um commit que muda o app sem mudar o README não deve
  ser publicado.

## Dez temas visuais com botão na ilha (2026-11-26)

- **Pedido:** escolher o tema clicando num botão na tela principal e mudar as
  cores da ilha; pelo menos 10 temas diferentes.
- **Decisão:** manter o Cyber Aurora como camada visual única — os presets só
  trocam tokens CSS (`--neon-2`, `--neon-3`, `--neon-line`, `--neon-glow`,
  `--neon-bg`) e o acento `--neon-accent` já aplicado por `core/theme.ts`. Nenhuma
  dependência, timer, rede ou animação nova; `prefers-reduced-motion` continua
  valendo e a ilha fechada continua a 0% de CPU.
- **IDs (ordem do seletor):** `cyber`, `sunset`, `matrix`, `rainbow`, `ocean`,
  `forest`, `ember`, `violet`, `frost`, `gold`. Os quatro primeiros são os
  antigos; os seis novos usam paletas oceânica, verde, vermelha, violeta, gelo e
  dourada. Valores desconhecidos continuam caindo em `cyber` nos dois lados
  (`THEME_IDS`/`sanitizeTheme` no TS e `sanitize_theme` em Rust).
- **Acesso:** botão `.theme-check` com ícone de paleta acrescentado ao fim de
  `.header-actions`, antes do ✕; nenhum índice de aba, de Ctrl+numérico ou de
  comando da palette mudou. Ele abre a view `theme`, que passou de 4 para 10
  cartões. A altura dessa view passou de 260 para 320 px (o máximo do painel) para
  acomodar as cinco linhas; a geometria das views já existentes não foi tocada.
- **Traduções:** 7 chaves novas (`Change theme`, `Ocean blue`, `Forest green`,
  `Ember red`, `Violet dream`, `Frost white`, `Midnight gold`) em `extra.json`,
  completas nos 13 idiomas não ingleses. `whats-new.json` e a ordem de
  `PALETTE_COMMANDS` permanecem intactos.
- **README:** galeria ganhou `windows/screenshots/themes.png`; a seção *Tema e
  personalidade* lista os 10 nomes e o botão; *Melhorias deste fork* ganhou o
  item 5. Regra de atualização do README segue valendo para esta mudança.
- **Validação:** `npx.cmd tsc --noEmit` exit 0; `npm.cmd test` 690/690;
  `cargo test --lib -- --test-threads=1` 712 passed / 0 failed / 6 ignored.
  Testes atualizados verificam os 10 IDs, os 10 cartões, o clique em `ocean` e o
  botão do cabeçalho abrindo a view `theme`. `npm.cmd run pack` terminou com exit 0
  (NSIS + MSI) e o instalador `/S` com exit 0.
- **Smoke visual:** pela UI Automation do Windows, a ilha aberta mostrou os 11
  tabs e o botão «Alterar tema»; o clique abriu o seletor com **10 cartões**, o
  clique em «Azul oceano» aplicou `#071426` como fundo e a captura real foi salva
  em `windows/screenshots/themes.png` (720×320, pixels conferidos). O
  `settings.json` foi reposto byte a byte do backup (SHA-256 igual) e nenhum
  processo `coucou` ficou aberto.

## Release Windows 0.5.10 — teste do updater (2026-11-26)

- **Pedido:** inserir mais uma melhoria, subir a versão e ver como a atualização
  funciona.
- **Escolha:** `0.5.9 → 0.5.10`, não `0.6.0`: o `whats-new.json` e o `CHANGELOG`
  já trazem um `0.6.0` do upstream com notícias que não são deste fork. A
  melhoria escolhida foi mínima e verificável: o botão de paleta passou a nomear
  o tema ativo no tooltip e no `aria-label` (`Change theme · Ocean blue`), sem
  nova string de tradução, dependência, timer, permissão ou chamada de rede.
- **Arquivos de versão:** `windows/src-tauri/tauri.conf.json`, `windows/Cargo.toml`,
  `windows/package.json`, lockfiles (`package-lock.json`, `Cargo.lock`),
  `windows/README.md` (instrução de publicação) e `linux/arch/PKGBUILD`. O
  `current_version()` do updater vem de `CARGO_PKG_VERSION`, então os dois lados
  (Rust e bundle) passam a concordar.
- **Notas:** nova seção `Windows and Linux 0.5.10` no `CHANGELOG.md`; nova entrada
  `0.5.10` no `windows/src/whats-new/whats-new.json` com ícone `paint` e 1 item
  nas 14 línguas. Ordem verificada: `0.6.0`, `0.5.10`, `0.5.9`…
- **README:** badge e prosa de versão atualizados; criada a seção **Versões** com
  linha `| [0.5.10] | ... |` (o `release.sh` do Mac exige essa linha); item 5 das
  melhorias agora cita o tooltip. Regra de atualização do README mantida.
- **Validação até aqui:** `python scripts/test-whats-new.py windows` aprovou 1
  item em 14 línguas para 0.5.10; `npx.cmd tsc --noEmit` exit 0; `npm.cmd test`
  690/690; `cargo test --workspace --locked -- --test-threads=1` 712 + 35 tests,
  0 falhas e 6 ignorados. O teste do header agora confirma o nome do tema ativo
  e a troca para `ocean` após `sync()`.
- **Plano de publicação:** commit, tag `windows-v0.5.10` e push. O workflow
  `.github/workflows/windows.yml` deve publicar
  `KAI-Windows-0.5.10-setup.exe` e `KAI-Windows-0.5.10.msi` com `## What's new`
  vindo da entrada local. Uma cópia do instalador 0.5.9 foi guardada em
  `C:\Users\joaop\AppData\Local\Temp\opencode\KAI-Windows-0.5.9-baseline-setup.exe`
  (SHA-256 `EF758D02048DC8860B1255289DF844071D32CA485BD368E2768FFDC0F93174A6`)
  para servir de base no smoke do updater.
- **Pacotes locais:** `npm.cmd run pack` exit 0, com
  `KAI-Windows-0.5.10-setup.exe` (10 075 996 bytes, SHA-256
  `6DB004DBC84D544DE4087881CF4BB09ED0645AA9964C5ABCEC2FE5718A41B923`) e
  `KAI-Windows-0.5.10.msi` (13 946 880 bytes, SHA-256
  `0F3386D3519656DC8D05E1ED3B58F8864ABFB8DE03D6EF4D13DE8AD8900DEEEA`). O
  binário reporta `ProductVersion = 0.5.10`.
- **Publicação:** commit `ed738d6` e tag `windows-v0.5.10` em `main`. O workflow
  `windows.yml` (run `45847681305`) terminou com a release pública
  https://github.com/BORISVY/kaiSupreme/releases/tag/windows-v0.5.10 — sem draft
  e sem prerelease — com `KAI-Windows-0.5.10-setup.exe` (10 086 063 bytes,
  `sha256:276172151c135de8410d031729577fa62af7d73539836170fee989ae5c910091`) e
  `KAI-Windows-0.5.10.msi` (13 967 360 bytes,
  `sha256:bf48a514e5f4874593efa5e27374a4a8a2ada2eb0c8a69748b3560cdb6a05292`).
  O `## What's new` saiu da entrada pt-BR do `whats-new.json` (“Alterar tema”).
- **Smoke do updater (UI Automation):** reinstalei a base 0.5.9 pelo instalador
  guardado (`/S`, exit 0) e abri o app. A checagem ao abrir escreveu no log
  `update: 0.5.10 is out (running 0.5.9)`; o botão do cabeçalho passou a exibir
  `Saiu o KAI 0.5.10`. Como o anúncio automático é um evento único e pode ser
  recusado se a ilha abrir expandida noutra aba, o teste clicou no botão de
  atualizações para abrir o cartão — caminho “show”, sempre permitido. O cartão
  mostrou `Saiu o KAI 0.5.10` e `Atualizar agora`; o clique encerrou o processo
  0.5.9, o instalador rodou com `/P /UPDATE /R` e relançou o app já em 0.5.10.
  O log registra `update: running the Setup installer for 0.5.10, quitting` e
  `--- KAI 0.5.10 started ---`. O tooltip do botão de tema veio como
  `Alterar tema · Aurora cibernética`, confirmando a melhoria no build
  atualizado. Captura real em `C:\Users\joaop\AppData\Local\Temp\opencode\kai-updater-after.png`.
  O script restaurou `settings.json`, `update.json` e a lista de jogos do backup
  (o `update.json` final continua com `snoozedVersion: 0.6.0` e o `theme` com
  `cyber`) e não deixou processo `coucou` aberto. A primeira tentativa do script
  falhou por um bug do próprio teste (listar elementos de uma janela nula quando
  o cartão não abria sozinho), não do app; corrigido o clique no botão, o smoke
  terminou `UPDATER SMOKE OK`, exit 0.

## Busca web opt-in para chat OpenAI-compatível (2026-11-27)

- **Pedido:** o Nemotron usado no chat via NVIDIA NIM (`customUrl =
  https://integrate.api.nvidia.com`, modelo `nvidia/nemotron-3.5-super-vl-120b-a12b`)
  respondia que não tinha internet. O usuário escolheu **Busca com confirmação**:
  busca real, opt-in visível e um cartão antes de cada consulta.
- **Diagnóstico:** não era bloqueio de rede. `openai_agent.rs` chamava
  `chat::system_prompt(false)` e não oferecia ferramenta de busca; a frase
  “You have no web access” vinha do prompt. O Claude já tem
  `web_search_20260209`; OpenAI/Google/OpenRouter e servidores OpenAI-compatíveis
  não tinham nada equivalente.
- **Decisão:** nova ferramenta `web_search` apenas para o agente OpenAI-compatível
  (`openai_agent.rs`), liberada por `settings.webSearchEnabled`, **desligada por
  padrão**. Com o interruptor off, nem a ferramenta nem a frase de “web access”
  vão ao modelo, e nenhum host de busca é contatado. Claude, OpenAI, Google e
  OpenRouter seguem com o comportamento anterior; nenhuma chave é enviada ao
  serviço de busca.
- **Rede:** hosts fixos, sem chave e sem nova dependência (o `reqwest` existente).
  DuckDuckGo Instant Answer primeiro; quando não há resposta — por exemplo em
  cotações — Bing RSS como fallback. Testes com o User-Agent do app retornaram
  HTTP 200 nos dois hosts. Consulta limitada a 200 caracteres, 5 resultados,
  400 caracteres por linha e 4 000 caracteres no total; body limitado a 1 MiB e
  timeout de 20 s. O cartão nomeia DuckDuckGo/Bing antes da consulta.
- **Confirmação:** `web_search::run()` chama `voice::confirm_action()` antes de
  qualquer GET e usa o mesmo cartão **Permitir/Negar** dos agentes. Negar devolve
  um erro ao modelo sem abrir conexão; permissões nunca são silenciadas por
  foco, reunião ou WhatsApp. Não há timer, polling nem chamada em segundo plano.
- **Prompt:** `chat::system_prompt(true)` passa a instruir o uso de
  `web_search` para fatos atuais, cotações e notícias, e avisa que cada chamada
  pede aprovação. `system_prompt(false)` continua dizendo que não há web.
- **Interface:** `Ajustes → Chat → Busca na web no chat` (novo `webSearchSection`
  em `settings/main.ts`), com `Settings.webSearchEnabled` no TS e
  `Settings.web_search_enabled` no Rust. Quatro chaves novas em `extra.json`
  (`Web search in chat`, o texto do interruptor, `Allow web search?` e o texto com
  `{query}`), traduzidas nos 13 idiomas além do inglês. `whats-new.json` e a
  ordem de `PALETTE_COMMANDS` não foram tocados.
- **README:** galeria ganhou `windows/screenshots/web-search.png` (1116×759,
  SHA-256 `DB6298C374F88373214768D989B35963DC6738FB34C4BB7FC6D1CDF4CD9F3C9D`);
  *Conversa, memória e o seu dia* e *Privacidade e desempenho* descrevem o
  opt-in; *Melhorias deste fork* ganhou o item 6. Nenhuma versão foi anunciada:
  o badge continua 0.5.10.
- **Validação:** `python scripts/test-whats-new.py windows` aprovou 0.5.10 em 14
  idiomas; `npx.cmd tsc --noEmit` exit 0; `npm.cmd test` 690/690;
  `cargo test --workspace --locked -- --test-threads=1` 717 + 35, 0 falhas e 6
  ignorados. Testes cobrem o parse das respostas do DuckDuckGo/Bing, o limite da
  consulta, o tool `web_search` ausente/presente conforme o switch, o prompt com
  e sem web e o campo novo indo e voltando de `settings.json` com default false.
  O teste de i18n cobre as quatro chaves novas nos 14 códigos.
- **Pacote local:** `npm.cmd run pack` exit 0, com
  `KAI-Windows-0.5.10-setup.exe` (10 082 585 bytes, SHA-256
  `D5F0BDF7956AD080B70FE54ADC2AC8E420372008E5721C993DEF581A989519EF`) e
  `KAI-Windows-0.5.10.msi` (13 959 168 bytes, SHA-256
  `F68956C0D76CF2127472A166AB7D432078E43BB8114F56DA1C6EF20366724A6D`),
  `ProductVersion = 0.5.10`. São builds locais de validação: os assets já
  publicados na release 0.5.10 não foram substituídos.
- **Smoke (UI Automation):** instalador local `/S` exit 0, log
  `--- KAI 0.5.10 started ---`, `Ajustes → Chat` abriu com o título
  `Busca na web no chat` e a explicação completa; `webSearchEnabled` ficou
  ausente/false, 0 linhas de erro no log e a captura real foi salva em
  `windows/screenshots/web-search.png`. O script
  `C:\Users\joaop\AppData\Local\Temp\opencode\kai-web-search-smoke.ps1` terminou
  `WEB SEARCH SETTINGS SMOKE OK`, exit 0, restaurou `settings.json` byte a byte
  (SHA-256 `DF8950304FECACB7B3FD11C76B337EEFA00EE2267DA5CBFCC75B597B0296C942`)
  e não deixou processo `coucou` aberto.
- **Publicação:** nenhuma tag, release ou atualização de instalador público foi
  criada para esta melhoria. Publicar exige confirmação explícita; até lá a
  mudança fica apenas no código/README locais.

## Busca web sem cartão por consulta (2026-11-27)

- **Pedido:** com a busca ligada, o usuário relatou que o KAI ficou pedindo
  permissão para cada coisa que ia fazer e pediu para remover as permissões.
  Questionado sobre o alcance, escolheu **Só a busca web**: os cartões de
  Claude Code/Codex, comandos, arquivos e respostas sugeridas continuam como
  estavam. Nenhuma outra permissão foi removida.
- **Decisão:** `settings.webSearchEnabled` passa a ser a autorização única. Ligar
  o interruptor entrega a ferramenta `web_search` ao modelo, que pode chamá-la
  quantas vezes precisar sem novo `agent-ask`. Desligado, continua sem ferramenta
  e sem nenhuma requisição aos hosts de busca. A opção não virou “sempre ligada”:
  o default continua `false`.
- **Código:** `web_search::run()` perdeu o parâmetro `AppHandle` e a chamada a
  `voice::confirm_action`; `openai_agent.rs` agora chama `web_search::run(query)`.
  A descrição da ferramenta e o prompt de `chat::system_prompt(true)` dizem que
  o usuário já habilitou a busca e que o modelo não deve pedir permissão. Hosts,
  limites de consulta/resultado/body e timeout não mudaram.
- **Textos:** a dica do interruptor foi reescrita para deixar claro que ligar é
  a autorização e que não há pergunta por busca — nos 13 idiomas além do inglês.
  As duas chaves do cartão (`Allow web search?` e
  `Search the web for {query}? DuckDuckGo (or Bing) will receive the query.`)
  saíram de `extra.json` porque não são mais usadas. `whats-new.json` e a ordem
  de `PALETTE_COMMANDS` continuam intactos; o teste de i18n segue cobrindo 14
  códigos.
- **README:** os bullets de conversa e privacidade e o item 6 das melhorias
  agora descrevem a autorização única, sem cartão por consulta. A captura da
  galeria foi refeita com o texto novo: `windows/screenshots/web-search.png`
  (1116×759, SHA-256
  `3CC6869D7893310A805C21A871B93B2B1DD40F3CE11E4252FAC518854A31B907`).
- **Validação:** `python scripts/test-whats-new.py windows` aprovou 0.5.10 em 14
  idiomas; `npx.cmd tsc --noEmit` exit 0; `npm.cmd test` 690/690;
  `cargo test --workspace --locked -- --test-threads=1` 717 + 35, 0 falhas e 6
  ignorados; `git diff --check` limpo. Nenhum teste novo foi necessário: os
  existentes de gating, prompt e parse continuam válidos e a checagem de i18n
  não encontra chaves órfãs.
- **Pacote local:** `npm.cmd run pack` exit 0, com
  `KAI-Windows-0.5.10-setup.exe` (10 083 630 bytes, SHA-256
  `4EB39C1C6F54A7657057977610BC1A74DCECEBAE6ED5CAC918DA24D3CBFBC48B`) e
  `KAI-Windows-0.5.10.msi` (13 959 168 bytes, SHA-256
  `8B326B90C8C31002786742834BA5D8E0F7A2B0C42C64773C947A47FD947BC0E3`),
  `ProductVersion = 0.5.10`. São builds locais; a release pública 0.5.10 não
  foi alterada.
- **Smoke (UI Automation):** instalador local `/S` exit 0, log
  `--- KAI 0.5.10 started ---`, `Ajustes → Chat` mostrou a dica nova sem cartão
  por busca, e `webSearchEnabled = true` do usuário foi preservado através da
  reinstalação. 0 linhas de erro no log; o mesmo script terminou
  `WEB SEARCH SETTINGS SMOKE OK`, exit 0, restaurou `settings.json` byte a byte
  (SHA-256 `F6033D6F5863B8E454D99AC39A89EC40F0893B78FF90E71C28CE991A9CE1D207`)
  e não deixou processo `coucou` aberto.
- **Publicação:** sem tag ou release. O commit desta mudança segue o mesmo fluxo
  do anterior: push em `main` depois da validação, sem novo instalador público.

## Modo tela cheia / view de área de trabalho (2026-11-27)

- **Pedido:** o usuário pediu “uma grande melhoria”: um botão que expandisse a
  ilha para uma interface mais moderna e expandida, e que um novo clique voltasse
  à bolha no topo da tela.
- **Decisões (perguntadas antes de implementar):** nova **view `desktop`**, um
  dashboard em grade com as telas de sempre agrupadas, em vez de esticar os
  cartões existentes; modo **apenas nesta sessão**, sem gravar em `settings.json`;
  botão **só no cabeçalho expandido** (o mesmo botão serve para entrar e sair).
- **Janela:** novo comando Tauri `set_fullscreen`, com `Bridge.setFullscreen`.
  Rust usa `Monitor.work_area` para cobrir a área útil do display escolhido sem
  tapar a barra de tarefas, mantém `always_on_top` e reaplica a geometria em
  `reposition`, troca de monitor e `screen-changed`. `set_collapsed` ignora um
  recolhimento enquanto o modo está ligado. `PollGate.fullscreen` é um
  `AtomicBool` de sessão, nunca persistido.
- **Interface:** `layout.ts` ganha a view `desktop` e mede a ilha pelo próprio
  viewport quando o modo está ligado; KAI fica no tile de destaque. A nova view
  em `views/desktop.ts` mostra sessões, chat, contadores e atalhos para as views
  existentes; cada atalho chama `leaveFullscreenTo(view)`, que primeiro recolhe a
  janela e depois abre o cartão normal. Nenhuma view já publicada foi
  redesenhada: todo o CSS novo é escopado a `#island.fullscreen` / `.view.desktop`.
- **Segurança do fluxo:** um alerta, uma aba, `Escape` ou `collapse()` durante o
  desktop sai do modo antes de mostrar o cartão; permissões pendentes continuam
  sendo decididas apenas por clique. O loop de animação continua naturalmente
  enquanto a janela está aberta, e a sonda do cursor volta a valer ao recolher.
- **Textos:** 14 chaves novas em `extra.json`, traduzidas nos 13 idiomas além do
  inglês (`Full screen`, `Back to bubble`, `Ask KAI anything…` etc.). `Open` e
  `Send` já vinham do catálogo do Mac e não foram duplicados. Nenhuma chave
  antiga foi removida. O teste `kai-performance` passou a esperar 33 views
  (as 32 publicadas mais `desktop`), sem mudar a geometria de nenhuma antiga.
- **README:** galeria com a captura real `windows/screenshots/fullscreen.png` e
  item 7 das melhorias.
- **Validação:** `npx tsc --noEmit` limpo; **690/690** testes JS; **717** testes
  Rust no workspace (0 falhas, 6 ignorados) e **35** de integração;
  `python scripts/test-whats-new.py windows` OK; `npm run pack` exit 0 com
  instalador NSIS/MSI; `git diff --check` limpo. O smoke pela UI (instalação
  local do NSIS, atalho `Ctrl+Alt+O`, clique no botão `Tela cheia`) confirmou a
  janela em **1440×860** na área útil, o botão de retorno, o recolhimento para a
  bolha em **520×170**, `settings.json` byte a byte inalterado
  (SHA-256 `F6033D6F5863B8E454D99AC39A89EC40F0893B78FF90E71C28CE991A9CE1D207`)
  e zero linhas de erro no log. Captura: `windows/screenshots/fullscreen.png`.
- **Publicação:** o push do commit `3dd1d9b` em `main` foi autorizado e feito.
  A tag/release `windows-v0.5.11` é a etapa seguinte, sem nova mudança de
  comportamento.

## Release Windows 0.5.11 — desktop e busca web (2026-11-30)

- **Pedido:** publicar no GitHub as melhorias já validadas do modo tela cheia
  e da busca web opt-in, para quem baixar o instalador recebê-las.
- **Escolha:** `0.5.10 → 0.5.11`. O `0.6.0` do upstream permanece como uma
  versão futura não publicada deste fork: o CHANGELOG e o *What's new* dele
  descrevem mudanças que não são do KAI. A release é Windows/Linux
  (`windows-v0.5.11`); o fluxo `v*` do Mac não é tocado, porque as mudanças são
  apenas do Tauri.
- **Arquivos de versão:** `windows/src-tauri/tauri.conf.json`,
  `windows/Cargo.toml`, `windows/package.json`, `windows/package-lock.json`,
  `windows/Cargo.lock`, `linux/arch/PKGBUILD` e a instrução de publicação em
  `windows/README.md`. O updater lê `CARGO_PKG_VERSION`, então Rust e bundle
  voltam a concordar.
- **Notas:** nova seção `Windows and Linux 0.5.11` no `CHANGELOG.md`, nova
  entrada `0.5.11` no `windows/src/whats-new/whats-new.json` (ícone
  `sparkles`, 1 item nas 14 línguas), badge/versão/tabela atualizados no
  `README.md` e decisões registradas aqui.
- **Validação:** `npx tsc --noEmit` limpo; **690/690** testes JS; **717** testes
  Rust no workspace (0 falhas, 6 ignorados) e **35** de integração;
  `python scripts/test-whats-new.py` aprovou Mac `0.6.0` e Windows `0.5.11`;
  `git diff --check` limpo. O smoke de UI da tela cheia já havia confirmado
  1440×860, retorno à bolha 520×170, `settings.json` inalterado e zero erros
  no log. `npm run pack` terminou exit 0 e gerou
  `windows/release/KAI-Windows-0.5.11-setup.exe` (10 087 146 bytes, SHA-256
  `0FA187348D29EC8A96FBCC254ED0E24F7F67E2D18B35DED5E5728F87602CC236`) e
  `windows/release/KAI-Windows-0.5.11.msi` (13 967 360 bytes, SHA-256
  `86C68AED704DE5E648619F4BBB3D51AF08FC6EEFF82AE9D3E03D87A5D596ADF8`); o
  instalador reporta `ProductVersion = 0.5.11`. Os avisos do compilador são os
  já conhecidos (`bytes`, `RunError::Unsupported`, `Task::Agent`) e o bundle de
  i18n passa do limite de aviso do Vite, como nas versões anteriores.
- **Publicação:** commit `8d760e7` em `main`, tag anotada `windows-v0.5.11` e
  push feitos; o workflow `Windows` (run `46398077001`, 11m33s) terminou com
  sucesso: checou tag/versões, gerou NSIS + MSI, publicou a release
  https://github.com/BORISVY/kaiSupreme/releases/tag/windows-v0.5.11 (not draft,
  not prerelease) e atualizou `windows-latest` com os mesmos binários. As notas
  usaram o primeiro item do *What's new* em pt-BR: **Desktop em tela cheia e
  busca na web**. Os assets publicados são
  `KAI-Windows-0.5.11-setup.exe` (10 102 727 bytes, SHA-256
  `58367778CA5149A8F06BA22B4543BCE72941E5CC8BA95FEFF9672447F3E6413D`) e
  `KAI-Windows-0.5.11.msi` (13 983 744 bytes, SHA-256
  `EF37C8C4A6D565099373414F4994CB6A90ECA4008F56E876C737815A1CDC6DD4`). Eles
  diferem dos hashes locais acima porque cada build unsigned do WiX/NSIS
  carrega carimbos de tempo diferentes; o updater valida exatamente o digest que
  o GitHub publica. Nenhuma release `v*` do Mac foi criada.
