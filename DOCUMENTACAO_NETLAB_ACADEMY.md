# NETLAB ACADEMY — Documentação completa (produto, funcionalidades e lógica)

> Documento escrito para ser usado como contexto por um assistente (GPT) ou por uma pessoa
> que vá continuar o projeto. Explica **o que a aplicação faz** e **como cada parte funciona
> por dentro**, incluindo regras de negócio, algoritmos, modelo de dados e API.

## 0. Nota sobre a versão documentada

Este documento descreve o código da versão mais recente do repositório:

- Commit: `4721b87` — “Corrigir diversos defeitos no motor, API e frontend” (2026-11-11)
- Branch de origem: `fix-main-e9522671c5eb`
- O código está num monorepo: `api/` (backend) e `web/` (frontend), mais `api/db/schema.sql`
  e `docker-compose.base44.yml`.

O ficheiro vive na raiz do repositório e é servido pela própria aplicação: a API expõe-o em
`GET /api/public/documentacao` (com `?download=1` para descarregar como anexo) e o frontend
mostra-o na página pública `/documentacao`. É a mesma fonte para a página e para o ficheiro,
por isso não há duas versões a divergir.

---

## 1. Visão geral do produto

**NETLAB ACADEMY** é uma plataforma educativa, em português de Portugal, para aprender redes de
computadores. O aluno constrói topologias no navegador (arrastar equipamentos, ligar cabos,
configurar IP/VLAN/rotas/serviços), testa a comunicação com ping/tracert/PDU e recebe feedback
explicativo quando algo falha. Há cursos, laboratórios avaliados automaticamente, avaliações,
um jogo sobre o modelo OSI e um assistente chamado **NETBOT**.

**Princípios de conceção**

1. **Tudo é calculado no servidor a partir do estado real do laboratório.** O cliente não inventa
   resultados de simulação: envia o pedido, o motor em `api/src/engine/` calcula e devolve eventos,
   caminho, pacote e mensagens de erro.
2. **Erros ensinam.** Cada falha tem um código, uma explicação em linguagem simples e uma sugestão
   de correção (ex.: interface em `shutdown`, gateway em falta, VLAN incompatível).
3. **Determinismo.** MACs, latências e jitter são derivados de forma estável dos IDs, para que a
   mesma topologia produza sempre o mesmo resultado.
4. **Simulador educativo, não emulador.** Não corre sistemas operativos Cisco nem software oficial
   de fabricantes; imita o comportamento essencial (nomenclatura, CLI, VLANs, ARP, DHCP, DNS).

**O que o utilizador pode fazer**

- Criar conta, iniciar sessão, recuperar palavra-passe, editar perfil.
- Criar/abrir/duplicar/renomear/eliminar/partilhar laboratórios.
- Construir topologias com 20 tipos de equipamento e 6 tipos de cabo.
- Configurar interfaces, VLANs, trunks, rotas estáticas, NAT (guardado), serviços de servidor e Wi‑Fi.
- Usar terminal de PC (`ipconfig`, `ping`, `tracert`, `nslookup`, `arp -a`) e CLI estilo IOS.
- Simular ping/tracert e PDU simples/complexo com detalhe camada a camada.
- Pedir DHCP (processo DORA), resolver DNS e abrir serviços HTTP/HTTPS/FTP num navegador simulado.
- Perguntar ao NETBOT e aplicar as configurações sugeridas com um clique.
- Seguir 5 módulos (40 lições), 10 laboratórios avaliados e 5 avaliações (0–20 valores).
- Jogar o DESAFIO OSI (4 níveis).
- Professor: ver estudantes, submissões e publicar/desativar exercícios.

---

## 2. Stack, arquitetura e execução

### 2.1 Stack

| Camada | Tecnologia |
| --- | --- |
| Frontend | React 18 + Vite 5, router próprio, CSS único (`web/src/styles.css`) |
| Backend | Node.js 22 + Express 4 + `pg` (ESM) |
| Base de dados | PostgreSQL 16 |
| Autenticação | Sessões em base de dados + cookie `nl_session` HttpOnly; palavras-passe com `scrypt` |
| Infra | Docker Compose (`db`, `migrate`, `api`, `web`) |
| Serviços externos | **Nenhum.** Não há e-mail, pagamentos, IA externa nem credenciais |

### 2.2 Arquitetura

```
Navegador
   │  HTTP (mesma origem)
   ▼
web (Vite dev server, porta 3000)  ──proxy /api──▶  api (Express, porta 8000)
   │                                                    │
   └──────────── React SPA ─────────────────────────────┘
                                                        ▼
                                              PostgreSQL (db:5432)
```

- **Origem única:** o Vite faz proxy de `/api` para `http://api:8000` (variável `API_URL`). Assim o
  cookie de sessão é same-origin e não há CORS.
- **Todo o estado persistente vive no PostgreSQL.** O cliente guarda apenas estado de UI.
- **Arranque:** o serviço `migrate` aplica `api/db/schema.sql` (idempotente) e sai com código 0.
  A API só arranca depois de `migrate` terminar; ao arrancar, `seedDatabase()` espera pelo schema
  (até 90 s) e semeia cursos, laboratórios, avaliações e a conta de demonstração.
- **Limite de corpo:** `express.json({ limit: '1mb' })` — a gravação da topologia inteira tem de
  caber neste limite.
- **Erros:** JSON inválido → 400 “Corpo do pedido inválido.”; erro não tratado → 500 “Erro interno
  no servidor.” (o detalhe fica no log do servidor).

### 2.3 Como executar

```bash
docker compose -f docker-compose.base44.yml up -d
# Abrir http://localhost:3000
```

Conta de demonstração (criada pelo seed, apenas se ainda não existir):

| Perfil | E-mail | Palavra-passe |
| --- | --- | --- |
| Estudante | `aluno@netlab.pt` | `netlab123` |

Não existe conta de professor de demonstração: o perfil é atribuído pela instituição com
`UPDATE users SET role = 'teacher' WHERE email = '…';`. O registo público cria **sempre**
estudantes (o campo `role` do corpo é ignorado), para impedir que qualquer cliente HTTP se torne
professor e leia submissões de terceiros.

Verificação rápida:

```bash
curl -s http://localhost:3000/api/health
# {"ok":true,"database":"up"}
```

---

## 3. Modelo de dados

Schema em `api/db/schema.sql`, reaplicado em cada arranque (usa `CREATE TABLE IF NOT EXISTS` e
`ALTER TABLE … ADD COLUMN IF NOT EXISTS`). As tabelas antigas `items`, `links` e `devices` são
removidas.

### 3.1 Utilizadores e sessões

**`users`**
- `id` serial PK, `name`, `email` único, `password_hash`, `role` (`student` | `teacher`, default
  `student`), `created_at`.

**`student_profiles`** (1:1 com `users`)
- `user_id` PK/FK, `level` (1–10), `xp`, `minutes_learning`.

**`sessions`**
- `id` (UUID aleatório) PK, `user_id` FK, `created_at`, `expires_at` (7 dias).

**`password_resets`**
- `token` PK, `user_id` FK, `expires_at` (1 hora), `used` boolean.

### 3.2 Laboratórios (projetos)

**`projects`**
- `id`, `user_id` (dono), `name`, `description`, `share_slug` (único, 12 hex), `share_enabled`,
  `created_at`, `updated_at`.

**`project_devices`**
- `id`, `project_id` FK (cascade), `name`, `type`, `x`/`y` (percentagem 5–95), `powered`, `config`
  (JSONB). Restrição `UNIQUE (project_id, name)` — nomes únicos dentro do projeto.

**`project_links`**
- `id`, `project_id`, `a_id`/`b_id` (FK para devices), `a_port`/`b_port`, `cable`.
- `CHECK (a_id <> b_id)` e `UNIQUE (project_id, a_id, b_id)` (não permite ligação duplicada).

**`project_annotations`**
- `id`, `project_id`, `text` (até 160 caracteres na gravação), `x`, `y`.

**`network_events`**
- Registo de atividade: `project_id` (pode ser nulo), `user_id`, `kind`
  (`project`, `lab`, `simulation`, `pdu`, `dhcp`, `practice`, `teacher`), `message`, `created_at`.

### 3.3 Aprendizagem

**`courses`** — `slug` único, `title`, `level` (1–5), `description`, `icon`.

