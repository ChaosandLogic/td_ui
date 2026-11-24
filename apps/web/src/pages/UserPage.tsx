import { useState } from "react";
import { Link } from "react-router-dom";
import {
  ActionIcon,
  Box,
  Button,
  Group,
  Paper,
  SimpleGrid,
  Stack,
  Tabs,
  Text,
  Title,
  Tooltip,
} from "@mantine/core";
import {
  IconAdjustments,
  IconCalendarTime,
  IconPlaylist,
  IconSettings,
} from "@tabler/icons-react";
import { Preview } from "../components/Preview";
import { ParamControl } from "../components/ParamControl";
import { UserColourPanel, userColourParams } from "../components/UserColourPanel";
import { UserScenesPanel } from "../components/UserScenesPanel";
import { useLive } from "../store/LiveStore";
import { PlaylistsPage } from "./PlaylistsPage";
import { SchedulePage } from "./SchedulePage";

/**
 * Simplified screen for end users. The server only lets end users change
 * User-page params, switch sources, use public scenes and palettes, and manage
 * end-user scenes, playlists and schedules; this page applies the same filters
 * so admins see exactly what end users see.
 */
export function UserPage() {
  const { plugins, activeSource, setActiveSource, setParam, pulse, connected } = useLive();
  const [tab, setTab] = useState("live");

  const sources = plugins.filter((p) => p.type === "source" && p.switchIndex != null);
  const controlPlugins = plugins
    .filter((p) => p.type !== "colour" && p.type !== "output")
    .filter((p) => p.type !== "source" || p.id === activeSource)
    .map((p) => ({
      plugin: p,
      params: p.params.filter(
        (x) => x.page === "User" && !userColourParams(p).includes(x),
      ),
    }))
    .filter((x) => x.params.length > 0);
  const colourPlugins = plugins.filter((p) => p.type !== "source" || p.id === activeSource);

  return (
    <div className="user-shell">
      <Group className="user-shell-header" justify="space-between" wrap="nowrap">
        <Title order={2} fw={700} style={{ letterSpacing: "-0.03em" }}>
          Touch{" "}
          <Text span c="teal" inherit>
            Manager
          </Text>
        </Title>
        <Group gap="xs" wrap="nowrap">
          {!connected && (
            <Text size="xs" c="red">
              Offline
            </Text>
          )}
          <Tooltip label="Admin">
            <ActionIcon
              component={Link}
              to="/admin"
              variant="subtle"
              color="gray"
              aria-label="Admin"
            >
              <IconSettings size={18} stroke={1.5} />
            </ActionIcon>
          </Tooltip>
        </Group>
      </Group>

      <div className="user-shell-body">
        <div className="user-shell-preview">
          <Paper p={0} style={{ overflow: "hidden", width: "100%", height: "100%" }}>
            <Preview stream="visualisation" label="visualisation" />
          </Paper>
        </div>

        <div className="user-shell-editor">
          <Tabs value={tab} onChange={(v) => v && setTab(v)} keepMounted={false}>
            <Tabs.List grow mb="md">
              <Tabs.Tab value="live" leftSection={<IconAdjustments size={16} />}>
                Live
              </Tabs.Tab>
              <Tabs.Tab value="playlists" leftSection={<IconPlaylist size={16} />}>
                Playlists
              </Tabs.Tab>
              <Tabs.Tab value="schedule" leftSection={<IconCalendarTime size={16} />}>
                Schedule
              </Tabs.Tab>
            </Tabs.List>

            <Tabs.Panel value="playlists">
              <PlaylistsPage variant="user" />
            </Tabs.Panel>
            <Tabs.Panel value="schedule">
              <SchedulePage variant="user" />
            </Tabs.Panel>

            <Tabs.Panel value="live">
              <Stack gap="md">
                <Paper>
                  <UserScenesPanel />
                </Paper>

                {sources.length > 1 && (
                  <Paper>
                    <Title order={4} mb="sm">
                      Source
                    </Title>
                    <SimpleGrid cols={{ base: 2, xs: 3 }} spacing="sm">
                      {sources.map((s) => (
                        <Button
                          key={s.id}
                          size="md"
                          variant={activeSource === s.id ? "filled" : "default"}
                          color="teal"
                          onClick={() => setActiveSource(s.id)}
                        >
                          {s.name.replace(/_/g, " ")}
                        </Button>
                      ))}
                    </SimpleGrid>
                  </Paper>
                )}

                <Paper>
                  <UserColourPanel plugins={colourPlugins} />
                </Paper>

                {controlPlugins.length > 0 && (
                  <Paper>
                    <Stack gap="lg">
                      {controlPlugins.map(({ plugin, params }) => (
                        <Box key={plugin.id}>
                          <Title order={4} mb="sm">
                            {plugin.name.replace(/_/g, " ")}
                          </Title>
                          <Stack gap="md">
                            {params.map((p) => (
                              <ParamControl
                                key={`${plugin.id}:${p.name}`}
                                param={p}
                                userRange
                                onChange={(v) => setParam(plugin.id, p.name, v)}
                                onPulse={() => pulse(plugin.id, p.name)}
                              />
                            ))}
                          </Stack>
                        </Box>
                      ))}
                    </Stack>
                  </Paper>
                )}
              </Stack>
            </Tabs.Panel>
          </Tabs>
        </div>
      </div>
    </div>
  );
}
