import type { ParamDef, ParamValue } from "@handoff/shared";

type Props = {
  param: ParamDef;
  onChange: (value: ParamValue) => void;
  onPulse?: () => void;
  readOnly?: boolean;
};

function asNumber(v: ParamValue): number {
  if (typeof v === "number") return v;
  if (typeof v === "boolean") return v ? 1 : 0;
  if (typeof v === "string") return Number(v) || 0;
  if (Array.isArray(v) && typeof v[0] === "number") return v[0] as number;
  return 0;
}

function asNumArray(v: ParamValue, size: number): number[] {
  if (Array.isArray(v)) {
    return Array.from({ length: size }, (_, i) => Number(v[i] ?? 0));
  }
  return Array.from({ length: size }, () => 0);
}

function rgbToHex(rgb: number[]): string {
  const to = (n: number) =>
    Math.round(Math.min(1, Math.max(0, n)) * 255)
      .toString(16)
      .padStart(2, "0");
  return `#${to(rgb[0] ?? 0)}${to(rgb[1] ?? 0)}${to(rgb[2] ?? 0)}`;
}

function hexToRgb(hex: string): number[] {
  const h = hex.replace("#", "");
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
}

export function ParamControl({ param, onChange, onPulse, readOnly }: Props) {
  const disabled = readOnly || param.readOnly || param.page === "Status";
  const style = String(param.style);

  if (style === "Pulse" || style === "Momentary") {
    return (
      <div className="param">
        <label>{param.label}</label>
        <button className="btn" type="button" disabled={disabled} onClick={onPulse}>
          Trigger
        </button>
      </div>
    );
  }

  if (style === "Toggle") {
    const on = asNumber(param.value) >= 0.5;
    return (
      <div className="param">
        <label>{param.label}</label>
        <button
          type="button"
          className={`switch ${on ? "on" : ""}`}
          disabled={disabled}
          aria-pressed={on}
          onClick={() => onChange(on ? 0 : 1)}
        />
      </div>
    );
  }

  if (style === "Menu" || style === "StrMenu") {
    const names = param.menuNames ?? [];
    const labels = param.menuLabels ?? names;
    return (
      <div className="param">
        <label>{param.label}</label>
        <select
          disabled={disabled}
          value={String(param.value ?? "")}
          onChange={(e) => onChange(e.target.value)}
        >
          {names.map((n, i) => (
            <option key={n} value={n}>
              {labels[i] ?? n}
            </option>
          ))}
        </select>
      </div>
    );
  }

  if (style === "RGB" || style === "RGBA") {
    const arr = asNumArray(param.value, style === "RGBA" ? 4 : 3);
    return (
      <div className="param">
        <label>{param.label}</label>
        <div className="param-row">
          <input
            type="color"
            disabled={disabled}
            value={rgbToHex(arr)}
            onChange={(e) => {
              const rgb = hexToRgb(e.target.value);
              onChange(style === "RGBA" ? [...rgb, arr[3] ?? 1] : rgb);
            }}
          />
          {style === "RGBA" && (
            <input
              type="number"
              step={0.01}
              min={0}
              max={1}
              disabled={disabled}
              value={arr[3] ?? 1}
              onChange={(e) =>
                onChange([arr[0], arr[1], arr[2], Number(e.target.value)])
              }
            />
          )}
        </div>
      </div>
    );
  }

  if (["XY", "XYZ", "UV", "UVW"].includes(style)) {
    const size = style.length === 2 ? 2 : 3;
    const arr = asNumArray(param.value, size);
    return (
      <div className="param">
        <label>{param.label}</label>
        <div className="param-row">
          {arr.map((n, i) => (
            <input
              key={i}
              type="number"
              step="any"
              disabled={disabled}
              value={n}
              onChange={(e) => {
                const next = [...arr];
                next[i] = Number(e.target.value);
                onChange(next);
              }}
            />
          ))}
        </div>
      </div>
    );
  }

  if (style === "Float" || style === "Int") {
    const min = param.min ?? 0;
    const max = param.max ?? (style === "Int" ? 100 : 1);
    const step = style === "Int" ? 1 : (max - min) / 200 || 0.01;
    const value = asNumber(param.value);
    return (
      <div className="param">
        <label>{param.label}</label>
        <div className="param-row">
          <input
            type="range"
            min={min}
            max={max}
            step={step}
            disabled={disabled}
            value={value}
            onChange={(e) =>
              onChange(style === "Int" ? Math.round(Number(e.target.value)) : Number(e.target.value))
            }
          />
          <input
            type="number"
            min={min}
            max={max}
            step={step}
            disabled={disabled}
            value={value}
            onChange={(e) =>
              onChange(style === "Int" ? Math.round(Number(e.target.value)) : Number(e.target.value))
            }
          />
        </div>
      </div>
    );
  }

  // Str / File / Folder / OP refs
  return (
    <div className="param">
      <label>{param.label}</label>
      <input
        type="text"
        disabled={disabled}
        value={String(param.value ?? "")}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
}
