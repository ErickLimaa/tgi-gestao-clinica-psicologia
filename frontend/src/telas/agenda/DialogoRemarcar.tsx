// Confirmação do arraste (DF3-3): mostra De e Para e só então envia o PATCH,
// com início, fim (a mesma duração) e o atualizado_em. Cancelar, ou qualquer
// erro da API, devolve o evento ao lugar original. No 409, relê o agendamento
// e compara o atualizado_em (DF2-5).

import { useRef, useState } from "react";
import { Box, Typography } from "@mui/material";

import { alterarAgendamento, obterAgendamento } from "../../api/agenda";
import { DialogoConfirmacao } from "../../componentes/DialogoConfirmacao";
import { doRelogio, formatarRelogio } from "../../utilitarios/relogio";
import type { Remarcacao } from "./eventos";
import { nomePrincipal } from "./eventos";
import type { ResultadoOperacao } from "./resultado";
import { comoErroApi, MENSAGEM_ALTERADO_POR_OUTRO } from "./resultado";

interface Props {
  remarcacao: Remarcacao;
  aoConcluir: (resultado: ResultadoOperacao) => void;
  aoFechar: () => void;
}

function periodo(inicio: string, fim: string): string {
  return `${formatarRelogio(inicio)} às ${fim.slice(11, 16)}`;
}

export function DialogoRemarcar({ remarcacao, aoConcluir, aoFechar }: Props) {
  const { agendamento } = remarcacao;
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const revertido = useRef(false);

  function reverter() {
    if (!revertido.current) {
      revertido.current = true;
      remarcacao.reverter();
    }
  }

  function cancelar() {
    reverter();
    aoFechar();
  }

  async function confirmar() {
    setOcupado(true);
    setErro(null);
    try {
      const alterado = await alterarAgendamento(agendamento.id, {
        inicio: doRelogio(remarcacao.paraInicio),
        fim: doRelogio(remarcacao.paraFim),
        atualizado_em: agendamento.atualizado_em,
      });
      aoConcluir({ mensagem: "Agendamento remarcado.", google: [alterado.google] });
    } catch (falha) {
      reverter();
      const erroApi = comoErroApi(falha);
      if (erroApi.status === 409 && (await alteradoPorOutro())) {
        aoConcluir({ mensagem: MENSAGEM_ALTERADO_POR_OUTRO, severidade: "warning" });
        return;
      }
      setErro(erroApi.detalhe);
      setOcupado(false);
    }
  }

  async function alteradoPorOutro(): Promise<boolean> {
    try {
      const atual = await obterAgendamento(agendamento.id);
      return atual.atualizado_em !== agendamento.atualizado_em;
    } catch {
      return false;
    }
  }

  return (
    <DialogoConfirmacao
      aberto
      titulo="Remarcar agendamento"
      rotuloConfirmar="Remarcar"
      ocupado={ocupado}
      erro={erro}
      // Depois de um erro, o evento já voltou ao lugar: resta fechar.
      somenteFechar={erro !== null}
      mensagem={
        <Box>
          <Typography sx={{ mb: 1 }}>{nomePrincipal(agendamento)}</Typography>
          <Typography>
            <strong>De:</strong> {periodo(remarcacao.deInicio, remarcacao.deFim)}
          </Typography>
          <Typography>
            <strong>Para:</strong> {periodo(remarcacao.paraInicio, remarcacao.paraFim)}
          </Typography>
        </Box>
      }
      aoConfirmar={confirmar}
      aoCancelar={cancelar}
    />
  );
}
