# HM Seleção USP — app do time

Um app só para todo o time da Seleção USP:

- **Agenda:** qualquer atleta ou a comissão marca compromissos e cada um responde *Vou / Talvez / Não vou*. Todo mundo vê quem vai e quem marcou, e só quem marcou ou a comissão cancela. Os tipos são:
  - 🏋️ **treino**, que pode repetir toda semana;
  - 🤾 **jogo**, com adversário e campeonato;
  - 📌 **outro**, como reunião ou confraternização.
- **Coletes:** cada treino e cada jogo têm um responsável por levar os coletes para lavar.
  - O atleta toca em "Eu levo", e a comissão ou quem marcou o compromisso escala qualquer pessoa.
  - Sem ninguém escalado, o app sugere quem lavou menos vezes entre os que confirmaram presença. Empate vai para quem lavou há mais tempo.
- **Patrimônio:** bolas, coletes, uniformes e equipamentos, com quantidade, data de compra, valor e **com quem está**.
  - Qualquer pessoa registra "está comigo" ou passa o item para outra, e tudo fica no histórico.
  - Quem cadastrou o item marca como desgastado ou perdido. Dar baixa é só com a comissão.
- **Início:** mostra o *próximo compromisso* com contagem regressiva ("amanhã", "em 5 dias"). Quando o próximo jogo não é o compromisso mais próximo, ele aparece em destaque também.
- **Pós-treino:** depois do treino, cada atleta conta como saiu (🔥 ótimo, 🙂 tranquilo, 😮‍💨 cansado, 🥵 exausto, 🤕 com dor), dá uma nota de esforço de 0 a 10 e pode comentar. O time inteiro vê as respostas e o esforço médio.
- **Mensalidade:** gerada automaticamente todo mês para cada atleta ativo. O atleta vê quanto deve, paga com Pix (QR code ou copia e cola, com o valor certo) e toca em "Já paguei". A tesouraria confirma.
- **Cobrança automática:** o app avisa 3 dias antes, no dia do vencimento, 1 dia depois e toda semana enquanto estiver atrasado. O aviso aparece no app e, se o Resend estiver configurado, vai por e-mail. A comissão também tem o botão "Cobrar no WhatsApp".
- **Transparência:** qualquer atleta logado vê a grade de mensalidades do time, o caixa (entradas e saídas) e o saldo.
- **Notificações push:** o celular avisa, mesmo com o app fechado, quando:
  - um treino, jogo ou compromisso é marcado ou cancelado;
  - alguém te escala para levar os coletes;
  - passaram 2h do treino ou jogo em que você disse "Vou" e você ainda não respondeu o pós-treino;
  - a mensalidade vai vencer, vence hoje ou está atrasada (só entre 9h e 21h).

  Cada um ativa em **Perfil → Notificações**. No Android funciona no Chrome. No iPhone, só com o app instalado pelo Safari (**Compartilhar → Adicionar à Tela de Início**) e iOS 16.4+. As chaves do Web Push (VAPID) são geradas sozinhas e guardadas no banco; para fixá-las, defina `VAPID_PUBLIC_KEY` e `VAPID_PRIVATE_KEY`.
- **Importar PicPay:** a tesouraria sobe o CSV do extrato do PicPay e escolhe linha por linha o que entra no caixa. O app não importa a mesma linha duas vezes.

## Como o dinheiro é calculado

O status de cada mês **não é gravado**. Ele é calculado a partir do saldo de cada atleta: tudo o que a pessoa pagou é aplicado nas cobranças da mais antiga para a mais nova. Na prática:

- Um Pix de 6 meses quita os meses em aberto, e o que sobra vira crédito. A mensalidade gerada no mês seguinte já nasce paga.
- Apagar ou corrigir um lançamento errado recalcula tudo sozinho.

Papéis:

- **tesoureiro** e **técnico** administram: lançam no caixa, confirmam pagamentos, editam atletas e podem cancelar qualquer treino.
- **atleta** marca treinos, responde presença e pós-treino, paga e vê tudo.
- O **primeiro cadastro vira tesoureiro.**

