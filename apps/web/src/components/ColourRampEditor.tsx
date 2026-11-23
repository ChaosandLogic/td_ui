import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ActionIcon,
  Button,
  ColorInput,
  Group,
  SegmentedControl,
  Slider,
  Stack,
  Switch,
  Table,
  Text,
  TextInput,
  Title,
  Tooltip,
} from "@mantine/core";
import { notifications } from "@mantine/notifications";
import {
  IconDeviceFloppy,
  IconPlus,
  IconPlayerPlay,
  IconTrash,
} from "@tabler/icons-react";
import {
  COLOUR_RAMP_SPEED_MAX,
  COLOUR_RAMP_SPEED_MIN,
  isLookPage,
  type ColourRampKey,
  type ColourRampOperand,
} from "@handoff/shared";
import { api } from "../api";
import { useLive } from "../store/LiveStore";
import { ParamControl } from "./ParamControl";

type KeyRow = ColourRampKey & { id: string };

function clamp01(n: number) {
  return Math.min(1, Math.max(0, n));
}

function rgbToHex(r: number, g: number, b: number) {
  const to = (n: number) =>
    Math.round(clamp01(n) * 255)
      .toString(16)
      .padStart(2, "0");
  return `#${to(r)}${to(g)}${to(b)}`;
}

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

function sameRgbByte(
  a: [number, number, number],
  b: [number, number, number],
) {
  return a.every(
    (n, i) => Math.round(clamp01(n) * 255) === Math.round(clamp01(b[i]) * 255),
  );
}

export function RampColourField({
  r,
  g,
  b,
  onCommit,
  label = "Colour",
  w = 180,
}: {
  r: number;
  g: number;
  b: number;
  onCommit: (rgb: [number, number, number]) => void;
  label?: string;
  w?: number | string;
}) {
  const committed = rgbToHex(r, g, b);
  const [text, setText] = useState(committed);
  const focused = useRef(false);

  // The field has to hold the string being typed. Driving it straight from
  // RGB rejects incomplete hex and puts the previous colour back each keystroke.
  useEffect(() => {
    if (!focused.current) setText(committed);
  }, [committed]);

  const apply = (hex: string) => {
    const rgb = hexToRgb(hex);
    if (!rgb) return false;
    if (!sameRgbByte(rgb, [r, g, b])) onCommit(rgb);
    return true;
  };

  return (
    <ColorInput
      label={label}
      format="hex"
      value={text}
      onFocus={() => {
        focused.current = true;
      }}
      onBlur={() => {
        focused.current = false;
        if (apply(text)) {
          const rgb = hexToRgb(text);
          if (rgb) setText(rgbToHex(rgb[0], rgb[1], rgb[2]));
        } else {
          setText(committed);
        }
      }}
      onChange={(hex) => {
        setText(hex);
        apply(hex);
      }}
      w={w}
    />
  );
}

export function gradientCss(keys: ColourRampKey[]) {
  const sorted = [...keys].sort((a, b) => a.pos - b.pos);
  if (!sorted.length) return "linear-gradient(90deg, #000, #fff)";
  const stops = sorted
    .map(
      (k) =>
        `${rgbToHex(k.r, k.g, k.b)} ${(clamp01(k.pos) * 100).toFixed(2)}%`,
    )
    .join(", ");
  return `linear-gradient(90deg, ${stops})`;
}

function toRows(keys: ColourRampKey[]): KeyRow[] {
  return [...keys]
    .map((k, i) => ({
      id: `k${i}-${k.pos}-${k.r}-${k.g}-${k.b}`,
      pos: clamp01(Number(k.pos) || 0),
      r: Number(k.r) || 0,
      g: Number(k.g) || 0,
      b: Number(k.b) || 0,
      a: k.a === undefined ? 1 : Number(k.a) || 0,
    }))
    .sort((a, b) => a.pos - b.pos);
}

function stripIds(rows: KeyRow[]): ColourRampKey[] {
  return rows
    .map(({ pos, r, g, b, a }) => ({ pos, r, g, b, a }))
    .sort((a, b) => a.pos - b.pos);
}

function keysEqual(a: ColourRampKey[], b: ColourRampKey[]) {
  return JSON.stringify(stripIds(toRows(a))) === JSON.stringify(stripIds(toRows(b)));
}