**`lessons`** — `course_id`, `slug`, `title`, `minutes`, `position`, `summary`,
`content` JSONB (blocos), `quiz` JSONB (perguntas), `practice` JSONB (laboratório rápido),
`level`. Único por `(course_id, slug)`.

**`labs`** — `slug` único, `title`, `level`, `objective`, `brief`, `instructions` JSONB,
`starter` JSONB (topologia inicial), `checks` JSONB (critérios), `points` (máx. 20), `active`,
`created_by`, `created_at`.

**`lab_submissions`** — cada tentativa avaliada: `lab_id`, `user_id`, `project_id`, `score`,
`max_score`, `details` JSONB, `created_at`.

**`assessments`** — `course_id`, `slug` único, `title`, `questions` JSONB (com `answer` e
`explanation`).

**`assessment_attempts`** — `assessment_id`, `user_id`, `score`, `max_score`, `answers` JSONB
(detalhe por questão), `created_at`.

**`progress_records`**
- `user_id`, `kind` (`lesson` | `lab` | `assessment`), `ref_id`, `score`, `status`
  (`completed` | `in_progress`), `updated_at`.
- `UNIQUE (user_id, kind, ref_id)`; a nota guardada é sempre a **melhor** (`GREATEST`).

### 3.4 Relações principais

```
users 1─1 student_profiles
users 1─N sessions / password_resets
users 1─N projects 1─N project_devices
                    1─N project_links
                    1─N project_annotations
                    1─N network_events
courses 1─N lessons
courses 1─N assessments
labs 1─N lab_submissions
users 1─N progress_records (lesson | lab | assessment)
```

---

## 4. Autenticação, sessões e permissões

Ficheiro: `api/src/auth.js`.

### 4.1 Palavras-passe

- Hash: `scrypt` com salt aleatório de 16 bytes e chave de 64 bytes.
- Formato guardado: `scrypt$<salt hex>$<hash hex>`.
- Verificação com `crypto.timingSafeEqual` (comparação em tempo constante).

### 4.2 Sessões

- No login/registo é criado um token `crypto.randomUUID()`, guardado em `sessions` com validade de
  7 dias.
- Cookie: `nl_session=<token>; Path=/; HttpOnly; SameSite=Lax; Max-Age=604800`.
- `attachUser` corre em **todos** os pedidos: lê o cookie, junta `sessions` + `users` +
  `student_profiles`, valida a expiração (apaga sessões expiradas) e coloca `req.user` com
  `id, name, email, role, level, xp, minutesLearning`.
- Cookies malformados não derrubam o pedido: são ignorados.
- `requireAuth` → 401 se não houver sessão; `requireTeacher` → 401/403 conforme o caso.

### 4.3 Rotas de autenticação

| Método | Rota | Regras |
| --- | --- | --- |
| POST | `/api/auth/register` | Nome ≥ 2 caracteres; e-mail válido; palavra-passe ≥ 8; `role` forçado a `student`; 409 se o e-mail existir. Cria `student_profile` e um projeto inicial (“O meu primeiro laboratório”: PC0, PC1 e SW0) e já inicia sessão (201). |
| POST | `/api/auth/login` | E-mail normalizado para minúsculas; erro genérico “E-mail ou palavra-passe incorretos.” |
| POST | `/api/auth/logout` | Apaga a sessão e limpa o cookie. |
| GET | `/api/auth/me` | Devolve `{ user }` ou 401 `{ user: null }`. |
| POST | `/api/auth/forgot` | Se o e-mail não existir, devolve mensagem genérica (não revela). Se existir, cria token de 1 hora e **devolve-o na resposta** (`resetToken`), porque não há servidor de e-mail neste ambiente. |
| POST | `/api/auth/reset` | Token válido, não usado e não expirado; palavra-passe ≥ 8; atualiza o hash, marca o token como usado e apaga todas as sessões do utilizador. |
| PATCH | `/api/auth/profile` | Altera nome (se ≥ 2 caracteres) e/ou palavra-passe (se ≥ 8). Devolve o utilizador atualizado. |

---

## 5. Catálogo de equipamentos e cabos

Ficheiro: `api/src/catalog.js` (duplicado em `web/src/lib/catalog.js`; qualquer alteração tem de
ser feita nos dois).

### 5.1 Categorias — o que determina o comportamento

O motor decide pelo **tipo concreto** em alguns pontos, mas sobretudo pela **categoria**:

| Categoria | Tipos | Comportamento no motor |
| --- | --- | --- |
| `end` | pc, notebook, server, printer, ipphone, smartphone, tablet, ipcam, iot | Origem/destino. Decide local vs gateway pela máscara. Não encaminha tráfego de terceiros. |
| `switch` | switch, multilayer_switch, hub, repeater, bridge, controller | Camada 2: transparente ao IP. `switch`/`multilayer_switch` suportam VLANs; os restantes não. |
| `router` | router, modem, firewall, wireless_router | Camada 3: decide por tabela de rotas (connected + estáticas). |
| `ap` | access_point | Camada 2 + Wi‑Fi (SSID). Transparente ao IP. |

Notas:
- `multilayer_switch` tem `layer3: true` no catálogo, mas no motor atual comporta-se como switch
  (L2) para efeitos de caminho e VLANs.
- `wireless_router` é router (L3) e tem porta `Wlan0`.
- `server` é um `end` com serviços configuráveis.

### 5.2 Equipamentos (20) e portas

- **Finais com Ethernet:** `pc`, `server`, `printer`, `ipphone`, `ipcam` → `Eth0`.
- **Finais com wireless:** `smartphone`, `tablet`, `iot` → apenas `Wlan0`; `notebook` → `Eth0` +
  `Wlan0`.
- **Router:** 4 × `Gig0/0…Gig0/3`.
- **Switch / switch multicamada:** 24 × `Fa0/1…Fa0/24` + `Gig0/1`, `Gig0/2`.
- **Hub:** 4 portas `Port 1…4`.
- **Access point:** `Eth0` + `Wlan0`.
- **Modem:** 2 × `Gig0/0…1`; **firewall:** 4 × Gig; **router wireless:** 4 × Gig + `Wlan0`.
- **Repetidor:** `Eth0` + `Wlan0`; **bridge:** `Eth0` + `Eth1`; **controlador:** 4 portas.

Cada porta tem `name` (usado nos cabos/CLI, ex. `Gig0/0`) e `label` (nome completo, ex.
`GigabitEthernet0/0`). O `name` **não pode ser renomeado**: os cabos guardados referenciam-no.

### 5.3 Cabos

`straight` (Ethernet direto), `crossover` (cruzado), `fiber` (fibra), `serial`, `console`,
`wireless`. Regras validadas na API e no cliente:

- **wireless:** os dois equipamentos precisam de interface sem fios. A porta de rádio é
  **partilhada** — vários clientes usam a mesma `Wlan0` do AP/router; as portas de cobre continuam
  exclusivas.
- **serial:** só router ↔ router.
- **console:** um computador ligado a um equipamento de rede.
- **fiber:** não é permitida em hubs.
- Uma porta de cobre só pode ter um cabo; uma ligação duplicada entre os mesmos dois equipamentos
  devolve 409.

Cores/estilo no mapa: direto preto contínuo, cruzado azul tracejado, fibra laranja, serial
vermelho, consola azul-claro, wireless verde tracejado.

---

## 6. Configuração de um equipamento (JSON `config`)

Gerada por `defaultConfig(type)` (`api/src/engine/config.js`) e normalizada por
`normalizeConfig(type, raw)` antes de ser guardada.

```jsonc
{
  "hostname": "",
  "dns": "",
  "interfaces": [
    {
      "name": "Gig0/0",
      "ip": "192.168.1.1",
      "mask": "255.255.255.0",
      "gateway": "",
      "dhcp": false,
      "status": "up",          // "up" | "down" (shutdown)
      "vlan": 1,
      "mode": "access",        // "access" | "trunk"
      "trunkVlans": "",        // ex.: "10,20" ou "10-20" ou "all"
      "speed": "auto",
      "duplex": "auto",
      "wireless": false
    }
  ],
  "vlans": [{ "id": 1, "name": "default" }],
  "routes": [{ "network": "192.168.20.0", "mask": "255.255.255.0", "nextHop": "10.0.0.2" }],
  "services": {
    "dhcp": { "enabled": false, "pool": { "network": "", "mask": "", "start": "", "end": "", "gateway": "", "dns": "" } },
    "dns": { "enabled": false, "records": [{ "name": "www.netlab.local", "ip": "192.168.1.10" }] },
    "http": { "enabled": false },
    "https": { "enabled": false },
    "ftp": { "enabled": false },
    "email": { "enabled": false }
  },
  "wireless": { "ssid": "", "security": "wpa2", "password": "", "channel": 6 },
  "nat": false,
  "acl": [],
  "startup": null,
  "power": true,
  "cliInterface": "Gig0/0"   // acrescentado pela CLI: interface ativa da sessão
}
```

