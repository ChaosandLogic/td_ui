import { useEffect, useRef } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Group, SegmentedControl, SimpleGrid, Stack, Text, Title, UnstyledButton } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import type { ColourRampKey, ColourRampOperand, ColourRampState, Plugin } from "@handoff/shared";
import { api } from "../api";
import { useLive } from "../store/LiveStore";
import { gradientCss, RampColourField } from "./ColourRampEditor";
import { ParamControl } from "./ParamControl";

const PUSH_INTERVAL_MS = 50;

/** Plugin colour params end users can set (RGB/RGBA on a User page). */
export function userColourParams(plugin: Plugin) {
  return plugin.params.filter(
    (p) => p.page === "User" && (p.style === "RGB" || p.style === "RGBA"),
  );
}

/** Other User-page controls on the colour ramp, such as the crossfade times. */
export function userColourRampControls(plugin: Plugin) {
  if (plugin.type !== "colour") return [];
  return plugin.params.filter(
    (p) => p.page === "User" && p.style !== "RGB" && p.style !== "RGBA" && !p.readOnly,
  );
}

export function UserColourPanel({ plugins }: { plugins: Plugin[] }) {
  const qc = useQueryClient();
  const { setParam, pulse } = useLive();
  const { data: ramp } = useQuery({ queryKey: ["colour-ramp"], queryFn: api.colourRamp });
  const { data: library } = useQuery({ queryKey: ["colour-ramps"], queryFn: api.colourRamps });
  const palettes = (library?.ramps ?? []).filter((r) => r.public);

  // Last-wins throttle so dragging a colour picker doesn't flood the server.
  const pending = useRef<ColourRampKey[] | null>(null);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const recolour = (index: number, rgb: [number, number, number]) => {
    if (!ramp) return;
    const keys = ramp.keys.map((k, i) =>
      i === index ? { ...k, r: rgb[0], g: rgb[1], b: rgb[2] } : k,
    );
    qc.setQueryData<ColourRampState>(["colour-ramp"], { ...ramp, keys });
    pending.current = keys;
    if (timer.current !== undefined) return;
    timer.current = window.setTimeout(() => {
      timer.current = undefined;
      const next = pending.current;
      pending.current = null;
      if (!next) return;
      api.setColourRamp({ keys: next }).catch((err: unknown) => {
        notifications.show({
          color: "red",
          message: err instanceof Error ? err.message : "Could not change colour",
        });
        void qc.invalidateQueries({ queryKey: ["colour-ramp"] });
      });
    }, PUSH_INTERVAL_MS);
  };

  const setOperand = (operand: ColourRampOperand) => {
    if (!ramp || ramp.operand === operand) return;
    qc.setQueryData<ColourRampState>(["colour-ramp"], { ...ramp, operand });
    api.setColourRamp({ operand }).catch((err: unknown) => {
      notifications.show({
        color: "red",
        message: err instanceof Error ? err.message : "Could not change blend mode",
      });
      void qc.invalidateQueries({ queryKey: ["colour-ramp"] });
    });
  };

  const applyPalette = useMutation({
    mutationFn: (id: string) => api.recallColourRamp(id),
    onSuccess: (r) =>
      qc.setQueryData<ColourRampState>(["colour-ramp"], {
        keys: r.keys,
        operand: r.operand,
        speed: r.speed,
      }),
  });

  const colourParams = plugins.flatMap((plugin) =>
    userColourParams(plugin).map((param) => ({ plugin, param })),
  );
  const rampControls = plugins.flatMap((plugin) =>
    userColourRampControls(plugin).map((param) => ({ plugin, param })),
  );
  const sortedKeys = ramp ? [...ramp.keys].sort((a, b) => a.pos - b.pos) : [];

  return (
    <Stack gap="md">
      <Group justify="space-between" align="center">
        <Title order={4}>Colour</Title>
        {ramp && (
          <SegmentedControl
            size="xs"
            value={ramp.operand}
            onChange={(v) => setOperand(v as ColourRampOperand)}
            data={[
              { label: "Off", value: "off" },
              { label: "Add", value: "add" },
              { label: "Multiply", value: "multiply" },
            ]}
          />
        )}
      </Group>

      {palettes.length > 0 && (
        <SimpleGrid cols={{ base: 2, xs: 3 }} spacing="sm">
          {palettes.map((p) => (
            <UnstyledButton
              key={p.id}
              onClick={() => applyPalette.mutate(p.id)}
              aria-label={`Use palette ${p.name}`}
            >
              <div
                style={{
                  height: 40,
                  borderRadius: 8,
                  background: gradientCss(p.keys),
                  border: "1px solid var(--mantine-color-dark-4)",
                }}
              />
              <Text size="sm" mt={4} ta="center">
                {p.name}
              </Text>
            </UnstyledButton>
          ))}
        </SimpleGrid>
      )}

      {ramp && (
        <div>
          <div
            aria-label="Current colours"
            style={{
              height: 24,
              borderRadius: 6,
              background: gradientCss(ramp.keys),
              border: "1px solid var(--mantine-color-dark-4)",
              marginBottom: 8,
              opacity: ramp.operand === "off" ? 0.35 : 1,
            }}
          />
          <SimpleGrid cols={{ base: 2, xs: 3 }} spacing="sm">
            {sortedKeys.map((k, i) => (
              <RampColourField
                key={`${i}-${k.pos}`}
                label={`Colour ${i + 1}`}
                w="100%"
                r={k.r}
                g={k.g}
                b={k.b}
                onCommit={(rgb) => recolour(ramp.keys.indexOf(k), rgb)}
              />
            ))}
          </SimpleGrid>
        </div>
      )}

      {rampControls.map(({ plugin, param }) => (
        <ParamControl
          key={`${plugin.id}:${param.name}`}
          param={param}
          userRange
          onChange={(v) => setParam(plugin.id, param.name, v)}
          onPulse={() => pulse(plugin.id, param.name)}
        />
      ))}

      {colourParams.map(({ plugin, param }) => (
        <ParamControl
          key={`${plugin.id}:${param.name}`}
          param={param}
          userRange
          onChange={(v) => setParam(plugin.id, param.name, v)}
        />
      ))}
    </Stack>
  );
}
