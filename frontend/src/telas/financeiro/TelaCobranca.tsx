// Detalhe da cobrança (DF5-3), com os pagamentos e as ações. As ações
// aparecem conforme o perfil e a situação, só como conveniência (regra 5).
// Depois de cada ação, o detalhe é lido de novo, e o sucesso vai para o
// Snackbar.

import { useCallback, useEffect, useState } from "react";
import type { ReactNode } from "react";
import { Link as LinkDoRoteador, useParams } from "react-router";
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  IconButton,
  Link,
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
import DeleteIcon from "@mui/icons-material/Delete";
import EditIcon from "@mui/icons-material/Edit";
import dayjs from "dayjs";

import { ErroApi, MENSAGEM_GENERICA } from "../../api/cliente";
import { excluirPagamento, obterCobranca } from "../../api/financeiro";
import type { CobrancaDetalhe, PagamentoDetalhado } from "../../api/tipos";
import { useAuth } from "../../auth/ContextoAuth";
import { DialogoConfirmacao } from "../../componentes/DialogoConfirmacao";
import { useMensagens } from "../../componentes/Mensagens";
import { FUSO_CLINICA, formatarData, hojeNaClinica } from "../../utilitarios/datas";
import { formatarDinheiro } from "../../utilitarios/dinheiro";
import type { EstadoAgenda } from "../agenda/TelaAgenda";
import { NomePaciente } from "../pacientes/NomePaciente";
import { ChipsCobranca } from "./ChipsCobranca";
import {
  DialogoAlterarCobranca,
  DialogoCancelarCobranca,
  DialogoCorrigirPagamento,
  DialogoRegistrarPagamento,
} from "./DialogosFinanceiro";
import { acoesDaCobranca } from "./permissoesFinanceiro";
import { ROTULO_FORMA, ROTULO_MOTIVO_CANCELAMENTO } from "./situacao";

type Aberto =
  | { tipo: "registrar" }
  | { tipo: "corrigir"; pagamento: PagamentoDetalhado }
  | { tipo: "excluir"; pagamento: PagamentoDetalhado }
  | { tipo: "valor" }
  | { tipo: "vencimento" }
  | { tipo: "cancelar" };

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