### 6.1 Normalização e validação

- A normalização garante todas as interfaces do catálogo (mesmo que o payload não as traga),
  preserva subinterfaces guardadas (router-on-a-stick) e aceita `ip` no formato `192.168.1.10/24`.
- Máscaras aceitam `255.255.255.0`, `24`, `/24` ou `192.168.1.10/24`. A validação exige **bits 1
  contíguos** e devolve mensagens pedagógicas (`maskError`).
- Regras (`validateConfig`):
  - IP válido; máscara obrigatória quando há IP; gateway válido; VLAN entre 1 e 4094.
  - Rotas: rede + máscara válidas e next-hop válido (se indicado).
  - Pool DHCP: todos os IPs preenchidos têm de ser válidos.
  - Registos DNS: nome e IP válidos.
- Avisos devolvidos ao cliente (`warningsFor`), sem bloquear a gravação:
  - DHCP ativo com pool incompleto;
  - DNS ativo sem registos;
  - router com apenas uma interface com IP;
  - trunk sem lista de VLANs (transporta todas).

### 6.2 O que é aplicado no motor e o que é apenas guardado

- **Aplicado:** IP, máscara, gateway, `status`, VLANs, trunks, rotas estáticas, DHCP, DNS,
  HTTP/HTTPS/FTP (existência do serviço), SSID/canal, `hostname`, `cliInterface`, `startup`.
- **Guardado/apresentado, mas sem efeito no encaminhamento simulado:** `nat`, `acl`, `speed`,
  `duplex`, `security`/`password` do Wi‑Fi (o SSID é o que conta), serviço `email` (não há
  protocolo de e-mail no PDU nem no navegador; `resolveService` conseguiria responder se fosse
  chamado com `service=email`).

---

## 7. O motor de simulação

Pasta `api/src/engine/`. É independente da interface: recebe dispositivos + cabos e devolve
resultados. Todos os endpoints de simulação carregam a topologia da base de dados, chamam o motor
e registam um evento.

### 7.1 Peças e responsabilidades

| Ficheiro | Responsabilidade |
| --- | --- |
| `ip.js` | Matemática IPv4: validação, octetos ↔ inteiro, rede/máscara, prefixo, sub-rede, MAC determinístico, jitter estável. |
| `config.js` | Configuração por omissão/normalização, interface primária/ativa, validação de cabos, portas livres. |
| `topology.js` | Grafo físico (adjacência), caminho L2, inspeção de segmento (energia/shutdown/SSID/VLAN), descoberta de hosts no domínio de difusão. |
| `ping.js` | Encaminhamento L3 completo, tabela de rotas, ARP/next-hop, ping e traceroute. |
| `pdu.js` | PDU simples/complexo, protocolos, TTL, tamanho, portas, camadas OSI. |
| `services.js` | DHCP (DORA), DNS, disponibilidade de serviços. |
| `cli.js` | Terminal de PC e CLI de router/switch com modos. |
| `netbot.js` | Interpretação de perguntas, sugestões de IP/máscara, diagnóstico e ações. |
| `evaluate.js` | Critérios dos laboratórios, pontuação 0–20, configuração inicial de laboratórios. |

### 7.2 Grafo e caminho de camada 2

`buildTopology(devices, links)`:
- normaliza cada dispositivo (config + `powered`);
- cria `byId` e `adjacency` (lista de arestas com `linkId`, `deviceId` vizinho, `port`,
  `peerPort`, `cable`);
- se um cabo não tiver porta, usa a primeira livre.

`l2Path(topology, from, to)` — BFS que só atravessa **switches e APs** (`isLanDevice`). Um
dispositivo final não repassa tráfego. Devolve a lista de IDs do caminho ou `null`.

`physicalPath` — BFS sem restrição de camada, usado só para mensagens de erro (“existe cabo, mas
não há caminho L2”).

`inspectSegment(topology, ids)` — valida cada segmento:
1. equipamento desligado → código `power`;
2. interface da aresta em `shutdown` → `link-down`;
3. cabo wireless cujo AP/router wireless não tem SSID → `wireless`;
4. em switches com VLANs, compara entrada e saída:
   - access ↔ access: VLANs têm de ser iguais;
   - access ↔ trunk: a VLAN do access tem de estar na lista permitida do trunk;
   - trunk ↔ trunk: interseção das listas (lista vazia/`all` = todas);
   - incompatível → código `vlan`, com mensagem a indicar as portas.

`findHostInLan(topology, startId, ip)` — procura um dispositivo com esse IP **dentro do domínio
L2 de origem** (atravessa switches/APs, não routers). É isto que faz um gateway inexistente
produzir “aponta para X, mas nenhum equipamento com esse IP está no segmento local” em vez de um
falso sucesso.

`l2Devices` / `lanHosts` — todos os equipamentos alcançáveis no domínio de difusão (usados por
DHCP, DNS, serviços e `arp -a`); `lanHosts` devolve IP, máscara e MAC dos hosts com IP ativo e
caminho sem problemas.

### 7.3 Endereçamento e rotas (L3)

`routingTable(device)`:
- **connected:** interfaces com IP + máscara válidos e `status != down`;
- **static:** rotas com rede/máscara válidas.

`lookupRoute(device, dstIp)`:
- reúne todas as rotas cujo `networkOf(dstIp, mask) === network`;
- escolhe a de **maior prefixo** (longest prefix match); em empate, **connected** ganha à estática.

`decide(topology, device, dstIp)`:

- **Dispositivo final (`end`)**
  1. escolhe a primeira interface com IP ativo; se só houver uma interface com IP em `shutdown`,
     devolve `link-down` com sugestão `no shutdown`;
  2. sem IP → `no-ip`;
  3. IP/máscara inválidos → `ip` / `mask`;
  4. se o destino está na mesma sub-rede **segundo a máscara da origem** → `local`;
  5. se o gateway é o próprio IP → `gateway`;
  6. sem gateway válido → `gateway` (“destino noutra rede, mas não tem gateway padrão”);
  7. caso contrário → `nextHop = gateway`.

- **Router / firewall / modem**
  1. procura rota; se não houver, mas existir uma interface com IP na rede de destino que está em
     `shutdown`, devolve `link-down` (diagnóstico mais preciso do que “falta de rota”);
  2. sem rota → `route`;
  3. rota connected → `local`;
  4. estática sem next-hop válido → `route`;
  5. estática → `nextHop`.

### 7.4 Algoritmo do ping (`simulatePing`)

Assinatura: `simulatePing(devices, links, fromId, toId)`. Limite `MAX_HOPS = 18`.

1. Constrói a topologia e valida origem/destino (existem, são diferentes, estão ligados).
2. Verifica energia (`power`), existência de caminho físico (`no-cable`).
3. Valida IP/máscara da origem e do destino (`no-ip`, `ip`, `mask`).
4. Ciclo de encaminhamento:
   - `decide()` para o dispositivo atual;
   - **local:** calcula `l2Path` até ao destino, valida o segmento, junta o caminho, registra
     eventos (“recebe o quadro em X e encaminha pela porta Y”, “devolve Echo Reply”);
   - **next-hop:** procura o dispositivo com esse IP no domínio L2 (`findHostInLan`). Se não
     existir → `gateway`. Se criar ciclo → `loop`. Valida o segmento até ao vizinho e continua;
   - em cada salto L3, regista “consulta a tabela de rotas e encaminha para X”.
5. Se o caminho não chegar ao destino → `ttl` (“limite de saltos atingido”).
6. Métricas:
   - `latencyMs = 1 + stableJitter(origem, destino) + min(nº routers, 3)`, com
     `stableJitter = ((fromId*37 + toId*91) % 3) + 1`;
   - `ttl = 128 - max(0, nº routers - 1)`;
   - `arp` = hosts visíveis no segmento de origem.
