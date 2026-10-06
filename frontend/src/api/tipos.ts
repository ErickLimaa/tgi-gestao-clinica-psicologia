// Tipos das respostas da API. Os nomes dos campos são os mesmos do backend (regra 9).

export type Perfil = "psicologo" | "secretaria" | "administrador";

/** UsuarioResposta, de app/modulos/usuarios/schemas.py. */
export interface Usuario {
  id: string;
  nome: string;
  email: string;
  perfil: Perfil;
  acesso_administrativo: boolean;
  crp: string | null;
  ativo: boolean;
  criado_em: string;
  atualizado_em: string;
}

/** LoginResposta, de app/modulos/auth/schemas.py. */
export interface LoginResposta {
  token: string;
  tipo: string;
  expira_em: string;
  usuario: Usuario;
}

/** MensagemResposta, de app/modulos/auth/schemas.py. */
export interface MensagemResposta {
  mensagem: string;
}

/** Um item da lista "erros" do 422 (regra 11 do backend). */
export interface ErroDeCampo {
  campo: string;
  mensagem: string;
}

export type Vinculo = "mae" | "pai" | "tutor" | "curador" | "outro";

/** ResponsavelResposta, de app/modulos/pacientes/schemas.py. */
export interface Responsavel {
  id: string;
  paciente_id: string;
  nome: string;
  cpf: string | null;
  telefone: string;
  vinculo: Vinculo;
  autorizacao_atendimento_em: string | null;
  criado_em: string;
  atualizado_em: string;
}

/** PacienteResposta, de app/modulos/pacientes/schemas.py. Valor em texto ("150.50"). */
export interface Paciente {
  id: string;
  nome_completo: string;
  nome_social: string | null;
  data_nascimento: string;
  cpf: string | null;
  telefone: string;
  email: string | null;
  contato_emergencia_nome: string | null;
  contato_emergencia_telefone: string | null;
  valor_sessao_acordado: string | null;
  ativo: boolean;
  inativado_em: string | null;
  criado_em: string;
  atualizado_em: string;
}

/** PacienteDetalhe: o paciente com os responsáveis, em ordem de cadastro. */
export interface PacienteDetalhe extends Paciente {
  responsaveis: Responsavel[];
}

/** ResponsavelCriar. */
export interface DadosResponsavel {
  nome: string;
  cpf: string | null;
  telefone: string;
  vinculo: Vinculo;
  autorizacao_atendimento_em: string | null;
}

/** Campos cadastrais comuns a PacienteCriar e PacienteAlterar. */
export interface DadosPaciente {
  nome_completo: string;
  nome_social: string | null;
  data_nascimento: string;
  cpf: string | null;
  telefone: string;
  email: string | null;
  contato_emergencia_nome: string | null;
  contato_emergencia_telefone: string | null;
  valor_sessao_acordado: string | null;
}