let localId = 0;
function nextId() {
  localId += 1;
  return `local-${localId}`;
}

export function ColourRampEditor() {
  const qc = useQueryClient();
  const { plugins, setParam, pulse } = useLive();
  const colourPlugin = plugins.find((p) => p.type === "colour");
  const lookParams = colourPlugin?.params.filter((p) => isLookPage(p.page)) ?? [];
  const { data } = useQuery({
    queryKey: ["colour-ramp"],
    queryFn: api.colourRamp,
  });
  const { data: library } = useQuery({
    queryKey: ["colour-ramps"],
    queryFn: api.colourRamps,
  });

  const [rows, setRows] = useState<KeyRow[]>(() =>
    toRows([
      { pos: 0, r: 0, g: 0, b: 0, a: 1 },
      { pos: 1, r: 1, g: 1, b: 1, a: 1 },
    ]),
  );
  const [operand, setOperand] = useState<ColourRampOperand>("add");
  const [speed, setSpeed] = useState(0);
  const [name, setName] = useState("");
  const throttleRef = useRef(0);
  const pendingRef = useRef<{
    keys?: ColourRampKey[];
    operand?: ColourRampOperand;
    speed?: number;
  } | null>(null);
  const timerRef = useRef<number | undefined>(undefined);
  const hydrated = useRef(false);
  const pushing = useRef(false);

  useEffect(() => {
    if (!data?.keys?.length) return;
    if (pushing.current) return;
    const sameKeys =
      hydrated.current && keysEqual(stripIds(rows), data.keys);
    const sameOperand = hydrated.current && operand === (data.operand ?? "add");
    const sameSpeed = hydrated.current && speed === (data.speed ?? 0);
    if (sameKeys && sameOperand && sameSpeed) return;
    if (!sameSpeed) setSpeed(data.speed ?? 0);
    if (!sameKeys) {
      setRows(
        data.keys.map((k) => ({
          id: nextId(),
          pos: clamp01(Number(k.pos) || 0),
          r: Number(k.r) || 0,
          g: Number(k.g) || 0,
          b: Number(k.b) || 0,
          a: k.a === undefined ? 1 : Number(k.a) || 0,
        })),
      );
    }
    if (!sameOperand) {
      setOperand(
        data.operand === "multiply" || data.operand === "off"
          ? data.operand
          : "add",
      );
    }
    hydrated.current = true;
    // rows/operand/speed intentionally omitted — only hydrate from server payload
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);

  const pushState = useCallback(
    (patch: {
      keys?: ColourRampKey[];
      operand?: ColourRampOperand;
      speed?: number;
    }) => {
      pendingRef.current = { ...(pendingRef.current ?? {}), ...patch };
      const now = Date.now();
      const wait = 33 - (now - throttleRef.current);
      const send = () => {
        const payload = pendingRef.current;
        if (!payload) return;
        pendingRef.current = null;
        throttleRef.current = Date.now();
        pushing.current = true;
        void api
          .setColourRamp(payload)
          .then((res) => {
            qc.setQueryData(["colour-ramp"], res);
          })
          .finally(() => {
            pushing.current = false;
          });
      };
      if (wait <= 0) {
        send();
      } else if (timerRef.current === undefined) {
        timerRef.current = window.setTimeout(() => {
          timerRef.current = undefined;
          send();
        }, wait);
      }
    },
    [qc],
  );

  useEffect(() => {
    return () => {
      if (timerRef.current !== undefined) clearTimeout(timerRef.current);
    };
  }, []);

  const commit = useCallback(
    (next: KeyRow[]) => {
      const sorted = [...next].sort((a, b) => a.pos - b.pos);
      setRows(sorted);
      if (hydrated.current) pushState({ keys: stripIds(sorted) });
    },
    [pushState],
  );

  const commitOperand = (next: ColourRampOperand) => {
    setOperand(next);
    if (hydrated.current) pushState({ operand: next });
  };

  const commitSpeed = (next: number) => {
    setSpeed(next);
    if (hydrated.current) pushState({ speed: next });
  };

  const setKey = (id: string, patch: Partial<ColourRampKey>) => {
    commit(rows.map((k) => (k.id === id ? { ...k, ...patch } : k)));
  };

  const removeKey = (id: string) => {
    if (rows.length <= 2) return;
    commit(rows.filter((k) => k.id !== id));
  };

  const addKey = () => {
    const sorted = [...rows].sort((a, b) => a.pos - b.pos);
    let insertPos = 0.5;
    for (let i = 0; i < sorted.length - 1; i++) {
      const gap = sorted[i + 1].pos - sorted[i].pos;
      if (gap > 0.05) {
        insertPos = sorted[i].pos + gap / 2;
        break;
      }
    }
    commit([
      ...sorted,
      { id: nextId(), pos: insertPos, r: 0.5, g: 0.5, b: 0.5, a: 1 },
    ]);
  };

  const create = useMutation({
    mutationFn: () =>
      api.createColourRamp({ name: name.trim(), fromCurrent: true }),
    onSuccess: () => {
      setName("");
      void qc.invalidateQueries({ queryKey: ["colour-ramps"] });
      notifications.show({ color: "teal", message: "Colour preset saved" });
    },
  });

  const recall = useMutation({
    mutationFn: (id: string) => api.recallColourRamp(id),
    onSuccess: (ramp) => {
      setRows(
        ramp.keys.map((k) => ({
          id: nextId(),
          pos: clamp01(Number(k.pos) || 0),
          r: Number(k.r) || 0,
          g: Number(k.g) || 0,
          b: Number(k.b) || 0,
          a: k.a === undefined ? 1 : Number(k.a) || 0,
        })),
      );
      const nextOperand =
        ramp.operand === "multiply" || ramp.operand === "off"
          ? ramp.operand
          : "add";
      setOperand(nextOperand);
      setSpeed(ramp.speed ?? 0);
      hydrated.current = true;
      void qc.setQueryData(["colour-ramp"], {
        keys: ramp.keys,
        operand: nextOperand,
        speed: ramp.speed ?? 0,
      });
      notifications.show({
        color: "teal",
        message: `Applied “${ramp.name}”`,
      });
    },
  });

  const remove = useMutation({
    mutationFn: (id: string) => api.deleteColourRamp(id),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["colour-ramps"] });
      notifications.show({ color: "red", message: "Colour preset deleted" });
    },
  });

  const rename = useMutation({
    mutationFn: ({ id, name }: { id: string; name: string }) =>
      api.updateColourRamp(id, { name }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["colour-ramps"] }),
  });

  const setPublic = useMutation({
    mutationFn: ({ id, isPublic }: { id: string; isPublic: boolean }) =>
      api.updateColourRamp(id, { public: isPublic }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["colour-ramps"] }),
  });

  const strip = useMemo(() => gradientCss(stripIds(rows)), [rows]);

  return (
    <Stack gap="md">
      <div>
        <Group justify="space-between" mb="sm" align="center">
          <Title order={4}>Colour ramp</Title>
          <SegmentedControl
            size="xs"
            value={operand}
            onChange={(v) => commitOperand(v as ColourRampOperand)}
            data={[
              { label: "Off", value: "off" },
              { label: "Add", value: "add" },
              { label: "Multiply", value: "multiply" },
            ]}
          />
        </Group>
        <div
          aria-label="Colour ramp preview"
          style={{
            height: 28,
            borderRadius: 6,
            background: strip,
            border: "1px solid var(--mantine-color-dark-4)",
            marginBottom: 12,
          }}
        />
        <Group align="flex-end" wrap="nowrap" gap="sm" mb="md">
          <div style={{ flex: 1, minWidth: 0 }}>
            <Text size="xs" c="dimmed" mb={4}>
              Speed (cycles per second)
            </Text>
            <Slider
              min={COLOUR_RAMP_SPEED_MIN}
              max={COLOUR_RAMP_SPEED_MAX}
              step={0.01}
              value={speed}
              onChange={commitSpeed}
              label={(v) => v.toFixed(2)}
              marks={[{ value: 0 }]}
            />
          </div>
          <Button
            size="xs"
            variant="subtle"
            disabled={speed === 0}
            onClick={() => commitSpeed(0)}
          >
            Stop
          </Button>
        </Group>
        {colourPlugin && lookParams.length > 0 && (
          <Stack gap="sm" mb="md">
            {lookParams.map((p) => (
              <ParamControl
                key={`${colourPlugin.id}:${p.name}`}
                param={p}
                onChange={(v) => setParam(colourPlugin.id, p.name, v)}
                onPulse={() => pulse(colourPlugin.id, p.name)}
              />
            ))}
          </Stack>
        )}
        <Stack gap="sm">
          {rows.map((k) => (
            <Group key={k.id} align="flex-end" wrap="nowrap" gap="sm">
              <div style={{ flex: 1, minWidth: 0 }}>
                <Text size="xs" c="dimmed" mb={4}>
                  Position
                </Text>
                <Slider
                  min={0}
                  max={1}
                  step={0.001}
                  value={k.pos}
                  onChange={(v) => setKey(k.id, { pos: v })}
                  label={(v) => v.toFixed(3)}
                />
              </div>
              <RampColourField
                r={k.r}
                g={k.g}
                b={k.b}
                onCommit={([r, g, b]) => setKey(k.id, { r, g, b })}
              />
              <ActionIcon
                variant="subtle"
                color="red"
                disabled={rows.length <= 2}
                onClick={() => removeKey(k.id)}
                aria-label="Remove key"
              >
                <IconTrash size={16} />
              </ActionIcon>
            </Group>
          ))}
        </Stack>
        <Button
          mt="sm"
          size="xs"
          variant="light"
          leftSection={<IconPlus size={14} />}
          onClick={addKey}
        >
          Add key
        </Button>
      </div>

      <Group align="flex-end">
        <TextInput
          label="Colour preset name"
          placeholder="Warm violet"
          value={name}
          onChange={(e) => setName(e.currentTarget.value)}
          style={{ flex: 1 }}
        />
        <Button
          leftSection={<IconDeviceFloppy size={16} />}
          disabled={!name.trim() || create.isPending}
          loading={create.isPending}
          onClick={() => create.mutate()}
        >
          Save colour
        </Button>
      </Group>

      <Table striped highlightOnHover withTableBorder>
        <Table.Thead>
          <Table.Tr>
            <Table.Th>Name</Table.Th>
            <Table.Th>Keys</Table.Th>
            <Table.Th>
              <Tooltip label="Offer this palette on the end-user screen">
                <span>Public</span>
              </Tooltip>
            </Table.Th>
            <Table.Th />
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {(library?.ramps ?? []).map((ramp) => (
            <Table.Tr key={ramp.id}>
              <Table.Td>
                <TextInput
                  variant="unstyled"
                  defaultValue={ramp.name}
                  onBlur={(e) => {
                    if (e.currentTarget.value !== ramp.name) {
                      rename.mutate({
                        id: ramp.id,
                        name: e.currentTarget.value,
                      });
                    }
                  }}
                />
              </Table.Td>
              <Table.Td>{ramp.keys.length}</Table.Td>
              <Table.Td>
                <Switch
                  size="xs"
                  checked={ramp.public}
                  aria-label={`Show ${ramp.name} to end users`}
                  onChange={(e) =>
                    setPublic.mutate({ id: ramp.id, isPublic: e.currentTarget.checked })
                  }
                />
              </Table.Td>
              <Table.Td>
                <Group gap="xs" justify="flex-end">
                  <Button
                    size="xs"
                    leftSection={<IconPlayerPlay size={14} />}
                    loading={recall.isPending}
                    onClick={() => recall.mutate(ramp.id)}
                  >
                    Apply
                  </Button>
                  <Button
                    size="xs"
                    color="red"
                    variant="light"
                    leftSection={<IconTrash size={14} />}
                    loading={remove.isPending}
                    onClick={() => remove.mutate(ramp.id)}
                  >
                    Delete
                  </Button>
                </Group>
              </Table.Td>
            </Table.Tr>
          ))}
          {!library?.ramps.length && (
            <Table.Tr>
              <Table.Td colSpan={4}>
                <Text c="dimmed" size="sm">
                  No colour presets yet. Save the current ramp to reuse it on
                  other looks.
                </Text>
              </Table.Td>
            </Table.Tr>
          )}
        </Table.Tbody>
      </Table>
    </Stack>
  );
}