7. Devolve:
   - `ok`, `protocol: 'ICMP'`, `path` (IDs na ordem), `returnPath` (invertido), `hops`
     (`deviceId`, `name`, `action`, `nextHop`), `events` (com `deviceId`, `level`
     `info|ok|erro`, `text`), `latencyMs`, `ttl`, `packet` (IP/MAC origem/destino, TTL, estado,
     next-hop), `arp`, `summary` (“Resposta de IP: tempo=Xms TTL=Y”), `routeLabel`;
   - em falha: `ok: false`, `code`, `reason`, `hint`, `events`, `hops`, `path`.

**Códigos de falha:** `not-found`, `same-device`, `power`, `no-cable`, `no-ip`, `ip`, `mask`,
`gateway`, `link-down`, `vlan`, `wireless`, `route`, `subnet`, `loop`, `ttl`.

**`simulateTraceroute`** reutiliza o ping e filtra switches/APs do caminho, produzindo hops L3 com
nome, IP e latência (`1 + jitter + índice`).

### 7.5 PDU (`simulatePdu`)

Pedido: `{ from, to, kind: 'simple' | 'complex', protocol, ttl, size, sequence, srcPort,
dstPort, hostname }`.

- Protocolos: `icmp` (Echo Request), `http` (TCP 80), `https` (TCP 443), `ftp` (TCP 21),
  `dns` (UDP 53).
- Limites: TTL 1–255 (omissão 128), tamanho 32–1500 (omissão 64 ICMP / 512 outros), sequência
  0–9999, porta origem 1024–65535 (omissão 1025), porta destino conforme protocolo.
- **O caminho é sempre calculado pelo `simulatePing`.** Se o ping falhar, o PDU falha com o mesmo
  código e eventos.
- **PDU complexo:** se `ttl <= nº de routers`, expira no router correspondente
  (`ICMP Time Exceeded`), devolvendo o último salto.
- **Destino:** valida o serviço pedido no equipamento de destino:
  - DNS: serviço ativo? o registo existe? (NXDOMAIN se não);
  - HTTP/HTTPS/FTP: o serviço está ativo no destino?
  - ICMP: resposta imediata.
- Devolve `packet` (protocolo, tipo, IP/MAC, TTL, tamanho, sequência, portas, hostname) e
  `layers` (7 Aplicação, 4 Transporte, 3 Rede, 2 Ligação de dados, 1 Física), com detalhe textual
  por camada e os tipos de cabo do caminho.

### 7.6 DHCP (`requestDhcp`)

1. O cliente tem de estar ligado e ter interface (prefere a wireless).
2. Procura, **no domínio de difusão do cliente**, um dispositivo com `services.dhcp.enabled` e
   pool válida (rede/máscara/start/end coerentes e dentro da rede).
3. Valida que `start` e `gateway` pertencem à rede do pool.
4. Escolhe o **primeiro IP livre** entre `start` e `end`, ignorando o gateway e todos os IPs já
   usados na topologia.
5. Devolve os quatro eventos DORA (Discover, Offer, Request, ACK), a lease (IP, máscara, gateway,
   DNS, servidor, duração 24h), a configuração atualizada e a interface usada.
6. A API grava a configuração do cliente (o endereço não desaparece ao fechar o diálogo). No
   terminal, `ipconfig /renew` aplica a lease à sessão da CLI e a API persiste-a.

### 7.7 DNS e serviços

- **DNS (`resolveDns`):** procura no domínio de difusão um servidor com `dns.enabled`; procura o
  registo pelo nome (case-insensitive). Sem servidor → erro com sugestão; sem registo → NXDOMAIN.
  Devolve nome, IP, servidor, IP/MAC do cliente e eventos.
- **Serviços (`resolveService`):** usado pelo navegador simulado. Encontra no domínio de difusão
  um dispositivo com `services[service].enabled` cujo `hostname` (ou nome) coincide com o pedido,
  ou cujo registo DNS aponta para o seu IP. Devolve `{ ok, service, server, content }`.

### 7.8 CLI e terminal

**Terminal de PC** (`runPcTerminal`) — comandos:
- `ipconfig`, `ipconfig /all`, `ipconfig /renew` (DHCP);
- `ping <IP>` (4 respostas, estatísticas), `tracert <IP>`, `nslookup <nome>`, `arp -a`, `cls`,
  `help`/`?`.

**CLI de rede** (`runCli`) — modos e prompt:
- `user` → `nome>`;
- `priv` → `nome#` (`enable`);
- `config` → `nome(config)#` (`configure terminal`);
- `config-if` → `nome(config-if)#` (`interface NOME`).

Comandos suportados: `enable`, `disable`, `configure terminal`, `hostname`, `interface`,
`ip address IP MASCARA`, `shutdown` / `no shutdown`, `switchport mode access|trunk`,
`switchport access vlan N`, `ip route REDE MASCARA NEXT`, `ip nat inside|outside`,
`show ip interface brief`, `show ip route`, `show vlan brief`, `show mac address-table`,
`show interfaces`, `show running-config`, `show startup-config`, `ping`, `write memory`, `end`,
`exit`, `help`/`?`.

Detalhes importantes:
- O modo e a interface ativa fazem parte da configuração guardada (`cliInterface`), para que
  `interface Gig0/0` seguido de `ip address` funcione em pedidos HTTP separados.
- `write memory` guarda um instantâneo em `config.startup` (hostname, interfaces, rotas, VLANs,
  data) — `show startup-config` lê esse instantâneo.
- Hub, bridge, repetidor e controlador não têm CLI configurável (mensagem a indicar o painel).
- `ping` na CLI procura um equipamento com esse IP e usa o motor real.

### 7.9 NETBOT (`answerNetbot`)

Não é um modelo de linguagem: é um interpretador determinístico de intenções, com dados reais da
topologia.

**Resolução do alvo:** nome de equipamento mencionado na pergunta (o mais longo primeiro) →
`selectedDeviceId` (equipamento selecionado no mapa) → “esta máquina/este PC” (primeiro `end`).

**Intenções, por ordem:**
1. **Diagnóstico** (`porque`, `falha`, `não consigo`, `erro`, `problema`): escolhe dois
   equipamentos finais (os dois mencionados na pergunta, ou o alvo + outro final, ou os dois
   primeiros), corre um ping real entre eles e devolve o problema mais importante, a causa
   pedagógica, como corrigir, um exemplo de configuração e a lista de outros equipamentos sem IP.
2. **Pedido de IP** (“dá-me um IP para o PC0”): sugere IP/máscara/gateway/DNS com base na rede
   real do segmento; se não houver contexto, usa `192.168.1.0/24`; evita IPs usados e o gateway.
   Devolve uma **ação** `applyAddress` que só é aplicada quando o utilizador clica em “Aplicar
   configuração”.
3. **Máscara para um IP concreto:** usa a máscara por classe histórica, mostra rede/host e a
   gama de endereços.
4. **Configurar dois computadores:** calcula dois IPs livres na mesma rede e devolve duas ações.
5. **DHCP:** indica o servidor e o pool reais, ou explica como montar o serviço; nunca finge que
   há DHCP.
6. **DNS:** mostra servidor e registos reais.
7. **VLANs:** lista VLANs e portas por switch, ou explica como criar.
8. **Rotas/routers:** mostra interfaces com IP e rotas de cada router.
9. **Conceito** (máscara, sub-rede, CIDR, classes): explicação curta.
10. **Sem intenção reconhecida:** pergunta curta, sem inventar relatório.

Cada resposta traz `suggestions` (perguntas seguintes) e, quando aplicável, `actions`
(`applyAddress` com `deviceId`, `deviceName`, `interface`, `ip`, `mask`, `gateway`, `dns`).

### 7.10 Avaliação de laboratórios (`evaluateLab`)

Cada laboratório tem `checks` com `type`, `label`, `weight` e parâmetros. Critérios suportados:

| Tipo | O que verifica |
| --- | --- |
| `minDevices` | Nº mínimo de equipamentos (opcionalmente por categoria). |
| `minType` | Nº mínimo de equipamentos de certos tipos. |
| `allConnected` | Nenhum equipamento sem cabo. |
| `allEndHaveIp` | Todos os `end` têm IP ativo. |
| `mask` | Todos os `end` usam a máscara indicada. |
| `sameSubnetEnds` | Todos os `end` na mesma sub-rede. |
| `differentSubnets` | Pelo menos duas sub-redes entre os `end`. |
| `pingAll` | Todos os pares de `end` comunicam (ping real). |
| `crossNetworkPing` | Todos os pares em redes diferentes comunicam. |
| `pingBlocked` | Pelo menos um par **não** comunica (isolamento por VLAN). |
| `vlanCount` | Nº mínimo de VLANs no switch mais configurado. |
| `portsInVlan` | Existe pelo menos uma porta access na VLAN indicada. |
| `serviceEnabled` | Existe um dispositivo com o serviço ativo. |
| `dhcpClients` | Nº mínimo de clientes com IP obtido por DHCP. |
| `routeCount` | Nº mínimo de rotas estáticas somadas nos routers. |
| `wirelessConfigured` | Existe AP/router wireless com SSID. |

