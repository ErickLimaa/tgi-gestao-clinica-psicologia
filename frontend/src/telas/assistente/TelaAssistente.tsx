// Assistente de IA (F7, DF7-1). Só o psicólogo; o backend garante (V11).
//
// A conversa vive só no estado desta tela: nada vai para o armazenamento do
// navegador, para o endereço, para o console nem para outro lugar. Ao sair da
// tela, sair do sistema (inclusive por inatividade) ou trocar de usuário, ela
// some. O 401 durante uma pergunta abre o diálogo de reentrada, e a conversa
// continua (comReentrada).
//
// A pergunta vinda da tela inicial (DF7-2) chega pelo estado da navegação, é
// lida uma vez e sai do histórico. Uma marca na memória impede que o modo
// estrito do React a envie duas vezes (cada envio gasta cota e grava auditoria).

import { useEffect, useRef, useState } from "react";
import { useBlocker, useLocation, useNavigate } from "react-router";
import { Alert, Box, Button, Chip, CircularProgress, Paper, Stack, Typography } from "@mui/material";

import { ErroApi, MENSAGEM_GENERICA } from "../../api/cliente";
import { perguntarAoAssistente } from "../../api/ia";
import type { RespostaIa } from "../../api/tipos";
import { useAuth } from "../../auth/ContextoAuth";
import { DialogoConfirmacao } from "../../componentes/DialogoConfirmacao";
import { CAMPO_VAZIO, CampoPergunta } from "./CampoPergunta";
import type { ValorDoCampo } from "./CampoPergunta";
import type { DecisaoSugestao } from "./CartaoSugestao";
import { CartaoSugestao } from "./CartaoSugestao";
import { DadosDaResposta } from "./DadosDaResposta";
import type { Envio } from "./mencoes";
import { montarEnvio, trocarMarcadores } from "./mencoes";

export const TEXTO_DO_TOPO = "O assistente responde sobre agenda e finanças. Ele não acessa prontuários nem sessões.";
export const PERGUNTA_SAIR_COM_SUGESTAO = "Há sugestões sem decisão. Se sair, elas não aparecerão mais.";

/** Perguntas de exemplo da conversa vazia (DF8-12): clicar envia, como os atalhos da tela inicial. */
export const EXEMPLOS_DE_PERGUNTA = [
  "Quais são meus horários livres nesta semana?",
  "Quantos atendimentos realizei este mês?",
  "Quais cobranças estão pendentes?",
  "Quantas faltas tive no mês passado?",
];

/** Largura de leitura da conversa e do campo (DF8-1). */
const LARGURA_DA_CONVERSA = 900;

/** Estado da navegação vindo da tela inicial: só a pergunta, nunca pelo endereço. */
export interface EstadoAssistente {
  pergunta: string;
}

interface ItemDaConversa {
  chave: number;
  /** O texto como o psicólogo viu, com os nomes. */
  exibido: string;
  envio: Envio;
  situacao: "consultando" | "respondido" | "erro";
  resposta?: RespostaIa;
  erro?: ErroApi;
  decisao?: DecisaoSugestao;
}

