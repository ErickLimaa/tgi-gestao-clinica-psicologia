// Os "dados" de cada função, abaixo do texto da IA (DF7-4). A função vem no
// campo `funcao` da resposta. Dinheiro pelo utilitário da F1, a partir do
// texto da API; datas e horários no fuso da clínica.

import { Link as LinkDoRoteador, useNavigate } from "react-router";
import { Box, Button, Link, Table, TableBody, TableCell, TableHead, TableRow, Typography } from "@mui/material";

import type {
  DadosCobrancasPendentes,
  DadosFaltas,
  DadosHorariosLivres,
  DadosResumoAtendimentos,
  DadosResumoFinanceiro,
  DadosSugestaoIa,
  FuncaoIa,
  PacienteFiltradoIa,
  PeriodoIa,
  StatusAgendamento,
} from "../../api/tipos";
import { formatarData, formatarDataHora, formatarHora } from "../../utilitarios/datas";
import { formatarDinheiro } from "../../utilitarios/dinheiro";
import { MARCA } from "../../marca";
import { paraRelogio } from "../../utilitarios/relogio";
import { useAuth } from "../../auth/ContextoAuth";
import type { EstadoAgenda } from "../agenda/TelaAgenda";
import { ROTULO_SITUACAO_COBRANCA } from "../financeiro/situacao";
import { nomePrincipal } from "./mencoes";

// Sem paciente informado ou identificado, o texto da resposta já é o fixo do
// backend, que diz o que fazer: nada a mais aparece nos dados.
export const SITUACOES_DE_SUGESTAO: Record<DadosSugestaoIa["situacao"], string | null> = {
  enviada_para_aprovacao: null,
  paciente_nao_identificado: null,
  paciente_nao_informado: null,
  agendamento_nao_encontrado: "Nenhum agendamento em aberto desse paciente foi encontrado nesse horário.",
};

const ROTULO_STATUS: Record<StatusAgendamento, string> = {
  agendado: "Agendados",
  confirmado: "Confirmados",
  realizado: "Realizados",
  cancelado: "Cancelados",
  falta: "Faltas",
};

/** O paciente do resultado filtrado, com o nome social em destaque (DF2-4). */
function PacienteDoResultado({ paciente }: { paciente?: PacienteFiltradoIa }) {
  if (!paciente) {
    return null;
  }
  return (
    <Typography variant="body2" sx={{ mb: 0.5 }}>
      Paciente: <strong>{nomePrincipal(paciente)}</strong>
    </Typography>
  );
}

function Periodo({ periodo, paciente }: { periodo: PeriodoIa; paciente?: PacienteFiltradoIa }) {
  const datas =
    periodo.de === periodo.ate
      ? formatarData(periodo.de)
      : `de ${formatarData(periodo.de)} a ${formatarData(periodo.ate)}`;
  // Sem período na pergunta, o backend usa o padrão, e o quadro diz qual foi
  // (0.25.0), sem depender do texto do modelo.
  const texto = periodo.padrao ? `${periodo.padrao}, ${datas} (a pergunta não informou o período)` : datas;
  return (
    <Box sx={{ mb: 1 }}>
      <PacienteDoResultado paciente={paciente} />
      <Typography variant="body2" color="text.secondary">
        Período: {texto}
      </Typography>
    </Box>
  );
}

function Linhas({ itens }: { itens: [string, string | number][] }) {
  return (
    <Box component="dl" sx={{ display: "grid", gridTemplateColumns: "auto 1fr", columnGap: 2, rowGap: 0.5, m: 0 }}>
      {itens.map(([rotulo, valor]) => (
        <Box key={rotulo} sx={{ display: "contents" }}>
          <Typography component="dt" variant="body2" color="text.secondary">
            {rotulo}
          </Typography>
          <Typography component="dd" variant="body2" sx={{ m: 0, fontWeight: 600 }}>
            {valor}
          </Typography>
        </Box>
      ))}
    </Box>
  );
}