**Pontuação:** `score = (peso dos critérios passados / peso total) × points`, arredondado a uma
casa decimal. `points` por omissão 20 (máx. 20). `passed = todos os critérios passaram`.
Devolve também `checks` (com `detail`/`hint`), `errors` e `recommendations`.

Ao avaliar, a API:
- grava uma submissão em `lab_submissions`;
- atualiza `progress_records` (`lab`), guardando a melhor nota e o estado
  `completed`/`in_progress`;
- soma XP (`round(score × 5)`) e 5 minutos ao perfil.

### 7.11 Configuração inicial de laboratórios (`starterConfig`)

Converte a especificação de um laboratório (`starter.devices`) numa configuração completa:
IP/máscara/gateway, DHCP, hostname, serviços, SSID, rotas, VLANs, VLAN por porta e interfaces
extra. É usado ao criar um projeto a partir de um laboratório, de uma prática de lição e nos
projetos semeados.

---

## 8. API REST

Prefixo `/api`. Autenticação por cookie de sessão. Respostas de erro: `{ error: "mensagem" }`.
`204` em eliminações.

### 8.1 Saúde

| Método | Rota | Auth | Descrição |
| --- | --- | --- | --- |
| GET | `/api/health` | — | `SELECT 1`; `{ ok, database }`; 503 se a BD falhar. |
| GET | `/api/public/documentacao` | — | Devolve o `DOCUMENTACAO_NETLAB_ACADEMY.md` como `text/markdown`. Com `?download=1` envia `Content-Disposition: attachment`. **Público** (sem sessão). |

### 8.2 Autenticação

Ver secção 4.3.

### 8.3 Projetos e topologia

| Método | Rota | Descrição / regras |
| --- | --- | --- |
| GET | `/api/projects` | Projetos do utilizador, com `device_count` e `link_count`, ordenados por `updated_at`. |
| POST | `/api/projects` | Cria projeto (`name` por omissão “Novo laboratório”); `template: 'lan'` cria SW0 + PC0 + PC1 ligados. Regista evento. |
| POST | `/api/projects/from-lab/:labId` | Cria projeto a partir do `starter` do laboratório ativo; nome por omissão = título do lab. |
| GET | `/api/projects/shared/:slug` | **Público.** Projeto com `share_enabled`; devolve projeto + topologia. |
| GET | `/api/projects/:id` | Projeto + `devices`, `links`, `annotations`. Dono ou professor. |
| PATCH | `/api/projects/:id` | Altera nome/descrição (nome não pode ficar vazio). |
| DELETE | `/api/projects/:id` | Elimina (cascata em devices/links/anotações/eventos). |
| POST | `/api/projects/:id/duplicate` | Cópia completa (“(cópia)”), com novos IDs e cabos remapeados. |
| POST | `/api/projects/:id/share` | `{ enabled }`; gera `share_slug` (12 hex) na primeira vez e reutiliza-o. |
| POST | `/api/projects/:id/devices` | Cria equipamento; nome único (409); posição 5–95; config por omissão. |
| POST | `/api/projects/:id/devices/:deviceId/duplicate` | Duplica com nome automático e +6% de deslocamento. |
| PATCH | `/api/projects/:id/devices/:deviceId` | Nome, posição, `powered`, `config` (validada e normalizada). Devolve `warnings`. |
| DELETE | `/api/projects/:id/devices/:deviceId` | Elimina equipamento (cabos em cascata). |
| POST | `/api/projects/:id/links` | `{ a, b, cable, aPort?, bPort? }`; valida tipo de cabo, portas, duplicados, wireless/serial. Escolhe portas livres no servidor quando não vêm no payload. |
| PATCH | `/api/projects/:id/links/:linkId` | Altera o tipo de cabo. |
| DELETE | `/api/projects/:id/links/:linkId` | Remove cabo. |
| POST | `/api/projects/:id/annotations` | Cria anotação (`text` até 160). |
| PATCH | `/api/projects/:id/annotations/:annotationId` | Altera texto/posição. |
| DELETE | `/api/projects/:id/annotations/:annotationId` | Remove. |
| PUT | `/api/projects/:id/topology` | **Gravação integral** (ver 8.4). |
| GET | `/api/projects/:id/events` | Últimos 40 eventos do projeto. |

### 8.4 Gravação integral da topologia

`PUT /api/projects/:id/topology` com `{ devices, links, annotations }`.

Lógica:
1. Valida todos os dispositivos (tipo conhecido, nome obrigatório e único, config válida).
2. Abre transação e faz `SELECT … FOR UPDATE` sobre o projeto — **serializa gravações
   simultâneas** (sem isto, dois pedidos inseriam nomes iguais e o segundo falhava com `23505`).
3. Remove primeiro os dispositivos que saíram (permite reutilizar nomes ao renomear/desfazer).
4. Atualiza os existentes e insere os novos (`id` negativo/ausente = novo); constrói um mapa
   `id do cliente → id real`.
5. Remove os que sobraram.
6. Apaga todos os cabos e volta a inseri-los, remapeando IDs e reatribuindo portas livres
   (`pickPort`); a porta wireless é partilhada.
7. Substitui todas as anotações.
8. Atualiza `updated_at`, faz commit e devolve a topologia final.

É esta operação que torna o desfazer/refazer simples: o cliente guarda instantâneos completos
(máx. 40) e reenvia-os.

### 8.5 Simulação

| Método | Rota | Corpo | Descrição |
| --- | --- | --- | --- |
| POST | `/api/projects/:id/ping` | `{ from, to, mode? }` | `mode: 'traceroute'` para tracert; regista evento. |
| POST | `/api/projects/:id/pdu` | `{ from, to, kind, protocol, ttl, size, sequence, srcPort, dstPort, hostname }` | PDU simples/complexo. |
| POST | `/api/projects/:id/dhcp/:deviceId` | — | Processo DORA; grava a config do cliente se tiver sucesso. |
| POST | `/api/projects/:id/dns` | `{ deviceId, name }` | Resolução DNS. |
| POST | `/api/projects/:id/service` | `{ deviceId, hostname, service }` | Serviço HTTP/HTTPS/FTP/DNS. |
| POST | `/api/projects/:id/cli` | `{ deviceId, command, mode }` | Executa CLI/terminal; grava a config se mudou. |
| POST | `/api/projects/:id/netbot` | `{ question, selectedDeviceId }` | Resposta + sugestões + ações. |
| POST | `/api/projects/:id/labs/:labId/verify` | — | Avalia, grava submissão/progresso/XP. |

### 8.6 Aprendizagem

| Método | Rota | Descrição |
| --- | --- | --- |
| GET | `/api/dashboard` | Estatísticas do aluno (projetos, exercícios, progresso, minutos, nível, XP, lições, avaliações, média, etapa), laboratórios recomendados (10) e últimas 5 submissões. |
| GET | `/api/courses` | Cursos com nº de lições e lições concluídas. |
| GET | `/api/courses/:slug` | Curso + lições (com `completed`) + avaliações. |
| POST | `/api/lessons/:id/complete` | Marca lição concluída; só na primeira vez soma XP (`minutes × 2`) e minutos. |
| POST | `/api/lessons/:id/practice` | Cria projeto a partir de `lesson.practice.starter`; devolve passos. |
| GET | `/api/labs` | Laboratórios ativos com melhor nota e estado. |
| GET | `/api/labs/:id` | Detalhe de um laboratório. |
| GET | `/api/assessments` | Avaliações com nº de questões e melhor nota. |
| GET | `/api/assessments/:id` | Perguntas **sem** respostas nem explicações. |
| POST | `/api/assessments/:id/submit` | `{ answers }`; exige todas respondidas; corrige no servidor, devolve nota 0–20, acertos e detalhe com explicações; grava tentativa, progresso e XP (`round(score × 10)`). |

### 8.7 Área do professor (só `teacher`)

