// Sugestão do assistente para aprovar (DF7-5). Mostra a proposta e os botões
// Aprovar (cheio), Editar (contorno, só no agendamento) e Descartar (texto,
// vermelho, separado). Depois de decidida, não tem mais botões.
//
// Erros: 409 com código "sugestao_vencida" mostra o detalhe e deixa só o
// Descartar; "sugestao_decidida" mostra o detalhe e tira os botões; qualquer
// outro erro (como o 409 de horário ocupado) mostra o detalhe, e a sugestão
// continua pendente.

import { useState } from "react";
import { Link as LinkDoRoteador } from "react-router";
import { Alert, Box, Button, Chip, Link, Stack, Typography } from "@mui/material";

import { aprovarSugestao, descartarSugestao, tipoDoConflito } from "../../api/ia";
import { ErroApi, MENSAGEM_GENERICA } from "../../api/cliente";
import type {
  AprovacaoAgendamentoIa,
  AprovacaoCancelamentoIa,
  RespostaAprovacaoIa,
  SugestaoIa,
} from "../../api/tipos";
import { useAuth } from "../../auth/ContextoAuth";
import { formatarData, formatarHora } from "../../utilitarios/datas";
import { paraRelogio } from "../../utilitarios/relogio";
import type { EstadoAgenda } from "../agenda/TelaAgenda";
import { AVISO_GOOGLE } from "../agenda/resultado";
import { ROTULO_MODALIDADE } from "../agenda/status";
import { corpoDaAprovacao, DialogoEditarSugestao } from "./DialogoEditarSugestao";
import { DialogoCancelarSugestao } from "./DialogoCancelarSugestao";
import { nomePrincipal } from "./mencoes";

export type EstadoSugestao = "pendente" | "aprovado" | "aprovado_com_edicao" | "descartado" | "vencida" | "decidida";

export interface DecisaoSugestao {
  estado: EstadoSugestao;
  /** Detalhe do backend no erro, ou o aviso do Google. */
  mensagem?: string;
  /** Data pura do agendamento aprovado, para o link da agenda. */
  dataNaAgenda?: string;
}

const ROTULOS: Record<EstadoSugestao, string> = {
  pendente: "Pendente",
  aprovado: "Aprovada",
  aprovado_com_edicao: "Aprovada com edição",
  descartado: "Descartada",
  vencida: "Vencida",
  decidida: "Já decidida",
};

interface Props {
  interacaoId: string;
  sugestao: SugestaoIa;
  decisao: DecisaoSugestao;
  aoMudar: (decisao: DecisaoSugestao) => void;
  /** Passa a chamada pelo comReentrada da tela (401 abre a reentrada). */
  comReentrada: <T>(acao: () => Promise<T>) => Promise<T>;
}

function Proposta({ sugestao }: { sugestao: SugestaoIa }) {
  const proposta = sugestao.proposta;
  const nome = nomePrincipal({ nome_completo: proposta.paciente_nome, nome_social: proposta.paciente_nome_social });
  if (proposta.tipo === "agendamento") {
    return (
      <Typography>
        <strong>Novo agendamento:</strong> {nome}, {formatarData(proposta.inicio)} às {formatarHora(proposta.inicio)},{" "}
        {ROTULO_MODALIDADE[proposta.modalidade].toLowerCase()}.
      </Typography>
    );
  }
  return (
    <Typography>
      <strong>Cancelar o agendamento:</strong> {nome}, {formatarData(proposta.inicio)}, {formatarHora(proposta.inicio)} às{" "}
      {formatarHora(proposta.fim)}, {ROTULO_MODALIDADE[proposta.modalidade].toLowerCase()}.
    </Typography>
  );
}

