// Campo de pergunta com menção @ (DF7-3). Sem biblioteca: um textarea
// transparente por cima de um "espelho" que repete o texto com as menções
// destacadas. Ao digitar @, abre a lista de pacientes ativos (a mesma busca da
// F3). O contador mostra o tamanho do texto como será enviado, com os
// marcadores, porque o limite de 500 do backend vale para ele.

import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { ChangeEvent, KeyboardEvent } from "react";
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  List,
  ListItemButton,
  ListItemText,
  Paper,
  Popper,
  Typography,
} from "@mui/material";
import SendIcon from "@mui/icons-material/Send";

import { listarPacientes } from "../../api/pacientes";
import { useValorComAtraso } from "../../utilitarios/atraso";
import { formatarData } from "../../utilitarios/datas";
import type { Mencao, PacienteMencionado } from "./mencoes";
import { aplicarEdicao, buscaEmAndamento, inserirMencao, montarEnvio, nomePrincipal } from "./mencoes";

export const LIMITE_PERGUNTA = 500;

/**
 * Esconde da tela e mantém para leitores de tela. Medidas em "1px": no sx do
 * MUI, o número 1 quer dizer 100 %, e o rótulo estourava a página.
 */
const SO_PARA_LEITOR_DE_TELA = {
  position: "absolute",
  width: "1px",
  height: "1px",
  overflow: "hidden",
  clip: "rect(0 0 0 0)",
  whiteSpace: "nowrap",
  m: "-1px",
  p: 0,
  border: 0,
} as const;
export const AVISO_NOMES_SEM_ARROBA =
  "Use @ para citar um paciente. Nomes digitados sem @ são recusados.";

export interface ValorDoCampo {
  texto: string;
  mencoes: Mencao[];
}

export const CAMPO_VAZIO: ValorDoCampo = { texto: "", mencoes: [] };

interface OpcaoPaciente extends PacienteMencionado {
  data_nascimento: string;
}

interface Props {
  valor: ValorDoCampo;
  aoMudar: (valor: ValorDoCampo) => void;
  aoEnviar: () => void;
  enviando: boolean;
  /** Recusa do backend no campo, como o nome sem @ (DF8-9). */
  erro?: string | null;
}

// Mesmas medidas no textarea e no espelho, para o destaque cair no lugar.
const MEDIDAS = {
  fontFamily: "inherit",
  fontSize: "1rem",
  lineHeight: 1.5,
  letterSpacing: "normal",
  padding: "12px 14px",
  whiteSpace: "pre-wrap",
  overflowWrap: "break-word",
  wordBreak: "break-word",
  boxSizing: "border-box",
} as const;

function Espelho({ valor, desloca }: { valor: ValorDoCampo; desloca: number }) {
  const pedacos: { texto: string; mencao: boolean }[] = [];
  let posicao = 0;
  for (const m of [...valor.mencoes].sort((a, b) => a.inicio - b.inicio)) {
    pedacos.push({ texto: valor.texto.slice(posicao, m.inicio), mencao: false });
    pedacos.push({ texto: valor.texto.slice(m.inicio, m.fim), mencao: true });
    posicao = m.fim;
  }
  pedacos.push({ texto: valor.texto.slice(posicao), mencao: false });
  return (
    <Box
      aria-hidden
      sx={{
        ...MEDIDAS,
        position: "absolute",
        inset: 0,
        overflow: "hidden",
        color: "text.primary",
        pointerEvents: "none",
      }}
    >
      <Box sx={{ transform: `translateY(${-desloca}px)` }}>
        {pedacos.map((pedaco, indice) =>
          pedaco.mencao ? (
            <Box
              key={indice}
              component="span"
              data-mencao
              sx={{ bgcolor: "#D5EEEB", color: "primary.dark", borderRadius: 0.5 }}
            >
              {pedaco.texto}
            </Box>
          ) : (
            <span key={indice}>{pedaco.texto}</span>
          ),
        )}
        {/* Garante a altura da última linha vazia. */}
        {"​"}
      </Box>
    </Box>
  );
}

