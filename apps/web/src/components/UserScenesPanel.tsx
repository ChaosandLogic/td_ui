import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ActionIcon,
  Button,
  Group,
  Menu,
  SimpleGrid,
  Text,
  TextInput,
  Title,
} from "@mantine/core";
import { notifications } from "@mantine/notifications";
import {
  IconDeviceFloppy,
  IconDots,
  IconPencil,
  IconRefresh,
  IconTrash,
} from "@tabler/icons-react";
import { api, type PublicPreset } from "../api";

const showError = (fallback: string) => (err: unknown) =>
  notifications.show({ color: "red", message: err instanceof Error ? err.message : fallback });

/** End users see admin scenes (public presets) plus everything end users saved. */
export function isUserScene(p: Pick<PublicPreset, "public" | "createdBy">): boolean {
  return p.public || p.createdBy === "user";
}

export function UserScenesPanel() {
  const qc = useQueryClient();
  const [lastScene, setLastScene] = useState<string | null>(null);
  const [name, setName] = useState("");

  const { data } = useQuery({ queryKey: ["scenes"], queryFn: api.scenes });
  const scenes = (data?.presets ?? []).filter(isUserScene);
  /** The scene just picked, if the user saved it themselves and so may overwrite it. */
  const activeOwn = scenes.find((s) => s.id === lastScene && s.createdBy === "user") ?? null;
  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: ["scenes"] });
    void qc.invalidateQueries({ queryKey: ["presets"] });
  };

  const recall = useMutation({
    mutationFn: (id: string) => api.recallPreset(id),
    onSuccess: (p) => setLastScene(p.id),
    onError: showError("Could not change scene"),
  });

  const save = useMutation({
    mutationFn: () => api.createPreset({ name: name.trim(), fromCurrent: true, createdBy: "user" }),
    onSuccess: (p) => {
      setName("");
      setLastScene(p.id);
      invalidate();
      notifications.show({ color: "teal", message: `Saved “${p.name}”` });
    },
    onError: showError("Could not save scene"),
  });

  const rename = useMutation({
    mutationFn: ({ id, name }: { id: string; name: string }) => api.updatePreset(id, { name }),
    onSuccess: invalidate,
    onError: showError("Could not rename scene"),
  });

  const overwrite = useMutation({
    mutationFn: (id: string) => api.updatePreset(id, { fromCurrent: true }),
    onSuccess: (p) => {
      invalidate();
      notifications.show({ color: "teal", message: `Updated “${p.name}”` });
    },
    onError: showError("Could not update scene"),
  });

  const remove = useMutation({
    mutationFn: (id: string) => api.deletePreset(id),
    onSuccess: invalidate,
    onError: showError("Could not delete scene"),
  });

  return (
    <>
      <Title order={4} mb="sm">
        Scenes
      </Title>
      {scenes.length > 0 ? (
        <SimpleGrid cols={{ base: 2, xs: 3 }} spacing="sm">
          {scenes.map((s) => (
            <Group key={s.id} gap={4} wrap="nowrap">
              <Button
                size="lg"
                flex={1}
                variant={lastScene === s.id ? "filled" : "light"}
                color="teal"
                loading={recall.isPending && recall.variables === s.id}
                onClick={() => recall.mutate(s.id)}
                styles={{ label: { whiteSpace: "normal", textAlign: "center" } }}
              >
                {s.name}
              </Button>
              {s.createdBy === "user" && (
                <Menu position="bottom-end" withinPortal>
                  <Menu.Target>
                    <ActionIcon variant="subtle" color="gray" aria-label={`${s.name} options`}>
                      <IconDots size={16} />
                    </ActionIcon>
                  </Menu.Target>
                  <Menu.Dropdown>
                    <Menu.Item
                      leftSection={<IconPencil size={14} />}
                      onClick={() => {
                        const next = prompt("Scene name", s.name)?.trim();
                        if (next && next !== s.name) rename.mutate({ id: s.id, name: next });
                      }}
                    >
                      Rename
                    </Menu.Item>
                    <Menu.Item
                      leftSection={<IconRefresh size={14} />}
                      onClick={() => {
                        if (confirm(`Replace “${s.name}” with what's showing now?`)) {
                          overwrite.mutate(s.id);
                        }
                      }}
                    >
                      Update with current
                    </Menu.Item>
                    <Menu.Item
                      color="red"
                      leftSection={<IconTrash size={14} />}
                      onClick={() => {
                        if (confirm(`Delete “${s.name}”?`)) remove.mutate(s.id);
                      }}
                    >
                      Delete
                    </Menu.Item>
                  </Menu.Dropdown>
                </Menu>
              )}
            </Group>
          ))}
        </SimpleGrid>
      ) : (
        <Text size="sm" c="dimmed">
          No scenes yet.
        </Text>
      )}
      {activeOwn && (
        <Button
          mt="md"
          fullWidth
          variant="light"
          leftSection={<IconRefresh size={16} />}
          loading={overwrite.isPending}
          onClick={() => overwrite.mutate(activeOwn.id)}
        >
          Update “{activeOwn.name}” with what's showing now
        </Button>
      )}
      <Group mt="md" align="flex-end" wrap="nowrap">
        <TextInput
          label="Save what's showing now"
          placeholder="Scene name"
          value={name}
          onChange={(e) => setName(e.currentTarget.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && name.trim()) save.mutate();
          }}
          style={{ flex: 1 }}
        />
        <Button
          leftSection={<IconDeviceFloppy size={16} />}
          disabled={!name.trim()}
          loading={save.isPending}
          onClick={() => save.mutate()}
        >
          Save
        </Button>
      </Group>
    </>
  );
}
