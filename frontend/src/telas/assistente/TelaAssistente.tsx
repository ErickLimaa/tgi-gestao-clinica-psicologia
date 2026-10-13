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
import { Alert, Box, Button, ButtonBase, CircularProgress, Paper, Stack, Typography } from "@mui/material";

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

/**
 * Perguntas de exemplo da conversa vazia (DF8-12), em cartões com a categoria
 * em cima (F8.1). Clicar envia, como os atalhos da tela inicial.
 */
export const EXEMPLOS_DE_PERGUNTA = [
  { categoria: "Agenda", pergunta: "Quais são meus horários livres nesta semana?" },
  { categoria: "Agenda", pergunta: "Quantos atendimentos realizei este mês?" },
  { categoria: "Financeiro", pergunta: "Quais cobranças estão pendentes?" },
  { categoria: "Faltas", pergunta: "Quantas faltas tive no mês passado?" },
];

/**
 * F8.1 (revê a DF8-1): a conversa ocupa a largura do conteúdo, até 1200 px, e
 * cada mensagem fica limitada a cerca de 70 % dela em telas largas.
 */
const LARGURA_DA_MENSAGEM = { xs: "90%", md: "70%" };

/** Rótulo pequeno em maiúsculas, na cor da marca: "ASSISTENTE" e as categorias. */
function Rotulo({ children }: { children: string }) {
  return (
    <Typography
      component="p"
      variant="caption"
      sx={{ color: "primary.main", fontWeight: 700, letterSpacing: "0.06em", textTransform: "uppercase" }}
    >
      {children}
    </Typography>
  );
}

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
        sx={{ alignSelf: "flex-end", maxWidth: LARGURA_DA_MENSAGEM, p: 1.5, bgcolor: "#E6F4F2", borderColor: "#B7DDD8" }}
      >
        <Typography variant="caption" color="text.secondary" component="p">
          Você perguntou
        </Typography>
        <Typography sx={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{item.exibido}</Typography>
      </Paper>
      <Paper
        variant="outlined"
        sx={{ alignSelf: "flex-start", width: "100%", maxWidth: LARGURA_DA_MENSAGEM, p: 2, bgcolor: foraDeEscopo ? "#F4F5F6" : undefined }}
        aria-live="polite"
      >
        <Rotulo>Assistente</Rotulo>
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
    <Box sx={{ display: "flex", flexDirection: "column", height: "calc(100vh - 112px)", minHeight: 520 }}>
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

      {/* F8.1: a conversa num cartão, com rolagem própria e o campo fixo no rodapé. */}
      <Paper variant="outlined" sx={{ flexGrow: 1, minHeight: 0, display: "flex", flexDirection: "column" }}>
        <Stack
          spacing={2.5}
          sx={{
            flexGrow: 1,
            minHeight: 0,
            overflowY: "auto",
            overflowX: "hidden",
            p: { xs: 2, sm: 3 },
            // Conversa vazia: o bloco dos exemplos no centro do cartão, nas duas direções.
            justifyContent: conversa.length === 0 ? "center" : undefined,
          }}
          aria-label="Conversa"
        >
          {conversa.length === 0 && (
            // alignSelf, e não mx: "auto": o Stack zera a margem dos filhos.
            <Box
              role="group"
              aria-label="Exemplos de perguntas"
              sx={{ textAlign: "center", maxWidth: 720, width: "100%", alignSelf: "center" }}
            >
              <Typography variant="h6" component="h2" sx={{ fontWeight: 700 }}>
                Como posso ajudar?
              </Typography>
              <Typography color="text.secondary" sx={{ mt: 1, mb: 2.5 }}>
                Escolha um exemplo ou escreva a sua pergunta.
              </Typography>
              <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr" }, gap: 1.5, textAlign: "left" }}>
                {EXEMPLOS_DE_PERGUNTA.map(({ categoria, pergunta }) => (
                  <Paper key={pergunta} variant="outlined" sx={{ display: "flex" }}>
                    <ButtonBase
                      onClick={() => enviarTexto(pergunta)}
                      disabled={consultando}
                      sx={{
                        flexGrow: 1,
                        display: "block",
                        textAlign: "left",
                        p: 1.75,
                        borderRadius: 2,
                        "&:hover": { bgcolor: "action.hover" },
                        "&:focus-visible": { outline: 2, outlineColor: "primary.main", outlineStyle: "solid" },
                      }}
                    >
                      <Rotulo>{categoria}</Rotulo>
                      <Typography>{pergunta}</Typography>
                    </ButtonBase>
                  </Paper>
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
          {/* Só com conversa: na vazia, o espaçamento do Stack tiraria o bloco do centro. */}
          {conversa.length > 0 && <div ref={fim} />}
        </Stack>

        {/* Campo fixo no rodapé do cartão. */}
        <Box sx={{ borderTop: 1, borderColor: "divider", px: { xs: 2, sm: 3 }, py: 2 }}>
          <CampoPergunta
            valor={campo}
            aoMudar={mudarCampo}
            aoEnviar={enviarDoCampo}
            enviando={consultando}
            erro={erroDoCampo}
          />
        </Box>
      </Paper>

      <AvisoDeSaida pendente={comSugestaoPendente} />
    </Box>
  );
}
