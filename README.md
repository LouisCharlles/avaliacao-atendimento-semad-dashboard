# Avaliação do Atendimento — Projeto Web (API + Dashboard)

SEMAD · Prefeitura de São Luís

Este é o servidor do sistema de avaliação do atendimento. Ele recebe as avaliações enviadas pelo totem (projeto separado **avaliacao-semad-totem**, em React Native) e oferece o dashboard com login, gráficos e exportação.

| Parte | Pasta | Tecnologia |
|---|---|---|
| API | `api/` | Node.js + Express + PostgreSQL |
| Dashboard | `dashboard/` | React + Vite + Recharts |

```
 Totem Android (projeto avaliacao-semad-totem)
        │  POST /api/avaliacoes  (cabeçalho X-Totem-Key)
        ▼
 Navegador ──► http://SERVIDOR:8080 ──► nginx ──/api──► API Node/Express ──► PostgreSQL
              (login + dashboard)        (Docker)          (Docker)            (Docker)
```

## Implantação em produção (servidor Ubuntu)

Dentro do servidor, um único comando instala o Docker, baixa o projeto em `/opt/avaliacao-semad`, gera o `.env` com segredos aleatórios, sobe tudo e agenda o backup diário do banco:

```bash
curl -fsSL https://raw.githubusercontent.com/LouisCharlles/avaliacao-atendimento-semad-dashboard/master/deploy/instalar.sh | sudo bash
```

- No fim, o script mostra o endereço do dashboard, os usuários e senhas iniciais e a chave do totem. Tudo fica salvo em `/root/avaliacao-semad-credenciais.txt`, legível só pelo root.
- **Atualizar** para a versão mais nova do GitHub: rode o mesmo comando. O `.env` e o banco são mantidos.
- **Backup:** todo dia às 02:30, em `/var/backups/avaliacao-semad/`, com retenção de 30 dias. Para um backup manual: `sudo avaliacao-semad-backup`. A restauração está descrita em `deploy/backup.sh`.
- Para reaproveitar uma chave de totem que já está nos aparelhos, informe-a na primeira execução: `... | sudo TOTEM_API_KEY='chave' bash`.

## Subir com Docker Compose

```bash
cp .env.example .env        # edite TODAS as senhas e segredos
docker compose up -d --build
```

- Dashboard: `http://IP-DO-SERVIDOR:8080`. A mesma URL serve aos dois perfis: sem sessão aparece o login.
- No primeiro start são criados o banco, as tabelas, os 24 setores e os dois usuários.
- As senhas do `.env` (`ATENDIMENTO_PASSWORD`, `ASSESSORIA_PASSWORD`) só são lidas no primeiro start e ficam gravadas **apenas como hash bcrypt** (custo 12). O próprio usuário pode trocar a senha de dois jeitos, sempre informando a senha atual (mínimo de 6 caracteres): pelo link **Trocar senha** na tela de login, ou já logado, pelo botão **Alterar senha** no cabeçalho, que abre um modal (qualquer perfil). Logado, a sessão em uso continua aberta e as sessões da conta em outros computadores são encerradas; 5 tentativas com a senha atual errada bloqueiam a troca por 15 minutos, e cada troca fica registrada em `auditoria_usuarios` (ação `trocar_propria_senha`). Para redefinir sem saber a senha atual:

```bash
docker compose exec api npm run set-password -- atendimento
docker compose exec api npm run set-password -- assessoria
```

### Administrador (desenvolvedor)

O perfil **Administrador** vê o painel e tem as páginas **Usuários** e **Auditoria** (no cabeçalho). Em **Usuários** ele cria contas (botão **Novo usuário**, no canto superior direito da tabela), edita nome e perfil, desativa/reativa e redefine senhas; os formulários abrem em modal.

