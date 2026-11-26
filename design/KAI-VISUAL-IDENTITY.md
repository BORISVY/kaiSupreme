# KAI — identidade visual (Fase 0)

**Estado:** implementado na Fase 2, com ícone e sons originais gerados na fase
de assets. Este documento regista a direção visual aprovada; o renderizador KAI
já é devolvido por `createCharacter()`.

## 1. Princípios

1. **Original.** O KAI não deriva do Mochi: silhueta, linhas, cores-base e
   movimentos próprios. Os nomes, o desenho, o ícone e os 29 WAV do projeto
   original são reservados por `LICENSE-ASSETS.md` e não podem ser reutilizados
   numa distribuição com o nome KAI.
2. **Compatível por contrato.** O novo desenho usa exatamente os 11 estados, os
   7 emotes, os 13 formatos de olho e os 5 badges que já existem. Nenhum sistema
   de emoções é recriado (`BotEmoteName`, `triggerEmote`, `EMOTE_EYE` continuam
   a ser a única fonte).
3. **Canvas 2D.** Sem sprites, Rive, Lottie, GIF, WebGL ou dependências novas.
   O desenho é gerado em código, como o resto do app, dentro do mesmo
   `requestAnimationFrame` da ilha.
4. **Legível em miniatura.** O personagem aparece em ~24–40 px na ilha, em
   minibots, na pill de ditção e no desktop. A forma tem de sobreviver a DPR 1
   e 2 sem detalhes de 1 px.
5. **Isolado.** A substituição acontece atrás de uma interface nova; cartões,
   pills, Definições, chat, integrações e `whats-new.json` não são tocados.

## 2. Conceito — « núcleo com anel »

KAI é um **núcleo esférico escuro com um anel de energia fino à volta**. O
núcleo contém os olhos (os mesmos `EyeShape` de sempre); o anel é o elemento de
identidade e carrega o movimento: gira, pulsa, inclina-se ou retrai conforme o
estado. Duas micro-aletas laterais substituem as mãos e dão o aceno, o encolher
e o "tapa" sem copiar a linguagem corporal do personagem anterior.

Diferenças face ao personagem atual:

| Elemento | Atual | KAI |
|---|---|---|
| Corpo | superelipse creme com gradiente | esfera escura com reflexo interior |
| Contorno | nenhum | anel orbital com segmentos vivos |
| "Mãos" | duas mãos desenhadas | duas micro-aletas geométricas |
| Acessórios | guarda-roupa com chapéus/óculos | o anel muda de padrão (mesmo `setOutfit`) |
| Movimento | bounce + squash + rolagem | rotação/pulsação do anel + inclinação do núcleo |

O diâmetro continua a ser `W * 0.3` (o corpo ocupa 60 % do canvas), para que
`VIEW_LAYOUTS`, `botPosition`, minibots e desktop não precisem de ajustes.

## 3. Contratos preservados (nenhuma recriação)

### Estados (`BotStateName` — `src/core/layout.ts:32-43`)

O comportamento do anel é uma camada visual nova; a cor e o glow continuam a
vir de `BOT_STATES` (`src/mochi/engine.ts:94-106`) e `botGlowColor`
(`src/core/layout.ts:183-214`).

| Estado | Anel | Núcleo |
|---|---|---|
| `idle` | rotação lenta, respiração | brilho suave |
| `working` | rotação constante | pulsação curta |
| `thinking` | pulsos irregulares | leve inclinação |
| `searching` | varredura luminosa | olhar em movimento |
| `approval` | anel expande e encolhe | salto curto |
| `question` | anel inclinado | piscada |
| `error` | jitter em X | segmento vermelho interrompido |
| `finished` | explosão de segmentos | rolagem curta |
| `ratelimit` | anel aquece + gota | suor (partícula existente) |
| `sleeping` | anel desvanecido | `zz` (partícula existente) |
| `dizzy` | rotação rápida | olho `spiral` |

### Emotes (`BotEmoteName` — `src/core/layout.ts:45`)

`love`, `surprised`, `proud`, `wink`, `yawn`, `happy`, `annoyed` — disparados
por `triggerEmote()` (`engine.ts:458-503`), com `EMOTE_EYE` (`:115-118`) e as
partículas já existentes (`heart`, `star`, `spark`, `sweat`, `z`). **Nenhum novo
tipo de emoção, nenhum campo de humor, nenhuma alteração ao Rust.**

