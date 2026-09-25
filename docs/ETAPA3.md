# Etapa 3 — Autenticação e usuários

Objetivo: permitir entrar no sistema e gerenciar usuários, com as permissões por
perfil funcionando. É a primeira etapa com regras de negócio e com rotas reais.

Leia antes o `CLAUDE.md` e, se precisar do detalhe do modelo, o
`docs/ANALISE_BACKEND.md`.

## Bibliotecas

Duas novas, ambas já aprovadas: `argon2-cffi` e `PyJWT`. Acrescente as duas ao
`backend/requirements.txt`. Nenhuma outra biblioteca pode ser adicionada.

## Arquivos a criar

| Arquivo | Conteúdo |
|---|---|
| `app/seguranca/__init__.py` | pacote |
| `app/seguranca/senha.py` | gerar e conferir hash Argon2id |
| `app/seguranca/token.py` | criar e ler o JWT |
| `app/seguranca/acesso.py` | dependências do FastAPI que entregam o usuário logado |
| `app/modulos/usuarios/repositorio.py` | `RepositorioUsuario` |
| `app/modulos/usuarios/servico.py` | `ServicoUsuario` |
| `app/modulos/usuarios/schemas.py` | schemas do Pydantic |
| `app/modulos/usuarios/router.py` | rotas de usuário |
| `app/modulos/auth/servico.py` | `ServicoAutenticacao` |
| `app/modulos/auth/schemas.py` | schemas de login |
| `app/modulos/auth/router.py` | rota de login |
| `app/criar_admin.py` | comando de terminal que cria o primeiro usuário |
| `tests/test_usuarios.py` | testes da etapa |

Altere também `app/config.py`, `app/main.py` (registrar os routers),
`backend/.env.example` e `backend/requirements.txt`.

## Configuração nova

| Variável | Padrão | Observação |
|---|---|---|
| `JWT_SEGREDO` | vazio | Chave que assina o token. Obrigatória quando `AMBIENTE=producao`. Em desenvolvimento, sem valor definido, gere uma chave aleatória na inicialização e avise no log que os tokens caem a cada reinício |
| `JWT_EXPIRACAO_MINUTOS` | 60 | Precisa ser um número maior que zero |

O `.env.example` ganha as duas, com valores de exemplo, nunca reais.

## Senha

**Regra aprovada pelo Erick:** mínimo de **10 caracteres**, com pelo menos uma letra
maiúscula, uma minúscula, um número e um caractere especial.

- A validação acontece no schema do Pydantic, com mensagem clara dizendo o que falta.
- O hash usa **Argon2id**, pelo `argon2-cffi`, com os parâmetros padrão da biblioteca.
- A senha em texto **nunca** aparece em log, mensagem de erro ou resposta da API.
- Ao conferir a senha no login, se a biblioteca indicar que o hash precisa ser
  refeito (`check_needs_rehash`), grave o hash novo. É barato e mantém a segurança em
  dia quando os parâmetros mudarem.

## Token

- JWT assinado com HS256, validade dada por `JWT_EXPIRACAO_MINUTOS`.
- Conteúdo: identificador do usuário (`sub`), momento de emissão e de expiração.
  **Não coloque perfil, nome ou e-mail dentro do token**: o backend relê o usuário no
  banco a cada requisição, e assim uma mudança de permissão ou uma desativação valem
  na hora.
- Enviado pelo cliente no cabeçalho `Authorization: Bearer <token>`.
- Token ausente, inválido ou vencido resulta em `NaoAutenticado` (401).
- Não existe refresh token nesta versão. Vencendo, o usuário entra de novo.

## Dependências de acesso

Em `app/seguranca/acesso.py`:

- `usuario_atual`: lê o cabeçalho, valida o token, carrega o usuário no banco, confere
  `ativo` e devolve um `UsuarioLogado`. Usuário inativo recebe 401.
- `usuario_administrativo`: usa a anterior e exige `acesso_administrativo`, senão 403.

O IP da requisição também deve chegar ao serviço, para a auditoria.

## Regras de negócio

**Login** (`POST /api/auth/login`, corpo com `email` e `senha`):
1. O e-mail é comparado em minúsculas.
2. E-mail inexistente, senha errada ou usuário inativo devolvem **a mesma** resposta:
   401 com "E-mail ou senha inválidos.". Não diga qual dos dois falhou, para não
   confirmar quem tem conta no sistema.
3. Sucesso grava auditoria `login`; falha grava `login_falho`, com `usuario_id` quando
   o e-mail existir e nulo quando não existir.
