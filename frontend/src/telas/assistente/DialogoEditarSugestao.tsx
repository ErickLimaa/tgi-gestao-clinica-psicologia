// Editar uma sugestão de agendamento antes de aprovar (DF7-5): paciente, data e
// horário (a mesma escolha da F3) e modalidade. Sem mudança, o corpo enviado é
// igual ao da aprovação direta, e o backend grava "aprovado". O "fim" só vai
// quando o psicólogo muda a duração (acréscimo A); senão, o backend usa a
// duração da configuração.

import { useEffect, useState } from "react";
import {
  Alert,
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Stack,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
} from "@mui/material";

import { ErroApi, MENSAGEM_GENERICA } from "../../api/cliente";
import { listarHorarios, obterConfiguracao } from "../../api/configuracao";
import type {
  AprovacaoAgendamentoIa,
  HorarioAtendimento,
  Modalidade,
  PropostaAgendamentoIa,
} from "../../api/tipos";
import { CampoBuscaPaciente } from "../../componentes/CampoBuscaPaciente";
import type { PacienteEscolhido } from "../../componentes/CampoBuscaPaciente";
import { doRelogio, paraRelogio, somarMinutos } from "../../utilitarios/relogio";
import { EscolhaDeHorario } from "../agenda/EscolhaDeHorario";

interface Props {
  psicologoId: string;
  token: string;
  proposta: PropostaAgendamentoIa;
  /** Aprova pela rota da IA. Erros sobem para o diálogo mostrar. */
  aprovar: (corpo: AprovacaoAgendamentoIa) => Promise<void>;
  aoFechar: () => void;
}

/** O corpo da aprovação: igual ao da aprovação direta quando nada mudou. */
export function corpoDaAprovacao(
  token: string,
  proposta: PropostaAgendamentoIa,
  mudancas: { pacienteId: string; inicio: string | null; modalidade: Modalidade; fim?: string } = {
    pacienteId: proposta.paciente_id,
    inicio: null,
    modalidade: proposta.modalidade,
  },
): AprovacaoAgendamentoIa {
  return {
    tipo: "agendamento",
    token,
    paciente_id: mudancas.pacienteId,
    // Sem mudança, o início vai exatamente como veio da proposta.
    inicio: mudancas.inicio ?? proposta.inicio,
    modalidade: mudancas.modalidade,
    ...(mudancas.fim ? { fim: mudancas.fim } : {}),
  };
}

export function DialogoEditarSugestao({ psicologoId, token, proposta, aprovar, aoFechar }: Props) {
  const inicioOriginal = paraRelogio(proposta.inicio);
  const [paciente, setPaciente] = useState<PacienteEscolhido | null>({
    id: proposta.paciente_id,
    nome_completo: proposta.paciente_nome,
    nome_social: proposta.paciente_nome_social,
  });
  const [data, setData] = useState<string>(inicioOriginal.slice(0, 10));
  const [inicio, setInicio] = useState<string | null>(inicioOriginal);
  const [modalidade, setModalidade] = useState<Modalidade>(proposta.modalidade);
  const [horarios, setHorarios] = useState<HorarioAtendimento[] | null>(null);
  const [duracaoConfigurada, setDuracaoConfigurada] = useState<number | null>(null);
  const [duracao, setDuracao] = useState<number | null>(null);
  const [erro, setErro] = useState<ErroApi | null>(null);
  const [faltando, setFaltando] = useState(false);
  const [enviando, setEnviando] = useState(false);

  useEffect(() => {
    const controle = new AbortController();
    listarHorarios(psicologoId, controle.signal)
      .then(setHorarios)
      .catch(() => !controle.signal.aborted && setHorarios([]));
    obterConfiguracao(psicologoId, controle.signal)
      .then((configuracao) => {
        const minutos = configuracao?.duracao_sessao_minutos ?? null;
        setDuracaoConfigurada(minutos);
        setDuracao((atual) => atual ?? minutos);
      })
      .catch(() => undefined);
    return () => controle.abort();
  }, [psicologoId]);

  async function confirmar() {
    setErro(null);
    setFaltando(!paciente || !inicio);
    if (!paciente || !inicio) {
      return;
    }
    const duracaoMudou = duracao !== null && duracao !== duracaoConfigurada;
    const corpo = corpoDaAprovacao(token, proposta, {
      pacienteId: paciente.id,
      inicio: inicio === inicioOriginal ? null : doRelogio(inicio),
      modalidade,
      ...(duracaoMudou ? { fim: doRelogio(somarMinutos(inicio, duracao)) } : {}),
    });
    setEnviando(true);
    try {
      await aprovar(corpo);
    } catch (falha) {
      setErro(falha instanceof ErroApi ? falha : new ErroApi(0, MENSAGEM_GENERICA));
      setEnviando(false);
    }
  }

  return (
    <Dialog open onClose={enviando ? undefined : aoFechar} aria-labelledby="dialogo-editar-sugestao" maxWidth="md" fullWidth>
      <DialogTitle id="dialogo-editar-sugestao">Editar a sugestão</DialogTitle>
      <DialogContent>
        <Stack spacing={2.5} sx={{ pt: 1 }}>
          {erro && <Alert severity="error">{erro.detalhe}</Alert>}
          {faltando && <Alert severity="error">Escolha o paciente e o horário.</Alert>}
          <CampoBuscaPaciente id="sugestao-paciente" valor={paciente} aoMudar={setPaciente} required />
          <EscolhaDeHorario
            psicologoId={psicologoId}
            horarios={horarios}
            data={data}
            aoMudarData={(novaData) => {
              setData(novaData);
              setInicio(null);
            }}
            inicio={inicio}
            aoMudarInicio={setInicio}
            duracao={duracao}
            aoMudarDuracao={setDuracao}
            erroInicio={erro?.mensagemDoCampo("inicio")}
            erroFim={erro?.mensagemDoCampo("fim")}
          />
          <Box>
            <Typography variant="overline" component="h3" color="text.secondary" sx={{ display: "block", lineHeight: 2 }}>
              Modalidade
            </Typography>
            <ToggleButtonGroup
              exclusive
              color="primary"
              value={modalidade}
              onChange={(_, valor: Modalidade | null) => valor && setModalidade(valor)}
              aria-label="Modalidade"
              sx={{ "& .MuiToggleButton-root": { px: 3, textTransform: "none" } }}
            >
              <ToggleButton value="presencial">Presencial</ToggleButton>
              <ToggleButton value="online">Online</ToggleButton>
            </ToggleButtonGroup>
          </Box>
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={aoFechar} disabled={enviando}>
          Voltar
        </Button>
        <Button variant="contained" onClick={confirmar} disabled={enviando}>
          {enviando ? "Aprovando..." : "Aprovar"}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
