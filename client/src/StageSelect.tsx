import MenuItem from "@mui/material/MenuItem";
import Select from "@mui/material/Select";
import { useTheme } from "@mui/material/styles";
import { stageStyle } from "./stage-theme";

type Choice = {
  value: string;
  label: string;
  detail?: string;
  icon?: string;
  disabled?: boolean;
};

type Props = {
  label: string;
  value: string;
  options: Choice[];
  onChange: (value: string) => void;
  invalid?: boolean;
  disabled?: boolean;
};

function Chevron({ className }: { className?: string }) {
  return <svg className={className} viewBox="0 0 20 20" fill="none" aria-hidden="true">
    <path d="m5 8 5 5 5-5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
  </svg>;
}

export function StageSelect({ label, value, options, onChange, invalid, disabled }: Props) {
  const night = useTheme().palette.mode === "dark";
  const current = options.find(o => o.value === value);
  return <Select<string>
    className="stage-select" variant="standard" disableUnderline fullWidth displayEmpty
    value={value} disabled={disabled} error={invalid} IconComponent={Chevron}
    SelectDisplayProps={{ "aria-label": label, title: current?.detail || current?.label }}
    renderValue={() => current?.label}
    onChange={e => onChange(e.target.value)}
    MenuProps={{
      transitionDuration: 120,
      slotProps: {
        paper: { className: "stage-options" + (night ? " is-night" : ""), style: stageStyle },
        list: { "aria-label": label + "选项" },
      },
    }}
  >
    {options.map(o => <MenuItem key={o.value} value={o.value} disabled={o.disabled} disableRipple>
      {o.icon && <img src={o.icon} alt="" loading="lazy" />}
      <span>{o.label}{o.detail && <small>{o.detail}</small>}</span>
    </MenuItem>)}
  </Select>;
}
