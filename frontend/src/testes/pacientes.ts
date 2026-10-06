// Pacientes e responsáveis de exemplo para os testes das telas de pacientes.
// Os dados são inventados.

import type { PacienteDetalhe, Responsavel } from "../api/tipos";

/** Hoje nos testes: 06/10/2026 ao meio-dia na clínica. */
export const AGORA_TESTE = new Date("2026-10-06T15:00:00Z");

export const MAE: Responsavel = {
  id: "bbbbbbbb-0000-0000-0000-000000000001",
  paciente_id: "aaaaaaaa-0000-0000-0000-000000000002",
  nome: "Carla Pereira",
  cpf: "98765432100",
  telefone: "(11) 98888-1111",
  vinculo: "mae",
  autorizacao_atendimento_em: "2026-09-01",
  criado_em: "2026-09-01T10:00:00-03:00",
  atualizado_em: "2026-09-01T10:00:00-03:00",
};

export const ADULTO: PacienteDetalhe = {
  id: "aaaaaaaa-0000-0000-0000-000000000001",
  nome_completo: "Maria Souza",
  nome_social: null,
  data_nascimento: "1990-03-15",
  cpf: "12345678909",
  telefone: "(11) 99999-0000",
  email: "maria@exemplo.com",
  contato_emergencia_nome: null,
  contato_emergencia_telefone: null,
  valor_sessao_acordado: "150.00",
  ativo: true,
  inativado_em: null,
  criado_em: "2026-09-01T10:00:00-03:00",
  atualizado_em: "2026-09-01T10:00:00-03:00",
  responsaveis: [],
};

export const MENOR: PacienteDetalhe = {
  ...ADULTO,
  id: "aaaaaaaa-0000-0000-0000-000000000002",
  nome_completo: "João Pereira",
  data_nascimento: "2015-05-03",
  cpf: null,
  email: null,
  valor_sessao_acordado: null,
  responsaveis: [MAE],
};

export const COM_NOME_SOCIAL: PacienteDetalhe = {
  ...ADULTO,
  id: "aaaaaaaa-0000-0000-0000-000000000003",
  nome_completo: "Alexandre Lima",
  nome_social: "Alex Lima",
  cpf: "11122233344",
};