function TextoComNomes({ texto, envio }: { texto: string; envio: Envio }) {
  return (
    <Typography component="div" sx={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
      {trocarMarcadores(texto, envio.pacientes).map((pedaco, indice) =>
        pedaco.tipo === "paciente" ? (
          <Box key={indice} component="strong" sx={{ color: "primary.dark" }}>
            {pedaco.texto}
          </Box>
        ) : (
          <span key={indice}>{pedaco.texto}</span>
        ),
      )}
    </Typography>
  );
}

function CartaoConversa({
  item,
  aoTentarDeNovo,
  aoMudarDecisao,
  comReentrada,
}: {
  item: ItemDaConversa;
  aoTentarDeNovo: () => void;
  aoMudarDecisao: (decisao: DecisaoSugestao) => void;
  comReentrada: <T>(acao: () => Promise<T>) => Promise<T>;
}) {
  const { resposta } = item;
  const foraDeEscopo = resposta?.resultado === "fora_escopo";
  const podeTentar = item.erro && (item.erro.status === 503 || item.erro.status === 0);
  return (
    <Stack spacing={1} component="article" aria-label="Pergunta e resposta">
      <Paper
        variant="outlined"
        sx={{ alignSelf: "flex-end", maxWidth: "85%", p: 1.5, bgcolor: "#E6F4F2", borderColor: "#B7DDD8" }}
      >
        <Typography variant="caption" color="text.secondary" component="p">
          Você perguntou
        </Typography>
        <Typography sx={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{item.exibido}</Typography>
      </Paper>
      <Paper
        variant="outlined"
        sx={{ alignSelf: "flex-start", width: "100%", maxWidth: 820, p: 2, bgcolor: foraDeEscopo ? "#F4F5F6" : undefined }}
        aria-live="polite"
      >
        {item.situacao === "consultando" && (
          <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
            <CircularProgress size={18} aria-hidden />
            <Typography>Consultando...</Typography>
          </Box>
        )}
        {item.situacao === "erro" && item.erro && (
          <Alert
            severity="error"
            action={
              podeTentar ? (
                <Button color="inherit" size="small" onClick={aoTentarDeNovo}>
                  Tentar de novo
                </Button>
              ) : undefined
            }
          >
            {item.erro.detalhe}
          </Alert>
        )}
        {resposta && (
          <>
            <Box sx={{ color: foraDeEscopo ? "text.secondary" : "text.primary" }}>
              <TextoComNomes texto={resposta.texto} envio={item.envio} />
            </Box>
            {resposta.aviso && (
              <Alert severity="info" sx={{ mt: 1.5 }}>
                {resposta.aviso}
              </Alert>
            )}
            <DadosDaResposta funcao={resposta.funcao} dados={resposta.dados} />
            {resposta.sugestao && item.decisao && (
              <CartaoSugestao
                interacaoId={resposta.interacao_id}
                sugestao={resposta.sugestao}
                decisao={item.decisao}
                aoMudar={aoMudarDecisao}
                comReentrada={comReentrada}
              />
            )}
          </>
        )}
      </Paper>
    </Stack>
  );
}

/** Sair da tela com sugestão sem decisão pede confirmação (DF7-6). */
function AvisoDeSaida({ pendente }: { pendente: boolean }) {
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) => pendente && currentLocation.pathname !== nextLocation.pathname,
  );
  return (
    <DialogoConfirmacao
      aberto={blocker.state === "blocked"}
      titulo="Sair do assistente?"
      mensagem={PERGUNTA_SAIR_COM_SUGESTAO}
      rotuloConfirmar="Sair mesmo assim"
      perigoso
      aoConfirmar={() => blocker.proceed?.()}
      aoCancelar={() => blocker.reset?.()}
    />
  );
}

