import { Badge, Group, Paper, Stack, Table, Text } from "@mantine/core";
import type { PluginTable } from "@handoff/shared";
import { ParamControl } from "../components/ParamControl";
import { PageHeader } from "../components/PageHeader";
import { useLive } from "../store/LiveStore";

export function ConfigPage() {
  const { plugins, setParam, pulse } = useLive();
  const configPlugins = plugins
    .filter(
      (p) =>
        p.params.some((x) => x.page === "Config") ||
        (p.tables?.length ?? 0) > 0,
    )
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
              {(plugin.tables ?? []).map((table) => (
                <PluginTableView key={table.id} table={table} />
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

function formatCell(column: string, value: string) {
  const key = column.toLowerCase();
  if (key === "active") {
    return value === "1" || value.toLowerCase() === "true" ? "Yes" : "No";
  }
  return value || "—";
}

function PluginTableView({ table }: { table: PluginTable }) {
  return (
    <Stack gap={6} mt="xs">
      <Text size="sm" fw={500}>
        {table.label}
      </Text>
      {table.rows.length === 0 ? (
        <Text c="dimmed" size="sm">
          No routes yet. Use Discover Devices on the DDP output.
        </Text>
      ) : (
        <Table striped highlightOnHover withTableBorder withColumnBorders>
          <Table.Thead>
            <Table.Tr>
              {table.columns.map((col) => (
                <Table.Th key={col}>{col}</Table.Th>
              ))}
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {table.rows.map((row, i) => (
              <Table.Tr key={i}>
                {table.columns.map((col, j) => (
                  <Table.Td key={col}>
                    {formatCell(col, row[j] ?? "")}
                  </Table.Td>
                ))}
              </Table.Tr>
            ))}
          </Table.Tbody>
        </Table>
      )}
    </Stack>
  );
}