A **Auditoria** (`/auditoria`) mostra, em abas: **tentativas de login** (sucesso/falha, IP, inclusive senha atual errada na troca de senha), **ações em contas** (quem fez o quê em qual conta, com o "de → para" de nome, perfil e situação) e **sessões de uso** (início, fim, tempo de uso, como terminou, IP e navegador). Filtros por período e por usuário, atalho **só falhas/alertas** (logins que falharam; senha redefinida, perfil alterado ou conta desativada; sessões revogadas) e exportação em Excel dos registros filtrados (até 50 mil linhas). A tela pagina de 50 em 50. Contas não são excluídas: desativar bloqueia o acesso e preserva o histórico. O primeiro administrador é criado no servidor (a senha é pedida no terminal, duas vezes):

```bash
docker compose exec api npm run criar-admin -- <usuario> "Nome completo"
```

Se o usuário já existir, ele é promovido a administrador ativo e recebe a nova senha. Proteções: o administrador não altera o próprio perfil nem desativa a própria conta, o último administrador ativo não pode ser removido, e a própria senha é trocada pela tela de login. Toda ação fica na tabela `auditoria_usuarios`.

Dados de teste (opcional, **só em homologação**):

```bash
docker compose exec api npm run seed:demo -- 800 60   # 800 avaliações fictícias nos últimos 60 dias
```

### Ligação com o totem

O totem precisa de dois valores deste servidor:

| No servidor (`.env`) | No totem (`.env` do projeto do totem) |
|---|---|
| `http://IP-DO-SERVIDOR:${DASHBOARD_PORT}` | `EXPO_PUBLIC_API_URL` |
| `TOTEM_API_KEY` | `EXPO_PUBLIC_TOTEM_KEY` (mesmo valor) |

## Dashboard

- **Acesso:** login único em `/`. Os perfis **Atendimento** e **Assessoria Técnica** têm as mesmas permissões. O **Administrador** também gerencia as contas (página **Usuários**).
- **Filtros:** Hoje, 7, 30 ou 90 dias, Este mês, Mês anterior, Personalizado, e por setor.
- **Indicadores:** índice de satisfação geral, total de avaliações, nota média da CEAT, % de demandas resolvidas totalmente e comentários. Cada um traz a variação em relação ao período anterior.
- **Gráficos (Recharts):** distribuição das perguntas 1 a 4 em escala divergente, resolução da demanda (P5), evolução diária (volume ou satisfação), satisfação por setor e horários de pico.
- **Parte qualitativa:** tabela por setor com ordenação, e comentários com busca e filtro de positivos ou negativos.
- **Exportar:**
  - **PDF:** relatório com cabeçalho da SEMAD, indicadores, gráficos, tabelas e comentários.
  - **Excel:** abas Resumo, Por pergunta, Por setor, Evolução diária e Respostas (todas as respostas individuais).
- **Endereços:** `/` (painel) e `/usuarios` (administrador), sem `#`; links antigos com `#` continuam funcionando. Todo login abre o painel; recarregar a página (F5) mantém a página atual.
- **Tempo real:** o painel consulta a cada 10 s se chegou avaliação nova (`/api/painel/marcador`, consulta leve) e recarrega os dados na hora; a renovação completa a cada 2 minutos continua como reserva. Só consulta com a aba visível.
- **Versão nova:** cada build publica `/version.json`. Os navegadores abertos verificam a cada minuto e recarregam sozinhos quando sai uma versão nova (mantendo a sessão e a página). Se a pessoa estiver preenchendo algo, aparece o aviso **Há uma nova versão do painel** com o botão **Atualizar agora**.

**Índice de satisfação** = % de respostas "Excelente/Bom" (na P4, "Muito satisfatório/Satisfatório"). No ranking por setor, considera as perguntas 2 a 4. Setores com menos de 10 avaliações aparecem em tom mais claro, porque o percentual ainda é pouco representativo.

Exemplos em `docs/prototipo/`: telas do dashboard, um PDF e um Excel gerados com dados fictícios.

## Segurança

