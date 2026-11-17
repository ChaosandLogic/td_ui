import type { ReactNode } from "react";
import { Paper, SimpleGrid, Stack, Table, Text, ThemeIcon, Title } from "@mantine/core";
import {
  IconBroadcast,
  IconCpu,
  IconPlugConnected,
  IconDeviceDesktop,
  IconPlayerPlay,
  IconCalendarEvent,
  IconPlaylist,
} from "@tabler/icons-react";
import { PageHeader } from "../components/PageHeader";
import { useLive } from "../store/LiveStore";

function MetricCard({
  label,
  value,
  icon,
  color,
}: {
  label: string;
  value: string | number;
  icon: ReactNode;
  color: string;
}) {
  return (
    <Paper>
      <Stack gap={6}>
        <ThemeIcon variant="light" color={color} size="md" radius="md">
          {icon}
        </ThemeIcon>
        <Text size="xs" c="dimmed" tt="uppercase" fw={600}>
          {label}
        </Text>
        <Text fw={600} size="lg" style={{ fontFamily: "var(--mantine-font-family-headings)" }}>
          {value}
        </Text>
      </Stack>
    </Paper>
  );
}

export function StatusPage() {
  const { plugins, health, schedule, playlist, connected, activeSource } = useLive();
  const statusPlugins = plugins.filter((p) =>
    p.params.some((x) => x.page === "Status"),
  );
  const playlistLabel =
    playlist?.status === "idle"
      ? "Idle"
      : playlist?.playlistName
        ? `${playlist.playlistName} (${playlist.status})`
        : playlist?.status ?? "—";

  return (
    <>
      <PageHeader
        title="Status"
        subtitle="System health and Status-page metrics from TouchDesigner."
      />

      <SimpleGrid cols={{ base: 2, sm: 3, lg: 6 }} mb="lg" spacing="md">
        <MetricCard
          label="Web socket"
          value={connected ? "Up" : "Down"}
          color={connected ? "teal" : "red"}
          icon={<IconBroadcast size={16} />}
        />
        <MetricCard
          label="TouchDesigner"
          value={health.tdConnected ? "Linked" : "Offline"}
          color={health.tdConnected ? "teal" : "yellow"}
          icon={<IconDeviceDesktop size={16} />}
        />
        <MetricCard
          label="OSC"
          value={health.oscReady ? "Ready" : "Down"}
          color={health.oscReady ? "teal" : "red"}
          icon={<IconPlugConnected size={16} />}
        />
        <MetricCard
          label="Animation FPS"
          value={health.animationFps ?? health.previewFps ?? "—"}
          color="cyan"
          icon={<IconCpu size={16} />}
        />
        <MetricCard
          label="Visualisation FPS"
          value={health.visualisationFps ?? "—"}
          color="cyan"
          icon={<IconCpu size={16} />}
        />
        <MetricCard
          label="Active source"
          value={activeSource ?? "—"}
          color="gray"
          icon={<IconPlayerPlay size={16} />}
        />
        <MetricCard
          label="Schedule preset"
          value={schedule?.activePresetId ?? "—"}
          color="gray"
          icon={<IconCalendarEvent size={16} />}
        />
        <MetricCard
          label="Playlist"
          value={playlistLabel}
          color="gray"
          icon={<IconPlaylist size={16} />}
        />
      </SimpleGrid>

      <Stack gap="md">
        {statusPlugins.map((plugin) => (
          <Paper key={plugin.id} p={0}>
            <Title order={4} p="md" pb="xs">
              {plugin.name}
            </Title>
            <Table striped>
              <Table.Thead>
                <Table.Tr>
                  <Table.Th>Metric</Table.Th>
                  <Table.Th>Value</Table.Th>
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {plugin.params
                  .filter((p) => p.page === "Status")
                  .map((p) => (
                    <Table.Tr key={p.name}>
                      <Table.Td>{p.label}</Table.Td>
                      <Table.Td>
                        {Array.isArray(p.value)
                          ? p.value.join(", ")
                          : String(p.value ?? "—")}
                      </Table.Td>
                    </Table.Tr>
                  ))}
              </Table.Tbody>
            </Table>
          </Paper>
        ))}
        {!statusPlugins.length && (
          <Text c="dimmed" size="sm">
            No Status metrics yet. Connect TouchDesigner to stream health.
          </Text>
        )}
      </Stack>
    </>
  );
}
