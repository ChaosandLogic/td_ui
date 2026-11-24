import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import {
  Button,
  Chip,
  Group,
  NumberInput,
  Paper,
  SegmentedControl,
  Select,
  SimpleGrid,
  Stack,
  Table,
  Text,
  TextInput,
  Title,
} from "@mantine/core";
import { DatePickerInput, TimePicker } from "@mantine/dates";
import { notifications } from "@mantine/notifications";
import { IconClock } from "@tabler/icons-react";
import dayjs from "dayjs";
import type { ScheduleRepeat } from "@handoff/shared";
import { api } from "../api";
import { EndUserBadge } from "../components/EndUserBadge";
import { PageHeader } from "../components/PageHeader";
import { useLive } from "../store/LiveStore";

const DAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function toDateString(value: Date | string | null): string | null {
  if (!value) return null;
  if (typeof value === "string") {
    const m = /^(\d{4}-\d{2}-\d{2})/.exec(value);
    return m ? m[1] : dayjs(value).isValid() ? dayjs(value).format("YYYY-MM-DD") : null;
  }
  return dayjs(value).isValid() ? dayjs(value).format("YYYY-MM-DD") : null;
}

function hmToMinutes(hm: string): number {
  const [h, m] = hm.split(":").map(Number);
  return h * 60 + m;
}

function isHm(value: string): boolean {
  return /^\d{2}:\d{2}$/.test(value);
}

function ScheduleTimePicker({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <TimePicker
      label={label}
      value={value}
      onChange={onChange}
      withDropdown
      format="24h"
      minutesStep={5}
      hoursInputLabel={`${label} hour`}
      minutesInputLabel={`${label} minute`}
      rightSection={<IconClock size={16} stroke={1.5} />}
      rightSectionPointerEvents="none"
      popoverProps={{ withinPortal: true, position: "bottom-start" }}
    />
  );
}

function addDays(dateStr: string, days: number): string {
  return dayjs(dateStr).add(days, "day").format("YYYY-MM-DD");
}

/** Current calendar date + HH:MM in an IANA timezone. */
function nowInZone(timeZone: string): { date: string; hm: string } {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date());
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((p) => p.type === type)?.value ?? "00";
  return {
    date: `${get("year")}-${get("month")}-${get("day")}`,
    hm: `${get("hour")}:${get("minute")}`,
  };
}

/**
 * True once a one-off window has ended (mirrors server overnight rules:
 * equal start/end → next midnight; end ≤ start → ends next day).
 */
function isOncePast(rule: {
  date?: string | null;
  startTime: string;
  endTime: string;
  timezone: string;
}): boolean {
  if (!rule.date) return true;
  const zone = rule.timezone || "UTC";
  const now = nowInZone(zone);
  const startM = hmToMinutes(rule.startTime);
  const endM = hmToMinutes(rule.endTime);

  let endDate = rule.date;
  let endHm = rule.endTime;
  if (startM === endM) {
    endDate = addDays(rule.date, 1);
    endHm = "00:00";
  } else if (endM <= startM) {
    endDate = addDays(rule.date, 1);
  }

  if (now.date !== endDate) return now.date > endDate;
  return now.hm >= endHm;
}

