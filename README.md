# Jornada PJ

Manual de uso (também disponível no app em Ajustes → Abrir manual): [docs/MANUAL.md](docs/MANUAL.md)

Aplicativo web (PWA) para registrar a jornada de um profissional PJ e calcular horas adicionais.
Funciona no PC e no celular, com uma única conta e dados sincronizados (Supabase).

## Regras de cálculo (parâmetros contratuais)

* Valor fixo mensal: R$ 16.000,00, sempre pago integralmente, sem descontos automáticos.
* Hora adicional = valor mensal ÷ divisor nominal (168h). As 168h são **só divisor**, não meta.
* Faixas sugeridas: seg–sex, 08h30–12h e 13h30–18h (fuso America/Sao_Paulo). A soma delas define a **carga diária** (8h).
* Regra de carga diária (padrão desde a v1.6.0): em dia útil, até 8h trabalhadas contam como regular, em qualquer horário;
  o que passar de 8h é adicional. Ex.: 8h38 no dia = 8h regular + 38min adicional. Registros de "atividade adicional" também
  completam primeiro as 8h do dia (opção na vigência para tratá-los sempre como adicionais). Fins de semana e feriados são todo adicionais.
* Dia útil com registro e menos de 8h: a falta nunca reduz o pagamento. No fechamento, se houver saldo no banco de horas,
  ela é abatida do banco (valor sugerido = falta do mês limitada ao saldo, editável). Dias sem nenhum registro não são presumidos como falta.
  Cada segundo é classificado uma única vez; o excedente é marcado no fim do dia (primeiro o tempo fora das faixas).
* Regra antiga "pelo horário das faixas" continua disponível por vigência: dentro da faixa = regular; fora = adicional.
* Pausas registradas (almoço e outras) não são trabalho. Não há compensação entre adicionais e ausências.
* Valor dos adicionais = segundos adicionais ÷ 3600 × (valor ÷ divisor), em aritmética exata;
  arredondamento (meio para cima) só no valor final em centavos. Ex.: 1h30 → R$ 142,86; total R$ 16.142,86.
* Jornadas que atravessam a meia-noite são divididas por dia (e por mês), cada trecho com a regra do seu dia.
* Registros sem encerramento ficam **pendentes**: são sinalizados e não entram nos totais até serem corrigidos.
* Parâmetros têm vigência por data; o fechamento do mês grava cópia dos registros e parâmetros.
* Feriados nacionais (fixos + Sexta-feira Santa) são abonados: não têm faixa regular, e qualquer trabalho neles é adicional.
  Pontos facultativos (Carnaval, Corpus Christi) são opcionais; feriados municipais/estaduais são cadastrados em Ajustes.

Estas regras são parâmetros do aplicativo e não constituem validação jurídica.

## Estrutura

```
src/domain/        motor de cálculo puro (classificação, valores, relatório, CSV)
src/data/          acesso a dados: Supabase (produção) ou localStorage (modo local, sem .env)
src/state/         estado da aplicação e ações (iniciar, pausar, retornar, encerrar)
src/ui/            telas: Hoje, Histórico (calendário + correções), Relatório, Ajustes
supabase/migrations/001_init.sql   esquema, travas, histórico e regras de acesso (RLS)
tests/             testes do motor (inclui os 10 cenários obrigatórios)
supabase/tests/    testes do banco (Postgres local)
e2e/smoke.mjs      teste de interface com relógio simulado
```

Proteções no banco (valem mesmo com PC e celular abertos ao mesmo tempo):
* restrição de exclusão (`EXCLUDE USING gist`) impede sessões e pausas sobrepostas;
* índice único impede duas jornadas abertas;
* IDs gerados no cliente evitam duplicidade em reenvios;
* gatilhos exigem motivo para correções/inclusões manuais e gravam valores anteriores, novos e data no `audit_log`;
* mês fechado bloqueia alterações até ser reaberto (com motivo, registrado no histórico);
* RLS: cada conta só lê e grava os próprios dados.

## Configuração (uma vez)

