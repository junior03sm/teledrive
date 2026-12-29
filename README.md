<div align="center">

<img src="docs/logo.png" alt="Logo do MerlinTech" width="140" />

# MerlinTech

**Seu Google Drive e Google Fotos pessoais, guardados na nuvem do Telegram.**  
Sem mensalidade. Sem servidor intermediário. Seus arquivos vão direto do seu aparelho para o seu próprio canal privado.

[![Última versão](https://img.shields.io/github/v/release/junior03sm/teledrive?style=flat-square&label=vers%C3%A3o&color=2082f7)](https://github.com/junior03sm/teledrive/releases/latest)
[![Downloads](https://img.shields.io/github/downloads/junior03sm/teledrive/total?style=flat-square&label=downloads)](https://github.com/junior03sm/teledrive/releases)
[![Licença: GPL v3](https://img.shields.io/badge/licen%C3%A7a-GPLv3-gray.svg?style=flat-square)](./LICENSE)
[![Tauri v2](https://img.shields.io/badge/Tauri-v2-FFC131.svg?style=flat-square&logo=tauri&logoColor=black)](https://tauri.app/)
[![React 19](https://img.shields.io/badge/React-19-61dafb.svg?style=flat-square&logo=react&logoColor=black)](https://react.dev/)
[![Android](https://img.shields.io/badge/Android-7.0%2B-3ddc84.svg?style=flat-square&logo=android&logoColor=white)](#-instalação-android)

[**Baixar o APK**](https://github.com/junior03sm/teledrive/releases/latest) •
[**Recursos**](#-recursos) •
[**Como funciona**](#%EF%B8%8F-como-funciona) •
[**Compilar do código**](#%EF%B8%8F-compilar-do-código-fonte) •
[**Relatar um problema**](https://github.com/junior03sm/teledrive/issues/new/choose)

</div>

---

## 💡 O que é o MerlinTech?

O Telegram oferece armazenamento praticamente ilimitado em canais privados, mas não tem pastas, galeria nem uma experiência de "drive". O **MerlinTech** resolve isso: ele transforma um canal privado seu no Telegram em um drive completo, com pastas, busca, lixeira, galeria de fotos e vídeos e player de vídeo próprio.

- **Sem servidor no meio**: o app conversa direto com os servidores do Telegram (MTProto). Nada passa por um backend de terceiros.
- **Drive de verdade**: pastas, favoritos, arquivados, lixeira e busca instantânea. O catálogo fica fixado dentro do seu próprio canal e é copiado para o aparelho para abrir rápido.
- **Galeria estilo Google Fotos**: fotos e vídeos agrupados por dia, com filtros e capas de vídeo.
- **Privacidade**: credenciais ficam num cofre local e você pode ativar criptografia de ponta a ponta nos arquivos que enviar.
- **Várias contas**: alterne entre números de telefone, cada um com sessão e cofre isolados.

> O MerlinTech é um fork do projeto de código aberto [TeleDrive](https://github.com/senapati484/teledrive), de Senapati484, com melhorias focadas no uso no celular. Veja [Créditos](#-créditos-e-licença).

---

## ✨ Recursos

### Novidades do MerlinTech

| Recurso | O que faz |
|:---|:---|
| 🎬 **Player de vídeo progressivo** | Começa a tocar enquanto ainda baixa. Toque duplo na esquerda/direita para voltar/avançar 10 s e retoma de onde você parou. |
| ⏩ **Pular direto no vídeo** | Ao arrastar a barra para um ponto ainda não baixado, o app baixa aquele trecho primeiro e o vídeo continua dali, sem ficar carregando do começo. |
| 🖼️ **Galeria** | Aba própria que reúne fotos e vídeos agrupados pelo dia do envio, com filtros **Tudo / Fotos / Vídeos**. |
| 📽️ **Capas de vídeo** | Vídeos grandes sem miniatura do Telegram ganham uma capa gerada a partir de um quadro do próprio vídeo. Sem capa possível, o nome do arquivo aparece no bloco. |
| 📷 **Câmera direto no envio** | No menu **+ Novo**: **Tirar foto** e **Gravar vídeo** (Android). O resultado entra direto na fila de envio. |
| 🔄 **Atualizações pelo próprio fork** | O verificador de atualização consulta as [Releases deste repositório](https://github.com/junior03sm/teledrive/releases) e, no Android, baixa o `.apk` publicado. A checagem só acontece quando você pede, em **Configurações → Sobre**. |
| 🏴‍☠️ **Nova identidade** | Nome **MerlinTech** e logo próprios. |

### Herdado do TeleDrive

- **Nuvem ilimitada**: usa seu canal privado do Telegram como armazenamento, com detecção de duplicados por SHA-256 e envio com retomada de onde parou.
- **Arquivos acima de 2/4 GB**: divide automaticamente em segmentos ordenados e remonta no download.
- **Criptografia opcional de ponta a ponta (`TDE1`)**: PBKDF2-SHA256 + AES-256-GCM em blocos de 512 KiB, com leitura aleatória por bloco.
- **Visualizador universal**: imagens (inclusive HEIC), PDF, documentos Office/OpenDocument, planilhas (`.xlsx`, `.ods`, `.csv`), apresentações, arquivos compactados (`.zip`, `.tar`, `.gz`, `.apk`...), HTML isolado, código com CodeMirror 6 (50+ linguagens) e mídia.
- **Bloqueio do app**: biometria (impressão digital/rosto), PIN de 4 a 6 dígitos, proteção de tela no seletor de apps e bloqueio automático por inatividade.
- **Backup de pastas**: backup incremental com manifesto em diário (resistente a falhas) e sincronização entre dispositivos.
- **Motor MTProto em pipeline**: blocos de 512 KiB, até 3 trabalhadores simultâneos e tratamento automático de `FloodWait`.
- **11 idiomas**: Português (Brasil), English, Español, Français, Deutsch, Русский, 日本語, 简体中文, 繁體中文, हिन्दी e Bahasa Indonesia.
- **Multiplataforma**: Android, Windows, macOS, Linux e iOS (via compilação própria, veja abaixo).

---

## 📥 Instalação (Android)

1. Abra a página de [**Releases**](https://github.com/junior03sm/teledrive/releases/latest) pelo celular.
2. Baixe o arquivo **`MerlinTech-v<versão>.apk`** (versão mais recente).
3. Abra o arquivo baixado. Se o Android pedir, permita **"Instalar apps desconhecidos"** para o navegador ou gerenciador de arquivos usado.
4. Abra o MerlinTech e entre com seu número do Telegram. O app cria sozinho o canal privado **TeleDrive Storage**, onde seus arquivos ficam guardados.

**Requisitos:** Android 7.0 ou superior, aparelho **ARM64** (praticamente todos os celulares atuais) e uma conta no Telegram.

### Atualizando

- Baixe o APK novo e instale **por cima**. Seus dados e sessão são mantidos, porque todos os APKs publicados usam a mesma chave de assinatura.
- Se você usou uma versão antiga assinada com outra chave e o Android recusar a instalação por cima, desinstale uma única vez e instale de novo. Seus arquivos continuam seguros no Telegram, só é preciso entrar de novo.

### Aviso sobre os nomes internos

Por compatibilidade, algumas coisas mantêm o nome original do TeleDrive: o canal **"TeleDrive Storage"**, a pasta **"/TeleDrive Backups"** e o identificador do app (`com.teledrive.app`). **Não renomeie o canal** no Telegram, ou o app deixa de encontrar seus arquivos.

---

## ⚙️ Como funciona

```
┌─────────────────────────────────────────────────────────────────┐
│                       Frontend React 19                         │
│   ┌─────────────────────┐             ┌─────────────────────┐   │
│   │   Estado (Zustand)  │             │  Cliente GramJS     │   │
│   └──────────┬──────────┘             └──────────┬──────────┘   │
└──────────────┼───────────────────────────────────┼──────────────┘
               │                                   │
          Tauri IPC                           MTProto direto
      (chamadas à ponte)                        (TLS, porta 443)
               │                                   │
┌──────────────▼──────────┐              ┌─────────▼──────────────┐
│     Núcleo Rust/Tauri   │              │  Nuvem do Telegram     │
│  • Cofre Stronghold     │              │  (seu canal privado)   │
│  • Stream de vídeo      │              └────────────────────────┘
│    (tdstream://)        │
└─────────────────────────┘
```

1. **Conexão direta**: o app autentica nos servidores do Telegram por MTProto. Não existe servidor do MerlinTech.
2. **Transferência em blocos**: arquivos são fatiados em blocos de 512 KiB com pontos de retomada, criptografia opcional e divisão em segmentos para arquivos muito grandes.
3. **Catálogo fixado**: um índice compactado (gzip, Schema v3) fica fixado no seu canal e é lido na abertura a partir do cache local (IndexedDB).
4. **Vídeo com stream**: o núcleo Rust serve o vídeo ao player por um protocolo interno (`tdstream://`) com suporte a `Range`, lendo do arquivo parcial enquanto ele baixa. Ao pular para um trecho ainda não baixado, o app baixa um segundo intervalo a partir daquele ponto.

> 📘 Detalhes técnicos (formato do catálogo, criptografia, comandos Rust) em [**docs/ARCHITECTURE.md**](docs/ARCHITECTURE.md).

---

## 🔑 Credenciais da API do Telegram

Todo app que usa a API do Telegram precisa de um par `api_id` / `api_hash`. O código vem configurado com credenciais de desenvolvimento do projeto original, que servem para testar. **Se for distribuir o app ou usá-lo a sério, crie as suas** (é grátis e leva 2 minutos):

1. Entre em [**my.telegram.org**](https://my.telegram.org) com seu número.
2. Abra **API development tools** e crie um aplicativo (por exemplo, `MerlinTech`).
3. Copie o `api_id` e o `api_hash`.
4. Ao compilar, crie um arquivo `.env` na raiz do projeto (ou, no GitHub Actions, defina as variáveis `VITE_TELEGRAM_API_ID` e `VITE_TELEGRAM_API_HASH` no build):

   ```env
   VITE_TELEGRAM_API_ID=seu_api_id
   VITE_TELEGRAM_API_HASH=seu_api_hash
   ```

> ℹ️ Como as credenciais padrão são públicas, o Telegram pode bloqueá-las com o tempo (o app avisa com uma mensagem de "API ID bloqueado"). Com as suas próprias, isso não acontece.
>
> 🔒 Nunca publique o `api_hash` nem o arquivo `.env` em lugar público.

---

## 🛠️ Compilar do código-fonte

### Pré-requisitos

| Requisito | Versão | Observação |
|:---|:---|:---|
| **Node.js** | `>= 18` (recomendado 20 LTS) | Ferramentas e frontend |
| **Rust** | estável (`rustup default stable`) | Núcleo nativo do Tauri |
| **Toolchain do sistema** | depende da plataforma | Veja abaixo |

<details>
<summary><b>Dependências por sistema</b></summary>

- **macOS**: `xcode-select --install`
- **Ubuntu / Debian**:
  ```bash
  sudo apt update && sudo apt install -y build-essential libwebkit2gtk-4.1-dev libappindicator3-dev librsvg2-dev patchelf
  ```
- **Fedora / RHEL**:
  ```bash
  sudo dnf install -y webkit2gtk4.1-devel openssl-devel libappindicator-gtk3-devel librsvg2-devel
  ```
- **Windows**: [Visual Studio C++ Build Tools](https://visualstudio.microsoft.com/visual-cpp-build-tools/) (carga "Desenvolvimento para desktop com C++") e o [WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/), já presente no Windows 10/11.
- **Android (local)**: Android Studio com SDK/NDK e `rustup target add aarch64-linux-android`. Veja o [guia do Tauri para Android](https://tauri.app/start/prerequisites/#android).

</details>

### Rodando em desenvolvimento

```bash
git clone https://github.com/junior03sm/teledrive.git
cd teledrive
npm install            # o postinstall aplica os patches do GramJS (scripts/patch-telegram.cjs)

npm run tauri dev      # app desktop com hot-reload
npm run dev            # apenas o cliente web, no navegador
```

### Testes e verificação

```bash
npm test                                          # testes (Vitest)
npm run build                                     # checagem de tipos + bundle do Vite
cargo check --manifest-path src-tauri/Cargo.toml  # compilação do núcleo Rust
cargo test  --manifest-path src-tauri/Cargo.toml  # testes do núcleo Rust
```

O GitHub Actions roda tudo isso automaticamente a cada push (workflow **CI**).

---

## 🤖 Gerando o APK pelo GitHub Actions

Não precisa de Android Studio: o repositório tem o workflow **Build Android APK** (`.github/workflows/build-android.yml`), que compila, assina e, se quiser, publica a Release.

1. No GitHub, abra **Actions → Build Android APK → Run workflow**.
2. Escolha as opções:

   | Opção | Valores | Padrão |
   |:---|:---|:---|
   | `build_type` | `debug` / `release` | `debug` |
   | `target` | `arm64` (só celulares ARM64) / `all` (todas as arquiteturas) | `arm64` |
   | `publish_release` | marcado = cria/atualiza a Release `v<versão>` com o APK | desmarcado |

3. Aguarde cerca de 12 a 15 minutos. O APK fica nos **artifacts** da execução e, com `publish_release`, também na página de **Releases** como `MerlinTech-v<versão>.apk`.

A versão publicada vem do campo `version` do `package.json`. As notas da Release vêm do arquivo [`RELEASE_NOTES.md`](RELEASE_NOTES.md).

### Chave de assinatura (importante)

Para que cada APK novo instale **por cima** do anterior, todos precisam ser assinados com a **mesma chave**. O workflow usa estes quatro *secrets* do repositório (**Settings → Secrets and variables → Actions**):

| Secret | Conteúdo |
|:---|:---|
| `ANDROID_KEYSTORE_BASE64` | arquivo `.jks` convertido para base64 |
| `ANDROID_KEYSTORE_PASSWORD` | senha do keystore |
| `ANDROID_KEY_ALIAS` | alias da chave |
| `ANDROID_KEY_PASSWORD` | senha da chave |

> ⚠️ **Guarde um backup seguro da chave e das senhas e nunca as publique.** Quem tiver a chave pode lançar APKs que o Android aceita como atualização do seu app. Se você perder a chave, os próximos APKs não instalarão por cima dos antigos. Sem esses secrets, o workflow ainda compila, mas assina com uma chave temporária e emite um aviso.

Para criar uma chave própria (guarde o arquivo e as senhas fora do repositório):

```bash
keytool -genkeypair -v -keystore merlintech.jks -alias merlintech \
  -keyalg RSA -keysize 2048 -validity 10000
base64 -w0 merlintech.jks   # cole o resultado em ANDROID_KEYSTORE_BASE64
```

---

## ⌨️ Atalhos de teclado (desktop)

| Atalho | Ação |
|:---|:---|
| `/` ou `⌘ F` | Focar na busca |
| `⌘ A` | Selecionar tudo na pasta |
| `⌘ D` | Baixar os itens selecionados |
| `F2` | Renomear o item selecionado |
| `Backspace` / `Del` | Mover para a lixeira |
| `Esc` | Limpar seleção / sair da busca |
| `?` | Abrir a lista de atalhos |

---

## ⚠️ Limitações conhecidas

- **Data da galeria = data do envio.** A galeria agrupa pelo dia em que o arquivo foi enviado, não pela data em que a foto foi tirada.
- **Capas de alguns vídeos.** Vídeos em codecs que o aparelho não decodifica (alguns HEVC, por exemplo) aparecem só com o nome, sem capa.
- **Pular direto no vídeo** funciona em arquivos comuns, sem criptografia e com uma única parte. Arquivos criptografados ou divididos em segmentos baixam em sequência.
- **O APK publicado é um build de depuração** (`debug`), assinado com a chave fixa do projeto. Ele funciona normalmente, mas é maior e menos otimizado que um build de produção.
- **Telegram**: o uso de grandes volumes de dados está sujeito aos [Termos de Serviço](https://telegram.org/tos) e às políticas de uso da API do Telegram. Faça também backup do que for realmente insubstituível.

---

## 🤝 Contribuindo

Ideias, bugs e pull requests são bem-vindos!

- 🐛 **Problemas e sugestões**: abra uma [issue](https://github.com/junior03sm/teledrive/issues/new/choose).
- 🛠️ **Desenvolvimento**: leia o [**CONTRIBUTING.md**](CONTRIBUTING.md) para ambiente, convenções de PR e testes.
- 🏗️ **Arquitetura**: [**docs/ARCHITECTURE.md**](docs/ARCHITECTURE.md).
- 🔐 **Segurança**: para vulnerabilidades, siga o [**SECURITY.md**](SECURITY.md) e não abra issue pública.

Se o MerlinTech foi útil para você, deixe uma ⭐ no repositório!

---

## 📜 Créditos e licença

O MerlinTech é um fork de [**TeleDrive**](https://github.com/senapati484/teledrive), criado por **[Senapati484](https://github.com/senapati484)**. Todo o mérito pela base do projeto (motor MTProto, criptografia, catálogo, visualizadores) é dele e dos colaboradores originais. Obrigado! 💙

Este projeto é distribuído sob a licença [**GNU GPL-3.0**](./LICENSE). Isso significa que você pode usar, estudar, modificar e redistribuir, desde que mantenha a mesma licença, preserve os créditos originais e disponibilize o código-fonte das versões que distribuir.

> *Aviso: o MerlinTech é um projeto independente de código aberto e **não é afiliado, patrocinado nem endossado pelo Telegram FZ-LLC**. "Telegram" é marca de seus respectivos titulares.*

---

<div align="center">

Feito com 💙 por **[junior03sm](https://github.com/junior03sm)**, sobre os ombros do TeleDrive.

</div>
