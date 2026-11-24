import { useEffect, useRef, useState, type ReactNode } from "react";
import type { ParamDef, ParamValue } from "@handoff/shared";
import {
  Button,
  ColorInput,
  Group,
  NumberInput,
  Select,
  Slider,
  Stack,
  Switch,
  Text,
  TextInput,
} from "@mantine/core";

type Props = {
  param: ParamDef;
  onChange: (value: ParamValue) => void;
  onPulse?: () => void;
  readOnly?: boolean;
  /** Shown next to the label. */
  badge?: ReactNode;
  /** Limit sliders to the end-user range (userMin/userMax) when set. */
  userRange?: boolean;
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

function clamp01(n: number) {
  return Math.min(1, Math.max(0, n));
}

function rgbToHex(rgb: number[]): string {
  const to = (n: number) =>
    Math.round(clamp01(n) * 255)
      .toString(16)
      .padStart(2, "0");
  return `#${to(rgb[0] ?? 0)}${to(rgb[1] ?? 0)}${to(rgb[2] ?? 0)}`;
}

/** Complete hex only. A half-typed value is not a colour, and must not be sent. */
function hexToRgb(hex: string): [number, number, number] | null {
  let h = hex.trim().replace(/^#/, "");
  if (/^[0-9a-fA-F]{3}$/.test(h)) {
    h = h
      .split("")
      .map((c) => c + c)
      .join("");
  }
  if (!/^[0-9a-fA-F]{6}$/.test(h)) return null;
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255) as [
    number,
    number,
    number,
  ];
}

function sameRgbByte(a: number[], b: number[]) {
  return [0, 1, 2].every(
    (i) => Math.round(clamp01(a[i] ?? 0) * 255) === Math.round(clamp01(b[i] ?? 0) * 255),
  );
}

function RgbHexField({
  label,
  disabled,
  rgb,
  onCommit,
}: {
  label: ReactNode;
  disabled?: boolean;
  rgb: number[];
  onCommit: (rgb: [number, number, number]) => void;
}) {
  const committed = rgbToHex(rgb);
  const [text, setText] = useState(committed);
  const focused = useRef(false);

  // Hold the string being typed. Driving the field from RGB snaps it back
  // to the last complete colour on every keystroke.
  useEffect(() => {
    if (!focused.current) setText(committed);
  }, [committed]);

  return (
    <ColorInput
      label={label}
      disabled={disabled}
      format="hex"
      value={text}
      onFocus={() => {
        focused.current = true;
      }}
      onBlur={() => {
        focused.current = false;
        const next = hexToRgb(text);
        if (next) {
          if (!sameRgbByte(next, rgb)) onCommit(next);
          setText(rgbToHex(next));
        } else {
          setText(committed);
        }
      }}
      onChange={(hex) => {
        setText(hex);
        const next = hexToRgb(hex);
        if (next && !sameRgbByte(next, rgb)) onCommit(next);
      }}
    />
  );
}

export function ParamControl({ param, onChange, onPulse, readOnly, badge, userRange }: Props) {
  const disabled = readOnly || param.readOnly || param.page === "Status";
  const style = String(param.style);
  const label: ReactNode = badge ? (
    <Group gap={6} component="span" display="inline-flex">
      {param.label}
      {badge}
    </Group>
  ) : (
    param.label
  );

  if (style === "Pulse" || style === "Momentary") {
    return (
      <Stack gap={4}>
        <Text size="sm" fw={500}>
          {label}
        </Text>
        <Button variant="light" disabled={disabled} onClick={onPulse}>
          Trigger
        </Button>
      </Stack>
    );
  }

  if (style === "Toggle") {
    const on = asNumber(param.value) >= 0.5;
    return (
      <Switch
        label={label}
        checked={on}
        disabled={disabled}
        onChange={(e) => onChange(e.currentTarget.checked ? 1 : 0)}
      />
    );
  }

  if (style === "Menu" || style === "StrMenu") {
    const names = param.menuNames ?? [];
    const labels = param.menuLabels ?? names;
    return (
      <Select
        label={label}
        disabled={disabled}
        data={names.map((n, i) => ({ value: n, label: labels[i] ?? n }))}
        value={String(param.value ?? "")}
        onChange={(v) => {
          if (v != null) onChange(v);
        }}
        allowDeselect={false}
      />
    );
  }

  if (style === "RGB" || style === "RGBA") {
    const arr = asNumArray(param.value, style === "RGBA" ? 4 : 3);
    return (
      <Stack gap={6}>
        <RgbHexField
          label={label}
          disabled={disabled}
          rgb={arr}
          onCommit={(rgb) => onChange(style === "RGBA" ? [...rgb, arr[3] ?? 1] : rgb)}
        />
        {style === "RGBA" && (
          <NumberInput
            label="Alpha"
            disabled={disabled}
            min={0}
            max={1}
            step={0.01}
            decimalScale={2}
            value={arr[3] ?? 1}
            onChange={(v) =>
              onChange([arr[0], arr[1], arr[2], typeof v === "number" ? v : Number(v) || 0])
            }
          />
        )}
      </Stack>
    );
  }

  if (["XY", "XYZ", "UV", "UVW"].includes(style)) {
    const size = style.length === 2 ? 2 : 3;
    const arr = asNumArray(param.value, size);
    const axes = style.split("");
    return (
      <Stack gap={4}>
        <Text size="sm" fw={500}>
          {label}
        </Text>
        <Group grow>
          {arr.map((n, i) => (
            <NumberInput
              key={i}
              label={axes[i]}
              disabled={disabled}
              value={n}
              step={0.01}
              decimalScale={3}
              onChange={(v) => {
                const next = [...arr];
                next[i] = typeof v === "number" ? v : Number(v) || 0;
                onChange(next);
              }}
            />
          ))}
        </Group>
      </Stack>
    );
  }

  if (style === "Float" || style === "Int") {
    const min = (userRange ? param.userMin : undefined) ?? param.min ?? 0;
    const max = (userRange ? param.userMax : undefined) ?? param.max ?? (style === "Int" ? 100 : 1);
    const step = style === "Int" ? 1 : (max - min) / 200 || 0.01;
    const value = asNumber(param.value);
    return (
      <Stack gap={6}>
        <Group justify="space-between">
          <Text size="sm" fw={500}>
            {label}
          </Text>
          <NumberInput
            size="xs"
            w={90}
            disabled={disabled}
            min={min}
            max={max}
            step={step}
            decimalScale={style === "Int" ? 0 : 3}
            value={value}
            onChange={(v) => {
              const n = typeof v === "number" ? v : Number(v) || 0;
              onChange(style === "Int" ? Math.round(n) : n);
            }}
          />
        </Group>
        <Slider
          disabled={disabled}
          min={min}
          max={max}
          step={step}
          value={value}
          color="teal"
          onChange={(n) => onChange(style === "Int" ? Math.round(n) : n)}
        />
      </Stack>
    );
  }

  return (
    <TextInput
      label={label}
      disabled={disabled}
      value={String(param.value ?? "")}
      onChange={(e) => onChange(e.currentTarget.value)}
    />
  );
}