## Stack

| Parte | Escolha | Por quê |
| --- | --- | --- |
| Backend | Node 22+ · Hono · Drizzle ORM | Leve, tipado, um processo só |
| Banco | PostgreSQL (Railway) · PGlite no dev | Mesmo SQL nos dois; zero instalação local |
| Front | React 19 · Vite · Tailwind v4 · PWA | Instala na tela do celular como app |
| Deploy | Railway: 1 serviço web + Postgres | O mesmo processo serve a API e o front e roda a rotina de avisos de hora em hora |

## Rodar localmente

```bash
npm install
cp .env.example .env   # opcional
npm run dev            # API em :3000 e app em http://localhost:5173
```

Sem `DATABASE_URL`, os dados ficam em `.data/pglite`. O código de convite padrão é `selecao`; para trocar, use `INVITE_CODE`.

Antes de subir mudanças, rode `npm run check` (lint, typecheck, testes e build).

## Deploy no Railway (Hobby)

1. **New Project → Deploy from GitHub repo** e escolha este repositório.
2. No projeto: **+ New → Database → PostgreSQL**.
3. No serviço do app, em **Variables**:
   - `DATABASE_URL` = `${{Postgres.DATABASE_URL}}` (referência ao banco)
   - `INVITE_CODE` = o código que você vai mandar no grupo do time
   - `NODE_ENV` = `production`
   - `APP_URL` = a URL pública (depois do passo 4)
   - opcional: `RESEND_API_KEY` e `EMAIL_FROM` para a cobrança por e-mail
   - opcional: `GOOGLE_CLIENT_ID` e `GOOGLE_CLIENT_SECRET` para o botão "Entrar com Google" (veja abaixo)
4. Em **Settings → Networking → Generate Domain**.
5. O `railway.json` já define o build (`npm run build`), o start (`npm start`) e o healthcheck (`/api/health`). As migrations rodam sozinhas no boot.

Depois do primeiro deploy, crie sua conta primeiro (você vira tesoureiro). Em **Perfil**, cadastre a chave Pix e a mensalidade padrão, e então mande o link e o código para o time.

## Login com Google

1. Em [console.cloud.google.com](https://console.cloud.google.com), crie um projeto.
2. **APIs e serviços → Tela de permissão OAuth**: tipo **Externo**, preencha nome do app e e-mail, e publique (**Publicar app**).
3. **APIs e serviços → Credenciais → Criar credenciais → ID do cliente OAuth**:
   - tipo **Aplicativo da Web**;
   - em **URIs de redirecionamento autorizados**, coloque `https://SEU-DOMINIO/api/auth/google/callback`, o mesmo domínio da `APP_URL`.
4. Copie o **ID do cliente** e a **Chave secreta** para `GOOGLE_CLIENT_ID` e `GOOGLE_CLIENT_SECRET` no Railway.

Quem entra com Google pela primeira vez digita o código do time para criar a conta. Quem já tinha conta com o mesmo e-mail entra direto, e a senha continua valendo.

## Importar o extrato do PicPay

1. No PicPay, exporte o extrato. Ele chega por e-mail em PDF e CSV.
2. No app, vá em **Perfil → Importar extrato PicPay** e escolha o CSV.
3. Para cada linha, marque se entra no caixa, a categoria e, quando for mensalidade, o atleta.

Para o app reconhecer o atleta sozinho, preencha o **nome no extrato do banco** no cadastro dele. A linha precisa ser identificada como mensalidade, e a sugestão automática disso fica em `classifyTransaction` (`server/importers/picpay.ts`).

> Extratos e planilhas reais **nunca** entram no git. A pasta `data/` está no `.gitignore`.

## Próximos passos

- Confirmação automática do Pix via webhook (Mercado Pago ou Asaas), sem a tesouraria conferir na mão
- Gráfico de carga de treino por atleta ao longo das semanas (esforço × presença)