- Senhas com hash **bcrypt**. O login leva o mesmo tempo para usuário existente ou inexistente.
- Sessão em **JWT dentro de cookie `httpOnly` + `SameSite=Strict`**, válida por 8 h. Com HTTPS, use `COOKIE_SECURE=true`.
- A cada requisição a sessão é conferida no banco: desativar a conta, mudar o perfil ou trocar/redefinir a senha encerra na hora as sessões abertas dela.
- Limite de **10 tentativas de login erradas por IP a cada 15 min**. Todas as tentativas ficam registradas na tabela `auditoria_login`.
- `helmet`, validação de todas as entradas com `zod` e limite de 20 KB por requisição.
- Envio do totem autenticado por `X-Totem-Key` e limitado a 60 envios por minuto. **Atenção:** a chave fica dentro do APK, então mantenha a API acessível apenas pela rede interna.
- O envio é idempotente: cada avaliação traz um UUID, e um reenvio pela fila offline do totem não duplica o registro.

## Desenvolvimento local (sem Docker)

```bash
# API (precisa de um PostgreSQL rodando)
cd api && cp .env.example .env && npm install && npm run dev        # http://localhost:3000
# Dashboard (o proxy do Vite encaminha /api para localhost:3000)
cd dashboard && npm install && npm run dev                           # http://localhost:5173
```

## Endpoints

| Método | Rota | Acesso |
|---|---|---|
| GET | `/api/health` | público |
| GET | `/api/avaliacoes/config` | público (perguntas e setores) |
| POST | `/api/avaliacoes` | totem (`X-Totem-Key`) |
| POST | `/api/avaliacoes/lote` | totem (`X-Totem-Key`) |
| POST | `/api/auth/login` · `/api/auth/logout` | público |
| GET | `/api/auth/me` | sessão |
| POST | `/api/auth/minha-senha` | sessão (troca da própria senha: `senhaAtual`, `novaSenha`) |
| GET | `/api/painel?inicio=AAAA-MM-DD&fim=AAAA-MM-DD&setor=SIGLA` | sessão |
| GET | `/api/painel/exportar/excel?…` | sessão |
| GET | `/api/painel/marcador` | sessão (muda quando chega avaliação nova) |
| GET | `/api/painel/respostas?…` | sessão |
| GET · POST | `/api/usuarios` | administrador (listar · criar) |
| PATCH | `/api/usuarios/:id` | administrador (nome, perfil, ativo) |
| GET | `/api/auditoria?tipo=login\|contas\|sessoes&inicio&fim&usuario&alertas=1&pagina` | administrador |
| GET | `/api/auditoria/exportar/excel?…` | administrador (mesmos filtros) |
| POST | `/api/usuarios/:id/senha` | administrador (redefinir senha) |

Corpo esperado em `POST /api/avaliacoes`:

```json
{
  "clientId": "uuid-v4",
  "totemId": "totem-01",
  "respondidoEm": "2026-11-05T14:30:00.000Z",
  "setor": "COFP",
  "q1": 5, "q2": 4, "q3": 4, "q4": 3,
  "q5": "total | parcial | nao | andamento",
  "comentario": "opcional, até 1000 caracteres"
}
```

Notas `q1` a `q4`: 5 = Excelente/Muito satisfatório … 1 = Péssimo/Muito insatisfatório.

`POST /api/avaliacoes/lote` recebe a fila offline do totem de uma vez: `{ "totemId": "totem-01", "avaliacoes": [ …até 100 itens no formato acima ] }`. Cada item é validado sozinho, e a resposta traz o resultado de cada um, na mesma ordem do envio:

```json
{ "ok": true, "resultados": [ { "clientId": "…", "status": "aceita | duplicada | invalida" } ] }
```

Os reenvios são idempotentes pelo `clientId`, nas duas rotas.

Limites de requisição: 300 por minuto por IP (antes da chave) e, por totem (`totemId`), 60 por minuto em `/api/avaliacoes` e 20 lotes por minuto em `/lote`. Quando o limite estoura, a API responde 429 com `Retry-After`, e o totem espera esse tempo antes de tentar de novo.

## Pontos de atenção

- A **lista de setores e perguntas é fixa** em `api/src/domain.js` e `dashboard/src/lib/dominio.ts`, e há uma cópia em `src/domain.ts` no projeto do totem. Ao mudar, altere os três arquivos.
- Fuso usado nos relatórios: `America/Fortaleza`.
