import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import {
  ActionIcon,
  Button,
  Group,
  NumberInput,
  Paper,
  Select,
  SimpleGrid,
  Stack,
  Switch,
  Table,
  Text,
  TextInput,
  Title,
} from "@mantine/core";
import { notifications } from "@mantine/notifications";
import {
  IconArrowDown,
  IconArrowUp,
  IconPlayerPause,
  IconPlayerPlay,
  IconPlayerSkipBack,
  IconPlayerSkipForward,
  IconPlayerStop,
  IconPlus,
  IconTrash,
} from "@tabler/icons-react";
import type { Playlist, PlaylistItem } from "@handoff/shared";
import { api, type PublicPreset } from "../api";
import { EndUserBadge } from "../components/EndUserBadge";
import { PageHeader } from "../components/PageHeader";
import { isUserScene } from "../components/UserScenesPanel";
import { useLive } from "../store/LiveStore";

function formatRemaining(ms: number | null | undefined): string {
  if (ms == null) return "—";
  const total = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  }
  return `${m}:${String(s).padStart(2, "0")}`;
}

function secToHoursMins(sec: number): { hours: number; minutes: number } {
  const totalMin = Math.max(0, Math.round(sec / 60));
  return { hours: Math.floor(totalMin / 60), minutes: totalMin % 60 };
}

function hoursMinsToSec(hours: number, minutes: number): number {
  return Math.max(60, Math.max(0, hours) * 3600 + Math.max(0, minutes) * 60);
}

