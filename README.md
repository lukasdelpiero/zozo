# ZoZo

A personal finance web app that brings accounts, credit cards, budgets, and investments together in one place. Includes **Zo**, an AI assistant for managing and exploring your finances through requests in Portuguese.

[Open ZoZo](https://usezozo.com.br) · [Portfolio](https://usezozo.com.br/portfolio) · [App demo](https://youtu.be/4KeX_76VZ1g) · [Zo demo](https://youtu.be/hNIULVYF02g)

## About the project

ZoZo was created to replace four spreadsheets used to manage personal and household finances. Its goal is to reduce repetitive data entry and provide a unified view of expenses, balances, and budgets. The project was developed by Lukas Del Piero Barros with AI agents supporting implementation and code review.

## Features

- **Transaction management:** income, expenses, transfers, refunds, installments, and recurring transactions.
- **Accounts and assets:** bank accounts, credit cards, loans, and investments.
- **Budgeting:** category budgets and a dashboard with spending, net worth, and upcoming payments.
- **Shared expenses:** individual profiles, expense splitting, and billing statements exported as PDFs or images, with Pix payment QR codes.
- **Imports and currencies:** CSV and OFX statement imports, CSV exports, and accounts in Brazilian reais, euros, and US dollars.

Some features, including profiles, billing statements, and multiple currencies, require account-level enablement.

## Zo assistant

Zo interprets requests in Portuguese—such as “an 80-real purchase at the pharmacy yesterday on Nubank”—to prepare entries, retrieve financial information, and organize transactions. When information is missing, it asks for the necessary details.

Changes require confirmation through an on-screen summary and can be undone during the conversation. The assistant runs on Cloudflare Workers AI; passwords, verification codes, and Pix keys are handled through dedicated settings screens.

## Security

Financial data is encrypted in the browser using **AES-256-GCM** before storage. The app supports **Argon2id** key derivation, two-factor authentication, recovery codes, and **WebAuthn** verification.

Password recovery relies on a protected copy of the encryption key. Advanced protection disables this mechanism. See [Security](docs/SEGURANCA.md) for details about the architecture and security controls.

## Tech stack

| Layer | Technologies |
|---|---|
| Frontend | TypeScript, Vite, and Tailwind CSS |
| API | Python on Cloudflare Workers; FastAPI and Pydantic in the preview environment |
| Database | Cloudflare D1; SQLite for local development |
| AI | Cloudflare Workers AI |
| Services | Cloudflare Turnstile and Resend |

## Local development

Requirements: Node.js with npm and Python 3.12 or later. Run these commands from the directory containing `package.json`:

```bash
npm ci
npm run build
python api/dev/servidor_local.py
```

Open [localhost:8787](http://127.0.0.1:8787) and create a local account. To develop the frontend with hot reload, keep the server running and execute `npm run dev` in another terminal. The frontend will be available at [localhost:5173](http://127.0.0.1:5173).

Configuration options for Zo and local integrations are documented in [servidor_local.py](api/dev/servidor_local.py).

## Checks

```bash
npm run typecheck
npm test
```

To run the API tests with the `uv` package manager installed:

```bash
cd api
uv run python -m unittest discover -s tests -v
```

## Documentation and author

See the [version history and technical guide](LEIA-ME.md) and [additional documentation](docs).

**Lukas Del Piero Barros** · [LinkedIn](https://www.linkedin.com/in/lukasdelpiero/) · [Portfolio](https://usezozo.com.br/portfolio)
