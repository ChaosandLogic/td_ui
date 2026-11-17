import { Badge, Paper, Stack, Text } from "@mantine/core";
import { ParamControl } from "../components/ParamControl";
import { PageHeader } from "../components/PageHeader";
import { useLive } from "../store/LiveStore";

export function ConfigPage() {
  const { plugins, setParam, pulse } = useLive();
  const configPlugins = plugins.filter((p) =>
    p.params.some((x) => x.page === "Config"),
  );

  return (
    <>
      <PageHeader
        title="Config"
        subtitle="Installation settings from Config parameter pages. Changes persist and re-apply when TouchDesigner reconnects."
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
            No Config parameters discovered.
          </Text>
        )}
      </Stack>
    </>
  );
}

function GroupTitle({ name, type }: { name: string; type: string }) {
  return (
    <Stack gap={4} mb={4}>
      <Text fw={600}>{name}</Text>
      <Badge size="xs" variant="light" color="gray" w="fit-content">
        {type}
      </Badge>
    </Stack>
  );
}