export function TelaCobranca() {
  const { id } = useParams() as { id: string };
  const { usuario } = useAuth();
  const { sucesso } = useMensagens();
  const [cobranca, setCobranca] = useState<CobrancaDetalhe | null>(null);
  const [erroAoCarregar, setErroAoCarregar] = useState<string | null>(null);
  const [aberto, setAberto] = useState<Aberto | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [erroExclusao, setErroExclusao] = useState<string | null>(null);
  const hoje = hojeNaClinica();

  const carregar = useCallback(
    async (sinal?: AbortSignal) => {
      try {
        setCobranca(await obterCobranca(id, sinal));
        setErroAoCarregar(null);
      } catch (falha) {
        if (!sinal?.aborted) {
          setErroAoCarregar(falha instanceof ErroApi ? falha.detalhe : MENSAGEM_GENERICA);
        }
      }
    },
    [id],
  );

  useEffect(() => {
    const controle = new AbortController();
    void carregar(controle.signal);
    return () => controle.abort();
  }, [carregar]);

  async function concluir(mensagem: string) {
    setAberto(null);
    sucesso(mensagem);
    await carregar();
  }

  async function excluir(pagamento: PagamentoDetalhado) {
    setOcupado(true);
    setErroExclusao(null);
    try {
      await excluirPagamento(pagamento.id);
      await concluir("Pagamento excluído.");
    } catch (falha) {
      setErroExclusao(falha instanceof ErroApi ? falha.detalhe : MENSAGEM_GENERICA);
    } finally {
      setOcupado(false);
    }
  }

  if (erroAoCarregar && !cobranca) {
    return (
      <Stack spacing={2} sx={{ maxWidth: 640 }}>
        <Alert severity="error">{erroAoCarregar}</Alert>
        <Button component={LinkDoRoteador} to="/financeiro" sx={{ alignSelf: "flex-start" }}>
          Voltar ao financeiro
        </Button>
      </Stack>
    );
  }

  if (!cobranca || !usuario) {
    return (
      <Box sx={{ display: "flex", justifyContent: "center", p: 6 }}>
        <CircularProgress aria-label="Carregando" />
      </Box>
    );
  }

  const acoes = acoesDaCobranca(usuario, cobranca);
  const inicio = dayjs(cobranca.atendimento_inicio).tz(FUSO_CLINICA);
  const naAgenda: EstadoAgenda = { data: inicio.format("YYYY-MM-DD"), psicologoId: cobranca.psicologo.id };

  return (
    <Box sx={{ maxWidth: 900 }}>
      <Button component={LinkDoRoteador} to="/financeiro" sx={{ mb: 1 }}>
        Voltar ao financeiro
      </Button>
      <Typography variant="overline" color="text.secondary" component="p">
        Cobrança
      </Typography>
      <Link component={LinkDoRoteador} to={`/pacientes/${cobranca.paciente.id}`} underline="hover" color="inherit">
        <NomePaciente
          paciente={{ nome_completo: cobranca.paciente.nome, nome_social: cobranca.paciente.nome_social }}
          variante="cabecalho"
        />
      </Link>
      <Box sx={{ mt: 1, mb: 3 }}>
        <ChipsCobranca cobranca={cobranca} hoje={hoje} />
      </Box>

      {erroAoCarregar && (
        <Alert severity="error" sx={{ mb: 2 }}>
          {erroAoCarregar}
        </Alert>
      )}

      <Paper variant="outlined" sx={{ p: { xs: 2, sm: 3 }, mb: 3 }}>
        <Box component="dl" sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", sm: "180px 1fr" }, columnGap: 2, rowGap: 1, m: 0 }}>
          <Dado rotulo="Psicólogo">{cobranca.psicologo.nome}</Dado>
          <Dado rotulo="Atendimento">
            {/* Abre a agenda naquele dia, pelo estado da navegação (DF5-4). */}
            <Link component={LinkDoRoteador} to="/agenda" state={naAgenda} underline="hover">
              {inicio.format("dddd, DD/MM/YYYY")}, às {inicio.format("HH:mm")}
            </Link>
          </Dado>
          <Dado rotulo="Valor">{formatarDinheiro(cobranca.valor)}</Dado>
          <Dado rotulo="Pago">{formatarDinheiro(cobranca.total_pago)}</Dado>
          <Dado rotulo="Saldo">{formatarDinheiro(cobranca.saldo)}</Dado>
          <Dado rotulo="Vencimento">{cobranca.data_vencimento ? formatarData(cobranca.data_vencimento) : "-"}</Dado>
          {cobranca.cancelada && cobranca.motivo_cancelamento && (
            <Dado rotulo="Motivo do cancelamento">{ROTULO_MOTIVO_CANCELAMENTO[cobranca.motivo_cancelamento]}</Dado>
          )}
        </Box>
        {acoes.size > 0 && (
          <Stack direction="row" sx={{ flexWrap: "wrap", gap: 1, mt: 3 }}>
            {acoes.has("registrar_pagamento") && (
              <Button variant="contained" onClick={() => setAberto({ tipo: "registrar" })}>
                Registrar pagamento
              </Button>
            )}
            {acoes.has("alterar_vencimento") && (
              <Button variant="outlined" onClick={() => setAberto({ tipo: "vencimento" })}>
                Alterar vencimento
              </Button>
            )}
            {acoes.has("alterar_valor") && (
              <Button variant="outlined" onClick={() => setAberto({ tipo: "valor" })}>
                Alterar valor
              </Button>
            )}
            {acoes.has("cancelar") && (
              <Button variant="outlined" color="error" onClick={() => setAberto({ tipo: "cancelar" })}>
                Cancelar cobrança
              </Button>
            )}
          </Stack>
        )}
      </Paper>

      <Paper variant="outlined" sx={{ p: { xs: 2, sm: 3 } }}>
        <Typography variant="h6" component="h2" gutterBottom>
          Pagamentos
        </Typography>
        {cobranca.pagamentos.length === 0 ? (
          <Typography color="text.secondary">Nenhum pagamento registrado.</Typography>
        ) : (
          <TableContainer>
            <Table size="small" aria-label="Pagamentos">
              <TableHead>
                <TableRow>
                  <TableCell>Data</TableCell>
                  <TableCell align="right">Valor</TableCell>
                  <TableCell>Forma</TableCell>
                  <TableCell>Registrado por</TableCell>
                  {(acoes.has("corrigir_pagamento") || acoes.has("excluir_pagamento")) && (
                    <TableCell align="right">Ações</TableCell>
                  )}
                </TableRow>
              </TableHead>
              <TableBody>
                {cobranca.pagamentos.map((pagamento, indice) => (
                  <TableRow key={pagamento.id}>
                    <TableCell>{formatarData(pagamento.data_pagamento)}</TableCell>
                    <TableCell align="right">{formatarDinheiro(pagamento.valor)}</TableCell>
                    <TableCell>{ROTULO_FORMA[pagamento.forma_pagamento]}</TableCell>
                    <TableCell>{pagamento.registrado_por_nome ?? "-"}</TableCell>
                    {(acoes.has("corrigir_pagamento") || acoes.has("excluir_pagamento")) && (
                      <TableCell align="right" sx={{ whiteSpace: "nowrap" }}>
                        {acoes.has("corrigir_pagamento") && (
                          <IconButton
                            aria-label={`Corrigir pagamento ${indice + 1}`}
                            onClick={() => setAberto({ tipo: "corrigir", pagamento })}
                          >
                            <EditIcon />
                          </IconButton>
                        )}
                        {acoes.has("excluir_pagamento") && (
                          <IconButton
                            aria-label={`Excluir pagamento ${indice + 1}`}
                            onClick={() => {
                              setErroExclusao(null);
                              setAberto({ tipo: "excluir", pagamento });
                            }}
                          >
                            <DeleteIcon />
                          </IconButton>
                        )}
                      </TableCell>
                    )}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
        )}
      </Paper>

      {aberto?.tipo === "registrar" && (
        <DialogoRegistrarPagamento cobranca={cobranca} aoConcluir={concluir} aoFechar={() => setAberto(null)} />
      )}
      {aberto?.tipo === "corrigir" && (
        <DialogoCorrigirPagamento pagamento={aberto.pagamento} aoConcluir={concluir} aoFechar={() => setAberto(null)} />
      )}
      {(aberto?.tipo === "valor" || aberto?.tipo === "vencimento") && (
        <DialogoAlterarCobranca
          cobranca={cobranca}
          modo={aberto.tipo}
          aoConcluir={concluir}
          aoFechar={() => setAberto(null)}
        />
      )}
      {aberto?.tipo === "cancelar" && (
        <DialogoCancelarCobranca cobranca={cobranca} aoConcluir={concluir} aoFechar={() => setAberto(null)} />
      )}
      <DialogoConfirmacao
        aberto={aberto?.tipo === "excluir"}
        titulo="Excluir pagamento"
        mensagem={
          aberto?.tipo === "excluir"
            ? `Excluir o pagamento de ${formatarDinheiro(aberto.pagamento.valor)}, de ${formatarData(aberto.pagamento.data_pagamento)}? A exclusão fica registrada na auditoria.`
            : ""
        }
        rotuloConfirmar="Excluir"
        perigoso
        ocupado={ocupado}
        erro={erroExclusao}
        aoConfirmar={() => aberto?.tipo === "excluir" && excluir(aberto.pagamento)}
        aoCancelar={() => setAberto(null)}
      />
    </Box>
  );
}
