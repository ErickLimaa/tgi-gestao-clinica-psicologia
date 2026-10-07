// Campo de busca de paciente com sugestões, para a agenda e as próximas telas
// (financeiro e assistente). Busca só os ativos (o Financeiro inclui os inativos), com a pausa de digitação da
// DF2-2, e mostra nome (nome social em destaque) e data de nascimento, para
// diferenciar homônimos. Nunca mostra o CPF (DF2-3), mesmo na busca por CPF.

import { useEffect, useState } from "react";
import { Autocomplete, Box, CircularProgress, TextField, Typography } from "@mui/material";

import { listarPacientes } from "../api/pacientes";
import { useValorComAtraso } from "../utilitarios/atraso";
import { formatarData } from "../utilitarios/datas";

/** O que a tela precisa do paciente escolhido. A data falta quando vem de outra tela. */
export interface PacienteEscolhido {
  id: string;
  nome_completo: string;
  nome_social: string | null;
  data_nascimento?: string;
}

interface Props {
  id: string;
  valor: PacienteEscolhido | null;
  aoMudar: (paciente: PacienteEscolhido | null) => void;
  rotulo?: string;
  required?: boolean;
  erro?: string;
  disabled?: boolean;
  /**
   * Inclui os pacientes inativos na busca. Só no Financeiro (F5): um paciente
   * desativado pode ter cobranças em aberto. A agenda busca só os ativos.
   */
  incluirInativos?: boolean;
}

function nomePrincipal(paciente: PacienteEscolhido): string {
  return paciente.nome_social ?? paciente.nome_completo;
}

export function CampoBuscaPaciente({
  id,
  valor,
  aoMudar,
  rotulo = "Paciente",
  required,
  erro,
  disabled,
  incluirInativos = false,
}: Props) {
  const [texto, setTexto] = useState("");
  const [opcoes, setOpcoes] = useState<PacienteEscolhido[]>([]);
  const [carregando, setCarregando] = useState(false);
  const [falha, setFalha] = useState<string | null>(null);
  const busca = useValorComAtraso(texto.trim());
  // Com um paciente escolhido, o texto do campo é o nome dele, e não uma busca.
  const buscando = busca !== "" && (!valor || busca !== nomePrincipal(valor));

  useEffect(() => {
    if (!buscando) {
      setOpcoes([]);
      return;
    }
    const controle = new AbortController();
    setCarregando(true);
    setFalha(null);
    listarPacientes({ busca, ativo: incluirInativos ? undefined : true }, controle.signal)
      .then((lista) => {
        setOpcoes(
          lista.map(({ id: pacienteId, nome_completo, nome_social, data_nascimento }) => ({
            id: pacienteId,
            nome_completo,
            nome_social,
            data_nascimento,
          })),
        );
        setCarregando(false);
      })
      .catch((motivo: unknown) => {
        if (controle.signal.aborted) {
          return;
        }
        setFalha(motivo instanceof Error ? motivo.message : "Não foi possível buscar os pacientes.");
        setOpcoes([]);
        setCarregando(false);
      });
    return () => controle.abort();
  }, [busca, buscando, incluirInativos]);

  return (
    <Autocomplete
      id={id}
      value={valor}
      options={opcoes}
      // A busca é do backend; a lista não é filtrada de novo aqui.
      filterOptions={(lista) => lista}
      getOptionLabel={nomePrincipal}
      isOptionEqualToValue={(opcao, escolhido) => opcao.id === escolhido.id}
      onChange={(_, escolhido) => aoMudar(escolhido)}
      onInputChange={(_, novo) => setTexto(novo)}
      loading={carregando}
      disabled={disabled}
      loadingText="Buscando..."
      noOptionsText={
        busca
          ? incluirInativos
            ? "Nenhum paciente encontrado."
            : "Nenhum paciente ativo encontrado."
          : "Digite o nome ou o CPF do paciente."
      }
      renderOption={({ key, ...props }, paciente) => (
        <Box component="li" key={key} {...props}>
          <Box>
            <Typography variant="body2" sx={{ fontWeight: 600 }}>
              {nomePrincipal(paciente)}
            </Typography>
            {paciente.nome_social && (
              <Typography variant="caption" color="text.secondary" component="div">
                {paciente.nome_completo}
              </Typography>
            )}
            {paciente.data_nascimento && (
              <Typography variant="caption" color="text.secondary" component="div">
                Nascimento: {formatarData(paciente.data_nascimento)}
              </Typography>
            )}
          </Box>
        </Box>
      )}
      renderInput={(parametros) => (
        <TextField
          {...parametros}
          label={rotulo}
          required={required}
          error={Boolean(erro || falha)}
          helperText={erro ?? falha ?? undefined}
          slotProps={{
            ...parametros.slotProps,
            input: {
              ...parametros.slotProps.input,
              endAdornment: (
                <>
                  {carregando && <CircularProgress size={18} aria-label="Buscando pacientes" />}
                  {parametros.slotProps.input.endAdornment}
                </>
              ),
            },
            htmlInput: { ...parametros.slotProps.htmlInput, autoComplete: "off" },
          }}
        />
      )}
    />
  );
}
