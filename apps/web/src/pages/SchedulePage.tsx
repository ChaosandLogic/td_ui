import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Fragment, useMemo, useState } from "react";
import {
  Button,
  Chip,
  Group,
  NumberInput,
  Paper,
  Select,
  SimpleGrid,
  Stack,
  Table,
  Text,
  TextInput,
  Title,
} from "@mantine/core";
import { TimeInput } from "@mantine/dates";
import { notifications } from "@mantine/notifications";
import { api } from "../api";
import { PageHeader } from "../components/PageHeader";
import { useLive } from "../store/LiveStore";

const DAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function SchedulePage() {
  const qc = useQueryClient();
  const { schedule: liveSchedule } = useLive();
  const { data } = useQuery({ queryKey: ["schedules"], queryFn: api.schedules });
  const { data: presetsData } = useQuery({ queryKey: ["presets"], queryFn: api.presets });

  const [name, setName] = useState("");
  const [presetId, setPresetId] = useState<string | null>(null);
  const [days, setDays] = useState<number[]>([1, 2, 3, 4, 5]);
  const [startTime, setStartTime] = useState("09:00");
  const [endTime, setEndTime] = useState("17:00");
  const [priority, setPriority] = useState<number | string>(0);
  const [timezone, setTimezone] = useState(
    Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
  );

  const state = liveSchedule ?? data?.state;
  const rules = data?.rules ?? [];
  const presets = presetsData?.presets ?? [];

  const create = useMutation({
    mutationFn: () =>
      api.createSchedule({
        name,
        presetId: presetId!,
        days,
        startTime,
        endTime,
        priority: Number(priority) || 0,
        timezone,
      }),
    onSuccess: () => {
      setName("");
      void qc.invalidateQueries({ queryKey: ["schedules"] });
      notifications.show({ color: "teal", message: "Schedule rule created" });
    },
  });

  const remove = useMutation({
    mutationFn: (id: string) => api.deleteSchedule(id),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["schedules"] });
      notifications.show({ color: "red", message: "Rule deleted" });
    },
  });

  const setFallback = useMutation({
    mutationFn: (id: string | null) => api.setFallback(id),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["schedules"] }),
  });

  const clearOverride = useMutation({
    mutationFn: () => api.clearOverride(),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["schedules"] }),
  });

  const activeRule = rules.find((r) => r.id === state?.activeRuleId);
  const nextRule = rules.find((r) => r.id === state?.nextRuleId);
  const activePreset = presets.find((p) => p.id === state?.activePresetId);

  const timeline = useMemo(() => ({ hours: [0, 6, 12, 18] }), []);

  const toggleDay = (d: number) => {
    setDays((prev) => (prev.includes(d) ? prev.filter((x) => x !== d) : [...prev, d].sort()));
  };

  return (
    <>
      <PageHeader
        title="Schedule"
        subtitle="Time-based preset recalls for permanent installs."
      />

      <SimpleGrid cols={{ base: 1, sm: 3 }} mb="lg" spacing="md">
        <Paper>
          <Text size="xs" c="dimmed" tt="uppercase" fw={600}>
            Now playing
          </Text>
          <Text fw={600} mt={4}>
            {activeRule?.name ?? activePreset?.name ?? "Fallback / idle"}
          </Text>
        </Paper>
        <Paper>
          <Text size="xs" c="dimmed" tt="uppercase" fw={600}>
            Next up
          </Text>
          <Text fw={600} mt={4} size="sm">
            {nextRule
              ? `${nextRule.name} @ ${state?.nextAt ? new Date(state.nextAt).toLocaleString() : "—"}`
              : "—"}
          </Text>
        </Paper>
        <Paper>
          <Text size="xs" c="dimmed" tt="uppercase" fw={600}>
            Override
          </Text>
          <Text fw={600} mt={4} size="sm">
            {state?.overrideUntil
              ? `Until ${new Date(state.overrideUntil).toLocaleTimeString()}`
              : "Off"}
          </Text>
          {state?.overrideUntil && (
            <Button size="xs" mt="sm" variant="light" onClick={() => clearOverride.mutate()}>
              Clear override
            </Button>
          )}
        </Paper>
      </SimpleGrid>

      <Paper mb="lg">
        <Title order={4} mb="sm">
          Weekly overview
        </Title>
        <div className="week-grid">
          <div />
          {DAY_LABELS.map((d) => (
            <div key={d} className="head">
              {d}
            </div>
          ))}
          {timeline.hours.map((h) => (
            <Fragment key={`row-${h}`}>
              <div className="time">{String(h).padStart(2, "0")}:00</div>
              {DAY_LABELS.map((_, day) => {
                const dayRules = rules.filter((r) => r.enabled && r.days.includes(day));
                return (
                  <div key={`${day}-${h}`} className="cell">
                    {dayRules.map((r) => {
                      const [sh] = r.startTime.split(":").map(Number);
                      const [eh] = r.endTime.split(":").map(Number);
                      const blockStart = h;
                      const blockEnd = h + 6;
                      if (eh <= blockStart || sh >= blockEnd) return null;
                      const top = ((Math.max(sh, blockStart) - blockStart) / 6) * 100;
                      const bottom = ((blockEnd - Math.min(eh, blockEnd)) / 6) * 100;
                      return (
                        <div
                          key={r.id}
                          className="block"
                          style={{ top: `${top}%`, bottom: `${bottom}%` }}
                          title={r.name}
                        >
                          {r.name}
                        </div>
                      );
                    })}
                  </div>
                );
              })}
            </Fragment>
          ))}
        </div>
      </Paper>

      <SimpleGrid cols={{ base: 1, md: 2 }} spacing="md">
        <Paper>
          <Title order={4} mb="md">
            Add rule
          </Title>
          <Stack gap="sm">
            <TextInput label="Name" value={name} onChange={(e) => setName(e.currentTarget.value)} />
            <Select
              label="Preset"
              placeholder="Select…"
              data={presets.map((p) => ({ value: p.id, label: p.name }))}
              value={presetId}
              onChange={setPresetId}
            />
            <Group grow>
              <TimeInput
                label="Start"
                value={startTime}
                onChange={(e) => setStartTime(e.currentTarget.value)}
              />
              <TimeInput
                label="End"
                value={endTime}
                onChange={(e) => setEndTime(e.currentTarget.value)}
              />
            </Group>
            <Group grow>
              <NumberInput
                label="Priority"
                value={priority}
                onChange={setPriority}
              />
              <TextInput
                label="Timezone"
                value={timezone}
                onChange={(e) => setTimezone(e.currentTarget.value)}
              />
            </Group>
            <div>
              <Text size="sm" fw={500} mb={6}>
                Days
              </Text>
              <Group gap="xs">
                {DAY_LABELS.map((label, i) => (
                  <Chip
                    key={label}
                    checked={days.includes(i)}
                    onChange={() => toggleDay(i)}
                    color="teal"
                    variant="light"
                    size="xs"
                  >
                    {label}
                  </Chip>
                ))}
              </Group>
            </div>
            <Button
              disabled={!name || !presetId || !days.length || create.isPending}
              loading={create.isPending}
              onClick={() => create.mutate()}
            >
              Create rule
            </Button>
          </Stack>
        </Paper>

        <Paper>
          <Title order={4} mb="md">
            Rules
          </Title>
          <Select
            label="Fallback preset"
            mb="md"
            clearable
            placeholder="None"
            data={presets.map((p) => ({ value: p.id, label: p.name }))}
            value={state?.fallbackPresetId ?? null}
            onChange={(v) => setFallback.mutate(v)}
          />
          <Table striped>
            <Table.Thead>
              <Table.Tr>
                <Table.Th>Name</Table.Th>
                <Table.Th>When</Table.Th>
                <Table.Th>Pri</Table.Th>
                <Table.Th />
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {rules.map((r) => (
                <Table.Tr key={r.id}>
                  <Table.Td>{r.name}</Table.Td>
                  <Table.Td>
                    <Text size="sm">
                      {r.days.map((d) => DAY_LABELS[d]).join(" ")} {r.startTime}–{r.endTime}
                    </Text>
                  </Table.Td>
                  <Table.Td>{r.priority}</Table.Td>
                  <Table.Td>
                    <Button
                      size="xs"
                      color="red"
                      variant="light"
                      onClick={() => remove.mutate(r.id)}
                    >
                      Delete
                    </Button>
                  </Table.Td>
                </Table.Tr>
              ))}
            </Table.Tbody>
          </Table>
          {!rules.length && (
            <Text c="dimmed" size="sm" mt="md">
              No schedule rules yet.
            </Text>
          )}
        </Paper>
      </SimpleGrid>
    </>
  );
}
