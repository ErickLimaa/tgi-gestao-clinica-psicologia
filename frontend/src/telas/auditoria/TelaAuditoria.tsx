// Consulta do log de auditoria (DF6-5), só com acesso administrativo. Cada
// consulta grava uma linha "visualizar" no próprio log (D-E9-1), então a tela
// consulta só por ação do usuário: ao abrir, ao mudar um filtro e no
// "Carregar mais" (cursor proximo). Nunca em intervalos. O log não traz nome
// de paciente (D-E9-3): só a entidade e o identificador do registro.

import { useEffect, useRef, useState } from "react";
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  Grid,
  IconButton,
  MenuItem,
  Paper,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  Tooltip,
  Typography,
} from "@mui/material";
import InfoOutlinedIcon from "@mui/icons-material/InfoOutlined";
import { DatePicker } from "@mui/x-date-pickers/DatePicker";
import dayjs from "dayjs";
import type { Dayjs } from "dayjs";

import { listarAuditoria } from "../../api/auditoria";
import type { FiltrosAuditoria } from "../../api/auditoria";
import { ErroApi, MENSAGEM_GENERICA } from "../../api/cliente";
import type { AcaoLog, EntidadeLog, ItemLog, OrigemLog, Usuario } from "../../api/tipos";
import { listarUsuarios } from "../../api/usuarios";
import { formatarDataHora } from "../../utilitarios/datas";
import { doRelogio } from "../../utilitarios/relogio";
import { idAbreviado, ROTULO_ACAO, ROTULO_ENTIDADE, ROTULO_ORIGEM, rotuloDoUsuario } from "./rotulos";

/** Filtros da tela. As datas são dias inteiros, de e até inclusivos. */
interface Filtros {
  usuarioId: string;
  acao: AcaoLog | "";
  entidade: EntidadeLog | "";
  origem: OrigemLog | "";
  de: string;
  ate: string;
}

const SEM_FILTRO: Filtros = { usuarioId: "", acao: "", entidade: "", origem: "", de: "", ate: "" };

const DATA_COMPLETA = /^\d{4}-\d{2}-\d{2}$/;

/** Data pura, como "2026-10-01", para o valor do DatePicker. */
function paraCampo(data: string): Dayjs | null {
  return data ? dayjs(data) : null;
}

/** Os filtros da tela no formato da API. O "até" vale o dia inteiro: vai como o dia seguinte. */
function paraApi(filtros: Filtros, antesDe?: number): FiltrosAuditoria {
  return {
    usuario_id: filtros.usuarioId || undefined,
    acao: filtros.acao || undefined,
    entidade: filtros.entidade || undefined,
    origem: filtros.origem || undefined,
    de: filtros.de ? doRelogio(`${filtros.de}T00:00:00`) : undefined,
    ate: filtros.ate ? doRelogio(`${dayjs.utc(filtros.ate).add(1, "day").format("YYYY-MM-DD")}T00:00:00`) : undefined,
    antes_de: antesDe,
  };
}

