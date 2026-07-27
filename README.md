# BellaEx Quotation

Version: `26.9.4-public.1`

BellaEx Quotation is a local browser-based quotation and equipment-library application for BellaEx and Grosper/Dalian Gaochang. It supports BellaEx English and Chinese quotations, Dalian Gaochang Chinese quotations, equipment imports, product images, USD/CNY/EUR, quotation history, Excel export, PDF export and browser printing.

Company names, contacts, bank details, payment terms and brand logos are included as approved default quotation templates. Employees normally only need to add products, customer details, quantities and prices. Editing company fields in one quotation does not replace the default templates.

## System requirements

- Windows 10/11 x64 or macOS
- Node.js 22 LTS or newer
- Internet access for the first `npm ci`
- Windows: Google Chrome is recommended for PDF export
- macOS: install Playwright Chromium for PDF export

Do not copy `node_modules` between Windows and macOS. Packages such as Sharp contain operating-system-specific binaries.

## Windows

### Download ZIP

1. Open the repository page.
2. Select `Code` -> `Download ZIP`.
3. Extract the ZIP to a normal writable directory, for example:

```text
C:\BellaEx\BellaEx-quota-public
```

4. Install Node.js 22 LTS from <https://nodejs.org/>.
5. Double-click:

```text
scripts\windows\start-local.cmd
```

6. Keep the command window open and visit:

```text
http://127.0.0.1:4321/admin
```

The first launch runs `npm ci`, builds the application and starts the local server. Press `Ctrl+C` in the command window to stop it.

### Git clone

```powershell
git clone https://github.com/bellaexray/BellaEx-quota-public.git
cd BellaEx-quota-public
scripts\windows\start-local.cmd
```

After pulling an update that changes dependencies, remove `node_modules` and run the start script again.

## macOS

```bash
git clone https://github.com/bellaexray/BellaEx-quota-public.git
cd BellaEx-quota-public
npm ci
npx playwright install chromium
npm run dev -- --host 127.0.0.1 --port 4321
```

Open:

```text
http://127.0.0.1:4321/admin
```

Stop the server with `Ctrl+C`.

## Main functions

- Equipment library with categories, bilingual product data, images and review status
- Excel product-list import and draft review
- Optional local AI calibration through a separately configured Ollama or oMLX service
- BellaEx English and Chinese quotation templates
- Dalian Gaochang Chinese quotation template
- USD, CNY and EUR quotation currencies
- Drafts, copy, revision, revoke and customer quotation links
- Excel download, PDF download, print preview and browser printing

AI is optional. Equipment management, quotation editing, Excel and PDF export work without an AI model.

## Data and privacy boundary

Runtime data is local and is never committed to this repository:

```text
.data/
```

On Windows, the start script stores business data under:

```text
%LOCALAPPDATA%\BellaEx Quotation\data\
```

Device records, quotations, customer links, images, imports and logs are not synchronized between employee computers. Back up the local data directory before replacing a computer.

This public repository contains approved company template information, including supplier contact and bank details. It does not contain existing device-library instances, historical quotations, customer tokens, uploaded images, imported Excel files, passwords or API keys.

## Product boundary

This release is a single-computer local application. It does not provide Feishu login, multi-user permissions, a central database, object storage or real-time synchronization. Do not expose port `4321`, Ollama port `11434` or oMLX port `8008` directly to the public internet.

## Development checks

```bash
npm ci
npm run check
npm run build
```

Default CI runs the same dependency, type and build checks on Node.js 22.