/** Contagens em mini cartões (F8.1): o número em destaque e o rótulo abaixo. */
function MiniCartoes({ itens }: { itens: [string, number][] }) {
  return (
    <Box
      component="dl"
      sx={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(120px, 1fr))", gap: 1, m: 0 }}
    >
      {itens.map(([rotulo, valor]) => (
        <Box
          key={rotulo}
          data-testid="mini-cartao"
          sx={{
            display: "flex",
            flexDirection: "column-reverse",
            justifyContent: "flex-end",
            p: 1.25,
            bgcolor: "background.paper",
            border: 1,
            borderColor: MARCA.cores.bordaCartao,
            borderRadius: 1.5,
          }}
        >
          <Typography component="dt" variant="body2" color="text.secondary">
            {rotulo}
          </Typography>
          <Typography component="dd" sx={{ m: 0, fontSize: "1.375rem", fontWeight: 700, lineHeight: 1.2 }}>
            {valor}
          </Typography>
        </Box>
      ))}
    </Box>
  );
}

function ResumoAtendimentos({ dados }: { dados: DadosResumoAtendimentos }) {
  return (
    <>
      <Periodo periodo={dados.periodo} paciente={dados.paciente} />
      <MiniCartoes
        itens={[
          ...(Object.keys(ROTULO_STATUS) as StatusAgendamento[]).map(
            (status) => [ROTULO_STATUS[status], dados.por_status[status] ?? 0] as [string, number],
          ),
          ["Total", dados.total] as [string, number],
        ]}
      />
    </>
  );
}

function ResumoFinanceiro({ dados }: { dados: DadosResumoFinanceiro }) {
  return (
    <>
      <Periodo periodo={dados.periodo} paciente={dados.paciente} />
      <Linhas
        itens={[
          ["Cobranças", dados.quantidade_cobrancas],
          ["Cobrado", formatarDinheiro(dados.total_cobrado)],
          ["Recebido", formatarDinheiro(dados.total_recebido)],
          ["Em aberto", formatarDinheiro(dados.total_em_aberto)],
        ]}
      />
    </>
  );
}

