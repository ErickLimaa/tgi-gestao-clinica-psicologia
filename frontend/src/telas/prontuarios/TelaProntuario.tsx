// Prontuário do paciente (/pacientes/:id/prontuario). Conteúdo clínico: o texto
// vive só na memória da tela (DF4-3). A tela lê o prontuário uma vez ao abrir,
// porque cada leitura grava "visualizar" na auditoria (D-E7-3), e depois de
// salvar usa a resposta do próprio salvamento. Só o psicólogo responsável
// acessa; para os outros, aparece o detalhe do 403 do backend (D-E7-2).

import { useEffect, useRef, useState } from "react";
import { Link as LinkDoRoteador, useNavigate, useParams } from "react-router";
import {
  Alert,
  Box,
  Button,
  Chip,
  Grid,
  CircularProgress,
  Paper,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  Typography,
} from "@mui/material";

import { alterarProntuario, obterProntuarioDoPaciente, reabrirProntuario } from "../../api/clinico";
import { ErroApi, MENSAGEM_GENERICA } from "../../api/cliente";
import { obterPaciente } from "../../api/pacientes";
import type { PacienteDetalhe, Prontuario } from "../../api/tipos";
import { useReentradaClinica } from "../../auth/ContextoAuth";
import { ProtecaoDeTexto } from "../../auth/ProtecaoDeTexto";
import { useMensagens } from "../../componentes/Mensagens";
import { formatarData, formatarDataHora } from "../../utilitarios/datas";
import { NomePaciente } from "../pacientes/NomePaciente";
import { AvisoVersaoMaisNova } from "./AvisoVersaoMaisNova";
import { DialogoEncerrar } from "./DialogoEncerrar";
import { ROTULO_MOTIVO, ROTULO_SITUACAO_PRONTUARIO, ROTULO_SITUACAO_SESSAO, textoOuNull } from "./rotulos";

export const SEM_PRONTUARIO = "Este paciente ainda não tem prontuário. Ele é aberto ao registrar a primeira sessão.";

function comoErroApi(falha: unknown): ErroApi {
  return falha instanceof ErroApi ? falha : new ErroApi(0, MENSAGEM_GENERICA);
}

interface Textos {
  demanda: string;
  objetivos: string;
}

function textosDe(prontuario: Prontuario): Textos {
  return { demanda: prontuario.demanda_inicial ?? "", objetivos: prontuario.objetivos_trabalho ?? "" };
}

