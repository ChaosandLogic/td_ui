import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import {
  Button,
  Group,
  Paper,
  Table,
  Text,
  TextInput,
  Stack,
} from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { IconDeviceFloppy, IconPlayerPlay, IconTrash } from "@tabler/icons-react";
import { api } from "../api";
import { PageHeader } from "../components/PageHeader";

export function PresetsPage() {
  const qc = useQueryClient();
  const { data } = useQuery({ queryKey: ["presets"], queryFn: api.presets });
  const [name, setName] = useState("");

  const create = useMutation({
    mutationFn: () => api.createPreset({ name, fromCurrent: true }),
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
  });

  const rename = useMutation({
    mutationFn: ({ id, name }: { id: string; name: string }) =>
      api.updatePreset(id, { name }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["presets"] }),
  });

  return (
    <>
      <PageHeader
        title="Presets"
        subtitle="Snapshot the current look and recall it later or from the schedule."
      />

      <Group mb="md" align="flex-end">
        <TextInput
          label="Preset name"
          placeholder="Evening look"
          value={name}
          onChange={(e) => setName(e.currentTarget.value)}
          style={{ flex: 1, maxWidth: 320 }}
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

      <Paper p={0}>
        <Table striped highlightOnHover>
          <Table.Thead>
            <Table.Tr>
              <Table.Th>Name</Table.Th>
              <Table.Th>Source</Table.Th>
              <Table.Th>Params</Table.Th>
              <Table.Th>Updated</Table.Th>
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
                        rename.mutate({ id: p.id, name: e.currentTarget.value });
                      }
                    }}
                  />
                </Table.Td>
                <Table.Td>{p.activeSource ?? "—"}</Table.Td>
                <Table.Td>{p.params.length}</Table.Td>
                <Table.Td>
                  <Text size="sm" c="dimmed">
                    {new Date(p.updatedAt).toLocaleString()}
                  </Text>
                </Table.Td>
                <Table.Td>
                  <Group gap="xs" justify="flex-end">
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
          </Table.Tbody>
        </Table>
        {!data?.presets.length && (
          <Stack p="xl" align="center">
            <Text c="dimmed" size="sm">
              No presets saved yet.
            </Text>
          </Stack>
        )}
      </Paper>
    </>
  );
}
