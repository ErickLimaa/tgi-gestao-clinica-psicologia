// Detalhe do agendamento, ao clicar num evento. Os botões seguem o perfil e o
// status (permissoesAgenda.ts), só como conveniência: quem garante é o backend.
// Confirmar vai direto; cancelar pelo profissional pede confirmação simples;
// realizado, falta e cancelamento pelo paciente abrem os diálogos de cobrança.

import { useState } from "react";
import type { ReactNode } from "react";
import { Link as LinkDoRoteador, useNavigate } from "react-router";
import {
  Alert,
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Link,
  Stack,
  Typography,
} from "@mui/material";
import dayjs from "dayjs";

import { cancelarPeloProfissional, confirmarAgendamento } from "../../api/agenda";
import { criarSessao } from "../../api/clinico";
import { useAuth } from "../../auth/ContextoAuth";
import type { AgendamentoListado, Usuario } from "../../api/tipos";
import { DialogoConfirmacao } from "../../componentes/DialogoConfirmacao";
import { MenuDeAcoes } from "../../componentes/MenuDeAcoes";
import { FUSO_CLINICA } from "../../utilitarios/datas";
import { NomePaciente } from "../pacientes/NomePaciente";
import { DialogoDecisaoCobranca, DialogoRealizado } from "./DialogosCobranca";
import type { TipoDecisao } from "./DialogosCobranca";
import type { Botao } from "./permissoesAgenda";
import { acaoDeSessao, botoesDoDetalhe, ehPsicologoDoAtendimento } from "./permissoesAgenda";
import type { ResultadoOperacao } from "./resultado";
import { comoErroApi } from "./resultado";
import { ChipSituacaoAgendamento } from "./ChipSituacaoAgendamento";
import { ROTULO_MODALIDADE, ROTULO_SITUACAO, situacaoDe } from "./status";

const ROTULO_BOTAO: Record<Botao, string> = {
  editar: "Editar",
  confirmar: "Confirmar",
  realizado: "Realizado",
  falta: "Falta",
  cancelar_paciente: "Cancelar pelo paciente",
  cancelar_profissional: "Cancelar pelo profissional",
};

interface Props {
  agendamento: AgendamentoListado;
  usuario: Usuario;
  nomeDoPsicologo: string;
  /** Hora de relógio da clínica. */
  agora: string;
  aoEditar: () => void;
  aoConcluir: (resultado: ResultadoOperacao) => void;
  aoFechar: () => void;
}

/** Visíveis como botão cheio; Editar fica com contorno; o resto vai para "Mais ações". */
const PRINCIPAIS: Botao[] = ["confirmar", "realizado"];
const NO_MENU: Botao[] = ["falta", "cancelar_paciente", "cancelar_profissional"];

type Aberto = "cancelar_profissional" | "realizado" | TipoDecisao | null;

function Dado({ rotulo, children }: { rotulo: string; children: ReactNode }) {
  return (
    <>
      <Typography component="dt" color="text.secondary">
        {rotulo}
      </Typography>
      <Typography component="dd" sx={{ m: 0 }}>
        {children}
      </Typography>
    </>
  );
}