export function TelaProntuario() {
  const { id: pacienteId } = useParams() as { id: string };
  const comReentrada = useReentradaClinica();
  const { sucesso } = useMensagens();
  const navegar = useNavigate();
  const [paciente, setPaciente] = useState<PacienteDetalhe | null>(null);
  const [prontuario, setProntuario] = useState<Prontuario | null>(null);
  const [textos, setTextos] = useState<Textos>({ demanda: "", objetivos: "" });
  const [semProntuario, setSemProntuario] = useState(false);
  const [erroAoCarregar, setErroAoCarregar] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  // 409 com versão mais nova: o texto digitado fica, e esta é a versão salva,
  // que só substitui o texto se a pessoa pedir.
  const [versaoMaisNova, setVersaoMaisNova] = useState<Prontuario | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [encerrando, setEncerrando] = useState(false);
  const lidoPara = useRef<string | null>(null);

  async function carregar() {
    try {
      const lido = await comReentrada(() => obterProntuarioDoPaciente(pacienteId));
      setProntuario(lido);
      setTextos(textosDe(lido));
      setPaciente(await obterPaciente(pacienteId));
    } catch (falha) {
      const erroApi = comoErroApi(falha);
      if (erroApi.status !== 404) {
        setErroAoCarregar(erroApi.detalhe);
        return;
      }
      // 404: o paciente existe sem prontuário, ou o paciente não existe. A
      // leitura do cadastro diferencia, sem depender do texto da mensagem.
      try {
        setPaciente(await obterPaciente(pacienteId));
        setSemProntuario(true);
      } catch (falhaPaciente) {
        setErroAoCarregar(comoErroApi(falhaPaciente).detalhe);
      }
    }
  }

  // Uma leitura só por abertura, mesmo com o StrictMode montando duas vezes.
  useEffect(() => {
    if (lidoPara.current === pacienteId) {
      return;
    }
    lidoPara.current = pacienteId;
    void carregar();
  }, [pacienteId]); // carregar lê o pacienteId atual; nada mais muda a leitura

  const emAcompanhamento = prontuario?.situacao === "em_acompanhamento";
  const sujo =
    prontuario !== null &&
    (textos.demanda !== (prontuario.demanda_inicial ?? "") || textos.objetivos !== (prontuario.objetivos_trabalho ?? ""));

  /**
   * Salva com o atualizado_em lido ao abrir ou, em "Salvar meu texto mesmo
   * assim", com o da versão mais nova, guardado na releitura do 409.
   */
  async function salvar(atualizadoEm = prontuario?.atualizado_em) {
    if (!prontuario || !atualizadoEm) {
      return;
    }
    setErro(null);
    setSalvando(true);
    try {
      const salvo = await comReentrada(() =>
        alterarProntuario(prontuario.id, {
          demanda_inicial: textoOuNull(textos.demanda),
          objetivos_trabalho: textoOuNull(textos.objetivos),
          atualizado_em: atualizadoEm,
        }),
      );
      setProntuario(salvo);
      setTextos(textosDe(salvo));
      setVersaoMaisNova(null);
      sucesso("Prontuário salvo.");
    } catch (falha) {
      const erroApi = comoErroApi(falha);
      if (erroApi.status === 409 && (await guardarVersaoMaisNova(atualizadoEm))) {
        return;
      }
      setErro(erroApi.detalhe);
    } finally {
      setSalvando(false);
    }
  }

  /**
   * No 409, relê. Se o atualizado_em mudou, há uma versão salva mais nova, de
   * outra janela: o texto digitado fica na tela, e a versão salva só entra se a
   * pessoa pedir (diferente da DF2-5, que recarrega os dados). A versão, com o
   * atualizado_em dela, fica guardada para "Salvar meu texto mesmo assim". Se
   * o atualizado_em é o mesmo do salvamento recusado, é outro conflito, e
   * aparece o detalhe.
   */
  async function guardarVersaoMaisNova(atualizadoEmEnviado: string): Promise<boolean> {
    // Com o atualizado_em da versão já conhecida ("Salvar meu texto mesmo
    // assim"), o 409 é outro conflito: aparece o detalhe, sem reler de novo.
    if (atualizadoEmEnviado === versaoMaisNova?.atualizado_em) {
      return false;
    }
    try {
      const atual = await comReentrada(() => obterProntuarioDoPaciente(pacienteId));
      if (atual.atualizado_em === atualizadoEmEnviado) {
        return false;
      }
      setVersaoMaisNova(atual);
      return true;
    } catch {
      return false;
    }
  }

  function carregarVersaoSalva() {
    if (versaoMaisNova) {
      setProntuario(versaoMaisNova);
      setTextos(textosDe(versaoMaisNova));
      setVersaoMaisNova(null);
    }
  }

  async function reabrir() {
    if (!prontuario) {
      return;
    }
    setErro(null);
    try {
      const reaberto = await comReentrada(() => reabrirProntuario(prontuario.id));
      setProntuario(reaberto);
      setTextos(textosDe(reaberto));
      sucesso("Prontuário reaberto.");
    } catch (falha) {
      setErro(comoErroApi(falha).detalhe);
    }
  }

  if (erroAoCarregar) {
    return (
      <Stack spacing={2} sx={{ maxWidth: 640 }}>
        <Alert severity="error">{erroAoCarregar}</Alert>
        <Button component={LinkDoRoteador} to={`/pacientes/${pacienteId}`} sx={{ alignSelf: "flex-start" }}>
          Voltar ao paciente
        </Button>
      </Stack>
    );
  }

  if (!paciente || (!prontuario && !semProntuario)) {
    return (
      <Box sx={{ display: "flex", justifyContent: "center", p: 6 }}>
        <CircularProgress aria-label="Carregando" />
      </Box>
    );
  }

  const cabecalho = (
    <Box sx={{ mb: 3 }}>
      <Button component={LinkDoRoteador} to={`/pacientes/${pacienteId}`} sx={{ mb: 1 }}>
        Voltar ao paciente
      </Button>
      <Typography variant="overline" color="text.secondary" component="p">
        Prontuário
      </Typography>
      <NomePaciente paciente={paciente} variante="cabecalho" />
    </Box>
  );

  if (semProntuario || !prontuario) {
    return (
      <Box>
        {cabecalho}
        <Alert severity="info">{SEM_PRONTUARIO}</Alert>
      </Box>
    );
  }

  return (
    <Box>
      <ProtecaoDeTexto sujo={sujo} />
      {cabecalho}
      <Stack direction="row" spacing={1} sx={{ alignItems: "center", mb: 2, flexWrap: "wrap" }}>
        <Chip
          label={ROTULO_SITUACAO_PRONTUARIO[prontuario.situacao]}
          color={emAcompanhamento ? "primary" : "default"}
          variant="outlined"
          size="small"
        />
        <Typography color="text.secondary">Aberto em {formatarData(prontuario.data_abertura)}</Typography>
        <Box sx={{ flexGrow: 1 }} />
        {/* DF8-2: o "Encerrar" saiu do topo; vai para o fim da página. */}
        {!emAcompanhamento && (
          <Button variant="contained" onClick={reabrir}>
            Reabrir
          </Button>
        )}
      </Stack>

      <Stack spacing={2} sx={{ mb: 2 }}>
        {versaoMaisNova && (
          <AvisoVersaoMaisNova
            aoCarregar={carregarVersaoSalva}
            aoSalvarMesmoAssim={() => salvar(versaoMaisNova.atualizado_em)}
            ocupado={salvando}
          />
        )}
        {erro && <Alert severity="error">{erro}</Alert>}
      </Stack>

      {/* DF8-1: campos clínicos à esquerda; sessões e encerramentos à direita, em telas largas. */}
      <Grid container spacing={3}>
      <Grid size={{ xs: 12, md: 8 }}>
      <Paper variant="outlined" sx={{ p: { xs: 2, sm: 3 } }}>
        <Stack spacing={2}>
          <TextField
            id="prontuario-demanda"
            label="Demanda inicial"
            multiline
            minRows={4}
            value={textos.demanda}
            onChange={(evento) => setTextos((atual) => ({ ...atual, demanda: evento.target.value }))}
            slotProps={{ htmlInput: { readOnly: !emAcompanhamento } }}
            helperText={emAcompanhamento ? undefined : "Prontuário encerrado: reabra para editar."}
          />
          <TextField
            id="prontuario-objetivos"
            label="Objetivos do trabalho"
            multiline
            minRows={4}
            value={textos.objetivos}
            onChange={(evento) => setTextos((atual) => ({ ...atual, objetivos: evento.target.value }))}
            slotProps={{ htmlInput: { readOnly: !emAcompanhamento } }}
          />
          {emAcompanhamento && (
            <Button variant="contained" onClick={() => salvar()} disabled={!sujo || salvando} sx={{ alignSelf: "flex-start" }}>
              {salvando ? "Salvando..." : "Salvar"}
            </Button>
          )}
        </Stack>
      </Paper>
      </Grid>

      <Grid size={{ xs: 12, md: 4 }}>
      <Stack spacing={3}>
      <Paper variant="outlined" sx={{ p: { xs: 2, sm: 3 } }}>
        <Typography variant="h6" component="h2" gutterBottom>
          Sessões
        </Typography>
        {prontuario.sessoes.length === 0 ? (
          <Typography color="text.secondary">Nenhuma sessão registrada.</Typography>
        ) : (
          <TableContainer>
            <Table size="small" aria-label="Sessões">
              <TableHead>
                <TableRow>
                  <TableCell>Atendimento</TableCell>
                  <TableCell>Situação</TableCell>
                  <TableCell>Finalizada em</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {prontuario.sessoes.map((sessao) => (
                  <TableRow key={sessao.id} hover onClick={() => navegar(`/sessoes/${sessao.id}`)} sx={{ cursor: "pointer" }}>
                    <TableCell>{formatarDataHora(sessao.data_atendimento)}</TableCell>
                    <TableCell>{ROTULO_SITUACAO_SESSAO[sessao.situacao_registro]}</TableCell>
                    <TableCell>{sessao.finalizado_em ? formatarDataHora(sessao.finalizado_em) : "-"}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
        )}
      </Paper>

      <Paper variant="outlined" sx={{ p: { xs: 2, sm: 3 } }}>
        <Typography variant="h6" component="h2" gutterBottom>
          Encerramentos
        </Typography>
        {prontuario.encerramentos.length === 0 ? (
          <Typography color="text.secondary">Nenhum encerramento.</Typography>
        ) : (
          <Stack component="ul" spacing={1.5} sx={{ listStyle: "none", m: 0, p: 0 }} aria-label="Encerramentos">
            {prontuario.encerramentos.map((encerramento) => (
              <Box component="li" key={encerramento.id}>
                <Typography sx={{ fontWeight: 600 }}>
                  {formatarData(encerramento.data_encerramento)}: {ROTULO_MOTIVO[encerramento.motivo]}
                </Typography>
                {encerramento.observacoes && (
                  <Typography color="text.secondary" sx={{ whiteSpace: "pre-wrap" }}>
                    {encerramento.observacoes}
                  </Typography>
                )}
              </Box>
            ))}
          </Stack>
        )}
      </Paper>
      </Stack>
      </Grid>
      </Grid>

      {/* DF8-2: ação destrutiva numa área separada, no fim da página, com confirmação. */}
      {emAcompanhamento && (
        <Box role="region" aria-label="Encerrar prontuário" sx={{ mt: 4, pt: 2, borderTop: 1, borderColor: "divider" }}>
          <Button color="error" onClick={() => setEncerrando(true)} disabled={sujo}>
            Encerrar prontuário
          </Button>
          {sujo && (
            <Typography variant="body2" color="text.secondary">
              Salve as alterações antes de encerrar.
            </Typography>
          )}
        </Box>
      )}

      {encerrando && (
        <DialogoEncerrar
          prontuario={prontuario}
          aoConcluir={(encerrado) => {
            setEncerrando(false);
            setProntuario(encerrado);
            setTextos(textosDe(encerrado));
            sucesso("Prontuário encerrado.");
          }}
          aoFechar={() => setEncerrando(false)}
        />
      )}
    </Box>
  );
}
