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