export function TelaAssistente() {
  const { comReentrada } = useAuth();
  const local = useLocation();
  const navegar = useNavigate();
  const [campo, setCampo] = useState<ValorDoCampo>(CAMPO_VAZIO);
  const [conversa, setConversa] = useState<ItemDaConversa[]>([]);
  // Recusa do backend no campo (DF8-9): a pergunta não sai da tela.
  const [erroDoCampo, setErroDoCampo] = useState<string | null>(null);
  const proximaChave = useRef(1);
  const fim = useRef<HTMLDivElement>(null);
  const perguntaDaInicialLida = useRef(false);
  const consultando = conversa.some((item) => item.situacao === "consultando");
  const comSugestaoPendente = conversa.some(
    (item) => item.decisao && (item.decisao.estado === "pendente" || item.decisao.estado === "vencida"),
  );

  function mudarItem(chave: number, mudanca: Partial<ItemDaConversa>) {
    setConversa((atual) => atual.map((item) => (item.chave === chave ? { ...item, ...mudanca } : item)));
  }

  async function consultar(chave: number, envio: Envio, origem?: ValorDoCampo) {
    mudarItem(chave, { situacao: "consultando", erro: undefined });
    try {
      const resposta = await comReentrada(() =>
        perguntarAoAssistente({ texto: envio.texto, mencoes: envio.mencoes }),
      );
      mudarItem(chave, {
        situacao: "respondido",
        resposta,
        decisao: resposta.sugestao ? { estado: "pendente" } : undefined,
      });
    } catch (falha) {
      const doCampo = falha instanceof ErroApi && falha.status === 422 ? falha.mensagemDoCampo("texto") : undefined;
      if (doCampo && origem) {
        // Recusada no campo, como o nome sem @: a pergunta sai da conversa e
        // volta para o campo, se ele ainda estiver vazio, com a mensagem abaixo.
        setConversa((atual) => atual.filter((item) => item.chave !== chave));
        setCampo((atual) => (atual.texto === "" ? origem : atual));
        setErroDoCampo(falha instanceof ErroApi ? falha.detalhe : doCampo);
        return;
      }
      mudarItem(chave, { situacao: "erro", erro: falha instanceof ErroApi ? falha : new ErroApi(0, MENSAGEM_GENERICA) });
    }
  }

  function enviar(exibido: string, envio: Envio, origem: ValorDoCampo) {
    if (!envio.texto || consultando) {
      return;
    }
    setErroDoCampo(null);
    const chave = proximaChave.current++;
    setConversa((atual) => [...atual, { chave, exibido: exibido.trim(), envio, situacao: "consultando" }]);
    void consultar(chave, envio, origem);
  }

  function enviarDoCampo() {
    const envio = montarEnvio(campo.texto, campo.mencoes);
    if (!envio.texto) {
      return;
    }
    enviar(campo.texto, envio, campo);
    setCampo(CAMPO_VAZIO);
  }

  function enviarTexto(texto: string) {
    enviar(texto, montarEnvio(texto, []), { texto, mencoes: [] });
  }

  function mudarCampo(valor: ValorDoCampo) {
    setCampo(valor);
    setErroDoCampo(null);
  }

  // A pergunta da tela inicial: lida uma vez e retirada do histórico.
  useEffect(() => {
    const estado = local.state as EstadoAssistente | null;
    if (perguntaDaInicialLida.current || !estado?.pergunta) {
      return;
    }
    perguntaDaInicialLida.current = true;
    navegar(local.pathname, { replace: true, state: null });
    enviarTexto(estado.pergunta);
    // Só na abertura da tela.
  }, []);

  // Rola até a última resposta.
  useEffect(() => {
    fim.current?.scrollIntoView?.({ block: "end" });
  }, [conversa]);

  return (
    <Box
      sx={{
        maxWidth: LARGURA_DA_CONVERSA,
        mx: "auto",
        display: "flex",
        flexDirection: "column",
        minHeight: "calc(100vh - 112px)",
      }}
    >
      <Box sx={{ display: "flex", alignItems: "flex-start", gap: 2, flexWrap: "wrap", mb: 2 }}>
        <Box sx={{ flexGrow: 1 }}>
          <Typography variant="h4" component="h1">
            Assistente
          </Typography>
          <Typography color="text.secondary">{TEXTO_DO_TOPO}</Typography>
        </Box>
        {conversa.length > 0 && (
          <Button variant="outlined" onClick={() => setConversa([])} disabled={consultando}>
            Limpar conversa
          </Button>
        )}
      </Box>

      <Stack spacing={2.5} sx={{ flexGrow: 1, pb: 2 }} aria-label="Conversa">
        {conversa.length === 0 && (
          <Box role="group" aria-label="Exemplos de perguntas">
            <Typography color="text.secondary" sx={{ mb: 1 }}>
              Experimente perguntar:
            </Typography>
            <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1 }}>
              {EXEMPLOS_DE_PERGUNTA.map((exemplo) => (
                <Chip key={exemplo} label={exemplo} variant="outlined" clickable onClick={() => enviarTexto(exemplo)} />
              ))}
            </Box>
          </Box>
        )}
        {conversa.map((item) => (
          <CartaoConversa
            key={item.chave}
            item={item}
            aoTentarDeNovo={() => void consultar(item.chave, item.envio)}
            aoMudarDecisao={(decisao) => mudarItem(item.chave, { decisao })}
            comReentrada={comReentrada}
          />
        ))}
        <div ref={fim} />
      </Stack>

      {/* Campo fixo embaixo. */}
      <Paper
        variant="outlined"
        sx={{ position: "sticky", bottom: 0, p: 2, mt: "auto", zIndex: 1, boxShadow: "0 -4px 12px rgba(16,29,43,0.06)" }}
      >
        <CampoPergunta
          valor={campo}
          aoMudar={mudarCampo}
          aoEnviar={enviarDoCampo}
          enviando={consultando}
          erro={erroDoCampo}
        />
      </Paper>

      <AvisoDeSaida pendente={comSugestaoPendente} />
    </Box>
  );
}