function CobrancasPendentes({ dados }: { dados: DadosCobrancasPendentes }) {
  return (
    <>
      <PacienteDoResultado paciente={dados.paciente} />
      <Linhas
        itens={[
          ["Cobranças em aberto", dados.quantidade],
          ["Total em aberto", formatarDinheiro(dados.total_em_aberto)],
        ]}
      />
      {dados.cobrancas.length > 0 && (
        <Table size="small" aria-label="Cobranças pendentes" sx={{ mt: 1 }}>
          <TableHead>
            <TableRow>
              <TableCell>Paciente</TableCell>
              <TableCell>Atendimento</TableCell>
              <TableCell>Situação</TableCell>
              <TableCell align="right">Saldo</TableCell>
              <TableCell align="right">Cobrança</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {dados.cobrancas.map((item) => (
              <TableRow key={item.cobranca_id}>
                <TableCell>
                  {nomePrincipal({ nome_completo: item.paciente_nome, nome_social: item.paciente_nome_social })}
                </TableCell>
                <TableCell sx={{ whiteSpace: "nowrap" }}>{formatarDataHora(item.atendimento_inicio)}</TableCell>
                <TableCell>{ROTULO_SITUACAO_COBRANCA[item.situacao] ?? item.situacao}</TableCell>
                <TableCell align="right" sx={{ whiteSpace: "nowrap" }}>
                  {formatarDinheiro(item.saldo)}
                </TableCell>
                <TableCell align="right">
                  <Link component={LinkDoRoteador} to={`/financeiro/${item.cobranca_id}`} underline="hover">
                    Ver
                  </Link>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </>
  );
}

function HorariosLivres({ dados }: { dados: DadosHorariosLivres }) {
  const { usuario } = useAuth();
  const navegar = useNavigate();
  if (dados.erro) {
    return <Typography variant="body2">{dados.erro}</Typography>;
  }
  const horarios = dados.horarios ?? [];
  // Agrupados pelo dia, na ordem em que vieram.
  const dias = new Map<string, { inicio: string; fim: string }[]>();

  // DF8-11: um botão só, no fim da resposta, abre a agenda com o Novo
  // agendamento no início do primeiro intervalo livre da lista. Os dados vão
  // pelo estado da navegação, nunca pelo endereço.
  function agendar(inicio: string) {
    if (!usuario) {
      return;
    }
    const relogio = paraRelogio(inicio);
    const estado: EstadoAgenda = { data: relogio.slice(0, 10), psicologoId: usuario.id, novoInicio: relogio };
    navegar("/agenda", { state: estado });
  }

  for (const horario of horarios) {
    const dia = formatarData(horario.inicio);
    dias.set(dia, [...(dias.get(dia) ?? []), horario]);
  }
  return (
    <>
      <Periodo periodo={dados.periodo} />
      {horarios.length === 0 ? (
        <Typography variant="body2">Nenhum horário livre no período.</Typography>
      ) : (
        <Box component="ul" aria-label="Horários livres" sx={{ m: 0, pl: 2.5 }}>
          {[...dias].map(([dia, lista]) => (
            <Typography component="li" variant="body2" key={dia} sx={{ mb: 0.5 }}>
              {dia}:
              <Box component="span" sx={{ display: "inline-flex", flexWrap: "wrap", columnGap: 2, rowGap: 0.5, ml: 1 }}>
                {lista.map((h) => (
                  <Box component="span" key={h.inicio}>
                    {`${formatarHora(h.inicio)} às ${formatarHora(h.fim)}`}
                  </Box>
                ))}
              </Box>
            </Typography>
          ))}
        </Box>
      )}
      {horarios.length > 0 && (
        <Box sx={{ mt: 1.5 }}>
          <Button variant="outlined" size="small" onClick={() => agendar(horarios[0].inicio)}>
            Agendar horário
          </Button>
        </Box>
      )}
    </>
  );
}

function Faltas({ dados }: { dados: DadosFaltas }) {
  return (
    <>
      <Periodo periodo={dados.periodo} paciente={dados.paciente} />
      <MiniCartoes
        itens={[
          ["Faltas com cobrança", dados.faltas.com_cobranca],
          ["Faltas sem cobrança", dados.faltas.sem_cobranca],
          ["Cancelamentos pelo paciente com cobrança", dados.cancelamentos_pelo_paciente.com_cobranca],
          ["Cancelamentos pelo paciente sem cobrança", dados.cancelamentos_pelo_paciente.sem_cobranca],
        ]}
      />
    </>
  );
}

export function DadosDaResposta({ funcao, dados }: { funcao: FuncaoIa | null; dados: Record<string, unknown> | null }) {
  if (!funcao || !dados) {
    return null;
  }
  // Paciente não identificado (em qualquer função) ou não informado: o texto fixo
  // da resposta já explica, e não há números a mostrar.
  const situacao = (dados as { situacao?: string }).situacao;
  if (situacao === "paciente_nao_identificado" || situacao === "paciente_nao_informado") {
    return null;
  }
  let conteudo = null;
  switch (funcao) {
    case "resumo_atendimentos":
      conteudo = <ResumoAtendimentos dados={dados as unknown as DadosResumoAtendimentos} />;
      break;
    case "resumo_financeiro":
      conteudo = <ResumoFinanceiro dados={dados as unknown as DadosResumoFinanceiro} />;
      break;
    case "cobrancas_pendentes":
      conteudo = <CobrancasPendentes dados={dados as unknown as DadosCobrancasPendentes} />;
      break;
    case "horarios_livres":
      conteudo = <HorariosLivres dados={dados as unknown as DadosHorariosLivres} />;
      break;
    case "faltas_no_periodo":
      conteudo = <Faltas dados={dados as unknown as DadosFaltas} />;
      break;
    case "sugerir_agendamento":
    case "sugerir_cancelamento": {
      const aviso = SITUACOES_DE_SUGESTAO[(dados as unknown as DadosSugestaoIa).situacao];
      conteudo = aviso ? <Typography variant="body2">{aviso}</Typography> : null;
      break;
    }
  }
  if (!conteudo) {
    return null;
  }
  return (
    <Box sx={{ mt: 1.5, p: 1.5, borderRadius: 1.5, bgcolor: MARCA.cores.fundoPagina }} role="group" aria-label="Dados da resposta">
      {conteudo}
    </Box>
  );
}