1. Crie um projeto no [Supabase](https://supabase.com) (região São Paulo).
2. No **SQL Editor**, cole e execute `supabase/migrations/001_init.sql` depois `002_aprovacao.sql`, `003_banco_horas.sql`, `004_vigencias.sql`, `005_carga_diaria.sql` e `006_compensacao_mes.sql` (podem ser executados de novo sem problemas).
3. Em **Authentication → Sign In / Providers → Email**, mantenha o e-mail habilitado. Se quiser pular a confirmação
   por e-mail no primeiro acesso, desative "Confirm email"; depois de criar sua conta, desative também
   "Allow new users to sign up" para que ninguém mais crie conta.
4. Copie `.env.example` para `.env.local` e preencha a *Project URL* e a chave *publishable/anon* (Settings → API).

## Fechamento e aprovação mensal

O período é o mês do calendário (dia 1 ao último dia).

1. **Relatório → Fechar mês**: grava cópia dos registros e parâmetros; alterações passam a exigir reabertura com motivo.
2. **Enviar para aprovação**: gera um link exclusivo (token de 256 bits; só o hash fica no banco), o PDF e o CSV,
   e abre o seu e-mail já preenchido para o aprovador (configure nome, e-mail, cópias e o modelo do texto em
   **Ajustes → Aprovação**). No celular, "Compartilhar arquivos" anexa o PDF/CSV; no PC, baixe e anexe.
3. O aprovador abre o link (sem conta), vê o relatório congelado e clica em **Aprovar** ou **Solicitar ajuste**
   (com comentário). O ajuste reabre o mês automaticamente com o comentário como motivo.
4. Após corrigir, feche e envie de novo: o link anterior deixa de aceitar respostas. Tudo fica no histórico
   (envio, aprovação, ajuste, cancelamento, reabertura).

## Banco de horas

* No fechamento, você confere o total de horas adicionais e define o **percentual pago no mês** (padrão em Ajustes).
  O restante vai para o banco. Ex.: 10h com 50% → 5h pagas, 5h para o banco.
* Cada hora creditada guarda o **valor da hora do mês de origem**; resgates (em fechamentos futuros) consomem
  primeiro as horas mais antigas.
* Ajustes manuais (crédito/débito) exigem motivo e não podem ser editados. O banco de dados impede saldo negativo
  em qualquer ponto da linha do tempo (inclusive ao reabrir um mês cujo saldo já foi resgatado).
* Meses reabertos não contam no saldo até serem fechados de novo.

## Rodar localmente

```bash
npm install
npm run dev        # http://localhost:5173
```

Sem `.env.local`, o app roda em **modo local** (dados só no navegador), útil para testar.

## Testes

```bash
npm test           # motor de cálculo: 10 cenários obrigatórios + regras complementares
npm run test:db    # banco (precisa de Postgres local: PGHOST/PGPORT/PGUSER)
npm run build && npx vite preview --port 4173 &   # depois:
npm run test:e2e   # interface com Playwright (usa modo local: rode o build sem .env.local)
```

## Publicar (Cloudflare Workers)

Publicado em https://jornada-pj.viniciusrw.workers.dev. Cada push na `main` gera novo deploy automaticamente
(Workers Builds: build `npm run build`, deploy `npx wrangler deploy`, configurado em `wrangler.jsonc`).

A URL e a chave **publishable** do Supabase ficam em `.env.production` (versionado). Essa chave é pública por
natureza: a proteção dos dados vem das regras RLS do banco. Nunca coloque a chave `service_role` no repositório.

No Supabase, em **Authentication → URL Configuration**, use o endereço publicado como Site URL.

## Instalar como app

* **Android/Chrome:** abra o site → menu ⋮ → *Instalar app*.
* **iPhone/Safari:** Compartilhar → *Adicionar à Tela de Início*.
* **PC (Chrome/Edge):** ícone de instalar na barra de endereço.

Os registros exigem conexão (para garantir que PC e celular nunca criem jornadas conflitantes);
a consulta funciona com os últimos dados carregados.

## Versões

O histórico de versões fica em `src/changelog.ts` e aparece em **Ajustes → Novidades** (e num aviso na primeira
abertura após cada atualização). Ao publicar, adicione a nova versão no topo e atualize `version` no `package.json`.
