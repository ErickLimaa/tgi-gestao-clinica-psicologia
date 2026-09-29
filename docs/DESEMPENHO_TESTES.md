# Desempenho da suíte de testes

Sistema de Gestão para Clínicas de Psicologia (TGI) · 29/09/2026

Investigação de por que a suíte de 235 testes levava cerca de 18 minutos, com as
medições, as correções aprovadas e o resultado. As medições usaram
`time.perf_counter()` em volta de conexão, comando SQL, commit, hash Argon2 e
requisição HTTP, separadas pelas fases `setup`, `call` e `teardown` do pytest.

## Ambientes medidos

| Banco | Onde | Ida e volta de um `SELECT 1` | Abrir conexão |
|---|---|---|---|
| Remoto | alwaysdata, PostgreSQL em Linux | 206 ms | 1,27 s |
| Local | PostgreSQL 17.11 no Windows 11, mesma máquina | 0,11 ms | 0,16 a 0,18 s |

No Windows cada conexão cria um processo novo no servidor, por isso abrir conexão
local ainda custa cerca de 170 ms. O endereço (`localhost`, `127.0.0.1` ou `::1`)
não faz diferença.

## Antes da correção

| | Remoto | Local |
|---|---|---|
| Tempo da suíte | 18min20s | 7min16s |
| Maior responsável | rede: 2 467 idas e voltas (640 s) e 344 conexões (437 s), 98,8% do total | `TRUNCATE` da limpeza no `teardown`: 338,8 s, 78% do total |

### Custo da limpeza entre testes, no banco local

| Forma de limpar as 15 tabelas | Tempo por teste |
|---|---|
| `TRUNCATE` das 15, com `RESTART IDENTITY CASCADE` (original) | 1 725 ms |
| `TRUNCATE` das 4 tabelas protegidas por gatilho + `DELETE` das outras 11 (adotada) | 506 ms |
| `TRUNCATE` só de `log_auditoria` + `DELETE` das outras 14 | 183 ms |
| `DELETE` nas 15 | falha: o gatilho de `log_auditoria` recusa `DELETE` |

O custo do `TRUNCATE` não muda com `synchronous_commit = off`: ele vem de recriar os
arquivos de tabelas, índices e sequências, lento no Windows. No servidor remoto, em
Linux, o mesmo `TRUNCATE` levava 0,45 s.

## Anatomia de um `POST /api/usuarios`

Criação de um psicólogo por um administrador, com o app já aquecido.

| Etapa | Local | Remoto |
|---|---|---|
| Busca do usuário logado (`SELECT`, com o `BEGIN`) | 9,5 ms | 428 ms |
| Hash Argon2id da senha | 76 ms | 73 ms |
| `INSERT` em `usuario` | 3,0 ms | 215 ms |
| `INSERT` em `log_auditoria` (usuário) | 18,0 ms | 215 ms |
| `SELECT` da configuração de atendimento | 6,0 ms | 214 ms |
| `INSERT` em `configuracao_atendimento` | 6,2 ms | 217 ms |
| `INSERT` em `log_auditoria` (configuração) | 0,5 ms | 215 ms |
| `COMMIT` | 2,3 ms | 213 ms |
| FastAPI, Pydantic, JWT, JSON e cliente de teste | 11 ms | 13 ms |
| **Total** | **133 ms** | **1 802 ms** |

No local, o hash é mais da metade da requisição. No remoto, cada comando custa uma
ida e volta de cerca de 214 ms, e a rede passa a ser 95% do tempo.

## Correções aprovadas

1. **Limpeza:** `TRUNCATE` só de `log_auditoria`, `sessao_adendo`,
   `prontuario_encerramento` e `sessao`, as tabelas cujos gatilhos recusam
   `DELETE`, e `DELETE FROM` nas outras 11, tudo num único comando
   (`tests/conftest.py`). `sessao` entra desde já, embora ainda vazia, porque o
   gatilho recusa excluir sessão finalizada, e a limpeza quebraria na Etapa 7.
2. **Hash de teste:** o hash de `SENHA` é calculado uma vez em
   `tests/test_usuarios.py` para os usuários gravados direto no banco. Os testes
   de senha e as requisições à API continuam gerando hash de verdade.

Descartadas: desligar os gatilhos com `session_replication_role` (exige
superusuário, funciona só no local) e reaproveitar conexões entre testes (arrisca
vazar estado de um teste para outro).

## Depois da correção

| | Remoto | Local |
|---|---|---|
| Tempo da suíte | 18min05s (antes: 18min20s) | 3min02s (antes: 7min16s) |
| Hashes Argon2 na suíte | 15 (antes: 204) | 15 (antes: 204) |

No remoto o ganho é pequeno porque o tempo continua dominado pela rede: as
correções atacaram o custo do `TRUNCATE` no Windows e o hash, e não as idas e
voltas nem a abertura de conexão.

O banco local é o padrão no desenvolvimento. O remoto fica para uma rodada de
confirmação antes de fechar cada etapa.
