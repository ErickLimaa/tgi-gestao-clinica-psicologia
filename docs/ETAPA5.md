# Etapa 5 — Pacientes e responsáveis legais

Objetivo: cadastrar pacientes e, quando for o caso, seus responsáveis legais.
É a última peça que falta antes da agenda.

Leia antes o `CLAUDE.md` e, se precisar do detalhe do modelo, o
`docs/ANALISE_BACKEND.md`.

## Bibliotecas

**Nenhuma biblioteca nova.**

## O que o banco já garante

Não reimplemente estas regras, apenas traduza o erro:

| Tabela | Restrição | Garantia |
|---|---|---|
| `paciente` | `uq_paciente_cpf` | CPF não se repete, quando informado |
| `paciente` | `ck_paciente_cpf_formato` | CPF com exatamente 11 dígitos |
| `paciente` | `ck_paciente_textos` | nenhum texto em branco |
| `paciente` | `ck_paciente_valor` | valor da sessão não negativo |
| `paciente` | `ck_paciente_inativacao` | `ativo` e `inativado_em` sempre coerentes |
| `paciente` | `ck_paciente_contato_emergencia` | nome e telefone de emergência juntos, ou nenhum dos dois |
| `responsavel_legal` | `uq_responsavel_legal_paciente_cpf` | o mesmo CPF não se repete para o mesmo paciente |
| `responsavel_legal` | `ck_responsavel_legal_vinculo` | vínculo em `mae`, `pai`, `tutor`, `curador` ou `outro` |
| `responsavel_legal` | `ck_responsavel_legal_cpf_formato` | CPF com 11 dígitos |

**O que o banco não garante**, e por isso é trabalho desta etapa: exigir
responsável para menor de idade, conferir o dígito verificador do CPF e
controlar a desativação de paciente com agenda aberta.

Observe que o **CPF é opcional** nas duas tabelas. Não o torne obrigatório.

## Arquivos a criar

| Arquivo | Conteúdo |
|---|---|
| `app/modulos/pacientes/__init__.py` | pacote |
| `app/modulos/pacientes/cpf.py` | limpeza e conferência do dígito verificador |
| `app/modulos/pacientes/repositorio.py` | `RepositorioPaciente` e `RepositorioResponsavelLegal` |
| `app/modulos/pacientes/servico.py` | `ServicoPaciente` |
| `app/modulos/pacientes/schemas.py` | schemas do Pydantic |
| `app/modulos/pacientes/router.py` | rotas |
| `tests/test_pacientes.py` | testes da etapa |

Paciente e responsável legal formam **um único módulo**, com dois repositórios
e um serviço, como foi feito na Etapa 4.

## Arquivos a alterar

| Arquivo | Alteração |
|---|---|
| `app/main.py` | registrar o router, versão `0.5.0` |
| `app/config.py` | acrescentar `VALIDAR_DIGITO_CPF` |
| `backend/.env.example` | a variável nova, com valor `false` |
| `app/erros_banco.py` | conferir as mensagens das restrições da tabela; acrescentar as que faltarem |
| `CLAUDE.md` | registrar D-E5-1 a D-E5-4 e marcar a Etapa 5 |
| `docs/PLANO_BACKEND.md` | registrar a Etapa 5 e as decisões |
| `backend/README.md` | etapa atual e a pasta nova na árvore |

## Decisões aprovadas pelo Erick nesta etapa

**D-E5-1. Menor de idade exige responsável legal no próprio cadastro.** A rota
de criação aceita, no mesmo corpo, os dados do paciente e uma lista de
responsáveis. Se o paciente for menor de dezoito anos e a lista vier vazia, a
requisição é recusada com `RegraViolada` (422) e mensagem clara. Paciente e
responsáveis são gravados na **mesma transação**, então nunca existe menor sem
responsável, nem responsável órfão.

A idade é calculada a partir de `data_nascimento`, comparando com a data de
hoje no fuso configurado. Maior de idade pode ter responsável, porque existe o
vínculo `curador`, então não recuse.

Consequências que também precisam valer:
- alterar `data_nascimento` de modo que o paciente passe a ser menor, sem que
  exista responsável cadastrado, é recusado;
- excluir o último responsável de um paciente menor é recusado.

**D-E5-2. Qualquer usuário autenticado lê o cadastro de qualquer paciente.**
Nome, contato e CPF são dados cadastrais, não clínicos, e a secretária precisa
deles para agendar. A escrita também é liberada para qualquer autenticado, já
que cadastrar paciente é tarefa administrativa. O acesso clínico continua
restrito ao psicólogo responsável e só aparece na Etapa 7.

**D-E5-3. Não se desativa paciente com agendamento futuro em aberto.** Antes de
desativar, o serviço conta os agendamentos do paciente com início no futuro e
status `agendado` ou `confirmado`. Havendo algum, responde `Conflito` (409)
informando a quantidade, para que a agenda seja resolvida antes.

A consulta toca a tabela `agendamento`, cujo módulo só nasce na Etapa 6. Por
isso, coloque o método de contagem no `RepositorioPaciente` por enquanto, com um
comentário dizendo que ele se muda para o `RepositorioAgendamento` na Etapa 6.

**D-E5-4. O dígito verificador do CPF é implementado, testado e desligado por
padrão.** O `cpf.py` traz duas funções: uma que remove pontuação e deixa só
dígitos, e outra que confere o dígito verificador. As duas são testadas nesta
etapa, com CPFs válidos e inválidos.

A conferência do dígito é ligada pela variável `VALIDAR_DIGITO_CPF`, que nasce
com valor `false`. Desligada, vale só a regra do banco, de onze dígitos, o que
permite usar números inventados nos testes e na montagem da demonstração.
Ligada, um CPF com dígito errado é recusado com 422.

