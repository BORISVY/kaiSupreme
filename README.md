<div align="center">

<img src="windows/src-tauri/icons/icon.png" width="128" alt="Ícone do KAI">

# KAI

**Seus agentes de IA, suas integrações e o seu dia — no topo da tela.**

![KAI 0.5.11](https://img.shields.io/badge/KAI-0.5.11-0A84FF?style=for-the-badge)
![Windows 10/11](https://img.shields.io/badge/Windows-10%2F11-0078D4?logo=windows&logoColor=white&style=for-the-badge)
![Tauri 2](https://img.shields.io/badge/Tauri-2-FFC131?logo=tauri&logoColor=black&style=for-the-badge)
![Rust](https://img.shields.io/badge/Rust-backend-000?logo=rust&style=for-the-badge)
![Código MIT](https://img.shields.io/badge/c%C3%B3digo-MIT-green&style=for-the-badge)

</div>

O KAI é um companheiro de trabalho que mora na ilha do topo da tela. Ele acompanha
suas sessões de agentes de código, mostra o que precisa da sua atenção, deixa você
responder, aprovar, conversar e soltar arquivos sem sair do que está fazendo — e
ainda cuida de música, foco, memória local, preços de jogos e atualizações.

O personagem, o ícone e os 29 sons do Windows são originais deste fork. **Versão
atual do Windows/Linux: 0.5.11.** O código é MIT; os nomes e personagens originais
de Coucou/Mochi permanecem reservados (veja [Licença e créditos](#licença-e-créditos)).

---

## A ilha em ação

<p align="center">
  <img src="windows/screenshots/greeting.png" width="640" alt="KAI cumprimentando quando o app abre">
</p>

A ilha tem três estados: **fechada** (uma barra fina no topo), **compacta** (com
KAI e os pills das integrações ativas) e **aberta** (painel com 11 abas). Passe o
mouse para revelar, clique para abrir e use **✕** para recolher — uma permissão
pendente nunca é perdida ao recolher. O botão de paleta no cabeçalho abre os
**10 temas** em um clique. O botão de expandir no cabeçalho abre o **modo tela
cheia**: uma área de trabalho em grade, com sessões, chat, atalhos e KAI em
destaque. O mesmo botão (ou **✕**) volta à bolha no topo; o modo dura só a
sessão e nunca é gravado em `settings.json`.

<table>
  <tr>
    <td align="center"><b>Compacta</b><br><img src="windows/screenshots/compact.png" width="292" alt="Ilha compacta com os pills"></td>
    <td align="center"><b>Visão geral</b><br><img src="windows/screenshots/overview.png" width="640" alt="Visão geral com a integração em foco"></td>
  </tr>
  <tr>
    <td align="center"><b>Aprovação</b><br><img src="windows/screenshots/approval.png" width="640" alt="Cartão de permissão com Negar e Permitir"></td>
    <td align="center"><b>Conversa</b><br><img src="windows/screenshots/chat.png" width="640" alt="Chat com o agente dentro da ilha"></td>
  </tr>
  <tr>
    <td align="center"><b>Soltar arquivo</b><br><img src="windows/screenshots/drop.png" width="640" alt="KAI vira uma caixa para receber arquivos"></td>
    <td align="center"><b>Ajustes</b><br><img src="windows/screenshots/settings.png" width="480" alt="Janela de ajustes do KAI"></td>
  </tr>
  <tr>
    <td colspan="2" align="center"><b>10 temas visuais</b><br><img src="windows/screenshots/themes.png" width="640" alt="Seletor de temas do KAI com dez opções"></td>
  </tr>
  <tr>
    <td colspan="2" align="center"><b>Busca web no chat</b><br><img src="windows/screenshots/web-search.png" width="640" alt="Ajustes do KAI com a opção Busca na web no chat desligada"></td>
  </tr>
  <tr>
    <td colspan="2" align="center"><b>Modo tela cheia</b><br><img src="windows/screenshots/fullscreen.png" width="640" alt="Área de trabalho em tela cheia com sessões, chat e atalhos em grade"></td>
  </tr>
</table>

---

## O que o KAI faz

### Agentes e aprovações

- Acompanha sessões de **Claude Code, Codex, Cursor, Gemini CLI, Antigravity,
  Copilot CLI, OpenCode, Amp, Hermes, Muse Code e Claude Desktop**.
- Cartões de **permissão e pergunta** esperam pela sua resposta; nada é aprovado
  sozinho. O hook tem orçamento de 300 ms e sai imediatamente se o KAI estiver
  fechado ou travado — ele nunca bloqueia o Claude Code.
- **Abrir terminal** levanta o terminal/editor real da sessão; a aba **Nova sessão
  do Claude Code** escolhe um projeto e abre o terminal com o comando pronto.
- **Diff ao vivo** com `+N −M`; acima de 200 KB ou 4.000 linhas só os contadores
  são guardados (máximo 50 diffs por sessão, esquecidos após 1 hora).
- Integrações com `~/.claude/settings.json` só depois de mostrar o diff e criar
  um backup com data — nunca por cima dos seus hooks.

### Conversa, memória e o seu dia

- Chat na ilha com **suas próprias chaves** (Anthropic, Gemini, ChatGPT, Ollama,
  LM Studio ou endpoint compatível/OpenAI), com histórico reabertável.
- **Busca web opcional no chat** para modelos compatíveis com OpenAI (inclui
  NVIDIA NIM, Ollama, LM Studio e endpoints custom). O interruptor fica em
  **Ajustes → Chat → Busca na web no chat** e começa **desligado**: ligá-lo é a
  autorização, e as buscas seguintes acontecem sem perguntar de novo. A consulta
  vai só ao DuckDuckGo (ou ao Bing se o DuckDuckGo não tiver resposta, como em
  cotações), sem conta, chave ou token — a chave do provedor de IA nunca é
  enviada ao serviço de busca.
- **Memória local** editável (`kai-memory.json`, até 50 notas de uma linha) com
  adicionar/editar/esquecer e filtro de segredos na gravação e na leitura.
- **Captura rápida** (`note:`, `nota:`, `remind 10m:`, `lembre 10m:`, `chat:` e
  `?`) e aba **Hoje** com calls do Calendly, lembretes, aprovações, foco, resumo
  diário, Spotify e menções do WhatsApp.
- **Resumo semanal** local, com histórico rolante de 12 semanas e imagem
  compartilhável 1080×1920 — apenas contadores, sem comandos, arquivos ou textos.

### Foco, tempo e disciplina

- Pomodoro com trabalho/descanso, pausa e retomada; **horários silenciosos** e
  detecção de reunião (Teams, Zoom, Webex, Skype, Whereby, Google Meet e Huddle)
  silenciam eventos proativos — **nunca** um pedido de permissão.
- Atalhos globais reatribuíveis ou desativáveis em **Ajustes → Atalhos**, com
  aviso de conflitos e rejeição de combinações que digitam caracteres em layouts
  instalados (ex.: ABNT2/AltGr).
- **Tutorial** em 13 passos e palette de comandos (`Ctrl+/`), sem mudar a ordem
  das abas nem dos comandos existentes.

### Integrações

- **Música**: faixa de Spotify compacta ao lado do KAI com anterior, play/pause,
  próxima, volume e tempo — usa a sessão de mídia do Windows, sem login à Web API.
- **Sistema**: CPU, GPU, RAM e temperaturas, com faixa compacta e leitura na ilha
  fechada. Sensores indisponíveis aparecem como `n/d`. O intervalo de 1 s começa
  com a primeira superfície visível e para com a última; com o monitor inativo a
  ilha volta a **0% de CPU**.
- **GitHub** (PRs, revisões solicitadas, CI da branch principal e grade de
  atividade), GitLab, Gitea, Stripe, Vercel, n8n, Notion, Resend e Calendly.
- **WhatsApp** (experimental, opt-in): o GOWA é baixado só no clique, verificado
  por SHA-256, roda localmente e para com o KAI. Mensagens ficam em memória, não
  são logadas nem salvas. O alerta de WhatsApp nunca altera o modo `AUTO`.
- **Telegram** via Bot API oficial, token no Credential Manager, apenas mensagens
  novas, também em memória.
- **E-mail** pelo Outlook clássico no Windows via COM — sem login, registro de app
  ou consentimento de administrador.

### Preços de jogos

A aba **Preços de jogos** (palette `G`) consulta **apenas** Steam e Epic Games,
sempre por HTTPS:

- busca na loja, colagem de URL, lista de preços/moedas e botão **Verificar agora**;
- intervalo configurável visível de 5 a 1440 minutos (padrão 30) e país opcional
  (padrão `BR`);
- checagem automática e alerta de WhatsApp são **interruptores separados e
  desligados por padrão**;
- a moeda exibida vem sempre da resposta da loja (`BRL 73,99` no BR,
  `USD 24,99` no US para o mesmo jogo);
- sem contas, chaves de API, microfone, polling oculto ou pedidos a outros hosts.

### Arquivos e conversões

Soltar um arquivo transforma o personagem em caixa; o arquivo pode ir para o chat
ou para uma sessão listada. Conversões locais (seletor nativo do Windows, nada é
gravado antes de clicar em **Converter**): PNG→JPEG, JPEG→PNG, PDF→texto,
dividir PDF, texto→Markdown e Markdown→texto.

### Tema e personalidade

O botão **Alterar tema** (ícone de paleta) fica no cabeçalho da ilha e abre o
seletor com **10 temas visuais**: Cyber aurora, Sunset neon, Matrix lime,
Rainbow pulse, Ocean blue, Forest green, Ember red, Violet dream, Frost white e
Midnight gold. Cada tema troca as cores da ilha (fundo, bordas, brilho e acento)
e a escolha é salva em `settings.json`; há também um acento neon opcional. As
animações rodam apenas na ilha aberta e na aba visível, e respeitam
`prefers-reduced-motion`. O **KAI Vivo** reage a eventos com emotes, partículas e
brilho; o **Orbit** organiza sessões por hash estável; o **wardrobe** troca a
roupa do personagem; e o amigo pode ser arrastado para a área de trabalho.

### Atalhos mais usados

| Ação | Padrão (Windows) | Ação | Padrão (Windows) |
|---|---|---|---|
| Abrir/fechar ilha | `Ctrl+Alt+N` | Abrir chat | `Ctrl+Alt+Space` |
| Ir para alerta | `Ctrl+Alt+A` | Terminal da sessão | `Ctrl+Alt+T` |
| Anexar janela | `Ctrl+Alt+F` | Próximo/anterior pill | `Ctrl+Alt+→` / `←` |
| Silenciar | `Ctrl+Alt+S` | Área de trabalho | `Ctrl+Alt+D` |
| Wardrobe | `Ctrl+Alt+G` | Olhar a tela | `Ctrl+Alt+L` |
| Captura rápida | `Ctrl+Alt+J` | Hoje | `Ctrl+Alt+O` |
| Memória local | `Ctrl+Alt+R` | Paleta de comandos | `Ctrl+/` (na ilha) |

Dentro da ilha: `Ctrl+1`…`Ctrl+9` selecionam abas, `Ctrl+Enter` envia,
`Ctrl+K` novo chat, `Ctrl+E` diff, `Ctrl+,` ajustes e `Esc` fecha.

---

## Atualizações a partir do GitHub

O updater aponta para **este fork**: `BORISVY/kaiSupreme`.

- Uma **consulta anônima única ao abrir** (cerca de 2 s após o start) — sem timer
  de fundo, sem polling oculto e sem envio de dados pessoais.
- Botão fixo **Atualizações** no cabeçalho da ilha: abre o cartão ou dispara uma
  checagem manual; **Ajustes → Geral → Atualizações** tem interruptor visível
  (ligado por padrão) e **Verificar agora**.
- Quando há versão nova: cartão com versão e resumo traduzido (primeiro item do
  `whats-new.json` local, com `headline` do release como fallback), **Atualizar
  agora**, **Ver novidades** e **Depois** (silencia aquela versão por 24 h). O
  ícone da bandeja fica azul enquanto a atualização espera.
- **Atualizar agora** baixa o instalador do GitHub, exige **SHA-256** e roda NSIS
  `/P /UPDATE /R` (ou `msiexec /passive`), sem executar o uninstaller antigo.
  Atalhos, `settings.json`, `game-prices.json` e `kai-memory.json` permanecem em
  `%APPDATA%\Coucou`. O KAI instalado fica em `%LOCALAPPDATA%\KAI`.
- Links e assets de outros repositórios são ignorados. Releases `windows-latest`
  e versões `draft`/`prerelease` não são oferecidos.

A publicação é feita por tag `windows-vX.Y.Z`; o workflow gera
`KAI-Windows-X.Y.Z-setup.exe` e `KAI-Windows-X.Y.Z.msi` com notas `## What's new`.

---

## Instalar no Windows

- Instalador por usuário:
  [KAI-Windows-setup.exe](https://github.com/BORISVY/kaiSupreme/releases/download/windows-latest/KAI-Windows-setup.exe)
  (sem pedido de administrador).
- Instalador MSI:
  [KAI-Windows.msi](https://github.com/BORISVY/kaiSupreme/releases/download/windows-latest/KAI-Windows.msi)
  (pode pedir administrador).

Como o instalador não está assinado, o SmartScreen pode mostrar *"Windows
protegeu seu PC"* → **Mais informações** → **Executar assim mesmo**. Se o Defender
sinalizar `Trojan:Win32/Wacatac.H!ml`, atualize as definições com
`Update-MpSignature`. O código e os avisos legais estão em `NOTICE.md` e
`THIRD_PARTY_LICENSES.md`, incluídos no instalador.

> Os nomes técnicos `Coucou`, `fr.louisraille.coucou`, `coucou-hook.exe` e
> `%APPDATA%\Coucou` são contratos de compatibilidade: mudá-los quebraria chaves,
> hooks e dados já salvos. A interface e o produto são KAI.

---

## Privacidade e desempenho

- **Sem telemetria e sem conta.** Segredos ficam no Credential Manager do
  Windows, Keychain da Apple ou Secret Service do Linux.
- Nenhuma chamada de rede a serviços que você não configurou, exceto a checagem
  anônima de updates no GitHub, as consultas de preço nas lojas que você ativar
  e — **somente com o interruptor ligado** — DuckDuckGo/Bing. Ligar o interruptor
  é a autorização; não há cartão por busca. Com ele desligado, nenhuma consulta
  sai do computador por esse caminho e a ferramenta nem chega a ser oferecida
  ao modelo.
- Microfone e voz ("OK KAI") só com permissão explícita; pedidos de permissão
  nunca são silenciados por foco, reunião ou WhatsApp.
- Mensagens de WhatsApp/Telegram ficam em memória e são esquecidas ao sair.
- **0% de CPU com a ilha fechada e o monitor de sistema inativo**; animações CSS
  limitadas à ilha visível e à aba ativa.
- 14 códigos de idioma (13 traduções + inglês) em toda a interface.

---

## Versões

| Versão | Data | Destaque |
|---|---|---|
| [0.5.11](https://github.com/BORISVY/kaiSupreme/releases/tag/windows-v0.5.11) | 30 de novembro de 2026 | Nova área de trabalho em tela cheia e busca web opcional |
| [0.5.10](https://github.com/BORISVY/kaiSupreme/releases/tag/windows-v0.5.10) | 26 de novembro de 2026 | 10 temas visuais e botão que mostra o tema ativo |
| 0.5.9 | 3 de novembro de 2026 | base do fork KAI com updater próprio |

O Windows atualiza sozinho a partir dos releases `windows-vX.Y.Z`: uma checagem
ao abrir, resumo traduzido, `Depois` por 24 h, download com SHA-256 e reinício
pelo instalador. Veja [Melhorias deste fork](#melhorias-deste-fork) e
[`FORK-PLAN.md`](FORK-PLAN.md).

---

## Melhorias deste fork

1. **Identidade KAI** — personagem, ícone, efeitos e 29 sons originais; renderer
   próprio com `R = W * 0.3`, DPR ≤ 2, olhar do mouse, tapas, emotes e greeting.
2. **Atualizações ligadas ao fork** — checagem única ao abrir, botão fixo, cartão
   com resumo local traduzido, "Depois", instalador com SHA-256 e `/UPDATE`, e
   correção do reconhecimento dos caminhos `%LOCALAPPDATA%\KAI` e
   `Program Files\KAI` (antes só `\Coucou`, o que derrubava o "Atualizar agora").
   O fluxo completo foi provado de 0.5.9 → 0.5.10: card "Saiu o KAI 0.5.10",
   download com SHA-256 do release, instalação passiva e reinício automático.
3. **Steam/Epic corrigidos** — `storesearch` sempre envia `cc`; `appdetails` usa
   `filters=price_overview,basic`; o país da Epic só em `price(country:)` e o
   mapeamento usa `StorePageMapping.mapping(pageSlug:, sandboxId:)`. Falha da loja
   mantém o resultado e o link, com aviso "Could not reach the store".
4. **Ilha e experiência** — faixa de Spotify compacta, monitor de sistema sob
   demanda, memória local, captura rápida, hoje, foco, conversão, Orbit, wardrobe
   e tutorial — sem alterar o estilo das telas já existentes.
5. **10 temas visuais** — botão de paleta no cabeçalho da ilha; seis presets novos
   (Ocean, Forest, Ember, Violet, Frost e Midnight) juntam-se aos quatro
   originais, com tokens CSS próprios, nomes traduzidos nos 14 idiomas e o mesmo
   `settings.json` — sem nova dependência, timer ou chamada de rede. O tooltip do
   botão passou a nomear o tema ativo (por exemplo, `Alterar tema · Azul oceano`).
6. **Busca web no Nemotron e em compatíveis** — o mesmo chat que antes dizia
   "sem internet" agora pode usar a ferramenta `web_search` quando o interruptor
   **Ajustes → Chat → Busca na web no chat** está ligado. Ligá-lo autoriza as
   buscas: o modelo não recebe um cartão **Permitir/Negar** a cada consulta. O
   prompt passa a pedir a ferramenta para fatos atuais. Consulta limitada a
   DuckDuckGo (com fallback de Bing para cotações), sem chave e sem nova
   dependência. A opção começou desligada e não cria tag/release por si só.
7. **Modo tela cheia** — um botão no cabeçalho da ilha expandida cresce a janela
   até a área útil do monitor e abre uma nova view de área de trabalho: KAI em
   destaque, sessões, chat e atalhos para as telas existentes. O mesmo botão, ou
   **✕**, recolhe tudo de volta à bolha no topo. As views antigas não foram
   redesenhadas; o modo é transitório (nada em `settings.json`) e um alerta
   pendente continua aparecendo na ilha normal.
8. **Validação** — `npx tsc --noEmit` limpo, **690/690** testes JS, **717**
   testes Rust no workspace (0 falhas, 6 ignorados), mais **35** de integração;
   `python scripts/test-whats-new.py` aprovou a entrada 0.5.11 nos 14 idiomas e
   `npm run pack` gerou NSIS + MSI com `ProductVersion` 0.5.11. O smoke pela UI
   Automation confirmou a janela em 1440×860, o retorno à bolha 520×170,
   `settings.json` inalterado e zero erros no log; a captura está em
   `windows/screenshots/fullscreen.png`. O release 0.5.10 também passou pelo
   teste de updater 0.5.9 → 0.5.10 com os dados do usuário restaurados.
   Detalhes, hashes e decisões em [`FORK-PLAN.md`](FORK-PLAN.md).

---

## Desenvolvimento

```bash
cd windows
npm install
npm run tauri dev      # Windows/Linux com recarregamento
npm test               # testes da interface
npx tsc --noEmit
npm run pack           # instaladores em windows/release/
```

No macOS: `cd NotchBuddy && xcodegen && xcodebuild -scheme NotchBuddy build`.
Nunca edite `NotchBuddy.xcodeproj` à mão — use `project.yml` + `xcodegen`.

### Outras plataformas (árvores de referência)

As pastas `NotchBuddy/` (macOS/iPhone), `android/`, `linux/` e `relay/` são
mantidas como referência/upstream e ainda usam seus nomes e identidades
reservados; a rebranding para KAI nessas plataformas é uma fase posterior do
fork. Documentação relacionada: [`docs/SPEC.md`](docs/SPEC.md),
[`windows/README.md`](windows/README.md) e [`docs/`](docs/).

---

## Regra de ouro: o README acompanha toda melhoria

**Toda melhoria — funcionalidade, correção, tela, tradução, ajuste visual,
workflow ou dependência — atualiza este README no mesmo commit.** Para mudanças
visuais, adicione ou atualize uma captura em `windows/screenshots/`; para decisões
e validação, registre em [`FORK-PLAN.md`](FORK-PLAN.md). Um commit que muda o
comportamento do app sem mudar o README não está pronto para publicar.

---

## Licença e créditos

Código sob MIT — veja [`LICENSE`](LICENSE), [`NOTICE.md`](NOTICE.md) e
[`THIRD_PARTY_LICENSES.md`](THIRD_PARTY_LICENSES.md). Os avisos e créditos
originais foram preservados.

**© 2026 João.** O nome KAI, o personagem, o ícone e os sons do Windows são
originais deste fork. Os nomes Coucou/Mochi, o personagem e os sons originais
pertencem a Louis Raillé e permanecem reservados nas árvores de referência.