### Outros contratos

- `EyeShape`: 13 formatos, desenhados dentro do núcleo.
- `BadgeKind`: `dots`, `bang`, `question`, `dot`, `arrow`.
- `setOutfit()` continua funcional: cada outfit passa a ser um padrão de anel;
  a view do guarda-roupa e os nomes das opções não mudam.
- `busy`, `onDizzy`, `lookX`/`lookY`, `isMini`, `morph`, DPR `≤ 2`: contratos de
  performance e interação mantidos. A ilha continua a parar o RAF quando
  escondida (0 % CPU).

## 4. Paleta

- Estado → cor: **inalterada** (`C` em `engine.ts:64-87`), para não alterar o
  significado de `working`, `error`, `finished`, etc.
- Núcleo: `#0E1626` → `#1B2A44` (gradiente radial), com reflexo `#7DD3FC` a
  20 % no topo.
- Olhos/traços: `#E8FBFF`.
- Anel: herda a cor do estado, com segmentos a 70–100 % de opacidade.

## 5. Som

Os nomes lógicos em `SOUND_NAMES` (`src/core/sound.ts:10-17`) e os handlers que
os disparam permanecem idênticos. Os 29 WAV reservados foram substituídos por
sons originais gerados por `windows/scripts/gen-sounds.mjs`, com os mesmos nomes
e handlers. Nenhum handler, volume ou comando Tauri mudou.

## 6. Fora de escopo desta etapa

- Dependências, Rive/Lottie/Spine, WebGL.
- Alterações a pills, cards, Definições, chat, integrações, WhatsApp/Telegram.
- Alterações a `BotStateName`, `BotEmoteName`, `EMOTE_EYE`, `STATE_SOUND`,
  `AppState`, ou a qualquer comando/evento Tauri.
- Alteração a `windows/src/whats-new/whats-new.json`.
- Geração do ícone e dos WAV finais — concluída na fase de assets, por código.

## 7. Estado das dependências

1. Aprovação desta silhueta/paleta — concluída; Fase 2 autorizada e aplicada.
2. 29 WAV originais com os nomes de `SOUND_NAMES` — gerados em `windows/sounds/`.
3. Ícone original de 32/128/256 px + `.ico` — gerado em `windows/src-tauri/icons/`.
4. A Fase 1 (interface `CharacterRenderer`) concluída e validada — concluída.

## 8. Cobertura total no Windows

As duas animações que tinham desenho próprio foram trazidas para a mesma
identidade, sem alterar a sua coreografia:

- `windows/src/upload/canvas.ts` — a cena de arrastar ficheiros desenha agora o
  anel, o núcleo escuro, a fenda e os olhos KAI. A geometria da boca continua a
  ser a de `upload/sequence.ts`, usada para recortar o ficheiro sugado.
- `windows/src/mochi/greeting.ts` — a animação de boas-vindas desenha agora KAI
  com as mesmas primitivas. `Pose`, tempos, halo, partículas, badge e
  `mochiBounds()` não mudaram.
- `windows/src/recap/share.ts` — o rodapé da imagem semanal diz agora apenas
  `KAI`; o helper local passou a chamar-se `drawKai()` (já usava `createCharacter()`).
- Metadados, traduções e plugins gerados: `src-tauri/Cargo.toml` descreve agora o
  KAI, os restantes textos alemães/coreanos em `src/i18n/extra.json` usam KAI, e
  os templates OpenCode/Amp/Hermes escrevem plugins com nome KAI. O marcador
  antigo continua a ser reconhecido para atualizar ficheiros já instalados.

Não há nenhum outro caminho de desenho do personagem no bundle Windows: ilha, desktop,
minibots, hub, pílula de ditado, recap, upload e boas-vindas passam todos pelo
mesmo anel e núcleo. O `BotEngine` original continua a simular estados, emotes,
olhos, partículas, som e `busy`; o KAI só troca os pixels.

Validação final desta auditoria: `npx tsc --noEmit` limpo, 604 testes frontend e
669 testes Rust aprovados. Depois da auditoria foi feito pack, instalação e
smoke test: `KAI 0.5.9 started` no log, 29/29 sons e avisos legais no executável.