export function CampoPergunta({ valor, aoMudar, aoEnviar, enviando, erro = null }: Props) {
  const idBase = useId();
  const idCampo = `${idBase}-pergunta`;
  const idLista = `${idBase}-pacientes`;
  const caixa = useRef<HTMLDivElement>(null);
  const campo = useRef<HTMLTextAreaElement>(null);
  const cursorDesejado = useRef<number | null>(null);
  const [busca, setBusca] = useState<{ inicio: number; termo: string; cursor: number } | null>(null);
  const [opcoes, setOpcoes] = useState<OpcaoPaciente[]>([]);
  const [carregando, setCarregando] = useState(false);
  const [falha, setFalha] = useState<string | null>(null);
  const [ativa, setAtiva] = useState(0);
  const [rolagem, setRolagem] = useState(0);
  const termo = useValorComAtraso(busca?.termo.trim() ?? "");

  const envio = montarEnvio(valor.texto, valor.mencoes);
  const tamanho = envio.texto.length;
  const passou = tamanho > LIMITE_PERGUNTA;
  const invalido = passou || Boolean(erro);
  const listaAberta = busca !== null;

  useLayoutEffect(() => {
    if (cursorDesejado.current !== null && campo.current) {
      campo.current.setSelectionRange(cursorDesejado.current, cursorDesejado.current);
      cursorDesejado.current = null;
    }
  });

  useEffect(() => {
    if (!busca || termo === "") {
      setOpcoes([]);
      return;
    }
    const controle = new AbortController();
    setCarregando(true);
    setFalha(null);
    listarPacientes({ busca: termo, ativo: true }, controle.signal)
      .then((lista) => {
        setOpcoes(
          lista.map(({ id, nome_completo, nome_social, data_nascimento }) => ({
            id,
            nome_completo,
            nome_social,
            data_nascimento,
          })),
        );
        setAtiva(0);
        setCarregando(false);
      })
      .catch(() => {
        if (!controle.signal.aborted) {
          setFalha("Não foi possível buscar os pacientes.");
          setCarregando(false);
        }
      });
    return () => controle.abort();
    // A busca muda a cada tecla; a lista depende só do termo, já com a pausa.
  }, [termo]);

  function mudar(evento: ChangeEvent<HTMLTextAreaElement>) {
    const estado = aplicarEdicao(valor.texto, evento.target.value, valor.mencoes);
    if (estado.texto !== evento.target.value) {
      // Uma menção foi removida inteira: o cursor vai para onde ela estava.
      cursorDesejado.current = estado.cursor;
    }
    aoMudar({ texto: estado.texto, mencoes: estado.mencoes });
    const cursor = estado.texto !== evento.target.value ? estado.cursor : (evento.target.selectionStart ?? estado.cursor);
    const achada = buscaEmAndamento(estado.texto, cursor, estado.mencoes);
    setBusca(achada ? { ...achada, cursor } : null);
  }

  function escolher(paciente: PacienteMencionado) {
    if (!busca) {
      return;
    }
    const estado = inserirMencao(valor.texto, valor.mencoes, busca.inicio, busca.cursor, {
      id: paciente.id,
      nome_completo: paciente.nome_completo,
      nome_social: paciente.nome_social,
    });
    cursorDesejado.current = estado.cursor;
    aoMudar({ texto: estado.texto, mencoes: estado.mencoes });
    setBusca(null);
    setOpcoes([]);
    campo.current?.focus();
  }

  function teclar(evento: KeyboardEvent<HTMLTextAreaElement>) {
    if (listaAberta && opcoes.length > 0) {
      if (evento.key === "ArrowDown") {
        evento.preventDefault();
        setAtiva((atual) => (atual + 1) % opcoes.length);
        return;
      }
      if (evento.key === "ArrowUp") {
        evento.preventDefault();
        setAtiva((atual) => (atual - 1 + opcoes.length) % opcoes.length);
        return;
      }
      if (evento.key === "Enter") {
        evento.preventDefault();
        escolher(opcoes[ativa]);
        return;
      }
    }
    if (listaAberta && evento.key === "Escape") {
      evento.preventDefault();
      setBusca(null);
      return;
    }
    // Enter envia; Shift+Enter quebra a linha.
    if (evento.key === "Enter" && !evento.shiftKey) {
      evento.preventDefault();
      if (!enviando && !passou && envio.texto) {
        aoEnviar();
      }
    }
  }

  const citados = [...new Map(valor.mencoes.map((m) => [m.paciente.id, m.paciente])).values()];

  return (
    // position relative: o rótulo escondido fica preso ao campo, e não à janela.
    <Box sx={{ position: "relative" }}>
      {/* O rótulo fica só para leitores de tela (F8.1): o campo mostra a orientação. */}
      <Box component="label" htmlFor={idCampo} sx={SO_PARA_LEITOR_DE_TELA}>
        Pergunta
      </Box>
      <Box sx={{ display: "flex", gap: 1, alignItems: "flex-end" }}>
        <Box
          ref={caixa}
          sx={{
            position: "relative",
            flexGrow: 1,
            border: 1,
            borderColor: invalido ? "error.main" : "divider",
            borderRadius: 1,
            bgcolor: "background.paper",
            "&:focus-within": { borderColor: invalido ? "error.main" : "primary.main", boxShadow: 1 },
          }}
        >
          <Espelho valor={valor} desloca={rolagem} />
          <Box
            component="textarea"
            ref={campo}
            id={idCampo}
            rows={3}
            value={valor.texto}
            onChange={mudar}
            onKeyDown={teclar}
            onScroll={(evento) => setRolagem((evento.target as HTMLTextAreaElement).scrollTop)}
            onBlur={() => setTimeout(() => setBusca(null), 150)}
            placeholder="Pergunte sobre a sua agenda ou as suas finanças. Use @ para citar um paciente."
            aria-describedby={`${erro ? `${idBase}-erro ` : ""}${idBase}-contador ${idBase}-aviso`}
            aria-autocomplete="list"
            aria-controls={listaAberta ? idLista : undefined}
            aria-expanded={listaAberta}
            aria-activedescendant={listaAberta && opcoes[ativa] ? `${idLista}-${ativa}` : undefined}
            aria-invalid={invalido}
            sx={{
              ...MEDIDAS,
              position: "relative",
              display: "block",
              width: "100%",
              resize: "vertical",
              minHeight: 84,
              border: 0,
              outline: 0,
              bgcolor: "transparent",
              // O texto aparece pelo espelho; aqui ficam o cursor e a seleção.
              color: "transparent",
              caretColor: (tema) => tema.palette.text.primary,
              "&::placeholder": { color: "text.disabled" },
            }}
          />
        </Box>
        <Button
          variant="contained"
          endIcon={enviando ? <CircularProgress size={16} color="inherit" /> : <SendIcon />}
          onClick={aoEnviar}
          disabled={enviando || passou || !envio.texto}
          sx={{ minHeight: 48 }}
        >
          Enviar
        </Button>
      </Box>
      <Popper open={listaAberta} anchorEl={caixa.current} placement="top-start" sx={{ zIndex: 1300 }}>
        <Paper elevation={4} sx={{ minWidth: 280, maxWidth: 420, mb: 0.5 }}>
          {busca && busca.termo.trim() === "" && (
            <Typography variant="body2" color="text.secondary" sx={{ p: 1.5 }}>
              Digite o nome do paciente.
            </Typography>
          )}
          {carregando && busca?.termo.trim() && <CircularProgress size={20} sx={{ m: 1.5 }} aria-label="Buscando pacientes" />}
          {falha && <Alert severity="error">{falha}</Alert>}
          {!carregando && busca?.termo.trim() && termo !== "" && opcoes.length === 0 && !falha && (
            <Typography variant="body2" color="text.secondary" sx={{ p: 1.5 }}>
              Nenhum paciente ativo encontrado.
            </Typography>
          )}
          {opcoes.length > 0 && (
            <List id={idLista} role="listbox" aria-label="Pacientes" dense>
              {opcoes.map((paciente, indice) => (
                <ListItemButton
                  key={paciente.id}
                  id={`${idLista}-${indice}`}
                  role="option"
                  aria-selected={indice === ativa}
                  selected={indice === ativa}
                  // mouseDown, e não click: o campo não perde o foco antes da escolha
                  onMouseDown={(evento) => {
                    evento.preventDefault();
                    escolher(paciente);
                  }}
                >
                  <ListItemText
                    primary={nomePrincipal(paciente)}
                    secondary={`${paciente.nome_social ? `${paciente.nome_completo} · ` : ""}nascimento ${formatarData(paciente.data_nascimento)}`}
                  />
                </ListItemButton>
              ))}
            </List>
          )}
        </Paper>
      </Popper>
      {erro && (
        <Typography id={`${idBase}-erro`} role="alert" variant="body2" color="error" sx={{ mt: 0.5 }}>
          {erro}
        </Typography>
      )}
      <Box sx={{ display: "flex", justifyContent: "space-between", gap: 2, mt: 0.5, flexWrap: "wrap" }}>
        <Typography id={`${idBase}-aviso`} variant="body2" color="text.secondary">
          {AVISO_NOMES_SEM_ARROBA}
        </Typography>
        <Typography
          id={`${idBase}-contador`}
          variant="body2"
          color={passou ? "error" : "text.secondary"}
          aria-live="polite"
        >
          {tamanho}/{LIMITE_PERGUNTA}
          {passou ? " (a pergunta passou do limite)" : ""}
        </Typography>
      </Box>
      {citados.length > 0 && (
        <Typography variant="body2" sx={{ mt: 0.5 }}>
          Pacientes citados: {citados.map((paciente) => nomePrincipal(paciente)).join(", ")}
        </Typography>
      )}
    </Box>
  );
}
