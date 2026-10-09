// Sessão (/sessoes/:id). Conteúdo clínico: o texto vive só na memória da tela
// (DF4-3). A leitura da sessão grava "visualizar" na auditoria (D-E7-3), uma
// vez ao abrir; o cabeçalho usa as leituras não clínicas do agendamento e do
// cadastro do paciente. Rascunho é editável; finalizada só recebe adendos.

import { useEffect, useRef, useState } from "react";
import { Link as LinkDoRoteador, useNavigate, useParams } from "react-router";
import { Alert, Box, Button, Chip, CircularProgress, Paper, Stack, TextField, Typography } from "@mui/material";
import dayjs from "dayjs";

import { obterAgendamento } from "../../api/agenda";
import { alterarSessao, criarAdendo, excluirSessao, finalizarSessao, obterSessao } from "../../api/clinico";
import { ErroApi, MENSAGEM_GENERICA } from "../../api/cliente";
import { obterPaciente } from "../../api/pacientes";
import type { Agendamento, PacienteDetalhe, Sessao } from "../../api/tipos";
import { useAuth, useReentradaClinica } from "../../auth/ContextoAuth";
import { ProtecaoDeTexto } from "../../auth/ProtecaoDeTexto";
import { DialogoConfirmacao } from "../../componentes/DialogoConfirmacao";
import { useMensagens } from "../../componentes/Mensagens";
import { FUSO_CLINICA, formatarDataHora } from "../../utilitarios/datas";
import { NomePaciente } from "../pacientes/NomePaciente";
import { AvisoVersaoMaisNova } from "./AvisoVersaoMaisNova";
import { ROTULO_SITUACAO_SESSAO, textoOuNull } from "./rotulos";

export const CONFIRMA_FINALIZAR =
  "Depois de finalizada, a sessão não pode mais ser alterada. Correções só por adendo. " +
  "As anotações em tópicos serão apagadas.";
export const CONFIRMA_EXCLUIR = "O rascunho será excluído.";
export const CONFIRMA_ADENDO = "O adendo não pode ser alterado nem excluído depois.";
export const FALTA_EVOLUCAO = "Preencha o registro de evolução antes de finalizar a sessão.";

function comoErroApi(falha: unknown): ErroApi {
  return falha instanceof ErroApi ? falha : new ErroApi(0, MENSAGEM_GENERICA);
}

interface Textos {
  topicos: string;
  evolucao: string;
}

function textosDe(sessao: Sessao): Textos {
  return { topicos: sessao.anotacoes_topicos ?? "", evolucao: sessao.registro_evolucao ?? "" };
}

type Confirmacao = "finalizar" | "excluir" | "adendo";