4. A resposta traz o token, o tipo, quando expira e os dados básicos do usuário.

**Usuários:**
- Criar, listar, ver, alterar, desativar e reativar exigem `acesso_administrativo`.
- O perfil `psicologo` exige CRP, e os demais perfis não podem ter CRP.
- O perfil `administrador` exige `acesso_administrativo` verdadeiro.
- E-mail é gravado em minúsculas, e repetido devolve 409.
- **Ninguém é excluído**: existe desativar e reativar.
- Alterar usuário usa controle otimista por `atualizado_em`.
- `GET /api/usuarios/eu` devolve os dados do próprio usuário logado, sem exigir acesso
  administrativo.
- `POST /api/usuarios/eu/senha` troca a própria senha, informando a senha atual. Senha
  atual errada devolve 401.
- `POST /api/usuarios/{id}/senha` permite que o administrador redefina a senha de
  alguém, sem pedir a senha atual.
- Nenhuma resposta da API inclui `senha_hash`.

**Auditoria:** grave `criar` e `editar` na entidade `usuario`, sempre na mesma
transação da operação. Desativar e reativar contam como `editar`.

## Rotas

| Método e caminho | Quem pode | O que faz |
|---|---|---|
| `POST /api/auth/login` | qualquer um | Entra no sistema |
| `GET /api/usuarios/eu` | autenticado | Dados do próprio usuário |
| `POST /api/usuarios/eu/senha` | autenticado | Troca a própria senha |
| `GET /api/usuarios` | acesso administrativo | Lista, com filtro opcional por `ativo` e por `perfil` |
| `POST /api/usuarios` | acesso administrativo | Cria usuário |
| `GET /api/usuarios/{id}` | acesso administrativo | Detalhe |
| `PATCH /api/usuarios/{id}` | acesso administrativo | Altera nome, e-mail, perfil, CRP e acesso administrativo |
| `POST /api/usuarios/{id}/desativar` | acesso administrativo | Desativa |
| `POST /api/usuarios/{id}/reativar` | acesso administrativo | Reativa |
| `POST /api/usuarios/{id}/senha` | acesso administrativo | Redefine a senha de alguém |

## Comando do primeiro administrador

`python -m app.criar_admin`, executado dentro de `backend`.

- Pergunta nome, e-mail, perfil, CRP quando for psicólogo, e a senha, escondendo a
  digitação.
- Cria o usuário com `acesso_administrativo = true`.
- Grava auditoria `criar` na entidade `usuario`, com o próprio usuário criado como
  autor, já que não existe outro.
- Recusa rodar se já existir algum usuário com acesso administrativo, explicando que a
  criação deve seguir pela API.

## Testes

No mínimo, além de manter os 42 já existentes passando:

**Senha:** aceita uma senha válida; recusa cada caso isolado, ou seja, com menos de 10 caracteres,
sem maiúscula, sem minúscula, sem número e sem caractere especial; o hash gerado é
diferente da senha; a conferência aceita a correta e recusa a errada.

**Token:** o token criado é lido de volta com o mesmo usuário; token vencido é
recusado; token adulterado é recusado; token assinado com outro segredo é recusado.

**Login:** entra com credencial certa; recusa senha errada, e-mail inexistente e
usuário inativo, sempre com a mesma mensagem; grava `login` no sucesso e `login_falho`
na falha, com e sem `usuario_id`.

**Acesso:** requisição sem token dá 401; com token inválido dá 401; usuário desativado
depois de receber o token dá 401 na próxima chamada; usuário sem acesso administrativo
recebe 403 nas rotas de gestão.

**Usuários:** cria com sucesso; recusa e-mail repetido com 409; recusa psicólogo sem
CRP e não psicólogo com CRP; grava e-mail em minúsculas; lista e filtra; altera com
controle otimista, e devolve 409 quando o `atualizado_em` não bate; desativa e reativa;
troca a própria senha, recusando senha atual errada; `senha_hash` nunca aparece nas
respostas; a auditoria registra criação e alteração.

Ao terminar, rode `pytest -v` e informe o resultado.

## Pontos que precisam de decisão do Erick

Se algum destes aparecer durante a implementação, pergunte antes de decidir:

1. Impedir que um usuário desative a si mesmo ou remova o próprio acesso
   administrativo. Evita o sistema ficar sem administrador, mas é uma regra nova, que
   ainda não foi aprovada.
2. Limitar tentativas de login. Ficou fora desta etapa por decisão do Erick.
