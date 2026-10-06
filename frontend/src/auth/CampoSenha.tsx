// Campo de senha com o botão de mostrar e esconder. O autocomplete diz ao
// navegador se é a senha atual ou uma nova, para o gerenciador de senhas.

import { useState } from "react";
import { IconButton, InputAdornment, TextField } from "@mui/material";
import LockOutlinedIcon from "@mui/icons-material/LockOutlined";
import VisibilityIcon from "@mui/icons-material/Visibility";
import VisibilityOffIcon from "@mui/icons-material/VisibilityOff";

interface PropsCampoSenha {
  id: string;
  label: string;
  value: string;
  onChange: (valor: string) => void;
  autoComplete: "current-password" | "new-password";
  error?: boolean;
  helperText?: string;
  autoFocus?: boolean;
}

export function CampoSenha({
  id,
  label,
  value,
  onChange,
  autoComplete,
  error,
  helperText,
  autoFocus,
}: PropsCampoSenha) {
  const [visivel, setVisivel] = useState(false);

  return (
    <TextField
      label={label}
      type={visivel ? "text" : "password"}
      id={id}
      name={id}
      autoComplete={autoComplete}
      value={value}
      onChange={(evento) => onChange(evento.target.value)}
      error={error}
      helperText={helperText}
      fullWidth
      autoFocus={autoFocus}
      slotProps={{
        input: {
          startAdornment: (
            <InputAdornment position="start">
              <LockOutlinedIcon color="action" />
            </InputAdornment>
          ),
          endAdornment: (
            <InputAdornment position="end">
              <IconButton
                aria-label={visivel ? `Esconder: ${label}` : `Mostrar: ${label}`}
                onClick={() => setVisivel((atual) => !atual)}
                edge="end"
              >
                {visivel ? <VisibilityOffIcon /> : <VisibilityIcon />}
              </IconButton>
            </InputAdornment>
          ),
        },
      }}
    />
  );
}