export function TelaSessao() {
  const { id } = useParams() as { id: string };
  const { usuario } = useAuth();
  const comReentrada = useReentradaClinica();
  const { sucesso } = useMensagens();
  const navegar = useNavigate();
  const [sessao, setSessao] = useState<Sessao | null>(null);
  const [agendamento, setAgendamento] = useState<Agendamento | null>(null);
  const [paciente, setPaciente] = useState<PacienteDetalhe | null>(null);
  const [textos, setTextos] = useState<Textos>({ topicos: "", evolucao: "" });
  const [adendo, setAdendo] = useState("");
  const [erroAoCarregar, setErroAoCarregar] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  // 409 com versão mais nova: o texto digitado fica, e esta é a versão salva,
  // que só substitui o texto se a pessoa pedir.
  const [versaoMaisNova, setVersaoMaisNova] = useState<Sessao | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [confirmacao, setConfirmacao] = useState<Confirmacao | null>(null);
  const [saindoPara, setSaindoPara] = useState<string | null>(null);
  const lidoPara = useRef<string | null>(null);

  // Uma leitura só por abertura, mesmo com o StrictMode montando duas vezes.
  useEffect(() => {
    if (lidoPara.current === id) {
      return;
    }
    lidoPara.current = id;
    (async () => {
      try {
        const lida = await comReentrada(() => obterSessao(id));
        setSessao(lida);
        setTextos(textosDe(lida));
        const doAtendimento = await obterAgendamento(lida.agendamento_id);
        setAgendamento(doAtendimento);
        setPaciente(await obterPaciente(doAtendimento.paciente_id));
      } catch (falha) {
        setErroAoCarregar(comoErroApi(falha).detalhe);
      }
    })();
  }, [id, comReentrada]);

  // Depois de excluir o rascunho, a proteção sai antes de navegar.
  useEffect(() => {
    if (saindoPara) {
      navegar(saindoPara, { replace: true });
    }
  }, [saindoPara, navegar]);

  const rascunho = sessao?.situacao_registro === "rascunho";
  const sujoRascunho =
    sessao !== null &&
    rascunho &&
    (textos.topicos !== (sessao.anotacoes_topicos ?? "") || textos.evolucao !== (sessao.registro_evolucao ?? ""));
  const sujo = saindoPara === null && (sujoRascunho || adendo.trim() !== "");

  function nomeDe(usuarioId: string | null): string {
    return usuarioId && usuario && usuarioId === usuario.id ? usuario.nome : "Outro usuário";
  }

  /**
   * Salva o rascunho e devolve a versão salva. Usa o atualizado_em lido ao
   * abrir ou, em "Salvar meu texto mesmo assim", o da versão mais nova.
   */
  async function salvarRascunho(atual: Sessao, atualizadoEm = atual.atualizado_em): Promise<Sessao> {
    return comReentrada(() =>
      alterarSessao(atual.id, {
        anotacoes_topicos: textoOuNull(textos.topicos),
        registro_evolucao: textoOuNull(textos.evolucao),
        atualizado_em: atualizadoEm,
      }),
    );
  }

  async function tratarErro(falha: unknown, atualizadoEmEnviado: string | undefined) {
    const erroApi = comoErroApi(falha);
    // Com o atualizado_em da versão já conhecida ("Salvar meu texto mesmo
    // assim"), o 409 é outro conflito, como a sessão finalizada na outra
    // janela: aparece o detalhe, sem reler de novo.
    const jaConhecida = atualizadoEmEnviado === versaoMaisNova?.atualizado_em;
    if (erroApi.status === 409 && atualizadoEmEnviado && !jaConhecida) {
      // Relê. Se o atualizado_em mudou, há uma versão salva mais nova, de outra
      // janela: o texto digitado fica, e a versão salva só entra se a pessoa
      // pedir (diferente da DF2-5, que recarrega os dados). A versão, com o
      // atualizado_em dela, fica guardada para "Salvar meu texto mesmo assim".
      // Se é o mesmo atualizado_em enviado (por exemplo, a outra janela
      // finalizou a sessão), é outro conflito, e aparece o detalhe.
      try {
        const atual = await comReentrada(() => obterSessao(id));
        if (atual.atualizado_em !== atualizadoEmEnviado) {
          setVersaoMaisNova(atual);
          return;
        }
      } catch {
        // Fica o detalhe do 409
      }
    }
    setErro(erroApi.detalhe);
  }

  async function executar(acao: () => Promise<void>, atualizadoEmEnviado = sessao?.atualizado_em) {
    setErro(null);
    setOcupado(true);
    try {
      await acao();
    } catch (falha) {
      await tratarErro(falha, atualizadoEmEnviado);
    } finally {
      setOcupado(false);
      setConfirmacao(null);
    }
  }

  const salvar = () =>
    executar(async () => {
      const salva = await salvarRascunho(sessao as Sessao);
      setSessao(salva);
      setTextos(textosDe(salva));
      setVersaoMaisNova(null);
      sucesso("Rascunho salvo.");
    });

  /** Por cima da versão salva na outra janela, com o atualizado_em dela. */
  const salvarMesmoAssim = (versao: Sessao) =>
    executar(async () => {
      const salva = await salvarRascunho(sessao as Sessao, versao.atualizado_em);
      setSessao(salva);
      setTextos(textosDe(salva));
      setVersaoMaisNova(null);
      sucesso("Rascunho salvo.");
    }, versao.atualizado_em);

  const finalizar = () =>
    executar(async () => {
      let atual = sessao as Sessao;
      if (sujoRascunho) {
        atual = await salvarRascunho(atual);
        setSessao(atual);
      }
      const finalizada = await comReentrada(() => finalizarSessao(atual.id, atual.atualizado_em));
      setSessao(finalizada);
      setTextos(textosDe(finalizada));
      setVersaoMaisNova(null);
      sucesso("Sessão finalizada.");
    });

  const excluir = () =>
    executar(async () => {
      await comReentrada(() => excluirSessao(id));
      sucesso("Rascunho excluído.");
      setSaindoPara(agendamento ? `/pacientes/${agendamento.paciente_id}/prontuario` : "/prontuarios");
    });

  const acrescentarAdendo = () =>
    executar(async () => {
      const novo = await comReentrada(() => criarAdendo(id, adendo));
      setSessao((atual) => (atual ? { ...atual, adendos: [...atual.adendos, novo] } : atual));
      setAdendo("");
      sucesso("Adendo acrescentado.");
    });

  function pedirFinalizacao() {
    setErro(null);
    if (!textos.evolucao.trim()) {
      setErro(FALTA_EVOLUCAO);
      return;
    }
    setConfirmacao("finalizar");
  }

  if (erroAoCarregar) {
    return (
      <Stack spacing={2} sx={{ maxWidth: 640 }}>
        <Alert severity="error">{erroAoCarregar}</Alert>
        <Button component={LinkDoRoteador} to="/prontuarios" sx={{ alignSelf: "flex-start" }}>
          Ir para os prontuários
        </Button>
      </Stack>
    );
  }

  if (!sessao || !agendamento || !paciente) {
    return (
      <Box sx={{ display: "flex", justifyContent: "center", p: 6 }}>
        <CircularProgress aria-label="Carregando" />
      </Box>
    );
  }

  const inicio = dayjs(agendamento.inicio).tz(FUSO_CLINICA);
  const fim = dayjs(agendamento.fim).tz(FUSO_CLINICA);

  return (
    // DF8-1: os campos de texto ocupam a largura útil.
    <Box>
      <ProtecaoDeTexto sujo={sujo} />
      <Button component={LinkDoRoteador} to={`/pacientes/${agendamento.paciente_id}/prontuario`} sx={{ mb: 1 }}>
        Voltar ao prontuário
      </Button>
      <Typography variant="overline" color="text.secondary" component="p">
        Sessão
      </Typography>
      <NomePaciente paciente={paciente} variante="cabecalho" />
      <Stack direction="row" spacing={1} sx={{ alignItems: "center", mt: 1, mb: 3, flexWrap: "wrap" }}>
        <Typography color="text.secondary">
          Atendimento em {inicio.format("dddd, DD/MM/YYYY")}, das {inicio.format("HH:mm")} às {fim.format("HH:mm")}
        </Typography>
        <Chip
          label={ROTULO_SITUACAO_SESSAO[sessao.situacao_registro]}
          color={rascunho ? "default" : "primary"}
          variant="outlined"
          size="small"
        />
      </Stack>

      <Stack spacing={2} sx={{ mb: 2 }}>
        {versaoMaisNova && (
          <AvisoVersaoMaisNova
            aoCarregar={() => {
              setSessao(versaoMaisNova);
              setTextos(textosDe(versaoMaisNova));
              setVersaoMaisNova(null);
            }}
            aoSalvarMesmoAssim={() => salvarMesmoAssim(versaoMaisNova)}
            ocupado={ocupado}
          />
        )}
        {erro && <Alert severity="error">{erro}</Alert>}
      </Stack>

      {rascunho ? (
        <Paper variant="outlined" sx={{ p: { xs: 2, sm: 3 } }}>
          <Stack spacing={2}>
            <TextField
              id="sessao-topicos"
              label="Anotações em tópicos"
              multiline
              minRows={5}
              value={textos.topicos}
              onChange={(evento) => setTextos((atual) => ({ ...atual, topicos: evento.target.value }))}
              helperText="Apagadas ao finalizar."
            />
            <TextField
              id="sessao-evolucao"
              label="Registro de evolução"
              multiline
              minRows={8}
              value={textos.evolucao}
              onChange={(evento) => setTextos((atual) => ({ ...atual, evolucao: evento.target.value }))}
            />
            <Stack direction="row" spacing={1} sx={{ flexWrap: "wrap", gap: 1 }}>
              <Button variant="contained" onClick={salvar} disabled={!sujoRascunho || ocupado}>
                Salvar rascunho
              </Button>
              <Button variant="outlined" onClick={pedirFinalizacao} disabled={ocupado}>
                Finalizar
              </Button>
              <Box sx={{ flexGrow: 1 }} />
              <Button color="error" onClick={() => setConfirmacao("excluir")} disabled={ocupado}>
                Excluir rascunho
              </Button>
            </Stack>
          </Stack>
        </Paper>
      ) : (
        <Stack spacing={3}>
          <Paper variant="outlined" sx={{ p: { xs: 2, sm: 3 } }}>
            <Typography variant="h6" component="h2" gutterBottom>
              Registro de evolução
            </Typography>
            <Typography sx={{ whiteSpace: "pre-wrap" }} data-testid="evolucao-finalizada">
              {sessao.registro_evolucao}
            </Typography>
            <Typography variant="body2" color="text.secondary" sx={{ mt: 2 }}>
              Finalizada em {sessao.finalizado_em ? formatarDataHora(sessao.finalizado_em) : "-"} por{" "}
              {nomeDe(sessao.finalizado_por)}.
            </Typography>
          </Paper>

          <Paper variant="outlined" sx={{ p: { xs: 2, sm: 3 } }}>
            <Typography variant="h6" component="h2" gutterBottom>
              Adendos
            </Typography>
            {sessao.adendos.length === 0 ? (
              <Typography color="text.secondary" sx={{ mb: 2 }}>
                Nenhum adendo.
              </Typography>
            ) : (
              <Stack component="ul" spacing={2} aria-label="Adendos" sx={{ listStyle: "none", m: 0, mb: 2, p: 0 }}>
                {sessao.adendos.map((item) => (
                  <Box component="li" key={item.id}>
                    <Typography variant="body2" color="text.secondary">
                      {nomeDe(item.autor_id)}, {formatarDataHora(item.criado_em)}
                    </Typography>
                    <Typography sx={{ whiteSpace: "pre-wrap" }}>{item.texto}</Typography>
                  </Box>
                ))}
              </Stack>
            )}
            <Stack spacing={1}>
              <TextField
                id="sessao-adendo"
                label="Novo adendo"
                multiline
                minRows={3}
                value={adendo}
                onChange={(evento) => setAdendo(evento.target.value)}
              />
              <Button
                variant="contained"
                onClick={() => setConfirmacao("adendo")}
                disabled={!adendo.trim() || ocupado}
                sx={{ alignSelf: "flex-start" }}
              >
                Acrescentar adendo
              </Button>
            </Stack>
          </Paper>
        </Stack>
      )}

      <DialogoConfirmacao
        aberto={confirmacao === "finalizar"}
        titulo="Finalizar sessão"
        mensagem={CONFIRMA_FINALIZAR}
        rotuloConfirmar="Finalizar"
        ocupado={ocupado}
        aoConfirmar={finalizar}
        aoCancelar={() => setConfirmacao(null)}
      />
      <DialogoConfirmacao
        aberto={confirmacao === "excluir"}
        titulo="Excluir rascunho"
        mensagem={CONFIRMA_EXCLUIR}
        rotuloConfirmar="Excluir"
        perigoso
        ocupado={ocupado}
        aoConfirmar={excluir}
        aoCancelar={() => setConfirmacao(null)}
      />
      <DialogoConfirmacao
        aberto={confirmacao === "adendo"}
        titulo="Acrescentar adendo"
        mensagem={CONFIRMA_ADENDO}
        rotuloConfirmar="Acrescentar"
        ocupado={ocupado}
        aoConfirmar={acrescentarAdendo}
        aoCancelar={() => setConfirmacao(null)}
      />
    </Box>
  );
}
