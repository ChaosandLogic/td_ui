import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import {
  Button,
  Group,
  Stack,
  Table,
  Text,
  TextInput,
  Title,
} from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { IconDeviceFloppy, IconPlayerPlay, IconTrash } from "@tabler/icons-react";
import { api } from "../api";

type Props = {
  /** When false, hide the save-current form (library / manage pages). */
  showSave?: boolean;
  title?: string;
};

export function LookPresetsPanel({
  showSave = true,
  title = "Look presets",
}: Props) {
  const qc = useQueryClient();
  const { data } = useQuery({ queryKey: ["presets"], queryFn: api.presets });
  const [name, setName] = useState("");

  const create = useMutation({
    mutationFn: () => api.createPreset({ name: name.trim(), fromCurrent: true }),
    onSuccess: () => {
      setName("");
      void qc.invalidateQueries({ queryKey: ["presets"] });
      notifications.show({ color: "teal", message: "Preset saved" });
    },
  });

  const recall = useMutation({
    mutationFn: (id: string) => api.recallPreset(id),
    onSuccess: (p) =>
      notifications.show({ color: "teal", message: `Recalled “${p.name}”` }),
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

      <Table striped highlightOnHover withTableBorder>
        <Table.Thead>
          <Table.Tr>
            <Table.Th>Name</Table.Th>
            <Table.Th>Source</Table.Th>
            <Table.Th>Params</Table.Th>
            {!showSave && <Table.Th>Updated</Table.Th>}
            <Table.Th />
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {(data?.presets ?? []).map((p) => (
            <Table.Tr key={p.id}>
              <Table.Td>
                <TextInput
                  variant="unstyled"
                  defaultValue={p.name}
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
              <Table.Td colSpan={showSave ? 4 : 5}>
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
    </Stack>
  );
}