export function CartaoSugestao({ interacaoId, sugestao, decisao, aoMudar, comReentrada }: Props) {
  const { usuario } = useAuth();
  const [dialogo, setDialogo] = useState<"editar" | "cancelar" | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const pendente = decisao.estado === "pendente";

  /** Trata o erro: os 409 com código mudam o estado; os outros mostram o detalhe. */
  function tratarErro(falha: unknown): void {
    const detalhe = falha instanceof ErroApi ? falha.detalhe : MENSAGEM_GENERICA;
    const conflito = tipoDoConflito(falha);
    if (conflito) {
      setDialogo(null);
      setErro(null);
      aoMudar({ estado: conflito, mensagem: detalhe });
      return;
    }
    setErro(detalhe);
  }

  function concluir(resposta: RespostaAprovacaoIa) {
    setDialogo(null);
    setErro(null);
    const estado = resposta.resultado === "aprovado_com_edicao" ? "aprovado_com_edicao" : "aprovado";
    aoMudar({
      estado,
      mensagem: resposta.agendamento.google?.situacao === "falhou" ? AVISO_GOOGLE : undefined,
      // Data pura no fuso da clínica, para a agenda abrir naquele dia.
      dataNaAgenda: paraRelogio(resposta.agendamento.inicio).slice(0, 10),
    });
  }

  /** Para os diálogos: aprova e, nos 409 com código, fecha e muda o estado antes de devolver o erro. */
  async function aprovarPelaIa(corpo: AprovacaoAgendamentoIa | AprovacaoCancelamentoIa): Promise<RespostaAprovacaoIa> {
    try {
      return await comReentrada(() => aprovarSugestao(interacaoId, corpo));
    } catch (falha) {
      if (tipoDoConflito(falha)) {
        tratarErro(falha);
      }
      throw falha;
    }
  }

  async function aprovarDireto() {
    if (sugestao.tipo === "cancelamento") {
      setErro(null);
      setDialogo("cancelar");
      return;
    }
    setErro(null);
    setOcupado(true);
    try {
      concluir(await comReentrada(() => aprovarSugestao(interacaoId, corpoDaAprovacao(sugestao.token, sugestao.proposta))));
    } catch (falha) {
      tratarErro(falha);
    } finally {
      setOcupado(false);
    }
  }

  async function descartar() {
    setErro(null);
    setOcupado(true);
    try {
      await comReentrada(() => descartarSugestao(interacaoId));
      aoMudar({ estado: "descartado" });
    } catch (falha) {
      tratarErro(falha);
    } finally {
      setOcupado(false);
    }
  }

  const naAgenda: EstadoAgenda | null =
    decisao.dataNaAgenda && usuario ? { data: decisao.dataNaAgenda, psicologoId: usuario.id } : null;
  const aprovada = decisao.estado === "aprovado" || decisao.estado === "aprovado_com_edicao";

  return (
    <Box
      role="group"
      aria-label="Sugestão do assistente"
      sx={{ mt: 1.5, p: 1.5, border: 1, borderColor: pendente ? "primary.main" : "divider", borderRadius: 1 }}
    >
      <Stack spacing={1.25}>
        <Box sx={{ display: "flex", alignItems: "center", gap: 1, flexWrap: "wrap" }}>
          <Typography variant="subtitle2" component="h3">
            Sugestão para aprovar
          </Typography>
          <Chip size="small" label={ROTULOS[decisao.estado]} color={pendente ? "primary" : aprovada ? "success" : "default"} />
        </Box>
        <Proposta sugestao={sugestao} />
        {erro && <Alert severity="error">{erro}</Alert>}
        {decisao.mensagem && (
          <Alert severity={aprovada ? "warning" : decisao.estado === "vencida" ? "warning" : "info"}>{decisao.mensagem}</Alert>
        )}
        {aprovada && naAgenda && (
          <Link component={LinkDoRoteador} to="/agenda" state={naAgenda} underline="hover">
            Ver na agenda
          </Link>
        )}
        {(pendente || decisao.estado === "vencida") && (
          <Box sx={{ display: "flex", gap: 1, flexWrap: "wrap", alignItems: "center" }}>
            {pendente && (
              <>
                <Button variant="contained" onClick={aprovarDireto} disabled={ocupado}>
                  Aprovar
                </Button>
                {sugestao.tipo === "agendamento" && (
                  <Button variant="outlined" onClick={() => setDialogo("editar")} disabled={ocupado}>
                    Editar
                  </Button>
                )}
              </>
            )}
            <Button color="error" onClick={descartar} disabled={ocupado} sx={{ ml: "auto" }}>
              Descartar
            </Button>
          </Box>
        )}
      </Stack>
      {dialogo === "editar" && usuario && sugestao.tipo === "agendamento" && (
        <DialogoEditarSugestao
          psicologoId={usuario.id}
          token={sugestao.token}
          proposta={sugestao.proposta}
          aprovar={async (corpo) => concluir(await aprovarPelaIa(corpo))}
          aoFechar={() => setDialogo(null)}
        />
      )}
      {dialogo === "cancelar" && sugestao.tipo === "cancelamento" && (
        <DialogoCancelarSugestao
          agendamentoId={sugestao.proposta.agendamento_id}
          aprovar={(origem, cobrar, dados) =>
            aprovarPelaIa({
              tipo: "cancelamento",
              token: sugestao.token,
              agendamento_id: sugestao.proposta.agendamento_id,
              origem,
              ...(cobrar !== undefined ? { cobrar } : {}),
              ...(dados ?? {}),
            })
          }
          aoConcluir={concluir}
          aoFechar={() => setDialogo(null)}
        />
      )}
    </Box>
  );
}