| Método | Rota | Descrição |
| --- | --- | --- |
| GET | `/api/teacher/students` | Estudantes com nível, projetos, labs feitos, média e minutos. |
| GET | `/api/teacher/submissions` | Últimas 50 submissões (aluno, lab, projeto, nota, data). |
| POST | `/api/teacher/labs` | Publica exercício: título ≥ 3, objetivo ≥ 5, nível 1–5, pontos 1–20, instruções, `starter`, `checks` (por omissão `allConnected`). Gera slug único com timestamp. |
| DELETE | `/api/teacher/labs/:id` | Desativa (`active = false`), não apaga. |

---

## 9. Frontend

### 9.1 Estrutura

- `web/src/App.jsx` — gate de autenticação e rotas.
- `web/src/lib/router.jsx` — router mínimo com `pushState`, `Link` e `useRouter`.
- `web/src/lib/auth.jsx` — contexto de sessão (`me`, `login`, `register`, `logout`, `refresh`).
- `web/src/lib/api.js` — cliente HTTP (`credentials: 'same-origin'`, erros com `status`).
- `web/src/pages/` — páginas.
- `web/src/components/` — `Layout`, `ui`, ícones.
- `web/src/components/sim/` — simulador.
- `web/src/lib/catalog.js`, `topology.js`, `osi.js`, `deviceTypes.js` — dados e utilitários do
  cliente (cópia da lógica de máscaras, MAC, portas e estado de ligação para feedback imediato).

### 9.2 Rotas

| Rota | Página | Notas |
| --- | --- | --- |
| `/` | Dashboard | Estatísticas, atalhos, labs recomendados, últimas avaliações. |
| `/simulador` | Simulador (novo/vazio) | Cria projeto ao colocar o primeiro equipamento. |
| `/simulador/:id` | Simulador | `?lab=ID` ativa o modo de laboratório (instruções + Avaliar). |
| `/projetos` | Projetos | Lista, criar, abrir, renomear, duplicar, partilhar, eliminar. |
| `/cursos` | Cursos | Progressão Iniciante→Avançado; módulo seguinte bloqueado até 50% do anterior (com opção de abrir mesmo assim). |
| `/cursos/:slug` | Detalhe do curso | Lições expansíveis, blocos, teste rápido, prática, ligação à avaliação. |
| `/laboratorios` | Exercícios | Lista, instruções em modal, iniciar, melhor nota. |
| `/avaliacoes` | Avaliações | Testes 0–20, correção no servidor, repetição. |
| `/desafio-osi` | Jogo OSI | 4 níveis (Ordem, Funções, Protocolos, Diagnóstico), cronómetro opcional. |
| `/ajuda` | Ajuda | Guia do simulador, cabos, comandos, NETBOT, glossário, aviso educativo. |
| `/perfil` | Perfil | Nome, palavra-passe, nível, XP, métricas. |
| `/professor` | Professor | Só `teacher` (verificado também no servidor). |
| `/partilhar/:slug` | Projeto partilhado | **Público**, antes do gate; vista de leitura. |
| `/documentacao` | Documentação técnica | **Público**, antes do gate; lê `GET /api/public/documentacao` e tem ligação de download do Markdown. |

### 9.3 Fluxo de autenticação no cliente

1. `AuthProvider` chama `GET /api/auth/me` ao carregar.
2. Sem sessão → `AuthPage` (login, registo, recuperação com código mostrado na resposta).
3. Com sessão → `Layout` (barra superior + tabbar inferior no telemóvel) e a rota pedida.
4. `POST /api/auth/logout` limpa a sessão e volta ao login.

### 9.4 Simulador — área de trabalho

Estado principal em `SimulatorPage.jsx`:

- **Ferramentas:** Selecionar, Navegar (pan), Equipamento (biblioteca), Cabo, Apagar
  (equipamento/cabo/anotação), Anotação.
- **Barra:** desfazer/refazer, zoom (−/+/repor, 0,6×–1,8×), grelha, organização automática,
  exportar PNG (relatório com cabeçalho, topologia com portas e tabela de endereçamento),
  exportar JSON (backup completo), abrir projeto, guardar (estado automático).
- **Modos:** Editor, Simulação (ping/tracert), PDU.
- **Biblioteca:** grupos “Dispositivos finais”, “Equipamentos de rede”, “Dispositivos adicionais”.
- **Mapa (`Workspace`):** SVG; posições em percentagem (5–95); arrastar com Pointer Events
  (`touch-action: none`, limiar de 6 px entre toque e arrasto); roda do rato faz zoom no cursor;
  dois dedos fazem pinch-zoom; arrastar o fundo desloca o cenário.
- **Painel lateral:** configuração do equipamento, centro de simulação, PDU ou NETBOT; pode ser
  recolhido (`sim__body--no-palette` / `sim__body--no-side`) e o mapa reenquadra-se.
- **Telemóvel:** a barra de ferramentas passa a doca fixa no fundo, a tabbar do shell esconde-se
  em `/simulador`, a biblioteca abre em folha inferior e os painéis em bottom sheet. O modal de
  configuração alinha ao topo para não sair do ecrã.

**Estados e ações:**
- Clicar num equipamento seleciona-o; duplo clique (ou o botão **Configurar** no painel lateral)
  abre a configuração; o painel mostra IP, portas, vizinhos e estado.
- Estados de ligação calculados no cliente (`linkState`): ligado (verde), interface desligada
  (vermelho), equipamento desligado (cinza), router sem IP na porta (âmbar tracejado), wireless
  sem SSID (vermelho).
- Ponto do equipamento só fica verde se tiver pelo menos um cabo.
- Gravação: cada mutação produz um instantâneo, chama `PUT /topology` e substitui o estado pelo
  que o servidor devolve; em erro, repõe o estado anterior e mostra a mensagem.
- Desfazer/refazer: pilhas de instantâneos (máx. 40), reenvio integral ao servidor.

### 9.5 Diálogo de configuração (`DeviceDialog`)

Separadores por tipo:

| Tipo | Separadores |
| --- | --- |
| `server` | Serviços, Desktop, Interfaces, Terminal, Navegador |
| Outros `end` | Desktop, Terminal, Navegador |
| `access_point` | Wireless, Interfaces, Terminal |
| `switch` / `multilayer_switch` | Interfaces, VLANs, Tabela MAC, Terminal |
| `router` / `firewall` / `modem` | Interfaces, Rotas, Terminal |
| `wireless_router` | Interfaces, Rotas, Wireless, Terminal |
| Restantes | Interfaces |

- **Desktop:** IP, máscara (campo + seletor CIDR + pré-visualização “Rede/host”), gateway, DNS,
  botão “Obter IP por DHCP” (mostra o log DORA).
- **Interfaces:** estado (ligada/sem cabo/admin down), IP, máscara, gateway, DHCP, velocidade,
  duplex, `shutdown`.
- **VLANs:** criar/editar VLANs (1–4094), modo access/trunk e lista de VLANs permitidas.
- **Rotas:** rede, máscara, next-hop.
- **Serviços:** DHCP (pool), DNS (registos nome→IP), HTTP, HTTPS, FTP, e-mail.
- **Wireless:** SSID, segurança (WPA2/WPA3), palavra-passe, canal.
- **Tabela MAC:** MAC por interface, porta e equipamento do outro lado.
- **Terminal:** ver 7.8.
- **Navegador:** URL `http(s)://` ou `ftp://`; chama `POST /service` e mostra a página simulada
  ou o erro.
- Guardar chama `PATCH /devices/:id`; avisos são mostrados como toast.

### 9.6 Simulação, PDU e NETBOT na UI

- **Centro de simulação:** origem/destino (só equipamentos com IP), Ping/Tracert, executar,
  reproduzir/pausar, passo, reiniciar, velocidade 0,5×–3×, barra de saltos, cartão do pacote
  (abre detalhes), lista de eventos (parciais conforme o passo), “Onde parou” em falha.
- **PDU:** alternar simples/complexo; origem/destino; protocolo; TTL, tamanho, sequência, portas,
  hostname; resultado com estado, pacote e camadas OSI; animação do pacote no mapa.
- **NETBOT:** painel de conversa com histórico, sugestões rápidas, contexto do equipamento
  selecionado e botão “Aplicar configuração” (aplica as ações `applyAddress` à topologia e grava
  com `PUT /topology`, com validação do servidor).

### 9.7 Partilha

`POST /projects/:id/share` ativa/desativa. A vista `/partilhar/:slug` é pública e só de leitura:
mostra topologia, cabos, anotações e IPs, sem permitir edição; o botão principal leva ao login.