export function DialogoDetalheAgendamento({
  agendamento,
  usuario,
  nomeDoPsicologo,
  agora,
  aoEditar,
  aoConcluir,
  aoFechar,
}: Props) {
  const [aberto, setAberto] = useState<Aberto>(null);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const { comReentrada } = useAuth();
  const navegar = useNavigate();
  const botoes = botoesDoDetalhe(usuario, agendamento, agora);
  const sessao = acaoDeSessao(usuario, agendamento);
  // "Ver cobrança": só a secretária e o psicólogo do atendimento (DF5-4).
  const verCobranca =
    agendamento.cobranca_id !== null &&
    (usuario.perfil === "secretaria" || ehPsicologoDoAtendimento(usuario, agendamento));

  /** Cria a sessão em rascunho e abre a página dela (DF4-2). */
  async function registrarSessao() {
    setOcupado(true);
    setErro(null);
    try {
      const criada = await comReentrada(() => criarSessao(agendamento.id));
      navegar(`/sessoes/${criada.id}`);
    } catch (falha) {
      setErro(comoErroApi(falha).detalhe);
      setOcupado(false);
    }
  }
  const inicio = dayjs(agendamento.inicio).tz(FUSO_CLINICA);
  const fim = dayjs(agendamento.fim).tz(FUSO_CLINICA);

  async function confirmar() {
    setOcupado(true);
    setErro(null);
    try {
      await confirmarAgendamento(agendamento.id);
      aoConcluir({ mensagem: "Agendamento confirmado." });
    } catch (falha) {
      setErro(comoErroApi(falha).detalhe);
      setOcupado(false);
    }
  }

  async function cancelarProfissional() {
    setOcupado(true);
    setErro(null);
    try {
      const cancelado = await cancelarPeloProfissional(agendamento.id);
      aoConcluir({ mensagem: "Agendamento cancelado pelo profissional.", google: [cancelado.google] });
    } catch (falha) {
      setErro(comoErroApi(falha).detalhe);
      setOcupado(false);
    }
  }

  function clicar(botao: Botao) {
    setErro(null);
    if (botao === "editar") {
      aoEditar();
    } else if (botao === "confirmar") {
      void confirmar();
    } else if (botao === "cancelar_paciente") {
      setAberto("cancelamento_paciente");
    } else {
      setAberto(botao);
    }
  }

  return (
    <>
      <Dialog open onClose={ocupado ? undefined : aoFechar} aria-labelledby="dialogo-detalhe-titulo" maxWidth="sm" fullWidth>
        <DialogTitle id="dialogo-detalhe-titulo">Agendamento</DialogTitle>
        <DialogContent>
          <Stack spacing={2}>
            {erro && aberto === null && <Alert severity="error">{erro}</Alert>}
            <Box sx={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 2 }}>
              {/* Atalho para o cadastro do paciente (DF4-5, item 5) */}
              <Link component={LinkDoRoteador} to={`/pacientes/${agendamento.paciente_id}`} underline="hover" color="inherit">
                <NomePaciente
                  paciente={{
                    nome_completo: agendamento.paciente_nome_completo,
                    nome_social: agendamento.paciente_nome_social,
                  }}
                />
              </Link>
              <ChipSituacaoAgendamento agendamento={agendamento} />
            </Box>
            <Box
              component="dl"
              sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", sm: "140px 1fr" }, columnGap: 2, rowGap: 1, m: 0 }}
            >
              <Dado rotulo="Psicólogo">{nomeDoPsicologo}</Dado>
              <Dado rotulo="Data">{inicio.format("dddd, DD/MM/YYYY")}</Dado>
              <Dado rotulo="Horário">
                {inicio.format("HH:mm")} às {fim.format("HH:mm")}
              </Dado>
              <Dado rotulo="Modalidade">{ROTULO_MODALIDADE[agendamento.modalidade]}</Dado>
              <Dado rotulo="Situação">{ROTULO_SITUACAO[situacaoDe(agendamento)]}</Dado>
            </Box>
          </Stack>
        </DialogContent>
        <DialogActions sx={{ flexWrap: "wrap", gap: 1 }}>
          {verCobranca && (
            <Button variant="outlined" component={LinkDoRoteador} to={`/financeiro/${agendamento.cobranca_id}`}>
              Ver cobrança
            </Button>
          )}
          {sessao === "registrar" && (
            <Button variant="contained" onClick={registrarSessao} disabled={ocupado}>
              Registrar sessão
            </Button>
          )}
          {sessao === "abrir" && agendamento.sessao_id && (
            <Button variant="contained" component={LinkDoRoteador} to={`/sessoes/${agendamento.sessao_id}`}>
              Abrir sessão
            </Button>
          )}
          {/* DF8-3: as ações principais da situação visíveis (cheias), Editar com
              contorno e o resto no "Mais ações". Quem vê cada uma não muda. */}
          {botoes
            .filter((botao) => PRINCIPAIS.includes(botao))
            .map((botao) => (
              <Button key={botao} variant="contained" onClick={() => clicar(botao)} disabled={ocupado}>
                {ROTULO_BOTAO[botao]}
              </Button>
            ))}
          {botoes.includes("editar") && (
            <Button variant="outlined" onClick={() => clicar("editar")} disabled={ocupado}>
              {ROTULO_BOTAO.editar}
            </Button>
          )}
          <MenuDeAcoes
            disabled={ocupado}
            acoes={botoes
              .filter((botao) => NO_MENU.includes(botao))
              .map((botao) => ({
                rotulo: ROTULO_BOTAO[botao],
                aoEscolher: () => clicar(botao),
                perigosa: botao !== "falta",
              }))}
          />
          <Button onClick={aoFechar} disabled={ocupado}>
            Fechar
          </Button>
        </DialogActions>
      </Dialog>

      <DialogoConfirmacao
        aberto={aberto === "cancelar_profissional"}
        titulo="Cancelar pelo profissional"
        mensagem="O horário fica livre, e o atendimento não é cobrado."
        rotuloConfirmar="Cancelar agendamento"
        perigoso
        ocupado={ocupado}
        erro={aberto === "cancelar_profissional" ? erro : null}
        aoConfirmar={cancelarProfissional}
        aoCancelar={() => setAberto(null)}
      />
      {aberto === "realizado" && (
        <DialogoRealizado agendamento={agendamento} aoConcluir={aoConcluir} aoFechar={() => setAberto(null)} />
      )}
      {(aberto === "falta" || aberto === "cancelamento_paciente") && (
        <DialogoDecisaoCobranca
          agendamento={agendamento}
          tipo={aberto}
          aoConcluir={aoConcluir}
          aoFechar={() => setAberto(null)}
        />
      )}
    </>
  );
}