export function TelaAuditoria() {
  const [filtros, setFiltros] = useState<Filtros>(SEM_FILTRO);
  const [itens, setItens] = useState<ItemLog[] | null>(null);
  const [proximo, setProximo] = useState<number | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [consultando, setConsultando] = useState(false);
  const [usuarios, setUsuarios] = useState<Usuario[]>([]);
  const consultaAtual = useRef(0);
  const jaAbriu = useRef(false);

  /** Uma consulta = uma linha no log. Só a resposta da consulta mais recente vale. */
  async function consultar(novos: Filtros, antesDe?: number) {
    const numero = ++consultaAtual.current;
    setErro(null);
    setConsultando(true);
    if (antesDe === undefined) {
      setItens(null);
      setProximo(null);
    }
    try {
      const pagina = await listarAuditoria(paraApi(novos, antesDe));
      if (numero !== consultaAtual.current) {
        return;
      }
      setItens((atuais) => {
        if (antesDe === undefined || atuais === null) {
          return pagina.itens;
        }
        const vistos = new Set(atuais.map((item) => item.id));
        return [...atuais, ...pagina.itens.filter((item) => !vistos.has(item.id))];
      });
      setProximo(pagina.proximo);
    } catch (falha) {
      if (numero === consultaAtual.current) {
        setErro(falha instanceof ErroApi ? falha.detalhe : MENSAGEM_GENERICA);
        setItens((atuais) => atuais ?? []);
      }
    } finally {
      if (numero === consultaAtual.current) {
        setConsultando(false);
      }
    }
  }

  // Ao abrir: uma consulta só. A marca no ref evita a segunda execução do
  // efeito no modo estrito do React, que gravaria outra linha no log.
  useEffect(() => {
    if (jaAbriu.current) {
      return;
    }
    jaAbriu.current = true;
    void consultar(SEM_FILTRO);
    listarUsuarios()
      .then(setUsuarios)
      .catch(() => undefined);
  }, []);

  function mudar<K extends keyof Filtros>(campo: K, valor: Filtros[K]) {
    if (filtros[campo] === valor) {
      return;
    }
    const novos = { ...filtros, [campo]: valor };
    setFiltros(novos);
    // Data incompleta, enquanto é digitada, não consulta.
    if ((campo === "de" || campo === "ate") && valor !== "" && !DATA_COMPLETA.test(String(valor))) {
      return;
    }
    void consultar(novos);
  }

  // Seletor de data do MUI (0.25.0). A data incompleta, enquanto é digitada, fica
  // só no campo; vazio limpa o filtro.
  function mudarData(campo: "de" | "ate", valor: Dayjs | null) {
    if (valor === null) {
      mudar(campo, "");
    } else if (valor.isValid()) {
      mudar(campo, valor.format("YYYY-MM-DD"));
    }
  }

  function limpar() {
    setFiltros(SEM_FILTRO);
    void consultar(SEM_FILTRO);
  }

  const temFiltro = Object.values(filtros).some((valor) => valor !== "");

  return (
    <Box>
      <Typography variant="h4" component="h1" sx={{ mb: 1 }}>
        Auditoria
      </Typography>
      <Typography color="text.secondary" sx={{ mb: 3 }}>
        Quem fez o quê, quando e de onde. Cada consulta também fica registrada no log.
      </Typography>

      <Paper variant="outlined" sx={{ p: 2, mb: 2 }}>
        <Grid container spacing={2}>
          <Grid size={{ xs: 12, sm: 6, md: 4 }}>
            <TextField
              id="auditoria-usuario"
              label="Usuário"
              select
              fullWidth
              value={filtros.usuarioId}
              onChange={(evento) => mudar("usuarioId", evento.target.value)}
            >
              <MenuItem value="">Todos</MenuItem>
              {usuarios.map((usuario) => (
                <MenuItem key={usuario.id} value={usuario.id}>
                  {usuario.nome}
                </MenuItem>
              ))}
            </TextField>
          </Grid>
          <Grid size={{ xs: 12, sm: 6, md: 4 }}>
            <TextField
              id="auditoria-acao"
              label="Ação"
              select
              fullWidth
              value={filtros.acao}
              onChange={(evento) => mudar("acao", evento.target.value as AcaoLog | "")}
            >
              <MenuItem value="">Todas</MenuItem>
              {Object.entries(ROTULO_ACAO).map(([valor, rotulo]) => (
                <MenuItem key={valor} value={valor}>
                  {rotulo}
                </MenuItem>
              ))}
            </TextField>
          </Grid>
          <Grid size={{ xs: 12, sm: 6, md: 4 }}>
            <TextField
              id="auditoria-entidade"
              label="Entidade"
              select
              fullWidth
              value={filtros.entidade}
              onChange={(evento) => mudar("entidade", evento.target.value as EntidadeLog | "")}
            >
              <MenuItem value="">Todas</MenuItem>
              {Object.entries(ROTULO_ENTIDADE).map(([valor, rotulo]) => (
                <MenuItem key={valor} value={valor}>
                  {rotulo}
                </MenuItem>
              ))}
            </TextField>
          </Grid>
          <Grid size={{ xs: 12, sm: 6, md: 4 }}>
            <TextField
              id="auditoria-origem"
              label="Origem"
              select
              fullWidth
              value={filtros.origem}
              onChange={(evento) => mudar("origem", evento.target.value as OrigemLog | "")}
            >
              <MenuItem value="">Todas</MenuItem>
              {Object.entries(ROTULO_ORIGEM).map(([valor, rotulo]) => (
                <MenuItem key={valor} value={valor}>
                  {rotulo}
                </MenuItem>
              ))}
            </TextField>
          </Grid>
          <Grid size={{ xs: 6, md: 3 }}>
            <DatePicker
              label="De"
              value={paraCampo(filtros.de)}
              onChange={(valor) => mudarData("de", valor)}
              slotProps={{ textField: { id: "auditoria-de", name: "auditoria-de", fullWidth: true } }}
            />
          </Grid>
          <Grid size={{ xs: 6, md: 3 }}>
            <DatePicker
              label="Até"
              value={paraCampo(filtros.ate)}
              onChange={(valor) => mudarData("ate", valor)}
              slotProps={{ textField: { id: "auditoria-ate", name: "auditoria-ate", fullWidth: true } }}
            />
          </Grid>
          <Grid size={{ xs: 12, md: 2 }} sx={{ display: "flex", alignItems: "center" }}>
            <Button onClick={limpar} disabled={!temFiltro || consultando}>
              Limpar filtros
            </Button>
          </Grid>
        </Grid>
      </Paper>

      {erro && (
        <Alert severity="error" sx={{ mb: 2 }}>
          {erro}
        </Alert>
      )}
      {itens === null && consultando && <CircularProgress aria-label="Carregando o log" />}
      {itens !== null && itens.length === 0 && !erro && (
        <Typography color="text.secondary">Nenhum registro com esses filtros.</Typography>
      )}
      {itens !== null && itens.length > 0 && (
        <TableContainer component={Paper} variant="outlined">
          <Table size="small" aria-label="Log de auditoria">
            <TableHead>
              <TableRow>
                <TableCell>Data e hora</TableCell>
                <TableCell>Usuário</TableCell>
                <TableCell>Ação</TableCell>
                <TableCell>Entidade</TableCell>
                <TableCell>Registro</TableCell>
                <TableCell>Origem</TableCell>
                <TableCell align="right">IP</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {itens.map((item) => (
                <TableRow key={item.id}>
                  <TableCell sx={{ whiteSpace: "nowrap" }}>{formatarDataHora(item.ocorrido_em)}</TableCell>
                  <TableCell>{rotuloDoUsuario(item.usuario)}</TableCell>
                  <TableCell>{ROTULO_ACAO[item.acao] ?? item.acao}</TableCell>
                  <TableCell>{ROTULO_ENTIDADE[item.entidade] ?? item.entidade}</TableCell>
                  <TableCell>
                    {item.entidade_id ? (
                      <Tooltip title={item.entidade_id}>
                        <Box component="span" sx={{ fontFamily: "monospace" }}>
                          {idAbreviado(item.entidade_id)}
                        </Box>
                      </Tooltip>
                    ) : null}
                  </TableCell>
                  <TableCell>{ROTULO_ORIGEM[item.origem] ?? item.origem}</TableCell>
                  <TableCell align="right">
                    <Tooltip title={item.ip ? `IP: ${item.ip}` : "IP não registrado"}>
                      <IconButton size="small" aria-label={item.ip ? `IP: ${item.ip}` : "IP não registrado"}>
                        <InfoOutlinedIcon fontSize="small" />
                      </IconButton>
                    </Tooltip>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      )}
      {itens !== null && proximo !== null && (
        <Box sx={{ display: "flex", justifyContent: "center", mt: 2 }}>
          <Button variant="outlined" onClick={() => consultar(filtros, proximo)} disabled={consultando}>
            {consultando ? "Carregando..." : "Carregar mais"}
          </Button>
        </Box>
      )}
    </Box>
  );
}
