import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import {
  Button,
  Group,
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
  IconPencil,
  IconPlayerPlay,
  IconRefresh,
  IconTrash,
} from "@tabler/icons-react";
import type { Preset } from "@handoff/shared";
import { api } from "../api";
import { EndUserBadge } from "./EndUserBadge";
import { PresetEditModal } from "./PresetEditModal";

type Props = {
  /** When false, hide the save-current form (library / manage pages). */
  showSave?: boolean;
  title?: string;
};

const ACTIVE_KEY = "handoff.activePresetId";

export function LookPresetsPanel({
  showSave = true,
  title = "Look presets",
}: Props) {
  const qc = useQueryClient();
  const { data } = useQuery({ queryKey: ["presets"], queryFn: api.presets });
  const [name, setName] = useState("");
  const [editing, setEditing] = useState<Preset | null>(null);
  // The preset last recalled/saved here, so "recall, tweak, update" is one click.
  const [activeId, setActiveIdState] = useState<string | null>(() =>
    localStorage.getItem(ACTIVE_KEY),
  );
  const setActiveId = (id: string | null) => {
    setActiveIdState(id);
    if (id) localStorage.setItem(ACTIVE_KEY, id);
    else localStorage.removeItem(ACTIVE_KEY);
  };
  const active = (data?.presets ?? []).find((p) => p.id === activeId) ?? null;

  const create = useMutation({
    mutationFn: () => api.createPreset({ name: name.trim(), fromCurrent: true }),
    onSuccess: (p) => {
      setName("");
      setActiveId(p.id);
      void qc.invalidateQueries({ queryKey: ["presets"] });
      notifications.show({ color: "teal", message: "Preset saved" });
    },
  });

  const recall = useMutation({
    mutationFn: (id: string) => api.recallPreset(id),
    onSuccess: (p) => {
      setActiveId(p.id);
      notifications.show({ color: "teal", message: `Recalled “${p.name}”` });
    },
  });

  const remove = useMutation({
    mutationFn: (id: string) => api.deletePreset(id),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["presets"] });
      notifications.show({ color: "red", message: "Preset deleted" });
    },
    onError: (err) =>
      notifications.show({
        color: "red",
        message: err instanceof Error ? err.message : "Delete failed",
      }),
  });

  const rename = useMutation({
    mutationFn: ({ id, name }: { id: string; name: string }) =>
      api.updatePreset(id, { name }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["presets"] }),
  });

  const overwrite = useMutation({
    mutationFn: (id: string) => api.updatePreset(id, { fromCurrent: true }),
    onSuccess: (p) => {
      void qc.invalidateQueries({ queryKey: ["presets"] });
      notifications.show({ color: "teal", message: `Updated “${p.name}” from the current look` });
    },
    onError: (err) =>
      notifications.show({
        color: "red",
        message: err instanceof Error ? err.message : "Update failed",
      }),
  });

  const setPublic = useMutation({
    mutationFn: ({ id, isPublic }: { id: string; isPublic: boolean }) =>
      api.updatePreset(id, { public: isPublic }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["presets"] }),
  });

  return (
    <Stack gap="sm">
      <Title order={4}>{title}</Title>

      {showSave && (
        <Group align="flex-end">
          <TextInput
            label="Preset name"
            placeholder="Evening look"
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
            Save current
          </Button>
        </Group>
      )}

      {active && (
        <Group
          justify="space-between"
          wrap="nowrap"
          p="sm"
          style={{
            border: "1px solid var(--mantine-color-teal-7)",
            borderRadius: "var(--mantine-radius-md)",
          }}
        >
          <div style={{ minWidth: 0 }}>
            <Text size="xs" c="dimmed">
              Loaded preset
            </Text>
            <Text fw={600} truncate>
              {active.name}
            </Text>
          </div>
          <Tooltip label="Save the current look into this preset">
            <Button
              leftSection={<IconRefresh size={16} />}
              loading={overwrite.isPending && overwrite.variables === active.id}
              onClick={() => overwrite.mutate(active.id)}
            >
              Update “{active.name}”
            </Button>
          </Tooltip>
        </Group>
      )}

      <Table striped highlightOnHover withTableBorder>
        <Table.Thead>
          <Table.Tr>
            <Table.Th>Name</Table.Th>
            <Table.Th>Source</Table.Th>
            <Table.Th>Params</Table.Th>
            <Table.Th>
              <Tooltip label="Offer this preset as a scene on the end-user screen">
                <span>Scene</span>
              </Tooltip>
            </Table.Th>
            {!showSave && <Table.Th>Updated</Table.Th>}
            <Table.Th />
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {(data?.presets ?? []).map((p) => (
            <Table.Tr
              key={p.id}
              bg={p.id === activeId ? "var(--mantine-color-teal-light)" : undefined}
            >
              <Table.Td>
                <TextInput
                  variant="unstyled"
                  defaultValue={p.name}
                  rightSection={<EndUserBadge createdBy={p.createdBy} />}
                  rightSectionWidth={p.createdBy === "user" ? 72 : undefined}
                  onBlur={(e) => {
                    if (e.currentTarget.value !== p.name) {
                      rename.mutate({
                        id: p.id,
                        name: e.currentTarget.value,
                      });
                    }
                  }}
                />
              </Table.Td>
              <Table.Td>{p.activeSource ?? "—"}</Table.Td>
              <Table.Td>{p.params.length}</Table.Td>
              <Table.Td>
                <Switch
                  size="xs"
                  checked={p.public}
                  aria-label={`Show ${p.name} to end users`}
                  onChange={(e) =>
                    setPublic.mutate({ id: p.id, isPublic: e.currentTarget.checked })
                  }
                />
              </Table.Td>
              {!showSave && (
                <Table.Td>
                  <Text size="sm" c="dimmed">
                    {new Date(p.updatedAt).toLocaleString()}
                  </Text>
                </Table.Td>
              )}
              <Table.Td>
                <Group gap="xs" justify="flex-end" wrap="nowrap">
                  <Button
                    size="xs"
                    leftSection={<IconPlayerPlay size={14} />}
                    loading={recall.isPending}
                    onClick={() => recall.mutate(p.id)}
                  >
                    Recall
                  </Button>
                  <Tooltip label="Overwrite this preset with what's showing now">
                    <Button
                      size="xs"
                      variant={p.id === activeId ? "filled" : "light"}
                      leftSection={<IconRefresh size={14} />}
                      loading={overwrite.isPending && overwrite.variables === p.id}
                      onClick={() => {
                        // The loaded preset is the normal "tweak then update" path: no prompt.
                        if (
                          p.id === activeId ||
                          confirm(`Overwrite “${p.name}” with the current look?`)
                        ) {
                          overwrite.mutate(p.id);
                        }
                      }}
                    >
                      Update
                    </Button>
                  </Tooltip>
                  <Tooltip label="Edit name, source and parameter values">
                    <Button
                      size="xs"
                      variant="subtle"
                      color="gray"
                      leftSection={<IconPencil size={14} />}
                      onClick={() => setEditing(p)}
                    >
                      Edit
                    </Button>
                  </Tooltip>
                  <Button
                    size="xs"
                    color="red"
                    variant="light"
                    leftSection={<IconTrash size={14} />}
                    onClick={() => {
                      if (confirm(`Delete “${p.name}”?`)) remove.mutate(p.id);
                    }}
                  >
                    Delete
                  </Button>
                </Group>
              </Table.Td>
            </Table.Tr>
          ))}
          {!data?.presets.length && (
            <Table.Tr>
              <Table.Td colSpan={showSave ? 5 : 6}>
                <Text c="dimmed" size="sm">
                  {showSave
                    ? "No presets yet. Tune the look on the left, then save it here."
                    : "No presets yet. Save from Live while the preview is visible."}
                </Text>
              </Table.Td>
            </Table.Tr>
          )}
        </Table.Tbody>
      </Table>

      <PresetEditModal preset={editing} onClose={() => setEditing(null)} />
    </Stack>
  );
}
