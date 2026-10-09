// Detalhe do paciente: dados cadastrais, desativar e reativar, e os
// responsáveis legais, com acrescentar, editar e excluir. Nada de prontuário,
// agenda ou financeiro nesta etapa.

import { useCallback, useEffect, useState } from "react";
import type { ReactNode } from "react";
import { Link as LinkDoRoteador, useParams } from "react-router";
import type { EstadoFinanceiro } from "../financeiro/TelaFinanceiro";
import {
  Alert,
  Box,
  Button,
  Chip,
  CircularProgress,
  IconButton,
  Paper,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Typography,
} from "@mui/material";
import AddIcon from "@mui/icons-material/Add";
import DeleteIcon from "@mui/icons-material/Delete";
import DescriptionIcon from "@mui/icons-material/Description";
import EditIcon from "@mui/icons-material/Edit";
import PaidIcon from "@mui/icons-material/Paid";

import { ErroApi, MENSAGEM_GENERICA } from "../../api/cliente";
import { desativarPaciente, excluirResponsavel, obterPaciente, reativarPaciente } from "../../api/pacientes";
import type { PacienteDetalhe, Responsavel } from "../../api/tipos";
import { useAuth } from "../../auth/ContextoAuth";
import { DialogoConfirmacao } from "../../componentes/DialogoConfirmacao";
import { useMensagens } from "../../componentes/Mensagens";
import { formatarCpf } from "../../utilitarios/cpf";
import { formatarData, formatarDataHora, idadeHoje } from "../../utilitarios/datas";
import { formatarDinheiro } from "../../utilitarios/dinheiro";
import { formatarTelefone } from "../../utilitarios/telefone";
import { AtendimentosPorMes } from "./AtendimentosPorMes";
import { DialogoResponsavel } from "./DialogoResponsavel";
import { NomePaciente } from "./NomePaciente";
import { ROTULO_VINCULO } from "./vinculos";

function comoErroApi(falha: unknown): ErroApi {
  return falha instanceof ErroApi ? falha : new ErroApi(0, MENSAGEM_GENERICA);
}

export function textoIdade(dataNascimento: string): string {
  const idade = idadeHoje(dataNascimento);
  return idade === 1 ? "1 ano" : `${idade} anos`;
}

type Confirmacao = { tipo: "desativar" } | { tipo: "excluir"; responsavel: Responsavel };
type DialogoAberto = { responsavel: Responsavel | null } | null;

