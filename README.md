# ZoZo

Aplicativo web de finanças pessoais que reúne contas, cartões, orçamento e investimentos em um só lugar. Inclui o **Zo**, assistente de IA para consultar e organizar as finanças em português.

[Acessar o ZoZo](https://usezozo.com.br) · [Portfólio](https://usezozo.com.br/portfolio) · [Demonstração do app](https://youtu.be/4KeX_76VZ1g) · [Demonstração do Zo](https://youtu.be/hNIULVYF02g)

## Sobre o projeto

O ZoZo nasceu da necessidade de substituir quatro planilhas usadas na gestão financeira pessoal e familiar. O objetivo é reduzir lançamentos repetidos e oferecer uma visão integrada das despesas, dos saldos e do orçamento. O projeto foi desenvolvido por Lukas Del Piero Barros com apoio de agentes de IA na implementação e na revisão do código.

## Funcionalidades

- **Controle financeiro:** receitas, despesas, transferências, estornos, parcelas e recorrências.
- **Contas e patrimônio:** contas bancárias, cartões de crédito, empréstimos e investimentos.
- **Planejamento:** orçamento por categoria e painel com gastos, patrimônio e próximos pagamentos.
- **Gestão por pessoa:** perfis, divisão de despesas e geração de faturas em PDF ou imagem, com QR Code Pix.
- **Importação e moedas:** extratos CSV e OFX, exportação CSV e contas em real, euro e dólar.

Alguns recursos, como perfis, faturas e múltiplas moedas, dependem de habilitação por conta.

## Assistente Zo

O Zo interpreta pedidos como “compra de 80 reais na farmácia ontem no Nubank” para preparar lançamentos, consultar dados e organizar transações. Quando faltam informações, solicita os detalhes necessários.

As alterações exigem confirmação em um resumo na interface e podem ser desfeitas durante a conversa. O assistente utiliza o Cloudflare Workers AI; senhas, códigos de verificação e chaves Pix são tratados nas telas de configurações.

## Segurança

Os dados financeiros são criptografados no navegador com **AES-256-GCM** antes de serem armazenados. O aplicativo oferece derivação de chave com **Argon2id**, autenticação em duas etapas, códigos de recuperação e verificação por **WebAuthn**.

A recuperação de senha utiliza uma cópia protegida da chave. A proteção avançada desativa esse mecanismo. Detalhes da arquitetura e dos controles estão em [Segurança](docs/SEGURANCA.md).

## Tecnologias

| Camada | Tecnologias |
|---|---|
| Interface | TypeScript, Vite e Tailwind CSS |
| API | Python no Cloudflare Workers; FastAPI e Pydantic na prévia |
| Banco de dados | Cloudflare D1; SQLite no desenvolvimento local |
| Inteligência artificial | Cloudflare Workers AI |
| Serviços | Cloudflare Turnstile e Resend |

## Execução local

Requisitos: Node.js com npm e Python 3.12 ou superior. Execute os comandos na pasta que contém o `package.json`:

```bash
npm ci
npm run build
python api/dev/servidor_local.py
```

Acesse [localhost:8787](http://127.0.0.1:8787) e cadastre uma conta local. Para desenvolver a interface com recarga automática, mantenha o servidor ativo e execute `npm run dev` em outro terminal. A interface estará em [localhost:5173](http://127.0.0.1:5173).

As opções para configurar o Zo e as integrações locais estão em [servidor_local.py](api/dev/servidor_local.py).

## Verificações

```bash
npm run typecheck
npm test
```

Para os testes da API, com o gerenciador `uv` instalado:

```bash
cd api
uv run python -m unittest discover -s tests -v
```

## Documentação e autoria

Consulte o [histórico de versões e guia técnico](LEIA-ME.md) e a [documentação complementar](docs).

**Lukas Del Piero Barros** · [LinkedIn](https://www.linkedin.com/in/lukasdelpiero/) · [Portfólio](https://usezozo.com.br/portfolio)
