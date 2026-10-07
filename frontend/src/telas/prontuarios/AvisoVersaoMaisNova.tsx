// Aviso das telas clínicas para o 409 do controle otimista. Diferente da DF2-5,
// que recarrega os dados, aqui o texto digitado nunca é descartado sem pedido:
// a tela mantém o texto, avisa que há uma versão salva mais nova (feita em outra
// janela) e oferece duas saídas, cada uma com confirmação:
// - carregar a versão salva, descartando o texto da tela;
// - salvar o texto da tela mesmo assim, por cima da versão salva, com o
//   atualizado_em dela (guardado na releitura do 409).
// As outras telas continuam com a DF2-5.

import { useState } from "react";
import { Alert, Box, Button } from "@mui/material";

import { DialogoConfirmacao } from "../../componentes/DialogoConfirmacao";

export const AVISO_VERSAO_MAIS_NOVA =
  "Existe uma versão salva mais nova deste registro, feita em outra janela. Seu texto foi mantido.";
export const CONFIRMA_CARREGAR_VERSAO =
  "O texto que você digitou nesta tela será substituído pela versão salva. Deseja continuar?";
export const CONFIRMA_SALVAR_MESMO_ASSIM =
  "Seu texto vai substituir a versão salva na outra janela. Deseja continuar?";

interface Props {
  aoCarregar: () => void;
  aoSalvarMesmoAssim: () => void;
  /** Enquanto um salvamento corre, os botões ficam desligados. */
  ocupado?: boolean;
}

type Escolha = "carregar" | "salvar" | null;

export function AvisoVersaoMaisNova({ aoCarregar, aoSalvarMesmoAssim, ocupado = false }: Props) {
  const [escolha, setEscolha] = useState<Escolha>(null);
  return (
    <>
      <Alert severity="warning">
        {AVISO_VERSAO_MAIS_NOVA}
        <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1, mt: 1 }}>
          <Button color="inherit" size="small" variant="outlined" onClick={() => setEscolha("carregar")} disabled={ocupado}>
            Carregar a versão salva
          </Button>
          <Button color="inherit" size="small" variant="outlined" onClick={() => setEscolha("salvar")} disabled={ocupado}>
            Salvar meu texto mesmo assim
          </Button>
        </Box>
      </Alert>
      <DialogoConfirmacao
        aberto={escolha === "carregar"}
        titulo="Carregar a versão salva"
        mensagem={CONFIRMA_CARREGAR_VERSAO}
        rotuloConfirmar="Carregar e descartar meu texto"
        perigoso
        aoConfirmar={() => {
          setEscolha(null);
          aoCarregar();
        }}
        aoCancelar={() => setEscolha(null)}
      />
      <DialogoConfirmacao
        aberto={escolha === "salvar"}
        titulo="Salvar meu texto mesmo assim"
        mensagem={CONFIRMA_SALVAR_MESMO_ASSIM}
        rotuloConfirmar="Salvar meu texto"
        perigoso
        aoConfirmar={() => {
          setEscolha(null);
          aoSalvarMesmoAssim();
        }}
        aoCancelar={() => setEscolha(null)}
      />
    </>
  );
}
