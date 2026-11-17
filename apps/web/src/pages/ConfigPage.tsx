import { Badge, Group, Paper, Stack, Text } from "@mantine/core";
import { ParamControl } from "../components/ParamControl";
import { PageHeader } from "../components/PageHeader";
import { useLive } from "../store/LiveStore";

export function ConfigPage() {
  const { plugins, setParam, pulse } = useLive();
  const configPlugins = plugins
    .filter((p) => p.params.some((x) => x.page === "Config"))
    .slice()
    .sort((a, b) => {
      const rank = (t: string) => (t === "output" ? 0 : t === "system" ? 1 : 2);
      const d = rank(a.type) - rank(b.type);
      return d !== 0 ? d : a.name.localeCompare(b.name);
    });

  return (
    <>
      <PageHeader
        title="Config"
        subtitle="Installation settings from Config parameter pages — including DDP / LED output. Changes persist and re-apply when TouchDesigner reconnects."
      />

      <Stack gap="md">
        {configPlugins.map((plugin) => (
          <Paper key={plugin.id}>
            <Stack gap="sm">
              <GroupTitle name={plugin.name} type={plugin.type} />
              {plugin.params
                .filter((p) => p.page === "Config")
                .map((p) => (
                  <ParamControl
                    key={p.name}
                    param={p}
                    onChange={(v) => setParam(plugin.id, p.name, v)}
                    onPulse={() => pulse(plugin.id, p.name)}
                  />
                ))}
            </Stack>
          </Paper>
        ))}
        {!configPlugins.length && (
          <Text c="dimmed" size="sm">
            No Config parameters discovered. Output COMPs need a Config page
            (e.g. pixelControl DDP Enable / Brightness / Gamma).
          </Text>
        )}
      </Stack>
    </>
  );
}

function GroupTitle({ name, type }: { name: string; type: string }) {
  const color =
    type === "output" ? "teal" : type === "system" ? "cyan" : "gray";
  return (
    <Group gap="sm" mb={4} justify="space-between">
      <Text fw={600}>{name}</Text>
      <Badge size="xs" variant="light" color={color} w="fit-content">
        {type}
      </Badge>
    </Group>
  );
}