---

## 10. Regras de negócio e fórmulas

### 10.1 XP, nível, minutos

- **Lição concluída (1.ª vez):** `xp += minutes × 2`, `minutes_learning += minutes`.
- **Laboratório avaliado (cada avaliação):** `xp += round(score × 5)`, `+5 minutos`.
- **Avaliação submetida (cada tentativa):** `xp += round(score × 10)`, `+10 minutos`.
- **Nível:** `min(10, 1 + floor(xp / 400))`.
- O nível mostrado no perfil usa a mesma fórmula a partir do XP atual.

### 10.2 Progresso e etapa

- `progresso = atividades concluídas / total de atividades × 100` (arredondado), onde o total é
  lições + laboratórios ativos + avaliações.
- **Etapa** (dashboard): ≥ 29 lições = Avançado; ≥ 15 = Intermédio; ≥ 5 = Básico; senão Iniciante.
- **Progressão nos cursos:** a barra usa a percentagem de lições concluídas; o módulo seguinte
  fica bloqueado até o anterior ter ≥ 50% (com opção “abrir mesmo assim”).
- **Notas:** laboratórios e avaliações na escala 0–20. A melhor nota é a que fica guardada. Na
  UI, laboratório com melhor nota ≥ 12 aparece a verde; avaliação ≥ 10 aparece a verde.

### 10.3 Avaliações

- Correção exclusivamente no servidor; as respostas corretas e explicações nunca são enviadas
  antes da submissão.
- `score = round(acertos / total × 20 × 10) / 10`.
- É obrigatório responder a todas as questões.
- Cada tentativa é registada; o progresso guarda a melhor nota.

### 10.4 Laboratórios

- `score = round(peso_passado / peso_total × points × 10) / 10`; `points` por omissão 20.
- `passed` só quando **todos** os critérios passam; caso contrário o progresso fica
  `in_progress` com a nota parcial.
- Cada avaliação cria uma submissão visível ao professor.

---

## 11. Fluxos ponta a ponta

### 11.1 Aluno faz um laboratório

1. `/laboratorios` → “Iniciar laboratório” → `POST /projects/from-lab/:id` cria o projeto com a
   topologia inicial e abre `/simulador/:projectId?lab=:labId`.
2. O aluno configura equipamentos; cada alteração grava a topologia completa.
3. “Avaliar” → `POST /projects/:id/labs/:labId/verify` → o motor corre os critérios sobre o
   estado real → nota, detalhes e sugestões.
4. A nota entra em `lab_submissions` e `progress_records`; XP e minutos são somados.

### 11.2 Aluno estuda uma lição

1. `/cursos/:slug` abre a primeira lição não concluída.
2. Lê os blocos (texto, listas, notas, passos, código).
3. Responde ao teste rápido; só com todas as respostas certas pode marcar como concluída.
4. “Praticar no simulador” → `POST /lessons/:id/practice` cria um projeto com a topologia da
   prática e abre o simulador.
5. Concluir a lição soma XP/minutos e atualiza o progresso.

### 11.3 Professor publica um exercício

1. `/professor` → “Criar exercício”.
2. Escolhe título, objetivo, nível, pontos, instruções, topologia inicial (vazia, direta ou LAN)
   e critérios (ligado, IPs, mesma sub-rede, ping, cross-network, VLANs, DHCP, DNS).
3. `POST /teacher/labs` publica; o exercício aparece imediatamente em `/laboratorios`.
4. Pode desativá-lo (soft delete) em “Exercícios publicados”.

### 11.4 Partilha de um projeto

1. `/projetos` → “Partilhar” → `POST /projects/:id/share { enabled: true }` gera slug.
2. Qualquer pessoa abre `/partilhar/:slug` e vê a topologia em modo de leitura.
3. “Parar partilha” desativa o acesso público (o slug mantém-se para reativação).

---

## 12. Currículo e conteúdo (versão atual)

> Nota: o `README.md` antigo fala em “5 cursos (15 lições)” e “3 avaliações”; o código atual tem
> **40 lições** e **5 avaliações**. O README deve ser corrigido.

### 12.1 Módulos (5 cursos, 40 lições)

| Módulo | Lições | Tema |
| --- | --- | --- |
| 1 — Introdução às redes | 9 | O que é uma rede, LAN/WAN, Internet/Intranet, topologias. |
| 2 — Conhecer os equipamentos | 10 | Computador, switch, router, cabos, placa de rede, hub, access point, modem, firewall, servidor. |
| 3 — Endereçamento IP do zero | 8 | IP, classes, máscara, rede/host, gateway, DNS, DHCP. |
| 4 — Modelo OSI | 8 | Visão geral + as 7 camadas. |
| 5 — Construção de redes práticas | 5 | Ligar dois PCs, LAN, switch/router/IP, DHCP+DNS, duas redes. |

Cada lição tem: `summary`, `minutes`, blocos de conteúdo (`text`, `list`, `note`, `steps`,
`code`), `quiz` (com `answer` e `explanation`) e, na maioria, `practice` (título, objetivo,
passos e topologia inicial).

### 12.2 Avaliações (5)

Uma por módulo, com questões de escolha múltipla, resposta correta e explicação. Corrigidas no
servidor, 0–20 valores, repetíveis.

### 12.3 Laboratórios (10)

| # | Laboratório | Foco |
| --- | --- | --- |
| 1 | Primeira rede | Dois PCs, mesma sub-rede, ping. |
| 2 | Rede com switch | Quatro PCs + switch. |
| 3 | Rede com router | Duas sub-redes + router. |
| 4 | Servidor DHCP | Pool, DORA, clientes com lease. |
| 5 | Servidor DNS | Registos e `nslookup`. |
| 6 | VLANs | Duas VLANs e isolamento. |
| 7 | Escritório completo | LAN + servidor + impressora + router. |
| 8 | Rede Wi-Fi | AP/router wireless, SSID, clientes. |
| 9 | Routing estático | Dois routers, rotas, comunicação entre redes. |
| 10 | Servidor web | HTTP ativo e navegador simulado. |

Cada laboratório define topologia inicial, instruções, critérios com pesos e pontuação máxima
(20 por omissão).

### 12.4 Jogo DESAFIO OSI

Quatro níveis:
1. **Ordem** — arrastar as 7 camadas para a torre (topo→base).
2. **Funções** — associar funções/equipamentos às camadas.
3. **Protocolos** — associar protocolos às camadas.
4. **Diagnóstico** — quiz de escolha múltipla (7 camadas como opções).

Cada acerto vale 10 pontos; cada erro explica a camada correta e porquê. Funciona com arrastar ou
tocar (bloco → posição), com cronómetro opcional e melhor pontuação por nível na sessão.

---

## 13. Limitações conhecidas e decisões de projeto

1. **Sem serviços externos.** A recuperação de palavra-passe devolve o código na resposta; não há
   envio de e-mail. Não há IA externa: o NETBOT é baseado em regras.
2. **NAT e ACL são guardados, mas não influenciam o encaminhamento.** `ip nat inside|outside`
   atualiza `config.nat` e `natRole`; `acl` existe na configuração, mas o motor não filtra por
   ACL. O laboratório de firewall, se for criado, teria de implementar essa lógica.
3. **Serviço de e-mail** existe na configuração, mas não há protocolo de e-mail no PDU nem botão
   no navegador; `resolveService` responderia se fosse chamado com `service=email`.
4. **Velocidade/duplex** são apenas informativos; não afetam a latência.
5. **Wi‑Fi:** a segurança/palavra-passe não é validada; o que conta é existir SSID. A porta de
   rádio é partilhada por todos os clientes.
6. **Multilayer switch** não encaminha L3 no motor atual.
7. **Avaliação de laboratórios:** cada submissão soma XP e minutos, mesmo que a nota não melhore
   (o progresso guarda a melhor nota, mas o XP é cumulativo por tentativa).
8. **Topologia em percentagem (5–95)** para servir telemóvel e computador; a “planta” tem largura
   mínima de 1180 px para permitir topologias grandes.
9. **Gravação integral** da topologia: simples e robusta para desfazer/refazer, mas reenvia tudo
   a cada alteração (dentro do limite de 1 MB).
10. **Cópia do catálogo** em `api/src/catalog.js` e `web/src/lib/catalog.js` — têm de ser
    mantidas em sincronia.
11. **Conta de professor** não é criada pelo seed; é atribuída na base de dados pela instituição.
12. **Sessões** duram 7 dias e são apagadas ao redefinir a palavra-passe.

