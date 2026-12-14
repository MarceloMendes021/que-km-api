<div align="center">

# Que KM é Esse? — API

Backend REST para o app de controle financeiro de motoristas autônomos.

[Frontend](https://github.com/MarceloMendes021/que-km-web) · [API em Produção](https://que-km-api.onrender.com) · [Reportar Bug](https://github.com/MarceloMendes021/que-km-api/issues)

![Deploy](https://img.shields.io/badge/deploy-render-46E3B7?style=flat-square&logo=render)
[![API CI](https://github.com/MarceloMendes021/que-km-api/actions/workflows/ci.yml/badge.svg?branch=develop)](https://github.com/MarceloMendes021/que-km-api/actions/workflows/ci.yml?query=branch%3Adevelop)
![TypeScript](https://img.shields.io/badge/typescript-6.0-007ACC?style=flat-square&logo=typescript)
![Node.js](https://img.shields.io/badge/node-22-339933?style=flat-square&logo=node.js)

</div>

---

## O que é isso

API REST que alimenta o [Que KM é Esse?](https://que-km-web.vercel.app) — um PWA para motoristas de app acompanharem quanto ganharam por quilômetro rodado em cada jornada.

Recebe os dados de jornadas, despesas e configurações do usuário, calcula os insights financeiros e retorna os resultados para o frontend.

## Arquitetura do sistema

O diagrama C4 de containers mostra a aplicação Web, o Clerk, esta API e o PostgreSQL. A aplicação Web envia as requisições autenticadas à API; somente a API acessa o banco. O Clerk envia o evento `user.created` à API por webhook assinado.

<div align="center">
  <img src="docs/arquitetura-sistema.svg" alt="Diagrama C4 da arquitetura do Que KM é esse?" width="900" />
</div>

Na API, as rotas tratam o HTTP e validam entradas com Zod; `requireAuth` protege as rotas autenticadas, valida o JWT do Clerk e resolve o usuário interno por meio de `userRepository`. Os serviços concentram regras de negócio e coordenam transações; os repositórios isolam as consultas PostgreSQL via `pg`. O webhook `/webhooks/clerk` valida a assinatura Svix e processa o evento `user.created`. Erros das rotas da API são padronizados pelo `errorHandler` como Problem Details (RFC 9457).

Para ver a jornada da pessoa pelas telas, consulte o [fluxo principal de uso no README da Web](https://github.com/MarceloMendes021/que-km-web#fluxo-principal-de-uso).

---

## Stack

| Tecnologia  | Versão | Uso                         |
| ----------- | ------ | --------------------------- |
| Node.js     | 22     | Runtime                     |
| Express     | 5      | Framework HTTP              |
| TypeScript  | 6      | Tipagem                     |
| PostgreSQL  | —      | Banco de dados              |
| pg          | 8      | Driver do PostgreSQL        |
| @clerk/backend | 3.34 | Verificação de JWT          |
| Zod         | 4      | Validação de requisições    |
| Svix        | 1      | Verificação de webhooks     |
| ts-node-dev | 2      | Servidor de desenvolvimento |

---

## Estrutura de Pastas

```
src/
├── config/
│   └── swagger.ts             # Configuração da documentação OpenAPI
├── db/
│   ├── client.ts              # Pool de conexão com o PostgreSQL
│   └── migrations/
│       ├── 001_create_tables.sql
│       ├── 002_add_workday_version.sql
│       └── 003_expense_idempotency.sql
├── middleware/
│   ├── auth.ts                # Verifica o JWT do Clerk em rotas protegidas
│   └── errorHandler.ts        # Tratamento centralizado de erros
├── repositories/              # Consultas SQL e persistência via pg
│   ├── expenseRepository.ts
│   ├── insightsRepository.ts
│   ├── journeyConfigRepository.ts
│   ├── userRepository.ts
│   └── workdayRepository.ts
├── routes/
│   ├── expenses.ts            # CRUD de despesas
│   ├── index.ts               # Composição dos routers
│   ├── insights.ts            # Endpoints de métricas mensais
│   ├── journeyConfig.ts       # Configuração de veículo e metas
│   ├── profile.ts             # Perfil do usuário
│   ├── webhooks.ts            # Webhook Clerk verificado com Svix
│   └── workdays.ts            # Registro de jornadas
├── schemas/
│   └── common.ts              # Schemas compartilhados de validação
├── services/
│   ├── expenseIdempotency.ts  # Idempotência na criação de despesas
│   ├── expenseService.ts
│   ├── insightsService.ts
│   ├── journeyConfigService.ts
│   ├── userService.ts
│   └── workdayService.ts
├── app.ts                     # Configuração do Express e rotas
└── server.ts                  # Inicialização do servidor
```

---

## Banco de Dados

```sql
users
  id, clerk_id, display_name, email, phone, avatar_url, created_at, updated_at

journey_configs
  id, user_id*, car_model, fuel_type, avg_consumption,
  month_goal, planned_days, min_value_per_km, updated_at

workdays
  id, user_id*, date, start_odometer, end_odometer,
  earnings_uber, earnings_99, earnings_particular, status, version,
  created_at, updated_at

expenses
  id, user_id*, workday_id*, category, amount, description,
  date, payment_method, created_at

expense_idempotency_keys
  user_id*, idempotency_key, request_hash, response_body, created_at
```

`user_id` referencia `users.id` com `ON DELETE CASCADE`. `expenses.workday_id` referencia `workdays.id` com `ON DELETE SET NULL`. A tabela `expense_idempotency_keys` usa `(user_id, idempotency_key)` como chave primária para impedir a duplicação de uma criação repetida.

---

## Rotas

O webhook do Clerk é recebido em `/webhooks/clerk` e não exige autenticação de usuário. As demais rotas sob `/api/` exigem o header:

```
Authorization: Bearer <clerk_jwt_token>
```

| Método | Rota                       | Descrição                                            |
| ------ | -------------------------- | ---------------------------------------------------- |
| POST   | `/webhooks/clerk`          | Cria o usuário no banco após cadastro no Clerk       |
| GET    | `/api/profile`             | Retorna o perfil do usuário autenticado              |
| PATCH  | `/api/profile`             | Atualiza nome e foto do perfil                       |
| GET    | `/api/journey-config`      | Retorna a configuração de veículo e metas            |
| PUT    | `/api/journey-config`      | Salva ou atualiza a configuração                     |
| POST   | `/api/workdays`            | Inicia uma nova jornada com hodômetro inicial        |
| GET    | `/api/workdays/active`     | Retorna a jornada ativa do usuário, se houver        |
| GET    | `/api/workdays`            | Lista jornadas finalizadas do mês (`?month=YYYY-MM`) |
| PATCH  | `/api/workdays/:id/finish` | Encerra a jornada com ganhos e despesas              |
| GET    | `/api/workdays/:id`        | Retorna detalhes, resumo diário e ETag da jornada   |
| PATCH  | `/api/workdays/:id`        | Edita uma jornada finalizada usando `If-Match`      |
| DELETE | `/api/workdays/:id`        | Remove jornada e despesas usando `If-Match`         |
| GET    | `/api/expenses`            | Lista despesas do mês (`?month=YYYY-MM`)             |
| POST   | `/api/expenses`            | Adiciona uma despesa                                 |
| PATCH  | `/api/expenses/:id`        | Atualiza uma despesa                                 |
| DELETE | `/api/expenses/:id`        | Remove uma despesa                                   |
| GET    | `/api/insights?month=YYYY-MM` | Retorna métricas financeiras do mês informado    |

Para editar ou excluir uma jornada, primeiro consulte `GET /api/workdays/:id` e envie o valor de `ETag` recebido no cabeçalho `If-Match`. Sem esse cabeçalho, a API responde `428`; se a jornada tiver mudado desde a consulta, responde `412`. Na criação de despesas, `Idempotency-Key` é opcional: ao enviar um UUID, repetir a mesma chave com os mesmos dados retorna o resultado já criado; reutilizá-la com dados diferentes retorna `409`.

---

## Pré-requisitos

- [Node.js](https://nodejs.org) v22
- PostgreSQL rodando localmente ou acessível via URL
- [Docker Desktop](https://docs.docker.com/desktop/setup/install/windows-install/) para iniciar o banco isolado usado nos testes de integração locais
- Uma conta no [Clerk](https://clerk.com) com um aplicativo criado

---

## Configuração

**1. Clone o repositório**

```bash
git clone https://github.com/MarceloMendes021/que-km-api.git
cd que-km-api
```

**2. Instale as dependências**

```bash
npm install
```

**3. Configure as variáveis de ambiente**

```bash
cp .env.example .env
```

Preencha o `.env`:

```env
# String de conexão do PostgreSQL
DATABASE_URL=postgresql://usuario:senha@localhost:5432/que_km

# Chave secreta da instância Clerk Development
# dashboard.clerk.com > seu app > API Keys > Secret key
CLERK_SECRET_KEY=sk_test_your_key_here

# Segredo do webhook do Clerk — dashboard.clerk.com > Webhooks > Signing secret
CLERK_WEBHOOK_SECRET=whsec_...

# URL do issuer da instância Clerk Development — dashboard.clerk.com > API Keys > JWT issuer
CLERK_ISSUER_URL=https://seu-app.clerk.accounts.dev

# Porta local do servidor
PORT=3000

# Ambiente (development | production)
NODE_ENV=development

# Origens permitidas para o CORS
ALLOWED_ORIGINS=http://localhost:5173
```

---

## Rodando localmente

```bash
npm run dev
```

O servidor sobe em `http://localhost:3000`.

**Outros comandos:**

```bash
npm run build    # Compila o TypeScript para dist/
npm start        # Roda a versão compilada (produção)
```

## Testes e integração contínua

Os testes unitários usam `node:test` e podem ser executados sem PostgreSQL:

```bash
npm run test:unit
```

Com o Docker Desktop aberto, inicie o banco isolado, execute os testes de integração e pare o container automaticamente:

```bash
npm run test:local
```

O comando usa o serviço definido em `compose.test.yaml`, publica a porta somente em `127.0.0.1:5433`, aguarda o PostgreSQL ficar pronto e define `TEST_DATABASE_URL` apenas durante a execução. O volume `postgres_test_data` conserva o banco de teste entre execuções. Para parar manualmente o container, use `npm run test:db:stop`; para apagar somente esse banco de teste, use `docker compose -f compose.test.yaml down --volumes`.

O helper verifica se o nome da base termina em `_test`, aplica as migrações uma vez e limpa apenas os registros dos usuários de teste. A suíte usa autenticação injetada e não precisa de chaves Clerk. Nunca configure `TEST_DATABASE_URL` com uma URL de produção. O workflow público **API CI** compila a API e executa a suíte automatizada em cada push para `develop` e Pull Request para `main`, usando PostgreSQL temporário. O selo **API CI** no início deste README mostra o estado mais recente da branch; os resultados e a saída de cada teste ficam disponíveis em **Actions → API CI** no GitHub.

Os testes unitários ficam em `tests/unit` e cobrem regras de negócio e middleware; os testes de integração em `tests/integration` exercitam os endpoints com PostgreSQL. `tests/helpers` prepara a aplicação e o banco de teste, enquanto `scripts/local-test-runner.cjs` inicializa o ambiente isolado descrito em `compose.test.yaml`.

---

## Deploy

O deploy é automático via [Render](https://render.com). Qualquer push na branch `main` dispara um novo build e deploy sem intervenção manual.

O build command configurado no Render é:

```bash
npm install --include=dev && npm run build
```

O `--include=dev` é necessário porque o TypeScript e os `@types/*` estão em `devDependencies` mas são usados na compilação.

---

## Como funciona a autenticação

O middleware `auth.ts` intercepta todas as requisições protegidas e verifica o JWT emitido pelo Clerk:

```
Requisição chega com Authorization: Bearer <token>
          |
auth.ts extrai o token do header
          |
verifyToken() valida a assinatura com CLERK_SECRET_KEY
          |
Se válido, busca o user_id interno no banco pelo clerk_id
          |
Injeta req.userId e passa para a rota
          |
Se inválido, retorna 401
```

Quando um usuário se cadastra pelo Clerk (e-mail ou login social), o Clerk dispara um webhook para `/webhooks/clerk`. Esse endpoint verifica a assinatura com Svix e cria o registro do usuário no banco — garantindo que o `clerk_id` existe antes de qualquer outra operação.

---

## Decisões técnicas

**SQL direto com `pg`**
Sem ORM. Todas as queries são escritas em SQL usando o driver `pg`. Mais controle sobre o que vai para o banco, sem camada de abstração entre o código e as queries.

**Validação com Zod no entry point**
As rotas validam as entradas com Zod antes de chamar os serviços. Erros de validação são encaminhados ao `errorHandler`, que responde com HTTP 400 em Problem Details. Os handlers assíncronos encaminham falhas com `next(error)`.

**Pool de conexão com tratamento de queda**
O `client.ts` usa `Pool` do `pg` com `db.on("error")` para capturar desconexões sem derrubar o servidor. Resolve o problema de cold start do PostgreSQL no Render, que encerra conexões ociosas após alguns minutos.

**Erros centralizados**
`errorHandler.ts` centraliza erros da API no formato Problem Details da RFC 9457 (`application/problem+json`). Erros de validação retornam HTTP 400 com o nome dos campos e mensagens em português; erros inesperados retornam uma mensagem genérica sem expor detalhes internos.

---

## Autor

Feito por **Marcelo Mendes**

[![GitHub](https://img.shields.io/badge/GitHub-MarceloMendes021-181717?style=flat-square&logo=github)](https://github.com/MarceloMendes021)
[![LinkedIn](https://img.shields.io/badge/LinkedIn-marcelo021-0077B5?style=flat-square&logo=linkedin)](https://www.linkedin.com/in/marcelo021)
