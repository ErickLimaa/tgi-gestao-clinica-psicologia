// Campos de um responsável legal, usados no cadastro do paciente e no diálogo
// do detalhe. O estado do formulário fica com quem usa; aqui ficam os campos,
// a conversão para a API e as ajudas de preenchimento.

import { Grid, MenuItem, TextField } from "@mui/material";
import { DatePicker } from "@mui/x-date-pickers/DatePicker";

import { semPreenchimento, VALOR_SEM_PREENCHIMENTO } from "../../utilitarios/semPreenchimento";
import dayjs from "dayjs";
import type { Dayjs } from "dayjs";

import type { ErrosPorCampo } from "../../api/errosDeCampo";
import type { DadosResponsavel, Responsavel, Vinculo } from "../../api/tipos";
import { cpfIncompleto, cpfParaApi, formatarCpf, mascararCpf, MENSAGEM_CPF_INCOMPLETO } from "../../utilitarios/cpf";
import { dataParaApi } from "../../utilitarios/datas";
import { VINCULOS } from "./vinculos";

export interface FormResponsavel {
  nome: string;
  /** Com a máscara, como aparece no campo. */
  cpf: string;
  telefone: string;
  vinculo: Vinculo | "";
  autorizacao_atendimento_em: Dayjs | null;
}

export const RESPONSAVEL_VAZIO: FormResponsavel = {
  nome: "",
  cpf: "",
  telefone: "",
  vinculo: "",
  autorizacao_atendimento_em: null,
};

export function responsavelParaForm(responsavel: Responsavel): FormResponsavel {
  return {
    nome: responsavel.nome,
    cpf: responsavel.cpf ? formatarCpf(responsavel.cpf) : "",
    telefone: responsavel.telefone,
    vinculo: responsavel.vinculo,
    autorizacao_atendimento_em: responsavel.autorizacao_atendimento_em
      ? dayjs(responsavel.autorizacao_atendimento_em)
      : null,
  };
}

/** Só chamar depois de conferirResponsavel sem erros. */
export function responsavelParaApi(form: FormResponsavel): DadosResponsavel {
  return {
    nome: form.nome.trim(),
    cpf: cpfParaApi(form.cpf),
    telefone: form.telefone.trim(),
    vinculo: form.vinculo as Vinculo,
    autorizacao_atendimento_em: form.autorizacao_atendimento_em
      ? dataParaApi(form.autorizacao_atendimento_em)
      : null,
  };
}

/** Obrigatórios e formato, só para ajudar. O backend confere tudo de novo. */
export function conferirResponsavel(form: FormResponsavel): ErrosPorCampo {
  const erros: ErrosPorCampo = {};
  if (!form.nome.trim()) {
    erros.nome = "Informe o nome do responsável.";
  }
  if (!form.telefone.trim()) {
    erros.telefone = "Informe o telefone do responsável.";
  }
  if (!form.vinculo) {
    erros.vinculo = "Escolha o vínculo.";
  }
  if (cpfIncompleto(form.cpf)) {
    erros.cpf = MENSAGEM_CPF_INCOMPLETO;
  }
  if (form.autorizacao_atendimento_em && !form.autorizacao_atendimento_em.isValid()) {
    erros.autorizacao_atendimento_em = "Informe uma data válida.";
  }
  return erros;
}

interface Props {
  /** Prefixo dos ids, único na tela, como "responsavel-0". */
  idBase: string;
  valor: FormResponsavel;
  aoMudar: (valor: FormResponsavel) => void;
  erros: ErrosPorCampo;
}

export function CamposResponsavel({ idBase, valor, aoMudar, erros }: Props) {
  const mudar = <K extends keyof FormResponsavel>(campo: K, novo: FormResponsavel[K]) =>
    aoMudar({ ...valor, [campo]: novo });

  return (
    <Grid container spacing={2}>
      <Grid size={{ xs: 12, sm: 8 }}>
        <TextField
          id={`${idBase}-nome`}
          label="Nome"
          required
          fullWidth
          value={valor.nome}
          onChange={(evento) => mudar("nome", evento.target.value)}
          error={Boolean(erros.nome)}
          helperText={erros.nome}
          slotProps={{ htmlInput: semPreenchimento(`${idBase}-nome`) }}
        />
      </Grid>
      <Grid size={{ xs: 12, sm: 4 }}>
        <TextField
          id={`${idBase}-vinculo`}
          label="Vínculo"
          required
          select
          fullWidth
          value={valor.vinculo}
          onChange={(evento) => mudar("vinculo", evento.target.value as Vinculo)}
          error={Boolean(erros.vinculo)}
          helperText={erros.vinculo}
        >
          {VINCULOS.map(({ valor: opcao, rotulo }) => (
            <MenuItem key={opcao} value={opcao}>
              {rotulo}
            </MenuItem>
          ))}
        </TextField>
      </Grid>
      <Grid size={{ xs: 12, sm: 4 }}>
        <TextField
          id={`${idBase}-telefone`}
          label="Telefone"
          required
          fullWidth
          value={valor.telefone}
          onChange={(evento) => mudar("telefone", evento.target.value)}
          error={Boolean(erros.telefone)}
          helperText={erros.telefone}
          slotProps={{ htmlInput: semPreenchimento(`${idBase}-telefone`) }}
        />
      </Grid>
      <Grid size={{ xs: 12, sm: 4 }}>
        <TextField
          id={`${idBase}-cpf`}
          label="CPF"
          fullWidth
          value={valor.cpf}
          onChange={(evento) => mudar("cpf", mascararCpf(evento.target.value))}
          error={Boolean(erros.cpf)}
          helperText={erros.cpf}
          slotProps={{ htmlInput: { inputMode: "numeric", ...semPreenchimento(`${idBase}-cpf`) } }}
        />
      </Grid>
      <Grid size={{ xs: 12, sm: 4 }}>
        <DatePicker
          label="Data da autorização do atendimento"
          value={valor.autorizacao_atendimento_em}
          onChange={(data) => mudar("autorizacao_atendimento_em", data)}
          slotProps={{
            textField: {
              id: `${idBase}-autorizacao`,
              name: `${idBase}-autorizacao`,
              slotProps: { htmlInput: { autoComplete: VALOR_SEM_PREENCHIMENTO } },
              fullWidth: true,
              error: Boolean(erros.autorizacao_atendimento_em),
              helperText: erros.autorizacao_atendimento_em,
            },
          }}
        />
      </Grid>
    </Grid>
  );
}