**Não deixe a função comentada no código.** Código comentado não roda, não é
testado e envelhece. A variável de ambiente faz o mesmo papel com segurança, e
trocar uma linha do `.env` na apresentação é mais simples do que editar código.

## Regras de negócio

**Paciente:**
- `nome_completo`, `data_nascimento` e `telefone` são obrigatórios. Os demais
  campos são opcionais.
- Texto opcional que chegar vazio vira `NULL`, como manda a regra 7 do
  `CLAUDE.md`.
- O CPF é gravado apenas com dígitos, sem ponto nem traço. A limpeza é do
  backend; a interface que formate.
- CPF repetido devolve 409.
- `data_nascimento` no futuro é recusada com 422.
- Alterar usa controle otimista por `atualizado_em`.
- **Paciente nunca é excluído.** Existem desativar e reativar, que gravam
  `ativo` e `inativado_em` juntos, para respeitar o `CHECK` do banco.
- Reativar não tem restrição.

**Responsável legal:**
- `nome`, `telefone` e `vinculo` são obrigatórios; CPF e
  `autorizacao_atendimento_em` são opcionais.
- Um paciente pode ter mais de um responsável, por exemplo mãe e pai.
- O mesmo CPF repetido para o mesmo paciente devolve 409.
- Alterar usa controle otimista.
- Excluir é exclusão real, como no bloco de horário, e fica registrada na
  auditoria. A única trava é a da D-E5-1, sobre o último responsável de um
  menor.

**Listagem:** filtro opcional por `ativo` e busca opcional por nome ou CPF. A
busca por nome deve usar `lower(nome_completo)` com comparação por início do
texto, para aproveitar o índice `ix_paciente_nome_completo` que já existe. A
busca por CPF é exata, depois de limpar a pontuação. Ordene por nome.

**Auditoria**, sempre na mesma transação:

| Operação | Ação | Entidade |
|---|---|---|
| Paciente criado | `criar` | `paciente` |
| Paciente alterado, desativado ou reativado | `editar` | `paciente` |
| Responsável criado junto com o paciente, ou depois | `criar` | `responsavel_legal` |
| Responsável alterado | `editar` | `responsavel_legal` |
| Responsável excluído | `excluir` | `responsavel_legal` |

Os dois nomes de entidade já constam do `CHECK` de `log_auditoria`.

## Rotas

| Método e caminho | Quem pode | O que faz |
|---|---|---|
| `GET /api/pacientes` | autenticado | Lista, com filtro por `ativo` e busca por nome ou CPF |
| `POST /api/pacientes` | autenticado | Cria paciente, com responsáveis quando houver |
| `GET /api/pacientes/{id}` | autenticado | Detalhe, já com os responsáveis |
| `PATCH /api/pacientes/{id}` | autenticado | Altera os dados cadastrais |
| `POST /api/pacientes/{id}/desativar` | autenticado | Desativa |
| `POST /api/pacientes/{id}/reativar` | autenticado | Reativa |
| `GET /api/pacientes/{id}/responsaveis` | autenticado | Lista os responsáveis |
| `POST /api/pacientes/{id}/responsaveis` | autenticado | Acrescenta um responsável |
| `PATCH /api/responsaveis/{id}` | autenticado | Altera um responsável |
| `DELETE /api/responsaveis/{id}` | autenticado | Exclui um responsável |

Nas duas últimas, o serviço carrega o responsável, descobre de qual paciente ele
é e só então segue.

## Testes

No mínimo, além de manter os 156 já existentes passando:

**CPF:** a limpeza remove ponto e traço e mantém os dígitos; a conferência
aceita CPFs válidos e recusa dígito verificador errado; com
`VALIDAR_DIGITO_CPF` desligada, um CPF de onze dígitos com dígito inválido é
aceito; ligada, é recusado com 422.

**Paciente:** cria com o mínimo de campos; cria com todos; CPF repetido dá 409;
CPF com menos de onze dígitos dá 422; data de nascimento no futuro dá 422; o
CPF é gravado só com dígitos; texto opcional vazio vira `NULL`; contato de
emergência pela metade dá 422; alterar com `atualizado_em` desatualizado dá 409;
paciente inexistente dá 404.

**Menor de idade:** criar menor sem responsável dá 422; criar menor com
responsável funciona e grava os dois; criar maior sem responsável funciona;
criar maior com responsável funciona; alterar a data de nascimento tornando o
paciente menor, sem responsável, dá 422; excluir o último responsável de um
menor dá 409, e de um maior funciona.

**Desativação:** desativa e grava `inativado_em`; reativa e limpa o campo;
desativar com agendamento futuro em aberto dá 409; agendamento cancelado ou já
realizado não impede a desativação.

**Responsáveis:** cria; vínculo fora da lista dá 422; mesmo CPF duas vezes no
mesmo paciente dá 409; o mesmo CPF em pacientes diferentes é aceito; altera com
controle otimista; exclui e grava auditoria.

**Listagem:** filtra por `ativo`; busca por início do nome, ignorando
maiúsculas; busca por CPF com e sem pontuação; vem ordenada por nome.

**Auditoria:** registra criação, alteração e exclusão nas duas entidades.

Ao terminar, rode `pytest -v` e informe o resultado.

## Pontos que precisam de decisão do Erick

Se algum destes aparecer durante a implementação, pergunte antes de decidir:

1. Restringir quem pode desativar paciente, por exemplo só quem tem acesso
   administrativo. Hoje a D-E5-2 libera para qualquer autenticado.
2. Exigir `autorizacao_atendimento_em` do responsável de um menor. O campo
   existe e é opcional no banco, e não há regra definida sobre ele.
3. Idade mínima ou máxima para cadastro. Não existe regra.