export function TelaDetalhePaciente() {
  const { id } = useParams() as { id: string };
  const { usuario } = useAuth();
  const { sucesso: avisarSucesso } = useMensagens();

  const [paciente, setPaciente] = useState<PacienteDetalhe | null>(null);
  const [erroAoCarregar, setErroAoCarregar] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [confirmacao, setConfirmacao] = useState<Confirmacao | null>(null);
  const [erroConfirmacao, setErroConfirmacao] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [dialogo, setDialogo] = useState<DialogoAberto>(null);


  const carregar = useCallback(
    async (sinal?: AbortSignal) => {
      try {
        const lido = await obterPaciente(id, sinal);
        setPaciente(lido);
        setErroAoCarregar(null);
      } catch (falha) {
        if (sinal?.aborted) {
          return;
        }
        setErroAoCarregar(comoErroApi(falha).detalhe);
      }
    },
    [id],
  );

  useEffect(() => {
    const controle = new AbortController();
    void carregar(controle.signal);
    return () => controle.abort();
  }, [carregar]);

  async function reativar() {
    setErro(null);
    setOcupado(true);
    try {
      await reativarPaciente(id);
      await carregar();
      avisarSucesso("Paciente reativado.");
    } catch (falha) {
      setErro(comoErroApi(falha).detalhe);
    } finally {
      setOcupado(false);
    }
  }

  function abrirConfirmacao(nova: Confirmacao) {
    setErro(null);
    setErroConfirmacao(null);
    setConfirmacao(nova);
  }

  async function confirmar() {
    if (!confirmacao) {
      return;
    }
    setOcupado(true);
    setErroConfirmacao(null);
    try {
      if (confirmacao.tipo === "desativar") {
        await desativarPaciente(id);
        avisarSucesso("Paciente desativado.");
      } else {
        await excluirResponsavel(confirmacao.responsavel.id);
        avisarSucesso("Responsável excluído.");
      }
      setConfirmacao(null);
      await carregar();
    } catch (falha) {
      // O 409 de agendamentos em aberto e o do último responsável de um menor
      // trazem o detalhe do backend, que já explica o que fazer.
      setErroConfirmacao(comoErroApi(falha).detalhe);
    } finally {
      setOcupado(false);
    }
  }

  async function aoSalvarResponsavel(mensagem: string) {
    setDialogo(null);
    setErro(null);
    avisarSucesso(mensagem);
    await carregar();
  }

  if (erroAoCarregar && !paciente) {
    return (
      <Stack spacing={2} sx={{ maxWidth: 600 }}>
        <Alert severity="error">{erroAoCarregar}</Alert>
        <Button component={LinkDoRoteador} to="/pacientes" sx={{ alignSelf: "flex-start" }}>
          Voltar para a lista
        </Button>
      </Stack>
    );
  }

  if (!paciente) {
    return (
      <Box sx={{ display: "flex", justifyContent: "center", p: 6 }}>
        <CircularProgress aria-label="Carregando" />
      </Box>
    );
  }

  const contato =
    paciente.contato_emergencia_nome && paciente.contato_emergencia_telefone
      ? `${paciente.contato_emergencia_nome}, ${formatarTelefone(paciente.contato_emergencia_telefone)}`
      : null;

  return (
    <Box>
      <Button component={LinkDoRoteador} to="/pacientes" sx={{ mb: 2 }}>
        Voltar para a lista
      </Button>

      <Box sx={{ display: "flex", flexWrap: "wrap", alignItems: "flex-start", gap: 2, mb: 3 }}>
        <Box sx={{ flexGrow: 1, minWidth: 0 }}>
          <NomePaciente paciente={paciente} variante="cabecalho" />
          <Stack direction="row" spacing={1} sx={{ mt: 1, alignItems: "center" }}>
            <Typography color="text.secondary">{textoIdade(paciente.data_nascimento)}</Typography>
            <ChipSituacao ativo={paciente.ativo} />
          </Stack>
        </Box>
        <Stack direction="row" spacing={1} sx={{ flexWrap: "wrap", gap: 1 }}>
          {/* Só para psicólogo (DF4-1); quem garante o acesso clínico é o backend. */}
          {usuario?.perfil === "psicologo" && (
            <Button
              variant="outlined"
              startIcon={<DescriptionIcon />}
              component={LinkDoRoteador}
              to={`/pacientes/${id}/prontuario`}
            >
              Prontuário
            </Button>
          )}
          {/* Abre o Financeiro já filtrado pelo paciente, pelo estado da navegação (DF5-4). */}
          {(usuario?.perfil === "secretaria" || usuario?.perfil === "psicologo") && (
            <Button
              variant="outlined"
              startIcon={<PaidIcon />}
              component={LinkDoRoteador}
              to="/financeiro"
              state={
                {
                  paciente: {
                    id: paciente.id,
                    nome_completo: paciente.nome_completo,
                    nome_social: paciente.nome_social,
                  },
                } satisfies EstadoFinanceiro
              }
            >
              Ver cobranças
            </Button>
          )}
          <Button variant="outlined" startIcon={<EditIcon />} component={LinkDoRoteador} to={`/pacientes/${id}/editar`}>
            Editar
          </Button>
          {paciente.ativo ? (
            // DF8-2: ação destrutiva em texto vermelho, separada das outras.
            <Button color="error" onClick={() => abrirConfirmacao({ tipo: "desativar" })} sx={{ ml: { sm: 2 } }}>
              Desativar
            </Button>
          ) : (
            <Button variant="contained" onClick={reativar} disabled={ocupado}>
              Reativar
            </Button>
          )}
        </Stack>
      </Box>

      <Stack spacing={2} sx={{ mb: 2 }}>
        {erro && <Alert severity="error">{erro}</Alert>}
        {erroAoCarregar && <Alert severity="error">{erroAoCarregar}</Alert>}
      </Stack>

      <Paper variant="outlined" sx={{ p: { xs: 2, sm: 3 }, mb: 3 }}>
        <Typography variant="h6" component="h2" gutterBottom>
          Dados cadastrais
        </Typography>
        <Box
          component="dl"
          // DF8-1: dados em duas colunas a partir de telas médias.
          sx={{
            display: "grid",
            gridTemplateColumns: { xs: "1fr", sm: "200px 1fr", md: "200px 1fr 200px 1fr" },
            columnGap: 2,
            rowGap: 1,
            m: 0,
          }}
        >
          <Dado rotulo="Nome completo">{paciente.nome_completo}</Dado>
          <Dado rotulo="Nome social">{paciente.nome_social}</Dado>
          <Dado rotulo="Data de nascimento">{formatarData(paciente.data_nascimento)}</Dado>
          <Dado rotulo="CPF">{paciente.cpf && formatarCpf(paciente.cpf)}</Dado>
          <Dado rotulo="Telefone">{formatarTelefone(paciente.telefone)}</Dado>
          <Dado rotulo="E-mail">{paciente.email}</Dado>
          <Dado rotulo="Contato de emergência">{contato}</Dado>
          <Dado rotulo="Valor da sessão acordado">
            {paciente.valor_sessao_acordado && formatarDinheiro(paciente.valor_sessao_acordado)}
          </Dado>
          {paciente.inativado_em && <Dado rotulo="Inativo desde">{formatarDataHora(paciente.inativado_em)}</Dado>}
        </Box>
      </Paper>

      <Paper variant="outlined" sx={{ p: { xs: 2, sm: 3 } }}>
        <Box sx={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: 1, mb: 2 }}>
          <Typography variant="h6" component="h2" sx={{ flexGrow: 1 }}>
            Responsáveis legais
          </Typography>
          <Button startIcon={<AddIcon />} onClick={() => setDialogo({ responsavel: null })}>
            Acrescentar responsável
          </Button>
        </Box>
        {paciente.responsaveis.length === 0 ? (
          <Typography color="text.secondary">Nenhum responsável cadastrado.</Typography>
        ) : (
          <TableContainer>
            <Table size="small" aria-label="Responsáveis legais">
              <TableHead>
                <TableRow>
                  <TableCell>Nome</TableCell>
                  <TableCell>Vínculo</TableCell>
                  <TableCell>Telefone</TableCell>
                  <TableCell>CPF</TableCell>
                  <TableCell>Autorização</TableCell>
                  <TableCell align="right">Ações</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {paciente.responsaveis.map((responsavel, indice) => (
                  <TableRow key={responsavel.id}>
                    <TableCell>{responsavel.nome}</TableCell>
                    <TableCell>{ROTULO_VINCULO[responsavel.vinculo]}</TableCell>
                    <TableCell>{formatarTelefone(responsavel.telefone)}</TableCell>
                    <TableCell>{responsavel.cpf ? formatarCpf(responsavel.cpf) : "-"}</TableCell>
                    <TableCell>
                      {responsavel.autorizacao_atendimento_em
                        ? formatarData(responsavel.autorizacao_atendimento_em)
                        : "-"}
                    </TableCell>
                    <TableCell align="right" sx={{ whiteSpace: "nowrap" }}>
                      <IconButton
                        aria-label={`Editar responsável ${indice + 1}`}
                        onClick={() => setDialogo({ responsavel })}
                      >
                        <EditIcon />
                      </IconButton>
                      <IconButton
                        aria-label={`Excluir responsável ${indice + 1}`}
                        onClick={() => abrirConfirmacao({ tipo: "excluir", responsavel })}
                      >
                        <DeleteIcon />
                      </IconButton>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
        )}
      </Paper>

      {/* DF8-13: só para a secretária e o psicólogo (o backend recusa o administrador). */}
      {(usuario?.perfil === "secretaria" || usuario?.perfil === "psicologo") && (
        <Box sx={{ mt: 3 }}>
          <AtendimentosPorMes pacienteId={paciente.id} soOsMeus={usuario.perfil === "psicologo"} />
        </Box>
      )}

      <DialogoConfirmacao
        aberto={confirmacao !== null}
        titulo={confirmacao?.tipo === "excluir" ? "Excluir responsável" : "Desativar paciente"}
        mensagem={
          confirmacao?.tipo === "excluir"
            ? `Excluir ${confirmacao.responsavel.nome} dos responsáveis legais? A exclusão não pode ser desfeita.`
            : "O paciente deixa de aparecer na lista de ativos. O cadastro pode ser reativado depois."
        }
        rotuloConfirmar={confirmacao?.tipo === "excluir" ? "Excluir" : "Desativar"}
        perigoso
        ocupado={ocupado}
        erro={erroConfirmacao}
        aoConfirmar={confirmar}
        aoCancelar={() => setConfirmacao(null)}
      />

      {dialogo && (
        <DialogoResponsavel
          pacienteId={id}
          responsavel={dialogo.responsavel}
          aoSalvar={aoSalvarResponsavel}
          aoFechar={() => setDialogo(null)}
        />
      )}
    </Box>
  );
}

export function ChipSituacao({ ativo }: { ativo: boolean }) {
  return ativo ? (
    <Chip label="Ativo" color="primary" size="small" variant="outlined" />
  ) : (
    <Chip label="Inativo" size="small" />
  );
}

function Dado({ rotulo, children }: { rotulo: string; children: ReactNode }) {
  return (
    <>
      <Typography component="dt" color="text.secondary">
        {rotulo}
      </Typography>
      <Typography component="dd" sx={{ m: 0, mb: { xs: 1, sm: 0 } }}>
        {children || "-"}
      </Typography>
    </>
  );
}