---

## 14. Estado de implementação — o que está pronto e o que falta

Esta secção separa o que **existe e funciona hoje no código** do que **não existe** ou está
apenas guardado sem efeito prático. Resulta da leitura do código da versão documentada
(commit `4721b87`). O repositório **não tem suíte de testes automatizados nem pipeline de CI**,
por isso não há resultados de testes automáticos a citar; as verificações descritas em
`AGENTS.md` foram feitas manualmente, com `curl` e scripts Node pontuais no contentor `api`.

### 14.1 Implementado e funcional

| Área | O que existe |
| --- | --- |
| Autenticação | Registo, login, logout, recuperação e alteração de palavra-passe; sessões em base de dados com cookie HttpOnly; scrypt; registo força sempre `student`. |
| Perfil | Nome, palavra-passe, nível, XP e métricas de progresso. |
| Projetos | Criar, listar, abrir, renomear, apagar; gravação integral da topologia; desfazer/refazer; partilha pública por `slug` em `/partilhar/:slug`. |
| Editor de topologias | 20 equipamentos, 6 tipos de cabo, arrastar com pointer events, zoom/pan/pinch, painel de configuração, validação de portas e cabos. |
| Configuração | IP/máscara/gateway, VLANs e trunks, rotas estáticas, DHCP/DNS/HTTP/HTTPS/FTP, Wi‑Fi (SSID/canal/segurança), interfaces administrativamente `up`/`down`. |
| Motor de simulação | Grafo físico e L2, VLANs por switch do caminho, tabela de rotas com longest prefix match, ARP/next-hop, ping, tracert, PDU simples e complexo, DHCP (DORA), DNS e serviços. |
| CLI e terminal | Modos e comandos estilo IOS (`show ip route`, `interface`, `ip address`, `no shutdown`, `ip route`, `write memory`…), estado da sessão guardado (`cliInterface`). |
| NETBOT | Diagnóstico determinístico por intenções, com explicação e sugestão; aplica configurações só depois do clique em “Aplicar”. |
| Aprendizagem | 5 cursos / 40 lições, 10 laboratórios avaliados automaticamente (0–20), 5 avaliações corrigidas no servidor, progresso, XP e nível. |
| Jogo | DESAFIO OSI com 4 níveis. |
| Área do professor | Listagem de alunos, submissões e criação/edição de exercícios, com verificação de permissão no servidor. |
| Exportação | Relatório PNG da topologia e exportação JSON do laboratório. |
| Documentação pública | Página `/documentacao` (sem autenticação) e ficheiro Markdown servido por `GET /api/public/documentacao`. |

### 14.2 Não implementado ou apenas parcial

| Tema | Situação real |
| --- | --- |
| **Testes automatizados e CI** | Não existem. Não há ficheiros de teste nem pipeline; qualquer alteração é validada manualmente. |
| **Limitação de tentativas (rate limiting)** | Não existe no login, registo ou recuperação de palavra-passe. |
| **Envio de e-mail** | Não há servidor de e-mail. A recuperação de palavra-passe devolve o código na própria resposta HTTP. |
| **NAT** | `ip nat inside/outside` é guardado em `config.nat`/`natRole`, mas o motor **não traduz endereços**; não afeta o encaminhamento. |
| **ACL** | O campo `config.acl` existe, mas **não é aplicado** pelo motor: nenhum pacote é filtrado. |
| **Serviço de e-mail na simulação** | Existe na configuração, mas não há protocolo de e-mail no PDU nem botão no navegador simulado. |
| **Multilayer switch** | Não encaminha L3 no motor atual. |
| **Segurança Wi‑Fi** | A palavra-passe/segurança não é validada; só a existência de SSID conta. |
| **Velocidade/duplex** | Apenas informativos; não alteram latência nem débito. |
| **Emulação real de equipamentos** | Não existe: nenhum sistema operativo de fabricante é executado; tudo é calculado a partir da topologia. |
| **XP por tentativa** | Cada submissão de laboratório soma XP e minutos, mesmo que a nota não melhore (o progresso guarda a melhor nota). |
| **Catálogo de equipamentos** | Duplicado em `api/src/catalog.js` e `web/src/lib/catalog.js`; tem de ser mantido em sincronia à mão. |
| **Conta de professor** | Não é criada pelo seed; o perfil é atribuído diretamente na base de dados pela instituição. |
| **Idioma** | Apenas português de Portugal; não há camada de internacionalização. |
| **Observabilidade** | Apenas `console.log`/`console.error`; não há métricas, tracing nem alertas. |
| **Cópias de segurança** | Não há rotina de backup da base de dados no projeto. |

### 14.3 Recomendações, por prioridade

1. **Testes do motor.** O motor (`api/src/engine`) é determinístico e não depende da base de
   dados; uma suíte com Node + `node:test` cobriria IP, VLANs, rotas, DHCP, PDU e avaliação, e
   permitiria um pipeline de CI mínimo.
2. **Rate limiting** no login, registo e recuperação, para travar ataques de força bruta.
3. **Envio real de e-mail** para a recuperação de palavra-passe, substituindo a devolução do
   código na resposta.
4. **ACL e NAT no motor**, abrindo caminho ao laboratório de firewall que o produto já sugere.
5. **Catálogo único.** Extrair o catálogo para um pacote partilhado entre `api` e `web`, evitando
   divergências.
6. **XP apenas na melhoria de nota**, ou um limite por laboratório, para não premiar tentativas
   repetidas.
7. **Encaminhamento L3 no multilayer switch** e validação da segurança Wi‑Fi.
8. **Backup da base de dados** e um endpoint de exportação administrativa.
9. **Observabilidade mínima**: registo estruturado e um endpoint de estado já existe
   (`/api/health`); métricas seriam o passo seguinte.

---

## 15. Glossário rápido

- **LAN / WAN:** rede local / rede de longa distância.
- **IP / máscara:** identidade lógica e divisão rede/host.
- **Gateway:** router que permite sair da sub-rede local.
- **ARP:** descoberta do MAC de um IP no segmento local.
- **VLAN / trunk:** separação lógica de redes num switch / porta que transporta várias VLANs.
- **DHCP / DORA:** atribuição automática de IP / Discover-Offer-Request-Ack.
- **DNS:** tradução nome → IP.
- **PDU:** unidade de dados de protocolo; no simulador, pacote simples (ICMP) ou complexo
  (HTTP/HTTPS/FTP/DNS) com detalhe por camada.
- **NETBOT:** assistente determinístico que analisa a topologia real.
- **L2 / L3:** camada de ligação de dados (MAC, switches) / camada de rede (IP, routers).

---

## 16. Resumo mínimo para colar como contexto

> NETLAB ACADEMY é uma plataforma educativa de redes (React 18 + Vite no frontend, Express +
> PostgreSQL no backend, Docker Compose, sem serviços externos). O aluno constrói topologias com
> 20 tipos de equipamento e 6 tipos de cabo, configura IP/máscara/gateway, VLANs/trunks, rotas
> estáticas, DHCP/DNS/HTTP/HTTPS/FTP e Wi‑Fi, e testa com ping/tracert, PDU simples/complexo,
> terminal de PC e CLI estilo IOS. Todo o resultado é calculado no servidor por um motor
> determinístico (`api/src/engine`): grafo físico, caminho L2, tabela de rotas com longest prefix
> match, ARP/next-hop, inspeção de VLANs/shutdown/SSID, DHCP DORA, DNS, serviços e diagnóstico com
> explicação e sugestão para cada falha. A aprendizagem inclui 5 módulos (40 lições), 10
> laboratórios avaliados automaticamente em 0–20 por critérios ponderados sobre o estado real, 5
> avaliações corrigidas no servidor, XP/nível (nível = 1 + XP/400, máx. 10) e o jogo DESAFIO OSI.
> A autenticação usa sessões em base de dados com cookie HttpOnly e scrypt; o registo cria sempre
> estudantes; professores são atribuídos na base de dados. Projetos guardam dispositivos, cabos,
> anotações e configurações; a gravação é integral (`PUT /topology`) com transação e bloqueio, o
> que suporta desfazer/refazer. Há partilha pública de projetos em `/partilhar/:slug`. O NETBOT
> responde por intenções (IP, máscara, diagnóstico, DHCP, DNS, VLANs, rotas) e só aplica
> configurações depois de o utilizador clicar em “Aplicar”.