export function SchedulePage({ variant = "admin" }: { variant?: "admin" | "user" }) {
  const isUser = variant === "user";
  const qc = useQueryClient();
  const { schedule: liveSchedule } = useLive();
  const { data } = useQuery({ queryKey: ["schedules"], queryFn: api.schedules });
  const { data: playlistsData } = useQuery({
    queryKey: ["playlists"],
    queryFn: api.playlists,
  });

  const [name, setName] = useState("");
  const [playlistId, setPlaylistId] = useState<string | null>(null);
  const [repeat, setRepeat] = useState<ScheduleRepeat>("once");
  const [date, setDate] = useState<Date | null>(new Date());
  const [days, setDays] = useState<number[]>([1, 2, 3, 4, 5]);
  const [startTime, setStartTime] = useState("09:00");
  const [endTime, setEndTime] = useState("17:00");
  const [priority, setPriority] = useState<number | string>(0);
  const [timezone, setTimezone] = useState(
    Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
  );

  const state = liveSchedule ?? data?.state;
  const rules = useMemo(
    () => (data?.rules ?? []).filter((r) => !isUser || r.createdBy === "user"),
    [data, isUser],
  );
  const playlists = playlistsData?.playlists ?? [];
  const targetPlaylists = playlists.filter((p) => !isUser || p.createdBy === "user");

  const baselinePlaylist = playlists.find((p) => p.id === state?.baselinePlaylistId);
  const onBaseline =
    !state?.activeRuleId &&
    !!state?.baselinePlaylistId &&
    state.activePlaylistId === state.baselinePlaylistId;

  const recurring = useMemo(
    () => rules.filter((r) => r.repeat === "daily" || r.repeat === "weekly"),
    [rules],
  );
  // Recompute when live schedule ticks so finished windows drop out (and get archived).
  const scheduleTick = state?.nextAt ?? state?.activeRuleId ?? null;
  const upcomingOnce = useMemo(
    () =>
      [...rules]
        .filter((r) => r.repeat === "once" && r.enabled && !isOncePast(r))
        .sort((a, b) =>
          (a.date ?? "") === (b.date ?? "")
            ? a.startTime.localeCompare(b.startTime)
            : (a.date ?? "").localeCompare(b.date ?? ""),
        ),
    [rules, scheduleTick],
  );

  const create = useMutation({
    mutationFn: () => {
      if (!playlistId) throw new Error("Playlist is required");
      const createdBy = isUser ? ("user" as const) : undefined;
      if (repeat === "once") {
        const dateStr = toDateString(date);
        if (!dateStr) throw new Error("Date is required");
        return api.createSchedule({
          createdBy,
          name,
          targetType: "playlist",
          playlistId,
          presetId: null,
          repeat: "once",
          date: dateStr,
          days: [],
          startTime,
          endTime,
          priority: Number(priority) || 0,
          timezone,
        });
      }
      if (repeat === "weekly") {
        if (!days.length) throw new Error("Pick at least one day");
        return api.createSchedule({
          createdBy,
          name,
          targetType: "playlist",
          playlistId,
          presetId: null,
          repeat: "weekly",
          date: null,
          days,
          startTime,
          endTime,
          priority: Number(priority) || 0,
          timezone,
        });
      }
      return api.createSchedule({
        createdBy,
        name,
        targetType: "playlist",
        playlistId,
        presetId: null,
        repeat: "daily",
        date: null,
        days: [],
        startTime,
        endTime,
        priority: Number(priority) || 0,
        timezone,
      });
    },
    onSuccess: () => {
      setName("");
      setPlaylistId(null);
      void qc.invalidateQueries({ queryKey: ["schedules"] });
      notifications.show({ color: "teal", message: "Playlist override scheduled" });
    },
    onError: (err) =>
      notifications.show({
        color: "red",
        message: err instanceof Error ? err.message : "Create failed",
      }),
  });

  const remove = useMutation({
    mutationFn: (id: string) => api.deleteSchedule(id),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["schedules"] });
      notifications.show({ color: "red", message: "Override deleted" });
    },
  });

  const setBaseline = useMutation({
    mutationFn: (id: string | null) => api.setBaselinePlaylist(id),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["schedules"] });
      void qc.invalidateQueries({ queryKey: ["playlists"] });
      notifications.show({ color: "teal", message: "Main playlist updated" });
    },
    onError: (err) =>
      notifications.show({
        color: "red",
        message: err instanceof Error ? err.message : "Could not set main playlist",
      }),
  });

  const clearOverride = useMutation({
    mutationFn: () => api.clearOverride(),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["schedules"] }),
  });

  const activeRule = rules.find((r) => r.id === state?.activeRuleId);
  const nextRule = rules.find((r) => r.id === state?.nextRuleId);
  const activePlaylist = playlists.find((p) => p.id === state?.activePlaylistId);

  const targetLabel = (rule: (typeof rules)[number]) => {
    const pl = playlists.find((p) => p.id === rule.playlistId);
    if (rule.targetType === "playlist" || rule.playlistId) {
      return pl?.name ?? rule.playlistId ?? "—";
    }
    return `Preset · ${rule.presetId ?? "—"}`;
  };

  const formatWhen = (rule: (typeof rules)[number]) => {
    const window = `${rule.startTime}–${rule.endTime}`;
    if (rule.repeat === "daily") return `Daily · ${window}`;
    if (rule.repeat === "weekly") {
      const dayStr = rule.days.map((d) => DAY_LABELS[d]).join(" ");
      return `Weekly · ${dayStr} · ${window}`;
    }
    const label = rule.date ? dayjs(rule.date).format("ddd D MMM YYYY") : "—";
    return `Once · ${label} · ${window}`;
  };

  const nowPlayingTitle = (() => {
    if (state?.overrideUntil) return "Manual override";
    if (activeRule) return activeRule.name;
    if (state?.activeRuleId) return "Scheduled override";
    if (onBaseline) return baselinePlaylist?.name ?? "Main playlist";
    return activePlaylist?.name ?? "Idle";
  })();

  const nowPlayingDetail = (() => {
    if (state?.activeRuleId) {
      return `Scheduled playlist · ${activePlaylist?.name ?? "—"}`;
    }
    if (onBaseline) return "Main playlist (continuous)";
    if (activePlaylist) return `Playlist · ${activePlaylist.name}`;
    return isUser ? "Nothing scheduled" : "Set a main playlist to run continuously";
  })();

  const canCreate =
    !!name &&
    !!playlistId &&
    isHm(startTime) &&
    isHm(endTime) &&
    !create.isPending &&
    (repeat === "once"
      ? !!toDateString(date)
      : repeat === "weekly"
        ? days.length > 0
        : true);

  const toggleDay = (d: number) => {
    setDays((prev) =>
      prev.includes(d) ? prev.filter((x) => x !== d) : [...prev, d].sort((a, b) => a - b),
    );
  };

  const renderRuleRows = (list: typeof rules) =>
    list.map((r) => (
      <Table.Tr key={r.id}>
        <Table.Td>
          {r.name}
          {!isUser && <EndUserBadge createdBy={r.createdBy} />}
        </Table.Td>
        <Table.Td>
          <Text size="sm">{targetLabel(r)}</Text>
        </Table.Td>
        <Table.Td>
          <Text size="sm">{formatWhen(r)}</Text>
        </Table.Td>
        <Table.Td>{r.priority}</Table.Td>
        <Table.Td>
          <Button size="xs" color="red" variant="light" onClick={() => remove.mutate(r.id)}>
            Delete
          </Button>
        </Table.Td>
      </Table.Tr>
    ));

  return (
    <>
      {!isUser && (
        <>
          <PageHeader
            title="Schedule"
            subtitle="A main playlist runs continuously. Playlist overrides can run once, daily, or weekly."
          />

          <Paper mb="lg">
            <Select
              label="Main playlist"
              description="Plays indefinitely. Loop is enabled automatically when selected."
              clearable
              placeholder="Select a playlist…"
              data={playlists.map((p) => ({ value: p.id, label: p.name }))}
              value={state?.baselinePlaylistId ?? null}
              onChange={(v) => setBaseline.mutate(v)}
              disabled={setBaseline.isPending}
            />
          </Paper>
        </>
      )}

      <SimpleGrid cols={{ base: 1, sm: 3 }} mb="lg" spacing="md">
        <Paper>
          <Text size="xs" c="dimmed" tt="uppercase" fw={600}>
            Now playing
          </Text>
          <Text fw={600} mt={4}>
            {nowPlayingTitle}
          </Text>
          <Text size="sm" c="dimmed" mt={4}>
            {nowPlayingDetail}
          </Text>
        </Paper>
        <Paper>
          <Text size="xs" c="dimmed" tt="uppercase" fw={600}>
            Next change
          </Text>
          <Text fw={600} mt={4} size="sm">
            {nextRule
              ? `${nextRule.name} @ ${state?.nextAt ? new Date(state.nextAt).toLocaleString() : "—"}`
              : "—"}
          </Text>
        </Paper>
        <Paper>
          <Text size="xs" c="dimmed" tt="uppercase" fw={600}>
            Manual override
          </Text>
          <Text fw={600} mt={4} size="sm">
            {state?.overrideUntil
              ? `Until ${new Date(state.overrideUntil).toLocaleTimeString()}`
              : "Off"}
          </Text>
          {state?.overrideUntil && !isUser && (
            <Button size="xs" mt="sm" variant="light" onClick={() => clearOverride.mutate()}>
              Resume schedule
            </Button>
          )}
        </Paper>
      </SimpleGrid>

      <SimpleGrid cols={{ base: 1, md: 2 }} spacing="md" mb="lg">
        <Paper>
          <Title order={4} mb="md">
            Schedule playlist override
          </Title>
          <Stack gap="sm">
            <TextInput label="Name" value={name} onChange={(e) => setName(e.currentTarget.value)} />
            <Select
              label="Playlist"
              placeholder={targetPlaylists.length ? "Select…" : "Create a playlist first"}
              data={targetPlaylists.map((p) => ({ value: p.id, label: p.name }))}
              value={playlistId}
              onChange={setPlaylistId}
            />
            <div>
              <Text size="sm" fw={500} mb={6}>
                Repeat
              </Text>
              <SegmentedControl
                fullWidth
                value={repeat}
                onChange={(v) => setRepeat(v as ScheduleRepeat)}
                data={[
                  { label: "Once", value: "once" },
                  { label: "Daily", value: "daily" },
                  { label: "Weekly", value: "weekly" },
                ]}
              />
            </div>
            {repeat === "once" && (
              <DatePickerInput
                label="Date"
                description="Runs once on this day"
                value={date}
                onChange={(v) => setDate(v as Date | null)}
                valueFormat="DD MMM YYYY"
                minDate={new Date()}
              />
            )}
            {repeat === "weekly" && (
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
            )}
            {repeat === "daily" && (
              <Text size="sm" c="dimmed">
                Runs every day in the selected timezone.
              </Text>
            )}
            <Group grow>
              <ScheduleTimePicker label="Start" value={startTime} onChange={setStartTime} />
              <ScheduleTimePicker label="End" value={endTime} onChange={setEndTime} />
            </Group>
            <div>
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
              <Text size="xs" c="dimmed" mt={4}>
                Higher priority wins if windows overlap
              </Text>
            </div>
            <Button
              disabled={!canCreate}
              loading={create.isPending}
              onClick={() => create.mutate()}
            >
              Add override
            </Button>
          </Stack>
        </Paper>

        <Paper>
          <Title order={4} mb="sm">
            Recurring
          </Title>
          <Text size="sm" c="dimmed" mb="md">
            Daily and weekly playlist overrides.
          </Text>
          <Table striped>
            <Table.Thead>
              <Table.Tr>
                <Table.Th>Name</Table.Th>
                <Table.Th>Playlist</Table.Th>
                <Table.Th>When</Table.Th>
                <Table.Th>Pri</Table.Th>
                <Table.Th />
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>{renderRuleRows(recurring)}</Table.Tbody>
          </Table>
          {!recurring.length && (
            <Text c="dimmed" size="sm" mt="md">
              No daily or weekly overrides yet.
            </Text>
          )}
        </Paper>
      </SimpleGrid>

      <Paper mb="lg">
        <Title order={4} mb="sm">
          Upcoming one-offs
        </Title>
        <Table striped>
          <Table.Thead>
            <Table.Tr>
              <Table.Th>Name</Table.Th>
              <Table.Th>Playlist</Table.Th>
              <Table.Th>When</Table.Th>
              <Table.Th>Pri</Table.Th>
              <Table.Th />
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>{renderRuleRows(upcomingOnce)}</Table.Tbody>
        </Table>
        {!upcomingOnce.length && (
          <Text c="dimmed" size="sm" mt="md">
            No upcoming one-off overrides.
          </Text>
        )}
      </Paper>
    </>
  );
}