export function PlaylistsPage({ variant = "admin" }: { variant?: "admin" | "user" }) {
  const isUser = variant === "user";
  const qc = useQueryClient();
  const { playlist: livePlayback } = useLive();
  const { data } = useQuery({ queryKey: ["playlists"], queryFn: api.playlists });
  const { data: presetsData } = useQuery<{ presets: PublicPreset[] }>({
    queryKey: isUser ? ["scenes"] : ["presets"],
    queryFn: isUser ? api.scenes : api.presets,
  });

  const playlists = useMemo(
    () => (data?.playlists ?? []).filter((p) => !isUser || p.createdBy === "user"),
    [data, isUser],
  );
  const presets = useMemo(
    () => (presetsData?.presets ?? []).filter((p) => !isUser || isUserScene(p)),
    [presetsData, isUser],
  );
  const presetOptions = useMemo(
    () => presets.map((p) => ({ value: p.id, label: p.name })),
    [presets],
  );
  const presetName = (id: string) => presets.find((p) => p.id === id)?.name;

  const [name, setName] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draft, setDraft] = useState<Playlist | null>(null);
  const [countdownMs, setCountdownMs] = useState<number | null>(null);

  useEffect(() => {
    if (!selectedId && playlists.length) {
      setSelectedId(playlists[0].id);
    }
  }, [playlists, selectedId]);

  useEffect(() => {
    const found = playlists.find((p) => p.id === selectedId) ?? null;
    setDraft(found ? structuredClone(found) : null);
  }, [playlists, selectedId]);

  useEffect(() => {
    if (livePlayback?.status !== "playing" || livePlayback.endsAt == null) {
      setCountdownMs(livePlayback?.remainingMs ?? null);
      return;
    }
    const tick = () => {
      setCountdownMs(Math.max(0, new Date(livePlayback.endsAt!).getTime() - Date.now()));
    };
    tick();
    const id = window.setInterval(tick, 250);
    return () => clearInterval(id);
  }, [livePlayback]);

  const invalidate = () => void qc.invalidateQueries({ queryKey: ["playlists"] });

  const create = useMutation({
    mutationFn: () =>
      api.createPlaylist({
        name,
        loop: true,
        items: [],
        ...(isUser && { createdBy: "user" as const }),
      }),
    onSuccess: (p) => {
      setName("");
      setSelectedId(p.id);
      invalidate();
      notifications.show({ color: "teal", message: "Playlist created" });
    },
  });

  const save = useMutation({
    mutationFn: () => {
      if (!draft) throw new Error("No playlist selected");
      return api.updatePlaylist(draft.id, {
        name: draft.name,
        loop: draft.loop,
        items: draft.items.map(({ id, presetId, durationSec }) => ({
          id,
          presetId,
          durationSec,
        })),
      });
    },
    onSuccess: () => {
      invalidate();
      notifications.show({ color: "teal", message: "Playlist saved" });
    },
    onError: (err) =>
      notifications.show({
        color: "red",
        message: err instanceof Error ? err.message : "Save failed",
      }),
  });

  const remove = useMutation({
    mutationFn: (id: string) => api.deletePlaylist(id),
    onSuccess: () => {
      setSelectedId(null);
      invalidate();
      notifications.show({ color: "red", message: "Playlist deleted" });
    },
    onError: (err) =>
      notifications.show({
        color: "red",
        message: err instanceof Error ? err.message : "Delete failed",
      }),
  });

  const transport = useMutation({
    mutationFn: async (action: {
      type: "play" | "pause" | "resume" | "stop" | "next" | "prev";
      playlistId?: string;
    }) => {
      if (action.type === "play") {
        const id = action.playlistId ?? selectedId;
        if (!id) throw new Error("Select a playlist");
        return api.playPlaylist(id);
      }
      if (action.type === "pause") return api.pausePlaylist();
      if (action.type === "resume") return api.resumePlaylist();
      if (action.type === "stop") return api.stopPlaylist();
      if (action.type === "next") return api.nextPlaylistItem();
      return api.prevPlaylistItem();
    },
    onError: (err) =>
      notifications.show({
        color: "red",
        message: err instanceof Error ? err.message : "Transport failed",
      }),
  });

  const updateItem = (index: number, patch: Partial<PlaylistItem>) => {
    if (!draft) return;
    const items = draft.items.map((item, i) => (i === index ? { ...item, ...patch } : item));
    setDraft({ ...draft, items });
  };

  const moveItem = (index: number, dir: -1 | 1) => {
    if (!draft) return;
    const next = index + dir;
    if (next < 0 || next >= draft.items.length) return;
    const items = [...draft.items];
    const tmp = items[index];
    items[index] = items[next];
    items[next] = tmp;
    setDraft({ ...draft, items });
  };

  const removeItem = (index: number) => {
    if (!draft) return;
    setDraft({ ...draft, items: draft.items.filter((_, i) => i !== index) });
  };

  const addItem = () => {
    if (!draft) return;
    const firstPreset = presets[0]?.id;
    if (!firstPreset) {
      notifications.show({
        color: "yellow",
        message: isUser ? "Save a scene first" : "Save a preset first",
      });
      return;
    }
    setDraft({
      ...draft,
      items: [
        ...draft.items,
        { id: `tmp-${Date.now()}`, presetId: firstPreset, durationSec: 300 },
      ],
    });
  };

  const playing = livePlayback?.status === "playing";
  const paused = livePlayback?.status === "paused";
  const activePresetLabel = livePlayback?.presetId
    ? presetName(livePlayback.presetId) ?? (isUser ? "—" : livePlayback.presetId)
    : "—";

  return (
    <>
      {!isUser && (
        <PageHeader
          title="Playlists"
          subtitle="Timed sequences of presets. Schedule can start a playlist or a single preset."
        />
      )}

      <SimpleGrid cols={{ base: 1, xs: 3 }} mb="lg" spacing="md">
        <Paper>
          <Text size="xs" c="dimmed" tt="uppercase" fw={600}>
            Now playing
          </Text>
          <Text fw={600} mt={4}>
            {livePlayback?.status === "idle"
              ? "Idle"
              : livePlayback?.playlistName ?? "—"}
          </Text>
          <Text size="sm" c="dimmed" mt={4}>
            {livePlayback?.status !== "idle" && livePlayback?.itemIndex != null
              ? `Item ${(livePlayback.itemIndex ?? 0) + 1} of ${livePlayback.itemCount ?? "—"} · ${activePresetLabel}`
              : "No playlist running"}
          </Text>
        </Paper>
        <Paper>
          <Text size="xs" c="dimmed" tt="uppercase" fw={600}>
            Remaining
          </Text>
          <Text fw={600} mt={4} style={{ fontVariantNumeric: "tabular-nums" }}>
            {formatRemaining(countdownMs)}
          </Text>
          <Text size="sm" c="dimmed" mt={4}>
            {playing ? "Playing" : paused ? "Paused" : "Stopped"}
          </Text>
        </Paper>
        <Paper>
          <Text size="xs" c="dimmed" tt="uppercase" fw={600} mb="sm">
            Transport
          </Text>
          <Group gap="xs">
            <ActionIcon
              variant="light"
              color="teal"
              onClick={() => transport.mutate({ type: "prev" })}
              disabled={livePlayback?.status === "idle"}
            >
              <IconPlayerSkipBack size={16} />
            </ActionIcon>
            {playing ? (
              <Button
                size="xs"
                leftSection={<IconPlayerPause size={14} />}
                onClick={() => transport.mutate({ type: "pause" })}
              >
                Pause
              </Button>
            ) : paused ? (
              <Button
                size="xs"
                leftSection={<IconPlayerPlay size={14} />}
                onClick={() => transport.mutate({ type: "resume" })}
              >
                Resume
              </Button>
            ) : (
              <Button
                size="xs"
                leftSection={<IconPlayerPlay size={14} />}
                disabled={!selectedId}
                loading={transport.isPending}
                onClick={() => transport.mutate({ type: "play" })}
              >
                Play
              </Button>
            )}
            <ActionIcon
              variant="light"
              color="teal"
              onClick={() => transport.mutate({ type: "next" })}
              disabled={livePlayback?.status === "idle"}
            >
              <IconPlayerSkipForward size={16} />
            </ActionIcon>
            <ActionIcon
              variant="light"
              color="red"
              onClick={() => transport.mutate({ type: "stop" })}
              disabled={livePlayback?.status === "idle"}
            >
              <IconPlayerStop size={16} />
            </ActionIcon>
          </Group>
        </Paper>
      </SimpleGrid>

      <Group mb="md" align="flex-end">
        <TextInput
          label="Playlist name"
          placeholder="Lobby rotation"
          value={name}
          onChange={(e) => setName(e.currentTarget.value)}
          style={{ flex: 1, maxWidth: 320 }}
        />
        <Button
          leftSection={<IconPlus size={16} />}
          disabled={!name.trim() || create.isPending}
          loading={create.isPending}
          onClick={() => create.mutate()}
        >
          Create
        </Button>
      </Group>

      <SimpleGrid cols={isUser ? 1 : { base: 1, md: 2 }} spacing="md">
        <Paper p={0}>
          <Table striped highlightOnHover>
            <Table.Thead>
              <Table.Tr>
                <Table.Th>Name</Table.Th>
                <Table.Th>Items</Table.Th>
                <Table.Th>Loop</Table.Th>
                <Table.Th />
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {playlists.map((p) => (
                <Table.Tr
                  key={p.id}
                  style={{
                    cursor: "pointer",
                    background:
                      selectedId === p.id
                        ? "rgba(20, 184, 166, 0.08)"
                        : undefined,
                  }}
                  onClick={() => setSelectedId(p.id)}
                >
                  <Table.Td>
                    {p.name}
                    {!isUser && <EndUserBadge createdBy={p.createdBy} />}
                  </Table.Td>
                  <Table.Td>{p.items.length}</Table.Td>
                  <Table.Td>{p.loop ? "Yes" : "No"}</Table.Td>
                  <Table.Td>
                    <Group gap="xs" justify="flex-end" onClick={(e) => e.stopPropagation()}>
                      <Button
                        size="xs"
                        leftSection={<IconPlayerPlay size={14} />}
                        onClick={() => {
                          setSelectedId(p.id);
                          transport.mutate({ type: "play", playlistId: p.id });
                        }}
                      >
                        Play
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
          {!playlists.length && (
            <Stack p="xl" align="center">
              <Text c="dimmed" size="sm">
                No playlists yet.
              </Text>
            </Stack>
          )}
        </Paper>

        <Paper>
          {draft ? (
            <Stack gap="md">
              <Group justify="space-between" align="flex-end">
                <Title order={4}>Edit playlist</Title>
                <Button
                  size="xs"
                  loading={save.isPending}
                  onClick={() => save.mutate()}
                >
                  Save
                </Button>
              </Group>
              <TextInput
                label="Name"
                value={draft.name}
                onChange={(e) => setDraft({ ...draft, name: e.currentTarget.value })}
              />
              <Switch
                label="Loop"
                checked={draft.loop}
                onChange={(e) => setDraft({ ...draft, loop: e.currentTarget.checked })}
              />

              <div>
                <Group justify="space-between" mb="xs">
                  <Text size="sm" fw={500}>
                    Items
                  </Text>
                  <Button
                    size="xs"
                    variant="light"
                    leftSection={<IconPlus size={14} />}
                    onClick={addItem}
                  >
                    Add item
                  </Button>
                </Group>
                <Stack gap="xs">
                  {draft.items.map((item, index) => {
                    const missing = !presetName(item.presetId);
                    const { hours, minutes } = secToHoursMins(item.durationSec);
                    const sceneOptions = missing
                      ? [
                          ...presetOptions,
                          { value: item.presetId, label: `${item.presetId} (missing)` },
                        ]
                      : presetOptions;
                    const sceneSelect = (
                      <Select
                        label={index === 0 ? (isUser ? "Scene" : "Preset") : undefined}
                        style={isUser ? { width: "100%" } : { flex: 1 }}
                        comboboxProps={isUser ? { position: "bottom-start" } : undefined}
                        styles={
                          isUser
                            ? { option: { whiteSpace: "normal", height: "auto" } }
                            : undefined
                        }
                        data={sceneOptions}
                        value={item.presetId}
                        onChange={(v) => v && updateItem(index, { presetId: v })}
                        error={missing ? (isUser ? "Scene missing" : "Preset missing") : undefined}
                      />
                    );
                    return (
                      <Paper
                        key={item.id}
                        p="sm"
                        radius="sm"
                        style={{
                          border: missing
                            ? "1px solid var(--mantine-color-yellow-7)"
                            : "1px solid var(--mantine-color-dark-4)",
                          background: "rgba(26, 27, 30, 0.6)",
                        }}
                      >
                        <Stack gap="xs">
                          {isUser && sceneSelect}
                          <Group align="flex-end" wrap="nowrap" gap="xs">
                            {!isUser && sceneSelect}
                            <NumberInput
                              label={index === 0 ? "Hours" : undefined}
                              value={hours}
                              min={0}
                              max={99}
                              w={78}
                              onChange={(v) => {
                                const h = typeof v === "number" ? v : 0;
                                updateItem(index, {
                                  durationSec: hoursMinsToSec(h, minutes),
                                });
                              }}
                            />
                            <NumberInput
                              label={index === 0 ? "Mins" : undefined}
                              value={minutes}
                              min={0}
                              max={59}
                              w={78}
                              onChange={(v) => {
                                const m = typeof v === "number" ? v : 0;
                                updateItem(index, {
                                  durationSec: hoursMinsToSec(hours, m),
                                });
                              }}
                            />
                            <ActionIcon
                              variant="subtle"
                              onClick={() => moveItem(index, -1)}
                              disabled={index === 0}
                            >
                              <IconArrowUp size={16} />
                            </ActionIcon>
                            <ActionIcon
                              variant="subtle"
                              onClick={() => moveItem(index, 1)}
                              disabled={index === draft.items.length - 1}
                            >
                              <IconArrowDown size={16} />
                            </ActionIcon>
                            <ActionIcon
                              variant="subtle"
                              color="red"
                              onClick={() => removeItem(index)}
                            >
                              <IconTrash size={16} />
                            </ActionIcon>
                          </Group>
                        </Stack>
                      </Paper>
                    );
                  })}
                  {!draft.items.length && (
                    <Text c="dimmed" size="sm">
                      Add {isUser ? "scenes" : "presets"} to build the sequence.
                    </Text>
                  )}
                </Stack>
              </div>
            </Stack>
          ) : (
            <Text c="dimmed" size="sm">
              Select or create a playlist to edit.
            </Text>
          )}
        </Paper>
      </SimpleGrid>
    </>
  );
}
