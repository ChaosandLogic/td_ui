import { useState } from "react";
import {
  Chip,
  Divider,
  Group,
  Paper,
  SegmentedControl,
  SimpleGrid,
  Stack,
  Text,
  Title,
} from "@mantine/core";
import { Preview, type PreviewStream } from "../components/Preview";
import { ParamControl } from "../components/ParamControl";
import { PageHeader } from "../components/PageHeader";
import { useLive } from "../store/LiveStore";

export function LivePage() {
  const { plugins, activeSource, setActiveSource, setParam, pulse } = useLive();
  const [previewStream, setPreviewStream] = useState<PreviewStream>("animation");
  const sources = plugins.filter((p) => p.type === "source");
  // Sources: only the active source's Look. Effects/system: always show Look.
  // UI selects by plugin id; server sends Switch index over OSC (/ho/active/index).
  const lookPlugins = plugins.filter((p) => {
    if (!p.params.some((x) => x.page === "Look")) return false;
    if (p.type === "source") {
      return activeSource != null && p.id === activeSource;
    }
    return true;
  });
  const selectableSources = sources.filter((s) => s.switchIndex != null);

  return (
    <>
      <PageHeader
        title="Live"
        subtitle="Tune looks and preview the active source in real time."
      />

      <SimpleGrid cols={{ base: 1, md: 2 }} spacing="md">
        <Paper>
          <Group justify="space-between" mb="sm">
            <Title order={4}>Preview</Title>
            <SegmentedControl
              size="xs"
              value={previewStream}
              onChange={(v) => setPreviewStream(v as PreviewStream)}
              data={[
                { label: "Animation", value: "animation" },
                { label: "Visualisation", value: "visualisation" },
              ]}
            />
          </Group>
          <Preview
            key={previewStream}
            stream={previewStream}
            label={previewStream}
          />
        </Paper>

        <Paper>
          <Stack gap="md">
            <div>
              <Title order={4} mb="sm">
                Source
              </Title>
              {selectableSources.length === 0 ? (
                <Text c="dimmed" size="sm">
                  {sources.length === 0
                    ? "No sources discovered."
                    : "No sources wired into switch1 yet."}
                </Text>
              ) : (
                <Group gap="xs">
                  {selectableSources.map((s) => (
                    <Chip
                      key={s.id}
                      checked={activeSource === s.id}
                      onChange={() => setActiveSource(s.id)}
                      color="teal"
                      variant="light"
                    >
                      {s.name}
                    </Chip>
                  ))}
                </Group>
              )}
            </div>

            <Divider />

            <div>
              <Title order={4} mb="sm">
                Look
              </Title>
              <Stack gap="lg">
                {lookPlugins.map((plugin) => {
                  const lookParams = plugin.params.filter((p) => p.page === "Look");
                  if (!lookParams.length) return null;
                  return (
                    <Stack key={plugin.id} gap="sm">
                      <Text fw={600} size="sm">
                        {plugin.name}
                      </Text>
                      {lookParams.map((p) => (
                        <ParamControl
                          key={`${plugin.id}:${p.name}`}
                          param={p}
                          onChange={(v) => setParam(plugin.id, p.name, v)}
                          onPulse={() => pulse(plugin.id, p.name)}
                        />
                      ))}
                    </Stack>
                  );
                })}
                {!lookPlugins.some((p) => p.params.some((x) => x.page === "Look")) && (
                  <Text c="dimmed" size="sm">
                    No Look parameters yet.
                  </Text>
                )}
              </Stack>
            </div>
          </Stack>
        </Paper>
      </SimpleGrid>
    </>
  );
}
