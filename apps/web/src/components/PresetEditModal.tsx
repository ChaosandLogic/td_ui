import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Button,
  Divider,
  Group,
  Modal,
  SegmentedControl,
  Select,
  Stack,
  Switch,
  Text,
  TextInput,
} from "@mantine/core";
import { notifications } from "@mantine/notifications";
import {
  isGlobalParam,
  type ColourRampOperand,
  type Preset,
  type PresetParam,
  type ParamValue,
} from "@handoff/shared";
import { api } from "../api";
import { ParamControl } from "./ParamControl";

type Props = {
  preset: Preset | null;
  onClose: () => void;
};

const sameKey = (a: PresetParam, pluginId: string, name: string) =>
  a.pluginId === pluginId && a.name === name;

/** Edit everything a preset stores without having to re-tune the live look. */
export function PresetEditModal({ preset, onClose }: Props) {
  const qc = useQueryClient();
  const { data: pluginData } = useQuery({
    queryKey: ["plugins"],
    queryFn: api.plugins,
    enabled: preset != null,
  });

  const [name, setName] = useState("");
  const [isPublic, setIsPublic] = useState(false);
  const [activeSource, setActiveSource] = useState<string | null>(null);
  const [operand, setOperand] = useState<ColourRampOperand | null>(null);
  const [params, setParams] = useState<PresetParam[]>([]);

  // Load a fresh draft each time a different preset is opened.
  useEffect(() => {
    if (!preset) return;
    setName(preset.name);
    setIsPublic(preset.public);
    setActiveSource(preset.activeSource ?? null);
    setOperand(preset.rampOperand ?? null);
    setParams(preset.params.filter((p) => !isGlobalParam(p.name)));
  }, [preset]);

  const plugins = pluginData?.plugins ?? [];
  const sources = plugins.filter((p) => p.type === "source");

  /** Params grouped by plugin, each paired with its live definition (for range / menu info). */
  const groups = useMemo(() => {
    const byPlugin = new Map<string, PresetParam[]>();
    for (const p of params) {
      const list = byPlugin.get(p.pluginId) ?? [];
      list.push(p);
      byPlugin.set(p.pluginId, list);
    }
    return [...byPlugin.entries()].map(([pluginId, list]) => {
      const plugin = plugins.find((pl) => pl.id === pluginId);
      return { pluginId, plugin, list };
    });
  }, [params, plugins]);

  const setValue = (pluginId: string, paramName: string, value: ParamValue) =>
    setParams((prev) =>
      prev.map((p) => (sameKey(p, pluginId, paramName) ? { ...p, value } : p)),
    );

  const save = useMutation({
    mutationFn: () =>
      api.updatePreset(preset!.id, {
        name: name.trim(),
        public: isPublic,
        activeSource,
        rampOperand: operand,
        params,
      }),
    onSuccess: (p) => {
      void qc.invalidateQueries({ queryKey: ["presets"] });
      void qc.invalidateQueries({ queryKey: ["scenes"] });
      notifications.show({ color: "teal", message: `Saved “${p.name}”` });
      onClose();
    },
    onError: (err) =>
      notifications.show({
        color: "red",
        message: err instanceof Error ? err.message : "Save failed",
      }),
  });

  return (
    <Modal
      opened={preset != null}
      onClose={onClose}
      title={preset ? `Edit “${preset.name}”` : "Edit preset"}
      size="lg"
    >
      <Stack gap="md">
        <TextInput
          label="Name"
          value={name}
          onChange={(e) => setName(e.currentTarget.value)}
        />
        <Switch
          label="Offer as a scene on the end-user screen"
          checked={isPublic}
          onChange={(e) => setIsPublic(e.currentTarget.checked)}
        />
        <Select
          label="Source"
          description="Switched to when the preset is recalled"
          clearable
          placeholder="Leave source unchanged"
          data={sources.map((s) => ({ value: s.id, label: s.name }))}
          value={activeSource}
          onChange={setActiveSource}
        />
        <Stack gap={4}>
          <Text size="sm" fw={500}>
            Colour ramp
          </Text>
          <SegmentedControl
            data={[
              { value: "", label: "Unchanged" },
              { value: "off", label: "Off" },
              { value: "add", label: "Add" },
              { value: "multiply", label: "Multiply" },
            ]}
            value={operand ?? ""}
            onChange={(v) => setOperand(v === "" ? null : (v as ColourRampOperand))}
          />
          <Text size="xs" c="dimmed">
            Ramp keys can't be edited here: tune them on Live, then use “Update from current”.
          </Text>
        </Stack>

        <Divider label="Parameters" labelPosition="left" />
        {groups.length === 0 && (
          <Text size="sm" c="dimmed">
            This preset stores no parameters.
          </Text>
        )}
        {groups.map(({ pluginId, plugin, list }) => (
          <Stack key={pluginId} gap="sm">
            <Text fw={600} size="sm">
              {plugin?.name ?? pluginId}
            </Text>
            {list.map((p) => {
              const def = plugin?.params.find((d) => d.name === p.name);
              if (!def) {
                // The plugin or param no longer exists; keep it visible but read-only.
                return (
                  <TextInput
                    key={p.name}
                    label={p.name}
                    description="Not found in the current network"
                    value={JSON.stringify(p.value)}
                    disabled
                  />
                );
              }
              return (
                <ParamControl
                  key={p.name}
                  param={{ ...def, value: p.value }}
                  onChange={(value) => setValue(pluginId, p.name, value)}
                />
              );
            })}
          </Stack>
        ))}

        <Group justify="flex-end" mt="sm">
          <Button variant="default" onClick={onClose}>
            Cancel
          </Button>
          <Button
            disabled={!name.trim()}
            loading={save.isPending}
            onClick={() => save.mutate()}
          >
            Save changes
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}
